const floats = (length: number): Float32Array => new Float32Array(length);

/**
 * Find the middle of a set of balls and the radius of the one ball about it
 * that holds them all. A point is a ball of no size. `walk` calls back with
 * every ball, and is run twice: once to find the box they fill, and once to
 * find how far the farthest reaches from the middle of that box.
 */
export function measure(walk: (visit: (middle: Float32Array, reach: number) => void) => void): {
  center: Float32Array;
  radius: number;
} {
  const low = [Infinity, Infinity, Infinity];
  const high = [-Infinity, -Infinity, -Infinity];
  walk((middle, reach) => {
    for (let axis = 0; axis < 3; axis += 1) {
      const value = middle[axis] ?? 0;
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
          (middle[0] ?? 0) - (center[0] ?? 0),
          (middle[1] ?? 0) - (center[1] ?? 0),
          (middle[2] ?? 0) - (center[2] ?? 0),
        ),
    );
  });
  return { center, radius };
}

/**
 * How much a matrix enlarges what it moves: the longest of the three axes it
 * turns x, y and z into.
 */
export function stretchOf(matrix: Float32Array): number {
  let longest = 0;
  for (let axis = 0; axis < 12; axis += 4) {
    longest = Math.max(
      longest,
      Math.hypot(matrix[axis] ?? 0, matrix[axis + 1] ?? 0, matrix[axis + 2] ?? 0),
    );
  }
  return longest;
}
