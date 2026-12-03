#version 300 es
precision highp float;

// Internal pass: draws one particle. A particle effect is a vertex shader that
// decides where each point goes, how big it is and what colour it has. This
// shader then runs for every pixel of the small square that point covers and
// turns the square into a soft round dot.

// The colour and opacity the effect gave this point.
in vec4 vColor;

// The colour this pass writes.
out vec4 fragColor;

void main() {
  // gl_PointCoord runs 0-1 across the point's square. This is the distance
  // from its centre: 0 in the middle, 1 at the middle of an edge.
  float distanceFromCenter = length(gl_PointCoord - 0.5) * 2.0;

  // Solid in the middle, fading to nothing at the rim, which makes the square
  // read as a round dot with a soft edge.
  float disc = 1.0 - smoothstep(0.5, 1.0, distanceFromCenter);

  // Scale the colour by the dot shape and the point's opacity. PASS adds this
  // to whatever is already there, so overlapping particles get brighter.
  fragColor = vec4(vColor.rgb, 1.0) * vColor.a * disc;
}
