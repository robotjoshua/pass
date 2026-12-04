/**
 * @name Film Grain
 * @what Adds fine animated grain, darkened corners and a slight colour fringe
 *       toward the edges, so clean digital footage reads as shot on film.
 * @how  The red and blue channels are read slightly further from and nearer
 *       to the centre than green, which separates colours at the edges like a
 *       cheap lens. A smooth falloff from the centre darkens the corners.
 *       Last, a hash function turns each pixel's position and the current
 *       frame number into a random brightness offset that changes 24 times a
 *       second. The offset is strongest in the middle tones and fades toward
 *       black and white, which is where film shows its grain.
 * @interview Film grain is per-pixel noise re-seeded every frame and scaled
 *            by how bright the pixel is, so it sits in the midtones, layered
 *            with a radial vignette and a small per-channel offset for
 *            chromatic aberration.
 */

#include "noise.glsl"

// How strong the grain is. 0 is none; above 0.3 is very gritty.
uniform float uGrainAmount; // @ui label="Amount" group="Grain" min=0 max=0.5 step=0.01 default=0.1

// The size of one grain, in pixels. Larger grain looks like faster film.
uniform float uGrainSize; // @ui label="Size" group="Grain" min=1 max=4 step=0.1 default=1.5

// How much the corners are darkened. 0 is none and 1 goes to black.
uniform float uVignetteStrength; // @ui label="Strength" group="Vignette" min=0 max=1 step=0.01 default=0.35

// How far from the centre the darkening starts. 1 is the middle of an edge.
uniform float uVignetteRadius; // @ui label="Radius" group="Vignette" min=0.2 max=1.4 step=0.01 default=0.7

// How gradually the darkening comes in past that radius.
uniform float uVignetteSoftness; // @ui label="Softness" group="Vignette" min=0.05 max=1 step=0.01 default=0.6

// How far red and blue separate at the edge of the frame.
uniform float uFringeAmount; // @ui label="Amount" group="Fringe" min=0 max=0.02 step=0.0005 default=0.003

// How many times a second the grain changes: the frame rate of cinema film.
const float GRAIN_FPS = 24.0;

// How much each channel adds to perceived brightness.
const vec3 LUMA_WEIGHTS = vec3(0.2126, 0.7152, 0.0722);

// How much grain is left in pure black and pure white, against 1 in the
// midtones. Film shows its grain most in the middle tones.
const float GRAIN_FLOOR = 0.3;

void main() {
  // The arrow from the centre of the frame to this pixel.
  vec2 fromCenter = vUv - 0.5;

  // How far to pull red and blue apart here. It grows with distance from the
  // centre, so the middle of the picture stays sharp.
  vec2 fringe = fromCenter * uFringeAmount;

  // Read red a little further out, green in place and blue a little further in.
  float red = texture(uInput, vUv + fringe).r;
  float green = texture(uInput, vUv).g;
  float blue = texture(uInput, vUv - fringe).b;
  vec3 color = vec3(red, green, blue);

  // Distance from the centre, scaled so the middle of an edge is 1.
  float distanceFromCenter = length(fromCenter) * 2.0;

  // 0 inside the radius, rising smoothly to 1 beyond it. smoothstep avoids a
  // visible ring where the darkening begins.
  float vignette = smoothstep(
    uVignetteRadius,
    uVignetteRadius + uVignetteSoftness,
    distanceFromCenter
  );

  // Darken the picture toward the corners by the chosen strength.
  color *= 1.0 - vignette * uVignetteStrength;

  // Which grain this pixel belongs to. gl_FragCoord is the pixel's position
  // in real pixels, so the grain keeps its size whatever the frame size.
  vec2 grainCell = floor(gl_FragCoord.xy / uGrainSize);

  // A counter that steps up 24 times a second. Adding it to the seed gives
  // every grain a new random value on each step.
  float frameNumber = floor(uTime * GRAIN_FPS);

  // Two random values for this grain and this frame. Their sum, less 1, runs
  // from -1 to 1 and is usually near 0, like real grain: mostly fine, with
  // the odd strong speck. It lightens and darkens equally, so the exposure
  // does not shift. The 0.75 keeps its typical size the same as one random
  // value's, so the Amount slider means what it always did.
  vec2 seed = grainCell + frameNumber * 17.0;
  float grain = (hash(seed) + hash(seed + vec2(53.0, 29.0)) - 1.0) * 0.75;

  // Luminance: the perceived brightness of this pixel as a single number.
  float brightness = clamp(dot(color, LUMA_WEIGHTS), 0.0, 1.0);

  // How strongly this tone shows grain: 1 at mid grey, falling to the floor
  // at black and at white. 4 x b x (1 - b) is an arch that peaks at 0.5.
  float response = mix(GRAIN_FLOOR, 1.0, 4.0 * brightness * (1.0 - brightness));

  // Add the grain to all three channels equally, so it has no colour.
  color += grain * uGrainAmount * response;

  // Write the result, fully opaque.
  fragColor = vec4(color, 1.0);
}
