import type { UniformBinding } from '../renderer/uniforms';
import type { Drive } from '../media/audio-drive';
import type {
  BlendMode,
  FixedNode,
  Layer,
  LayerData,
  MaskSettings,
  Point,
  Source,
  StackDocument,
} from './layer';
import { DEFAULT_MASK, LAYER_MASK, MAIN_INPUT, sameSource, settleMask } from './layer';
import type { FieldKind } from './fields';
import { fieldsFit } from './fields';
import { SECOND_INPUT, outputField, parseSockets, passedInput } from './sockets';
import type { Timeline } from './timeline';
import { EMPTY_TIMELINE } from './timeline';
import { dependsOn, runOrder } from './topology';

/** What changed in the stack, so listeners can do the least work needed. */
export type StackChange =
  /**
   * Layers were added, removed or reordered, or a wire changed. The selection
   * may have moved too.
   */
  | { readonly kind: 'layers' }
  | { readonly kind: 'selection' }
  /**
   * A layer's bypass, opacity, blend mode or mask settings changed, or which
   * library effect it is.
   */
  | { readonly kind: 'settings'; readonly id: string }
  /** All of a layer's uniform values were replaced at once, as by a preset. */
  | { readonly kind: 'values'; readonly id: string }
  /** A control of a layer started or stopped following the sound, or follows it differently. */
  | { readonly kind: 'drives'; readonly id: string }
  | { readonly kind: 'source'; readonly id: string }
  /** A node was moved in the graph view. Nothing about the picture changed. */
  | { readonly kind: 'layout' }
  /** The shots or the transitions between them changed. */
  | { readonly kind: 'timeline' };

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
 * A depth map travels down the same chain. A layer that reads depth is wired
 * to the nearest layer before it that has a Depth output, or to the depth
 * input when there is none, so an effect placed after one that moves the
 * picture reads a depth map that was moved the same way.
 * Every other field (`fields.ts`) travels the same way: a layer that reads
 * Density is wired to the nearest layer before it that writes Density, and
 * reads nothing, an empty field, when there is none. A wire may not carry
 * one kind of field into an input for another.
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
   * everything that read that layer's picture now reads the new one; with
   * nothing selected it goes on the end, in front of the output. A position
   * puts its node at that point in the graph; without one the graph places it.
   */
  readonly add: (effectId: string | null, source: string, position?: Point) => void;
  /** Copy a layer, with its settings and values, and wire the copy in after it. */
  readonly duplicate: (id: string) => void;
  /**
   * Remove a layer. Whatever read one of its outputs reads the input of the
   * same name instead, which for most layers is the main input.
   */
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
  /**
   * Record which library effect a layer is, or pass null for none, as when
   * a layer written by hand or by Claude is saved into the library.
   */
  readonly link: (id: string, effectId: string | null) => void;
  readonly setSource: (id: string, source: string) => void;
  readonly setBypass: (id: string, bypass: boolean) => void;
  readonly setOpacity: (id: string, opacity: number) => void;
  readonly setBlend: (id: string, blend: BlendMode) => void;
  /** Change how a layer reads its mask. The levels are kept in range and apart. */
  readonly setMask: (id: string, mask: MaskSettings) => void;
  /**
   * Remember a uniform value the user set, or pass null to return it to the
   * shader's default. A single value raises no change: the control that sets
   * it already knows.
   */
  readonly setValue: (id: string, name: string, binding: UniformBinding | null) => void;
  /** Replace every value the user has set on a layer. */
  readonly setValues: (id: string, values: ReadonlyMap<string, UniformBinding>) => void;
  /** Make a control follow the sound, or pass null to let it go. */
  readonly setDrive: (id: string, name: string, drive: Drive | null) => void;
  /** Replace the timeline: its shots, the transitions between them, and whether it loops. */
  readonly setTimeline: (timeline: Timeline) => void;
}

/** A layer as the stack holds it. The outside world sees it read-only. */
interface StoredLayer {
  readonly id: string;
  effectId: string | null;
  source: string;
  bypass: boolean;
  opacity: number;
  blend: BlendMode;
  mask: MaskSettings;
  values: Map<string, UniformBinding>;
  drives: Map<string, Drive>;
  inputs: Map<string, Source>;
  position: Point | null;
}

