#version 300 es
precision highp float;

// Internal pass: lays one layer over the picture beneath it, using the layer's
// blend mode, opacity and mask. It runs after an effect only when that layer's
// opacity is below 1, its blend mode is not Normal or its Mask input is wired.
// Effects never blend themselves, so this is the one place blending happens.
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

// The picture wired to the layer's Mask input. Read only when uMaskRead is
// not 0.
uniform sampler2D uMask;

// How the mask is read: 0 there is none and the layer shows everywhere; 1 a
// picture, whose brightness says how much of the layer shows; 2 a Mask field,
// whose red channel holds that amount by the field's contract; 3 a picture,
// whose alpha says it, so a cut-out shows the layer only inside its shape.
uniform int uMaskRead;

// Turn the mask over, so the layer shows where the mask is dark.
uniform bool uMaskInvert;

// The mask's levels: x is the share at or below which none of the layer
// shows, y the share at or above which all of it does. PASS keeps them at
// least 0.01 apart, so the stretch below never divides by nothing.
uniform vec2 uMaskLevels;

// Draw the mask itself in grey instead of the blend: the mask view, which
// shows what the layer is cut by. Only the preview sets it.
uniform bool uShowMask;

// The weights of red, green and blue in perceived brightness (Rec. 709), the
// same ones the effects use, so a mask reads as bright as it looks.
const vec3 LUMA_WEIGHTS = vec3(0.2126, 0.7152, 0.0722);

// Which formula combines the two pictures:
// 0 Normal, 1 Add, 2 Multiply, 3 Screen, 4 Overlay.
uniform int uMode;

// Position of this pixel across the frame, 0-1.
in vec2 vUv;

// The colour this pass writes.
out vec4 fragColor;

// How much of the layer the mask lets through at this pixel, 0-1, after its
// levels and its invert.
float maskShare() {
  // Read the mask at the same pixel, alpha included.
  vec4 mask = texture(uMask, vUv);
  // A picture counts by its brightness or its alpha, a Mask field by its red
  // channel.
  float share = uMaskRead == 1 ? dot(mask.rgb, LUMA_WEIGHTS) : uMaskRead == 2 ? mask.r : mask.a;
  // Stretch the levels so the low one becomes 0 and the high one 1. The clamp
  // keeps the share between none and all of the layer, which also holds a
  // picture brighter than white or below black.
  share = clamp((share - uMaskLevels.x) / (uMaskLevels.y - uMaskLevels.x), 0.0, 1.0);
  // Turn it over where asked.
  return uMaskInvert ? 1.0 - share : share;
}

void main() {
  // The mask view draws the share alone, as grey from black (none of the
  // layer) to white (all of it), and nothing else.
  if (uShowMask) {
    fragColor = vec4(vec3(maskShare()), 1.0);
    return;
  }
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

  // How much of the layer shows here: the opacity, and with a mask, the
  // opacity scaled by the mask at this pixel.
  float amount = uOpacity;
  if (uMaskRead != 0) {
    amount *= maskShare();
  }

  // Fade between the untouched base and the blended result by that amount,
  // and write it fully opaque.
  fragColor = vec4(mix(base, blended, amount), 1.0);
}
