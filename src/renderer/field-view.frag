#version 300 es
precision highp float;

// Internal pass: draws a field so a person can read it, for the field view
// under the preview. A field holds a quantity, not a colour, so drawn as it
// is a velocity field is mostly black and a pressure field half invisible.
// This maps the quantity to brightness or to a colour scale instead. It
// replaces the plain copy to the screen while a field is being inspected.

// The field, as the node that writes it left it.
uniform sampler2D uField;

// How to draw it: 0 as a picture, 1 as an amount, 2 as a signed amount,
// 3 as a direction and speed, 4 on a heat scale.
uniform int uView;

// The value drawn at full strength, from the field's contract.
uniform float uScale;

// Position of this pixel across the frame, 0-1.
in vec2 vUv;

// The colour this pass writes.
out vec4 fragColor;

// A colour wheel position, 0-1, as a soft, even-brightness colour.
vec3 wheel(float turn) {
  // Three cosines a third of a turn apart give red, green and blue that rise
  // and fall in turn, so every direction gets its own hue.
  return 0.5 + 0.4 * cos(6.2831853 * (turn + vec3(0.0, 0.6667, 0.3333)));
}

// A heat scale from 0 to 1: black, deep red, orange, pale yellow, white,
// the order a heated metal glows in, so the brightest part reads hottest.
vec3 heat(float amount) {
  // Each channel rises over its own stretch of the scale: red first, then
  // green, then blue, which walks from black through red and yellow to white.
  float level = clamp(amount, 0.0, 1.0);
  return vec3(
    smoothstep(0.0, 0.4, level),
    smoothstep(0.3, 0.8, level),
    smoothstep(0.7, 1.0, level)
  );
}

void main() {
  // The field's value here, and the same with the contract's scale taken out.
  vec4 field = texture(uField, vUv);
  vec4 scaled = field / max(uScale, 1e-6);

  // A value that is not a number or is infinite shows as mid grey, never as
  // black, so a broken field is easy to see instead of looking empty.
  bool broken = any(isnan(field)) || any(isinf(field));

  vec3 colour;
  if (uView == 1) {
    // An amount: black for none, white for the scale's full strength.
    colour = vec3(clamp(scaled.r, 0.0, 1.0));
  } else if (uView == 2) {
    // A signed amount: mid grey for zero, warm above it, cool below it.
    float value = clamp(scaled.r, -1.0, 1.0);
    vec3 warm = vec3(0.95, 0.55, 0.30);
    vec3 cool = vec3(0.30, 0.55, 0.95);
    colour = mix(vec3(0.18), value > 0.0 ? warm : cool, abs(value));
  } else if (uView == 3) {
    // A direction and speed: the hue says which way, the brightness how fast.
    float speed = length(scaled.rg);
    float turn = atan(field.g, field.r) / 6.2831853 + 0.5;
    colour = wheel(turn) * clamp(speed, 0.0, 1.0);
  } else if (uView == 4) {
    // A heat scale for temperature, stress and energy.
    colour = heat(scaled.r);
  } else {
    // A picture: the colour as it is.
    colour = field.rgb;
  }

  fragColor = vec4(broken ? vec3(0.5) : colour, 1.0);
}
