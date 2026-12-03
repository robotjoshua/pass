/**
 * @name Reveal
 * @what Wipes from the picture to the second input along a chosen direction,
 *       with both pictures drifting slightly as it passes. Made to be driven
 *       by scroll position, so a section uncovers itself as it enters view.
 * @how  Each pixel works out how far along the wipe direction it sits, from
 *       0 where the wipe starts to 1 where it ends. A soft edge moves along
 *       that scale with progress, and pixels behind it show the second
 *       picture. For depth, the outgoing picture is slowly pushed away and
 *       the incoming one slides into place, both more slowly than the edge
 *       itself, which is the parallax.
 * @interview A reveal is a threshold on a directional gradient: I project
 *            each pixel onto the wipe direction and compare it with
 *            progress, then offset both images at a slower rate for
 *            parallax.
 */

// The way the wipe travels: 1,0 moves left to right and 0,1 moves bottom to top.
uniform vec2 uWipeDirection; // @ui label="Direction" group="Wipe" min=-1 max=1 step=0.01 default=0,1

// How many stripes the wipe is split into. One is a plain wipe, more gives blinds.
uniform int uWipeBands; // @ui label="Bands" group="Wipe" min=1 max=12 default=1

// Half the width of the soft edge of the wipe, as a fraction of one band.
uniform float uEdgeSoftness; // @ui label="Softness" group="Wipe" min=0.001 max=0.3 step=0.001 default=0.03

// How far the pictures drift as the wipe passes, as a fraction of the frame.
uniform float uParallax; // @ui label="Parallax" group="Wipe" min=0 max=0.2 step=0.005 default=0.06

// The colour of the line drawn along the moving edge.
uniform vec3 uEdgeColor; // @ui label="Colour" group="Edge" default=#ffffff

// How strongly that line shows: 0 hides it and 1 makes it solid.
uniform float uEdgeAmount; // @ui label="Amount" group="Edge" min=0 max=1 step=0.01 default=0.2

void main() {
  // The wipe direction scaled so its longer side is 1. The max() avoids
  // dividing by zero when both sliders are at 0.
  vec2 direction =
    uWipeDirection / max(max(abs(uWipeDirection.x), abs(uWipeDirection.y)), 0.0001);

  // How far the outgoing picture has drifted, and how far the incoming one
  // still has to go. One counts up from 0 and the other down to 0.
  float driftOut = uParallax * uProgress;
  float driftIn = uParallax * (1.0 - uProgress);

  // The outgoing picture is zoomed in slightly as it drifts, which leaves a
  // margin to slide it within, so its edges never come into view.
  vec2 uvFirst = 0.5 + (vUv - 0.5) * (1.0 - 2.0 * driftOut) - direction * driftOut;

  // The incoming picture starts zoomed and offset the other way, and reaches
  // its true position and size exactly as the wipe finishes.
  vec2 uvSecond = 0.5 + (vUv - 0.5) * (1.0 - 2.0 * driftIn) + direction * driftIn;

  // Read both pictures at their drifted positions.
  vec3 first = texture(uInput, uvFirst).rgb;
  vec3 second = texture(uInputB, uvSecond).rgb;

  // How far the wipe direction reaches from the centre of the frame to its
  // furthest corner.
  float reach = abs(direction.x) + abs(direction.y);

  // This pixel's position along the wipe direction, from 0 where the wipe
  // starts to 1 where it ends, whatever angle it travels at.
  float along = dot(vUv - 0.5, direction) / reach + 0.5;

  // Split that journey into bands, each running 0 to 1 again. fract() keeps
  // only the part after the decimal point, which is what makes it repeat.
  along = fract(along * float(uWipeBands));

  // Where the wipe edge sits. It starts just before 0 and ends just after 1,
  // so progress 0 shows only the first picture and 1 only the second.
  float edge = mix(-uEdgeSoftness, 1.0 + uEdgeSoftness, uProgress);

  // 1 behind the edge, 0 ahead of it, blending smoothly across it.
  float showSecond = 1.0 - smoothstep(edge - uEdgeSoftness, edge + uEdgeSoftness, along);

  // Choose between the two pictures.
  vec3 color = mix(first, second, showSecond);

  // A value that is 0 where either picture shows alone and rises to 1 in the
  // middle of the blend, which traces a line along the moving edge.
  float edgeLine = 4.0 * showSecond * (1.0 - showSecond);

  // Tint the picture toward the edge colour along that line.
  color = mix(color, uEdgeColor, edgeLine * uEdgeAmount);

  // Write the result, fully opaque.
  fragColor = vec4(color, 1.0);
}
