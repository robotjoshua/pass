import type { Layer } from '../stack/layer';
import { singleOutput } from '../stack/single-layer';
import { EMPTY_TIMELINE } from '../stack/timeline';
import { parseStack, serializeStack } from './stack-file';

const STORAGE_KEY = 'pass.scratch';
/** The id of the stack layer the scratch was opened from, kept beside it. */
const ORIGIN_KEY = 'pass.scratch-origin';

/** Where the scratch's graph node would sit: nowhere, as it has no graph. */
const NO_POSITIONS = { a: null, b: null, depth: null, output: null } as const;

/** The scratch as it is kept between visits. */
export interface SavedScratch {
  readonly layer: Layer;
  /** The stack layer it was opened from, which may since have gone. */
  readonly origin: string | null;
}

/**
 * Keep the scratch in the browser. It is written as a stack of one layer,
 * so it is checked on the way back in exactly as a saved stack is.
 */
export function rememberScratch(scratch: SavedScratch): void {
  const { layer, origin } = scratch;
  try {
    localStorage.setItem(
      STORAGE_KEY,
      serializeStack({
        layers: [layer],
        output: singleOutput(layer.id),
        fixed: NO_POSITIONS,
        timeline: EMPTY_TIMELINE,
      }),
    );
    if (origin === null) {
      localStorage.removeItem(ORIGIN_KEY);
    } else {
      localStorage.setItem(ORIGIN_KEY, origin);
    }
  } catch {
    // Storage can be full or blocked. The scratch still works for this
    // visit; it just will not be there after a reload.
  }
}

/** The scratch from the last visit, or null if there is none that can be read. */
export function recallScratch(): SavedScratch | null {
  try {
    const text = localStorage.getItem(STORAGE_KEY);
    const layer = text === null ? undefined : parseStack(text)?.stack.layers[0];
    return layer ? { layer, origin: localStorage.getItem(ORIGIN_KEY) } : null;
  } catch {
    return null;
  }
}
