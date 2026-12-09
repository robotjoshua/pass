import { parseUniforms } from '../controls/uniform-parser';
import type { Effect } from '../shaders/effects';
import type { BlendMode, MaskSettings, Source } from '../stack/layer';
import { DEFAULT_MASK } from '../stack/layer';
import { parseSockets } from '../stack/sockets';
import { createStack } from '../stack/stack';
import type { JsonValue } from './json-values';
import { bindingsFromJson } from './json-values';
import type { SavedInputs } from './saved-inputs';
import type { SavedStack } from './stack-file';

/**
 * Where a composition's explicit wire comes from: a media input, or an
 * output of an earlier layer of the same composition, named by its label
 * ("Image", "Density").
 */
export type CompositionWire =
  { readonly media: 'a' | 'b' | 'depth' } | { readonly layer: number; readonly output: string };

/** One layer of a composition: a library effect, one of its presets, and its place in the mix. */
export interface CompositionLayer {
  /** The library effect's id, its folder name. */
  readonly effect: string;
  /** One of the effect's presets by name, or none for its defaults. */
  readonly preset?: string;
  /** Values set over the preset's, keyed by uniform name. */
  readonly values?: Readonly<Record<string, JsonValue>>;
  readonly blend?: BlendMode;
  readonly opacity?: number;
  /** How its mask is read, over the defaults; the mask itself is a wire to `uLayerMask`. */
  readonly mask?: Partial<MaskSettings>;
  /**
   * Wires set after every layer is in, keyed by the input's uniform name
   * (`uInput`, `uVelocity`). Inputs left out keep the wires the stack gave
   * them, which follow the chain and hand each field on to the next reader.
   */
  readonly wires?: Readonly<Record<string, CompositionWire>>;
}

/**
 * A composition: a stack of library effects, art-directed to work together,
 * that opens as a new unsaved stack. It names effects rather than holding
 * their source, so it always opens the library as it is now.
 */
export interface Composition {
  readonly id: string;
  readonly name: string;
  /** One line on what it shows and how the layers work on each other. */
  readonly description: string;
  readonly inputs: SavedInputs;
  readonly layers: readonly CompositionLayer[];
}

/** Find a library effect by id, or explain which composition needs it. */
function effectFor(effects: readonly Effect[], id: string, composition: string): Effect {
  const effect = effects.find((each) => each.id === id);
  if (!effect) {
    throw new Error(
      `The composition ${composition} needs the effect ${id}, which is not in the library.`,
    );
  }
  return effect;
}

/** The values a composition layer sets: its preset's, then its own over them. */
function valuesFor(
  effect: Effect,
  layer: CompositionLayer,
  composition: string,
): Record<string, unknown> {
  if (layer.preset === undefined) {
    return { ...layer.values };
  }
  const preset = effect.presets.find((each) => each.name === layer.preset);
  if (!preset) {
    throw new Error(
      `The composition ${composition} names a preset ${layer.preset} that ${effect.id} does not have.`,
    );
  }
  return { ...preset.values, ...layer.values };
}

/**
 * Build a composition as a stack, the way a person would in the Stack panel:
 * each layer added after the one before, so its picture and fields are wired
 * down the chain, then its values, blend, opacity and mask settings set, then any wire the
 * composition places by hand. Throws if an effect, preset, input or output
 * it names does not exist, so a broken composition is found by the check
 * rather than opened half-built.
 */
export function buildComposition(composition: Composition, effects: readonly Effect[]): SavedStack {
  const stack = createStack();
  const ids: string[] = [];
  for (const layer of composition.layers) {
    const effect = effectFor(effects, layer.effect, composition.name);
    stack.add(effect.id, effect.source);
    const added = stack.selected;
    if (!added) {
      throw new Error(`The composition ${composition.name} could not add ${effect.id}.`);
    }
    ids.push(added.id);
    const values = valuesFor(effect, layer, composition.name);
    stack.setValues(added.id, bindingsFromJson(parseUniforms(effect.source), values));
    stack.setBlend(added.id, layer.blend ?? 'normal');
    stack.setOpacity(added.id, layer.opacity ?? 1);
    stack.setMask(added.id, { ...DEFAULT_MASK, ...layer.mask });
  }

  composition.layers.forEach((layer, index) => {
    const id = ids[index];
    for (const [input, wire] of Object.entries(layer.wires ?? {})) {
      if (id === undefined) {
        continue;
      }
      const effect = effectFor(effects, layer.effect, composition.name);
      if (!parseSockets(effect.source).inputs.some((each) => each.name === input)) {
        throw new Error(
          `The composition ${composition.name} wires ${input}, which ${layer.effect} does not have.`,
        );
      }
      const source = sourceOf(wire, ids, composition, stack.layers);
      if (!stack.connect({ kind: 'layer', id, input }, source)) {
        throw new Error(
          `The composition ${composition.name} cannot wire ${input} of ${layer.effect}: the wire would close a loop or carry the wrong kind of field.`,
        );
      }
    }
  });

  return {
    stack: {
      layers: stack.layers,
      output: stack.output,
      fixed: stack.fixed,
      timeline: stack.timeline,
    },
    inputs: composition.inputs,
  };
}

/** The source a composition's wire names, checked against the layer it comes from. */
function sourceOf(
  wire: CompositionWire,
  ids: readonly string[],
  composition: Composition,
  layers: readonly { readonly id: string; readonly source: string }[],
): Source {
  if ('media' in wire) {
    return { kind: 'media', slot: wire.media };
  }
  const id = ids[wire.layer];
  const from = layers.find((each) => each.id === id);
  if (id === undefined || !from) {
    throw new Error(
      `The composition ${composition.name} wires from layer ${String(wire.layer)}, which it does not have.`,
    );
  }
  const output = parseSockets(from.source).outputs.indexOf(wire.output);
  if (output < 0) {
    throw new Error(
      `The composition ${composition.name} wires from an output ${wire.output} that layer ${String(wire.layer)} does not have.`,
    );
  }
  return { kind: 'layer', id, output };
}
