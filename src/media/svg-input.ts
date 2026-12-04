import type { PictureInput } from './media-input';

/**
 * The longest side a vector picture is drawn at, in pixels. Above this a
 * canvas costs a great deal of memory for detail no screen can show.
 */
const MAX_SIDE = 4096;

/**
 * Load an SVG as a picture that is always sharp. An SVG is shapes, not
 * pixels, but WebGL can only read pixels, and read straight from the file it
 * gets them at the small size the file names for itself. This source draws
 * the shapes onto a canvas at the size of the frame, and again whenever the
 * frame changes size, so they are never a small bitmap stretched large.
 */
export async function createSvgInput(
  url: string,
  label: string,
  release: () => void,
): Promise<PictureInput> {
  const image = new Image();
  image.src = url;
  await image.decode();

  const canvas = document.createElement('canvas');
  const context = canvas.getContext('2d');
  if (!context || image.naturalWidth === 0 || image.naturalHeight === 0) {
    release();
    throw new Error(`${label} could not be drawn.`);
  }
  let revision = 0;

  /** Draw the shapes at a pixel size, unless they are at that size already. */
  const draw = (width: number, height: number): void => {
    if (revision > 0 && width === canvas.width && height === canvas.height) {
      return;
    }
    // Setting a canvas's size also clears it.
    canvas.width = width;
    canvas.height = height;
    context.drawImage(image, 0, 0, width, height);
    revision += 1;
  };
  draw(image.naturalWidth, image.naturalHeight);

  return {
    kind: 'image',
    label,
    element: canvas,
    dynamic: false,
    get revision() {
      return revision;
    },
    get width() {
      return canvas.width;
    },
    get height() {
      return canvas.height;
    },
    update: (_seconds, frameWidth, frameHeight) => {
      // Large enough to cover the frame, which is the most either way of
      // fitting it can ask for, and no larger than the limit.
      const cover = Math.max(frameWidth / image.naturalWidth, frameHeight / image.naturalHeight);
      const limit = MAX_SIDE / Math.max(image.naturalWidth, image.naturalHeight);
      const scale = Math.min(cover, limit);
      draw(
        Math.max(1, Math.round(image.naturalWidth * scale)),
        Math.max(1, Math.round(image.naturalHeight * scale)),
      );
    },
    dispose: release,
  };
}
