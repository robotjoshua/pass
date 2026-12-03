import type { InputSlot, MediaInput } from '../media/media-input';
import fitFragmentSource from './fit.frag?raw';
import fullscreenVertexSource from './fullscreen.vert?raw';
import type { BuiltinUniform, Quality } from './prelude';
import { assembleFragmentSource } from './prelude';
import { RenderTarget } from './render-target';
import { compileShader, linkProgram } from './shader-program';
import { createBlackTexture, createTexture, hasPixels, uploadMedia } from './texture';
import type { BoundUniform, UniformBinding } from './uniforms';
import { applyUniform, storeValue } from './uniforms';

/** Values that change from frame to frame and are passed to every effect. */
export interface FrameInputs {
  /** Seconds since the render loop started. */
  time: number;
  /** Pointer position, 0–1 from the left edge. */
  mouseX: number;
  /** Pointer position, 0–1 from the bottom edge. */
  mouseY: number;
  /** Transition progress, 0–1. */
  progress: number;
}

/**
 * The outcome of compiling an effect. `compiled` is the exact text that was
 * sent to the GPU, prelude included, whether or not it compiled.
 */
export type ShaderResult =
  | { readonly ok: true; readonly compiled: string }
  | { readonly ok: false; readonly compiled: string; readonly log: string };

/** Texture units, fixed so every effect finds its inputs in the same place. */
const UNIT_INPUT = 0;
const UNIT_INPUT_B = 1;

/** A compiled effect with the locations of its built-in uniforms looked up once. */
interface EffectProgram {
  readonly program: WebGLProgram;
  readonly uniforms: Readonly<Record<BuiltinUniform, WebGLUniformLocation | null>>;
  /** Whether the shader reads the second input, so PASS can skip preparing it. */
  readonly usesInputB: boolean;
}

/** The internal program that crops media to the frame. */
interface FitProgram {
  readonly program: WebGLProgram;
  readonly media: WebGLUniformLocation | null;
  readonly scale: WebGLUniformLocation | null;
}

/** GPU state for one media input. */
interface SlotResources {
  /** The media at its own pixel size. */
  readonly texture: WebGLTexture;
  /** The media cropped to the frame; this is what effects read. */
  readonly fitted: RenderTarget;
  /** True once `texture` holds pixels. */
  uploaded: boolean;
  /** True when `fitted` must be redrawn: new pixels or a new frame size. */
  stale: boolean;
  /** True once `fitted` holds a picture. */
  ready: boolean;
}

/** Everything that lives on the GPU and must be rebuilt after a context loss. */
interface GpuResources {
  readonly triangle: WebGLVertexArrayObject;
  readonly vertexShader: WebGLShader;
  readonly fit: FitProgram;
  readonly black: WebGLTexture;
  readonly slots: Readonly<Record<InputSlot, SlotResources>>;
  effect: EffectProgram | null;
}

/**
 * Draws one effect over the media inputs.
 *
 * Each frame is two draws. First an internal "fit" pass crops each media
 * input to the frame and stores it in a texture. Then the effect pass reads
 * those textures and draws to the screen. Later stages extend the second step
 * into a chain of passes.
 */
export class Renderer {
  private gpu: GpuResources;
  private readonly inputs: Record<InputSlot, MediaInput | null> = { a: null, b: null };
  private readonly listeners = new AbortController();
  private readonly quality: Quality = 'high';
  /** The last shader that compiled, kept so it can be rebuilt after a context loss. */
  private effectSource: string | null = null;
  /** The values of the effect's own uniforms, as last set by the controls. */
  private bindings: UniformBinding[] = [];
  /** The same values, resolved against the current program for the render loop. */
  private boundUniforms: BoundUniform[] = [];
  private contextLost = false;

  /** Create a renderer for a canvas, or return null if WebGL2 is unavailable. */
  static create(canvas: HTMLCanvasElement): Renderer | null {
    const gl = canvas.getContext('webgl2', {
      // Every pass covers the whole frame with one triangle, so there are no
      // geometry edges to smooth and no depth to test.
      antialias: false,
      depth: false,
      stencil: false,
      alpha: false,
      powerPreference: 'high-performance',
    });
    return gl ? new Renderer(canvas, gl) : null;
  }

