import type { UniformBinding } from '../renderer/uniforms';
import type { BlendMode, Layer } from './layer';

/** What changed in the stack, so listeners can do the least work needed. */
export type StackChange =
  /** Layers were added, removed or reordered. The selection may have moved too. */
  | { readonly kind: 'layers' }
  | { readonly kind: 'selection' }
  /** A layer's bypass, opacity or blend mode changed. */
  | { readonly kind: 'settings'; readonly id: string }
  | { readonly kind: 'source'; readonly id: string };

/**
 * The effect stack: an ordered list of layers and which one is selected. The
 * first layer runs first, and each one works on the result of the one before.
 *
 * This is plain data. It knows nothing about the page or the GPU; the
 * interface and the renderer both read from it and listen for its changes.
 * Its actions are plain functions, so they can be handed out as callbacks.
 */
export interface Stack {
  /** The layers in the order they run. */
  readonly layers: readonly Layer[];
  /** The layer shown in the right panel, or null when the stack is empty. */
  readonly selected: Layer | null;
  /** Be told about every change. */
  readonly subscribe: (listener: (change: StackChange) => void) => void;
  /** Add a layer after the selected one, and select it. */
  readonly add: (source: string) => void;
  /** Copy a layer, with its settings and values, directly after itself. */
  readonly duplicate: (id: string) => void;
  readonly remove: (id: string) => void;
  /**
   * Move a layer to a gap between layers: 0 is before the first layer and
   * `layers.length` is after the last.
   */
  readonly move: (id: string, gap: number) => void;
  readonly select: (id: string) => void;
  readonly setSource: (id: string, source: string) => void;
  readonly setBypass: (id: string, bypass: boolean) => void;
  readonly setOpacity: (id: string, opacity: number) => void;
  readonly setBlend: (id: string, blend: BlendMode) => void;
  /**
   * Remember a uniform value the user set, or pass null to return it to the
   * shader's default. Values raise no change: the control that sets one
   * already knows.
   */
  readonly setValue: (id: string, name: string, binding: UniformBinding | null) => void;
}

/** A layer as the stack holds it. The outside world sees it read-only. */
interface StoredLayer {
  readonly id: string;
  source: string;
  bypass: boolean;
  opacity: number;
  blend: BlendMode;
  readonly values: Map<string, UniformBinding>;
}

export function createStack(): Stack {
  const layers: StoredLayer[] = [];
  const listeners: ((change: StackChange) => void)[] = [];
  let selectedId: string | null = null;
  let created = 0;

  const emit = (change: StackChange): void => {
    for (const listener of listeners) {
      listener(change);
    }
  };

  const find = (id: string): StoredLayer | undefined => layers.find((layer) => layer.id === id);

  const insert = (index: number, layer: Omit<StoredLayer, 'id'>): void => {
    created += 1;
    const id = `layer-${created}`;
    // The id goes last so a copied layer cannot bring its original's id along.
    layers.splice(index, 0, { ...layer, id });
    selectedId = id;
    emit({ kind: 'layers' });
  };

  /** Change one layer's settings and report it, if the layer exists. */
  const change = (id: string, apply: (layer: StoredLayer) => void): void => {
    const layer = find(id);
    if (layer) {
      apply(layer);
      emit({ kind: 'settings', id });
    }
  };

  return {
    get layers() {
      return layers;
    },
    get selected() {
      return layers.find((layer) => layer.id === selectedId) ?? null;
    },
    subscribe: (listener) => {
      listeners.push(listener);
    },
    add: (source) => {
      const after = layers.findIndex((layer) => layer.id === selectedId);
      insert(after === -1 ? layers.length : after + 1, {
        source,
        bypass: false,
        opacity: 1,
        blend: 'normal',
        values: new Map(),
      });
    },
    duplicate: (id) => {
      const index = layers.findIndex((layer) => layer.id === id);
      const original = layers[index];
      if (original) {
        insert(index + 1, { ...original, values: new Map(original.values) });
      }
    },
    remove: (id) => {
      const index = layers.findIndex((layer) => layer.id === id);
      if (index === -1) {
        return;
      }
      layers.splice(index, 1);
      if (selectedId === id) {
        // Select the layer that took its place, or the new last one.
        selectedId = (layers[index] ?? layers.at(-1))?.id ?? null;
      }
      emit({ kind: 'layers' });
    },
    move: (id, gap) => {
      const from = layers.findIndex((layer) => layer.id === id);
      const layer = layers[from];
      // The gaps on either side of a layer leave it where it is.
      if (!layer || gap === from || gap === from + 1) {
        return;
      }
      layers.splice(from, 1);
      // Taking the layer out shifts every later gap down by one.
      const to = Math.min(layers.length, Math.max(0, gap > from ? gap - 1 : gap));
      layers.splice(to, 0, layer);
      emit({ kind: 'layers' });
    },
    select: (id) => {
      if (id !== selectedId && find(id)) {
        selectedId = id;
        emit({ kind: 'selection' });
      }
    },
    setSource: (id, source) => {
      const layer = find(id);
      if (layer && layer.source !== source) {
        layer.source = source;
        emit({ kind: 'source', id });
      }
    },
    setBypass: (id, bypass) => {
      change(id, (layer) => {
        layer.bypass = bypass;
      });
    },
    setOpacity: (id, opacity) => {
      change(id, (layer) => {
        layer.opacity = Math.min(1, Math.max(0, opacity));
      });
    },
    setBlend: (id, blend) => {
      change(id, (layer) => {
        layer.blend = blend;
      });
    },
    setValue: (id, name, binding) => {
      const values = find(id)?.values;
      if (binding) {
        values?.set(name, binding);
      } else {
        values?.delete(name);
      }
    },
  };
}
