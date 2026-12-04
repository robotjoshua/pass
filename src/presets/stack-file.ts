import { parseUniforms } from '../controls/uniform-parser';
import { AUDIO_BANDS } from '../media/audio-bands';
import type { Drive } from '../media/audio-drive';
import type { InputSlot } from '../media/media-input';
import type { BlendMode, FixedNode, Layer, Point, Source, StackDocument } from '../stack/layer';
import { BLEND_MODES, MAIN_INPUT } from '../stack/layer';
import { DEPTH_INPUT, SECOND_INPUT, parseSockets } from '../stack/sockets';
import type { JsonValue } from './json-values';
import { bindingsFromJson, isRecord, jsonFromBinding } from './json-values';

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

/**
 * Write a stack as JSON text. Each layer carries its full shader source, so a
 * saved stack still opens after the library changes, and keeps any edits.
 */
export function serializeStack(stack: StackDocument): string {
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
    },
    null,
    2,
  );
}

/**
 * Read a saved stack. The text comes from a file or from browser storage, so
 * nothing in it is trusted: the result is null if it is not a PASS stack, and
 * any layer, wire or setting that is malformed is dropped or given its default.
 */
export function parseStack(text: string): StackDocument | null {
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
    const { effect, source, bypass, opacity, blend, values, drives, inputs, position } = entry;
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
      // Values are saved without their types. The shader's own declarations
      // say what each one must be.
      values: bindingsFromJson(parseUniforms(source), isRecord(values) ? values : {}),
      drives: readDrives(drives),
      inputs: readInputs(inputs),
      position: readPoint(position),
    });
  }

  if (version === CHAIN_VERSION) {
    return chain(layers);
  }
  const nodes = isRecord(data.nodes) ? data.nodes : {};
  return {
    layers,
    output: readSource(data.output),
    fixed: {
      a: readPoint(nodes.a),
      b: readPoint(nodes.b),
      depth: readPoint(nodes.depth),
      output: readPoint(nodes.output),
    },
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

function readInputs(value: unknown): Map<string, Source> {
  const inputs = new Map<string, Source>();
  for (const [input, saved] of Object.entries(isRecord(value) ? value : {})) {
    const source = readSource(saved);
    if (source) {
      inputs.set(input, source);
    }
  }
  return inputs;
}

function readDrives(value: unknown): Map<string, Drive> {
  const drives = new Map<string, Drive>();
  for (const [name, saved] of Object.entries(isRecord(value) ? value : {})) {
    const band = isRecord(saved) && AUDIO_BANDS.find((each) => each.id === saved.band)?.id;
    const amount = isRecord(saved) ? saved.amount : null;
    if (band && typeof amount === 'number' && Number.isFinite(amount)) {
      drives.set(name, { band, amount: Math.min(1, Math.max(-1, amount)) });
    }
  }
  return drives;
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
