/**
 * @name Colour Ramp
 * @what Recolours a picture by brightness: dark areas take one colour, bright
 *       areas another, and a third sits between them. It turns any grey
 *       picture, such as noise or a mask, into a coloured one.
 * @how  Each pixel's brightness is measured and used as a position along a
 *       gradient of three colours. Below the midpoint the colour is a blend
 *       of the dark and middle colours; above it, of the middle and bright
 *       colours. The blend can be straight, eased or stepped, and it is
 *       worked out in OKLab, a way of writing colours that matches the eye,
 *       so the colours in between stay clean.
 * @interview A colour ramp is a lookup: luminance becomes a position along a
 *            gradient, and the gradient's colour at that position replaces
 *            the pixel. I blend the gradient in OKLab so it has no muddy
 *            stretch in the middle.
 */

#include "color.glsl"

// The colour given to the darkest areas.
uniform vec3 uColorDark; // @ui label="Dark" default=#10131f

// The colour given to areas whose brightness is at the midpoint.
uniform vec3 uColorMiddle; // @ui label="Middle" default=#b0563c

// The colour given to the brightest areas.
uniform vec3 uColorBright; // @ui label="Bright" default=#f3e6c8

// The brightness that gets the middle colour. Moving it shifts the balance
// between the dark half and the bright half of the gradient.
uniform float uMidpoint; // @ui label="Midpoint" min=0.05 max=0.95 step=0.01 default=0.5

// How one colour turns into the next: evenly, eased at both ends, or in
// hard steps with no blend at all.
uniform int uBlend; // @ui label="Blend" options="Linear,Ease,Steps" default=0

// Reshape a 0-1 blend amount to suit the chosen kind of blend.
float shape(float amount) {
  // Ease: slow at both ends and quicker through the middle.
  if (uBlend == 1) {
    return smoothstep(0.0, 1.0, amount);
  }
  // Steps: jump from one colour to the next halfway between them.
  if (uBlend == 2) {
    return step(0.5, amount);
  }
  // Linear: leave the amount as it is.
  return amount;
}

void main() {
  // Luminance: the perceived brightness of this pixel as a single number.
  float brightness = luminance(texture(uInput, vUv).rgb);

  // How far this brightness is from black to the midpoint, held at 1 for
  // anything brighter than the midpoint.
  float lowerHalf = shape(clamp(brightness / uMidpoint, 0.0, 1.0));

  // How far it is from the midpoint to white, held at 0 for anything darker
  // than the midpoint.
  float upperHalf = shape(clamp((brightness - uMidpoint) / (1.0 - uMidpoint), 0.0, 1.0));

  // The three colours in OKLab, where a blend passes through clean
  // in-between colours. Blending display values would sag toward grey.
  vec3 dark = displayToOklab(uColorDark);
  vec3 middle = displayToOklab(uColorMiddle);
  vec3 bright = displayToOklab(uColorBright);

  // Blend dark into middle for the lower half of the gradient.
  vec3 blended = mix(dark, middle, lowerHalf);

  // Then blend that into bright for the upper half.
  blended = mix(blended, bright, upperHalf);

  // Back to a colour the screen can show, fully opaque.
  fragColor = vec4(oklabToDisplay(blended), 1.0);
}
