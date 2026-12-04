/**
 * @name Focus Blur
 * @what Keeps one distance sharp and blurs what is nearer and farther, the
 *       way a camera lens with a wide aperture does.
 * @how  A depth map says how far away each pixel is. The further a point is
 *       from the chosen focus distance, the larger the disc of blur it is
 *       spread into. Each pixel collects colour from points laid out in a
 *       spiral around it, and counts a point only if that point's own disc
 *       is big enough to reach this pixel. A sharp object therefore keeps a
 *       clean edge against a blurred background. The colours are added up
 *       as amounts of light, so bright points stay bright as they spread.
 * @interview Depth of field is a blur whose radius, the circle of confusion,
 *            comes from each pixel's distance from the focal plane. I gather
 *            samples on a golden-angle spiral and weight each one by whether
 *            its own circle reaches the pixel, which stops sharp edges
 *            bleeding into the blur.
 */

#include "color.glsl"
#include "noise.glsl"

// The distance that is in focus, from 0 for the nearest point of the scene
// to 1 for the farthest.
uniform float uFocusDistance; // @ui label="Distance" group="Focus" min=0 max=1 step=0.005 default=0.2

// How deep the sharp zone is on each side of the focus distance.
uniform float uFocusRange; // @ui label="Range" group="Focus" min=0 max=0.5 step=0.005 default=0.05

// When on, the focus distance is whatever is under the pointer.
uniform bool uFocusPointer; // @ui label="Follow pointer" group="Focus" default=false

// How large the blur gets. 0 leaves the picture sharp everywhere.
uniform float uFocusBlur; // @ui label="Blur" group="Lens" min=0 max=1 step=0.01 default=0.5

// The radius of the largest disc of blur, with Blur at 1, as a fraction of
// the frame's height.
const float MAX_RADIUS = 0.04;

// How far past the sharp zone, in depth, the blur reaches its full size.
const float FULL_BLUR_SPAN = 0.4;

// The angle between one point of the spiral and the next, in radians. It is
// the golden angle, about 137.5 degrees, which is the turn that spreads
// points most evenly over a disc; sunflower seeds are arranged by it.
const float GOLDEN_ANGLE = 2.39996;

// A full turn in radians.
const float TAU = 6.28318;

#if PASS_QUALITY == 1
// High: enough points for a smooth blur.
const int TAPS = 48;
#else
// Low: a third of the texture reads, and a grainier blur.
const int TAPS = 16;
#endif

// The radius of the disc a point at this depth is blurred into, as a
// fraction of the frame's height. Lens designers call this disc the circle
// of confusion.
float blurAt(float depth, float focus) {
  // How far the point is outside the sharp zone, in depth. Inside it, 0.
  float outside = max(abs(depth - focus) - uFocusRange, 0.0);
  // Grow the disc with that distance until it reaches its full size.
  return uFocusBlur * MAX_RADIUS * min(outside / FULL_BLUR_SPAN, 1.0);
}

void main() {
  // The distance that is sharp: the depth under the pointer, or the slider.
  float focus = uFocusPointer ? texture(uDepth, uMouse).r : uFocusDistance;

  // How far away this pixel is, and how big its own disc of blur is.
  float depthHere = texture(uDepth, vUv).r;
  float blurHere = blurAt(depthHere, focus);

  // The edge of an object in a depth map is a thin line of in-between greys,
  // and one of them can happen to match the focus distance. That would draw
  // a sharp outline around a blurred object. So look two pixels away in the
  // four directions: if every one of those is blurred, this pixel is on such
  // a line, and is given the smallest of their blurs. On a surface that
  // really is in focus at least one neighbour is sharp, and nothing changes.
  vec2 near = 2.0 / uResolution;
  float blurAround = min(
    min(
      blurAt(texture(uDepth, vUv + vec2(near.x, 0.0)).r, focus),
      blurAt(texture(uDepth, vUv - vec2(near.x, 0.0)).r, focus)
    ),
    min(
      blurAt(texture(uDepth, vUv + vec2(0.0, near.y)).r, focus),
      blurAt(texture(uDepth, vUv - vec2(0.0, near.y)).r, focus)
    )
  );
  blurHere = max(blurHere, blurAround);

  // The largest disc any pixel can have, which is how wide the spiral has
  // to reach to find every point that might spread onto this one.
  float reach = uFocusBlur * MAX_RADIUS;

  // Width divided by height, used to keep the disc round.
  float aspect = uResolution.x / uResolution.y;

  // The width of one and a half pixels in the same units, used to soften
  // the edge of each disc so it does not flicker on and off.
  float soft = 1.5 / uResolution.y;

  // Turn the whole spiral by a random angle at each pixel. Neighbouring
  // pixels then sample different points, which trades the faint rings a
  // fixed pattern leaves for fine grain.
  float spin = hash(gl_FragCoord.xy) * TAU;

  // Start with this pixel itself, as an amount of light, counted once.
  vec3 total = toLinear(texture(uInput, vUv).rgb);
  float count = 1.0;

  for (int tap = 0; tap < TAPS; tap += 1) {
    // How far out this point of the spiral is. The square root spaces the
    // points so each covers the same area of the disc; without it they
    // would crowd the centre.
    float radius = sqrt((float(tap) + 0.5) / float(TAPS)) * reach;

    // Each point is one golden angle further round than the last.
    float angle = float(tap) * GOLDEN_ANGLE + spin;

    // The point's position in the picture. Dividing x by the aspect ratio
    // turns frame heights into 0-1 coordinates on both axes.
    vec2 uv = vUv + vec2(cos(angle), sin(angle)) * radius / vec2(aspect, 1.0);

    // How far away that point is, and how big its disc of blur is.
    float depthThere = texture(uDepth, uv).r;
    float blurThere = blurAt(depthThere, focus);

    // A point behind this pixel cannot be seen spreading in front of it.
    // step() is 1 when the point is the farther of the two, and then its
    // disc is held to the size of this pixel's own. That is what keeps a
    // blurred background from leaking over a sharp object.
    blurThere = mix(blurThere, min(blurThere, blurHere), step(depthHere, depthThere));

    // Count the point if its disc is large enough to reach this pixel,
    // easing in over the soft edge.
    float reaches = smoothstep(radius - soft, radius + soft, blurThere);

    // Add its light to the total, and to the count that the total is
    // divided by at the end.
    total += toLinear(texture(uInput, uv).rgb) * reaches;
    count += reaches;
  }

  // The average of everything that reached this pixel, back in display
  // values, written fully opaque.
  fragColor = vec4(toDisplay(total / count), 1.0);
}
