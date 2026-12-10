import type { DepthWhite, FitMode, InputSlot, MediaInput } from '../media/media-input';
import type { FieldView } from '../stack/fields';
import type { Layer, Source } from '../stack/layer';
import blendFragmentSource from './blend.frag?raw';
import type { PassEnvironment, ShaderResult } from './effect-pass';
import { EffectPass } from './effect-pass';
import fieldViewFragmentSource from './field-view.frag?raw';
import fitFragmentSource from './fit.frag?raw';
import type { FrameInputs } from './frame-inputs';
import { frameDelta, frameTicks } from './frame-inputs';
import type { PictureRef, PlannedStep } from './frame-plan';
import { BLACK, FIRST_STEP, MEDIA_A, MEDIA_B, MEDIA_DEPTH, planFrame } from './frame-plan';
import fullscreenVertexSource from './fullscreen.vert?raw';
import { GpuTimer } from './gpu-timer';
import { ModelPass } from './model-pass';
import pointFragmentSource from './point.frag?raw';
import type { Quality } from './prelude';
import type { RenderTargetFormat } from './render-target';
import { RenderTarget, chainFormat } from './render-target';
import { compileShader, linkProgram } from './shader-program';
import { createBlackTexture, createTexture, hasPixels, uploadMedia } from './texture';
import type { UniformBinding } from './uniforms';

/** The internal program that crops media to the frame and copies to the screen. */
interface FitProgram {
  readonly program: WebGLProgram;
  readonly media: WebGLUniformLocation | null;
  readonly scale: WebGLUniformLocation | null;
  readonly invert: WebGLUniformLocation | null;
}

/** The internal program that draws a field so it can be read. */
interface FieldViewProgram {
  readonly program: WebGLProgram;
  readonly field: WebGLUniformLocation | null;
  readonly view: WebGLUniformLocation | null;
  readonly scale: WebGLUniformLocation | null;
}

/** The number each way of drawing a field goes by in `field-view.frag`. */
const FIELD_VIEW_INDEX: Readonly<Record<FieldView, number>> = {
  picture: 0,
  amount: 1,
  signed: 2,
  vector: 3,
  heat: 4,
};

/**
 * A node output shown on the screen in place of the stack's result, drawn so
 * its quantity can be read: the field view.
 */
export interface Inspection {
  readonly source: Source;
  readonly view: FieldView;
  /** The value drawn at full strength. */
  readonly scale: number;
}

/** The internal program that lays a layer over the picture beneath it. */
interface BlendProgram {
  readonly program: WebGLProgram;
  readonly base: WebGLUniformLocation | null;
  readonly layer: WebGLUniformLocation | null;
  readonly opacity: WebGLUniformLocation | null;
  readonly mode: WebGLUniformLocation | null;
  readonly mask: WebGLUniformLocation | null;
  readonly maskRead: WebGLUniformLocation | null;
  readonly maskInvert: WebGLUniformLocation | null;
  readonly maskLevels: WebGLUniformLocation | null;
  readonly showMask: WebGLUniformLocation | null;
}

/** GPU state for one media input. */
interface SlotResources {
  /** The media at its own pixel size. */
  readonly texture: WebGLTexture;
  /** The media cropped to the frame; this is what effects read. */
  readonly fitted: RenderTarget;
  /** True once `texture` holds pixels. */
  uploaded: boolean;
  /** The size `texture` was allocated at, so a picture of that size can reuse it. */
  textureWidth: number;
  textureHeight: number;
  /** The input's revision when its pixels were last uploaded. */
  revision: number;
  /** True when `fitted` must be redrawn: new pixels or a new frame size. */
  stale: boolean;
  /** True once `fitted` holds a picture. */
  ready: boolean;
  /** Draws the slot's 3D model, while the slot holds one. */
  model: ModelPass | null;
}

/** A picture read back from the GPU. */
export interface InputPixels {
  readonly width: number;
  readonly height: number;
  /** Red, green, blue and alpha for each pixel, bottom row first. */
  readonly pixels: Uint8Array;
}

/** Everything that lives on the GPU and must be rebuilt after a context loss. */
interface GpuResources {
  readonly triangle: WebGLVertexArrayObject;
  readonly vertexShader: WebGLShader;
  /** The fragment shader every particle effect is linked with. */
  readonly pointShader: WebGLShader;
  readonly fit: FitProgram;
  readonly blend: BlendProgram;
  readonly fieldView: FieldViewProgram;
  readonly black: WebGLTexture;
  readonly slots: Readonly<Record<InputSlot, SlotResources>>;
  /** The textures passes draw into, as many as the frame's plan calls for. */
  readonly pool: RenderTarget[];
  /** Holds an effect's raw output while the blend pass mixes it over its input. */
  readonly scratch: RenderTarget;
  /** Times passes on the GPU, or null where the browser cannot. */
  readonly timer: GpuTimer | null;
  /**
   * How every picture passed from one pass to the next is stored, and every
   * texture a pass keeps of its own: in half floats where the browser can
   * draw into them, which is nearly everywhere, and in bytes elsewhere. The
   * fitted inputs are bytes either way, because media arrives in 8 bits.
   */
  readonly format: RenderTargetFormat;
}

