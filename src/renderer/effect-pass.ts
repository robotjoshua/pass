import { MAIN_INPUT } from '../stack/layer';
import { FrameHistory } from './frame-history';
import type { FrameClock, FrameInputs } from './frame-inputs';
import { TICK } from './frame-inputs';
import { ParticleState } from './particle-state';
import type { BuiltinUniform, Quality } from './prelude';
import { assembleSource } from './prelude';
import type { RenderTargetFormat } from './render-target';
import { RenderTarget } from './render-target';
import { linkProgram } from './shader-program';
import type { ShaderTraits } from './shader-traits';
import { historyShare, iterateLevel, readShaderTraits, stateShare } from './shader-traits';
import { SimulationState } from './simulation-state';
import type { BoundUniform, UniformBinding } from './uniforms';
import { applyUniform, storeValue } from './uniforms';

/**
 * The outcome of compiling an effect. `compiled` is the exact text that was
 * sent to the GPU, whether or not it compiled, and `addedLines` are the lines
 * of it that PASS added, counted from 1.
 */
export type ShaderResult =
  | { readonly ok: true; readonly compiled: string; readonly addedLines: readonly number[] }
  | {
      readonly ok: false;
      readonly compiled: string;
      readonly addedLines: readonly number[];
      readonly log: string;
    };

/** What every pass shares with the others and needs in order to compile. */
export interface PassEnvironment {
  /** The full-screen triangle's vertex shader, linked into every ordinary effect. */
  readonly vertexShader: WebGLShader;
  /** The soft-dot fragment shader, linked into every particle effect. */
  readonly pointShader: WebGLShader;
  readonly quality: Quality;
  /** The frame size in real pixels. */
  readonly width: number;
  readonly height: number;
  /** How the pass's own textures are stored: half floats where the browser allows. */
  readonly format: RenderTargetFormat;
  /**
   * The full-screen triangle's vertex array, which every pass expects bound.
   * A particle simulation binds its own to read its points, and puts this
   * one back.
   */
  readonly triangle: WebGLVertexArrayObject;
}

/**
 * The built-in uniforms a pass fills in by itself. The wired inputs are left
 * out: they are looked up together with the shader's own samplers.
 */
type OwnUniform = Exclude<BuiltinUniform, 'uInput' | 'uInputB' | 'uDepth'>;

/** What nothing has compiled yet looks like: no inputs, no state. */
const NO_TRAITS = readShaderTraits('', false);

/** One picture an effect reads: a sampler uniform and where it lives in the program. */
interface InputSampler {
  readonly name: string;
  readonly location: WebGLUniformLocation | null;
}

/** A linked effect with the locations of its built-in uniforms looked up once. */
interface EffectProgram {
  readonly program: WebGLProgram;
  readonly uniforms: Readonly<Record<OwnUniform, WebGLUniformLocation | null>>;
  /**
   * The pictures the shader reads, in the order `draw` expects them. The
   * place of each in this list is also the texture unit it is bound to.
   */
  readonly inputs: readonly InputSampler[];
  /** Where the Image input is in `inputs`, or -1 if the pass does not take it. */
  readonly mainInput: number;
  /**
   * How many points a particle effect draws, or null for an ordinary effect
   * that fills the frame with one triangle.
   */
  readonly particleCount: number | null;
}

/**
 * The two textures a feedback effect alternates between. A pass cannot read
 * the texture it is drawing into, so it reads last frame's picture from one
 * and draws this frame's into the other, then the two swap roles.
 */
interface FeedbackPair {
  previous: RenderTarget;
  next: RenderTarget;
}

/**
 * The textures a pyramid effect draws through on its way to the full-size
 * picture. `down[0]` is half the frame's size and each one after it is half
 * the one before. `up` holds the way back: `up[0]` is half size again, and it
 * has one texture fewer, because the smallest level is where the way up starts.
 */
interface Pyramid {
  readonly down: RenderTarget[];
  readonly up: RenderTarget[];
}

/**
 * The two textures an iterate pass draws into in turn. Each draw reads the
 * one the draw before it wrote, so they swap roles every draw, the same
 * ping-pong a chain of effects uses but inside one pass.
 */
interface Iterations {
  /** How many draws come before the result draw. */
  readonly count: number;
  /** How many times the two textures halve the frame, from `iterateLevel`. */
  readonly level: number;
  readonly first: RenderTarget;
  readonly second: RenderTarget;
}

