/**
 * The validation suite's mask checks. A layer with a mask is drawn by PASS's
 * `Renderer` and compared three ways: with the blend worked out here from
 * its parts (the picture beneath, the layer and the mask, each drawn alone),
 * with the mask view, and with the runtime every export and the PASS Player
 * draw with. The pictures are drawn at the frame's own size, so nothing is
 * resampled on the way in and the runtime must match to the level.
 */
import { parseUniforms } from '../src/controls/uniform-parser';
import { resolveBindings } from '../src/controls/uniform-values';
import { buildExportModel } from '../src/export/export-model';
import audioRuntime from '../src/export/runtime-audio.js?raw';
import playerRuntime from '../src/export/runtime-player.js?raw';
import timelineRuntime from '../src/export/runtime-timeline.js?raw';
import valuesRuntime from '../src/export/runtime-values.js?raw';
import { DEFAULT_AUDIO } from '../src/media/audio-bands';
import { loadMediaFromFiles } from '../src/media/load-media';
import type { MediaInput } from '../src/media/media-input';
import type { FrameInputs } from '../src/renderer/frame-inputs';
import type { Renderer } from '../src/renderer/renderer';
import type { Layer, MaskSettings, Source } from '../src/stack/layer';
import { DEFAULT_MASK } from '../src/stack/layer';
import { EMPTY_TIMELINE } from '../src/stack/timeline';

/** What the mask checks are given by the suite. */
export interface MaskCheckContext {
  readonly renderer: Renderer;
  readonly gl: WebGL2RenderingContext;
  readonly canvas: HTMLCanvasElement;
  readonly fail: (subject: string, check: string, detail: string) => void;
  readonly pass: (line: string) => void;
}

/** The most a blend worked out from its parts may differ, in levels of 255. */
const EXPECTED_LEVELS = 2;
/** The most the exports' runtime may differ from the preview, in levels of 255. */
const RUNTIME_LEVELS = 1;
/** The moment every check is drawn at. */
const TIME = 2;
/** The weights of brightness that `blend.frag` uses. */
const LUMA: readonly [number, number, number] = [0.2126, 0.7152, 0.0722];

/** A layer whose every pixel differs: red across, green up, blue the other way. */
const RAMP_SOURCE = `/**
 * @name Mask check
 */
void main() {
  // Each channel follows a different direction across the frame.
  fragColor = vec4(vUv.x, vUv.y, 1.0 - vUv.x, 1.0);
}`;

/** A layer with a Mask field: its amount rises from the bottom left corner. */
const FIELD_SOURCE = `/**
 * @name Mask field check
 * @outputs Image, Mask
 */
void main() {
  // The amount grows towards the top right.
  float amount = vUv.x * vUv.y;
  // The field holds its amount in red; the picture shows it in grey.
  fragColor = uOutput == 1 ? vec4(amount, 0.0, 0.0, 1.0) : vec4(vec3(amount), 1.0);
}`;

/** Input B as it is, so the mask's colours can be read back. */
const SHOW_B_SOURCE = `/**
 * @name Show B
 */
void main() {
  // Copy the second input.
  fragColor = texture(uInputB, vUv);
}`;

const INPUT_A: Source = { kind: 'media', slot: 'a' };
const INPUT_B: Source = { kind: 'media', slot: 'b' };
const FIELD_MASK: Source = { kind: 'layer', id: 'field', output: 1 };

/** One masked layer to check. */
interface MaskCase {
  readonly name: string;
  readonly mask: Source;
  readonly settings: MaskSettings;
  readonly opacity: number;
}

const CASES: readonly MaskCase[] = [
  { name: 'brightness', mask: INPUT_B, settings: DEFAULT_MASK, opacity: 0.8 },
  {
    name: 'inverted levels',
    mask: INPUT_B,
    settings: { ...DEFAULT_MASK, invert: true, low: 0.2, high: 0.7 },
    opacity: 1,
  },
  { name: 'alpha', mask: INPUT_B, settings: { ...DEFAULT_MASK, channel: 'alpha' }, opacity: 1 },
  {
    name: 'field',
    mask: FIELD_MASK,
    settings: { ...DEFAULT_MASK, invert: true, low: 0.1 },
    opacity: 0.9,
  },
];

