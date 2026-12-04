/**
 * A 4 × 4 matrix as sixteen numbers, one column after another, which is the
 * order both glTF and WebGL keep them in. A matrix like this moves, turns and
 * scales a point in one multiplication, and several of them multiply into one.
 */
export type Matrix4 = Float32Array;

/** A point or a direction: x, y and z. */
export type Vector3 = Float32Array;

/** One entry of a matrix or vector. Every index used here is in range. */
function at(values: Float32Array, index: number): number {
  return values[index] ?? 0;
}

/** A matrix that changes nothing. */
export function identity(): Matrix4 {
  return new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
}

/**
 * Multiply two matrices into `out`, which must be neither of them. The result
 * does what `b` does first and then what `a` does, so a parent's matrix goes
 * on the left of its child's.
 */
export function multiply(out: Matrix4, a: Matrix4, b: Matrix4): void {
  for (let column = 0; column < 4; column += 1) {
    for (let row = 0; row < 4; row += 1) {
      let sum = 0;
      for (let step = 0; step < 4; step += 1) {
        sum += at(a, step * 4 + row) * at(b, column * 4 + step);
      }
      out[column * 4 + row] = sum;
    }
  }
}

/**
 * Build the matrix of a glTF node from its three parts: scale first, then
 * the rotation, then the move. The rotation is a quaternion, four numbers
 * (x, y, z, w) that describe a turn about an axis without the corner cases
 * three separate angles have.
 */
export function composeTransform(
  out: Matrix4,
  translation: ArrayLike<number>,
  rotation: ArrayLike<number>,
  scale: ArrayLike<number>,
): void {
  const x = rotation[0] ?? 0;
  const y = rotation[1] ?? 0;
  const z = rotation[2] ?? 0;
  const w = rotation[3] ?? 1;
  const sx = scale[0] ?? 1;
  const sy = scale[1] ?? 1;
  const sz = scale[2] ?? 1;
  const tx = translation[0] ?? 0;
  const ty = translation[1] ?? 0;
  const tz = translation[2] ?? 0;

  // The standard expansion of a unit quaternion into a 3 × 3 rotation, with
  // each column then stretched by the scale along that axis.
  out[0] = (1 - 2 * (y * y + z * z)) * sx;
  out[1] = 2 * (x * y + z * w) * sx;
  out[2] = 2 * (x * z - y * w) * sx;
  out[3] = 0;
  out[4] = 2 * (x * y - z * w) * sy;
  out[5] = (1 - 2 * (x * x + z * z)) * sy;
  out[6] = 2 * (y * z + x * w) * sy;
  out[7] = 0;
  out[8] = 2 * (x * z + y * w) * sz;
  out[9] = 2 * (y * z - x * w) * sz;
  out[10] = (1 - 2 * (x * x + y * y)) * sz;
  out[11] = 0;
  out[12] = tx;
  out[13] = ty;
  out[14] = tz;
  out[15] = 1;
}

/**
 * The matrix of a camera lens. It squeezes the pyramid of space the camera
 * sees into the cube WebGL draws, so that far things come out smaller.
 * `fieldOfView` is the angle seen from top to bottom, in radians, `aspect` is
 * the frame's width over its height, and nothing nearer than `near` or
 * farther than `far` is drawn.
 */
export function perspective(
  out: Matrix4,
  fieldOfView: number,
  aspect: number,
  near: number,
  far: number,
): void {
  const zoom = 1 / Math.tan(fieldOfView / 2);
  out.fill(0);
  out[0] = zoom / aspect;
  out[5] = zoom;
  // These two map distance onto the depth buffer's range, -1 at `near` to 1
  // at `far`.
  out[10] = (far + near) / (near - far);
  out[14] = (2 * far * near) / (near - far);
  // Copies the distance into w. WebGL divides by w afterwards, which is the
  // step that makes far things small.
  out[11] = -1;
}

/**
 * The matrix of a camera's place and aim: it moves the whole world so that
 * the camera sits at the origin looking down the negative z axis, with up
 * kept as close to +y as the aim allows. The camera must not look straight
 * up or down.
 */
