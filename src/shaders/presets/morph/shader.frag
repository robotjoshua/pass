/**
 * @name Morph
 * @what Cross-fades from the picture to the second input while each one
 *       bends toward the other, so shapes seem to flow from one picture
 *       into the next.
 * @how  The colour of each picture at a pixel is turned into a small arrow,
 *       and the two arrows are averaged. The first picture is read from a
 *       position pushed along that arrow, further as progress rises. The
 *       second is read from a position pushed the opposite way, less as
 *       progress rises, so it arrives undistorted. The two are then
 *       cross-faded. Because the arrows come from the pictures themselves,
 *       the bending follows their shapes.
 * @interview A morph is a cross-fade with displacement, where the
 *            displacement map is built from the two images' own colours. Each
 *            image is offset in the opposite direction, so one distorts
 *            away exactly as the other resolves.
 */

// After Morph by paniq, from gl-transitions
// (github.com/gl-transitions/gl-transitions), MIT licence. Rewritten for
// PASS; see THIRD-PARTY-NOTICES.md.

// The furthest a pixel is pushed, as a fraction of the frame.
uniform float uMorphStrength; // @ui label="Strength" group="Morph" min=0 max=0.5 step=0.005 default=0.1

// How much of the transition the cross-fade takes. 1 fades all the way
// through; lower holds each picture longer and swaps them quickly in the
// middle, which shows more of the bending.
uniform float uMorphFade; // @ui label="Fade" group="Morph" min=0.1 max=1 step=0.01 default=1

// Turn a colour into an arrow. Red and blue together set how far it points
// across, and green and blue how far up. A mid grey gives no arrow at all,
// and each side runs from -1 to 1.
vec2 arrowFrom(vec3 color) {
  return vec2(color.r + color.b, color.g + color.b) - 1.0;
}

void main() {
  // Both pictures as they are, in place.
  vec3 firstInPlace = texture(uInput, vUv).rgb;
  vec3 secondInPlace = texture(uInputB, vUv).rgb;

  // The average of the two pictures' arrows at this pixel, scaled to the
  // chosen strength. Using both means the bending suits either picture.
  vec2 push = (arrowFrom(firstInPlace) + arrowFrom(secondInPlace)) * 0.5 * uMorphStrength;

  // The first picture is pushed more and more as progress rises.
  vec3 first = texture(uInput, vUv + push * uProgress).rgb;

  // The second is pushed the other way, less and less, so at the end it is
  // read exactly in place.
  vec3 second = texture(uInputB, vUv - push * (1.0 - uProgress)).rgb;

  // The cross-fade, centred on the middle of the transition and as long as
  // the Fade control says.
  float showSecond = smoothstep(0.5 - uMorphFade * 0.5, 0.5 + uMorphFade * 0.5, uProgress);

  // Blend the two pictures and write the result, fully opaque.
  fragColor = vec4(mix(first, second, showSecond), 1.0);
}
