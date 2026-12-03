/**
 * @name Noise Texture
 * @what Makes a grey, cloud-like pattern that drifts slowly. It makes its own
 *       picture, and is most useful wired into another node: as a mask for
 *       Mix, or through Colour Ramp for colour.
 * @how  Fractal noise is several layers of smooth noise added together, each
 *       finer and fainter than the last. Two extra readings of the same
 *       noise push the position sideways before the final reading, which
 *       bends the pattern into swirls. The result is then stretched around
 *       mid grey to set its contrast.
 * @interview A noise texture is fractal noise read at a position that has
 *            itself been offset by noise, a trick called domain warping,
 *            which turns even blobs into flowing shapes.
 */

#include "noise.glsl"

// How many times the pattern repeats up the frame. Higher is finer.
uniform float uScale; // @ui label="Scale" min=0.5 max=24 step=0.1 default=4

// How far the pattern is bent out of shape. 0 leaves plain noise.
uniform float uDistortion; // @ui label="Distortion" min=0 max=2 step=0.01 default=0.4

// How fast the pattern drifts. 0 holds it still.
uniform float uSpeed; // @ui label="Speed" min=0 max=1 step=0.01 default=0.1

// How far light and dark are pushed apart. 1 is the noise as it comes.
uniform float uContrast; // @ui label="Contrast" min=0.5 max=4 step=0.01 default=1.6

// Offsets that move the two bending readings to unrelated parts of the
// noise, so they do not push in the same direction. Any numbers a few units
// apart would do.
const vec2 BEND_OFFSET_X = vec2(5.2, 1.3);
const vec2 BEND_OFFSET_Y = vec2(1.7, 9.2);

void main() {
  // Stretch x by the frame's shape, so the pattern is as fine across as it
  // is up, then scale it to the chosen fineness.
  vec2 point = vec2(vUv.x * uResolution.x / uResolution.y, vUv.y) * uScale;

  // How far the pattern has drifted by now.
  float drift = uTime * uSpeed;

  // Two readings of the noise, one for each direction. Each is centred on
  // zero so the bend pushes both ways.
  vec2 bend = vec2(
    fbm(point + BEND_OFFSET_X + drift),
    fbm(point + BEND_OFFSET_Y - drift)
  ) - 0.5;

  // Read the noise at the bent position. This is the pattern itself.
  float value = fbm(point + bend * uDistortion * 2.0 + vec2(0.0, drift));

  // Contrast: measure the distance from mid grey and stretch it.
  value = (value - 0.5) * uContrast + 0.5;

  // Keep it in the displayable range and write it as grey, fully opaque.
  fragColor = vec4(vec3(clamp(value, 0.0, 1.0)), 1.0);
}
