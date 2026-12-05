import { parseHexColor } from '../controls/hex-color';
import type { AudioSettings } from '../media/audio-bands';
import { DEFAULT_AUDIO } from '../media/audio-bands';
import type { AudioInput } from '../media/audio-input';
import type { Drive } from '../media/audio-drive';
import { DEFAULT_COLOR_FIELD } from '../media/color-field-input';
import type {
  ColorFieldSettings,
  DepthWhite,
  FitMode,
  InputSlot,
  MediaInput,
  ModelSettings,
  TextSettings,
} from '../media/media-input';
import type { InputOrigin } from '../media/media-inputs';
import type { CameraControl } from '../media/model-camera';
import { CAMERA_SLIDERS } from '../media/model-camera';
import { DEFAULT_MODEL } from '../media/model-input';
import type { Sample } from '../media/samples';
import { DEPTH_SAMPLES, MODEL_SAMPLES, SAMPLES } from '../media/samples';
import { DEFAULT_TEXT, fontFile, textFonts } from '../media/text-input';
import { isRecord, readDrives, readNumber } from './json-values';

/**
 * Where a saved input's media came from. Samples, text and colour fields
 * come back exactly.
 * Files come back if the stack's folder kept them (`stored`), and otherwise
 * are asked for again by name, as are the camera and the screen, which need
 * the user's permission each time.
 */
export type InputRecord =
  | { readonly kind: 'sample'; readonly sample: Sample }
  | { readonly kind: 'files'; readonly names: readonly string[]; readonly stored: boolean }
  /** `font` names a font file kept with the stack, or is null for one PASS ships with. */
  | { readonly kind: 'text'; readonly settings: TextSettings; readonly font: string | null }
  | { readonly kind: 'color-field'; readonly settings: ColorFieldSettings }
  | { readonly kind: 'webcam' }
  | { readonly kind: 'screen' }
  | { readonly kind: 'model-depth'; readonly of: 'a' | 'b' };

/** One media input as a stack saves it. */
export interface SlotRecord {
  /** What fills it, or null when it is empty. */
  readonly source: InputRecord | null;
  readonly fit: FitMode;
  /** How a model in it is looked at, or null when it holds no model. */
  readonly model: ModelSettings | null;
  /** The frame rate of a sequence of files, or null when it holds none. */
  readonly frameRate: number | null;
}

/** The sound a stack listens to. A file and the microphone are asked for again. */
export type SoundRecord =
  | { readonly kind: 'beat' }
  | { readonly kind: 'microphone' }
  | { readonly kind: 'file'; readonly name: string };

/** Everything under Input that a stack keeps with it. */
export interface SavedInputs {
  readonly slots: Readonly<Record<InputSlot, SlotRecord>>;
  readonly white: DepthWhite;
  /** The sound, or null when there is none. */
  readonly sound: SoundRecord | null;
  readonly audio: AudioSettings;
}

const [FIRST_SAMPLE, SECOND_SAMPLE] = SAMPLES;

/** An empty input, fitted the default way. */
const EMPTY_SLOT: SlotRecord = { source: null, fit: 'fill', model: null, frameRate: null };

/** The inputs PASS starts with, and a new stack gets: the first two samples in A and B. */
export const STARTING_INPUTS: SavedInputs = {
  slots: {
    a: { ...EMPTY_SLOT, source: FIRST_SAMPLE ? { kind: 'sample', sample: FIRST_SAMPLE } : null },
    b: { ...EMPTY_SLOT, source: SECOND_SAMPLE ? { kind: 'sample', sample: SECOND_SAMPLE } : null },
    depth: EMPTY_SLOT,
  },
  white: 'near',
  sound: null,
  audio: DEFAULT_AUDIO,
};

/** The largest file a stack keeps a copy of: enough for a photo or a model, not a film. */
export const STORE_LIMIT = 25 * 1024 * 1024;

const SLOTS: readonly InputSlot[] = ['a', 'b', 'depth'];

/** The most characters of text, names and shape keys read back, so a damaged file cannot run away. */
const TEXT_LIMIT = 10_000;
const LIST_LIMIT = 1_000;

/** The frame rates a sequence's slider offers. */
const FRAME_RATE = { min: 1, max: 60 };

/**
 * The ranges the settings' sliders allow, so a value read back is one a hand
 * could have set. They match the sliders in `ui/text-options.ts`,
 * `ui/color-field-options.ts`, `ui/model-options.ts` and `ui/audio-row.ts`.
 */
