import { composeTransform, identity, multiply, normalMatrix, transformPoint } from './matrix';
import type { Model, ModelAnimation, ModelChannel } from './model';

/** How many numbers hold a node's pose: its move (3), turn (4) and scale (3). */
export const POSE_SIZE = 10;

/** Where each part starts within those numbers, and how many it takes. */
const OFFSETS = { translation: 0, rotation: 3, scale: 7 } as const;
export const PART_SIZES = { translation: 3, rotation: 4, scale: 3 } as const;

/** Puts a model's meshes where a moment of an animation has them. */
export interface ModelPose {
  /**
   * Pose the model for `seconds` into a clip, or in its rest pose with no
   * clip, and bring every placed mesh's matrices up to date. `weights` sets
   * the model's shape keys, one number for each, where a key that is not a
   * number keeps the weight the file gives it. A clip that animates a key
   * has the last word on it.
   */
  update(animation: ModelAnimation | null, seconds: number, weights: Float32Array | null): void;
}

function at(values: Float32Array, index: number): number {
  return values[index] ?? 0;
}

/**
 * Make the poser for a model. Everything it needs is set aside here, so that
 * posing, which happens every frame while a clip plays, creates nothing.
 *
 * A pose is worked out in four steps: each morphing mesh takes the weights
 * its shape keys are set to, then each animated node takes its move, turn
 * or scale from the clip, and each animated mesh its weights; each
 * node's matrix is multiplied onto its parent's, which is what makes a hand
 * follow its arm; each joint of a skin gets the matrix that carries its
 * corners from where they were modelled to where the joint is now; and each
 * mesh takes the matrix of the node it hangs from.
 */
export function createPose(
  model: Pick<Model, 'nodes' | 'instances' | 'geometries' | 'skins' | 'shapes'>,
): ModelPose {
  const { nodes, instances, geometries, skins } = model;
  const poses = new Float32Array(nodes.length * POSE_SIZE);
  // Views of each node's three parts, made once.
  const parts = nodes.map((_, index) => {
    const start = index * POSE_SIZE;
    return {
      translation: poses.subarray(start, start + 3),
      rotation: poses.subarray(start + 3, start + 7),
      scale: poses.subarray(start + 7, start + POSE_SIZE),
    };
  });
  const worlds = nodes.map(() => identity());
  const local = identity();
  // The morph weights in use on each node, which its meshes share.
  const shapes: (Float32Array | null)[] = nodes.map(() => null);
  for (const instance of instances) {
    shapes[instance.node] ??= instance.morphWeights;
  }
  // Views of each joint's matrices, made once.
  const joints = skins.map((skin) =>
    skin.joints.map((node, joint) => ({
      world: worlds[node],
      inverseBind: skin.inverseBind.subarray(joint * 16, joint * 16 + 16),
      matrix: skin.matrices.subarray(joint * 16, joint * 16 + 16),
    })),
  );

  return {
    update: (animation, seconds, weights) => {
      for (let index = 0; index < nodes.length; index += 1) {
        const node = nodes[index];
        if (node) {
          poses.set(node.rest, index * POSE_SIZE);
          if (node.morphWeights) {
            shapes[index]?.set(node.morphWeights);
          }
        }
      }
      for (let key = 0; weights && key < model.shapes.length; key += 1) {
        const weight = at(weights, key);
        if (Number.isNaN(weight)) {
          continue;
        }
        for (const target of model.shapes[key]?.targets ?? []) {
          const shape = shapes[target.node];
          if (shape) {
            shape[target.index] = weight;
          }
        }
      }
      for (const channel of animation?.channels ?? []) {
        if (channel.path !== 'weights') {
          sampleChannel(channel, seconds, poses, channel.node * POSE_SIZE + OFFSETS[channel.path]);
          continue;
        }
        const shape = shapes[channel.node];
        if (shape) {
          sampleChannel(channel, seconds, shape, 0);
        }
      }

      // Parents come before their children in the list, so by the time a
      // node is reached its parent's matrix is already this moment's.
      for (let index = 0; index < nodes.length; index += 1) {
        const node = nodes[index];
        const part = parts[index];
        const world = worlds[index];
        if (!node || !part || !world) {
          continue;
        }
        if (node.matrix) {
          local.set(node.matrix);
        } else {
          composeTransform(local, part.translation, part.rotation, part.scale);
        }
        const parent = worlds[node.parent];
        if (parent) {
          multiply(world, parent, local);
        } else {
          world.set(local);
        }
      }

      // A joint's matrix first undoes the pose the joint had when the mesh
      // was tied to it, then applies the pose it has now. What is left is
      // only the change between the two, which is what moves the corners.
      for (const skin of joints) {
        for (const joint of skin) {
          if (joint.world) {
            multiply(joint.matrix, joint.world, joint.inverseBind);
          }
        }
      }

      for (const instance of instances) {
        const world = worlds[instance.node];
        const geometry = geometries[instance.geometry];
        if (!world || !geometry) {
          continue;
        }
        const { middle } = geometry;
        instance.matrix.set(world);
        instance.mirrored = normalMatrix(instance.normalMatrix, world);
        // The middle of the mesh, moved with it. A skinned mesh is moved by
        // its joints, so its middle follows the joint that moves most of it.
        const anchor = joints[instance.skin]?.[geometry.anchor];
        if (anchor) {
          instance.mirrored = false;
        }
        transformPoint(
          instance.center,
          anchor?.matrix ?? world,
          at(middle, 0),
          at(middle, 1),
          at(middle, 2),
        );
      }
    },
  };
}

