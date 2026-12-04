import {
  indexOf,
  listOf,
  numberOf,
  readAccessor,
  recordOf,
  refuseUnreadable,
} from './gltf-buffers';
import type { ModelGeometry, ModelMorphs } from './model';
import { measure } from './model-bounds';

type Json = Readonly<Record<string, unknown>>;

/**
 * The ways a primitive can list its triangles, as glTF numbers them: 4 is
 * separate triangles, 5 is a strip and 6 is a fan.
 */
const TRIANGLES = 4;
const TRIANGLE_FAN = 6;

const floats = (length: number): Float32Array => new Float32Array(length);
const wholeNumbers = (length: number): Uint32Array => new Uint32Array(length);

/**
 * Read one primitive, a mesh drawn with one material, as a list of separate
 * triangles, with the joints that bend it and the morph targets that
 * reshape it when it has them. Returns null for points and lines, which
 * PASS does not draw.
 */
export function readPrimitive(
  name: string,
  json: Json,
  buffers: readonly ArrayBuffer[],
  primitive: Json,
  plainMaterial: number,
): ModelGeometry | null {
  refuseUnreadable(name, Object.keys(recordOf(primitive.extensions)));
  const mode = numberOf(primitive.mode, TRIANGLES);
  const attributes = recordOf(primitive.attributes);
  const positionIndex = indexOf(attributes.POSITION);
  if (positionIndex === null || mode < TRIANGLES || mode > TRIANGLE_FAN) {
    return null;
  }
  const read = (attribute: string, sizes: readonly number[]): Float32Array | null => {
    const accessor = indexOf(attributes[attribute]);
    if (accessor === null) {
      return null;
    }
    const data = readAccessor(name, json, buffers, accessor, floats);
    return sizes.includes(data.size) ? data.values : null;
  };
  const positions = read('POSITION', [3]);
  if (!positions || positions.length === 0) {
    return null;
  }
  const count = positions.length / 3;
  // An attribute of the wrong length cannot belong to these corners.
  const sized = (values: Float32Array | null, size: number): Float32Array | null =>
    values?.length === count * size ? values : null;
  const normals = sized(read('NORMAL', [3]), 3);
  const uvs = sized(read('TEXCOORD_0', [2]), 2);
  const colors = readColors(read('COLOR_0', [3, 4]), count);
  // A skin needs both: which joints move each corner, and by how much.
  const jointList = sized(read('JOINTS_0', [4]), 4);
  const weightList = jointList && sized(read('WEIGHTS_0', [4]), 4);
  const joints = weightList && jointList;
  const jointWeights = weightList && evenOut(weightList);
  const morphs = readMorphs(
    name,
    json,
    buffers,
    listOf(primitive.targets),
    count,
    normals !== null,
  );

  // With no index list, the corners are used in the order they are stored.
  const indexAccessor = indexOf(primitive.indices);
  const listed =
    indexAccessor === null
      ? wholeNumbers(count).map((_, index) => index)
      : readAccessor(name, json, buffers, indexAccessor, wholeNumbers).values;
  if (listed.some((index) => index >= count)) {
    throw new Error(`${name} is damaged: a triangle points at a corner that is not there.`);
  }
  const indices = separateTriangles(listed, mode);
  const materialIndex = indexOf(primitive.material);
  const material =
    materialIndex !== null && materialIndex < plainMaterial ? materialIndex : plainMaterial;

  // The ball that holds the mesh, in its own space.
  const corner = floats(3);
  const ball = measure((visitPoint) => {
    for (let at = 0; at + 2 < positions.length; at += 3) {
      corner[0] = positions[at] ?? 0;
      corner[1] = positions[at + 1] ?? 0;
      corner[2] = positions[at + 2] ?? 0;
      visitPoint(corner, 0);
    }
  });
  const shape = {
    middle: ball.center,
    reach: ball.radius,
    anchor: joints && jointWeights ? anchorOf(joints, jointWeights) : -1,
    material,
  };
  if (normals) {
    return { positions, normals, uvs, colors, indices, joints, jointWeights, morphs, ...shape };
  }
  // A mesh with no normals is given flat ones, which takes corners of its
  // own for every triangle. Everything else stored for each corner is
  // copied out to match.
  return {
    ...flatShade(positions, indices),
    uvs: uvs && unshare(uvs, 2, indices),
    colors: colors && unshare(colors, 4, indices),
    indices: wholeNumbers(indices.length).map((_, index) => index),
    joints: joints && unshare(joints, 4, indices),
    jointWeights: jointWeights && unshare(jointWeights, 4, indices),
    morphs: morphs && {
      ...morphs,
      positions: unshare(morphs.positions, 3, indices, morphs.count),
      normals: null,
    },
    ...shape,
  };
}