const TEXT_RANGES = {
  weight: { min: 100, max: 900 },
  size: { min: 0.02, max: 0.8 },
  tracking: { min: -0.1, max: 0.5 },
  leading: { min: 0.7, max: 2 },
} as const;
const ANGLE_RANGE = { min: 0, max: 360 } as const;
const MODEL_RANGES = {
  spin: { min: -180, max: 180 },
  speed: { min: 0, max: 2 },
} as const;
const AUDIO_RANGES = {
  sensitivity: { min: 0, max: 4 },
  smoothing: { min: 0, max: 1 },
} as const;

/** Whether a stack keeps a copy of this file: pictures and models, but not video or sound. */
export function canStore(file: File): boolean {
  return (
    file.size <= STORE_LIMIT && !file.type.startsWith('video/') && !file.type.startsWith('audio/')
  );
}

/** Where a stack keeps a copy of a file of one of its inputs, inside its own folder. */
export function mediaPath(slot: InputSlot, name: string): string {
  return `media/${slot}/${name}`;
}

/** Where a stack keeps a copy of a font file its text is set in. */
export function fontPath(name: string): string {
  return `media/fonts/${name}`;
}

/**
 * Record one input as it stands: what fills it, how it is fitted, and the
 * settings of a model or a sequence in it.
 */
export function recordSlot(
  origin: InputOrigin | null,
  input: MediaInput | null,
  fit: FitMode,
): SlotRecord {
  return {
    source: origin && recordOrigin(origin, input),
    fit,
    model: input?.kind === 'model' ? input.settings : null,
    frameRate: input?.kind === 'sequence' && origin?.kind === 'files' ? input.frameRate : null,
  };
}

function recordOrigin(origin: InputOrigin, input: MediaInput | null): InputRecord {
  switch (origin.kind) {
    case 'sample':
    case 'webcam':
    case 'screen':
    case 'model-depth':
      return origin;
    case 'files':
      return {
        kind: 'files',
        names: origin.files.map((file) => file.name),
        stored: origin.files.every(canStore),
      };
    case 'text': {
      const settings = input?.kind === 'text' ? input.settings : DEFAULT_TEXT;
      return { kind: 'text', settings, font: fontFile(settings.family)?.name ?? null };
    }
    case 'color-field':
      return {
        kind: 'color-field',
        settings: input?.kind === 'color-field' ? input.settings : DEFAULT_COLOR_FIELD,
      };
  }
}

/** Record the sound in use, or null when there is none. */
export function recordSound(input: AudioInput | null): SoundRecord | null {
  if (input === null) {
    return null;
  }
  switch (input.kind) {
    case 'beat':
    case 'microphone':
      return { kind: input.kind };
    case 'file':
      return { kind: 'file', name: input.label };
  }
}

/**
 * The files a stack's folder keeps for its inputs, by their path in it: the
 * pictures and models of each input that has them, and the font files its
 * text is set in.
 */
export function inputFiles(
  origins: Readonly<Record<InputSlot, InputOrigin | null>>,
  texts: Readonly<Record<InputSlot, TextSettings | null>>,
): Map<string, File> {
  const files = new Map<string, File>();
  for (const slot of SLOTS) {
    const origin = origins[slot];
    if (origin?.kind === 'files' && origin.files.every(canStore)) {
      for (const file of origin.files) {
        files.set(mediaPath(slot, file.name), file);
      }
    }
    const font = texts[slot] && fontFile(texts[slot].family);
    if (font) {
      files.set(fontPath(font.name), font);
    }
  }
  return files;
}

/** The paths in a stack's folder that its inputs refer to, whether or not they are loaded now. */
export function referencedPaths(inputs: SavedInputs): Set<string> {
  const paths = new Set<string>();
  for (const slot of SLOTS) {
    const { source } = inputs.slots[slot];
    if (source?.kind === 'files' && source.stored) {
      for (const name of source.names) {
        paths.add(mediaPath(slot, name));
      }
    } else if (source?.kind === 'text' && source.font !== null) {
      paths.add(fontPath(source.font));
    }
  }
  return paths;
}

/** Write the inputs in their saved form. */
export function writeInputs(inputs: SavedInputs): unknown {
  return {
    ...Object.fromEntries(SLOTS.map((slot) => [slot, writeSlot(inputs.slots[slot])])),
    white: inputs.white,
    sound: inputs.sound,
    audio: inputs.audio,
  };
}

