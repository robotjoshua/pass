/**
 * @name Dither
 * @what Reduces the picture to a few shades and fakes the missing ones with
 *       a pattern of dots, the look of early computer graphics and
 *       one-colour print. The pattern can be a fine checker, clusters of
 *       dots or plain noise.
 * @how  The picture is first cut into square blocks. Each block's colour is
 *       then rounded to the nearest of a small number of levels, but before
 *       rounding, a small offset is added that depends on where the block
 *       is. That offset tips neighbouring blocks to round different ways, so
 *       an in-between shade becomes a pattern that mixes the two nearest
 *       levels. The offsets come from a small repeating grid of numbers
 *       called a threshold matrix, or from random noise, and which one is
 *       used decides the look of the pattern.
 * @interview Ordered dithering adds a threshold from a repeating matrix to
 *            each pixel before quantising, which trades colour depth for a
 *            spatial pattern the eye averages back out. The Bayer matrix is
 *            built from the bits of the pixel's position, so one function
 *            gives every size.
 */

#include "noise.glsl"

// The size of one block, in pixels. Larger makes the pattern easier to see.
uniform float uPixelSize; // @ui label="Pixel size" group="Dither" min=1 max=12 step=1 default=3

// How many shades each channel may use. Two is pure on or off.
uniform int uLevels; // @ui label="Levels" group="Dither" min=2 max=8 default=2

// Which pattern the in-between shades are drawn with. The three Bayer
// patterns are checkers that spread their dots as evenly as they can, in a
// repeating grid 2, 4 or 8 blocks wide: the wider the grid, the more shades
// it can fake and the finer it looks. Dots grows a round dot in each grid,
// the way print does. Noise scatters them with no grid at all.
uniform int uDitherPattern; // @ui label="Pattern" group="Dither" options="Bayer 2x2,Bayer 4x4,Bayer 8x8,Dots,Noise" default=1

// How strong the pattern is. 0 rounds to the nearest level with no pattern.
uniform float uPatternAmount; // @ui label="Amount" group="Dither" min=0 max=1 step=0.01 default=1

// When on, the picture is reduced to brightness and drawn in two colours.
uniform bool uTwoColor; // @ui label="Two colour" group="Ink" default=true

// The colour used for the dark end in two-colour mode.
uniform vec3 uInkColor; // @ui label="Ink" group="Ink" default=#14161a

// The colour used for the light end in two-colour mode.
uniform vec3 uPaperColor; // @ui label="Paper" group="Ink" default=#e8e4da

// The places of Dots and Noise in the Pattern menu, counted from 0. The
// three Bayer patterns come before them.
const int DOTS = 3;
const int NOISE = 4;

// The matrix for Dots: the numbers 0 to 15 in a 4 by 4 grid, arranged
// outward from the middle. The four middle cells come first, then the eight
// along the sides, then the corners, and each number sits across the grid
// from the one before it. Used as thresholds, they make a dark dot in the
// middle of the grid that shrinks evenly as the shade gets lighter.
const float DOT_ORDER[16] = float[16](
  12.0, 4.0, 8.0, 14.0,
  10.0, 0.0, 2.0, 7.0,
  6.0, 3.0, 1.0, 11.0,
  15.0, 9.0, 5.0, 13.0
);

// How much each channel adds to perceived brightness.
const vec3 LUMA_WEIGHTS = vec3(0.2126, 0.7152, 0.0722);

// The Bayer threshold for the block at `place`, between 0 and 1. The grid
// it repeats in has been doubled in size `doublings` times: once for 2 by 2,
// twice for 4 by 4, three times for 8 by 8.
//
// A Bayer matrix holds each number from 0 up once, arranged so that any two
// close in value sit far apart. Used as thresholds, they turn a flat shade
// into the most evenly spread pattern of dots possible. The smallest is
//
//   0 2
//   3 1
//
// and each larger one is four copies of the one before, with every number
// multiplied by 4 and then 0, 2, 3 or 1 added to the whole copy, following
// the same small pattern. That rule can be run backwards from a position:
// each binary digit of the column and row says which quarter the block is
// in at one size, and so which of 0, 2, 3 or 1 to add.
float bayer(ivec2 place, int doublings) {
  // The block's number in the matrix, built up two binary digits at a time.
  int rank = 0;

  for (int digit = 0; digit < doublings; digit++) {
    // This digit of the column and of the row: 0 or 1 each. Together they
    // name one of the four quarters.
    int across = (place.x >> digit) & 1;
    int up = (place.y >> digit) & 1;

    // The number for that quarter, from the small pattern above: 0 at the
    // bottom left, 2 beside it, 3 above it and 1 diagonally across. The ^
    // is "one or the other but not both".
    int quarter = (across ^ up) * 2 + up;

    // Make room for it by multiplying what is there by 4, then add it. The
    // last digit of the position is handled first and so ends up multiplied
    // the most: neighbouring blocks get numbers that are far apart.
    rank = rank * 4 + quarter;
  }

  // How many cells the matrix has: 4, 16 or 64. Shifting 1 left by a number
  // doubles it that many times.
  int cells = 1 << (2 * doublings);

  // Scale the number to sit evenly between 0 and 1. Adding half a step
  // centres the thresholds so none is exactly 0 or 1.
  return (float(rank) + 0.5) / float(cells);
}

void main() {
  // Which block this pixel is in. gl_FragCoord is the pixel's position in
  // real pixels, so blocks are the same size whatever the frame size.
  vec2 block = floor(gl_FragCoord.xy / uPixelSize);

  // Read the picture once per block, at the block's centre, so every pixel
  // in the block gets the same colour.
  vec3 color = texture(uInput, (block + 0.5) * uPixelSize / uResolution).rgb;

  // In two-colour mode, work with brightness alone. Luminance is the
  // perceived brightness as a single number.
  if (uTwoColor) {
    color = vec3(dot(color, LUMA_WEIGHTS));
  }

  // The block's column and row as whole numbers.
  ivec2 place = ivec2(block);

  // The block's threshold, between 0 and 1, from the chosen pattern.
  float threshold;
  if (uDitherPattern == NOISE) {
    // A random number for each block. It stays the same from frame to frame
    // because it depends only on where the block is. A threshold of exactly
    // 1 would lift pure black to the next level, so it is kept just under.
    threshold = min(hash(block), 0.999);
  } else if (uDitherPattern == DOTS) {
    // The block's place within the repeating 4 by 4 grid. "& 3" keeps the
    // last two binary digits, which is the remainder after dividing by 4.
    // The matrix is then read and scaled the same way as a Bayer one.
    threshold = (DOT_ORDER[(place.y & 3) * 4 + (place.x & 3)] + 0.5) / 16.0;
  } else {
    // The menu lists the Bayer sizes in order from 0, so the place in the
    // menu plus one is how many times the grid has been doubled.
    threshold = bayer(place, uDitherPattern + 1);
  }

  // With the pattern turned down, every block uses the middle threshold,
  // which is ordinary rounding.
  threshold = mix(0.5, threshold, uPatternAmount);

  // How many steps there are between the darkest and lightest level.
  float steps = float(uLevels - 1);

  // Scale the colour so each level is a whole number, add the threshold and
  // drop the fraction. A shade 30% of the way to the next level rounds up in
  // 30% of the blocks, which is what makes the pattern read as that shade.
  color = floor(color * steps + threshold) / steps;

  // In two-colour mode, use the result to pick between ink and paper.
  if (uTwoColor) {
    color = mix(uInkColor, uPaperColor, color.r);
  }

  // Write the result, fully opaque.
  fragColor = vec4(color, 1.0);
}
