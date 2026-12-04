// Shared colour helpers. PASS pastes this file in place of the line
// `#include "color.glsl"`, and the Compiled view shows it where it lands.

// How much each channel adds to how bright a colour looks. The eye is most
// sensitive to green and least to blue. These are the standard weights for
// the colours a screen uses (Rec. 709).
const vec3 LUMA_WEIGHTS = vec3(0.2126, 0.7152, 0.0722);

// Luminance: the perceived brightness of a colour as a single number.
float luminance(vec3 color) {
  return dot(color, LUMA_WEIGHTS);
}

// A picture stores each channel as a "display" value, 0 to 1, which is not
// the amount of light the screen gives off. The values are bent so that more
// of them describe dark tones, where the eye sees small differences best.
// Half grey (0.5) is only about a fifth of the light of white.
//
// Anything that behaves like real light, such as a blur, a glow or a mix of
// two colours, should be worked out on the amount of light and bent back
// afterwards. toLinear() goes from display values to light, and toDisplay()
// goes back. This is the sRGB standard's curve: a short straight line near
// black and a power curve above it.
vec3 toLinear(vec3 display) {
  // The straight part, for the darkest values.
  vec3 low = display / 12.92;
  // The curved part, for everything else.
  vec3 high = pow((display + 0.055) / 1.055, vec3(2.4));
  // step() picks the curved part once a channel is above the join.
  return mix(low, high, step(0.04045, display));
}

// The same curve the other way: from an amount of light to a display value.
vec3 toDisplay(vec3 light) {
  // Light cannot be negative, and pow() of a negative number is undefined.
  light = max(light, 0.0);
  // The straight part, for the darkest values.
  vec3 low = light * 12.92;
  // The curved part, for everything else.
  vec3 high = 1.055 * pow(light, vec3(1.0 / 2.4)) - 0.055;
  // step() picks the curved part once a channel is above the join.
  return mix(low, high, step(0.0031308, light));
}

// OKLab is a way of writing a colour as three numbers that match how people
// see: x is lightness, and y and z say how green-or-red and how
// blue-or-yellow it is. Equal steps in those numbers look like equal steps to
// the eye, which is not true of red, green and blue. So a blend worked out in
// OKLab passes through clean in-between colours, where a blend of display
// values sags into a dull grey or brown in the middle.
//
// The numbers below are from Björn Ottosson's definition of OKLab, which he
// placed in the public domain (bottosson.github.io/posts/oklab).
vec3 lightToOklab(vec3 light) {
  // Step 1: how strongly each of the eye's three kinds of colour receptor
  // responds to this light. Each row mixes red, green and blue for one kind.
  vec3 response = vec3(
    dot(light, vec3(0.4122214708, 0.5363325363, 0.0514459929)),
    dot(light, vec3(0.2119034982, 0.6806995451, 0.1073969566)),
    dot(light, vec3(0.0883024619, 0.2817188376, 0.6299787005))
  );

  // Step 2: the eye's sense of brightness grows more slowly than the light
  // does. A cube root models that.
  vec3 sensed = pow(max(response, 0.0), vec3(1.0 / 3.0));

  // Step 3: combine the three into lightness and the two colour directions.
  return vec3(
    dot(sensed, vec3(0.2104542553, 0.7936177850, -0.0040720468)),
    dot(sensed, vec3(1.9779984951, -2.4285922050, 0.4505937099)),
    dot(sensed, vec3(0.0259040371, 0.7827717662, -0.8086757660))
  );
}

// The same three steps undone in reverse order: from OKLab back to light.
vec3 oklabToLight(vec3 lab) {
  // Undo step 3: back to what each kind of receptor sensed.
  vec3 sensed = vec3(
    dot(lab, vec3(1.0, 0.3963377774, 0.2158037573)),
    dot(lab, vec3(1.0, -0.1055613458, -0.0638541728)),
    dot(lab, vec3(1.0, -0.0894841775, -1.2914855480))
  );

  // Undo step 2: cubing reverses the cube root.
  vec3 response = sensed * sensed * sensed;

  // Undo step 1: back to red, green and blue light.
  return vec3(
    dot(response, vec3(4.0767416621, -3.3077115913, 0.2309699292)),
    dot(response, vec3(-1.2684380046, 2.6097574011, -0.3413193965)),
    dot(response, vec3(-0.0041960863, -0.7034186147, 1.7076147010))
  );
}

// Straight from a display colour to OKLab and back, for the common case of
// blending colours that came from a colour control or a picture.
vec3 displayToOklab(vec3 display) {
  return lightToOklab(toLinear(display));
}

vec3 oklabToDisplay(vec3 lab) {
  return toDisplay(oklabToLight(lab));
}
