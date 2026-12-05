import type { ShaderError } from '../editor/shader-errors';
import { parseShaderErrors } from '../editor/shader-errors';
import { parseUniforms } from '../controls/uniform-parser';
import { resolveBindings } from '../controls/uniform-values';
import { loadSample } from '../media/load-media';
import type { InputSlot, MediaInput } from '../media/media-input';
import { SAMPLES } from '../media/samples';
import type { Quality } from '../renderer/prelude';
import type { InputPixels } from '../renderer/renderer';
import { Renderer } from '../renderer/renderer';
import { singleLayer, singleOutput } from '../stack/single-layer';

/** How wide the trial pictures are, in pixels. Big enough to judge a look, small enough to send. */
const TRIAL_WIDTH = 640;

/** The moments the trial pictures are taken at, in seconds, so motion shows as a change between them. */
export const TRIAL_MOMENTS: readonly number[] = [1, 2];

/** How often the trial draws a frame on its way to each moment, so feedback effects build up as they would live. */
const TRIAL_FRAME_RATE = 30;

/** Where the pointer sits and how far a transition has got in the trial: the middle of both. */
const TRIAL_MOUSE = 0.5;
const TRIAL_PROGRESS = 0.5;

/** How the trial pictures are encoded. JPEG keeps each one small enough to send quickly. */
const PICTURE_TYPE = 'image/jpeg';
const PICTURE_QUALITY = 0.85;

/**
 * The pictures in `docs/effects.md`: 960 by 540, over the Chart sample with
 * Shapes as the second input, taken two seconds in.
 */
const DOCS_WIDTH = 960;
const DOCS_HEIGHT = 540;
const DOCS_MOMENT = 2;
const DOCS_TYPE = 'image/webp';
const DOCS_QUALITY = 0.9;

/** The id of the one layer the trial stack holds. */
const TRIAL_LAYER = 'trial';

/** The pictures the trial draws effects over: the live inputs, as the effects see them. */
export type TrialPictures = Readonly<Record<InputSlot, InputPixels | null>>;

/** What one trial of a shader found. */
export type TrialResult =
  | {
      readonly ok: false;
      /** The quality level that failed first, and what the compiler said. */
      readonly quality: Quality;
      readonly errors: readonly ShaderError[];
    }
  | {
      readonly ok: true;
      /** The effect drawn at each of `TRIAL_MOMENTS`, as base64 JPEG. */
      readonly pictures: readonly string[];
    };

/**
 * A second, hidden renderer that tries out a shader before anything in the
 * stack changes. It compiles the shader at both quality levels and draws it
 * over copies of the live inputs, on a small canvas of its own with its own
 * WebGL context, so the preview keeps running and is never touched.
 */
export class TrialRenderer {
  private readonly canvas: HTMLCanvasElement;
  private readonly renderer: Renderer;
  private readonly inputs: MediaInput[] = [];

  private constructor(canvas: HTMLCanvasElement, renderer: Renderer) {
    this.canvas = canvas;
    this.renderer = renderer;
  }

  /**
   * Make a trial renderer over still copies of the live inputs, framed at
   * the preview's shape, or return null if the browser will not give PASS
   * a second WebGL2 context.
   */
  static create(pictures: TrialPictures, aspect: number): TrialRenderer | null {
    const canvas = document.createElement('canvas');
    canvas.width = TRIAL_WIDTH;
    canvas.height = Math.max(1, Math.round(TRIAL_WIDTH / aspect));
    const renderer = Renderer.create(canvas);
    if (!renderer) {
      return null;
    }
    const trial = new TrialRenderer(canvas, renderer);
    // The live depth input has already been turned so that dark is near, and
    // that is what "white is far" leaves alone.
    renderer.setDepthWhite('far');
    for (const slot of ['a', 'b', 'depth'] as const) {
      const pixels = pictures[slot];
      if (pixels) {
        const input = stillInput(pixels, slot);
        trial.inputs.push(input);
        renderer.setInput(slot, input);
      }
    }
    return trial;
  }