/**
 * The size of a pyramid level, or of an iterate pass's textures: the frame
 * halved `level` times, never below one pixel.
 */
function levelSize(size: number, level: number): number {
  return Math.max(1, Math.floor(size / 2 ** level));
}

/** A frame size scaled by a share, rounded, never below one pixel. */
function shareSize(size: number, share: number): number {
  return Math.max(1, Math.round(size * share));
}

/** Bytes in one texel of a picture stored in this format. */
function texelBytes(format: RenderTargetFormat): number {
  return format === 'half' ? 8 : 4;
}

/**
 * One layer of the stack on the GPU: its compiled program, the values of its
 * uniforms and, if the shader asks for them, its own textures: a pair for
 * remembering the last frame (`uFeedback`) and a chain of shrinking ones to
 * draw through (`@pyramid`).
 */
export class EffectPass {
  private effect: EffectProgram | null = null;
  /** The last source that compiled, kept so it can be rebuilt after a context loss. */
  private source: string | null = null;
  /** The values of the effect's own uniforms, as last set by the controls. */
  private bindings: UniformBinding[] = [];
  /** The same values, resolved against the current program for the render loop. */
  private boundUniforms: BoundUniform[] = [];
  private feedback: FeedbackPair | null = null;
  private pyramid: Pyramid | null = null;
  private iterate: Iterations | null = null;
  private simulation: SimulationState | null = null;
  private particles: ParticleState | null = null;
  private history: FrameHistory | null = null;
  private shaderTraits: ShaderTraits = NO_TRAITS;
  /** This layer's own transition progress, or null to follow the frame's. */
  private progress: number | null = null;
  /** The frame size in real pixels, and how the pass's textures are stored. */
  private frameWidth = 1;
  private frameHeight = 1;
  private format: RenderTargetFormat = 'half';
  private quality: Quality = 'high';
  /** The vertex array every other pass expects bound; see `PassEnvironment`. */
  private triangle: WebGLVertexArrayObject | null = null;
  /**
   * The serial of the last frame the state advanced in, and the last one the
   * history kept a picture in. A node with several outputs is drawn once
   * for each, and only the first draw of a frame moves time on.
   */
  private steppedSerial = -1;
  private recordedSerial = -1;

  constructor(private readonly gl: WebGL2RenderingContext) {}

  /** What the compiled shader says about how the pass is run. */
  get traits(): ShaderTraits {
    return this.shaderTraits;
  }

  /** Whether the pass has a program and can draw. */
  get ready(): boolean {
    return this.effect !== null;
  }

  /**
   * The names of the inputs the shader reads: `uInput` and `uInputB` if it
   * mentions them, then each sampler it declares for itself. `draw` takes one
   * texture for each, in this order.
   */
  get inputNames(): readonly string[] {
    return this.shaderTraits.inputNames;
  }

  /**
   * Whether the pass keeps last frame's picture for `uFeedback`. Such a pass
   * can be drawn only once a frame, so it has a single output.
   */
  get keepsFeedback(): boolean {
    return this.feedback !== null;
  }

  /** How many half-size levels the pass draws through, or 0 for an ordinary effect. */
  get pyramidLevels(): number {
    return this.pyramid?.down.length ?? 0;
  }

  /** How many draws an iterate pass makes before its result, or 0 for an ordinary effect. */
  get iterations(): number {
    return this.iterate?.count ?? 0;
  }

  /** Whether the pass keeps a simulation's state, of pixels or of points. */
  get simulates(): boolean {
    return this.simulation !== null || this.particles !== null;
  }

  /** How many steps the pass draws for each tick, or 0 if it does not simulate. */
  get simulationSteps(): number {
    return this.simulates ? this.shaderTraits.simulationSteps : 0;
  }

  /**
   * What the pass keeps on the GPU of its own, in bytes: its feedback pair,
   * pyramid, iterate pair, simulation state and kept frames. The pictures
   * passed between layers belong to the renderer and are not counted here.
   */
  get bytes(): number {
    const texel = texelBytes(this.format);
    const area = (target: RenderTarget): number => target.width * target.height * texel;
    let total = 0;
    for (const target of [
      ...(this.feedback ? [this.feedback.previous, this.feedback.next] : []),
      ...(this.pyramid?.down ?? []),
      ...(this.pyramid?.up ?? []),
      ...(this.iterate ? [this.iterate.first, this.iterate.second] : []),
    ]) {
      total += area(target);
    }
    return (
      total +
      (this.simulation?.bytes ?? 0) +
      (this.particles?.bytes ?? 0) +
      (this.history?.bytes ?? 0)
    );
  }

