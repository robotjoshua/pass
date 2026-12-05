#version 300 es
precision highp float;

// Internal pass: lays one layer over the picture beneath it, using the layer's
// blend mode and opacity. It runs after an effect only when that layer's
// opacity is below 1 or its blend mode is not Normal. Effects never blend
// themselves, so this is the one place blending happens.
//
// Both pictures can hold values below 0 and above 1, such as light brighter
// than white, because PASS keeps the pictures between passes in half floats
// where the browser allows. Normal, Add and Multiply keep that range for the
// passes after this one. The screen clips it at the very end.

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
    // Add: sum the two, which can only brighten. Light that passes white is
    // kept, so a later pass that darkens the picture brings it back.
    blended = base + layer;
  } else if (uMode == 2) {
    // Multiply: scale one by the other, which can only darken. White in the
    // layer leaves the base unchanged.
    blended = base * layer;
  } else if (uMode == 3 || uMode == 4) {
    // Screen and Overlay invert the pictures, which only makes sense between
    // black and white: above white, 1 - base turns negative and the formula
    // would darken. So they work on both pictures clipped to 0-1.
    vec3 clippedBase = clamp(base, 0.0, 1.0);
    vec3 clippedLayer = clamp(layer, 0.0, 1.0);
    if (uMode == 3) {
      // Screen: multiply the inverted pictures and invert the result, the
      // brightening twin of Multiply. Black in the layer leaves the base
      // unchanged.
      blended = 1.0 - (1.0 - clippedBase) * (1.0 - clippedLayer);
    } else if (uMode == 4) {
      // Overlay: Multiply where the base is dark and Screen where it is light,
      // which raises contrast. The 2.0 keeps the two halves meeting at mid
      // grey.
      vec3 darkHalf = 2.0 * clippedBase * clippedLayer;
      vec3 lightHalf = 1.0 - 2.0 * (1.0 - clippedBase) * (1.0 - clippedLayer);
      // step() is 0 below 0.5 and 1 from 0.5 up, so it picks a half per
      // channel.
      blended = mix(darkHalf, lightHalf, step(0.5, clippedBase));
    }
  }

  // Fade between the untouched base and the blended result by the opacity,
  // and write it fully opaque.
  fragColor = vec4(mix(base, blended, uOpacity), 1.0);
}
