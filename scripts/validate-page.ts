/**
 * The half of the validation suite that runs in the browser. `validate.mjs`
 * opens the dev server in a headless Edge and calls `validate` through the
 * DevTools protocol; Vite serves this file and the modules it imports, so
 * every effect is drawn by PASS's own `Renderer`, exactly as the app draws it.
 */
import { parseUniforms } from '../src/controls/uniform-parser';
import { resolveBindings } from '../src/controls/uniform-values';
import { loadSample } from '../src/media/load-media';
import type { MediaInput } from '../src/media/media-input';
import { createTextInput } from '../src/media/text-input';
import { buildComposition } from '../src/presets/composition-stack';
import type { Composition } from '../src/presets/composition-stack';
import { COMPOSITIONS } from '../src/presets/compositions';
import { bindingsFromJson } from '../src/presets/json-values';
import type { InputRecord, SavedInputs } from '../src/presets/saved-inputs';
import { Renderer } from '../src/renderer/renderer';
import type { FrameInputs } from '../src/renderer/frame-inputs';
import type { Quality } from '../src/renderer/prelude';
import { EFFECTS } from '../src/shaders/effects';
import type { Effect } from '../src/shaders/effects';
import type { Layer, Source } from '../src/stack/layer';
import { createStack } from '../src/stack/stack';
import { checkMasks } from './validate-masks';

/** What the runner asks for. */
export interface ValidateRequest {
  /** Effect ids to check, or empty for every effect in the library. */
  readonly only: readonly string[];
  readonly effects: boolean;
  readonly compositions: boolean;
  /** Effect and composition ids whose thumbnails are wanted. */
  readonly thumbnails: readonly string[];
  /** Measure GPU and CPU time at 1920 by 1080. */
  readonly bench: boolean;
}

/** How one drawn frame looks, in numbers. */
interface FrameStats {
  readonly mean: number;
  readonly spread: number;
  readonly black: number;
  readonly white: number;
}

/** One check that failed, with what it measured. */
interface Failure {
  readonly subject: string;
  readonly check: string;
  readonly detail: string;
}

/** A thumbnail, as base64 WebP. */
interface Thumbnail {
  readonly name: string;
  readonly data: string;
}

/** A timing at 1920 by 1080, in milliseconds. */
interface Timing {
  readonly subject: string;
  readonly quality: Quality;
  readonly gpu: number | null;
  readonly cpu: number;
  readonly draws: number;
  readonly megabytes: number;
}

export interface ValidateResult {
  readonly gpu: string;
  readonly checked: number;
  readonly failures: readonly Failure[];
  readonly lines: readonly string[];
  readonly thumbnails: readonly Thumbnail[];
  readonly timings: readonly Timing[];
}

/** The size frames are checked at, and the size of the docs pictures. */
const CHECK = { width: 480, height: 270 };
const PICTURE = { width: 960, height: 540 };
const BENCH = { width: 1920, height: 1080 };
/** Frames a second the clock is stepped at: two simulation ticks a frame. */
const FRAME_RATE = 30;
/** The moments, in seconds, each preset is looked at. */
const MOMENTS = [0, 3, 12] as const;
/** The moment a docs picture is taken. */
const PICTURE_TIME = 8;
/**
 * Effects whose docs picture needs another moment, because their system
 * grows slowly, or another moving source, because what they remember is
 * bodies passing rather than drifting tone, or none, because what they
 * forget is the picture itself. `docs/effects.md` says so under each picture.
 */
const PICTURE_OVERRIDES: Readonly<Record<string, { seconds?: number; source?: string | null }>> = {
  'chronological-fracture': { seconds: 20 },
  'digital-sediment': { seconds: 20 },
  'memory-decay': { seconds: 30, source: null },
  'structural-fatigue': { seconds: 20 },
  'temporal-fossils': { seconds: 20, source: 'orbital-patterns' },
};
const QUALITIES: readonly Quality[] = ['low', 'medium', 'ultra', 'high'];
/** The sample an effect is checked on, unless it is listed below. */
const CHECK_SAMPLE = '/samples/landscape.svg';
/**
 * The sample a docs picture is drawn on: Chart, except for the emergent
 * systems, which work on a picture and are drawn on Landscape, and Magnetic
 * Typography, which is made for lettering. `docs/effects.md` says which.
 */