  /**
   * How much the pass fills each time it runs, in frames: 1 for the full-size
   * draw, 1 more for each draw of an iterate pass (a quarter at low quality,
   * where its textures are half size), and a quarter, a sixteenth and so on
   * for each pyramid level, which is drawn once going down and, all but the
   * smallest, once coming back up.
   */
  get coverage(): number {
    let total = 1 + this.iterations * 0.25 ** (this.iterate?.level ?? 0);
    // A simulation draws its state once a step, at the state's own size, and
    // at 60 frames a second takes one tick of steps a frame.
    const state = this.simulation;
    if (state) {
      total +=
        (this.simulationSteps * state.width * state.height) / (this.frameWidth * this.frameHeight);
    }
    for (const targets of [this.pyramid?.down ?? [], this.pyramid?.up ?? []]) {
      targets.forEach((_, index) => {
        total += 0.25 ** (index + 1);
      });
    }
    return total;
  }

  /**
   * Compile a shader and switch to it. If it fails, the previous program keeps
   * running and the compiler's log is returned. A simulation keeps its state
   * through a change to its shader, so a constant can be tuned while it runs.
   */
  compile(source: string, environment: PassEnvironment): ShaderResult {
    const { gl } = this;
    const {
      text: compiled,
      addedLines,
      particleCount,
      simulates,
      secondState,
    } = assembleSource(source, environment.quality);
    // An ordinary effect is a fragment shader on PASS's full-screen triangle.
    // A particle effect is a vertex shader feeding PASS's soft-dot shader,
    // and one that simulates also reads and writes its points' state.
    const linked =
      particleCount === null
        ? linkProgram(gl, gl.FRAGMENT_SHADER, compiled, environment.vertexShader)
        : linkProgram(
            gl,
            gl.VERTEX_SHADER,
            compiled,
            environment.pointShader,
            simulates ? { input: 'aState', output: 'vState' } : null,
          );
    if (!linked.ok) {
      return { ok: false, compiled, addedLines, log: linked.log };
    }

    if (this.effect) {
      gl.deleteProgram(this.effect.program);
    }
    const traits = readShaderTraits(source, particleCount !== null);
    const names = traits.inputNames;
    this.shaderTraits = traits;
    this.frameWidth = environment.width;
    this.frameHeight = environment.height;
    this.format = environment.format;
    this.triangle = environment.triangle;
    this.effect = {
      program: linked.program,
      uniforms: lookUpBuiltins(gl, linked.program),
      inputs: names.map((name) => ({
        name,
        location: gl.getUniformLocation(linked.program, name),
      })),
      mainInput: names.indexOf(MAIN_INPUT),
      particleCount,
    };
    this.source = source;
    // A new program has new uniform locations, so the old ones are stale.
    this.resolveUniforms();

    // Feedback textures cost memory, so a pass has them only while its shader
    // mentions `uFeedback`.
    const wantsFeedback = traits.keepsFeedback;
    if (wantsFeedback && !this.feedback) {
      this.feedback = {
        previous: new RenderTarget(gl, environment.width, environment.height, environment.format),
        next: new RenderTarget(gl, environment.width, environment.height, environment.format),
      };
    } else if (!wantsFeedback && this.feedback) {
      this.feedback.previous.dispose();
      this.feedback.next.dispose();
      this.feedback = null;
    }

    // The same goes for a pyramid's textures, which follow the `@pyramid` tag.
    if (traits.pyramidLevels !== this.pyramidLevels) {
      this.releasePyramid();
      if (traits.pyramidLevels > 0) {
        const level = (index: number): RenderTarget =>
          new RenderTarget(
            gl,
            levelSize(environment.width, index + 1),
            levelSize(environment.height, index + 1),
            environment.format,
          );
        this.pyramid = {
          down: Array.from({ length: traits.pyramidLevels }, (_, index) => level(index)),
          up: Array.from({ length: traits.pyramidLevels - 1 }, (_, index) => level(index)),
        };
      }
    }

    // And an iterate pass's pair, which follows the `@iterate` tag. Its size
    // follows the quality, which recompiles every pass when it changes, so
    // a pair that is kept is resized here.
    const level = iterateLevel(environment.quality);
    const width = levelSize(environment.width, level);
    const height = levelSize(environment.height, level);
    if (traits.iterations === 0) {
      this.releaseIterations();
    } else if (this.iterate) {
      this.iterate = { ...this.iterate, count: traits.iterations, level };
      this.iterate.first.resize(width, height);
      this.iterate.second.resize(width, height);
    } else {
      this.iterate = {
        count: traits.iterations,
        level,
        first: new RenderTarget(gl, width, height, environment.format),
        second: new RenderTarget(gl, width, height, environment.format),
      };
    }

    this.prepareSimulation(traits, particleCount, secondState ? 2 : 1, environment);
    this.prepareHistory(traits.historyFrames, environment);
    return { ok: true, compiled, addedLines };
  }

