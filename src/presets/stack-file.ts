import { parseUniforms } from '../controls/uniform-parser';
import type { InputSlot } from '../media/media-input';
import { SAMPLES } from '../media/samples';
import type {
  BlendMode,
  FixedNode,
  Layer,
  MaskSettings,
  Point,
  Source,
  StackDocument,
} from '../stack/layer';
import { BLEND_MODES, DEFAULT_MASK, MAIN_INPUT, MASK_CHANNELS, settleMask } from '../stack/layer';
import { DEPTH_INPUT, SECOND_INPUT, parseSockets } from '../stack/sockets';
import type { Curve, Key, Shot, ShotSource, Timeline, Track, Transition } from '../stack/timeline';
import {
  CURVE_LIMITS,
  DURATION,
  EASINGS,
  EMPTY_TIMELINE,
  HOLD,
  KEY_EASING,
  KEY_TIME,
} from '../stack/timeline';
import type { JsonValue } from './json-values';
import type { SavedInputs } from './saved-inputs';
import { readInputs, writeInputs } from './saved-inputs';
import { bindingsFromJson, isRecord, jsonFromBinding, readDrives, readNumber } from './json-values';

/** Marks a JSON file as a PASS stack, so other JSON is turned away politely. */
const FORMAT = 'pass-stack';

/** Raised when the file layout changes in a way older versions cannot read. */
const VERSION = 2;

/**
 * The version before wires: a plain list of layers, each one working on the
 * result of the one before. It is still read, and wired up as that chain.
 */
const CHAIN_VERSION = 1;

/** A wire's far end as it is saved: `{"media":"a"}`, `{"media":"depth"}` or `{"layer":"layer-3","output":0}`. */
type SavedSource =
  { readonly media: InputSlot } | { readonly layer: string; readonly output: number };

const FIXED_NODES: readonly FixedNode[] = ['a', 'b', 'depth', 'output'];

/** A stack as it is read back: its layers and wires, and its inputs if it was saved with them. */
export interface SavedStack {
  readonly stack: StackDocument;
  readonly inputs: SavedInputs | null;
}

/**
 * Write a stack as JSON text. Each layer carries its full shader source, so a
 * saved stack still opens after the library changes, and keeps any edits.
 * The inputs are written too when they are given; a stack saved without them
 * opens over whatever the inputs hold.
 */
export function serializeStack(stack: StackDocument, inputs: SavedInputs | null = null): string {
  return JSON.stringify(
    {
      format: FORMAT,
      version: VERSION,
      output: stack.output && writeSource(stack.output),
      nodes: Object.fromEntries(FIXED_NODES.map((node) => [node, writePoint(stack.fixed[node])])),
      layers: stack.layers.map((layer) => ({
        id: layer.id,
        effect: layer.effectId,
        bypass: layer.bypass,
        opacity: layer.opacity,
        blend: layer.blend,
        mask: layer.mask,
        values: Object.fromEntries(
          [...layer.values].map(([name, binding]): [string, JsonValue] => [
            name,
            jsonFromBinding(binding),
          ]),
        ),
        drives: Object.fromEntries(layer.drives),
        inputs: Object.fromEntries(
          [...layer.inputs].map(([input, source]): [string, SavedSource] => [
            input,
            writeSource(source),
          ]),
        ),
        position: writePoint(layer.position),
        source: layer.source,
      })),
      timeline: writeTimeline(stack.timeline),
      inputs: inputs && writeInputs(inputs),
    },
    null,
    2,
  );
}

/**
 * A text that is the same for two stacks exactly when saving them would
 * write the same thing, which is how PASS tells that a stack has been edited
 * since it was saved. Opening a stack gives its layers new ids, so the ids
 * are numbered afresh, in order, before it is written.
 */