/** A layer with nothing set, wired as given. */
function layerOf(id: string, source: string, inputs: [string, Source][]): Layer {
  return {
    id,
    effectId: null,
    source,
    bypass: false,
    opacity: 1,
    blend: 'normal',
    mask: DEFAULT_MASK,
    values: new Map(),
    drives: new Map(),
    inputs: new Map(inputs),
    position: null,
  };
}

/** Paint a picture at the frame's size, as a PNG data URL. */
function paint(
  width: number,
  height: number,
  draw: (context: CanvasRenderingContext2D) => void,
): string {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d');
  if (!context) {
    throw new Error('This browser cannot draw on a 2D canvas.');
  }
  draw(context);
  return canvas.toDataURL('image/png');
}

/** Read a picture's alpha, bottom row first, the order `readPixels` gives. */
async function alphaOf(url: string, width: number, height: number): Promise<Float32Array> {
  const image = new Image();
  image.src = url;
  await image.decode();
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d');
  if (!context) {
    throw new Error('This browser cannot draw on a 2D canvas.');
  }
  context.drawImage(image, 0, 0);
  const { data } = context.getImageData(0, 0, width, height);
  const alpha = new Float32Array(width * height);
  for (let row = 0; row < height; row += 1) {
    for (let column = 0; column < width; column += 1) {
      alpha[row * width + column] =
        (data[((height - 1 - row) * width + column) * 4 + 3] ?? 0) / 255;
    }
  }
  return alpha;
}

/** A picture as PASS loads a dropped file. */
async function mediaOf(url: string, name: string): Promise<MediaInput> {
  const blob = await (await fetch(url)).blob();
  return loadMediaFromFiles([new File([blob], name, { type: 'image/png' })]);
}

/** What the exports' runtime offers, as far as the check uses it. */
interface RuntimePlayer {
  render(seconds: number): void;
  resize(width: number, height: number): void;
  setInput(name: 'a' | 'b', element: HTMLImageElement): void;
  dispose(): void;
}

function isRuntime(
  value: unknown,
): value is { createPassPlayer: (canvas: HTMLCanvasElement, stack: unknown) => RuntimePlayer } {
  return (
    typeof value === 'object' &&
    value !== null &&
    'createPassPlayer' in value &&
    typeof value.createPassPlayer === 'function'
  );
}

/**
 * The runtime the exports carry, joined into one module the way the PASS
 * Player's build joins it.
 */
async function loadRuntime(): Promise<
  (canvas: HTMLCanvasElement, stack: unknown) => RuntimePlayer
