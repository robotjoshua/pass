// Shared help for simulations whose state is stored in half floats. PASS
// pastes this file in place of the line `#include "half-float.glsl"`, and
// the Compiled view shows it where it lands.
//
// A half float keeps 10 bits of fraction, so near 0.3 its values are about
// 0.0002 apart. A simulation that changes a value by less than half that in
// one step, as a slow fade does at 60 steps a second, loses the whole change
// when the state is stored: the value rounds back to where it was, and the
// fade never happens. Rounding up or down at random, in proportion to how
// near each neighbour is, keeps the change on average.

// Round a value to the half-float grid, up or down at random in proportion
// to how near it is. `random` is a number from 0 to 1, a new one for each
// place and step.
float halfRound(float value, float random) {
  // The size of the value.
  float size = abs(value);
  // Tiny values sit in the finely spaced subnormal range: keep them.
  if (size < 0.0001) return value;
  // The power of two at or below the size. `log2` is not exact, so a value
  // just below a power of two can come out a whole number too high, or one
  // just at it a whole number too low; the two checks put that right, since
  // a power of two from `exp2` of a whole number is exact.
  float exponent = floor(log2(size));
  exponent -= step(size, exp2(exponent) * 0.99999994);
  exponent += step(exp2(exponent + 1.0), size);
  // The spacing of half floats at this size: 10 bits of fraction.
  float spacing = exp2(exponent - 10.0);
  // Round down or up by the random number, keeping the sign. The random
  // number is kept below 1, so a value already on the grid stays where it is.
  return sign(value) * spacing * floor(size / spacing + min(random, 0.99999994));
}

// The same for a colour, each channel with a random number of its own.
vec3 halfRound(vec3 value, vec3 random) {
  // Each channel rounded on its own.
  return vec3(
    halfRound(value.r, random.r),
    halfRound(value.g, random.g),
    halfRound(value.b, random.b)
  );
}
