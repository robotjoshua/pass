import type { UniformBinding } from '../renderer/uniforms';
import type { BlendMode, FixedNode, Layer, LayerData, Point, Source, StackDocument } from './layer';
import { MAIN_INPUT } from './layer';
import { DEPTH_INPUT, SECOND_INPUT, parseSockets } from './sockets';
import { dependsOn, runOrder } from './topology';

/** What changed in the stack, so listeners can do the least work needed. */
export type StackChange =
  /**
   * Layers were added, removed or reordered, or a wire changed. The selection
   * may have moved too.
   */
  | { readonly kind: 'layers' }
  | { readonly kind: 'selection' }
  /** A layer's bypass, opacity or blend mode changed. */
  | { readonly kind: 'settings'; readonly id: string }
  /** All of a layer's uniform values were replaced at once, as by a preset. */
  | { readonly kind: 'values'; readonly id: string }
  | { readonly kind: 'source'; readonly id: string }
  /** A node was moved in the graph view. Nothing about the picture changed. */
  | { readonly kind: 'layout' };

/** The near end of a wire: an input of a layer, or the finished picture. */
export type Target =
  | { readonly kind: 'layer'; readonly id: string; readonly input: string }
  | { readonly kind: 'output' };

/**
 * The effect stack: the layers, the wires between them and which layer is
 * selected. It is a graph, in which every layer is a node and every wire
 * carries a picture from one node to an input of another. The list the Stack
 * panel shows is that graph in the order it runs. Adding, removing and
 * moving a layer in the list rewires its neighbours around it, so a stack
 * built only through the list is a straight chain from input A to the output.
 *
 * This is plain data. It knows nothing about the page or the GPU; the
 * interface and the renderer both read from it and listen for its changes.
 * Its actions are plain functions, so they can be handed out as callbacks.
 */
export interface Stack extends StackDocument {
  /** The layer shown in the right panel, or null when the stack is empty. */
  readonly selected: Layer | null;
  /** Be told about every change. */
  readonly subscribe: (listener: (change: StackChange) => void) => void;
  /** Replace the whole stack, as when a saved one is opened. */
  readonly load: (document: StackDocument) => void;
  /**
   * Add a layer and select it. It is wired in after the selected layer, so
   * everything that read that layer now reads the new one; with nothing
   * selected it goes on the end, in front of the output.
   */
  readonly add: (effectId: string | null, source: string) => void;
  /** Copy a layer, with its settings and values, and wire the copy in after it. */
  readonly duplicate: (id: string) => void;
  /** Remove a layer. Whatever read it reads its main input instead. */
  readonly remove: (id: string) => void;
  /**
   * Move a layer to a gap between layers in the list: 0 is before the first
   * layer and `layers.length` is after the last. The layer is taken out of
   * the wires where it was and wired in at its new place.
   */
  readonly move: (id: string, gap: number) => void;
  /**
   * Plug a source into an input, or pass null to unplug it. Returns false,
   * and changes nothing, if the wire would close a loop.
   */
  readonly connect: (target: Target, source: Source | null) => boolean;
  /**
   * Remember where nodes were put in the graph view. The positions are by
   * node: a layer's id, or `a`, `b` or `output`.
   */
  readonly setPositions: (positions: ReadonlyMap<string, Point>) => void;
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
  inputs: Map<string, Source>;
  position: Point | null;
}

const INPUT_A: Source = { kind: 'media', slot: 'a' };
const INPUT_B: Source = { kind: 'media', slot: 'b' };
const INPUT_DEPTH: Source = { kind: 'media', slot: 'depth' };

/** The inputs that start on a media input of their own, whatever the layer is added to. */
const MEDIA_WIRES: ReadonlyMap<string, Source> = new Map([
  [SECOND_INPUT, INPUT_B],
  [DEPTH_INPUT, INPUT_DEPTH],
]);

const outputOf = (id: string): Source => ({ kind: 'layer', id, output: 0 });

const hasInput = (source: string, name: string): boolean =>
  parseSockets(source).inputs.some((input) => input.name === name);