function writeSlot(slot: SlotRecord): unknown {
  return {
    source: slot.source && writeSource(slot.source),
    fit: slot.fit,
    model: slot.model && writeModel(slot.model),
    frameRate: slot.frameRate,
  };
}

function writeSource(source: InputRecord): unknown {
  switch (source.kind) {
    case 'sample':
      return { sample: source.sample.url };
    case 'files':
      return { files: source.names, stored: source.stored };
    case 'text':
      return { text: source.settings, font: source.font };
    case 'color-field':
      return { colorField: source.settings };
    case 'webcam':
    case 'screen':
      return { live: source.kind };
    case 'model-depth':
      return { depthOf: source.of };
  }
}

function writeModel(model: ModelSettings): unknown {
  return {
    ...model,
    shapeDrives: Object.fromEntries(model.shapeDrives),
    cameraDrives: Object.fromEntries(model.cameraDrives),
  };
}

/**
 * Read saved inputs. Like the rest of a stack file they are not trusted:
 * the result is null if there are none, a sample must be one PASS ships
 * with, and every setting is held inside the range its slider allows.
 */
export function readInputs(value: unknown): SavedInputs | null {
  if (!isRecord(value)) {
    return null;
  }
  const slot = (each: InputSlot): SlotRecord => {
    const saved = value[each];
    return isRecord(saved)
      ? {
          source: readSource(saved.source, each),
          fit: saved.fit === 'whole' ? 'whole' : 'fill',
          model: isRecord(saved.model) ? readModel(saved.model) : null,
          frameRate:
            typeof saved.frameRate === 'number'
              ? readNumber(saved.frameRate, FRAME_RATE.min, FRAME_RATE.max, FRAME_RATE.min)
              : null,
        }
      : EMPTY_SLOT;
  };
  const audio = isRecord(value.audio) ? value.audio : {};
  const { sensitivity, smoothing } = AUDIO_RANGES;
  return {
    slots: { a: slot('a'), b: slot('b'), depth: slot('depth') },
    white: value.white === 'far' ? 'far' : 'near',
    sound: readSound(value.sound),
    audio: {
      sensitivity: readNumber(
        audio.sensitivity,
        sensitivity.min,
        sensitivity.max,
        DEFAULT_AUDIO.sensitivity,
      ),
      smoothing: readNumber(audio.smoothing, smoothing.min, smoothing.max, DEFAULT_AUDIO.smoothing),
    },
  };
}

/** Read what filled an input. Only PASS's own samples are loaded from an address. */
function readSource(value: unknown, slot: InputSlot): InputRecord | null {
  if (!isRecord(value)) {
    return null;
  }
  const samples = slot === 'depth' ? DEPTH_SAMPLES : [...SAMPLES, ...MODEL_SAMPLES];
  const sample = samples.find((each) => each.url === value.sample);
  if (sample) {
    return { kind: 'sample', sample };
  }
  if (Array.isArray(value.files)) {
    const listed: readonly unknown[] = value.files;
    const names = listed.slice(0, LIST_LIMIT).filter((name): name is string => isFileName(name));
    return names.length > 0 ? { kind: 'files', names, stored: value.stored === true } : null;
  }
  if (isRecord(value.text)) {
    return {
      kind: 'text',
      settings: readText(value.text),
      font: isFileName(value.font) ? value.font : null,
    };
  }
  // A colour field fills A or B; it says nothing about distance.
  if (slot !== 'depth' && isRecord(value.colorField)) {
    return { kind: 'color-field', settings: readColorField(value.colorField) };
  }
  if (value.live === 'webcam' || value.live === 'screen') {
    return { kind: value.live };
  }
  if (slot === 'depth' && (value.depthOf === 'a' || value.depthOf === 'b')) {
    return { kind: 'model-depth', of: value.depthOf };
  }
  return null;
}

/**
 * Whether a saved name can be a file in a stack's folder: one name, not a
 * path, so a stack file cannot reach outside its own folder.
 */
function isFileName(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value !== '' &&
    value !== '.' &&
    value !== '..' &&
    value.length <= 255 &&
    !/[/\\]/.test(value)
  );
}