/** What one layer costs to draw. */
export interface PassCost {
  readonly layerId: string;
  /**
   * The GPU time the layer takes each frame in milliseconds, its blend
   * included, or null if it has not been measured. Layers are measured only
   * while pass timing is on.
   */
  readonly milliseconds: number | null;
}

/** What a frame costs to draw. */
export interface FrameCost {
  /** Whether this browser can time the GPU. Without that, nothing has a time. */
  readonly timed: boolean;
  /**
   * The GPU time of everything the frame draws in milliseconds, up to and
   * including the copy to the screen, or null if it has not been measured.
   */
  readonly milliseconds: number | null;
  /**
   * How many draws the frame takes: one for each effect that runs, one more
   * for each blend, for each level a pyramid effect goes down and comes back
   * up and for each draw an iterate effect makes before its result, and one
   * to copy the result to the screen.
   */
  readonly draws: number;
  /**
   * How many pixels those draws fill, in frames. A full-size draw counts as
   * 1, as each draw of an iterate pass does, and a pyramid level as a
   * quarter, a sixteenth and so on.
   */
  readonly coverage: number;
  /** The layers the frame draws, in the order they run. */
  readonly passes: readonly PassCost[];
  /**
   * What the frame keeps on the GPU, in bytes, worked out from the sizes and
   * formats of its textures and buffers: the fitted inputs, the pictures
   * between passes, and what each pass keeps of its own. Drivers add their
   * own overhead, which no browser reports.
   */
  readonly bytes: number;
}

/**
 * How many of the latest measurements of each GPU time are kept. The figure
 * reported is their median, the middle one. Other programs share the GPU, and
 * now and then one of them lands inside a measurement and makes it far too
 * long. A median ignores those; an average would be dragged up by each one.
 */
const SAMPLES = 5;

/** A planned step with what the renderer needs to draw it. */
interface Step extends PlannedStep {
  readonly pass: EffectPass;
  /** The textures for the step's inputs, filled in afresh every frame. */
  readonly textures: WebGLTexture[];
}

/** What a frame draws, worked out whenever the stack changes. */
interface FramePlan {
  readonly steps: readonly Step[];
  /** Every picture of the frame being drawn, filled in as the frame runs. */
  readonly pictures: WebGLTexture[];
  /** The picture that goes to the screen. */
  readonly output: PictureRef;
  /** Whether anything in the frame reads each media input. */
  readonly reads: Readonly<Record<InputSlot, boolean>>;
  /**
   * GPU times in milliseconds. Each thing that is timed has a row of
   * `SAMPLES` measurements: one row for each step, in the order the steps
   * run, and then one for the frame as a whole. A place that has not been
   * filled yet holds NaN.
   */
  readonly samples: Float32Array;
  /** Where in each row the next measurement goes. */
  readonly cursors: Uint8Array;
}

const EMPTY_PLAN: FramePlan = {
  steps: [],
  pictures: [],
  output: BLACK,
  reads: { a: false, b: false, depth: false },
  samples: new Float32Array(SAMPLES).fill(Number.NaN),
  cursors: new Uint8Array(1),
};

/** Names a step across plans, so its measured time survives a change to the stack. */
function stepKey(step: Step): string {
  return `${step.layerId}:${step.output}`;
}

/**
 * Draws the effect stack over the media inputs.
 *
 * The stack is a graph: each layer is a node, and wires say which picture
 * feeds each input. A frame has three parts. First an internal "fit" pass
 * crops each media input to the frame. Then every node the output depends on
 * runs, each after the nodes that feed it: its effect reads its inputs and
 * draws a new picture, and if the layer has an opacity or a blend mode, a
 * blend pass mixes that over the node's main input. Last, the picture wired
 * to the output is copied to the screen.
 */
export class Renderer {
  /** The blend pass's fragment shader, exactly as it is sent to the GPU. */
  static readonly blendSource: string = blendFragmentSource;
  /** The fragment shader that draws each particle, exactly as it is sent to the GPU. */
  static readonly pointSource: string = pointFragmentSource;

