/**
 * @name Pixelate
 * @what Breaks the picture into larger and larger squares, swaps to the
 *       second input while the squares are at their biggest, and sharpens
 *       again.
 * @how  The frame is divided into a grid of squares, and every pixel in a
 *       square reads the picture at the square's centre, which gives the
 *       whole square one colour. The squares grow from nothing to their
 *       largest at the middle of the transition and shrink back by the end.
 *       The cross-fade between the two pictures happens around the middle,
 *       where the squares hide it.
 * @interview Pixelation is snapping the UVs to a grid: floor the coordinate
 *            to a cell and sample the cell's centre. I animate the cell size
 *            up and back down, and cross-fade at the peak, when neither
 *            image is recognisable.
 */

// After Pixelize by gre, forked from a gist by benraziel, from
// gl-transitions (github.com/gl-transitions/gl-transitions), MIT licence.
// Rewritten for PASS; see THIRD-PARTY-NOTICES.md.

// How many squares fit down the frame when they are at their largest.
// Fewer squares means bigger ones.
uniform int uPixelateSquares; // @ui label="Squares" group="Pixelate" min=4 max=80 default=20

// How many sizes the squares step through on the way up. 0 lets them grow
// smoothly.
uniform int uPixelateSteps; // @ui label="Steps" group="Pixelate" min=0 max=40 default=24

// How much of the transition the cross-fade takes. Low swaps the pictures
// quickly at the middle; 1 fades all the way through.
uniform float uPixelateFade; // @ui label="Fade" group="Pixelate" min=0.05 max=1 step=0.01 default=0.5

void main() {
  // How coarse the picture is right now: 0 at the start and at the end, and
  // 1 at the middle of the transition.
  float coarseness = min(uProgress, 1.0 - uProgress) * 2.0;

  // With steps, round the coarseness up to the next of that many levels, so
  // the squares jump from size to size.
  if (uPixelateSteps > 0) {
    coarseness = ceil(coarseness * float(uPixelateSteps)) / float(uPixelateSteps);
  }

  // The side of one square, as a fraction of the frame's height.
  float squareSize = coarseness / float(uPixelateSquares);

  // Where to read the picture. A square smaller than a pixel would change
  // nothing, so in that case read this pixel's own position.
  vec2 uv = vUv;
  if (squareSize > 1.0 / uResolution.y) {
    // Width divided by height, used to keep the squares square.
    float aspect = uResolution.x / uResolution.y;

    // This pixel's position from the centre of the frame, in units of the
    // frame's height. Measuring from the centre makes the grid grow evenly
    // in every direction.
    vec2 position = (vUv - 0.5) * vec2(aspect, 1.0);

    // floor() finds which square the pixel is in, and adding a half moves
    // to that square's centre. Every pixel in the square gets this answer.
    vec2 squareCenter = (floor(position / squareSize) + 0.5) * squareSize;

    // Back to 0-1 coordinates for reading the picture.
    uv = squareCenter / vec2(aspect, 1.0) + 0.5;
  }

  // Read both pictures at that position.
  vec3 first = texture(uInput, uv).rgb;
  vec3 second = texture(uInputB, uv).rgb;

  // The cross-fade, centred on the middle of the transition and as long as
  // the Fade control says.
  float showSecond =
    smoothstep(0.5 - uPixelateFade * 0.5, 0.5 + uPixelateFade * 0.5, uProgress);

  // Blend the two pictures and write the result, fully opaque.
  fragColor = vec4(mix(first, second, showSecond), 1.0);
}