export function stackFingerprint(stack: StackDocument, inputs: SavedInputs | null): string {
  const ids = new Map(stack.layers.map((layer, index) => [layer.id, `layer-${String(index)}`]));
  const id = (old: string): string => ids.get(old) ?? old;
  const source = (wire: Source): Source =>
    wire.kind === 'layer' ? { ...wire, id: id(wire.id) } : wire;
  return serializeStack(
    {
      ...stack,
      layers: stack.layers.map((layer) => ({
        ...layer,
        id: id(layer.id),
        inputs: new Map([...layer.inputs].map(([input, wire]) => [input, source(wire)])),
      })),
      output: stack.output && source(stack.output),
      timeline: {
        ...stack.timeline,
        transitions: stack.timeline.transitions.map((transition) => ({
          ...transition,
          layerId: transition.layerId === null ? null : id(transition.layerId),
        })),
        tracks: stack.timeline.tracks.map((track) => ({ ...track, layerId: id(track.layerId) })),
      },
    },
    inputs,
  );
}

/**
 * Read a saved stack. The text comes from a file or from browser storage, so
 * nothing in it is trusted: the result is null if it is not a PASS stack, and
 * any layer, wire or setting that is malformed is dropped or given its default.
 */
export function parseStack(text: string): SavedStack | null {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    return null;
  }
  if (!isRecord(data) || data.format !== FORMAT) {
    return null;
  }
  const { version, layers: saved } = data;
  if ((version !== VERSION && version !== CHAIN_VERSION) || !Array.isArray(saved)) {
    return null;
  }

  const layers: Layer[] = [];
  const taken = new Set<string>();
  for (const entry of saved as unknown[]) {
    if (!isRecord(entry) || typeof entry.source !== 'string') {
      continue;
    }
    const { effect, source, bypass, opacity, blend, mask, values, drives, inputs, position } =
      entry;
    // Wires name layers by id, so every layer needs one that no other has.
    const id =
      typeof entry.id === 'string' && !taken.has(entry.id) ? entry.id : `saved-${layers.length}`;
    taken.add(id);
    layers.push({
      id,
      effectId: typeof effect === 'string' ? effect : null,
      source,
      bypass: bypass === true,
      opacity:
        typeof opacity === 'number' && Number.isFinite(opacity)
          ? Math.min(1, Math.max(0, opacity))
          : 1,
      blend: readBlendMode(blend),
      mask: readMask(mask),
      // Values are saved without their types. The shader's own declarations
      // say what each one must be.
      values: bindingsFromJson(parseUniforms(source), isRecord(values) ? values : {}),
      drives: readDrives(drives),
      inputs: readWires(inputs),
      position: readPoint(position),
    });
  }

  if (version === CHAIN_VERSION) {
    return { stack: chain(layers), inputs: null };
  }
  // A stack saved before the timeline has none, and reads as an empty one.
  const nodes = isRecord(data.nodes) ? data.nodes : {};
  return {
    stack: {
      layers,
      output: readSource(data.output),
      fixed: {
        a: readPoint(nodes.a),
        b: readPoint(nodes.b),
        depth: readPoint(nodes.depth),
        output: readPoint(nodes.output),
      },
      timeline: readTimeline(data.timeline),
    },
    // A stack saved before its inputs were has none, and opens over what
    // the inputs hold.
    inputs: readInputs(data.inputs),
  };
}

/**
 * Wire layers into a straight chain, as every stack was before it had wires:
 * the first reads input A, each of the others reads the one before, and the
 * last is what the output shows.
 */
function chain(layers: readonly Layer[]): StackDocument {
  let previous: Source = { kind: 'media', slot: 'a' };
  const wired = layers.map((layer): Layer => {
    const inputs = new Map<string, Source>([[MAIN_INPUT, previous]]);
    const names = parseSockets(layer.source).inputs.map((input) => input.name);
    if (names.includes(SECOND_INPUT)) {
      inputs.set(SECOND_INPUT, { kind: 'media', slot: 'b' });
    }
    if (names.includes(DEPTH_INPUT)) {
      inputs.set(DEPTH_INPUT, { kind: 'media', slot: 'depth' });
    }
    previous = { kind: 'layer', id: layer.id, output: 0 };
    return { ...layer, inputs };
  });
  return {
    layers: wired,
    output: previous,
    fixed: { a: null, b: null, depth: null, output: null },
    timeline: EMPTY_TIMELINE,
  };
}

