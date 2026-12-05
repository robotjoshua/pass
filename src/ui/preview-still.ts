/**
 * How wide the still saved with a stack is, in pixels. The Open dialog shows
 * it 64 pixels wide, so this is sharp on a screen of four times the density
 * and still only a few kilobytes.
 */
const STILL_WIDTH = 256;

/** How much the WebP encoder may lose: plenty for a picture that small. */
const STILL_QUALITY = 0.8;

/**
 * A small still of what the preview shows, as WebP, to save beside a stack.
 * `draw` renders a frame first: a WebGL canvas forgets its picture once the
 * browser has put it on the screen, so the copy is taken in the same turn.
 * Null if the browser cannot make one.
 */
export function capturePreviewStill(
  canvas: HTMLCanvasElement,
  draw: () => void,
): Promise<Blob | null> {
  if (canvas.width === 0 || canvas.height === 0) {
    return Promise.resolve(null);
  }
  const still = document.createElement('canvas');
  still.width = STILL_WIDTH;
  still.height = Math.max(1, Math.round((STILL_WIDTH * canvas.height) / canvas.width));
  const context = still.getContext('2d');
  if (!context) {
    return Promise.resolve(null);
  }
  draw();
  context.drawImage(canvas, 0, 0, still.width, still.height);
  return new Promise((resolve) => {
    still.toBlob(resolve, 'image/webp', STILL_QUALITY);
  });
}