  private gpu: GpuResources;
  private readonly inputs: Record<InputSlot, MediaInput | null> = {
    a: null,
    b: null,
    depth: null,
  };
  private readonly fits: Record<InputSlot, FitMode> = { a: 'fill', b: 'fill', depth: 'fill' };
  private depthWhite: DepthWhite = 'near';
  private readonly listeners = new AbortController();
  private quality: Quality = 'high';
  /** One pass per layer, by layer id. */
  private readonly passes = new Map<string, EffectPass>();
  /** The stack as last given to `setStack`. */
  private layers: readonly Layer[] = [];
  /** What the finished picture is read from, as last given to `setStack`. */
  private output: Source | null = null;
  /** What a frame draws. Rebuilt whenever the stack changes. */
  private frame: FramePlan = EMPTY_PLAN;
  /** Whether each step is timed by itself, as well as the frame as a whole. */
  private passTiming = false;
  /** Which row of the plan's `samples` was measured last. They take turns. */
  private timedLast = 0;
  /** The time of the frame drawn last, or null before the first. */
  private shownTime: number | null = null;
  /** The node output shown in place of the result, or null for the result. */
  private inspection: Inspection | null = null;
  /** The layer whose mask is shown in place of the result, or null. */
  private maskView: string | null = null;
  /** Where the before-and-after split is, 0-1 from the left, or null for none. */
  private compareSplit: number | null = null;
  /** Time left over from earlier frames that did not make a whole tick. */
  private carried = 0;
  /** Counts the frames drawn; see `FrameClock`. */
  private serial = 0;
  private contextLost = false;

