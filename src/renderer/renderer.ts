import type { InputSlot, MediaInput } from '../media/media-input';
import type { BlendMode, Layer, Source } from '../stack/layer';
import { MAIN_INPUT } from '../stack/layer';
import blendFragmentSource from './blend.frag?raw';
import type { PassEnvironment, ShaderResult } from './effect-pass';
import { EffectPass } from './effect-pass';
import fitFragmentSource from './fit.frag?raw';
import type { FrameInputs } from './frame-inputs';
import fullscreenVertexSource from './fullscreen.vert?raw';
import { GpuTimer } from './gpu-timer';
import pointFragmentSource from './point.frag?raw';
import type { Quality } from './prelude';
import { RenderTarget } from './render-target';
import { compileShader, linkProgram } from './shader-program';
import { createBlackTexture, createTexture, hasPixels, uploadMedia } from './texture';
import type { UniformBinding } from './uniforms';

/** The number each blend mode goes by in `blend.frag`. */
const BLEND_MODE_INDEX: Readonly<Record<BlendMode, number>> = {
  normal: 0,
  add: 1,
  multiply: 2,
  screen: 3,
  overlay: 4,
};

/** The internal program that crops media to the frame and copies to the screen. */
interface FitProgram {
  readonly program: WebGLProgram;
  readonly media: WebGLUniformLocation | null;
  readonly scale: WebGLUniformLocation | null;
}

/** The internal program that lays a layer over the picture beneath it. */
interface BlendProgram {
  readonly program: WebGLProgram;
  readonly base: WebGLUniformLocation | null;
  readonly layer: WebGLUniformLocation | null;
  readonly opacity: WebGLUniformLocation | null;
  readonly mode: WebGLUniformLocation | null;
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
  /** The fragment shader every particle effect is linked with. */
  readonly pointShader: WebGLShader;
  readonly fit: FitProgram;
  readonly blend: BlendProgram;
  readonly black: WebGLTexture;
  readonly slots: Readonly<Record<InputSlot, SlotResources>>;
  /**
   * The textures passes draw into. A pass cannot draw into a texture that is
   * still waiting to be read, so each step is given one that is free, and a
   * texture goes back to being free once its last reader has run. A straight
   * chain of any length needs only two, which is the classic ping-pong; a
   * graph with branches needs one more for each picture that has to be kept.
   */
  readonly pool: RenderTarget[];
  /** Holds an effect's raw output while the blend pass mixes it over its input. */
  readonly scratch: RenderTarget;
  /** Times passes on the GPU, or null where the browser cannot. */
  readonly timer: GpuTimer | null;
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
   * How many times the frame is filled: once for each effect that runs, once
   * more for each blend, and once to copy the result to the screen.
   */
  readonly draws: number;
  /** The layers the frame draws, in the order they run. */
  readonly passes: readonly PassCost[];
}

/**
 * How many of the latest measurements of each GPU time are kept. The figure
 * reported is their median, the middle one. Other programs share the GPU, and
 * now and then one of them lands inside a measurement and makes it far too
 * long. A median ignores those; an average would be dragged up by each one.
 */
const SAMPLES = 5;

/**
 * Where a step reads a picture from: a place in the frame's list of pictures.
 * The list starts with the three pictures every frame has, and the result of
 * each step follows in the order the steps run.
 */
type PictureRef = number;
const BLACK: PictureRef = 0;
const MEDIA_A: PictureRef = 1;
const MEDIA_B: PictureRef = 2;
const FIRST_STEP: PictureRef = 3;

