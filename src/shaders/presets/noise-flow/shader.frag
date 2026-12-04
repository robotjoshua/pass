/**
 * @name Noise Flow
 * @what Draws a slow, flowing field of colour, like ink moving through
 *       water. It makes its own picture and ignores the layer beneath.
 * @how  Fractal noise is read twice to get a pair of numbers that vary
 *       smoothly across the frame. Those numbers are used to push the
 *       position at which the noise is read a third time, which folds the
 *       pattern into swirls. This is called domain warping. The final value
 *       picks a colour between three chosen colours, blended in OKLab, a way
 *       of writing colours that matches the eye, so the colours in between
 *       stay clean.
 * @interview The flow comes from domain warping: I feed noise into the
 *            coordinates of another noise lookup, so the pattern bends along
 *            itself, and animate the inner noise with time.
 */

#include "color.glsl"
#include "noise.glsl"

// The colour of the low parts of the field.
uniform vec3 uColorA; // @ui label="Colour A" group="Colour" default=#0b1026

// The colour of the high parts of the field.
uniform vec3 uColorB; // @ui label="Colour B" group="Colour" default=#3d5afe

// The colour of the places where the field is being bent the most.
uniform vec3 uColorC; // @ui label="Colour C" group="Colour" default=#b8c4ff

// The size of the pattern. Higher shows more, smaller swirls.
uniform float uScale; // @ui label="Scale" group="Flow" min=0.5 max=6 step=0.01 default=1.6

// How fast the pattern moves.
uniform float uSpeed; // @ui label="Speed" group="Flow" min=0 max=1 step=0.01 default=0.15

// How strongly the pattern is folded into itself. 0 is plain cloudy noise.
uniform float uWarp; // @ui label="Warp" group="Flow" min=0 max=4 step=0.01 default=1.8

void main() {
  // Width divided by height, used to keep the pattern from being stretched.
  float aspect = uResolution.x / uResolution.y;

  // This pixel's position in the noise.
  vec2 position = vUv * vec2(aspect, 1.0) * uScale;

  // How far the animation has run.
  float time = uTime * uSpeed;

  // Two noise values read from different places, so they are unrelated to
  // each other. One drifts up and the other sideways over time. Together
  // they are a small arrow that changes smoothly across the frame.
  vec2 push = vec2(
    fbm(position + vec2(0.0, time)),
    fbm(position + vec2(5.2, 1.3) - vec2(time, 0.0))
  );

  // Read the noise again at a position moved by that arrow. Because the
  // arrow itself comes from noise, the pattern is bent along its own shapes.
  float field = fbm(position + push * uWarp);

  // Fractal noise mostly lands between 0.2 and 0.75. Stretch that range to
  // 0-1 so both end colours are reached.
  field = smoothstep(0.2, 0.75, field);

  // Blend from the first colour to the second across the field. The blend is
  // done in OKLab, where it passes through clean in-between colours;
  // blending display values would sag toward grey.
  vec3 blended = mix(displayToOklab(uColorA), displayToOklab(uColorB), field);

  // The length of the arrow says how strongly this spot is being pushed.
  // Tint those spots with the third colour to pick out the folds.
  float fold = smoothstep(0.6, 1.0, length(push));
  blended = mix(blended, displayToOklab(uColorC), fold * field);

  // Back to a colour the screen can show, with a dither so the slow
  // gradients do not break into bands, fully opaque.
  fragColor = vec4(dither(oklabToDisplay(blended), gl_FragCoord.xy), 1.0);
}