  /** Create a renderer for a canvas, or return null if WebGL2 is unavailable. */
  static create(canvas: HTMLCanvasElement): Renderer | null {
    const gl = canvas.getContext('webgl2', {
      // Every effect covers the whole frame with one triangle, so the canvas
      // has no geometry edges to smooth and no depth to test. A 3D model is
      // drawn into buffers of its own that have both (see `ModelPass`).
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
    this.followModel(slot);
  }

  /**
   * Read back the picture a slot gives the effects, at the size of the
   * frame, or null while the slot has nothing to show. An export uses this
   * to carry a still of a 3D model, which has no picture of its own to copy.
   */
  readInput(slot: InputSlot): InputPixels | null {
    const { gl, gpu } = this;
    if (this.contextLost) {
      return null;
    }
    gl.bindVertexArray(gpu.triangle);
    if (!this.prepareInput(slot)) {
      return null;
    }
    const { fitted } = gpu.slots[slot];
    const pixels = new Uint8Array(fitted.width * fitted.height * 4);
    gl.bindFramebuffer(gl.FRAMEBUFFER, fitted.framebuffer);
    gl.readPixels(0, 0, fitted.width, fitted.height, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
    return { width: fitted.width, height: fitted.height, pixels };
  }

  /** Choose whether a slot's picture fills the frame or shows whole. */
  setInputFit(slot: InputSlot, fit: FitMode): void {
    this.fits[slot] = fit;
    this.gpu.slots[slot].stale = true;
  }

  /**
   * Say which end of the depth map is close to the camera. Effects always
   * read `uDepth` as distance, 0 nearest and 1 farthest, so a map that draws
   * near things white is turned into its negative as it is fitted.
   */
  setDepthWhite(white: DepthWhite): void {
    this.depthWhite = white;
    this.gpu.slots.depth.stale = true;
  }

  /**
   * Follow the stack: which layers exist, how they are wired, what the output
   * reads, and each layer's bypass, opacity and blend mode. Passes for layers
   * that have gone are released.
   */
  setStack(layers: readonly Layer[], output: Source | null): void {
    this.layers = layers;
    this.output = output;
    for (const [id, pass] of this.passes) {
      if (!layers.some((layer) => layer.id === id)) {
        pass.dispose();
        this.passes.delete(id);
      }
    }
    this.plan();
  }

  /**
   * Compile a layer's shader and switch that layer to it. If it fails, the
   * layer keeps running its previous shader and the compiler's log is returned.
   */
  compileLayer(id: string, source: string): ShaderResult {
    const result = this.passFor(id).compile(source, this.environment());
    // A layer that has just compiled for the first time joins the frame.
    this.plan();
    return result;
  }

  /** Replace the values of all of a layer's own uniforms. */
  setUniforms(id: string, bindings: readonly UniformBinding[]): void {
    this.passFor(id).setUniforms(bindings);
  }

  /** Change the value of one of a layer's uniforms. */
  setUniform(id: string, binding: UniformBinding): void {
    this.passFor(id).setUniform(binding);
  }

  /**
   * Move a float uniform for the frames to come, leaving the value the
   * controls set in place. Meant to be called every frame.
   */
  driveUniform(id: string, name: string, value: number): void {
    this.passes.get(id)?.driveUniform(name, value);
  }

  /**
   * Give one layer a transition progress of its own for the frames to come,
   * or pass null to let it follow the frame's progress again.
   */
  driveProgress(id: string, value: number | null): void {
    this.passes.get(id)?.driveProgress(value);
  }

  /**
   * Choose between the full version of every effect and a cheaper one.
   * Quality is a compile-time switch, a `#define` in the prelude that shaders
   * branch on, so each layer is compiled again from the last source that
   * worked. Nothing is decided per pixel while drawing.
   */
  setQuality(quality: Quality): void {
    if (quality === this.quality) {
      return;
    }
    this.quality = quality;
    const environment = this.environment();
    for (const pass of this.passes.values()) {
      pass.recompile(environment);
    }
    this.plan();
  }

  /**
   * Show a node output in place of the stack's result, drawn as a field, or
   * pass null to show the result again. Only the passes that output depends
   * on run while it is shown.
   */
  setInspection(inspection: Inspection | null): void {
    this.inspection = inspection;
    this.plan();
  }

  /**
   * Show a layer's mask in place of the stack's result, in grey after its
   * levels and invert, or pass null to show the result again. The result is
   * shown while the layer has no mask or the output does not depend on it.
   */
  setMaskView(layerId: string | null): void {
    this.maskView = layerId;
  }

  /**
   * Show input A, before any effect, to the left of a vertical split, with
   * the result to the right of it, or pass null to show the result alone.
   */
  setCompare(split: number | null): void {
    this.compareSplit = split === null ? null : Math.min(1, Math.max(0, split));
  }

  /**
   * Start time again for every pass: simulations draw their starting state
   * on the next frame, kept frames and feedback are cleared, and the next
   * frame is taken to be the first.
   */
  restart(): void {
    for (const pass of this.passes.values()) {
      pass.restart();
    }
    this.shownTime = null;
    this.carried = 0;
  }

  /**
   * Turn the timing of single layers on or off. The frame as a whole is
   * always timed, and that costs nothing worth mentioning. Timing one layer
   * means making the GPU finish everything before it, and then the layer
   * itself, before it moves on. That stops it overlapping work the way it
   * normally would, so it is done only while someone is looking at the
   * figures.
   */
  setPassTiming(enabled: boolean): void {
    this.passTiming = enabled;
  }

  /**
   * Report what the frame costs. This builds a new list, so call it a few
   * times a second for a readout and never once per frame.
   */
  measure(): FrameCost {
    const { steps, samples } = this.frame;
    /** The middle one of a row's measurements, or null if it has none yet. */
    const known = (row: number): number | null => {
      const taken = [...samples.subarray(row * SAMPLES, (row + 1) * SAMPLES)]
        .filter((sample) => !Number.isNaN(sample))
        .sort((a, b) => a - b);
      return taken[Math.floor(taken.length / 2)] ?? null;
    };
    const passes: PassCost[] = [];
    let draws = 1;
    let coverage = 1;
    steps.forEach((step, index) => {
      const levels = step.pass.pyramidLevels;
      // A pyramid of N levels is N draws down and N - 1 back up, and an
      // iterate pass draws N times before its result.
      // A simulation draws its steps once a tick, which is once a frame at
      // 60 frames a second, however many of its outputs are drawn.
      const firstDraw = steps.findIndex((other) => other.layerId === step.layerId) === index;
      draws +=
        (step.blended ? 2 : 1) +
        Math.max(0, levels * 2 - 1) +
        step.pass.iterations +
        (firstDraw ? step.pass.simulationSteps : 0);
      coverage += step.pass.coverage + (step.blended ? 1 : 0);
      const milliseconds = known(index);
      // A node with several outputs runs once for each one in use. Its steps
      // are added up, so every layer has one figure.
      const at = passes.findIndex((cost) => cost.layerId === step.layerId);
      const listed = passes[at];
      if (!listed) {
        passes.push({ layerId: step.layerId, milliseconds });
      } else if (listed.milliseconds !== null && milliseconds !== null) {
        passes[at] = { ...listed, milliseconds: listed.milliseconds + milliseconds };
      } else {
        passes[at] = { ...listed, milliseconds: null };
      }
    });
    const { gpu, canvas } = this;
    const texel = gpu.format === 'half' ? 8 : 4;
    const frameArea = canvas.width * canvas.height;
    let bytes = (gpu.pool.length + 1) * frameArea * texel + 3 * frameArea * 4;
    for (const pass of this.passes.values()) {
      bytes += pass.bytes;
    }
    return {
      timed: this.gpu.timer !== null,
      milliseconds: known(steps.length),
      draws,
      coverage,
      passes,
      bytes,
    };
  }

  /** Set the size of the frame in real pixels. */
  resize(width: number, height: number): void {
    if (width === this.canvas.width && height === this.canvas.height) {
      return;
    }
    this.canvas.width = width;
    this.canvas.height = height;

    const { gpu } = this;
    for (const slot of Object.values(gpu.slots)) {
      slot.fitted.resize(width, height);
      slot.stale = true;
    }
    for (const target of gpu.pool) {
      target.resize(width, height);
    }
    gpu.scratch.resize(width, height);
    for (const pass of this.passes.values()) {
      pass.resize(width, height);
    }
  }

  /** Draw one frame. */
  render(frame: FrameInputs): void {
    const { gl, gpu } = this;
    if (this.contextLost) {
      return;
    }
    const { steps, pictures, output, reads, samples, cursors } = this.frame;
    const { timer } = gpu;
    const delta = frameDelta(frame.time, this.shownTime);
    this.shownTime = frame.time;
    const { ticks, carried } = frameTicks(this.carried, delta);
    this.carried = carried;
    this.serial += 1;
    const clock = { serial: this.serial, delta, ticks };

    // The GPU timer measures one stretch of drawing at a time and answers a
    // few frames later. So each frame times one thing, and only once the last
    // answer is in: the whole frame or, with pass timing on, the frame and
    // each step in turn. `timed` is that thing's row in `samples`, where the
    // steps come first and the whole frame last, and `sampleAt` is the place
    // in that row the measurement will be written.
    timer?.collect();
    let timed = -1;
    let sampleAt = 0;
    if (timer?.free === true) {
      timed = this.passTiming ? (this.timedLast + 1) % (steps.length + 1) : steps.length;
      this.timedLast = timed;
      const cursor = cursors[timed] ?? 0;
      sampleAt = timed * SAMPLES + cursor;
      cursors[timed] = (cursor + 1) % SAMPLES;
    }
    if (timer && timed === steps.length) {
      timer.begin(samples, sampleAt);
    }

    gl.bindVertexArray(gpu.triangle);

    // Part 1: bring each media input the frame reads up to date. With no
    // media in it, input A shows black, input B shows input A, and the depth
    // input reads black, which says everything is as near as can be.
    const compared = this.compareSplit !== null;
    const mediaA = (reads.a || reads.b || compared ? this.prepareInput('a') : null) ?? gpu.black;
    pictures[BLACK] = gpu.black;
    pictures[MEDIA_A] = mediaA;
    pictures[MEDIA_B] = (reads.b ? this.prepareInput('b') : null) ?? mediaA;
    pictures[MEDIA_DEPTH] = (reads.depth ? this.prepareInput('depth') : null) ?? gpu.black;

    // Part 2: run the steps. Each one finds its inputs among the media and
    // the results of earlier steps, and leaves its own result for later ones.
    for (let index = 0; index < steps.length; index += 1) {
      const step = steps[index];
      if (!step) {
        continue;
      }
      for (let input = 0; input < step.inputs.length; input += 1) {
        step.textures[input] = pictures[step.inputs[input] ?? BLACK] ?? gpu.black;
      }
      if (timer && index === timed) {
        // The GPU works through its queue some way behind the calls that fill
        // it, and overlaps one draw with the next. Timed as it stands, a
        // step's cost spills into the steps after it. Waiting for the queue
        // to empty before the step and again after it pins the cost to the
        // step that caused it.
        gl.finish();
        timer.begin(samples, sampleAt);
      }
      // A blended step draws its effect to one side first, so the blend pass
      // can read it together with the picture it goes over.
      const target = gpu.pool[step.target] ?? gpu.scratch;
      const drawn = step.pass.draw(
        step.blended ? gpu.scratch : target,
        step.textures,
        step.output,
        frame,
        clock,
      );
      if (step.blended) {
        this.drawBlend(
          target,
          pictures[step.base] ?? gpu.black,
          drawn,
          pictures[step.mask] ?? gpu.black,
          step,
        );
        pictures[FIRST_STEP + index] = target.texture;
      } else {
        pictures[FIRST_STEP + index] = drawn;
      }
      if (timer && index === timed) {
        gl.finish();
        timer.end();
      }
    }

    // Part 3: copy the finished picture to the screen, or draw the field
    // being inspected or the mask being viewed, and input A beside it while
    // comparing.
    const shown = pictures[output] ?? gpu.black;
    const masked = this.maskView === null ? undefined : this.maskedStep(this.maskView);
    if (masked) {
      this.presentMask(pictures[masked.mask] ?? gpu.black, masked);
    } else if (this.inspection) {
      this.presentField(shown, this.inspection);
    } else {
      this.present(shown);
    }
    if (this.compareSplit !== null) {
      this.presentBefore(mediaA, this.compareSplit);
    }
    if (timer && timed === steps.length) {
      timer.end();
    }
  }

  /** Release every GPU resource and stop listening for context events. */
  dispose(): void {
    this.listeners.abort();
    const { gl, gpu } = this;
    for (const pass of this.passes.values()) {
      pass.dispose();
    }
    this.passes.clear();
    this.frame = EMPTY_PLAN;
    for (const slot of Object.values(gpu.slots)) {
      gl.deleteTexture(slot.texture);
      slot.fitted.dispose();
      slot.model?.dispose();
    }
    for (const target of gpu.pool) {
      target.dispose();
    }
    gpu.scratch.dispose();
    gpu.timer?.dispose();
    gl.deleteTexture(gpu.black);
    gl.deleteProgram(gpu.fit.program);
    gl.deleteProgram(gpu.blend.program);
    gl.deleteProgram(gpu.fieldView.program);
    gl.deleteShader(gpu.vertexShader);
    gl.deleteShader(gpu.pointShader);
    gl.deleteVertexArray(gpu.triangle);
    // Give the context itself back. A browser keeps only a handful of WebGL
    // contexts and drops the oldest when a new one is made, so a renderer
    // made for a short job, such as a trial, must not leave its context
    // waiting for the garbage collector. The listeners are already gone, so
    // nothing tries to restore it.
    gl.getExtension('WEBGL_lose_context')?.loseContext();
  }

  private passFor(id: string): EffectPass {
    let pass = this.passes.get(id);
    if (!pass) {
      pass = new EffectPass(this.gl);
      this.passes.set(id, pass);
    }
    return pass;
  }

  private environment(): PassEnvironment {
    return {
      vertexShader: this.gpu.vertexShader,
      pointShader: this.gpu.pointShader,
      quality: this.quality,
      width: this.canvas.width,
      height: this.canvas.height,
      format: this.gpu.format,
      triangle: this.gpu.triangle,
    };
  }

  /**
   * Work out what a frame has to do, so the render loop only has to do it.
   * A layer that has never compiled has nothing to draw with and is skipped.
   */
  private plan(): void {
    const shown = this.inspection?.source ?? this.output;
    const { steps, output, reads, targets } = planFrame(this.layers, shown, (layer) => {
      const pass = this.passes.get(layer.id);
      return pass?.ready === true ? pass.traits : null;
    });
    const planned = steps.map((step): Step => {
      const pass = this.passes.get(step.layerId);
      if (!pass) {
        throw new Error(`The frame plan names a layer with no pass: ${step.layerId}.`);
      }
      return { ...step, pass, textures: [] };
    });

    // Textures are made and released here, never while drawing a frame.
    const { gl, canvas } = this;
    const { pool, format } = this.gpu;
    while (pool.length < targets) {
      pool.push(new RenderTarget(gl, canvas.width, canvas.height, format));
    }
    for (const spare of pool.splice(targets)) {
      spare.dispose();
    }

    // A step that was in the last plan keeps the time measured for it, so a
    // readout does not go blank each time a layer's opacity or wiring changes.
    // The time of the whole frame is kept too, and corrects itself.
    const previous = this.frame;
    const samples = new Float32Array((planned.length + 1) * SAMPLES).fill(Number.NaN);
    /** Copy a row of measurements from the last plan, if it had that row. */
    const keep = (row: number, before: number): void => {
      if (before >= 0) {
        samples.set(
          previous.samples.subarray(before * SAMPLES, (before + 1) * SAMPLES),
          row * SAMPLES,
        );
      }
    };
    planned.forEach((step, index) => {
      keep(
        index,
        previous.steps.findIndex((old) => stepKey(old) === stepKey(step)),
      );
    });
    keep(planned.length, previous.steps.length);

    this.frame = {
      steps: planned,
      pictures: [],
      output,
      reads,
      samples,
      cursors: new Uint8Array(planned.length + 1),
    };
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

    if (input.kind === 'model-depth') {
      // The depth of a model is written by that model's own draw, so the
      // two cannot fall out of step. Asking for the model brings both up to
      // date, whether or not anything reads the model's picture this frame.
      if (slot !== 'depth' || this.inputs[input.of]?.kind !== 'model') {
        return null;
      }
      this.prepareInput(input.of);
      return resources.ready ? resources.fitted.texture : null;
    }

    if (input.kind === 'model') {
      // A model has no pixels to upload and nothing to crop: it is drawn
      // straight into the texture a picture would be fitted into, and only
      // when its camera has moved or the frame has changed size.
      const { model } = resources;
      const depthInput = this.inputs.depth;
      const depth =
        depthInput?.kind === 'model-depth' && depthInput.of === slot ? gpu.slots.depth : null;
      if (
        model &&
        (resources.stale || input.revision !== resources.revision || depth?.stale === true)
      ) {
        model.draw(resources.fitted, input, depth?.fitted ?? null);
        // The model's meshes were bound to draw them. Every pass after this
        // one draws the full-screen triangle.
        gl.bindVertexArray(gpu.triangle);
        resources.revision = input.revision;
        resources.stale = false;
        resources.ready = true;
        if (depth) {
          depth.stale = false;
          depth.ready = true;
        }
      }
      return resources.ready ? resources.fitted.texture : null;
    }

    // A picture is uploaded when it says its pixels have changed: a still
    // once, a video each time it shows a new frame, not each time PASS draws.
    const changed = !resources.uploaded || input.revision !== resources.revision;
    if (changed && hasPixels(input)) {
      const sameSize =
        resources.uploaded &&
        input.width === resources.textureWidth &&
        input.height === resources.textureHeight;
      uploadMedia(gl, resources.texture, input, sameSize);
      resources.textureWidth = input.width;
      resources.textureHeight = input.height;
      resources.uploaded = true;
      resources.revision = input.revision;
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
      gl.uniform1i(gpu.fit.invert, slot === 'depth' && this.depthWhite === 'near' ? 1 : 0);
      // Fill: show the full picture along the axis that fits and crop the
      // other. A picture wider than the frame loses its sides; a taller one
      // loses its top and bottom. Whole: the other way round. The axis that
      // does not fit reads past the picture's edge, where the fit shader
      // gives black, so the picture shrinks until all of it shows.
      const limit = this.fits[slot] === 'whole' ? Math.max : Math.min;
      gl.uniform2f(
        gpu.fit.scale,
        limit(1, frameAspect / mediaAspect),
        limit(1, mediaAspect / frameAspect),
      );
      gl.drawArrays(gl.TRIANGLES, 0, 3);

      resources.stale = false;
      resources.ready = true;
    }

    return resources.ready ? resources.fitted.texture : null;
  }

  /** Mix a layer's output over the picture beneath it through its mask, into `target`. */
  private drawBlend(
    target: RenderTarget,
    base: WebGLTexture,
    layer: WebGLTexture,
    mask: WebGLTexture,
    step: Step,
  ): void {
    const { gl } = this;
    const { blend } = this.gpu;

    gl.bindFramebuffer(gl.FRAMEBUFFER, target.framebuffer);
    gl.viewport(0, 0, target.width, target.height);
    gl.useProgram(blend.program);

    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, base);
    gl.uniform1i(blend.base, 0);

    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, layer);
    gl.uniform1i(blend.layer, 1);

    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_2D, mask);
    gl.uniform1i(blend.mask, 2);

    gl.uniform1f(blend.opacity, step.opacity);
    gl.uniform1i(blend.mode, step.mode);
    this.setMaskUniforms(step);
    gl.uniform1i(blend.showMask, 0);

    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  /** Tell the blend program how a step reads its mask. */
  private setMaskUniforms(step: Step): void {
    const { gl } = this;
    const { blend } = this.gpu;
    gl.uniform1i(blend.maskRead, step.maskRead);
    gl.uniform1i(blend.maskInvert, step.maskInvert ? 1 : 0);
    gl.uniform2f(blend.maskLevels, step.maskLow, step.maskHigh);
  }

  /**
   * The step of this frame that draws a layer through a mask, if there is
   * one. A plain loop, since it runs every frame while a mask is viewed.
   */
  private maskedStep(layerId: string): Step | undefined {
    for (const step of this.frame.steps) {
      if (step.layerId === layerId && step.maskRead !== 0) {
        return step;
      }
    }
    return undefined;
  }

  /** Draw a layer's mask to the screen, in grey, as its blend pass reads it. */
  private presentMask(mask: WebGLTexture, step: Step): void {
    const { gl, canvas } = this;
    const { blend } = this.gpu;
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.useProgram(blend.program);
    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_2D, mask);
    gl.uniform1i(blend.mask, 2);
    this.setMaskUniforms(step);
    gl.uniform1i(blend.showMask, 1);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  /** Copy a texture to the screen. */
  private present(texture: WebGLTexture): void {
    const { gl, canvas } = this;
    const { fit } = this.gpu;

    // Binding no framebuffer sends the draw to the canvas.
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, canvas.width, canvas.height);
    // The fit program with nothing cropped is a plain copy.
    gl.useProgram(fit.program);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.uniform1i(fit.media, 0);
    gl.uniform2f(fit.scale, 1, 1);
    gl.uniform1i(fit.invert, 0);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  /** Draw a field to the screen so its quantity can be read. */
  private presentField(texture: WebGLTexture, inspection: Inspection): void {
    const { gl, canvas } = this;
    const { fieldView } = this.gpu;
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.useProgram(fieldView.program);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.uniform1i(fieldView.field, 0);
    gl.uniform1i(fieldView.view, FIELD_VIEW_INDEX[inspection.view]);
    gl.uniform1f(fieldView.scale, inspection.scale);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  /**
   * Draw input A over the left of the screen, up to `split` of the width,
   * for the before-and-after comparison. The scissor test keeps the copy to
   * that part, so the result already on the screen stays to the right.
   */
  private presentBefore(texture: WebGLTexture, split: number): void {
    const { gl, canvas } = this;
    gl.enable(gl.SCISSOR_TEST);
    gl.scissor(0, 0, Math.round(canvas.width * split), canvas.height);
    this.present(texture);
    gl.disable(gl.SCISSOR_TEST);
  }

  /**
   * Give a slot a model pass while it holds a 3D model, with that model's
   * meshes and pictures on the GPU, and release it when the model goes.
   */
  private followModel(slot: InputSlot): void {
    const input = this.inputs[slot];
    const resources = this.gpu.slots[slot];
    if (input?.kind !== 'model') {
      resources.model?.dispose();
      resources.model = null;
      return;
    }
    resources.model ??= new ModelPass(this.gl);
    resources.model.setModel(input.model);
  }

  /** Rebuild everything on the GPU after the browser restores a lost context. */
  private restore(): void {
    this.gpu = createGpuResources(this.gl, this.canvas.width, this.canvas.height);
    this.followModel('a');
    this.followModel('b');
    this.followModel('depth');
    const environment = this.environment();
    for (const pass of this.passes.values()) {
      pass.rebuild(environment);
    }
    this.plan();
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
  const point = compileShader(gl, gl.FRAGMENT_SHADER, pointFragmentSource);
  if (!point.ok) {
    throw new Error(`The point shader failed to compile: ${point.log}`);
  }
  const fit = linkProgram(gl, gl.FRAGMENT_SHADER, fitFragmentSource, vertex.shader);
  if (!fit.ok) {
    throw new Error(`The fit shader failed to compile: ${fit.log}`);
  }
  const blend = linkProgram(gl, gl.FRAGMENT_SHADER, blendFragmentSource, vertex.shader);
  if (!blend.ok) {
    throw new Error(`The blend shader failed to compile: ${blend.log}`);
  }
  const fieldView = linkProgram(gl, gl.FRAGMENT_SHADER, fieldViewFragmentSource, vertex.shader);
  if (!fieldView.ok) {
    throw new Error(`The field view shader failed to compile: ${fieldView.log}`);
  }
  const format = chainFormat(gl);

  return {
    // The triangle's corners come from the vertex number, so this vertex
    // array has no buffers attached. WebGL2 still needs one bound to draw.
    triangle: gl.createVertexArray(),
    vertexShader: vertex.shader,
    pointShader: point.shader,
    fit: {
      program: fit.program,
      media: gl.getUniformLocation(fit.program, 'uMedia'),
      scale: gl.getUniformLocation(fit.program, 'uScale'),
      invert: gl.getUniformLocation(fit.program, 'uInvert'),
    },
    blend: {
      program: blend.program,
      base: gl.getUniformLocation(blend.program, 'uBase'),
      layer: gl.getUniformLocation(blend.program, 'uLayer'),
      opacity: gl.getUniformLocation(blend.program, 'uOpacity'),
      mode: gl.getUniformLocation(blend.program, 'uMode'),
      mask: gl.getUniformLocation(blend.program, 'uMask'),
      maskRead: gl.getUniformLocation(blend.program, 'uMaskRead'),
      maskInvert: gl.getUniformLocation(blend.program, 'uMaskInvert'),
      maskLevels: gl.getUniformLocation(blend.program, 'uMaskLevels'),
      showMask: gl.getUniformLocation(blend.program, 'uShowMask'),
    },
    fieldView: {
      program: fieldView.program,
      field: gl.getUniformLocation(fieldView.program, 'uField'),
      view: gl.getUniformLocation(fieldView.program, 'uView'),
      scale: gl.getUniformLocation(fieldView.program, 'uScale'),
    },
    black: createBlackTexture(gl),
    slots: {
      a: createSlotResources(gl, width, height),
      b: createSlotResources(gl, width, height),
      depth: createSlotResources(gl, width, height),
    },
    pool: [],
    scratch: new RenderTarget(gl, width, height, format),
    timer: GpuTimer.create(gl),
    format,
  };
}

function createSlotResources(
  gl: WebGL2RenderingContext,
  width: number,
  height: number,
): SlotResources {
  return {
    texture: createTexture(gl),
    fitted: new RenderTarget(gl, width, height, 'byte'),
    uploaded: false,
    textureWidth: 0,
    textureHeight: 0,
    revision: 0,
    stale: true,
    ready: false,
    model: null,
  };
}
