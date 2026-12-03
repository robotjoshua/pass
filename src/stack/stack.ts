import type { UniformBinding } from '../renderer/uniforms';
import type { BlendMode, Layer, LayerData } from './layer';

/** What changed in the stack, so listeners can do the least work needed. */
export type StackChange =
  /** Layers were added, removed or reordered. The selection may have moved too. */
  | { readonly kind: 'layers' }
  | { readonly kind: 'selection' }
  /** A layer's bypass, opacity or blend mode changed. */
  | { readonly kind: 'settings'; readonly id: string }
  /** All of a layer's uniform values were replaced at once, as by a preset. */
  | { readonly kind: 'values'; readonly id: string }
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
  /** Replace the whole stack, as when a saved one is opened. */
  readonly load: (layers: readonly LayerData[]) => void;
  /** Add a layer after the selected one, and select it. */
  readonly add: (effectId: string | null, source: string) => void;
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
   * shader's default. A single value raises no change: the control that sets
   * it already knows.
   */
  readonly setValue: (id: string, name: string, binding: UniformBinding | null) => void;
  /** Replace every value the user has set on a layer. */
  readonly setValues: (id: string, values: ReadonlyMap<string, UniformBinding>) => void;
}

/** A layer as the stack holds it. The outside world sees it read-only. */
interface StoredLayer {
  readonly id: string;
  readonly effectId: string | null;
  source: string;
  bypass: boolean;
  opacity: number;
  blend: BlendMode;
  values: Map<string, UniformBinding>;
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

  /** Put a new layer into the list with an id of its own, and return that id. */
  const insert = (index: number, layer: LayerData): string => {
    created += 1;
    const id = `layer-${created}`;
    // The values are copied so the layer never shares a map with its source,
    // and the id goes last so a copied layer cannot bring its original's along.
    layers.splice(index, 0, { ...layer, values: new Map(layer.values), id });
    return id;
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
    load: (loaded) => {
      layers.length = 0;
      selectedId = null;
      loaded.forEach((layer, index) => {
        const id = insert(index, layer);
        // A freshly opened stack shows its first layer.
        selectedId ??= id;
      });
      emit({ kind: 'layers' });
    },
    add: (effectId, source) => {
      const after = layers.findIndex((layer) => layer.id === selectedId);
      selectedId = insert(after === -1 ? layers.length : after + 1, {
        effectId,
        source,
        bypass: false,
        opacity: 1,
        blend: 'normal',
        values: new Map(),
      });
      emit({ kind: 'layers' });
    },
    duplicate: (id) => {
      const index = layers.findIndex((layer) => layer.id === id);
      const original = layers[index];
      if (original) {
        selectedId = insert(index + 1, original);
        emit({ kind: 'layers' });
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
    setValues: (id, values) => {
      const layer = find(id);
      if (layer) {
        layer.values = new Map(values);
        emit({ kind: 'values', id });
      }
    },
  };
}