export function lookAt(out: Matrix4, eye: Vector3, target: Vector3): void {
  // The camera's own three axes, each one unit long: z points backwards out
  // of the lens, x to its right and y out of its top.
  let zx = at(eye, 0) - at(target, 0);
  let zy = at(eye, 1) - at(target, 1);
  let zz = at(eye, 2) - at(target, 2);
  const zLength = Math.hypot(zx, zy, zz) || 1;
  zx /= zLength;
  zy /= zLength;
  zz /= zLength;
  // Right is at a right angle to both the world's up, (0, 1, 0), and z.
  let xx = zz;
  let xz = -zx;
  const xLength = Math.hypot(xx, xz) || 1;
  xx /= xLength;
  xz /= xLength;
  // The camera's up is at a right angle to the other two.
  const yx = zy * xz;
  const yy = zz * xx - zx * xz;
  const yz = -zy * xx;

  out[0] = xx;
  out[1] = yx;
  out[2] = zx;
  out[3] = 0;
  out[4] = 0;
  out[5] = yy;
  out[6] = zy;
  out[7] = 0;
  out[8] = xz;
  out[9] = yz;
  out[10] = zz;
  out[11] = 0;
  // Moving the world by minus the eye's position, measured along each axis.
  out[12] = -(xx * at(eye, 0) + xz * at(eye, 2));
  out[13] = -(yx * at(eye, 0) + yy * at(eye, 1) + yz * at(eye, 2));
  out[14] = -(zx * at(eye, 0) + zy * at(eye, 1) + zz * at(eye, 2));
  out[15] = 1;
}

/**
 * How much a matrix enlarges what it moves: the longest of the three axes it
 * turns x, y and z into.
 */
export function stretchOf(matrix: Matrix4): number {
  let longest = 0;
  for (let axis = 0; axis < 12; axis += 4) {
    longest = Math.max(
      longest,
      Math.hypot(at(matrix, axis), at(matrix, axis + 1), at(matrix, axis + 2)),
    );
  }
  return longest;
}

/** Move a point by a matrix, into `out` as x, y and z. */
export function transformPoint(
  out: Vector3,
  matrix: Matrix4,
  x: number,
  y: number,
  z: number,
): void {
  out[0] = at(matrix, 0) * x + at(matrix, 4) * y + at(matrix, 8) * z + at(matrix, 12);
  out[1] = at(matrix, 1) * x + at(matrix, 5) * y + at(matrix, 9) * z + at(matrix, 13);
  out[2] = at(matrix, 2) * x + at(matrix, 6) * y + at(matrix, 10) * z + at(matrix, 14);
}

/**
 * The 3 × 3 matrix that turns a mesh's normals the way `matrix` turns its
 * points, into `out` as nine numbers. A normal is a direction at a right
 * angle to the surface, and a matrix that stretches a mesh unevenly would
 * tilt its normals off the surface. The inverse of the matrix, transposed,
 * keeps them at a right angle. Returns whether the matrix mirrors the mesh,
 * which turns its triangles to face the other way.
 */
export function normalMatrix(out: Float32Array, matrix: Matrix4): boolean {
  const a = at(matrix, 0);
  const b = at(matrix, 1);
  const c = at(matrix, 2);
  const d = at(matrix, 4);
  const e = at(matrix, 5);
  const f = at(matrix, 6);
  const g = at(matrix, 8);
  const h = at(matrix, 9);
  const i = at(matrix, 10);

  // The cofactors of the 3 × 3 part. Divided by its determinant they are the
  // inverse, transposed, with no further step.
  const c0 = e * i - f * h;
  const c1 = f * g - d * i;
  const c2 = d * h - e * g;
  const determinant = a * c0 + b * c1 + c2 * c;
  const scale = determinant === 0 ? 0 : 1 / determinant;

  out[0] = c0 * scale;
  out[1] = c1 * scale;
  out[2] = c2 * scale;
  out[3] = (c * h - b * i) * scale;
  out[4] = (a * i - c * g) * scale;
  out[5] = (b * g - a * h) * scale;
  out[6] = (b * f - c * e) * scale;
  out[7] = (c * d - a * f) * scale;
  out[8] = (a * e - b * d) * scale;
  return determinant < 0;
}
