#version 300 es
precision highp float;

// Internal pass: crops a picture so it fills the frame without stretching,
// the same behaviour as CSS `object-fit: cover`. It runs before the first
// effect, so effect shaders never have to think about media aspect ratio.

// The picture at its own pixel size.
uniform sampler2D uMedia;

// How much of the picture is visible on each axis, 0-1. PASS works this out
// once on the CPU from the two aspect ratios.
uniform vec2 uScale;

// Position of this pixel across the frame, 0-1.
in vec2 vUv;

// The colour this pass writes.
out vec4 fragColor;

void main() {
  // Move the origin to the centre, shrink the area being read, then move the
  // origin back. This keeps the crop centred on the picture.
  vec2 uv = (vUv - 0.5) * uScale + 0.5;

  // Read the picture at the cropped position.
  fragColor = texture(uMedia, uv);
}
