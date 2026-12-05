/**
 * @name Mix
 * @what Combines two pictures into one: a plain crossfade, or one of the
 *       standard blend formulas. A third picture can act as a mask that says
 *       where the second picture shows.
 * @how  Both pictures are read at the same pixel. The chosen formula works
 *       out what the two make together, for example by adding or multiplying
 *       them. The factor then fades from the first picture to that result,
 *       and when the mask is in use its brightness scales the factor pixel by
 *       pixel. With Clamp on, the result is clipped to black and white.
 * @interview A mix node is one lerp: combine the two inputs with a blend
 *            formula, then fade from the first input to that result by a
 *            factor that comes from a slider or from a mask texture.
 */

// Which formula combines the two pictures.
uniform int uMode; // @ui label="Mode" options="Mix,Add,Multiply,Screen,Difference,Darken,Lighten" default=0

// How much of the result shows. 0 is the first picture alone.
uniform float uFactor; // @ui label="Factor" min=0 max=1 step=0.01 default=0.5

// A picture whose brightness says where the mix happens: white areas mix
// fully and black areas keep the first picture.
uniform sampler2D uMask; // @ui label="Mask"

// Whether the mask is used. Off to begin with, because the mask only helps
// once a picture made for the job is wired to it.
uniform bool uUseMask; // @ui label="Use mask" default=false

// Whether to clip the result to black and white. Off to begin with, so light
// brighter than white reaches the next node: PASS keeps such values between
// nodes where the browser allows.
uniform bool uClamp; // @ui label="Clamp" default=false

// How much each channel adds to perceived brightness. Eyes are most
// sensitive to green and least to blue; these are the standard weights for
// screens.
const vec3 LUMA_WEIGHTS = vec3(0.2126, 0.7152, 0.0722);

// What two colours make together under the chosen formula.
vec3 combine(vec3 first, vec3 second) {
  // Add: light on light, as if two projectors shared one screen.
  if (uMode == 1) {
    return first + second;
  }
  // Multiply: each picture darkens the other, like two slides held together.
  if (uMode == 2) {
    return first * second;
  }
  // Screen: multiply the two negatives and turn the result back, which
  // always brightens. A negative only exists between black and white, so
  // both are clipped to that range first; above white the formula would
  // darken.
  if (uMode == 3) {
    return 1.0 - (1.0 - clamp(first, 0.0, 1.0)) * (1.0 - clamp(second, 0.0, 1.0));
  }
  // Difference: how far apart the two are, so matching areas go black.
  if (uMode == 4) {
    return abs(first - second);
  }
  // Darken: whichever of the two is darker, channel by channel.
  if (uMode == 5) {
    return min(first, second);
  }
  // Lighten: whichever of the two is brighter, channel by channel.
  if (uMode == 6) {
    return max(first, second);
  }
  // Mix: the second picture as it is, which makes the fade a crossfade.
  return second;
}

void main() {
  // The first picture, wired to the Image input.
  vec3 first = texture(uInput, vUv).rgb;

  // The second picture, wired to the B input.
  vec3 second = texture(uInputB, vUv).rgb;

  // Start from the slider's factor.
  float factor = uFactor;

  // With the mask on, scale the factor by the mask's brightness here.
  if (uUseMask) {
    factor *= dot(texture(uMask, vUv).rgb, LUMA_WEIGHTS);
  }

  // Fade from the first picture to the combined result.
  vec3 color = mix(first, combine(first, second), factor);

  // With Clamp on, clip the result to black and white, the range a screen
  // shows.
  if (uClamp) {
    color = clamp(color, 0.0, 1.0);
  }

  // Write the result, fully opaque.
  fragColor = vec4(color, 1.0);
}