const PICTURE_SAMPLE = '/samples/chart.svg';
const EMERGENT_PICTURE_SAMPLE = '/samples/landscape.svg';
const LETTERING_SAMPLE = '/samples/wordmark.svg';
const EMERGENT: readonly string[] = [
  'Living Systems',
  'Optical Phenomena',
  'Time & Memory',
  'Mathematical Anomalies',
  'Physical Transformations',
];
const pictureSample = (effect: Effect): string =>
  effect.id === 'magnetic-typography'
    ? LETTERING_SAMPLE
    : EMERGENT.includes(effect.category)
      ? EMERGENT_PICTURE_SAMPLE
      : PICTURE_SAMPLE;
/**
 * A visual that moves on its own, put before an effect that needs a moving
 * picture, with the preset whose colours it takes: grey fog, so the picture
 * of the effect after it is not coloured by the source. It keeps its default
 * flow, because Fog's own drifts too slowly to leave a trace to remember.
 */
const MOVING_SOURCE = 'noise-flow';
const MOVING_PRESET = 'Fog';
/**
 * A spread of brightness below which a frame counts as flat, out of 255, and
 * a mean difference above which two frames count as different.
 */
const FLAT_SPREAD = 2;
const DIFFERENT = 0.6;

/**
 * Categories whose presets are whole looks, which must differ from each
 * other. The presets of a post effect or a transition may be close settings
 * of one look, and depth effects have no depth map on the test picture.
 */
const DISTINCT_PRESETS: readonly string[] = [
  'Generative',
  'Biological',
  'Mathematical',
  'Optical',
  'Fluid Systems',
  'Image & Environment',
  'Living Systems',
  'Optical Phenomena',
  'Time & Memory',
  'Mathematical Anomalies',
  'Physical Transformations',
];

/** Whether an effect keeps state or reads the past, so it must change over time. */
const evolves = (source: string): boolean => /@simulate\b|@history\b/.test(source);
/** Whether an effect reads the past, so it is checked on a moving picture. */
const readsPast = (source: string): boolean => /@history\b|\buFeedback\b/.test(source);

