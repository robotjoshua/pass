/**
 * @name Math
 * @what Does arithmetic on a picture, channel by channel: add to it, multiply
 *       it, raise it to a power and so on. The other number is a slider, or a
 *       second picture when one is wired in.
 * @how  The picture is read and the second number is taken from the slider,
 *       or from the Value input at the same pixel. The chosen operation is
 *       then applied to red, green and blue separately. As it arrives,
 *       multiplying by 1, the node changes nothing. With Clamp on, the result
 *       is clipped to black and white.
 * @interview A math node treats a picture as numbers: the same arithmetic
 *            runs on every channel of every pixel, with the second operand
 *            coming from a uniform or another texture.
 */

// Which operation to apply.
uniform int uOperation; // @ui label="Operation" options="Add,Subtract,Multiply,Divide,Power,Minimum,Maximum,Difference" default=2

// The second number, when the Value input is not in use.
uniform float uValue; // @ui label="Value" min=0 max=4 step=0.01 default=1

// A picture that supplies the second number pixel by pixel.
uniform sampler2D uOperand; // @ui label="Value"

// Whether the second number comes from the Value input or from the slider.
uniform bool uUseInput; // @ui label="Use Value input" default=false

// Whether to clip the result to black and white. Off to begin with, so a
// value outside 0-1 reaches the next node, which can bring it back: PASS
// keeps such values between nodes where the browser allows.
uniform bool uClamp; // @ui label="Clamp" default=false

// The smallest number allowed under a division, so nothing divides by zero.
const float SMALLEST_DIVISOR = 0.0001;

// Apply the chosen operation to two colours, one channel at a time.
vec3 operate(vec3 first, vec3 second) {
  // Add: brighten by the second number.
  if (uOperation == 0) {
    return first + second;
  }
  // Subtract: darken by the second number.
  if (uOperation == 1) {
    return first - second;
  }
  // Divide: brightens when the second number is below 1.
  if (uOperation == 3) {
    return first / max(second, SMALLEST_DIVISOR);
  }
  // Power: bends the midtones and leaves black and white where they are.
  // Above 1 deepens them and below 1 lifts them, like a gamma control.
  if (uOperation == 4) {
    return pow(max(first, 0.0), second);
  }
  // Minimum: nothing brighter than the second number gets through.
  if (uOperation == 5) {
    return min(first, second);
  }
  // Maximum: nothing darker than the second number gets through.
  if (uOperation == 6) {
    return max(first, second);
  }
  // Difference: how far each channel is from the second number.
  if (uOperation == 7) {
    return abs(first - second);
  }
  // Multiply: scale the brightness. 1 leaves the picture alone.
  return first * second;
}

void main() {
  // The picture to work on.
  vec3 color = texture(uInput, vUv).rgb;

  // The second number: the same for every pixel and channel from the
  // slider, or read from the Value input at this pixel.
  vec3 operand = uUseInput ? texture(uOperand, vUv).rgb : vec3(uValue);

  // Do the arithmetic.
  color = operate(color, operand);

  // With Clamp on, clip the result to black and white, the range a screen
  // shows.
  if (uClamp) {
    color = clamp(color, 0.0, 1.0);
  }

  // Write the result, fully opaque.
  fragColor = vec4(color, 1.0);
}
