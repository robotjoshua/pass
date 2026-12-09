import type { Layer, Source } from './layer';
import { DEFAULT_MASK, LAYER_MASK } from './layer';
import { DEPTH_INPUT, SECOND_INPUT, parseSockets } from './sockets';

/** What a stack of one layer shows: that layer's first output. */
export function singleOutput(id: string): Source {
  return { kind: 'layer', id, output: 0 };
}

/**
 * A layer that is a whole stack by itself, as the Claude tab's trial and the
 * scratch both draw. Its inputs are wired the way a new first layer in the
 * stack starts: B to input B, depth to input D, a field input to nothing,
 * since no input holds a field, the mask to nothing, so the layer shows
 * everywhere, and every other input, including the main one, to input A.
 */
export function singleLayer(
  id: string,
  source: string,
  settings: Pick<Layer, 'values' | 'drives'> = { values: new Map(), drives: new Map() },
): Layer {
  const inputs = new Map<string, Source>();
  for (const { name, field } of parseSockets(source).inputs) {
    if (name === SECOND_INPUT) {
      inputs.set(name, { kind: 'media', slot: 'b' });
    } else if (name === DEPTH_INPUT) {
      inputs.set(name, { kind: 'media', slot: 'depth' });
    } else if (field === null && name !== LAYER_MASK) {
      inputs.set(name, { kind: 'media', slot: 'a' });
    }
  }
  return {
    id,
    effectId: null,
    source,
    bypass: false,
    opacity: 1,
    blend: 'normal',
    mask: DEFAULT_MASK,
    values: settings.values,
    drives: settings.drives,
    inputs,
    position: null,
  };
}