/**
 * Make each corner's four joint weights add up to 1, so that a corner is
 * moved by exactly one whole of its joints. A corner with no weight at all
 * follows its first joint.
 */
function evenOut(weights: Float32Array): Float32Array {
  for (let at = 0; at + 3 < weights.length; at += 4) {
    const sum =
      (weights[at] ?? 0) + (weights[at + 1] ?? 0) + (weights[at + 2] ?? 0) + (weights[at + 3] ?? 0);
    for (let part = 0; part < 4; part += 1) {
      const whole = part === 0 ? 1 : 0;
      weights[at + part] = sum > 0 ? (weights[at + part] ?? 0) / sum : whole;
    }
  }
  return weights;
}

/** The joint that carries the most weight over a whole mesh. */
function anchorOf(joints: Float32Array, weights: Float32Array): number {
  const totals = new Map<number, number>();
  let anchor = -1;
  let most = 0;
  for (let at = 0; at < joints.length; at += 1) {
    const joint = joints[at] ?? 0;
    const total = (totals.get(joint) ?? 0) + (weights[at] ?? 0);
    totals.set(joint, total);
    if (total > most) {
      most = total;
      anchor = joint;
    }
  }
  return anchor;
}

/**
 * Read a primitive's morph targets. Each target lists how far it moves
 * every corner and, when the mesh has normals, how far it turns each one. A
 * target that leaves either out moves nothing there.
 */
function readMorphs(
  name: string,
  json: Json,
  buffers: readonly ArrayBuffer[],
  targets: readonly unknown[],
  count: number,
  withNormals: boolean,
): ModelMorphs | null {
  if (targets.length === 0) {
    return null;
  }
  const read = (attributes: Json, attribute: string): Float32Array | null => {
    const accessor = indexOf(attributes[attribute]);
    if (accessor === null) {
      return null;
    }
    const data = readAccessor(name, json, buffers, accessor, floats);
    return data.size === 3 && data.count === count ? data.values : null;
  };
  const positions = floats(targets.length * count * 3);
  const reaches = floats(targets.length);
  let normals: Float32Array | null = null;
  for (const [target, entry] of targets.entries()) {
    const attributes = recordOf(entry);
    const moved = read(attributes, 'POSITION');
    if (moved) {
      positions.set(moved, target * count * 3);
      let reach = 0;
      for (let at = 0; at + 2 < moved.length; at += 3) {
        reach = Math.max(reach, Math.hypot(moved[at] ?? 0, moved[at + 1] ?? 0, moved[at + 2] ?? 0));
      }
      reaches[target] = reach;
    }
    const turned = withNormals ? read(attributes, 'NORMAL') : null;
    if (turned) {
      normals ??= floats(targets.length * count * 3);
      normals.set(turned, target * count * 3);
    }
  }
  return { count: targets.length, positions, normals, reaches };
}