> {
  const text = [
    audioRuntime,
    timelineRuntime,
    playerRuntime,
    valuesRuntime,
    'export { createPassPlayer };',
  ].join('\n');
  const url = URL.createObjectURL(new Blob([text], { type: 'text/javascript' }));
  try {
    const runtime: unknown = await import(/* @vite-ignore */ url);
    if (!isRuntime(runtime)) {
      throw new Error('The exports runtime has no createPassPlayer.');
    }
    return runtime.createPassPlayer;
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** The largest difference between two pictures, in levels, over red, green and blue. */
function worst(one: Uint8Array, other: Uint8Array | Float32Array): number {
  let most = 0;
  for (let at = 0; at < one.length; at += 4) {
    for (let channel = 0; channel < 3; channel += 1) {
      most = Math.max(most, Math.abs((one[at + channel] ?? 0) - (other[at + channel] ?? 0)));
    }
  }
  return most;
}

/**
 * Check masked layers: their blend, their mask view, and the exports'
 * runtime. Returns how many layers were checked.
 */
export async function checkMasks(context: MaskCheckContext): Promise<number> {
  const { renderer, gl, canvas, fail, pass } = context;
  const { width, height } = canvas;
  const pixels = width * height;

  // A is opaque colour, so the layer is laid over something. B is a white
  // disc and a grey bar on nothing at all, half see-through at its foot, so
  // its brightness and its alpha say different things.
  const urlA = paint(width, height, (draw) => {
    const ramp = draw.createLinearGradient(0, 0, width, height);
    ramp.addColorStop(0, '#1d2b3a');
    ramp.addColorStop(1, '#e8d9b5');
    draw.fillStyle = ramp;
    draw.fillRect(0, 0, width, height);
  });
  const urlB = paint(width, height, (draw) => {
    draw.fillStyle = '#ffffff';
    draw.beginPath();
    draw.arc(width * 0.32, height * 0.5, height * 0.34, 0, Math.PI * 2);
    draw.fill();
    draw.fillStyle = '#808080';
    draw.fillRect(width * 0.6, height * 0.15, width * 0.25, height * 0.5);
    draw.fillStyle = 'rgb(255 255 255 / 0.5)';
    draw.fillRect(0, height * 0.8, width, height * 0.2);
  });
  const mediaA = await mediaOf(urlA, 'a.png');
  const mediaB = await mediaOf(urlB, 'b.png');
  const alphaB = await alphaOf(urlB, width, height);
  renderer.setInput('a', mediaA);
  renderer.setInput('b', mediaB);

  const frame: FrameInputs = {
    time: TIME,
    mouseX: 0.5,
    mouseY: 0.5,
    progress: 0.5,
    sound: new Float32Array(4),
  };
  /** Draw a stack at the moment of the checks and read it back. */
  const draw = (layers: readonly Layer[], output: Source): Uint8Array | null => {
    renderer.setStack([], null);
    renderer.setStack(layers, output);
    for (const layer of layers) {
      const compiled = renderer.compileLayer(layer.id, layer.source);
      if (!compiled.ok) {
        fail('masks', `${layer.id} compiles`, compiled.log.split('\n')[0] ?? '');
        return null;
      }
      renderer.setUniforms(layer.id, resolveBindings(parseUniforms(layer.source), new Map()));
    }
    renderer.render(frame);
    const data = new Uint8Array(pixels * 4);
    gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, data);
    return data;
  };

  const createPlayer = await loadRuntime();
  const pictureOf = async (url: string): Promise<HTMLImageElement> => {
    const image = new Image();
    image.src = url;
    await image.decode();
    return image;
  };
  const [imageA, imageB] = await Promise.all([pictureOf(urlA), pictureOf(urlB)]);

  const field = layerOf('field', FIELD_SOURCE, []);
  const base = draw([{ ...layerOf('layer', RAMP_SOURCE, [['uInput', INPUT_A]]), bypass: true }], {
    kind: 'layer',
    id: 'layer',
    output: 0,
  });
  const layer = draw([layerOf('layer', RAMP_SOURCE, [['uInput', INPUT_A]])], {
    kind: 'layer',
    id: 'layer',
    output: 0,
  });
  const shownB = draw([layerOf('show', SHOW_B_SOURCE, [['uInputB', INPUT_B]])], {
    kind: 'layer',
    id: 'show',
    output: 0,
  });
  const shownField = draw([field], FIELD_MASK);
  if (!base || !layer || !shownB || !shownField) {
    return 0;
  }

  let checked = 0;
  for (const test of CASES) {
    const subject = `mask ${test.name}`;
    let failed = 0;
    const report = (check: string, detail: string): void => {
      failed += 1;
      fail(subject, check, detail);
    };
    checked += 1;

    // How much of the layer the mask lets through at each pixel, worked out
    // here as `blend.frag` does.
    const { low, high, invert, channel } = test.settings;
    const share = new Float32Array(pixels);
    for (let at = 0; at < pixels; at += 1) {
      let raw: number;
      if (test.mask === FIELD_MASK) {
        raw = (shownField[at * 4] ?? 0) / 255;
      } else if (channel === 'alpha') {
        raw = alphaB[at] ?? 0;
      } else {
        raw =
          (LUMA[0] * (shownB[at * 4] ?? 0) +
            LUMA[1] * (shownB[at * 4 + 1] ?? 0) +
            LUMA[2] * (shownB[at * 4 + 2] ?? 0)) /
          255;
      }
      const stretched = Math.min(1, Math.max(0, (raw - low) / (high - low)));
      share[at] = invert ? 1 - stretched : stretched;
    }

    const masked: Layer = {
      ...layerOf('layer', RAMP_SOURCE, [
        ['uInput', INPUT_A],
        ['uLayerMask', test.mask],
      ]),
      opacity: test.opacity,
      mask: test.settings,
    };
    const layers = test.mask === FIELD_MASK ? [field, masked] : [masked];
    const output: Source = { kind: 'layer', id: 'layer', output: 0 };
    const drawn = draw(layers, output);
    if (!drawn) {
      continue;
    }

    // The blend: the picture beneath, faded towards the layer by the
    // opacity times the share.
    const expected = new Float32Array(pixels * 4);
    for (let at = 0; at < pixels; at += 1) {
      const amount = test.opacity * (share[at] ?? 0);
      for (let channelIndex = 0; channelIndex < 3; channelIndex += 1) {
        const under = base[at * 4 + channelIndex] ?? 0;
        const over = layer[at * 4 + channelIndex] ?? 0;
        expected[at * 4 + channelIndex] = under + (over - under) * amount;
      }
    }
    const blendError = worst(drawn, expected);
    if (blendError > EXPECTED_LEVELS) {
      report('blends through its mask', `worst ${blendError.toFixed(1)} levels`);
    }

    // The mask view draws the share in grey.
    renderer.setMaskView('layer');
    renderer.render(frame);
    const view = new Uint8Array(pixels * 4);
    gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, view);
    renderer.setMaskView(null);
    const grey = new Float32Array(pixels * 4);
    for (let at = 0; at < pixels; at += 1) {
      const level = (share[at] ?? 0) * 255;
      grey[at * 4] = level;
      grey[at * 4 + 1] = level;
      grey[at * 4 + 2] = level;
    }
    const viewError = worst(view, grey);
    if (viewError > EXPECTED_LEVELS) {
      report('mask view shows the share', `worst ${viewError.toFixed(1)} levels`);
    }

    // The exports' runtime draws the same stack as an export would carry it.
    const model = buildExportModel(
      {
        layers,
        output,
        fixed: { a: null, b: null, depth: null, output: null },
        timeline: EMPTY_TIMELINE,
      },
      {
        quality: 'high',
        progress: frame.progress,
        fit: { a: 'fill', b: 'fill', depth: 'fill' },
        depthWhite: 'near',
        audio: DEFAULT_AUDIO,
      },
    );
    // Each player has a canvas of its own, since a disposed one loses its context.
    const playerCanvas = document.createElement('canvas');
    const player = createPlayer(playerCanvas, JSON.parse(JSON.stringify(model)));
    player.resize(width, height);
    player.setInput('a', imageA);
    player.setInput('b', imageB);
    player.render(TIME);
    const played = new Uint8Array(pixels * 4);
    const playerGl = playerCanvas.getContext('webgl2');
    playerGl?.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, played);
    player.dispose();
    const runtimeError = worst(drawn, played);
    if (!playerGl || runtimeError > RUNTIME_LEVELS) {
      report('exports draw it the same', `worst ${runtimeError.toFixed(1)} levels`);
    }

    if (failed === 0) {
      pass(
        `ok   ${subject}  blend ${blendError.toFixed(1)}, view ${viewError.toFixed(1)}, export ${runtimeError.toFixed(1)} levels`,
      );
    }
  }

  renderer.setInput('a', null);
  renderer.setInput('b', null);
  mediaA.dispose();
  mediaB.dispose();
  return checked;
}
