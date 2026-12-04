/**
 * @name Halftone
 * @what Redraws the picture as a grid of ink dots that are larger where it
 *       is dark and smaller where it is light, the way newspapers print
 *       photographs with a single ink. In CMYK mode it prints in colour the
 *       way magazines do, with four inks.
 * @how  The frame is divided into a grid of square cells, turned to a chosen
 *       angle. Each cell reads the picture at its centre and draws one round
 *       dot whose area matches how much ink that spot needs. A pixel is ink
 *       if it is closer to its cell's centre than the dot's radius, and
 *       paper otherwise. CMYK mode does this four times, once each for cyan,
 *       magenta, yellow and black, with every grid at its own angle, and
 *       lays the four inks over the paper.
 * @interview Halftone maps brightness to dot size: I rotate the pixel grid,
 *            sample the image once per cell, and threshold the distance to
 *            the cell centre against a radius derived from luminance. CMYK
 *            repeats that per ink at the print angles and multiplies the
 *            inks together, because ink subtracts light.
 */

// How many inks the picture is printed with: one, or the four of colour
// printing (cyan, magenta, yellow and black, which printers call CMYK).
uniform int uInks; // @ui label="Inks" group="Dots" options="One,CMYK" default=0

// The size of one cell of the grid, in pixels.
uniform float uDotSize; // @ui label="Dot size" group="Dots" min=3 max=40 step=0.5 default=8

// The angle of the grid, in degrees. Print uses 45 because a diagonal grid
// is the least noticeable to the eye. In CMYK mode this is the black ink's
// angle and the other three keep their places beside it.
uniform float uAngle; // @ui label="Angle" group="Dots" min=0 max=90 step=1 default=45

// How soft the edge of each dot is, in pixels. A little avoids jagged dots.
uniform float uSoftness; // @ui label="Softness" group="Dots" min=0.5 max=4 step=0.1 default=1

// Above 1 gives heavier blacks and cleaner whites; below 1 flattens the tone.
uniform float uContrast; // @ui label="Contrast" group="Dots" min=0.5 max=2 step=0.01 default=1.1

// The colour of the dots. In CMYK mode it is the colour of the black ink.
uniform vec3 uInkColor; // @ui label="Ink" group="Colour" default=#16181d

// The colour between the dots.
uniform vec3 uPaperColor; // @ui label="Paper" group="Colour" default=#efeae0

// How much each channel adds to perceived brightness.
const vec3 LUMA_WEIGHTS = vec3(0.2126, 0.7152, 0.0722);

// Degrees to radians: there are pi radians in 180 degrees.
const float DEGREES = 3.14159265 / 180.0;

// Names for the inks. The first three are also the place of the channel
// each one takes away: cyan ink absorbs red, magenta green and yellow blue.
const int CYAN = 0;
const int MAGENTA = 1;
const int YELLOW = 2;
const int BLACK = 3;
const int ONE_INK = 4;

// How far each coloured ink's grid is turned from the black one, in degrees.
// Print puts black at 45, cyan at 15, magenta at 75 and yellow at 0. Grids
// 30 degrees apart overlap in small rings called rosettes, which the eye
// passes over. Closer angles would beat against each other in large moving
// bands, called moire. Yellow has to sit only 15 from its neighbours, and
// gets away with it because it is the faintest ink.
const float CYAN_TURN = -30.0;
const float MAGENTA_TURN = 30.0;
const float YELLOW_TURN = -45.0;

// What white light looks like after passing through each coloured ink.
// These are the slightly impure colours of real printing inks. Perfect ones
// (cyan as 0, 1, 1 and so on) would give colours harsher than print does.
const vec3 CYAN_INK = vec3(0.0, 0.62, 0.86);
const vec3 MAGENTA_INK = vec3(0.89, 0.0, 0.5);
const vec3 YELLOW_INK = vec3(1.0, 0.93, 0.0);

