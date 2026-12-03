/**
 * @name Halftone
 * @what Redraws the picture as a grid of ink dots that are larger where it
 *       is dark and smaller where it is light, the way newspapers print
 *       photographs with a single ink.
 * @how  The frame is divided into a grid of square cells, turned to a chosen
 *       angle. Each cell reads the brightness of the picture at its centre
 *       and draws one round dot whose area matches how dark that spot is. A
 *       pixel is ink if it is closer to its cell's centre than the dot's
 *       radius, and paper otherwise.
 * @interview Halftone maps brightness to dot size: I rotate the pixel grid,
 *            sample the image once per cell, and threshold the distance to
 *            the cell centre against a radius derived from luminance.
 */

// The size of one cell of the grid, in pixels.
uniform float uDotSize; // @ui label="Dot size" group="Dots" min=3 max=40 step=0.5 default=8

// The angle of the grid, in degrees. Print uses 45 because a diagonal grid
// is the least noticeable to the eye.
uniform float uAngle; // @ui label="Angle" group="Dots" min=0 max=90 step=1 default=45

// How soft the edge of each dot is, in pixels. A little avoids jagged dots.
uniform float uSoftness; // @ui label="Softness" group="Dots" min=0.5 max=4 step=0.1 default=1

// Above 1 gives heavier blacks and cleaner whites; below 1 flattens the tone.
uniform float uContrast; // @ui label="Contrast" group="Dots" min=0.5 max=2 step=0.01 default=1.1

// The colour of the dots.
uniform vec3 uInkColor; // @ui label="Ink" group="Colour" default=#16181d

// The colour between the dots.
uniform vec3 uPaperColor; // @ui label="Paper" group="Colour" default=#efeae0

// How much each channel adds to perceived brightness.
const vec3 LUMA_WEIGHTS = vec3(0.2126, 0.7152, 0.0722);

// Degrees to radians: there are pi radians in 180 degrees.
const float DEGREES = 3.14159265 / 180.0;

void main() {
  // The sine and cosine of the grid angle, used to turn positions.
  float turnSin = sin(uAngle * DEGREES);
  float turnCos = cos(uAngle * DEGREES);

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

  // Luminance: the perceived brightness of that spot as a single number.
  float luminance = dot(sampled, LUMA_WEIGHTS);

  // Push the brightness away from mid grey by the contrast, kept within 0-1.
  luminance = clamp((luminance - 0.5) * uContrast + 0.5, 0.0, 1.0);

  // How much of the cell should be ink: all of it for black, none for white.
  float coverage = 1.0 - luminance;

  // A dot's area grows with the square of its radius, so the radius is the
  // square root of the coverage. At full coverage the radius reaches the
  // cell's corners (0.71 of the cell size), so black areas fill in solid.
  float radius = sqrt(coverage) * uDotSize * 0.71;

  // How far this pixel is from the centre of its cell.
  float distanceToCenter = distance(turned, cellCenter);

  // 1 inside the dot, 0 outside, with a soft edge so it is not jagged.
  float ink = 1.0 - smoothstep(radius - uSoftness, radius + uSoftness, distanceToCenter);

  // No dot at all where the picture is pure white, so the soft edge does not
  // leave a faint speck in every cell.
  ink *= step(0.001, coverage);

  // Choose ink or paper and write the result, fully opaque.
  fragColor = vec4(mix(uPaperColor, uInkColor, ink), 1.0);
}