  /**
   * Try a shader: compile it at low and then high quality, and if both
   * work, draw it with its default control values and take its pictures.
   */
  run(source: string): TrialResult {
    const { renderer } = this;
    // Emptying the stack first releases the last attempt's pass, so a
    // feedback effect starts from black rather than from its history.
    renderer.setStack([], null);
    renderer.setStack([singleLayer(TRIAL_LAYER, source)], singleOutput(TRIAL_LAYER));

    // Low quality is compiled first, so the high quality version is the one
    // left running for the pictures.
    for (const quality of ['low', 'high'] as const) {
      renderer.setQuality(quality);
      const result = renderer.compileLayer(TRIAL_LAYER, source);
      if (!result.ok) {
        return { ok: false, quality, errors: parseShaderErrors(result.log) };
      }
    }
    renderer.setUniforms(TRIAL_LAYER, resolveBindings(parseUniforms(source), new Map()));

    // Draw from the start, as the live stack would, and take a picture at
    // each moment. The canvas is read in the same task as the draw, before
    // the browser clears it for the next frame.
    const pictures: string[] = [];
    // A trial hears no sound.
    const frame = {
      time: 0,
      mouseX: TRIAL_MOUSE,
      mouseY: TRIAL_MOUSE,
      progress: TRIAL_PROGRESS,
      sound: new Float32Array(4),
    };
    let drawn = 0;
    for (const moment of TRIAL_MOMENTS) {
      const frames = Math.round(moment * TRIAL_FRAME_RATE);
      for (; drawn <= frames; drawn += 1) {
        frame.time = drawn / TRIAL_FRAME_RATE;
        renderer.render(frame);
      }
      const url = this.canvas.toDataURL(PICTURE_TYPE, PICTURE_QUALITY);
      pictures.push(url.slice(url.indexOf(',') + 1));
    }
    return { ok: true, pictures };
  }

  /** Release the context and the copies of the inputs. */
  dispose(): void {
    this.renderer.dispose();
    for (const input of this.inputs) {
      input.dispose();
    }
  }
}

/**
 * Draw an effect's picture for the docs, as every effect there is drawn: the
 * effect alone at its defaults, over the samples that come with PASS.
 * Resolves with base64 WebP. The shader must already compile.
 */
export async function drawDocsPicture(source: string): Promise<string> {
  const [chart, shapes] = SAMPLES;
  if (!chart || !shapes) {
    throw new Error('The Chart and Shapes samples are missing.');
  }
  const canvas = document.createElement('canvas');
  canvas.width = DOCS_WIDTH;
  canvas.height = DOCS_HEIGHT;
  const renderer = Renderer.create(canvas);
  if (!renderer) {
    throw new Error('The browser would not open a WebGL2 context to draw the picture.');
  }
  const inputs: MediaInput[] = [];
  try {
    inputs.push(
      await loadSample(chart.url, chart.label),
      await loadSample(shapes.url, shapes.label),
    );
    const [a, b] = inputs;
    renderer.setInput('a', a ?? null);
    renderer.setInput('b', b ?? null);
    renderer.setStack([singleLayer(TRIAL_LAYER, source)], singleOutput(TRIAL_LAYER));
    const result = renderer.compileLayer(TRIAL_LAYER, source);
    if (!result.ok) {
      throw new Error('The shader does not compile.');
    }
    renderer.setUniforms(TRIAL_LAYER, resolveBindings(parseUniforms(source), new Map()));
    // A trial hears no sound.
    const frame = {
      time: 0,
      mouseX: TRIAL_MOUSE,
      mouseY: TRIAL_MOUSE,
      progress: TRIAL_PROGRESS,
      sound: new Float32Array(4),
    };
    // Every frame up to the moment is drawn, so effects that build up over
    // time look as they would live. The vector samples are drawn at the
    // picture's size, which is what `update` is told.
    const frames = DOCS_MOMENT * TRIAL_FRAME_RATE;
    for (let drawn = 0; drawn <= frames; drawn += 1) {
      frame.time = drawn / TRIAL_FRAME_RATE;
      for (const input of inputs) {
        input.update?.(frame.time, DOCS_WIDTH, DOCS_HEIGHT);
      }
      renderer.render(frame);
    }
    const url = canvas.toDataURL(DOCS_TYPE, DOCS_QUALITY);
    return url.slice(url.indexOf(',') + 1);
  } finally {
    renderer.dispose();
    for (const input of inputs) {
      input.dispose();
    }
  }
}

/**
 * A still image input holding pixels read back from the live renderer.
 * WebGL reads the bottom row first and a canvas wants the top row first, so
 * the rows are turned over on the way in.
 */
function stillInput(pixels: InputPixels, slot: InputSlot): MediaInput {
  const { width, height } = pixels;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d');
  if (!context) {
    throw new Error('The browser would not give PASS a 2D canvas for the trial.');
  }
  const image = context.createImageData(width, height);
  const rowLength = width * 4;
  for (let row = 0; row < height; row += 1) {
    const from = (height - 1 - row) * rowLength;
    image.data.set(pixels.pixels.subarray(from, from + rowLength), row * rowLength);
  }
  context.putImageData(image, 0, 0);
  return {
    kind: 'image',
    label: `Input ${slot}`,
    dynamic: false,
    revision: 1,
    width,
    height,
    element: canvas,
    dispose: () => {
      // Shrinking the canvas lets the browser free its pixels at once.
      canvas.width = 0;
      canvas.height = 0;
    },
  };
}
