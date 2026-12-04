import { indexOf, numberOf, readAccessor, recordOf, refuseUnreadable } from './gltf-buffers';
import type { ModelGeometry } from './model';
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
 * triangles. Returns null for points and lines, which PASS does not draw.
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
  const bounds = { middle: ball.center, reach: ball.radius };
  if (normals) {
    return { positions, normals, uvs, colors, indices, ...bounds, material };
  }
  return { ...flatShade(positions, uvs, colors, indices), ...bounds, material };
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
 * Work out normals for a mesh that has none. Each triangle gets corners of
 * its own, all facing the way the triangle does, which gives the faceted
 * look glTF asks for in this case.
 */
function flatShade(
  positions: Float32Array,
  uvs: Float32Array | null,
  colors: Float32Array | null,
  indices: Uint32Array,
): Omit<ModelGeometry, 'material' | 'middle' | 'reach'> {
  const corners = indices.length;
  const flat = {
    positions: floats(corners * 3),
    normals: floats(corners * 3),
    uvs: uvs && floats(corners * 2),
    colors: colors && floats(corners * 4),
    indices: wholeNumbers(corners).map((_, index) => index),
  };
  const copy = (
    from: Float32Array | null,
    to: Float32Array | null,
    size: number,
    corner: number,
  ): void => {
    const source = (indices[corner] ?? 0) * size;
    for (let part = 0; part < size; part += 1) {
      if (from && to) {
        to[corner * size + part] = from[source + part] ?? 0;
      }
    }
  };
  for (let corner = 0; corner < corners; corner += 1) {
    copy(positions, flat.positions, 3, corner);
    copy(uvs, flat.uvs, 2, corner);
    copy(colors, flat.colors, 4, corner);
  }
  const p = flat.positions;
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
      flat.normals[at + corner * 3] = nx / length;
      flat.normals[at + corner * 3 + 1] = ny / length;
      flat.normals[at + corner * 3 + 2] = nz / length;
    }
  }
  return flat;
}
