/**
 * @name Dissolve
 * @what Eats the picture away in ragged patches to reveal the second input,
 *       with a glowing line along the edge of the patches, like paper
 *       burning.
 * @how  Fractal noise gives every pixel a fixed number between 0 and 1. As
 *       progress rises past a pixel's number, that pixel switches from the
 *       first picture to the second, so the shape of the noise becomes the
 *       shape of the dissolve. Pixels whose number is close to the current
 *       progress are on the edge, and those are lit with the edge colour.
 * @interview A dissolve compares a noise texture against a threshold that
 *            rises with progress; pixels just crossing the threshold form
 *            the edge, which I light up.
 */

#include "noise.glsl"

// The size of the patches. Higher gives more, smaller ones.
uniform float uScale; // @ui label="Scale" group="Pattern" min=0.5 max=12 step=0.01 default=3.5

// 0 dissolves everywhere at once. 1 makes it travel across the frame from
// left to right.
uniform float uSweep; // @ui label="Sweep" group="Pattern" min=0 max=1 step=0.01 default=0.3

// How wide the soft edge between the two pictures is.
uniform float uEdgeWidth; // @ui label="Width" group="Edge" min=0.005 max=0.2 step=0.001 default=0.04

// The colour of the glow along the edge.
uniform vec3 uEdgeColor; // @ui label="Colour" group="Edge" default=#ff9a4a

// How bright that glow is. 0 hides it.
uniform float uEdgeGlow; // @ui label="Glow" group="Edge" min=0 max=3 step=0.01 default=0.8

void main() {
  // Read both pictures.
  vec3 first = texture(uInput, vUv).rgb;
  vec3 second = texture(uInputB, vUv).rgb;

  // Width divided by height, used to keep the patches from being stretched.
  float aspect = uResolution.x / uResolution.y;

  // This pixel's fixed number. Fractal noise mostly lands between 0.2 and
  // 0.75, so that range is stretched to 0-1 to use the whole of progress.
  float order = smoothstep(0.2, 0.75, fbm(vUv * vec2(aspect, 1.0) * uScale));

  // Blend that number toward the pixel's left-to-right position, which makes
  // pixels on the left go first and so sweeps the dissolve across.
  order = mix(order, vUv.x, uSweep);

  // The threshold the numbers are compared with. It starts just below 0 and
  // ends just above 1, so progress 0 shows only the first picture and 1 only
  // the second, soft edge included.
  float threshold = mix(-uEdgeWidth, 1.0 + uEdgeWidth, uProgress);

  // 1 where the threshold has passed this pixel's number, 0 where it has
  // not, blending smoothly across the edge width.
  float showSecond = 1.0 - smoothstep(threshold - uEdgeWidth, threshold + uEdgeWidth, order);

  // Choose between the two pictures.
  vec3 color = mix(first, second, showSecond);

  // A value that is 0 where either picture shows alone and rises to 1 in the
  // middle of the blend, which traces a line along the edge of the patches.
  float edgeLine = 4.0 * showSecond * (1.0 - showSecond);

  // Add light along that line, so the edge glows instead of just tinting.
  color += uEdgeColor * edgeLine * uEdgeGlow;

  // Write the result, fully opaque.
  fragColor = vec4(color, 1.0);
}