function readText(value: Record<string, unknown>): TextSettings {
  const { weight, size, tracking, leading } = TEXT_RANGES;
  const builtIn = textFonts().find((font) => font.file === null && font.family === value.family);
  return {
    text: typeof value.text === 'string' ? value.text.slice(0, TEXT_LIMIT) : DEFAULT_TEXT.text,
    family: builtIn?.family ?? DEFAULT_TEXT.family,
    weight: readNumber(value.weight, weight.min, weight.max, DEFAULT_TEXT.weight),
    size: readNumber(value.size, size.min, size.max, DEFAULT_TEXT.size),
    tracking: readNumber(value.tracking, tracking.min, tracking.max, DEFAULT_TEXT.tracking),
    leading: readNumber(value.leading, leading.min, leading.max, DEFAULT_TEXT.leading),
    align:
      value.align === 'left' || value.align === 'center' || value.align === 'right'
        ? value.align
        : DEFAULT_TEXT.align,
    color: readColor(value.color, DEFAULT_TEXT.color),
    background: readColor(value.background, DEFAULT_TEXT.background),
  };
}

function readColorField(value: Record<string, unknown>): ColorFieldSettings {
  return {
    style:
      value.style === 'solid' || value.style === 'linear' || value.style === 'radial'
        ? value.style
        : DEFAULT_COLOR_FIELD.style,
    from: readColor(value.from, DEFAULT_COLOR_FIELD.from),
    to: readColor(value.to, DEFAULT_COLOR_FIELD.to),
    angle: readNumber(value.angle, ANGLE_RANGE.min, ANGLE_RANGE.max, DEFAULT_COLOR_FIELD.angle),
  };
}

function readColor(value: unknown, fallback: string): string {
  return typeof value === 'string' && parseHexColor(value) ? value : fallback;
}

function readModel(value: Record<string, unknown>): ModelSettings {
  const camera = (id: CameraControl): number => {
    const slider = CAMERA_SLIDERS.find((each) => each.id === id);
    return slider
      ? readNumber(value[id], slider.min, slider.max, DEFAULT_MODEL[id])
      : DEFAULT_MODEL[id];
  };
  const background: readonly unknown[] = Array.isArray(value.background) ? value.background : [];
  const [red, green, blue] = DEFAULT_MODEL.background;
  const shapes: readonly unknown[] = Array.isArray(value.shapes) ? value.shapes : [];
  const shapeDrives = new Map<number, Drive>();
  for (const [key, drive] of readDrives(value.shapeDrives)) {
    const index = Number(key);
    if (Number.isInteger(index) && index >= 0 && index < LIST_LIMIT) {
      shapeDrives.set(index, drive);
    }
  }
  const cameraDrives = new Map<CameraControl, Drive>();
  for (const [key, drive] of readDrives(value.cameraDrives)) {
    const slider = CAMERA_SLIDERS.find((each) => each.id === key);
    if (slider) {
      cameraDrives.set(slider.id, drive);
    }
  }
  return {
    spin: readNumber(value.spin, MODEL_RANGES.spin.min, MODEL_RANGES.spin.max, DEFAULT_MODEL.spin),
    rotate: camera('rotate'),
    tilt: camera('tilt'),
    distance: camera('distance'),
    lens: camera('lens'),
    light: camera('light'),
    background: [
      readNumber(background[0], 0, 1, red),
      readNumber(background[1], 0, 1, green),
      readNumber(background[2], 0, 1, blue),
    ],
    animation: Math.round(readNumber(value.animation, -1, LIST_LIMIT, DEFAULT_MODEL.animation)),
    speed: readNumber(
      value.speed,
      MODEL_RANGES.speed.min,
      MODEL_RANGES.speed.max,
      DEFAULT_MODEL.speed,
    ),
    // A weight the model's own slider holds in range once the model says
    // what range that is; here it only has to be a number.
    shapes: shapes
      .slice(0, LIST_LIMIT)
      .map((weight) => (typeof weight === 'number' && Number.isFinite(weight) ? weight : null)),
    shapeDrives,
    cameraDrives,
  };
}

function readSound(value: unknown): SoundRecord | null {
  if (!isRecord(value)) {
    return null;
  }
  if (value.kind === 'beat' || value.kind === 'microphone') {
    return { kind: value.kind };
  }
  return value.kind === 'file' && typeof value.name === 'string' && value.name !== ''
    ? { kind: 'file', name: value.name.slice(0, TEXT_LIMIT) }
    : null;
}
