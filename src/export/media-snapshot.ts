import type { PixelInput } from '../media/media-input';
import type { InputPixels } from '../renderer/renderer';

/**
 * The longest side of an embedded picture, in pixels. A picture travels inside
 * the exported file as text, which is a third larger than the picture itself,
 * so a very large photo is scaled down to keep the file a sensible size.
 * Anything up to full HD and a little beyond goes in untouched, so the export
 * starts from the very pixels the preview does.
 */
const MAX_SIDE = 2048;

/**
 * Copy what a media input shows right now into a PNG, written as a data URL
 * that can sit inside an exported file. A video or the webcam gives the frame
 * it is on. Returns null for no input, or one with no picture yet.
 */
export function snapshotMedia(input: PixelInput | null): string | null {
  if (!input || input.width === 0 || input.height === 0) {
    return null;
  }
  const scale = Math.min(1, MAX_SIDE / Math.max(input.width, input.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(input.width * scale));
  canvas.height = Math.max(1, Math.round(input.height * scale));
  const context = canvas.getContext('2d');
  if (!context) {
    return null;
  }
  context.drawImage(input.element, 0, 0, canvas.width, canvas.height);
  // PNG keeps every pixel as it is.
  return canvas.toDataURL('image/png');
}

/**
 * Write a picture read back from the GPU as a PNG data URL. This is how a 3D
 * model travels in an export: as the still the preview is showing. Returns
 * null for no picture.
 */
export function snapshotPixels(picture: InputPixels | null): string | null {
  if (!picture || picture.width === 0 || picture.height === 0) {
    return null;
  }
  const { width, height, pixels } = picture;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d');
  if (!context) {
    return null;
  }
  // WebGL counts rows from the bottom of a picture and a canvas from the
  // top, so the rows are copied in the opposite order.
  const image = context.createImageData(width, height);
  const row = width * 4;
  for (let y = 0; y < height; y += 1) {
    image.data.set(pixels.subarray(y * row, (y + 1) * row), (height - 1 - y) * row);
  }
  context.putImageData(image, 0, 0);
  return canvas.toDataURL('image/png');
}
