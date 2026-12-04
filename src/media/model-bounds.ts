import { stretchOf, transformPoint } from './matrix';
import type { Model, ModelGeometry, ModelInstance, ModelSkin } from './model';
import type { ModelPose } from './model-animation';

/** How many moments of each clip are looked at to find how far a model moves. */
const MOMENTS = 16;

const floats = (length: number): Float32Array => new Float32Array(length);

function at(values: Float32Array | null | undefined, index: number): number {
  return values?.[index] ?? 0;
}

/** Called with each ball of a set: its middle, and how far it reaches from there. */
type VisitBall = (middle: Float32Array, reach: number) => void;

/**
 * Find the middle of a set of balls and the radius of the one ball about it
 * that holds them all. A point is a ball of no size. `walk` calls back with
 * every ball, and is run twice: once to find the box they fill, and once to
 * find how far the farthest reaches from the middle of that box.
 */
export function measure(walk: (visit: VisitBall) => void): {
  center: Float32Array;
  radius: number;
} {
  const low = [Infinity, Infinity, Infinity];
  const high = [-Infinity, -Infinity, -Infinity];
  walk((middle, reach) => {
    for (let axis = 0; axis < 3; axis += 1) {
      const value = at(middle, axis);
      low[axis] = Math.min(low[axis] ?? value, value - reach);
      high[axis] = Math.max(high[axis] ?? value, value + reach);
    }
  });
  const center = floats(3).map((_, axis) => ((low[axis] ?? 0) + (high[axis] ?? 0)) / 2);
  let radius = 0;
  walk((middle, reach) => {
    radius = Math.max(
      radius,
      reach +
        Math.hypot(
          at(middle, 0) - at(center, 0),
          at(middle, 1) - at(center, 1),
          at(middle, 2) - at(center, 2),
        ),
    );
  });
  return { center, radius };
}

/**
 * Find the ball the camera frames: the middle of the whole model and the
 * radius that holds all of it, wherever its animations take it. The model
 * is left in its rest pose. `stretches` is, for each placed mesh, the most
 * its place in the scene enlarges it at any of the moments looked at.
 */
export function frameModel(
  model: Pick<Model, 'geometries' | 'instances' | 'skins' | 'animations'>,
  pose: ModelPose,
): { center: Float32Array; radius: number; stretches: Float32Array } {
  const { geometries, instances, skins, animations } = model;
  pose.update(null, 0, null);
  const point = floats(3);
  const jointMatrices = skins.map((skin) =>
    skin.joints.map((_, joint) => skin.matrices.subarray(joint * 16, joint * 16 + 16)),
  );
  const stretches = floats(instances.length);
  /** Note how much each mesh is enlarged in the pose the model is in now. */
  const noteStretches = (): void => {
    for (const [index, instance] of instances.entries()) {
      // A skinned mesh is enlarged by its joints, each in its own way.
      const stretch = (jointMatrices[instance.skin] ?? [instance.matrix]).reduce(
        (most, matrix) => Math.max(most, stretchOf(matrix)),
        0,
      );
      stretches[index] = Math.max(at(stretches, index), stretch);
    }
  };
  noteStretches();

  if (animations.length === 0) {
    // A model that stands still is measured corner by corner, which fits
    // it as closely as can be.
    const framed = measure((visit) => {
      for (const instance of instances) {
        const geometry = geometries[instance.geometry];
        const corners = (geometry?.positions.length ?? 0) / 3;
        for (let corner = 0; geometry && corner < corners; corner += 1) {
          shapeCorner(point, geometry, instance, skins[instance.skin] ?? null, corner);
          visit(point, 0);
        }
      }
    });
    return { ...framed, stretches };
  }

  // One that moves is measured at moments spread along each clip, so the
  // camera holds all of the movement and the model never leaves the frame.
  // Each mesh is stood in for by the ball that holds it: a ball is the same
  // from every side, so a mesh that turns between two of the moments is
  // still inside it. A skinned mesh is stood in for by a ball for each
  // joint, holding the corners that joint moves.
  const jointBalls = new Map<ModelGeometry, Float32Array>();
  const balls = (visit: VisitBall): void => {
    for (const instance of instances) {
      const geometry = geometries[instance.geometry];
      if (!geometry) {
        continue;
      }
      // Morph targets push corners outward by up to this much.
      let swell = 0;
      const weights = instance.morphWeights;
      for (let target = 0; weights && target < weights.length; target += 1) {
        swell += Math.abs(at(weights, target)) * at(geometry.morphs?.reaches, target);
      }
      const matrices = jointMatrices[instance.skin];
      if (!matrices) {
        visit(instance.center, (geometry.reach + swell) * stretchOf(instance.matrix));
        continue;
      }
      let held = jointBalls.get(geometry);
      if (!held) {
        held = ballsOfJoints(geometry, matrices.length);
        jointBalls.set(geometry, held);
      }
      for (const [joint, matrix] of matrices.entries()) {
        const reach = at(held, joint * 4 + 3);
        if (reach >= 0) {
          transformPoint(
            point,
            matrix,
            at(held, joint * 4),
            at(held, joint * 4 + 1),
            at(held, joint * 4 + 2),
          );
          visit(point, (reach + swell) * stretchOf(matrix));
        }
      }
    }
  };
  const framed = measure((visit) => {
    balls(visit);
    for (const animation of animations) {
      for (let moment = 0; moment <= MOMENTS; moment += 1) {
        pose.update(animation, (animation.duration * moment) / MOMENTS, null);
        noteStretches();
        balls(visit);
      }
    }
  });
  pose.update(null, 0, null);
  return { ...framed, stretches };
}