  /**
   * Build the pass again after the browser restores a lost context. Everything
   * it held on the GPU went with the old context, so there is nothing to delete.
   */
  rebuild(environment: PassEnvironment): void {
    this.effect = null;
    this.feedback = null;
    this.pyramid = null;
    this.iterate = null;
    this.simulation = null;
    this.particles = null;
    this.history = null;
    this.recompile(environment);
  }

  /**
   * Compile the last source that worked again, because something it is
   * compiled against has changed, such as the quality level.
   */
  recompile(environment: PassEnvironment): void {
    if (this.source !== null) {
      this.compile(this.source, environment);
    }
  }

  /** Replace the values of all of the effect's own uniforms. */
  setUniforms(bindings: readonly UniformBinding[]): void {
    this.bindings = [...bindings];
    this.resolveUniforms();
  }

  /**
   * Change the value of one uniform, for example while a slider is dragged.
   * A uniform that was not set before, or was set with another type, is added.
   */
  setUniform(binding: UniformBinding): void {
    const index = this.bindings.findIndex((existing) => existing.name === binding.name);
    const bound = this.boundUniforms[index];
    if (bound?.type !== binding.type) {
      this.setUniforms([...this.bindings.filter((b) => b.name !== binding.name), binding]);
      return;
    }
    this.bindings[index] = binding;
    storeValue(bound, binding);
  }

  /**
   * Set a float uniform for the frames to come without changing the value
   * the controls set, which is how a control follows the sound. It is called
   * every frame, so it looks the uniform up by a plain loop and creates
   * nothing. Setting the uniform through the controls again undoes it.
   */
  driveUniform(name: string, value: number): void {
    for (let index = 0; index < this.bindings.length; index += 1) {
      if (this.bindings[index]?.name === name) {
        const bound = this.boundUniforms[index];
        if (bound?.type === 'float') {
          bound.x = value;
        }
        return;
      }
    }
  }

  /**
   * Give this layer a transition progress of its own, or pass null to follow
   * the frame's again. A timeline runs one transition layer at a time and
   * holds the others at 0, where they show their main input unchanged.
   */
  driveProgress(value: number | null): void {
    this.progress = value;
  }

  /**
   * Start the pass's time again: a simulation draws its starting state on
   * the next frame, the kept frames are forgotten, and a feedback effect's
   * remembered frame is cleared to black.
   */
  restart(): void {
    const { gl } = this;
    this.simulation?.restart();
    this.particles?.restart();
    this.history?.restart();
    if (this.feedback) {
      gl.clearColor(0, 0, 0, 0);
      for (const target of [this.feedback.previous, this.feedback.next]) {
        gl.bindFramebuffer(gl.FRAMEBUFFER, target.framebuffer);
        gl.clear(gl.COLOR_BUFFER_BIT);
      }
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    }
  }

  /**
   * Match the frame size. The remembered frame of a feedback effect and the
   * kept frames of a history are cleared; a simulation's state is resampled.
   */
  resize(width: number, height: number): void {
    this.frameWidth = width;
    this.frameHeight = height;
    this.feedback?.previous.resize(width, height);
    this.feedback?.next.resize(width, height);
    for (const targets of [this.pyramid?.down ?? [], this.pyramid?.up ?? []]) {
      targets.forEach((target, index) => {
        target.resize(levelSize(width, index + 1), levelSize(height, index + 1));
      });
    }
    if (this.iterate) {
      const { level, first, second } = this.iterate;
      first.resize(levelSize(width, level), levelSize(height, level));
      second.resize(levelSize(width, level), levelSize(height, level));
    }
    this.resizeOwnState();
  }