export async function validate(request: ValidateRequest): Promise<ValidateResult> {
  const canvas = document.createElement('canvas');
  const renderer = Renderer.create(canvas);
  const gl = canvas.getContext('webgl2');
  if (!renderer || !gl) {
    throw new Error('This browser has no WebGL2.');
  }
  const failures: Failure[] = [];
  const lines: string[] = [];
  const thumbnails: Thumbnail[] = [];
  const timings: Timing[] = [];
  let checked = 0;

  const fail = (subject: string, check: string, detail: string): void => {
    failures.push({ subject, check, detail });
    lines.push(`FAIL ${subject}: ${check} (${detail})`);
  };

  const samples = new Map<string, MediaInput>();
  const sample = async (url: string): Promise<MediaInput> => {
    const known = samples.get(url);
    if (known) {
      return known;
    }
    const loaded = await loadSample(url, url);
    samples.set(url, loaded);
    return loaded;
  };

  // The renderer sizes the canvas itself. Setting the canvas first would make
  // it think nothing changed, and the fitted inputs would keep their old size.
  const resize = (size: { readonly width: number; readonly height: number }): void => {
    renderer.resize(size.width, size.height);
  };

  const frame: FrameInputs = {
    time: 0,
    mouseX: 0.5,
    mouseY: 0.5,
    progress: 0.5,
    sound: new Float32Array(4),
  };

  /**
   * Draw from a restart up to a moment, at the clock's fixed rate, bringing
   * the inputs up to date before each frame as the app does.
   */
  const runTo = (seconds: number, from: number, inputs: readonly (MediaInput | null)[]): void => {
    const first = Math.round(from * FRAME_RATE);
    const last = Math.round(seconds * FRAME_RATE);
    for (let drawn = first; drawn <= last; drawn += 1) {
      frame.time = drawn / FRAME_RATE;
      for (const input of inputs) {
        input?.update?.(frame.time, canvas.width, canvas.height);
      }
      renderer.render(frame);
    }
  };

  const pixels = new Uint8Array(BENCH.width * BENCH.height * 4);
  /** Read the canvas back, right after the draw that filled it. */
  const read = (): Uint8Array => {
    const size = canvas.width * canvas.height * 4;
    gl.readPixels(0, 0, canvas.width, canvas.height, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
    return pixels.slice(0, size);
  };

  const stats = (data: Uint8Array): FrameStats => {
    let sum = 0;
    let squares = 0;
    let black = 0;
    let white = 0;
    let count = 0;
    for (let at = 0; at < data.length; at += 16) {
      const level = ((data[at] ?? 0) + (data[at + 1] ?? 0) + (data[at + 2] ?? 0)) / 3;
      sum += level;
      squares += level * level;
      black += level < 3 ? 1 : 0;
      white += level > 252 ? 1 : 0;
      count += 1;
    }
    const mean = sum / count;
    return {
      mean,
      spread: Math.sqrt(Math.max(0, squares / count - mean * mean)),
      black: black / count,
      white: white / count,
    };
  };

  const difference = (one: Uint8Array, other: Uint8Array): number => {
    let sum = 0;
    let count = 0;
    for (let at = 0; at < one.length; at += 4) {
      sum +=
        Math.abs((one[at] ?? 0) - (other[at] ?? 0)) +
        Math.abs((one[at + 1] ?? 0) - (other[at + 1] ?? 0)) +
        Math.abs((one[at + 2] ?? 0) - (other[at + 2] ?? 0));
      count += 3;
    }
    return sum / Math.max(1, count);
  };

  /** Hand the renderer a stack, compile it at every quality, and leave it at High. */
  const install = (
    subject: string,
    layers: readonly Layer[],
    output: Source | null,
    values: readonly ReadonlyMap<string, unknown>[] | null,
    compile = true,
  ): boolean => {
    // A stack already compiled only needs its values: compiling a large
    // shader four times over takes ANGLE many seconds.
    if (compile) {
      renderer.setStack([], null);
      renderer.setStack(layers, output);
    }
    for (const quality of compile ? QUALITIES : []) {
      renderer.setQuality(quality);
      for (const layer of layers) {
        const result = renderer.compileLayer(layer.id, layer.source);
        if (!result.ok) {
          fail(subject, `compiles at ${quality}`, result.log.split('\n')[0] ?? '');
          return false;
        }
      }
    }
    layers.forEach((layer, index) => {
      const specs = parseUniforms(layer.source);
      const wanted = values?.[index];
      const bindings = wanted
        ? bindingsFromJson(specs, Object.fromEntries(wanted))
        : new Map(layer.values);
      if (wanted && bindings.size !== wanted.size) {
        fail(
          subject,
          'preset values fit controls',
          `${String(wanted.size - bindings.size)} did not`,
        );
      }
      renderer.setUniforms(layer.id, resolveBindings(specs, bindings));
    });
    return true;
  };

  /** Build a stack of library effects in a chain, as the Stack panel would. */
  const chain = (
    effects: readonly Effect[],
  ): { layers: readonly Layer[]; output: Source | null } => {
    const stack = createStack();
    for (const effect of effects) {
      stack.add(effect.id, effect.source);
    }
    return { layers: stack.layers, output: stack.output };
  };

  const glClean = (subject: string): void => {
    const error = gl.getError();
    if (error !== gl.NO_ERROR) {
      fail(subject, 'no WebGL error', `error ${String(error)}`);
    }
  };

  const describe = (moment: number, look: FrameStats): string =>
    `t=${String(moment)} mean ${look.mean.toFixed(0)} spread ${look.spread.toFixed(1)} black ${(look.black * 100).toFixed(0)}%`;

  const chosen =
    request.only.length > 0
      ? EFFECTS.filter((effect) => request.only.includes(effect.id))
      : EFFECTS;
  const moving = EFFECTS.find((effect) => effect.id === MOVING_SOURCE) ?? null;
  const movingValues = new Map<string, unknown>(
    Object.entries(
      moving?.presets.find((each) => each.name === MOVING_PRESET)?.values ?? {},
    ).filter(([name]) => name.startsWith('uColor')),
  );

  if (request.effects) {
    resize(CHECK);
    for (const effect of chosen) {
      const before = readsPast(effect.source) && moving ? [moving] : [];
      const { layers, output } = chain([...before, effect]);
      const input = await sample(CHECK_SAMPLE);
      renderer.setInput('a', input);
      const presets =
        effect.presets.length > 0 ? effect.presets : [{ name: 'Default', values: {} }];
      const finals: { readonly name: string; readonly data: Uint8Array }[] = [];
      for (const preset of presets) {
        const subject = `${effect.id}:${preset.name}`;
        const values = [...before.map(() => movingValues), new Map(Object.entries(preset.values))];
        // The stack is compiled for the first preset; the rest only change values.
        if (!install(subject, layers, output, values, preset === presets[0])) {
          break;
        }
        checked += 1;
        const failedBefore = failures.length;
        renderer.restart();
        const looks: string[] = [];
        let start: Uint8Array | null = null;
        let early: Uint8Array | null = null;
        let previous = 0;
        for (const moment of MOMENTS) {
          runTo(moment, previous === 0 && moment === 0 ? 0 : previous + 1 / FRAME_RATE, [input]);
          previous = moment;
          const data = read();
          const look = stats(data);
          looks.push(describe(moment, look));
          if (moment === 0) {
            start = data;
          } else if (moment === MOMENTS[1]) {
            early = data;
          }
          if (moment > 0 && look.spread < FLAT_SPREAD) {
            fail(subject, 'shows structure', describe(moment, look));
          }
          if (moment > 0 && look.black > 0.985) {
            fail(subject, 'is not black', describe(moment, look));
          }
          if (moment === MOMENTS[MOMENTS.length - 1]) {
            finals.push({ name: preset.name, data });
            if (evolves(effect.source) && early && difference(early, data) < DIFFERENT) {
              fail(
                subject,
                'changes over time',
                `difference ${difference(early, data).toFixed(2)}`,
              );
            }
          }
        }
        glClean(subject);
        // A restart must give the same start, whatever ran before it.
        renderer.restart();
        runTo(0, 0, [input]);
        const again = read();
        if (start && evolves(effect.source) && difference(start, again) > 0.5) {
          fail(subject, 'restarts the same', `difference ${difference(start, again).toFixed(2)}`);
        }
        if (failures.length === failedBefore) {
          lines.push(`ok   ${subject}  ${looks.join(' | ')}`);
        }
      }
      // The presets of a visual must not be the same picture twice.
      const distinct = DISTINCT_PRESETS.includes(effect.category);
      for (let one = 0; distinct && one < finals.length; one += 1) {
        for (let other = one + 1; other < finals.length; other += 1) {
          const first = finals[one];
          const second = finals[other];
          if (first && second && difference(first.data, second.data) < DIFFERENT) {
            fail(effect.id, 'presets differ', `${first.name} and ${second.name}`);
          }
        }
      }
    }
  }

  /** Load one saved input: a sample or a line of text, or nothing. */
  const inputOf = async (record: InputRecord | null): Promise<MediaInput | null> => {
    if (record?.kind === 'sample') {
      return sample(record.sample.url);
    }
    return record?.kind === 'text' ? createTextInput(record.settings) : null;
  };
  /** Put a composition's inputs A and B in place, and return them. */
  const applyInputs = async (inputs: SavedInputs): Promise<readonly (MediaInput | null)[]> => {
    const a = await inputOf(inputs.slots.a.source);
    const b = await inputOf(inputs.slots.b.source);
    renderer.setInput('a', a);
    renderer.setInput('b', b);
    return [a, b];
  };

  const compositionStack = (
    composition: Composition,
  ): ReturnType<typeof buildComposition> | null => {
    try {
      return buildComposition(composition, EFFECTS);
    } catch (error) {
      fail(
        composition.id,
        'builds from the library',
        error instanceof Error ? error.message : String(error),
      );
      return null;
    }
  };

  if (request.compositions) {
    resize(CHECK);
    for (const composition of COMPOSITIONS) {
      const saved = compositionStack(composition);
      if (!saved) {
        continue;
      }
      const inputs = await applyInputs(composition.inputs);
      if (!install(composition.id, saved.stack.layers, saved.stack.output, null)) {
        continue;
      }
      checked += 1;
      renderer.restart();
      runTo(12, 0, inputs);
      const look = stats(read());
      if (look.spread < FLAT_SPREAD || look.black > 0.985) {
        fail(composition.id, 'shows structure', describe(12, look));
      }
      glClean(composition.id);
      lines.push(`ok   composition ${composition.id}  ${describe(12, look)}`);
    }
    // Masks decide how layers combine, as compositions do, so they are
    // checked with them.
    checked += await checkMasks({
      renderer,
      gl,
      canvas,
      fail,
      pass: (line) => {
        lines.push(line);
      },
    });
  }

  // Docs pictures: the effect's first preset on its sample, or after a moving
  // visual for an effect that reads the past; a composition as it opens.
  if (request.thumbnails.length > 0) {
    resize(PICTURE);
    for (const id of request.thumbnails) {
      const effect = EFFECTS.find((each) => each.id === id);
      const composition = COMPOSITIONS.find((each) => each.id === id);
      let inputs: readonly (MediaInput | null)[];
      if (effect) {
        const source = PICTURE_OVERRIDES[id]?.source;
        const own = source ? EFFECTS.find((each) => each.id === source) : undefined;
        const mover = source === null ? null : (own ?? moving);
        const before = readsPast(effect.source) && mover ? [mover] : [];
        const { layers, output } = chain([...before, effect]);
        const input = await sample(pictureSample(effect));
        renderer.setInput('a', input);
        renderer.setInput('b', null);
        inputs = [input];
        const values = [
          ...before.map(() => (own ? new Map<string, unknown>() : movingValues)),
          new Map(Object.entries(effect.presets[0]?.values ?? {})),
        ];
        if (!install(id, layers, output, values)) {
          continue;
        }
      } else if (composition) {
        const saved = compositionStack(composition);
        if (!saved) {
          continue;
        }
        inputs = await applyInputs(composition.inputs);
        if (!install(id, saved.stack.layers, saved.stack.output, null)) {
          continue;
        }
      } else {
        fail(id, 'exists', 'no effect or composition has this id');
        continue;
      }
      renderer.restart();
      runTo(PICTURE_OVERRIDES[id]?.seconds ?? PICTURE_TIME, 0, inputs);
      const url = canvas.toDataURL('image/webp', 0.9);
      thumbnails.push({
        name: composition ? `compositions/${id}` : id,
        data: url.slice(url.indexOf(',') + 1),
      });
    }
  }

  // Timing: the first preset at 1920 by 1080, at High and at Low. GPU time
  // comes from the renderer's timer queries, the median of the frames it
  // kept; CPU time is how long `render` takes to return, which is the
  // JavaScript and the driver's queueing, not the GPU's work.
  if (request.bench) {
    resize(BENCH);
    for (const effect of chosen) {
      const before = readsPast(effect.source) && moving ? [moving] : [];
      const { layers, output } = chain([...before, effect]);
      const input = await sample(CHECK_SAMPLE);
      renderer.setInput('a', input);
      renderer.setInput('b', null);
      for (const quality of ['high', 'low'] as const) {
        if (!install(effect.id, layers, output, null)) {
          break;
        }
        renderer.setQuality(quality);
        renderer.restart();
        runTo(2, 0, [input]);
        // The browser coarsens its clock to about a tenth of a millisecond,
        // so a median of single frames would read 0; the mean of their sum
        // is not biased by the coarsening.
        let cpu = 0;
        const runs = 90;
        for (let run = 0; run < runs; run += 1) {
          frame.time += 1 / 60;
          input.update?.(frame.time, canvas.width, canvas.height);
          const begun = performance.now();
          renderer.render(frame);
          cpu += performance.now() - begun;
          // Wait for the GPU, so the timer's answers arrive and frames do not pile up.
          gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
          await new Promise((resolve) => setTimeout(resolve, 0));
        }
        const cost = renderer.measure();
        timings.push({
          subject: effect.id,
          quality,
          gpu: cost.milliseconds,
          cpu: cpu / runs,
          draws: cost.draws,
          megabytes: cost.bytes / (1024 * 1024),
        });
      }
    }
  }

  const gpuName = renderer.describeGpu();
  renderer.dispose();
  return { gpu: gpuName, checked, failures, lines, thumbnails, timings };
}
