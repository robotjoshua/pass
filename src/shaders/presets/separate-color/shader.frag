/**
 * @name Separate Colour
 * @what Splits a picture into its red, green and blue channels. Each one
 *       comes out as a grey picture on an output of its own, ready to be
 *       changed separately and put back together with Combine Colour.
 * @how  A colour on screen is three numbers: how much red, green and blue
 *       light to show. This node reads the pixel and writes just one of the
 *       three as grey. PASS draws the node once for each output that has a
 *       wire, and tells it which one through `uOutput`.
 * @interview Separating colour is reading one component of the pixel and
 *            writing it to all three channels; the node runs once per wired
 *            output with a uniform that says which component.
 * @outputs Red, Green, Blue
 */

void main() {
  // The picture to split.
  vec3 color = texture(uInput, vUv).rgb;

  // Pick the channel for the output being drawn. `uOutput` counts the
  // outputs from 0 in the order the header names them.
  float channel = uOutput == 0 ? color.r : uOutput == 1 ? color.g : color.b;

  // Write it to all three channels, which shows as grey, fully opaque.
  fragColor = vec4(vec3(channel), 1.0);
}
