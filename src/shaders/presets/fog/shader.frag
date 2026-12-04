/**
 * @name Fog
 * @what Fills the scene with fog that thickens with distance, so far things
 *       fade into it and near things stay clear. It can lie low and drift.
 * @how  A depth map says how far away each pixel is. Light from a pixel loses
 *       the same share of itself for every step of fog it crosses, so a
 *       little fog takes a lot away at first and less and less after that.
 *       Whatever is lost is replaced by the fog's own colour. The fog can be
 *       made thinner toward the top of the frame, and a slow drifting noise
 *       makes it patchy. The mixing is done on amounts of light.
 * @interview Depth fog is the Beer-Lambert law: the light that survives is e
 *            to the power of minus density times distance. I read the
 *            distance from a depth map and mix toward the fog colour by what
 *            was lost.
 */

#include "color.glsl"
#include "noise.glsl"

// The colour of the fog itself, which is what the far distance turns into.
uniform vec3 uFogColor; // @ui label="Colour" group="Fog" default=#b8c4cf

// How thick the fog is. 0 is clear air.
uniform float uFogDensity; // @ui label="Density" group="Fog" min=0 max=1 step=0.01 default=0.16

// How far away the fog begins. Everything nearer than this stays clear.
uniform float uFogStart; // @ui label="Start" group="Fog" min=0 max=1 step=0.01 default=0.1

// How much the fog hugs the ground. 0 is the same at every height; 1 is
// thick at the bottom of the frame and gone at the top.
uniform float uFogGround; // @ui label="Ground" group="Shape" min=0 max=1 step=0.01 default=0

// How patchy the fog is. 0 is perfectly even.
uniform float uFogWisps; // @ui label="Wisps" group="Shape" min=0 max=1 step=0.01 default=0.3

// How fast the patches drift sideways.
uniform float uFogSpeed; // @ui label="Speed" group="Shape" min=0 max=1 step=0.01 default=0.3

// The density at the top of the Density slider. At this value the farthest
// point keeps under 1% of its light, which reads as lost in the fog.
const float MAX_DENSITY = 5.0;

// How many patches of fog fit down the frame.
const float WISP_SCALE = 2.5;

// How far the patches drift each second with Speed at 1, in frame heights.
const float WISP_DRIFT = 0.25;

void main() {
  // The picture arriving from the layer before this one.
  vec3 color = texture(uInput, vUv).rgb;

  // How far away this pixel is, from 0 for the nearest point to 1 for the
  // farthest. PASS has already turned the depth map the right way round.
  float depth = texture(uDepth, vUv).r;

  // How much fog the light from this pixel crosses: nothing up to the start
  // distance, then rising to 1 at the farthest point. The max() in the
  // divisor avoids dividing by zero with Start at 1.
  float through = max(depth - uFogStart, 0.0) / max(1.0 - uFogStart, 0.0001);

  // Ground fog. Height in the frame stands in for height in the scene: the
  // fog is doubled at the bottom, squared so it thins quickly on the way up,
  // and gone at the top.
  float low = 1.0 - vUv.y;
  float layer = mix(1.0, 2.0 * low * low, uFogGround);

  // Width divided by height, so the patches are as wide as they are tall.
  float aspect = uResolution.x / uResolution.y;

  // Where to look in the noise: the pixel's position, sliding sideways with
  // time. Adding the depth makes far fog a different patch from near fog,
  // so the two do not move as one flat sheet.
  vec2 patchPosition =
    vec2(vUv.x * aspect, vUv.y) * WISP_SCALE +
    vec2(uTime * uFogSpeed * WISP_DRIFT, depth * 2.0);

  // Fractal noise is mostly between 0.2 and 0.75, so twice it averages about
  // 1: some patches thicker than the fog as a whole and some thinner.
  float patches = mix(1.0, 2.0 * fbm(patchPosition), uFogWisps);

  // The share of this pixel's light that gets through. Each step of fog
  // removes the same fraction of what is left, and exp() of a negative
  // number is exactly that kind of falloff.
  float survives = exp(-uFogDensity * MAX_DENSITY * through * layer * patches);

  // Mix the fog's light with what survives of the picture's. Working on
  // amounts of light keeps the mix from going muddy half-way.
  vec3 light = mix(toLinear(uFogColor), toLinear(color), survives);

  // Back to display values. Fog is a long smooth gradient, the kind that
  // shows bands on an 8-bit screen, so a little noise is added to hide them.
  vec3 display = dither(toDisplay(light), gl_FragCoord.xy);

  // Write the result, fully opaque.
  fragColor = vec4(display, 1.0);
}
