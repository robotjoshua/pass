import type { PixelInput } from '../media/media-input';

/**
 * Create a texture that is sampled smoothly and does not repeat at its edges.
 * Clamping matters for effects that read slightly outside the frame: they get
 * the edge pixel instead of the opposite side wrapping in.
 */
export function createTexture(gl: WebGL2RenderingContext): WebGLTexture {
  const texture = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  return texture;
}

/** Create a 1 × 1 opaque black texture, used when a pass has no picture to read. */
export function createBlackTexture(gl: WebGL2RenderingContext): WebGLTexture {
  const texture = createTexture(gl);
  const pixel = new Uint8Array([0, 0, 0, 255]);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
  return texture;
}

/**
 * Copy the current pixels of a media input into a texture. When the texture
 * already holds a picture of the same size, pass `sameSize` and the pixels
 * are written into it rather than into newly allocated memory, which saves
 * the driver a reallocation on every frame of a video.
 */
export function uploadMedia(
  gl: WebGL2RenderingContext,
  texture: WebGLTexture,
  input: PixelInput,
  sameSize: boolean,
): void {
  gl.bindTexture(gl.TEXTURE_2D, texture);

  // Browsers store pictures top row first; WebGL expects the bottom row first.
  // Flipping on upload keeps (0, 0) at the bottom left everywhere in PASS.
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
  if (sameSize) {
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, gl.RGBA, gl.UNSIGNED_BYTE, input.element);
  } else {
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, input.element);
  }
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);

  if (input.dynamic) {
    // Video changes many times a second, so building smaller copies each
    // time would cost more than it gains.
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  } else {
    // A still is uploaded once. Mipmaps (pre-shrunk copies) stop a large photo
    // from shimmering when it is drawn much smaller than its own size.
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
  }
}

/** True once an input has pixels that can be uploaded. */
export function hasPixels(input: PixelInput): boolean {
  if (input.width === 0 || input.height === 0) {
    return false;
  }
  const { element } = input;
  if (element instanceof HTMLVideoElement) {
    return element.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA;
  }
  // A canvas always has pixels; an image has them once it has loaded.
  return element instanceof HTMLCanvasElement || element.complete;
}
