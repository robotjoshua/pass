/**
 * @name Gradient Mesh
 * @what Fills the frame with a soft blend of four colours that drift slowly,
 *       the kind of background used behind a hero heading. It makes its own
 *       picture and ignores the layer beneath.
 * @how  Four points move around the frame on slow looping paths, each
 *       carrying a colour. Every pixel takes a weighted average of the four
 *       colours, where a point's weight falls away smoothly with distance, so
 *       each colour owns the area near its point and melts into the others.
 *       The average is worked out in OKLab, a way of writing colours that
 *       matches the eye, so two colours meet in a clean in-between colour
 *       and not a dull one. A faint dither at the end hides banding.
 * @interview A gradient mesh is a distance-weighted average of a few moving
 *            colour points. I average them in OKLab so the blends stay
 *            vivid, and dither the result so the smooth gradients do not
 *            show bands.
 */

#include "color.glsl"
#include "noise.glsl"

// The colours carried by the four points.
uniform vec3 uColorA; // @ui label="Colour A" group="Colour" default=#1b1f3b
uniform vec3 uColorB; // @ui label="Colour B" group="Colour" default=#6b8afd
uniform vec3 uColorC; // @ui label="Colour C" group="Colour" default=#f2b5a0
uniform vec3 uColorD; // @ui label="Colour D" group="Colour" default=#2d6a6a

// How fast the points drift.
uniform float uSpeed; // @ui label="Speed" group="Motion" min=0 max=1 step=0.01 default=0.2

// How far the points wander from their corners. 0 holds them still.
uniform float uDrift; // @ui label="Drift" group="Motion" min=0 max=0.5 step=0.01 default=0.25

// How sharply each colour holds its own area. Lower melts them together.
uniform float uSharpness; // @ui label="Sharpness" group="Motion" min=1 max=12 step=0.1 default=6

// Where one point is right now. Each point has a home position and circles
// it on a looping path; `phase` starts each one at a different place on its
// loop so they do not move in step.
vec2 pointPosition(vec2 home, float phase) {
  // How far round its loop the point is.
  float turn = uTime * uSpeed + phase;
  // Different rates on x and y trace a figure-of-eight instead of a circle,
  // which takes longer to repeat.
  return home + vec2(sin(turn), cos(turn * 0.8)) * uDrift;
}

// How much one point's colour counts at a pixel: 1 at the point itself,
// falling smoothly toward 0 with distance. Squaring the distance makes the
// falloff soft at the centre, like a blurred dot.
float pointWeight(vec2 pixel, vec2 point) {
  // The arrow between them, kept as it is so the dot product gives the
  // distance squared.
  vec2 between = pixel - point;
  return exp(-dot(between, between) * uSharpness);
}

void main() {
  // The four points, each near one corner of the frame.
  vec2 pointA = pointPosition(vec2(0.2, 0.25), 0.0);
  vec2 pointB = pointPosition(vec2(0.8, 0.3), 1.7);
  vec2 pointC = pointPosition(vec2(0.75, 0.8), 3.1);
  vec2 pointD = pointPosition(vec2(0.25, 0.75), 4.6);

  // How much each colour counts at this pixel.
  float weightA = pointWeight(vUv, pointA);
  float weightB = pointWeight(vUv, pointB);
  float weightC = pointWeight(vUv, pointC);
  float weightD = pointWeight(vUv, pointD);

  // Add the colours by their weights, then divide by the total weight so the
  // result is an average and the brightness stays even across the frame.
  // Each colour is turned into OKLab first, because an average of display
  // values goes grey and dark halfway between two strong colours.
  vec3 blended =
    (
      displayToOklab(uColorA) * weightA +
      displayToOklab(uColorB) * weightB +
      displayToOklab(uColorC) * weightC +
      displayToOklab(uColorD) * weightD
    ) /
    (weightA + weightB + weightC + weightD);

  // Back from OKLab to a colour the screen can show.
  vec3 color = oklabToDisplay(blended);

  // Dither, so the very gentle gradient does not break into visible bands,
  // and write the result, fully opaque.
  fragColor = vec4(dither(color, gl_FragCoord.xy), 1.0);
}
