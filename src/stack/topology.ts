import type { Layer, Source } from './layer';

/** The part of a layer the wiring rules need: its id and what feeds it. */
type Wired = Pick<Layer, 'id' | 'inputs'>;

/** The ids of the layers that feed a layer directly. */
function feeders(layer: Wired): string[] {
  return [...layer.inputs.values()].flatMap((source) =>
    source.kind === 'layer' ? [source.id] : [],
  );
}

/**
 * Whether one layer's picture depends on another's: whether following wires
 * backward from `layerId` ever reaches `onId`. A wire from a layer to
 * something it depends on would close a loop, and a loop can never be drawn,
 * because each pass would be waiting for the other.
 */
export function dependsOn(layers: readonly Wired[], layerId: string, onId: string): boolean {
  const seen = new Set<string>();
  const pending = [layerId];
  for (let id = pending.pop(); id !== undefined; id = pending.pop()) {
    if (id === onId) {
      return true;
    }
    if (!seen.has(id)) {
      seen.add(id);
      const layer = layers.find((candidate) => candidate.id === id);
      pending.push(...(layer ? feeders(layer) : []));
    }
  }
  return false;
}

/** A wire that had to be cut to put layers in order. */
export interface CutWire {
  readonly layerId: string;
  readonly input: string;
}

/**
 * Put layers in an order they can run in: every layer after everything that
 * feeds it. This is a topological sort. Layers keep their current order
 * wherever the wires allow it, so a stack that is already in order comes back
 * unchanged.
 *
 * The stack never lets a loop be wired, but a file edited by hand could hold
 * one. A loop is opened by cutting the wires that close it, and those are
 * returned so the caller can remove them.
 */
export function runOrder<T extends Wired>(
  layers: readonly T[],
): { readonly order: T[]; readonly cut: CutWire[] } {
  const order: T[] = [];
  const cut: CutWire[] = [];
  const placed = new Set<string>();
  const known = new Set(layers.map((layer) => layer.id));
  let waiting = [...layers];

  /** Whether a wire can be satisfied yet: its far end has already run. */
  const ready = (source: Source): boolean =>
    source.kind !== 'layer' || placed.has(source.id) || !known.has(source.id);

  while (waiting.length > 0) {
    // Take the first layer whose feeders have all been placed.
    let next = waiting.find((layer) => [...layer.inputs.values()].every(ready));
    if (!next) {
      // Every layer left is waiting on another: a loop. Open it at the first
      // one by cutting the wires it is waiting on.
      [next] = waiting;
      if (!next) {
        break;
      }
      for (const [input, source] of next.inputs) {
        if (!ready(source)) {
          cut.push({ layerId: next.id, input });
        }
      }
    }
    const chosen = next;
    order.push(chosen);
    placed.add(chosen.id);
    waiting = waiting.filter((layer) => layer !== chosen);
  }
  return { order, cut };
}
