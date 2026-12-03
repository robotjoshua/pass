import { parseUniforms } from '../controls/uniform-parser';
import type { BlendMode, Layer, LayerData } from '../stack/layer';
import { BLEND_MODES } from '../stack/layer';
import type { JsonValue } from './json-values';
import { bindingsFromJson, isRecord, jsonFromBinding } from './json-values';

/** Marks a JSON file as a PASS stack, so other JSON is turned away politely. */
const FORMAT = 'pass-stack';

/** Raised when the file layout changes in a way older versions cannot read. */
const VERSION = 1;

/**
 * Write a stack as JSON text. Each layer carries its full shader source, so a
 * saved stack still opens after the library changes, and keeps any edits.
 */
export function serializeStack(layers: readonly Layer[]): string {
  return JSON.stringify(
    {
      format: FORMAT,
      version: VERSION,
      layers: layers.map((layer) => ({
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
 * any layer or setting that is malformed is dropped or given its default.
 */
export function parseStack(text: string): LayerData[] | null {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    return null;
  }
  if (!isRecord(data) || data.format !== FORMAT || data.version !== VERSION) {
    return null;
  }
  const saved: unknown = data.layers;
  if (!Array.isArray(saved)) {
    return null;
  }

  const layers: LayerData[] = [];
  for (const entry of saved as unknown[]) {
    if (!isRecord(entry) || typeof entry.source !== 'string') {
      continue;
    }
    const { effect, source, bypass, opacity, blend, values } = entry;
    layers.push({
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
    });
  }
  return layers;
}

function readBlendMode(value: unknown): BlendMode {
  return BLEND_MODES.find((mode) => mode.id === value)?.id ?? 'normal';
}
