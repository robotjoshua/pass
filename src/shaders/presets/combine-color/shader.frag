/**
 * @name Combine Colour
 * @what Builds one picture from three: the first supplies the red channel,
 *       the second the green and the third the blue. It is the partner of
 *       Separate Colour.
 * @how  The three inputs are read at the same pixel. The red channel of the
 *       first, the green of the second and the blue of the third are written
 *       together as one colour. Wiring the same picture to all three gives
 *       that picture back unchanged.
 * @interview Combining colour is three texture reads and one write: each
 *            input contributes a single channel of the output pixel.
 */

// The picture that supplies the red channel.
uniform sampler2D uRed; // @ui label="Red"

// The picture that supplies the green channel.
uniform sampler2D uGreen; // @ui label="Green"

// The picture that supplies the blue channel.
uniform sampler2D uBlue; // @ui label="Blue"

void main() {
  // How much red light this pixel shows, from the first input.
  float red = texture(uRed, vUv).r;

  // How much green, from the second.
  float green = texture(uGreen, vUv).g;

  // How much blue, from the third.
  float blue = texture(uBlue, vUv).b;

  // Write the three together as one colour, fully opaque.
  fragColor = vec4(red, green, blue, 1.0);
}
