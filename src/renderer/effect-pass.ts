import { MAIN_INPUT } from '../stack/layer';
import { SECOND_INPUT, parseSamplers } from '../stack/sockets';
import type { FrameInputs } from './frame-inputs';
import type { BuiltinUniform, Quality } from './prelude';
import { assembleSource } from './prelude';
import { RenderTarget } from './render-target';
import { linkProgram } from './shader-program';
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
}

/**
 * The built-in uniforms a pass fills in by itself. The two wired inputs are
 * left out: they are looked up together with the shader's own samplers.
 */
type OwnUniform = Exclude<BuiltinUniform, 'uInput' | 'uInputB'>;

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
 * One layer of the stack on the GPU: its compiled program, the values of its
 * uniforms and, if the shader reads `uFeedback`, its own pair of textures for
 * remembering the last frame.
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
  private names: readonly string[] = [];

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
    const names = [
      ...[MAIN_INPUT, SECOND_INPUT].filter((name) => mentions(source, name)),
      ...parseSamplers(source).map((sampler) => sampler.name),
    ];
    this.effect = {
      program: linked.program,
      uniforms: lookUpBuiltins(gl, linked.program),
      inputs: names.map((name) => ({
        name,
        location: gl.getUniformLocation(linked.program, name),
      })),
      particleCount,
    };
    this.source = source;
    this.names = names;
    // A new program has new uniform locations, so the old ones are stale.
    this.resolveUniforms();

    // Feedback textures cost memory, so a pass has them only while its shader
    // mentions `uFeedback`. Particle effects have no feedback.
    const wantsFeedback = particleCount === null && mentions(source, 'uFeedback');
    if (wantsFeedback && !this.feedback) {
      this.feedback = {
        previous: new RenderTarget(gl, environment.width, environment.height),
        next: new RenderTarget(gl, environment.width, environment.height),
      };
    } else if (!wantsFeedback && this.feedback) {
      this.feedback.previous.dispose();
      this.feedback.next.dispose();
      this.feedback = null;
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

  /** Match the frame size. The remembered frame of a feedback effect is cleared. */
  resize(width: number, height: number): void {
    this.feedback?.previous.resize(width, height);
    this.feedback?.next.resize(width, height);
  }

  /**
   * Run the effect and return the texture that holds its result. `inputs`
   * holds one texture for each name in `inputNames`, in the same order, and
   * `output` says which of the node's outputs to draw. A feedback effect
   * draws into its own texture, which must survive until the next frame;
   * every other effect draws into `shared`.
   */
  draw(
    shared: RenderTarget,
    inputs: readonly WebGLTexture[],
    output: number,
    frame: FrameInputs,
  ): WebGLTexture {
    const { gl, effect, feedback } = this;
    if (!effect) {
      // The renderer leaves a pass with no program out of the frame.
      return shared.texture;
    }
    const target = feedback ? feedback.next : shared;

    gl.bindFramebuffer(gl.FRAMEBUFFER, target.framebuffer);
    gl.viewport(0, 0, target.width, target.height);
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
    }

    gl.uniform2f(effect.uniforms.uResolution, target.width, target.height);
    gl.uniform1f(effect.uniforms.uTime, frame.time);
    gl.uniform2f(effect.uniforms.uMouse, frame.mouseX, frame.mouseY);
    gl.uniform1f(effect.uniforms.uProgress, frame.progress);
    gl.uniform1i(effect.uniforms.uOutput, output);

    for (const uniform of this.boundUniforms) {
      applyUniform(gl, uniform);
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

/** Whether a shader's text uses a name as a whole word. */
function mentions(source: string, name: string): boolean {
  return new RegExp(String.raw`\b${name}\b`).test(source);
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
    uResolution: locate('uResolution'),
    uTime: locate('uTime'),
    uMouse: locate('uMouse'),
    uProgress: locate('uProgress'),
    uOutput: locate('uOutput'),
    uParticleCount: locate('uParticleCount'),
  };
}
