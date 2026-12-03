/**
 * @name Colour Ramp
 * @what Recolours a picture by brightness: dark areas take one colour, bright
 *       areas another, and a third sits between them. It turns any grey
 *       picture, such as noise or a mask, into a coloured one.
 * @how  Each pixel's brightness is measured and used as a position along a
 *       gradient of three colours. Below the midpoint the colour is a blend
 *       of the dark and middle colours; above it, of the middle and bright
 *       colours. The blend can be straight, eased or stepped.
 * @interview A colour ramp is a lookup: luminance becomes a position along a
 *            gradient, and the gradient's colour at that position replaces
 *            the pixel.
 */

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

// How much each channel adds to perceived brightness. Eyes are most
// sensitive to green and least to blue; these are the standard weights for
// screens.
const vec3 LUMA_WEIGHTS = vec3(0.2126, 0.7152, 0.0722);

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
  float brightness = dot(texture(uInput, vUv).rgb, LUMA_WEIGHTS);

  // How far this brightness is from black to the midpoint, held at 1 for
  // anything brighter than the midpoint.
  float lowerHalf = shape(clamp(brightness / uMidpoint, 0.0, 1.0));

  // How far it is from the midpoint to white, held at 0 for anything darker
  // than the midpoint.
  float upperHalf = shape(clamp((brightness - uMidpoint) / (1.0 - uMidpoint), 0.0, 1.0));

  // Blend dark into middle for the lower half of the gradient.
  vec3 color = mix(uColorDark, uColorMiddle, lowerHalf);

  // Then blend that into bright for the upper half.
  color = mix(color, uColorBright, upperHalf);

  // Write the result, fully opaque.
  fragColor = vec4(color, 1.0);
}