/**
 * Work out where one corner of a placed mesh is in the scene, the way the
 * vertex shader does: mix in the morph targets, then let each of the
 * corner's joints move it and blend the results by their weights. A mesh
 * with no skin is moved by its own matrix.
 */
function shapeCorner(
  out: Float32Array,
  geometry: ModelGeometry,
  instance: ModelInstance,
  skin: ModelSkin | null,
  corner: number,
): void {
  const { positions, morphs, joints, jointWeights } = geometry;
  const corners = positions.length / 3;
  let x = at(positions, corner * 3);
  let y = at(positions, corner * 3 + 1);
  let z = at(positions, corner * 3 + 2);
  const weights = instance.morphWeights;
  for (let target = 0; morphs && weights && target < morphs.count; target += 1) {
    const weight = at(weights, target);
    const from = (target * corners + corner) * 3;
    x += weight * at(morphs.positions, from);
    y += weight * at(morphs.positions, from + 1);
    z += weight * at(morphs.positions, from + 2);
  }
  if (!skin || !joints || !jointWeights) {
    transformPoint(out, instance.matrix, x, y, z);
    return;
  }
  out.fill(0);
  const m = skin.matrices;
  for (let each = 0; each < 4; each += 1) {
    const weight = at(jointWeights, corner * 4 + each);
    const from = at(joints, corner * 4 + each) * 16;
    out[0] =
      at(out, 0) +
      weight * (at(m, from) * x + at(m, from + 4) * y + at(m, from + 8) * z + at(m, from + 12));
    out[1] =
      at(out, 1) +
      weight * (at(m, from + 1) * x + at(m, from + 5) * y + at(m, from + 9) * z + at(m, from + 13));
    out[2] =
      at(out, 2) +
      weight *
        (at(m, from + 2) * x + at(m, from + 6) * y + at(m, from + 10) * z + at(m, from + 14));
  }
}

/**
 * For a skinned mesh, the ball that holds the corners each joint moves, in
 * the space the mesh was modelled in: x, y, z and a radius for each joint.
 * A joint that moves no corner has a radius below zero.
 */
function ballsOfJoints(geometry: ModelGeometry, count: number): Float32Array {
  const { positions, joints, jointWeights } = geometry;
  const low = floats(count * 3).fill(Infinity);
  const high = floats(count * 3).fill(-Infinity);
  const balls = floats(count * 4);
  // Call back with every pairing of a joint and a corner it moves.
  const walk = (visit: (joint: number, corner: number) => void): void => {
    for (let slot = 0; joints && jointWeights && slot < joints.length; slot += 1) {
      const joint = at(joints, slot);
      if (at(jointWeights, slot) > 0 && joint < count) {
        visit(joint, slot >> 2);
      }
    }
  };
  walk((joint, corner) => {
    for (let axis = 0; axis < 3; axis += 1) {
      const value = at(positions, corner * 3 + axis);
      low[joint * 3 + axis] = Math.min(at(low, joint * 3 + axis), value);
      high[joint * 3 + axis] = Math.max(at(high, joint * 3 + axis), value);
    }
  });
  for (let joint = 0; joint < count; joint += 1) {
    for (let axis = 0; axis < 3; axis += 1) {
      balls[joint * 4 + axis] = (at(low, joint * 3 + axis) + at(high, joint * 3 + axis)) / 2;
    }
    balls[joint * 4 + 3] = -1;
  }
  walk((joint, corner) => {
    balls[joint * 4 + 3] = Math.max(
      at(balls, joint * 4 + 3),
      Math.hypot(
        at(positions, corner * 3) - at(balls, joint * 4),
        at(positions, corner * 3 + 1) - at(balls, joint * 4 + 1),
        at(positions, corner * 3 + 2) - at(balls, joint * 4 + 2),
      ),
    );
  });
  return balls;
}