  /**
   * Run the effect and return the texture that holds its result. `inputs`
   * holds one texture for each name in `inputNames`, in the same order, and
   * `output` says which of the node's outputs to draw. A feedback effect
   * draws into its own texture, which must survive until the next frame;
   * every other effect draws into `shared`.
   *
   * A pyramid effect is drawn several times before that. Going down, each
   * level reads the one before it, starting from the Image input, into a
   * texture half the size. Coming back up, each level reads the smaller one
   * beneath it together with what it held on the way down. The full-size draw
   * then reads the last of those. The shader is told which draw it is in
   * through `uStage` and `uLevel`.
   *
   * An iterate pass is drawn `uIterations` times before that, into its own
   * two textures in turn, at the frame's size, or half of it at low
   * quality (see `iterateLevel`). The first draw reads the
   * Image input in `uIterated` and every later one the draw before it; the
   * wired inputs stay bound throughout, so any draw can read them. The
   * result draw reads the last of those and has `uIteration` equal to
   * `uIterations`.
   *
   * A simulation first takes its steps, `clock.ticks` times its step count,
   * each drawn into its own state at the state's size with `uStep` counting
   * up, and the picture is then drawn from the latest state with `uStep` -1.
   * A particle simulation's steps capture the points' next state instead of
   * drawing anything. A history pass first keeps the frame's Image input.
   * Both happen once a frame, however many of the node's outputs are drawn.
   *
   * `clock` says how long the frame lasted and how far time moves on.
   */
  draw(
    shared: RenderTarget,
    inputs: readonly WebGLTexture[],
    output: number,
    frame: FrameInputs,
    clock: FrameClock,
  ): WebGLTexture {
    const { gl, effect, feedback, pyramid, iterate, simulation, particles, history } = this;
    if (!effect) {
      // The renderer leaves a pass with no program out of the frame.
      return shared.texture;
    }
    const target = feedback ? feedback.next : shared;

    gl.useProgram(effect.program);

    // Each picture gets a texture unit of its own, counted from 0, and the
    // sampler uniform is told which unit to read.
    let unit = 0;
    for (const input of effect.inputs) {
      const texture = inputs[unit];
      if (texture) {
        gl.activeTexture(gl.TEXTURE0 + unit);
        gl.bindTexture(gl.TEXTURE_2D, texture);
        gl.uniform1i(input.location, unit);
      }
      unit += 1;
    }

    if (feedback) {
      gl.activeTexture(gl.TEXTURE0 + unit);
      gl.bindTexture(gl.TEXTURE_2D, feedback.previous.texture);
      gl.uniform1i(effect.uniforms.uFeedback, unit);
      unit += 1;
    }

    gl.uniform2f(effect.uniforms.uMouse, frame.mouseX, frame.mouseY);
    gl.uniform1f(effect.uniforms.uProgress, this.progress ?? frame.progress);
    gl.uniform4fv(effect.uniforms.uSound, frame.sound);
    gl.uniform1i(effect.uniforms.uOutput, output);

    for (const uniform of this.boundUniforms) {
      applyUniform(gl, uniform);
    }

    if (history) {
      // The frame is kept once, when time has moved on, so a held frame does
      // not fill the ring with copies of itself. The first frame is always
      // kept, so there is something to read.
      const main = inputs[effect.mainInput];
      if (main && this.recordedSerial !== clock.serial) {
        this.recordedSerial = clock.serial;
        if (clock.delta > 0 || history.frames === 0) {
          history.record(main, this.frameWidth, this.frameHeight);
        }
      }
      gl.activeTexture(gl.TEXTURE0 + unit);
      gl.bindTexture(gl.TEXTURE_2D_ARRAY, history.array);
      gl.uniform1i(effect.uniforms.uHistory, unit);
      gl.uniform1i(effect.uniforms.uHistoryHead, history.head);
      gl.uniform1i(effect.uniforms.uHistoryFrames, history.frames);
      unit += 1;
    }

    if (simulation) {
      this.stepSimulation(simulation, unit, clock);
      // The picture reads the latest state.
      simulation.textures.forEach((texture, index) => {
        gl.activeTexture(gl.TEXTURE0 + unit + index);
        gl.bindTexture(gl.TEXTURE_2D, texture);
      });
      gl.uniform1i(effect.uniforms.uStep, -1);
    }

    if (pyramid) {
      // The two pyramid samplers take the next two texture units.
      gl.uniform1i(effect.uniforms.uPyramid, unit);
      gl.uniform1i(effect.uniforms.uPyramidDown, unit + 1);

      // The way down starts from the Image input.
      let previous = inputs[effect.mainInput];
      for (let index = 0; index < pyramid.down.length && previous; index += 1) {
        const level = pyramid.down[index];
        if (level) {
          this.drawLevel(level, 1, index + 1, unit, previous, previous);
          previous = level.texture;
        }
      }
      // The way up starts one above the smallest level, which is its source.
      for (let index = pyramid.up.length - 1; index >= 0 && previous; index -= 1) {
        const level = pyramid.up[index];
        const held = pyramid.down[index];
        if (level && held) {
          this.drawLevel(level, 2, index + 1, unit, previous, held.texture);
          previous = level.texture;
        }
      }
      // The full-size draw below reads the last picture of the way up.
      if (previous) {
        gl.activeTexture(gl.TEXTURE0 + unit);
        gl.bindTexture(gl.TEXTURE_2D, previous);
        gl.activeTexture(gl.TEXTURE0 + unit + 1);
        gl.bindTexture(gl.TEXTURE_2D, previous);
      }
    }

    if (iterate) {
      // `uIterated` takes the next texture unit.
      gl.uniform1i(effect.uniforms.uIterated, unit);
      gl.uniform1i(effect.uniforms.uIterations, iterate.count);
      gl.activeTexture(gl.TEXTURE0 + unit);
      // The first draw reads the Image input, and each one after it the
      // texture the draw before it wrote, while it writes the other one.
      let previous = inputs[effect.mainInput];
      for (let index = 0; index < iterate.count && previous; index += 1) {
        const into = index % 2 === 0 ? iterate.first : iterate.second;
        gl.bindFramebuffer(gl.FRAMEBUFFER, into.framebuffer);
        gl.viewport(0, 0, into.width, into.height);
        gl.bindTexture(gl.TEXTURE_2D, previous);
        gl.uniform2f(effect.uniforms.uResolution, into.width, into.height);
        gl.uniform1i(effect.uniforms.uIteration, index);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
        previous = into.texture;
      }
      // The result draw below reads the last of them, and is told it is the
      // result by `uIteration` equal to `uIterations`. An ordinary effect
      // never sets either, so both are 0 for it, which reads the same way.
      if (previous) {
        gl.bindTexture(gl.TEXTURE_2D, previous);
      }
      gl.uniform1i(effect.uniforms.uIteration, iterate.count);
    }

    gl.bindFramebuffer(gl.FRAMEBUFFER, target.framebuffer);
    gl.viewport(0, 0, target.width, target.height);
    gl.uniform2f(effect.uniforms.uResolution, target.width, target.height);
    gl.uniform1i(effect.uniforms.uStage, 0);
    gl.uniform1i(effect.uniforms.uLevel, 0);
    gl.uniform1f(effect.uniforms.uTime, frame.time);
    gl.uniform1f(effect.uniforms.uDelta, clock.delta);

    if (particles) {
      this.stepParticles(particles, clock);
      gl.uniform1f(effect.uniforms.uTime, frame.time);
      gl.uniform1f(effect.uniforms.uDelta, clock.delta);
      gl.uniform1i(effect.uniforms.uStep, -1);
      particles.bindLatest();
    }

    if (effect.particleCount === null) {
      // One triangle that covers the frame, so the shader runs for every pixel.
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    } else {
      // Particles start from black and add their light to it, so where two
      // overlap they get brighter. The layer's blend mode decides how the
      // result sits over the picture beneath.
      gl.uniform1i(effect.uniforms.uParticleCount, effect.particleCount);
      gl.clearColor(0, 0, 0, 1);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE);
      gl.drawArrays(gl.POINTS, 0, effect.particleCount);
      gl.disable(gl.BLEND);
      if (particles) {
        gl.bindVertexArray(this.triangle);
      }
    }

