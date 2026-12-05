import { MAIN_INPUT } from '../stack/layer';
import type { FrameInputs } from './frame-inputs';
import type { BuiltinUniform, Quality } from './prelude';
import { assembleSource } from './prelude';
import type { RenderTargetFormat } from './render-target';
import { RenderTarget } from './render-target';
import { linkProgram } from './shader-program';
import { iterateLevel, readShaderTraits } from './shader-traits';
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
}

/**
 * The built-in uniforms a pass fills in by itself. The wired inputs are left
 * out: they are looked up together with the shader's own samplers.
 */
type OwnUniform = Exclude<BuiltinUniform, 'uInput' | 'uInputB' | 'uDepth'>;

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
  private names: readonly string[] = [];
  /** This layer's own transition progress, or null to follow the frame's. */
  private progress: number | null = null;

  constructor(private readonly gl: WebGL2RenderingContext) {}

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
    return this.names;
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

  /**
   * How much the pass fills each time it runs, in frames: 1 for the full-size
   * draw, 1 more for each draw of an iterate pass (a quarter at low quality,
   * where its textures are half size), and a quarter, a sixteenth and so on
   * for each pyramid level, which is drawn once going down and, all but the
   * smallest, once coming back up.
   */
  get coverage(): number {
    let total = 1 + this.iterations * 0.25 ** (this.iterate?.level ?? 0);
    for (const targets of [this.pyramid?.down ?? [], this.pyramid?.up ?? []]) {
      targets.forEach((_, index) => {
        total += 0.25 ** (index + 1);
      });
    }
    return total;
  }

  /**
   * Compile a shader and switch to it. If it fails, the previous program keeps
   * running and the compiler's log is returned.
   */
  compile(source: string, environment: PassEnvironment): ShaderResult {
    const { gl } = this;
    const {
      text: compiled,
      addedLines,
      particleCount,
    } = assembleSource(source, environment.quality);
    // An ordinary effect is a fragment shader on PASS's full-screen triangle.
    // A particle effect is a vertex shader feeding PASS's soft-dot shader.
    const linked =
      particleCount === null
        ? linkProgram(gl, gl.FRAGMENT_SHADER, compiled, environment.vertexShader)
        : linkProgram(gl, gl.VERTEX_SHADER, compiled, environment.pointShader);
    if (!linked.ok) {
      return { ok: false, compiled, addedLines, log: linked.log };
    }

    if (this.effect) {
      gl.deleteProgram(this.effect.program);
    }
    const traits = readShaderTraits(source, particleCount !== null);
    const names = traits.inputNames;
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
    this.names = names;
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

  /** Match the frame size. The remembered frame of a feedback effect is cleared. */
  resize(width: number, height: number): void {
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
   * `delta` is how long the frame lasted, in seconds.
   */
  draw(
    shared: RenderTarget,
    inputs: readonly WebGLTexture[],
    output: number,
    frame: FrameInputs,
    delta: number,
  ): WebGLTexture {
    const { gl, effect, feedback, pyramid, iterate } = this;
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

    gl.uniform1f(effect.uniforms.uTime, frame.time);
    gl.uniform1f(effect.uniforms.uDelta, delta);
    gl.uniform2f(effect.uniforms.uMouse, frame.mouseX, frame.mouseY);
    gl.uniform1f(effect.uniforms.uProgress, this.progress ?? frame.progress);
    gl.uniform1i(effect.uniforms.uOutput, output);

    for (const uniform of this.boundUniforms) {
      applyUniform(gl, uniform);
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
    uOutput: locate('uOutput'),
    uParticleCount: locate('uParticleCount'),
  };
}
