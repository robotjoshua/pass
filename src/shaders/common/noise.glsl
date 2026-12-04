// Shared noise helpers. PASS pastes this file in place of the line
// `#include "noise.glsl"`, and the Compiled view shows it where it lands.

// Scramble a whole number into another that looks unrelated to it. Each
// line either folds the high bits down onto the low ones (the shift and
// exclusive-or) or spreads every bit upward (the multiply by a large odd
// number). After a few rounds, changing one bit of the input changes about
// half the bits of the result. The constants are from Chris Wellons'
// "lowbias32", which is in the public domain.
uint scramble(uint value) {
  value ^= value >> 16;
  value *= 0x7feb352du;
  value ^= value >> 15;
  value *= 0x846ca68bu;
  value ^= value >> 16;
  return value;
}

// Turn a 2D position into one number that looks random, between 0 and 1. The
// same position always gives the same number. It works on the raw bits of
// the two coordinates, so it behaves the same on every GPU and for positions
// of any size. The better-known trick of taking fract() of a large sine does
// not: it shows patterns once the numbers get large.
float hash(vec2 point) {
  // Read each coordinate's bits as a whole number.
  uint bitsX = floatBitsToUint(point.x);
  uint bitsY = floatBitsToUint(point.y);

  // Scramble one, mix the other in, and scramble again, so that swapping x
  // and y gives a different result.
  uint mixed = scramble(bitsX ^ scramble(bitsY));

  // Scale from the full range of a 32-bit whole number down to 0-1.
  return float(mixed) / 4294967295.0;
}

// Smooth noise: random values fixed at whole-number grid points, blended
// between them, so nearby positions get similar values. Returns 0 to 1.
float valueNoise(vec2 point) {
  // The grid square this position is in, and where it sits inside it (0-1).
  vec2 cell = floor(point);
  vec2 inside = fract(point);

  // The random value at each corner of that square.
  float bottomLeft = hash(cell);
  float bottomRight = hash(cell + vec2(1.0, 0.0));
  float topLeft = hash(cell + vec2(0.0, 1.0));
  float topRight = hash(cell + vec2(1.0, 1.0));

  // Ease the blend so it flattens out at the corners. Without this the grid
  // shows as creases. This curve (6t^5 - 15t^4 + 10t^3, from Ken Perlin's
  // improved noise) is flat at both ends in its slope and also in how fast
  // its slope changes, so no crease is left even when the noise is used to
  // push a picture around, which shows up the smallest kink.
  vec2 blend = inside * inside * inside * (inside * (inside * 6.0 - 15.0) + 10.0);

  // Blend along the bottom edge, along the top edge, then between the two.
  return mix(mix(bottomLeft, bottomRight, blend.x), mix(topLeft, topRight, blend.x), blend.y);
}

// How many layers of noise fbm() adds together. Each one costs four hashes,
// so low quality uses fewer and loses only the finest detail.
#if PASS_QUALITY == 1
const int NOISE_OCTAVES = 5;
#else
const int NOISE_OCTAVES = 3;
#endif

// A turn of about 37 degrees, written as a matrix. Its numbers are the sides
// of a 3-4-5 triangle divided by 5, which makes it an exact rotation.
const mat2 LAYER_TURN = mat2(0.8, 0.6, -0.6, 0.8);

// Fractal noise ("fractional Brownian motion"): several layers of smooth
// noise, each twice as fine and half as strong as the last. The first gives
// the big shapes and the rest add detail, like clouds. Returns about 0 to 1.
float fbm(vec2 point) {
  // The running total, and how strong the current layer is.
  float total = 0.0;
  float strength = 0.5;

  for (int octave = 0; octave < NOISE_OCTAVES; octave++) {
    // Add this layer at its strength.
    total += valueNoise(point) * strength;
    // The next layer is twice as fine. The offset stops the layers lining
    // up, and the turn stops their grids running the same way, which would
    // show as faint horizontal and vertical streaks.
    point = LAYER_TURN * point * 2.0 + 17.0;
    // And half as strong.
    strength *= 0.5;
  }
  return total;
}

// Dithering. A screen shows only 256 levels per channel, so a very gentle
// gradient breaks into visible bands. Adding noise of about one level to a
// display colour just before it is written breaks the bands up.
//
// Two random numbers are added, not one. One alone is equally likely to be
// anywhere in its range, and the grain it leaves looks stronger in some tones
// than others. The sum of two lands near the middle most of the time (a
// triangle-shaped spread), and its grain looks the same in every tone.
vec3 dither(vec3 display, vec2 pixel) {
  // Two unrelated random numbers for this pixel. Their sum, less 1, runs
  // from -1 to 1 and is usually near 0.
  float noise = hash(pixel) + hash(pixel + vec2(37.0, 17.0)) - 1.0;
  // One level is 1/255 of the range.
  return display + noise / 255.0;
}
