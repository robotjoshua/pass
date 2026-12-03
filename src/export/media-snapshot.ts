import type { MediaInput } from '../media/media-input';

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
export function snapshotMedia(input: MediaInput | null): string | null {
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
