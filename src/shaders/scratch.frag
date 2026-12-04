/**
 * @name Scratch
 * @what Shows input A unchanged. It is a place to start writing a shader of
 *       your own, away from the stack.
 * @how  The shader runs once for every pixel of the frame, reads the input
 *       picture at that pixel's position and writes it out as it is.
 * @interview A fragment shader is a small program the GPU runs once per
 *            pixel, and the simplest one copies its input texture to the
 *            output.
 */

void main() {
  // Read the picture wired to this shader at this pixel's place in the frame.
  vec3 color = texture(uInput, vUv).rgb;

  // Write it out unchanged and fully opaque.
  fragColor = vec4(color, 1.0);
}