// How much of a cell one ink should cover, from 0 for none to 1 for all of
// it, to print `color`.
float coverageOf(vec3 color, int ink) {
  if (ink == ONE_INK) {
    // Luminance: the perceived brightness of the colour as a single number.
    float luminance = dot(color, LUMA_WEIGHTS);

    // Push the brightness away from mid grey by the contrast, kept within 0-1.
    luminance = clamp((luminance - 0.5) * uContrast + 0.5, 0.0, 1.0);

    // All of the cell for black, none of it for white.
    return 1.0 - luminance;
  }

  // Push every channel away from mid grey by the contrast, kept within 0-1.
  color = clamp((color - 0.5) * uContrast + 0.5, 0.0, 1.0);

  // The brightest channel says how much light the spot gives off at all.
  // Whatever is missing from all three channels alike is darkness, and black
  // ink prints that on its own.
  float light = max(color.r, max(color.g, color.b));
  if (ink == BLACK) {
    return 1.0 - light;
  }

  // The coloured inks print what is left: how far each channel falls short
  // of the brightest one, as a share of it. The max() avoids dividing by
  // zero on pure black, where no coloured ink is needed anyway.
  vec3 shortfall = (light - color) / max(light, 0.001);

  // Cyan takes away red, magenta green and yellow blue, so each ink covers
  // as much as its own channel falls short.
  return shortfall[ink];
}

// One grid of dots for one ink, turned to `angle` in degrees. Returns how
// much of that ink this pixel gets, from 0 for bare paper to 1 for solid ink.
float dotScreen(float angle, int ink) {
  // The sine and cosine of the grid angle, used to turn positions.
  float turnSin = sin(angle * DEGREES);
  float turnCos = cos(angle * DEGREES);

  // This pixel's position in real pixels, measured from the centre of the
  // frame so the grid turns about the middle.
  vec2 pixel = gl_FragCoord.xy - uResolution * 0.5;

  // Turn that position by the grid angle. In this turned space the grid is
  // upright, which makes finding cells a simple division.
  vec2 turned = vec2(
    pixel.x * turnCos + pixel.y * turnSin,
    pixel.y * turnCos - pixel.x * turnSin
  );

  // The centre of the cell this pixel is in, still in turned space.
  vec2 cellCenter = (floor(turned / uDotSize) + 0.5) * uDotSize;

  // Turn the cell centre back to find where it is on the frame.
  vec2 centerOnFrame = vec2(
    cellCenter.x * turnCos - cellCenter.y * turnSin,
    cellCenter.y * turnCos + cellCenter.x * turnSin
  );

  // Read the picture once per cell, at the cell's centre.
  vec3 sampled = texture(uInput, (centerOnFrame + uResolution * 0.5) / uResolution).rgb;

  // How much of the cell this ink should cover there.
  float coverage = coverageOf(sampled, ink);

  // A dot's area grows with the square of its radius, so the radius is the
  // square root of the coverage. At full coverage the radius reaches the
  // cell's corners (0.71 of the cell size), so solid areas fill in.
  float radius = sqrt(coverage) * uDotSize * 0.71;

  // How far this pixel is from the centre of its cell.
  float distanceToCenter = distance(turned, cellCenter);

  // 1 inside the dot, 0 outside, with a soft edge so it is not jagged.
  float amount = 1.0 - smoothstep(radius - uSoftness, radius + uSoftness, distanceToCenter);

  // No dot at all where the ink is not needed, so the soft edge does not
  // leave a faint speck in every cell.
  return amount * step(0.001, coverage);
}

void main() {
  if (uInks == 0) {
    // One ink: a single grid of dots sized by brightness.
    float ink = dotScreen(uAngle, ONE_INK);

    // Choose ink or paper and write the result, fully opaque.
    fragColor = vec4(mix(uPaperColor, uInkColor, ink), 1.0);
    return;
  }

  // Four inks: a grid of dots for each, every one at its own angle. Each
  // grid reads the picture for itself, so this mode costs four texture reads
  // where one ink costs one.
  float cyan = dotScreen(uAngle + CYAN_TURN, CYAN);
  float magenta = dotScreen(uAngle + MAGENTA_TURN, MAGENTA);
  float yellow = dotScreen(uAngle + YELLOW_TURN, YELLOW);
  float black = dotScreen(uAngle, BLACK);

  // Start from bare paper.
  vec3 color = uPaperColor;

  // Lay the three coloured inks over it. Ink works by taking light away, so
  // each one multiplies what is under it: where cyan and yellow dots overlap
  // only green is left, which is how three inks make every other colour.
  color *= mix(vec3(1.0), CYAN_INK, cyan);
  color *= mix(vec3(1.0), MAGENTA_INK, magenta);
  color *= mix(vec3(1.0), YELLOW_INK, yellow);

  // Black goes on last and hides whatever is under it.
  color = mix(color, uInkColor, black);

  // Write the result, fully opaque.
  fragColor = vec4(color, 1.0);
}
