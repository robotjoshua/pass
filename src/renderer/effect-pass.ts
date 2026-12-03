import type { FrameInputs } from './frame-inputs';
import type { BuiltinUniform, Quality } from './prelude';
import { assembleFragmentSource } from './prelude';
import { RenderTarget } from './render-target';
import { linkProgram } from './shader-program';
import type { BoundUniform, UniformBinding } from './uniforms';
import { applyUniform, storeValue } from './uniforms';

/**
 * The outcome of compiling an effect. `compiled` is the exact text that was
 * sent to the GPU, prelude included, whether or not it compiled.
 */
export type ShaderResult =
  | { readonly ok: true; readonly compiled: string }
  | { readonly ok: false; readonly compiled: string; readonly log: string };

/** What every pass shares with the others and needs in order to compile. */
export interface PassEnvironment {
  /** The full-screen triangle's vertex shader, linked into every program. */
  readonly vertexShader: WebGLShader;
  readonly quality: Quality;
  /** The frame size in real pixels. */
  readonly width: number;
  readonly height: number;
}

/** Texture units, fixed so every effect finds its inputs in the same place. */
const UNIT_INPUT = 0;
const UNIT_INPUT_B = 1;
const UNIT_FEEDBACK = 2;

/** A linked effect with the locations of its built-in uniforms looked up once. */
interface EffectProgram {
  readonly program: WebGLProgram;
  readonly uniforms: Readonly<Record<BuiltinUniform, WebGLUniformLocation | null>>;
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
  private usesInputB = false;

  constructor(private readonly gl: WebGL2RenderingContext) {}

  /** Whether the pass has a program and can draw. */
  get ready(): boolean {
    return this.effect !== null;
  }

  /** Whether the shader reads the second media input. */
  get readsInputB(): boolean {
    return this.usesInputB;
  }

  /**
   * Compile a shader and switch to it. If it fails, the previous program keeps
   * running and the compiler's log is returned.
   */
  compile(source: string, environment: PassEnvironment): ShaderResult {
    const { gl } = this;
    const compiled = assembleFragmentSource(source, environment.quality);
    const linked = linkProgram(gl, environment.vertexShader, compiled);
    if (!linked.ok) {
      return { ok: false, compiled, log: linked.log };
    }

    if (this.effect) {
      gl.deleteProgram(this.effect.program);
    }
    this.effect = { program: linked.program, uniforms: lookUpBuiltins(gl, linked.program) };
    this.source = source;
    this.usesInputB = /\buInputB\b/.test(source);
    // A new program has new uniform locations, so the old ones are stale.
    this.resolveUniforms();

    // Feedback textures cost memory, so a pass has them only while its shader
    // mentions `uFeedback`.
    const wantsFeedback = /\buFeedback\b/.test(source);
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
    return { ok: true, compiled };
  }

  /**
   * Build the pass again after the browser restores a lost context. Everything
   * it held on the GPU went with the old context, so there is nothing to delete.
   */
  rebuild(environment: PassEnvironment): void {
    this.effect = null;
    this.feedback = null;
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
   * Run the effect and return the texture that holds its result. A feedback
   * effect draws into its own texture, which must survive until the next
   * frame; every other effect draws into `shared`.
   */
  draw(
    shared: RenderTarget,
    input: WebGLTexture,
    inputB: WebGLTexture,
    frame: FrameInputs,
  ): WebGLTexture {
    const { gl, effect, feedback } = this;
    if (!effect) {
      return input;
    }
    const target = feedback ? feedback.next : shared;

    gl.bindFramebuffer(gl.FRAMEBUFFER, target.framebuffer);
    gl.viewport(0, 0, target.width, target.height);
    gl.useProgram(effect.program);

    gl.activeTexture(gl.TEXTURE0 + UNIT_INPUT);
    gl.bindTexture(gl.TEXTURE_2D, input);
    gl.uniform1i(effect.uniforms.uInput, UNIT_INPUT);

    gl.activeTexture(gl.TEXTURE0 + UNIT_INPUT_B);
    gl.bindTexture(gl.TEXTURE_2D, inputB);
    gl.uniform1i(effect.uniforms.uInputB, UNIT_INPUT_B);

    if (feedback) {
      gl.activeTexture(gl.TEXTURE0 + UNIT_FEEDBACK);
      gl.bindTexture(gl.TEXTURE_2D, feedback.previous.texture);
      gl.uniform1i(effect.uniforms.uFeedback, UNIT_FEEDBACK);
    }

    gl.uniform2f(effect.uniforms.uResolution, target.width, target.height);
    gl.uniform1f(effect.uniforms.uTime, frame.time);
    gl.uniform2f(effect.uniforms.uMouse, frame.mouseX, frame.mouseY);
    gl.uniform1f(effect.uniforms.uProgress, frame.progress);

    for (const uniform of this.boundUniforms) {
      applyUniform(gl, uniform);
    }

    gl.drawArrays(gl.TRIANGLES, 0, 3);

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

/**
 * Find where each built-in uniform lives in a program. Looking these up once
 * at link time keeps string lookups out of the render loop. A uniform the
 * shader does not use has no location, and setting it is a harmless no-op.
 */
function lookUpBuiltins(
  gl: WebGL2RenderingContext,
  program: WebGLProgram,
): Record<BuiltinUniform, WebGLUniformLocation | null> {
  const locate = (name: BuiltinUniform): WebGLUniformLocation | null =>
    gl.getUniformLocation(program, name);
  return {
    uInput: locate('uInput'),
    uInputB: locate('uInputB'),
    uFeedback: locate('uFeedback'),
    uResolution: locate('uResolution'),
    uTime: locate('uTime'),
    uMouse: locate('uMouse'),
    uProgress: locate('uProgress'),
  };
}
