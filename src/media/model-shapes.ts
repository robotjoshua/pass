import type { Drive } from './audio-drive';
import { drivenValue } from './audio-drive';
import type { BandValues } from './audio-bands';
import type { ModelAnimation, ModelShape } from './model';

/** The morph targets of the mesh on one node, as a file describes them. */
export interface NodeTargets {
  /** The node, as a place in the model's list. */
  readonly node: number;
  /** The name the file gives each target, or null for one it leaves unnamed. */
  readonly names: readonly (string | null)[];
  /** The weight each target starts from. */
  readonly rest: Float32Array;
}

/** Every band at its loudest, which pushes a driven control as far as it goes. */
const LOUDEST: Readonly<BandValues> = { level: 1, bass: 1, mid: 1, treble: 1 };

/**
 * Gather a model's morph targets into its shape keys, in the order the file
 * has them. Targets that share a name are one key, because a character is
 * often several meshes (a face, its lashes, its teeth) that each carry the
 * same keys and are meant to move together. A target with no name is a key
 * of its own. `reachOf` says how far a target moves the corner it moves most.
 */
export function groupShapes(
  found: readonly NodeTargets[],
  reachOf: (node: number, index: number) => number,
): ModelShape[] {
  const shapes: { name: string; targets: ModelShape['targets'][number][]; rest: number }[] = [];
  const named = new Map<string, number>();
  let unnamed = 0;
  for (const { node, names, rest } of found) {
    for (const [index, name] of names.entries()) {
      let place = name === null ? undefined : named.get(name);
      if (place === undefined) {
        unnamed += name === null ? 1 : 0;
        place =
          shapes.push({
            name: name ?? `Shape ${String(unnamed)}`,
            targets: [],
            rest: rest[index] ?? 0,
          }) - 1;
        if (name !== null) {
          named.set(name, place);
        }
      }
      shapes[place]?.targets.push({ node, index });
    }
  }
  return shapes.map((shape) => ({
    ...shape,
    reach: shape.targets.reduce((most, each) => Math.max(most, reachOf(each.node, each.index)), 0),
  }));
}

/**
 * The lowest and highest weight a shape key's slider reaches: 0 and 1, moved
 * out only as far as it takes to hold the weight the file gives the key.
 */
export function shapeRange(shape: ModelShape): { readonly min: number; readonly max: number } {
  return { min: Math.min(0, shape.rest), max: Math.max(1, shape.rest) };
}

/**
 * True when a clip sets every target of a shape key. While that clip plays
 * the key's slider has nothing left to set.
 */
export function isShapeAnimated(shape: ModelShape, clip: ModelAnimation | null): boolean {
  return shape.targets.every((target) =>
    clip?.channels.some((channel) => channel.path === 'weights' && channel.node === target.node),
  );
}

/**
 * How much farther out the shape keys can push a model's surface than the
 * file's own weights do, with the keys set to `weights` while `clip` plays.
 * A key that follows the sound counts as far as the sound can take it, so
 * the answer does not change from frame to frame. A key the clip animates
 * counts for nothing, because the clip's own movement is already allowed
 * for. It is never too small: it adds up what each key could do alone, as if
 * they all pushed the same corner the same way.
 */
export function shapeAllowance(
  shapes: readonly ModelShape[],
  weights: readonly (number | null)[],
  drives: ReadonlyMap<number, Drive>,
  clip: ModelAnimation | null,
): number {
  let allowance = 0;
  for (const [index, shape] of shapes.entries()) {
    if (isShapeAnimated(shape, clip)) {
      continue;
    }
    const base = weights[index] ?? shape.rest;
    const drive = drives.get(index);
    const { min, max } = shapeRange(shape);
    const pushed = drive ? drivenValue(base, min, max, drive, LOUDEST) : base;
    allowance += Math.max(Math.abs(base - shape.rest), Math.abs(pushed - shape.rest)) * shape.reach;
  }
  return allowance;
}
