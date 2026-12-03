#version 300 es

// Every pass in PASS draws one triangle that is larger than the screen, so the
// fragment shader runs once for every pixel. One oversized triangle is used
// instead of two triangles forming a rectangle because it has no diagonal seam
// and needs no vertex data: the three corners are worked out from the vertex
// number alone.

// Position of the pixel across the frame, 0-1, origin at the bottom left.
out vec2 vUv;

void main() {
  // Turn vertex numbers 0, 1, 2 into the corners (0,0), (2,0) and (0,2).
  // Shifting and masking bits is just a compact way to count 0, 2, 0 for x
  // and 0, 0, 2 for y.
  vec2 corner = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2));

  // Hand the corner to the fragment shader. Across the visible part of the
  // triangle it interpolates to exactly 0-1.
  vUv = corner;

  // Stretch 0-2 to clip space -1 to 3. The screen only covers -1 to 1, so the
  // parts of the triangle beyond that are clipped away for free.
  gl_Position = vec4(corner * 2.0 - 1.0, 0.0, 1.0);
}
