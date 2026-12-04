#version 300 es
precision highp float;

// Internal pass: places a picture in the frame without stretching it. It
// either crops the picture so it fills the frame, the same behaviour as CSS
// `object-fit: cover`, or shrinks it so all of it shows, like `contain`. It
// runs before the first effect, so effect shaders never have to think about
// media aspect ratio.

// The picture at its own pixel size.
uniform sampler2D uMedia;

// How much of the picture the frame spans on each axis. Below 1 the frame
// shows only part of the picture, which crops it. Above 1 the frame reaches
// past the picture's edges, which shrinks it. PASS works this out once on
// the CPU from the two aspect ratios.
uniform vec2 uScale;

// Whether to turn the picture into its negative, swapping black and white.
// PASS sets this for a depth map that draws near things white, so that an
// effect always reads 0 as the nearest point and 1 as the farthest.
uniform bool uInvert;

// Position of this pixel across the frame, 0-1.
in vec2 vUv;

// The colour this pass writes.
out vec4 fragColor;

void main() {
  // Move the origin to the centre, scale the area being read, then move the
  // origin back. This keeps the picture centred in the frame.
  vec2 uv = (vUv - 0.5) * uScale + 0.5;

  // 1 where that position is on the picture and 0 where it is past an edge.
  // Each step() is 1 inside the 0-1 range on its side.
  vec2 within = step(vec2(0.0), uv) * step(uv, vec2(1.0));

  // The picture at that position.
  vec4 picture = texture(uMedia, uv);

  // The negative, where asked for: each colour becomes 1 minus itself.
  if (uInvert) {
    picture.rgb = 1.0 - picture.rgb;
  }

  // The picture where there is some, and opaque black around it.
  fragColor = mix(vec4(0.0, 0.0, 0.0, 1.0), picture, within.x * within.y);
}
