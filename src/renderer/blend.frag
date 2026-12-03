#version 300 es
precision highp float;

// Internal pass: lays one layer over the picture beneath it, using the layer's
// blend mode and opacity. It runs after an effect only when that layer's
// opacity is below 1 or its blend mode is not Normal. Effects never blend
// themselves, so this is the one place blending happens.

// The picture as it was before this layer ran.
uniform sampler2D uBase;

// What the layer's effect produced.
uniform sampler2D uLayer;

// How much of the layer shows, from 0 (none) to 1 (all of it).
uniform float uOpacity;

// Which formula combines the two pictures:
// 0 Normal, 1 Add, 2 Multiply, 3 Screen, 4 Overlay.
uniform int uMode;

// Position of this pixel across the frame, 0-1.
in vec2 vUv;

// The colour this pass writes.
out vec4 fragColor;

void main() {
  // Read the same pixel from both pictures.
  vec3 base = texture(uBase, vUv).rgb;
  vec3 layer = texture(uLayer, vUv).rgb;

  // Normal: the layer simply replaces what is beneath it.
  vec3 blended = layer;

  if (uMode == 1) {
    // Add: sum the two, which can only brighten. Capped at white.
    blended = min(base + layer, 1.0);
  } else if (uMode == 2) {
    // Multiply: scale one by the other, which can only darken. White in the
    // layer leaves the base unchanged.
    blended = base * layer;
  } else if (uMode == 3) {
    // Screen: multiply the inverted pictures and invert the result, the
    // brightening twin of Multiply. Black in the layer leaves the base
    // unchanged.
    blended = 1.0 - (1.0 - base) * (1.0 - layer);
  } else if (uMode == 4) {
    // Overlay: Multiply where the base is dark and Screen where it is light,
    // which raises contrast. The 2.0 keeps the two halves meeting at mid grey.
    vec3 darkHalf = 2.0 * base * layer;
    vec3 lightHalf = 1.0 - 2.0 * (1.0 - base) * (1.0 - layer);
    // step() is 0 below 0.5 and 1 from 0.5 up, so it picks a half per channel.
    blended = mix(darkHalf, lightHalf, step(0.5, base));
  }

  // Fade between the untouched base and the blended result by the opacity,
  // and write it fully opaque.
  fragColor = vec4(mix(base, blended, uOpacity), 1.0);
}