    if (feedback) {
      // What was just drawn is "last frame" for the next one.
      feedback.next = feedback.previous;
      feedback.previous = target;
    }
    return target.texture;
  }

  dispose(): void {
    if (this.effect) {
      this.gl.deleteProgram(this.effect.program);
      this.effect = null;
    }
    this.feedback?.previous.dispose();
    this.feedback?.next.dispose();
    this.feedback = null;
    this.releasePyramid();
    this.releaseIterations();
    this.simulation?.dispose();
    this.simulation = null;
    this.particles?.dispose();
    this.particles = null;
    this.history?.dispose();
    this.history = null;
  }

  /**
   * Take this frame's steps of a simulation of pixels, with the program in
   * use and the wired inputs bound. The state samplers take `unit` and the
   * one after it. Each step reads the state the step before it drew. Step 0
   * draws the starting state, and is drawn even while time is held, so a
   * restarted simulation shows where it starts.
   */
  private stepSimulation(state: SimulationState, unit: number, clock: FrameClock): void {
    const { gl, effect } = this;
    if (!effect || this.steppedSerial === clock.serial) {
      return;
    }
    this.steppedSerial = clock.serial;
    const perTick = this.shaderTraits.simulationSteps;
    const steps = state.steps === 0 ? Math.max(1, clock.ticks * perTick) : clock.ticks * perTick;
    gl.uniform1i(effect.uniforms.uState, unit);
    gl.uniform1i(effect.uniforms.uState2, unit + 1);
    gl.uniform2f(effect.uniforms.uResolution, state.width, state.height);
    gl.uniform1f(effect.uniforms.uDelta, TICK / perTick);
    for (let step = 0; step < steps; step += 1) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, state.target);
      gl.viewport(0, 0, state.width, state.height);
      state.textures.forEach((texture, index) => {
        gl.activeTexture(gl.TEXTURE0 + unit + index);
        gl.bindTexture(gl.TEXTURE_2D, texture);
      });
      // Time inside the simulation is counted in steps, so it runs the same
      // at any frame rate and stops while time is held.
      gl.uniform1i(effect.uniforms.uStep, state.steps);
      gl.uniform1f(effect.uniforms.uTime, (state.steps * TICK) / perTick);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      state.swap();
    }
  }

  /** Take this frame's steps of a particle simulation, the same way. */
  private stepParticles(state: ParticleState, clock: FrameClock): void {
    const { gl, effect } = this;
    if (!effect || this.steppedSerial === clock.serial) {
      return;
    }
    this.steppedSerial = clock.serial;
    const perTick = this.shaderTraits.simulationSteps;
    const steps = state.steps === 0 ? Math.max(1, clock.ticks * perTick) : clock.ticks * perTick;
    gl.uniform1f(effect.uniforms.uDelta, TICK / perTick);
    for (let step = 0; step < steps; step += 1) {
      gl.uniform1i(effect.uniforms.uStep, state.steps);
      gl.uniform1f(effect.uniforms.uTime, (state.steps * TICK) / perTick);
      state.step();
    }
  }

  /**
   * Give the pass the simulation state its shader asks for, and release what
   * it no longer asks for. A state of the right kind is kept, so a change to
   * the shader does not restart it.
   */
  private prepareSimulation(
    traits: ShaderTraits,
    particleCount: number | null,
    textures: number,
    environment: PassEnvironment,
  ): void {
    const { gl } = this;
    const steps = traits.simulationSteps;
    const wantsPixels = steps > 0 && particleCount === null;
    if (!wantsPixels || this.simulation?.textureCount !== textures) {
      this.simulation?.dispose();
      this.simulation = null;
    }
    if (wantsPixels && !this.simulation) {
      this.simulation = new SimulationState(
        gl,
        shareSize(environment.width, stateShare(traits.simulationScale, environment.quality)),
        shareSize(environment.height, stateShare(traits.simulationScale, environment.quality)),
        textures,
        environment.format,
      );
    }
    const wantsPoints = steps > 0 && particleCount !== null;
    if (!wantsPoints || this.particles?.count !== particleCount) {
      this.particles?.dispose();
      this.particles = null;
    }
    if (steps > 0 && particleCount !== null && !this.particles) {
      this.particles = new ParticleState(gl, particleCount);
    }
    this.quality = environment.quality;
    this.resizeOwnState();
  }

  /** Give the pass the ring of past frames its shader asks for, or none. */
  private prepareHistory(frames: number, environment: PassEnvironment): void {
    if (this.history?.length !== frames) {
      this.history?.dispose();
      this.history = frames > 0 ? new FrameHistory(this.gl, 1, 1, frames) : null;
    }
    this.quality = environment.quality;
    this.resizeOwnState();
  }

  /** Size the simulation's state and the kept frames for the frame and quality. */
  private resizeOwnState(): void {
    const { frameWidth, frameHeight, quality } = this;
    const state = stateShare(this.shaderTraits.simulationScale, quality);
    this.simulation?.resize(shareSize(frameWidth, state), shareSize(frameHeight, state));
    const kept = historyShare(quality);
    this.history?.resize(shareSize(frameWidth, kept), shareSize(frameHeight, kept));
  }

  /**
   * Draw one level of a pyramid with the program already in use. `previous`
   * is the picture from the draw before, and `held` is what this level drew
   * on the way down, which only the way up has.
   */
  private drawLevel(
    target: RenderTarget,
    stage: number,
    level: number,
    unit: number,
    previous: WebGLTexture,
    held: WebGLTexture,
  ): void {
    const { gl, effect } = this;
    if (!effect) {
      return;
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, target.framebuffer);
    gl.viewport(0, 0, target.width, target.height);
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_2D, previous);
    gl.activeTexture(gl.TEXTURE0 + unit + 1);
    gl.bindTexture(gl.TEXTURE_2D, held);
    gl.uniform2f(effect.uniforms.uResolution, target.width, target.height);
    gl.uniform1i(effect.uniforms.uStage, stage);
    gl.uniform1i(effect.uniforms.uLevel, level);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  private releaseIterations(): void {
    this.iterate?.first.dispose();
    this.iterate?.second.dispose();
    this.iterate = null;
  }

  private releasePyramid(): void {
    for (const target of [...(this.pyramid?.down ?? []), ...(this.pyramid?.up ?? [])]) {
      target.dispose();
    }
    this.pyramid = null;
  }

  /**
   * Find where each of the effect's own uniforms lives in the current program.
   * Asking the GPU for a location is slow, so it happens here, when the program
   * or the set of uniforms changes, and never while drawing a frame.
   */
  private resolveUniforms(): void {
    const { gl } = this;
    const program = this.effect?.program;
    this.boundUniforms = this.bindings.map((binding) => {
      const bound: BoundUniform = {
        type: binding.type,
        location: program ? gl.getUniformLocation(program, binding.name) : null,
        x: 0,
        y: 0,
        z: 0,
      };
      storeValue(bound, binding);
      return bound;
    });
  }
}