const isFixedNode = (node: string): node is FixedNode =>
  node === 'a' || node === 'b' || node === 'depth' || node === 'output';

export function createStack(): Stack {
  let layers: StoredLayer[] = [];
  const listeners: ((change: StackChange) => void)[] = [];
  const fixed: Record<FixedNode, Point | null> = { a: null, b: null, depth: null, output: null };
  let output: Source | null = INPUT_A;
  let selectedId: string | null = null;
  let created = 0;

  const emit = (change: StackChange): void => {
    for (const listener of listeners) {
      listener(change);
    }
  };

  const find = (id: string): StoredLayer | undefined => layers.find((layer) => layer.id === id);

  /** Put a new layer into the list with an id of its own, and return it. */
  const insert = (index: number, layer: LayerData): StoredLayer => {
    created += 1;
    // The maps are copied so the layer never shares one with its source, and
    // the id goes last so a copied layer cannot bring its original's along.
    const stored: StoredLayer = {
      ...layer,
      values: new Map(layer.values),
      inputs: new Map(layer.inputs),
      id: `layer-${created}`,
    };
    layers.splice(index, 0, stored);
    return stored;
  };

  /** Change one layer's settings and report it, if the layer exists. */
  const change = (id: string, apply: (layer: StoredLayer) => void): void => {
    const layer = find(id);
    if (layer) {
      apply(layer);
      emit({ kind: 'settings', id });
    }
  };

  /**
   * Move every wire that comes from one layer to a new source, or unplug it
   * when there is none. `except` is a layer whose own inputs are left alone.
   */
  const rewire = (fromId: string, to: Source | null, except?: StoredLayer): void => {
    for (const layer of layers) {
      if (layer === except) {
        continue;
      }
      for (const [input, source] of layer.inputs) {
        if (source.kind === 'layer' && source.id === fromId) {
          if (to) {
            layer.inputs.set(input, to);
          } else {
            layer.inputs.delete(input);
          }
        }
      }
    }
    if (output?.kind === 'layer' && output.id === fromId) {
      output = to;
    }
  };

  /** Wire a layer in directly after another: it reads that layer, and takes over its readers. */
  const wireAfter = (layer: StoredLayer, previous: StoredLayer): void => {
    rewire(previous.id, outputOf(layer.id), layer);
    layer.inputs.set(MAIN_INPUT, outputOf(previous.id));
  };

  /** Put the list back into an order it can run in, and report the change. */
  const settle = (): void => {
    const { order, cut } = runOrder(layers);
    for (const wire of cut) {
      find(wire.layerId)?.inputs.delete(wire.input);
    }
    layers = order;
    emit({ kind: 'layers' });
  };

  return {
    get layers() {
      return layers;
    },
    get output() {
      return output;
    },
    get fixed() {
      return fixed;
    },
    get selected() {
      return layers.find((layer) => layer.id === selectedId) ?? null;
    },
    subscribe: (listener) => {
      listeners.push(listener);
    },
    load: (document) => {
      layers = [];
      // The document's ids are only good inside it. Each layer gets a new id
      // here, and the wires are pointed at the new ones.
      const renamed = new Map<string, string>();
      document.layers.forEach((layer, index) => {
        renamed.set(layer.id, insert(index, layer).id);
      });
      const follow = (source: Source): Source | null => {
        if (source.kind === 'media') {
          return source;
        }
        const id = renamed.get(source.id);
        return id === undefined ? null : { ...source, id };
      };
      for (const layer of layers) {
        for (const [input, source] of [...layer.inputs]) {
          const followed = follow(source);
          if (followed) {
            layer.inputs.set(input, followed);
          } else {
            layer.inputs.delete(input);
          }
        }
      }
      output = document.output ? follow(document.output) : null;
      Object.assign(fixed, document.fixed);
      // A freshly opened stack shows its first layer.
      selectedId = layers[0]?.id ?? null;
      settle();
    },
    add: (effectId, source) => {
      const selected = find(selectedId ?? '');
      // The picture the new layer works on: the selected layer's, or the one
      // on its way to the output.
      const feed = selected ? outputOf(selected.id) : (output ?? INPUT_A);
      const inputs = new Map<string, Source>();
      for (const input of parseSockets(source).inputs) {
        // Transitions read the second media input, and depth effects the
        // depth input. Every other input starts on the picture the layer is
        // added to, so a new node shows that picture until its inputs are
        // wired elsewhere.
        inputs.set(input.name, MEDIA_WIRES.get(input.name) ?? feed);
      }
      const layer = insert(selected ? layers.indexOf(selected) + 1 : layers.length, {
        effectId,
        source,
        bypass: false,
        opacity: 1,
        blend: 'normal',
        values: new Map(),
        inputs,
        position: null,
      });
      if (selected) {
        // Everything that read the selected layer reads the new one.
        rewire(selected.id, outputOf(layer.id), layer);
      } else {
        output = outputOf(layer.id);
      }
      selectedId = layer.id;
      settle();
    },
    duplicate: (id) => {
      const original = find(id);
      if (original) {
        // The copy has no place of its own yet, so the graph view puts it
        // beside the original.
        const copy = insert(layers.indexOf(original) + 1, { ...original, position: null });
        wireAfter(copy, original);
        selectedId = copy.id;
        settle();
      }
    },
    remove: (id) => {
      const index = layers.findIndex((layer) => layer.id === id);
      const layer = layers[index];
      if (!layer) {
        return;
      }
      rewire(id, layer.inputs.get(MAIN_INPUT) ?? null);
      layers.splice(index, 1);
      if (selectedId === id) {
        // Select the layer that took its place, or the new last one.
        selectedId = (layers[index] ?? layers.at(-1))?.id ?? null;
      }
      settle();
    },
    move: (id, gap) => {
      const from = layers.findIndex((layer) => layer.id === id);
      const layer = layers[from];
      // The gaps on either side of a layer leave it where it is.
      if (!layer || gap === from || gap === from + 1) {
        return;
      }
      // Take it out of the wires: its readers read what it was reading.
      rewire(id, layer.inputs.get(MAIN_INPUT) ?? null);
      layers.splice(from, 1);
      // Taking the layer out shifts every later gap down by one.
      const to = Math.min(layers.length, Math.max(0, gap > from ? gap - 1 : gap));
      const previous = layers[to - 1];
      const next = layers[to];
      if (previous) {
        wireAfter(layer, previous);
      } else if (next) {
        // First in the list: read what the old first layer read, and feed it.
        layer.inputs.set(MAIN_INPUT, next.inputs.get(MAIN_INPUT) ?? INPUT_A);
        next.inputs.set(MAIN_INPUT, outputOf(id));
      }
      layers.splice(to, 0, layer);
      settle();
    },
    connect: (target, source) => {
      if (target.kind === 'output') {
        output = source;
        settle();
        return true;
      }
      const layer = find(target.id);
      if (!layer) {
        return false;
      }
      if (source?.kind === 'layer' && dependsOn(layers, source.id, target.id)) {
        return false;
      }
      if (source) {
        layer.inputs.set(target.input, source);
      } else {
        layer.inputs.delete(target.input);
      }
      settle();
      return true;
    },
    setPositions: (positions) => {
      for (const [node, position] of positions) {
        if (isFixedNode(node)) {
          fixed[node] = position;
        } else {
          const layer = find(node);
          if (layer) {
            layer.position = position;
          }
        }
      }
      emit({ kind: 'layout' });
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
        // A shader that starts reading the second input or the depth input
        // gets it wired to that media input, as a newly added one would.
        const before = layer.source;
        layer.source = source;
        let rewired = false;
        for (const [name, media] of MEDIA_WIRES) {
          if (!hasInput(before, name) && hasInput(source, name) && !layer.inputs.has(name)) {
            layer.inputs.set(name, media);
            rewired = true;
          }
        }
        if (rewired) {
          emit({ kind: 'layers' });
        }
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
