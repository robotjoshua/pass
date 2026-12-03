/**
 * @name Liquid
 * @what Melts the picture into the second input: the first swims and
 *       stretches as it fades, and the second settles into place out of the
 *       same movement.
 * @how  Fractal noise gives every pixel a small arrow. The first picture is
 *       read from a position pushed along that arrow, further as progress
 *       rises, and the second from a position pushed the opposite way, less
 *       as progress rises, so it arrives undistorted. The two are then
 *       cross-faded, with the noise deciding which areas change first.
 * @interview A liquid transition displaces both images with the same noise
 *            in opposite directions and cross-fades them, so one distorts
 *            away exactly as the other resolves.
 */

#include "noise.glsl"

// The furthest a pixel is pushed, as a fraction of the frame, at the middle
// of the transition.
uniform float uStrength; // @ui label="Strength" group="Liquid" min=0 max=0.5 step=0.01 default=0.15

// The size of the swirls. Higher gives more, smaller ones.
uniform float uScale; // @ui label="Scale" group="Liquid" min=0.5 max=8 step=0.01 default=2.5

// How fast the swirls drift while the transition is held part-way.
uniform float uFlowSpeed; // @ui label="Flow speed" group="Liquid" min=0 max=1 step=0.01 default=0.1

// How uneven the fade is. 0 fades everywhere at once; higher lets some areas
// change well before others.
uniform float uUnevenness; // @ui label="Unevenness" group="Liquid" min=0 max=0.5 step=0.01 default=0.3

void main() {
  // Width divided by height, used to keep the swirls from being stretched.
  float aspect = uResolution.x / uResolution.y;

  // This pixel's position in the noise, drifting slowly over time.
  vec2 position = vUv * vec2(aspect, 1.0) * uScale + uTime * uFlowSpeed;

  // Two unrelated noise values, moved to run from about -0.5 to 0.5, make an
  // arrow that changes smoothly across the frame.
  vec2 push = vec2(fbm(position), fbm(position + vec2(5.2, 1.3))) - 0.5;

  // The first picture is pushed more and more as progress rises.
  vec2 uvFirst = vUv + push * uStrength * uProgress;

  // The second is pushed the other way, less and less, so at the end it is
  // read exactly in place.
  vec2 uvSecond = vUv - push * uStrength * (1.0 - uProgress);

  // Read both pictures at their displaced positions.
  vec3 first = texture(uInput, uvFirst).rgb;
  vec3 second = texture(uInputB, uvSecond).rgb;

  // A third noise value, stretched to 0-1, decides which areas fade early.
  float order = smoothstep(0.2, 0.75, fbm(position * 0.7 + 9.0));

  // Stretch progress so it starts a little below 0 and ends a little above
  // 1. That leaves room for the noise to shift each pixel's timing without
  // any pixel starting early or finishing late.
  float timing = mix(-uUnevenness, 1.0 + uUnevenness, uProgress);

  // Shift this pixel's timing by its noise value, then ease it into 0-1.
  float showSecond = smoothstep(0.0, 1.0, timing + (order - 0.5) * 2.0 * uUnevenness);

  // Blend the two pictures and write the result, fully opaque.
  fragColor = vec4(mix(first, second, showSecond), 1.0);
}