/** Give every corner four colour numbers. A file may store three, with no alpha. */
function readColors(values: Float32Array | null, count: number): Float32Array | null {
  if (values?.length === count * 4) {
    return values;
  }
  if (values?.length !== count * 3) {
    return null;
  }
  const colors = floats(count * 4);
  for (let corner = 0; corner < count; corner += 1) {
    colors[corner * 4] = values[corner * 3] ?? 0;
    colors[corner * 4 + 1] = values[corner * 3 + 1] ?? 0;
    colors[corner * 4 + 2] = values[corner * 3 + 2] ?? 0;
    colors[corner * 4 + 3] = 1;
  }
  return colors;
}

/**
 * Turn a strip or a fan into separate triangles. A strip reuses the last two
 * corners for each new triangle, and a fan reuses the first and the last, so
 * both store one corner per triangle after the first. Every second triangle
 * of a strip lists its corners the other way round, which is put right here
 * so that all of them face the same way.
 */
function separateTriangles(listed: Uint32Array, mode: number): Uint32Array {
  if (mode === TRIANGLES) {
    return listed.subarray(0, listed.length - (listed.length % 3));
  }
  const triangles = Math.max(0, listed.length - 2);
  const indices = wholeNumbers(triangles * 3);
  for (let triangle = 0; triangle < triangles; triangle += 1) {
    const odd = triangle % 2 === 1;
    const first = mode === TRIANGLE_FAN ? 0 : triangle + (odd ? 1 : 0);
    const second = mode === TRIANGLE_FAN ? triangle + 1 : triangle + (odd ? 0 : 1);
    indices[triangle * 3] = listed[first] ?? 0;
    indices[triangle * 3 + 1] = listed[second] ?? 0;
    indices[triangle * 3 + 2] = listed[triangle + 2] ?? 0;
  }
  return indices;
}

/**
 * Give every use of a corner a copy of its own of something stored for each
 * corner, in the order the triangles list them. `values` may hold several
 * runs of the same length one after another, as morph targets do.
 */
function unshare(values: Float32Array, size: number, indices: Uint32Array, runs = 1): Float32Array {
  const run = values.length / runs;
  const out = floats(runs * indices.length * size);
  for (let each = 0; each < runs; each += 1) {
    for (let corner = 0; corner < indices.length; corner += 1) {
      const from = each * run + (indices[corner] ?? 0) * size;
      const to = (each * indices.length + corner) * size;
      for (let part = 0; part < size; part += 1) {
        out[to + part] = values[from + part] ?? 0;
      }
    }
  }
  return out;
}

/**
 * Work out normals for a mesh that has none. Each triangle gets corners of
 * its own, all facing the way the triangle does, which gives the faceted
 * look glTF asks for in this case.
 */
function flatShade(
  positions: Float32Array,
  indices: Uint32Array,
): Pick<ModelGeometry, 'positions' | 'normals'> {
  const p = unshare(positions, 3, indices);
  const normals = floats(p.length);
  for (let at = 0; at + 8 < p.length; at += 9) {
    // Two edges of the triangle. The direction at a right angle to both is
    // the way it faces.
    const ux = (p[at + 3] ?? 0) - (p[at] ?? 0);
    const uy = (p[at + 4] ?? 0) - (p[at + 1] ?? 0);
    const uz = (p[at + 5] ?? 0) - (p[at + 2] ?? 0);
    const vx = (p[at + 6] ?? 0) - (p[at] ?? 0);
    const vy = (p[at + 7] ?? 0) - (p[at + 1] ?? 0);
    const vz = (p[at + 8] ?? 0) - (p[at + 2] ?? 0);
    const nx = uy * vz - uz * vy;
    const ny = uz * vx - ux * vz;
    const nz = ux * vy - uy * vx;
    const length = Math.hypot(nx, ny, nz) || 1;
    for (let corner = 0; corner < 3; corner += 1) {
      normals[at + corner * 3] = nx / length;
      normals[at + corner * 3 + 1] = ny / length;
      normals[at + corner * 3 + 2] = nz / length;
    }
  }
  return { positions: p, normals };
}