function writeSource(source: Source): SavedSource {
  return source.kind === 'media'
    ? { media: source.slot }
    : { layer: source.id, output: source.output };
}

function readSource(value: unknown): Source | null {
  if (!isRecord(value)) {
    return null;
  }
  const { media, layer, output } = value;
  if (media === 'a' || media === 'b' || media === 'depth') {
    return { kind: 'media', slot: media };
  }
  if (typeof layer === 'string') {
    const isIndex = typeof output === 'number' && Number.isInteger(output) && output >= 0;
    return { kind: 'layer', id: layer, output: isIndex ? output : 0 };
  }
  return null;
}

function readWires(value: unknown): Map<string, Source> {
  const inputs = new Map<string, Source>();
  for (const [input, saved] of Object.entries(isRecord(value) ? value : {})) {
    const source = readSource(saved);
    if (source) {
      inputs.set(input, source);
    }
  }
  return inputs;
}

function writePoint(point: Point | null): readonly [number, number] | null {
  return point && [point.x, point.y];
}

function readPoint(value: unknown): Point | null {
  if (!Array.isArray(value) || value.length !== 2) {
    return null;
  }
  const pair: readonly unknown[] = value;
  const [x, y] = pair;
  return typeof x === 'number' && typeof y === 'number' && Number.isFinite(x) && Number.isFinite(y)
    ? { x, y }
    : null;
}

function readBlendMode(value: unknown): BlendMode {
  return BLEND_MODES.find((mode) => mode.id === value)?.id ?? 'normal';
}

/**
 * Read how a layer reads its mask. A stack saved before masks had these
 * settings, or with one that is not understood, reads the mask as it comes.
 */
function readMask(value: unknown): MaskSettings {
  if (!isRecord(value)) {
    return DEFAULT_MASK;
  }
  return settleMask({
    channel: MASK_CHANNELS.find((channel) => channel.id === value.channel)?.id ?? 'brightness',
    invert: value.invert === true,
    low: readNumber(value.low, 0, 1, DEFAULT_MASK.low),
    high: readNumber(value.high, 0, 1, DEFAULT_MASK.high),
  });
}

/** Write the timeline. A shot from a file keeps only its name, since the file is not saved. */
function writeTimeline(timeline: Timeline): unknown {
  return {
    loop: timeline.loop,
    shots: timeline.shots.map((shot) => ({
      source:
        shot.source.kind === 'sample' ? { sample: shot.source.url } : { file: shot.source.label },
      hold: shot.hold,
    })),
    transitions: timeline.transitions.map((transition) => ({
      layer: transition.layerId,
      duration: transition.duration,
      easing: transition.easing,
      curve: transition.curve,
    })),
    tracks: timeline.tracks.map((track) => ({
      layer: track.layerId,
      uniform: track.uniform,
      keys: track.keys.map((key) => ({
        time: key.time,
        value: key.value,
        easing: key.easing,
        curve: key.curve,
      })),
    })),
  };
}

/**
 * Read a shot's source. Only PASS's own samples are loaded from an address,
 * so a stack file cannot make PASS fetch from anywhere else.
 */
function readShotSource(value: unknown): ShotSource | null {
  if (!isRecord(value)) {
    return null;
  }
  const sample = SAMPLES.find((each) => each.url === value.sample);
  if (sample) {
    return { kind: 'sample', url: sample.url, label: sample.label };
  }
  return typeof value.file === 'string' && value.file !== ''
    ? { kind: 'file', label: value.file }
    : null;
}

