/**
 * @name Light Leaks
 * @what Washes soft, slowly drifting patches of warm light in from one side
 *       of the frame, like light getting into a film camera.
 * @how  Fractal noise that slides over time gives soft, cloud-like patches.
 *       They are kept only where the noise is high, faded out with distance
 *       from a chosen origin, and tinted with a blend of two colours picked
 *       by a second layer of noise. The light is then screened over the
 *       picture, which can only brighten it.
 * @interview A light leak is animated fractal noise, masked toward one edge
 *            and screen-blended over the image in a warm colour.
 */

#include "noise.glsl"

// The main colour of the light.
uniform vec3 uLeakColor; // @ui label="Colour" group="Light" default=#ff7a3c

// A second colour the light shifts toward in places.
uniform vec3 uLeakColorB; // @ui label="Second colour" group="Light" default=#ffd27a

// How bright the light is. Above 1 it burns the picture out to white.
uniform float uIntensity; // @ui label="Intensity" group="Light" min=0 max=1.5 step=0.01 default=0.8

// Where the light comes from, across the frame. 0,0 is the bottom-left corner.
uniform vec2 uOrigin; // @ui label="Origin" group="Shape" min=0 max=1 step=0.01 default=0,0.6

// How far the light reaches from the origin. 1 is the full frame width.
uniform float uReach; // @ui label="Reach" group="Shape" min=0.1 max=2 step=0.01 default=0.9

// The size of the patches. Higher means more, smaller patches.
uniform float uScale; // @ui label="Scale" group="Shape" min=0.3 max=4 step=0.01 default=1.2

// How fast the patches drift.
uniform float uSpeed; // @ui label="Speed" group="Shape" min=0 max=1 step=0.01 default=0.12

void main() {
  // The picture arriving from the layer before this one.
  vec3 color = texture(uInput, vUv).rgb;

  // Width divided by height, used to keep the patches from being stretched.
  float aspect = uResolution.x / uResolution.y;

  // The position in the noise: the pixel's place in the frame, scaled, and
  // slid along over time so the patches drift.
  vec2 noisePosition = vUv * vec2(aspect, 1.0) * uScale + vec2(uTime * uSpeed, 0.0);

  // Soft cloud-like values, 0 to 1.
  float cloud = fbm(noisePosition);

  // Keep only the higher part of the noise, so the light forms separate
  // patches with soft edges instead of covering everything.
  float patches = smoothstep(0.25, 0.65, cloud);

  // 1 at the origin, falling smoothly to 0 at the reach distance.
  float falloff = 1.0 - smoothstep(0.0, uReach, distance(vUv, uOrigin));

  // How much light lands on this pixel.
  float light = patches * falloff * uIntensity;

  // A second, slower noise chooses between the two colours, so the tint
  // varies across the light.
  float colorMix = fbm(noisePosition * 0.5 + 40.0);
  vec3 tint = mix(uLeakColor, uLeakColorB, colorMix);

  // The light itself.
  vec3 leak = tint * light;

  // Screen blend: invert both, multiply, invert back. It behaves like
  // projecting the light onto the picture, so it brightens without the hard
  // clipping that plain adding gives.
  color = 1.0 - (1.0 - color) * (1.0 - min(leak, 1.0));

  // Write the result, fully opaque.
  fragColor = vec4(color, 1.0);
}