/**
 * Find where each uniform a pass fills in by itself lives in a program.
 * Looking these up once at link time keeps string lookups out of the render
 * loop. A uniform the shader does not use has no location, and setting it is
 * a harmless no-op.
 */
function lookUpBuiltins(
  gl: WebGL2RenderingContext,
  program: WebGLProgram,
): Record<OwnUniform, WebGLUniformLocation | null> {
  const locate = (name: OwnUniform): WebGLUniformLocation | null =>
    gl.getUniformLocation(program, name);
  return {
    uFeedback: locate('uFeedback'),
    uPyramid: locate('uPyramid'),
    uPyramidDown: locate('uPyramidDown'),
    uStage: locate('uStage'),
    uLevel: locate('uLevel'),
    uIterated: locate('uIterated'),
    uIteration: locate('uIteration'),
    uIterations: locate('uIterations'),
    uResolution: locate('uResolution'),
    uTime: locate('uTime'),
    uDelta: locate('uDelta'),
    uMouse: locate('uMouse'),
    uProgress: locate('uProgress'),
    uSound: locate('uSound'),
    uOutput: locate('uOutput'),
    uParticleCount: locate('uParticleCount'),
    uState: locate('uState'),
    uState2: locate('uState2'),
    uStep: locate('uStep'),
    uHistory: locate('uHistory'),
    uHistoryHead: locate('uHistoryHead'),
    uHistoryFrames: locate('uHistoryFrames'),
  };
}