/** One draw of one node in a frame, worked out ahead of time. */
interface Step {
  /** The layer the step draws. */
  readonly layerId: string;
  readonly pass: EffectPass;
  /** Where each of the pass's inputs comes from, in the order the pass lists them. */
  readonly inputs: readonly PictureRef[];
  /** The textures for those inputs, filled in afresh every frame. */
  readonly textures: WebGLTexture[];
  /** Which of the node's outputs this step draws. */
  readonly output: number;
  /**
   * The pool texture that holds the step's result, or -1 for a feedback
   * effect drawn without a blend, whose result stays in its own texture.
   */
  readonly target: number;
  /** Whether the blend pass must run after the effect. */
  readonly blended: boolean;
  /** What the blend pass mixes the effect over: the node's main input. */
  readonly base: PictureRef;
  readonly opacity: number;
  readonly mode: number;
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
  reads: { a: false, b: false },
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
  private readonly inputs: Record<InputSlot, MediaInput | null> = { a: null, b: null };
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
    steps.forEach((step, index) => {
      draws += step.blended ? 2 : 1;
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
    return {
      timed: this.gpu.timer !== null,
      milliseconds: known(steps.length),
      draws,
      passes,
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
    // media in it, input A shows black, and input B shows input A.
    const mediaA = (reads.a || reads.b ? this.prepareInput('a') : null) ?? gpu.black;
    pictures[BLACK] = gpu.black;
    pictures[MEDIA_A] = mediaA;
    pictures[MEDIA_B] = (reads.b ? this.prepareInput('b') : null) ?? mediaA;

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
      );
      if (step.blended) {
        this.drawBlend(target, pictures[step.base] ?? gpu.black, drawn, step);
        pictures[FIRST_STEP + index] = target.texture;
      } else {
        pictures[FIRST_STEP + index] = drawn;
      }
      if (timer && index === timed) {
        gl.finish();
        timer.end();
      }
    }

    // Part 3: copy the finished picture to the screen.
    this.present(pictures[output] ?? gpu.black);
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
    }
    for (const target of gpu.pool) {
      target.dispose();
    }
    gpu.scratch.dispose();
    gpu.timer?.dispose();
    gl.deleteTexture(gpu.black);
    gl.deleteProgram(gpu.fit.program);
    gl.deleteProgram(gpu.blend.program);
    gl.deleteShader(gpu.vertexShader);
    gl.deleteShader(gpu.pointShader);
    gl.deleteVertexArray(gpu.triangle);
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
    };
  }

  /**
   * Work out what a frame has to do, so the render loop only has to do it.
   *
   * The plan is built backward from the output: a node is drawn only if the
   * output depends on it, and always after the nodes that feed it. A bypassed
   * layer, or one that has never compiled, is skipped by reading its main
   * input in its place.
   */
  private plan(): void {
    const steps: Step[] = [];
    const reads = { a: false, b: false };
    /** The step that draws each output of each node, by "id:output". */
    const drawn = new Map<string, PictureRef>();

    /** Find the picture a wire carries, planning the steps that make it. */
    const follow = (source: Source | undefined | null): PictureRef => {
      if (!source) {
        return BLACK;
      }
      if (source.kind === 'media') {
        reads[source.slot] = true;
        return source.slot === 'a' ? MEDIA_A : MEDIA_B;
      }
      const layer = this.layers.find((candidate) => candidate.id === source.id);
      const pass = this.passes.get(source.id);
      if (!layer) {
        return BLACK;
      }
      if (layer.bypass || !pass?.ready) {
        return follow(layer.inputs.get(MAIN_INPUT));
      }
      // A feedback effect can be drawn only once a frame, so every wire from
      // it carries the same picture.
      const output = pass.keepsFeedback ? 0 : source.output;
      const key = `${layer.id}:${output}`;
      const existing = drawn.get(key);
      if (existing !== undefined) {
        return existing;
      }

      // At full opacity in Normal mode the effect's output is already the
      // result, so the blend pass would only copy it. Skipping it saves a
      // full-screen draw per layer.
      const blended = layer.opacity < 1 || layer.blend !== 'normal';
      // The inputs are planned first, which puts their steps ahead of this
      // one in the frame.
      const inputs = pass.inputNames.map((name) => follow(layer.inputs.get(name)));
      const base = blended ? follow(layer.inputs.get(MAIN_INPUT)) : BLACK;
      const ref = FIRST_STEP + steps.length;
      steps.push({
        layerId: layer.id,
        pass,
        inputs,
        textures: [],
        output,
        // Decided below, once it is known how long each result is needed.
        target: -1,
        blended,
        base,
        opacity: layer.opacity,
        mode: BLEND_MODE_INDEX[layer.blend],
      });
      drawn.set(key, ref);
      return ref;
    };
    const output = follow(this.output);

    // The last step that reads each step's result. The picture on its way to
    // the screen is needed to the very end.
    const lastRead = steps.map((_, index) =>
      FIRST_STEP + index === output ? steps.length : index,
    );
    steps.forEach((step, index) => {
      for (const ref of [...step.inputs, step.base]) {
        const made = ref - FIRST_STEP;
        if (made >= 0) {
          lastRead[made] = Math.max(lastRead[made] ?? 0, index);
        }
      }
    });

    // Give each step a pool texture nothing still needs: one that is unused,
    // or whose picture was last read by an earlier step.
    const { gl, canvas } = this;
    const { pool } = this.gpu;
    /** The step each pool texture is free after, by its place in the pool. */
    const freeAfter: number[] = [];
    const planned = steps.map((step, index): Step => {
      if (step.pass.keepsFeedback && !step.blended) {
        return step;
      }
      let target = freeAfter.findIndex((last) => last < index);
      if (target === -1) {
        target = freeAfter.length;
      }
      freeAfter[target] = lastRead[index] ?? index;
      return { ...step, target };
    });

    // Textures are made and released here, never while drawing a frame.
    while (pool.length < freeAfter.length) {
      pool.push(new RenderTarget(gl, canvas.width, canvas.height));
    }
    for (const spare of pool.splice(freeAfter.length)) {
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

  /** Mix a layer's output over the picture beneath it, into `target`. */
  private drawBlend(
    target: RenderTarget,
    base: WebGLTexture,
    layer: WebGLTexture,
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

    gl.uniform1f(blend.opacity, step.opacity);
    gl.uniform1i(blend.mode, step.mode);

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
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  /** Rebuild everything on the GPU after the browser restores a lost context. */
  private restore(): void {
    this.gpu = createGpuResources(this.gl, this.canvas.width, this.canvas.height);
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
    },
    blend: {
      program: blend.program,
      base: gl.getUniformLocation(blend.program, 'uBase'),
      layer: gl.getUniformLocation(blend.program, 'uLayer'),
      opacity: gl.getUniformLocation(blend.program, 'uOpacity'),
      mode: gl.getUniformLocation(blend.program, 'uMode'),
    },
    black: createBlackTexture(gl),
    slots: {
      a: createSlotResources(gl, width, height),
      b: createSlotResources(gl, width, height),
    },
    pool: [],
    scratch: new RenderTarget(gl, width, height),
    timer: GpuTimer.create(gl),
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