const INPUT_A: Source = { kind: 'media', slot: 'a' };
const INPUT_B: Source = { kind: 'media', slot: 'b' };
const INPUT_DEPTH: Source = { kind: 'media', slot: 'depth' };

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
  let timeline: Timeline = EMPTY_TIMELINE;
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
      drives: new Map(layer.drives),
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
   * Move every wire that comes from one layer. `to` is asked, for each of the
   * layer's outputs, where its readers should read from now; null unplugs
   * them. `except` is a layer whose own inputs are left alone.
   */
  const rewire = (
    fromId: string,
    to: (output: number) => Source | null,
    except?: StoredLayer,
  ): void => {
    for (const layer of layers) {
      if (layer === except) {
        continue;
      }
      for (const [input, source] of layer.inputs) {
        if (source.kind === 'layer' && source.id === fromId) {
          const moved = to(source.output);
          if (moved) {
            layer.inputs.set(input, moved);
          } else {
            layer.inputs.delete(input);
          }
        }
      }
    }
    if (output?.kind === 'layer' && output.id === fromId) {
      output = to(output.output);
    }
  };

  /**
   * Take a layer out of the wires: whatever read one of its outputs reads
   * what the layer was reading on the input of the same name.
   */
  const unwire = (layer: StoredLayer): void => {
    const sockets = parseSockets(layer.source);
    rewire(layer.id, (index) => {
      const passed = passedInput(sockets, index);
      return passed === null ? null : (layer.inputs.get(passed) ?? null);
    });
  };

  /**
   * Hand the readers of one layer's picture over to another layer. Wires
   * from an output that carries something else, such as a depth map, stay
   * where they are.
   */
  const takeOver = (previous: StoredLayer, layer: StoredLayer): void => {
    const sockets = parseSockets(previous.source);
    rewire(
      previous.id,
      (index) =>
        passedInput(sockets, index) === MAIN_INPUT
          ? outputOf(layer.id)
          : { kind: 'layer', id: previous.id, output: index },
      layer,
    );
  };

  /** Wire a layer in directly after another: it reads that layer, and takes over its readers. */
  const wireAfter = (layer: StoredLayer, previous: StoredLayer): void => {
    takeOver(previous, layer);
    layer.inputs.set(MAIN_INPUT, outputOf(previous.id));
  };

  /** Which of a layer's outputs carries a kind of field onward, or -1 if none does. */
  const fieldOutput = (layer: StoredLayer, kind: FieldKind): number => {
    const sockets = parseSockets(layer.source);
    return sockets.outputs.findIndex((_, index) => outputField(sockets, index) === kind);
  };

  /**
   * The field of a kind that goes with a picture: that output of the nearest
   * layer the picture has been through that writes one. With none, a depth
   * map comes from the depth input and any other field is not there at all.
   */
  const fieldFor = (picture: Source | undefined, kind: FieldKind): Source | null => {
    // Walk back up the chain of main inputs. The wires hold no loops, so
    // this ends at a media input or an unplugged socket.
    for (let source = picture; source?.kind === 'layer';) {
      const layer = find(source.id);
      if (!layer) {
        break;
      }
      const index = fieldOutput(layer, kind);
      if (index !== -1) {
        return { kind: 'layer', id: layer.id, output: index };
      }
      source = layer.inputs.get(MAIN_INPUT);
    }
    return kind === 'depth' ? INPUT_DEPTH : null;
  };

  /**
   * Whether a field input's wire is one the stack made by itself to carry the
   * field down the chain. An input someone wired to anything else is theirs,
   * and is left alone. An unplugged input for any field but depth follows
   * the chain too, because that is how the stack leaves one with nothing
   * before it to read; a depth input always has the depth input to fall
   * back on, so an unplugged one was unplugged by hand.
   */
  const followsChain = (source: Source | undefined, kind: FieldKind): boolean => {
    if (!source) {
      return kind !== 'depth';
    }
    if (source.kind === 'media') {
      return kind === 'depth' && source.slot === 'depth';
    }
    const layer = find(source.id);
    return layer !== undefined && fieldOutput(layer, kind) === source.output;
  };

  /** Plug a field input into a wire, or unplug it for null. */
  const plug = (layer: StoredLayer, input: string, source: Source | null): void => {
    if (source) {
      layer.inputs.set(input, source);
    } else {
      layer.inputs.delete(input);
    }
  };

  /**
   * Put the field wires right around a layer that has just been wired into
   * its place. Each field it reads is the one that goes with its picture,
   * and for each field it writes, the layers after it that were reading the
   * field from before it now read the layer's own.
   */
  const settleFields = (layer: StoredLayer): void => {
    const sockets = parseSockets(layer.source);
    for (const input of sockets.inputs) {
      if (input.field !== null && followsChain(layer.inputs.get(input.name), input.field)) {
        plug(layer, input.name, fieldFor(layer.inputs.get(MAIN_INPUT), input.field));
      }
    }
    sockets.outputs.forEach((_, index) => {
      const kind = outputField(sockets, index);
      if (kind === null) {
        return;
      }
      // What the layers after this one read for this field until now.
      const before = fieldFor(layer.inputs.get(MAIN_INPUT), kind);
      const own: Source = { kind: 'layer', id: layer.id, output: index };
      for (const later of layers) {
        // Only layers that come after this one. An earlier layer reading this
        // one's field would close a loop.
        if (later === layer || !dependsOn(layers, later.id, layer.id)) {
          continue;
        }
        for (const socket of parseSockets(later.source).inputs) {
          if (socket.field !== kind) {
            continue;
          }
          const reading = later.inputs.get(socket.name);
          const unplugged = reading === undefined && before === null && kind !== 'depth';
          if (
            unplugged ||
            (reading !== undefined && before !== null && sameSource(reading, before))
          ) {
            later.inputs.set(socket.name, own);
          }
        }
      }
    });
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
    get timeline() {
      return timeline;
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
      // Transitions name their layers by id too. One whose layer is not in
      // the document becomes a cut.
      // Shot ids name the media loaded for them, so an opened stack's shots
      // get new ones, and never share loaded media with the last stack's.
      timeline = {
        ...document.timeline,
        shots: document.timeline.shots.map((shot) => {
          created += 1;
          return { ...shot, id: `shot-${created}` };
        }),
        transitions: document.timeline.transitions.map((transition) => ({
          ...transition,
          layerId: renamed.get(transition.layerId ?? '') ?? null,
        })),
        // A track whose layer is not in the document is dropped.
        tracks: document.timeline.tracks.flatMap((track) => {
          const layerId = renamed.get(track.layerId);
          return layerId ? [{ ...track, layerId }] : [];
        }),
      };
      // A freshly opened stack shows its first layer.
      selectedId = layers[0]?.id ?? null;
      settle();
    },
    add: (effectId, source, position) => {
      const selected = find(selectedId ?? '');
      // The picture the new layer works on: the selected layer's, or the one
      // on its way to the output.
      const feed = selected ? outputOf(selected.id) : (output ?? INPUT_A);
      const inputs = new Map<string, Source>();
      for (const input of parseSockets(source).inputs) {
        // Transitions read the second media input, and an input for a field
        // the field that goes with the picture. Every other input starts on
        // the picture the layer is added to, so a new node shows that
        // picture until its inputs are wired elsewhere. The mask starts
        // unwired, so the layer shows everywhere.
        if (input.name === LAYER_MASK) {
          continue;
        }
        if (input.name === SECOND_INPUT) {
          inputs.set(input.name, INPUT_B);
        } else if (input.field !== null) {
          const field = fieldFor(feed, input.field);
          if (field) {
            inputs.set(input.name, field);
          }
        } else {
          inputs.set(input.name, feed);
        }
      }
      const layer = insert(selected ? layers.indexOf(selected) + 1 : layers.length, {
        effectId,
        source,
        bypass: false,
        opacity: 1,
        blend: 'normal',
        mask: DEFAULT_MASK,
        values: new Map(),
        drives: new Map(),
        inputs,
        position: position ?? null,
      });
      if (selected) {
        // Everything that read the selected layer's picture reads the new one.
        takeOver(selected, layer);
      } else {
        output = outputOf(layer.id);
      }
      settleFields(layer);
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
        settleFields(copy);
        // The copy moves as the original does, keys and all.
        const tracks = timeline.tracks.filter((track) => track.layerId === id);
        if (tracks.length > 0) {
          timeline = {
            ...timeline,
            tracks: [
              ...timeline.tracks,
              ...tracks.map((track) => ({ ...track, layerId: copy.id })),
            ],
          };
          emit({ kind: 'timeline' });
        }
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
      unwire(layer);
      layers.splice(index, 1);
      // A transition the layer played becomes a cut, and its keys go with it.
      if (
        timeline.transitions.some((transition) => transition.layerId === id) ||
        timeline.tracks.some((track) => track.layerId === id)
      ) {
        timeline = {
          ...timeline,
          transitions: timeline.transitions.map((transition) =>
            transition.layerId === id ? { ...transition, layerId: null } : transition,
          ),
          tracks: timeline.tracks.filter((track) => track.layerId !== id),
        };
        emit({ kind: 'timeline' });
      }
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
      unwire(layer);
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
      settleFields(layer);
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
      // One kind of field cannot stand in for another.
      const socket = parseSockets(layer.source).inputs.find((input) => input.name === target.input);
      const carries =
        source?.kind === 'layer'
          ? outputField(parseSockets(find(source.id)?.source ?? ''), source.output)
          : null;
      if (!fieldsFit(carries, socket?.field ?? null)) {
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
    link: (id, effectId) => {
      change(id, (layer) => {
        layer.effectId = effectId;
      });
    },
    setSource: (id, source) => {
      const layer = find(id);
      if (layer && layer.source !== source) {
        // A shader that starts reading the second input or a field gets it
        // wired as a newly added one would.
        const before = layer.source;
        layer.source = source;
        const starts = (name: string): boolean =>
          !hasInput(before, name) && hasInput(source, name) && !layer.inputs.has(name);
        const second = starts(SECOND_INPUT);
        if (second) {
          layer.inputs.set(SECOND_INPUT, INPUT_B);
        }
        const fields = parseSockets(source).inputs.filter(
          (input) => input.field !== null && starts(input.name),
        );
        for (const input of fields) {
          if (input.field !== null) {
            plug(layer, input.name, fieldFor(layer.inputs.get(MAIN_INPUT), input.field));
          }
        }
        if (second || fields.length > 0) {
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
    setMask: (id, mask) => {
      change(id, (layer) => {
        layer.mask = settleMask(mask);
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
    setDrive: (id, name, drive) => {
      const layer = find(id);
      if (layer) {
        if (drive) {
          layer.drives.set(name, drive);
        } else {
          layer.drives.delete(name);
        }
        emit({ kind: 'drives', id });
      }
    },
    setTimeline: (next) => {
      timeline = next;
      emit({ kind: 'timeline' });
    },
  };
}