function readCurve(value: unknown, fallback: Curve): Curve {
  if (!Array.isArray(value) || value.length !== 4) {
    return fallback;
  }
  const numbers: readonly unknown[] = value;
  const [x1, y1, x2, y2] = numbers;
  const { x, y } = CURVE_LIMITS;
  return [
    readNumber(x1, x.min, x.max, fallback[0]),
    readNumber(y1, y.min, y.max, fallback[1]),
    readNumber(x2, x.min, x.max, fallback[2]),
    readNumber(y2, y.min, y.max, fallback[3]),
  ];
}

/**
 * Read a saved timeline. A shot that cannot be read is dropped, and the
 * transitions are made to fit the shots that are left: one fewer than them,
 * any missing one a cut.
 */
function readTimeline(value: unknown): Timeline {
  if (!isRecord(value)) {
    return EMPTY_TIMELINE;
  }
  const savedShots: readonly unknown[] = Array.isArray(value.shots) ? value.shots : [];
  const shots = savedShots.flatMap((entry): Shot[] => {
    const source = isRecord(entry) ? readShotSource(entry.source) : null;
    return source && isRecord(entry)
      ? [{ id: '', source, hold: readNumber(entry.hold, HOLD.min, HOLD.max, HOLD.initial) }]
      : [];
  });
  const savedTransitions: readonly unknown[] = Array.isArray(value.transitions)
    ? value.transitions
    : [];
  const custom = EASINGS.find((easing) => easing.id === 'custom')?.curve ?? [0, 0, 1, 1];
  const transitions = shots.slice(1).map((_, index): Transition => {
    const entry = savedTransitions[index];
    const saved = isRecord(entry) ? entry : {};
    return {
      layerId: typeof saved.layer === 'string' ? saved.layer : null,
      duration: readNumber(saved.duration, DURATION.min, DURATION.max, DURATION.initial),
      easing: EASINGS.find((easing) => easing.id === saved.easing)?.id ?? 'ease-in-out',
      curve: readCurve(saved.curve, custom),
    };
  });
  return {
    // Ids name loaded media for this visit only, so they are made afresh.
    shots: shots.map((shot, index) => ({ ...shot, id: `saved-shot-${index}` })),
    transitions,
    tracks: readTracks(value.tracks, custom),
    loop: typeof value.loop === 'boolean' ? value.loop : true,
  };
}

/**
 * Read the tracks of keys. A key without a finite time and value is
 * dropped, keys are put in order of time with the later of two at the same
 * time kept, and a track left with no keys, or a second track for the same
 * slider, is dropped. Whether the slider exists is for the shader to say,
 * when the stack is shown.
 */
function readTracks(value: unknown, custom: Curve): Track[] {
  const saved: readonly unknown[] = Array.isArray(value) ? value : [];
  const tracks: Track[] = [];
  for (const entry of saved) {
    if (!isRecord(entry) || typeof entry.layer !== 'string' || typeof entry.uniform !== 'string') {
      continue;
    }
    const { layer, uniform } = entry;
    if (tracks.some((track) => track.layerId === layer && track.uniform === uniform)) {
      continue;
    }
    const savedKeys: readonly unknown[] = Array.isArray(entry.keys) ? entry.keys : [];
    const byTime = new Map<number, Key>();
    for (const key of savedKeys) {
      if (!isRecord(key) || typeof key.value !== 'number' || !Number.isFinite(key.value)) {
        continue;
      }
      const time = readNumber(key.time, KEY_TIME.min, KEY_TIME.max, Number.NaN);
      if (Number.isNaN(time)) {
        continue;
      }
      byTime.set(time, {
        time,
        value: key.value,
        easing: EASINGS.find((easing) => easing.id === key.easing)?.id ?? KEY_EASING.easing,
        curve: readCurve(key.curve, custom),
      });
    }
    const keys = [...byTime.values()].sort((a, b) => a.time - b.time);
    if (keys.length > 0) {
      tracks.push({ layerId: layer, uniform, keys });
    }
  }
  return tracks;
}
