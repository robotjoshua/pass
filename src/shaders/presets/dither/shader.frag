/**
 * @name Dither
 * @what Reduces the picture to a few shades and fakes the missing ones with
 *       a regular pattern of dots, the look of early computer graphics and
 *       one-colour print.
 * @how  The picture is first cut into square blocks. Each block's colour is
 *       then rounded to the nearest of a small number of levels, but before
 *       rounding, a small offset is added that depends on the block's place
 *       in a repeating 4 by 4 grid. That offset tips neighbouring blocks to
 *       round different ways, so an in-between shade becomes a pattern that
 *       mixes the two nearest levels.
 * @interview Ordered dithering adds a threshold from a repeating Bayer
 *            matrix to each pixel before quantising, which trades colour
 *            depth for a spatial pattern the eye averages back out.
 */

// The size of one block, in pixels. Larger makes the pattern easier to see.
uniform float uPixelSize; // @ui label="Pixel size" group="Dither" min=1 max=12 step=1 default=3

// How many shades each channel may use. Two is pure on or off.
uniform int uLevels; // @ui label="Levels" group="Dither" min=2 max=8 default=2

// How strong the pattern is. 0 rounds to the nearest level with no pattern.
uniform float uPatternAmount; // @ui label="Pattern" group="Dither" min=0 max=1 step=0.01 default=1

// When on, the picture is reduced to brightness and drawn in two colours.
uniform bool uTwoColor; // @ui label="Two colour" group="Ink" default=true

// The colour used for the dark end in two-colour mode.
uniform vec3 uInkColor; // @ui label="Ink" group="Ink" default=#14161a

// The colour used for the light end in two-colour mode.
uniform vec3 uPaperColor; // @ui label="Paper" group="Ink" default=#e8e4da

// The Bayer matrix: the numbers 0 to 15 arranged so that any two that are
// close in value sit far apart in the grid. Used as thresholds, they turn a
// flat shade into the most evenly spread pattern of dots possible.
const float BAYER[16] = float[16](
  0.0, 8.0, 2.0, 10.0,
  12.0, 4.0, 14.0, 6.0,
  3.0, 11.0, 1.0, 9.0,
  15.0, 7.0, 13.0, 5.0
);

// How much each channel adds to perceived brightness.
const vec3 LUMA_WEIGHTS = vec3(0.2126, 0.7152, 0.0722);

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

  // The block's column and row within the repeating 4 by 4 grid.
  int column = int(mod(block.x, 4.0));
  int row = int(mod(block.y, 4.0));

  // Its threshold from the matrix, scaled from 0-15 to sit evenly between 0
  // and 1. Adding half a step centres the values so none is exactly 0 or 1.
  float threshold = (BAYER[row * 4 + column] + 0.5) / 16.0;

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