/**
 * Work out one channel's value at a moment and write it into `out` from
 * `start`. A channel is a list of keys: times, and the value at each. Between
 * two keys the value is found in one of three ways. `step` holds the earlier
 * key. `linear` goes straight from one to the next. `cubic` follows a curve
 * that leaves and arrives at the slopes the file gives, which is how an
 * eased move made in an animation program survives the export.
 */
function sampleChannel(
  channel: ModelChannel,
  seconds: number,
  out: Float32Array,
  start: number,
): void {
  const { times, values, path, size, interpolation } = channel;
  const last = times.length - 1;

  // Find the last key at or before this moment by halving the search each
  // time, which stays quick for a clip with thousands of keys.
  let low = 0;
  let high = last;
  while (low < high) {
    const middle = (low + high + 1) >> 1;
    if (at(times, middle) <= seconds) {
      low = middle;
    } else {
      high = middle - 1;
    }
  }
  const next = Math.min(low + 1, last);
  const span = at(times, next) - at(times, low);
  // How far between the two keys this moment is, 0 to 1.
  const mix = span > 0 ? Math.min(1, Math.max(0, (seconds - at(times, low)) / span)) : 0;

  if (interpolation === 'cubic') {
    // Each key holds three values: the slope arriving, the value, and the
    // slope leaving. These four weights are the cubic Hermite curve.
    const stride = size * 3;
    const square = mix * mix;
    const cube = square * mix;
    const fromValue = 2 * cube - 3 * square + 1;
    const fromSlope = (cube - 2 * square + mix) * span;
    const toValue = 3 * square - 2 * cube;
    const toSlope = (cube - square) * span;
    for (let part = 0; part < size; part += 1) {
      out[start + part] =
        fromValue * at(values, low * stride + size + part) +
        fromSlope * at(values, low * stride + size * 2 + part) +
        toValue * at(values, next * stride + size + part) +
        toSlope * at(values, next * stride + part);
    }
  } else if (path === 'rotation' && interpolation === 'linear') {
    turnBetween(out, start, values, low * size, next * size, mix);
    return;
  } else {
    const amount = interpolation === 'step' ? 0 : mix;
    for (let part = 0; part < size; part += 1) {
      const from = at(values, low * size + part);
      out[start + part] = from + (at(values, next * size + part) - from) * amount;
    }
  }

  if (path === 'rotation') {
    // A turn is four numbers that must stay one unit long to mean a turn.
    const length =
      Math.hypot(at(out, start), at(out, start + 1), at(out, start + 2), at(out, start + 3)) || 1;
    for (let part = 0; part < 4; part += 1) {
      out[start + part] = at(out, start + part) / length;
    }
  }
}

/**
 * Turn part of the way from one rotation to another at an even speed
 * ("slerp"). Mixing the eight numbers directly would cut the corner: the
 * turn would speed up in the middle. This follows the arc between them.
 */
function turnBetween(
  out: Float32Array,
  start: number,
  values: Float32Array,
  from: number,
  to: number,
  mix: number,
): void {
  // How alike the two rotations are: 1 is the same, 0 a half turn apart.
  let alike = 0;
  for (let part = 0; part < 4; part += 1) {
    alike += at(values, from + part) * at(values, to + part);
  }
  // Every rotation can be written two ways, one the negative of the other.
  // Using the nearer one takes the short way round.
  const side = alike < 0 ? -1 : 1;
  alike = Math.min(1, Math.abs(alike));

  let fromWeight = 1 - mix;
  let toWeight = mix;
  // Very close together the arc is as good as straight, and its formula
  // would divide by nearly nothing.
  if (alike < 0.9995) {
    const angle = Math.acos(alike);
    const sine = Math.sin(angle);
    fromWeight = Math.sin((1 - mix) * angle) / sine;
    toWeight = Math.sin(mix * angle) / sine;
  }
  let length = 0;
  for (let part = 0; part < 4; part += 1) {
    const value = fromWeight * at(values, from + part) + toWeight * side * at(values, to + part);
    out[start + part] = value;
    length += value * value;
  }
  length = Math.sqrt(length) || 1;
  for (let part = 0; part < 4; part += 1) {
    out[start + part] = at(out, start + part) / length;
  }
}