  private constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly gl: WebGL2RenderingContext,
  ) {
    this.gpu = createGpuResources(gl, canvas.width, canvas.height);

    const { signal } = this.listeners;
    canvas.addEventListener(
      'webglcontextlost',
      (event) => {
        // Cancelling the event tells the browser PASS will rebuild itself.
        event.preventDefault();
        this.contextLost = true;
      },
      { signal },
    );
    canvas.addEventListener(
      'webglcontextrestored',
      () => {
        this.restore();
      },
      { signal },
    );
  }

  /** Name of the graphics card and driver, for diagnostics. */
  describeGpu(): string {
    const info = this.gl.getExtension('WEBGL_debug_renderer_info');
    const name: unknown = this.gl.getParameter(
      info ? info.UNMASKED_RENDERER_WEBGL : this.gl.RENDERER,
    );
    return typeof name === 'string' ? name : 'Unknown GPU';
  }

  /**
   * Use a media input for a slot, or pass null to clear it. The caller keeps
   * ownership of the input and disposes it when it is replaced.
   */
  setInput(slot: InputSlot, input: MediaInput | null): void {
    this.inputs[slot] = input;
    const resources = this.gpu.slots[slot];
    resources.uploaded = false;
    resources.stale = true;
    resources.ready = false;
  }

  /**
   * Compile an effect shader and switch to it. If it fails, the previous
   * effect keeps running and the compiler's log is returned.
   */
  setShader(source: string): ShaderResult {
    const result = this.buildEffect(source);
    if (!result.ok) {
      return result;
    }
    if (this.gpu.effect) {
      this.gl.deleteProgram(this.gpu.effect.program);
    }
    this.gpu.effect = result.effect;
    this.effectSource = source;
    // A new program has new uniform locations, so the old ones are stale.
    this.resolveUniforms();
    return { ok: true, compiled: result.compiled };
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

  /** Set the size of the frame in real pixels. */
  resize(width: number, height: number): void {
    if (width === this.canvas.width && height === this.canvas.height) {
      return;
    }
    this.canvas.width = width;
    this.canvas.height = height;
    for (const slot of Object.values(this.gpu.slots)) {
      slot.fitted.resize(width, height);
      slot.stale = true;
    }
  }

  /** Draw one frame. */
  render(frame: FrameInputs): void {
    const { gl, gpu, canvas } = this;
    const { effect } = gpu;
    if (this.contextLost || !effect) {
      return;
    }

    gl.bindVertexArray(gpu.triangle);

    // Step 1: bring each input the effect reads up to date.
    const inputA = this.prepareInput('a') ?? gpu.black;
    const inputB = (effect.usesInputB ? this.prepareInput('b') : null) ?? inputA;

    // Step 2: run the effect, drawing to the screen.
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.useProgram(effect.program);

    gl.activeTexture(gl.TEXTURE0 + UNIT_INPUT);
    gl.bindTexture(gl.TEXTURE_2D, inputA);
    gl.uniform1i(effect.uniforms.uInput, UNIT_INPUT);

    gl.activeTexture(gl.TEXTURE0 + UNIT_INPUT_B);
    gl.bindTexture(gl.TEXTURE_2D, inputB);
    gl.uniform1i(effect.uniforms.uInputB, UNIT_INPUT_B);

    gl.uniform2f(effect.uniforms.uResolution, canvas.width, canvas.height);
    gl.uniform1f(effect.uniforms.uTime, frame.time);
    gl.uniform2f(effect.uniforms.uMouse, frame.mouseX, frame.mouseY);
    gl.uniform1f(effect.uniforms.uProgress, frame.progress);

    for (const uniform of this.boundUniforms) {
      applyUniform(gl, uniform);
    }

    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  /** Release every GPU resource and stop listening for context events. */
  dispose(): void {
    this.listeners.abort();
    const { gl, gpu } = this;
    if (gpu.effect) {
      gl.deleteProgram(gpu.effect.program);
    }
    for (const slot of Object.values(gpu.slots)) {
      gl.deleteTexture(slot.texture);
      slot.fitted.dispose();
    }
    gl.deleteTexture(gpu.black);
    gl.deleteProgram(gpu.fit.program);
    gl.deleteShader(gpu.vertexShader);
    gl.deleteVertexArray(gpu.triangle);
  }

  /**
   * Make sure a slot's fitted texture is current and return it, or return
   * null if the slot has nothing to show yet.
   */
  private prepareInput(slot: InputSlot): WebGLTexture | null {
    const input = this.inputs[slot];
    if (!input) {
      return null;
    }
    const { gl, gpu } = this;
    const resources = gpu.slots[slot];

    // Stills are uploaded once; video and webcam are re-read every frame.
    if ((input.dynamic || !resources.uploaded) && hasPixels(input)) {
      uploadMedia(gl, resources.texture, input);
      resources.uploaded = true;
      resources.stale = true;
    }

    if (resources.uploaded && resources.stale) {
      const { fitted } = resources;
      const frameAspect = fitted.width / fitted.height;
      const mediaAspect = input.width / input.height;

      gl.bindFramebuffer(gl.FRAMEBUFFER, fitted.framebuffer);
      gl.viewport(0, 0, fitted.width, fitted.height);
      gl.useProgram(gpu.fit.program);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, resources.texture);
      gl.uniform1i(gpu.fit.media, 0);
      // Cover the frame: show the full picture along the axis that fits and
      // crop the other. A picture wider than the frame loses its sides; a
      // taller one loses its top and bottom.
      gl.uniform2f(
        gpu.fit.scale,
        Math.min(1, frameAspect / mediaAspect),
        Math.min(1, mediaAspect / frameAspect),
      );
      gl.drawArrays(gl.TRIANGLES, 0, 3);

      resources.stale = false;
      resources.ready = true;
    }

    return resources.ready ? resources.fitted.texture : null;
  }

  private buildEffect(
    source: string,
  ):
    | { readonly ok: true; readonly compiled: string; readonly effect: EffectProgram }
    | { readonly ok: false; readonly compiled: string; readonly log: string } {
    const { gl, gpu } = this;
    const compiled = assembleFragmentSource(source, this.quality);
    const linked = linkProgram(gl, gpu.vertexShader, compiled);
    if (!linked.ok) {
      return { ok: false, compiled, log: linked.log };
    }

    const { program } = linked;
    return {
      ok: true,
      compiled,
      effect: {
        program,
        uniforms: lookUpBuiltins(gl, program),
        usesInputB: /\buInputB\b/.test(source),
      },
    };
  }

  /**
   * Find where each of the effect's own uniforms lives in the current program.
   * Asking the GPU for a location is slow, so it happens here, when the program
   * or the set of uniforms changes, and never while drawing a frame.
   */
  private resolveUniforms(): void {
    const { gl } = this;
    const program = this.gpu.effect?.program;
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

  /** Rebuild everything on the GPU after the browser restores a lost context. */
  private restore(): void {
    this.gpu = createGpuResources(this.gl, this.canvas.width, this.canvas.height);
    if (this.effectSource !== null) {
      const result = this.buildEffect(this.effectSource);
      this.gpu.effect = result.ok ? result.effect : null;
    }
    this.resolveUniforms();
    this.contextLost = false;
  }
}

function createGpuResources(
  gl: WebGL2RenderingContext,
  width: number,
  height: number,
): GpuResources {
  const vertex = compileShader(gl, gl.VERTEX_SHADER, fullscreenVertexSource);
  if (!vertex.ok) {
    throw new Error(`The full-screen vertex shader failed to compile: ${vertex.log}`);
  }
  const fit = linkProgram(gl, vertex.shader, fitFragmentSource);
  if (!fit.ok) {
    throw new Error(`The fit shader failed to compile: ${fit.log}`);
  }

  return {
    // The triangle's corners come from the vertex number, so this vertex
    // array has no buffers attached. WebGL2 still needs one bound to draw.
    triangle: gl.createVertexArray(),
    vertexShader: vertex.shader,
    fit: {
      program: fit.program,
      media: gl.getUniformLocation(fit.program, 'uMedia'),
      scale: gl.getUniformLocation(fit.program, 'uScale'),
    },
    black: createBlackTexture(gl),
    slots: {
      a: createSlotResources(gl, width, height),
      b: createSlotResources(gl, width, height),
    },
    effect: null,
  };
}

function createSlotResources(
  gl: WebGL2RenderingContext,
  width: number,
  height: number,
): SlotResources {
  return {
    texture: createTexture(gl),
    fitted: new RenderTarget(gl, width, height),
    uploaded: false,
    stale: true,
    ready: false,
  };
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
