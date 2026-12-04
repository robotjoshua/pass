import type { SequenceInput } from './media-input';

/** The frame rate a set of files plays at until the user changes it. */
const DEFAULT_FRAME_RATE = 24;

/** How long a frame shows when an animated image does not say, in seconds. */
const DEFAULT_FRAME_SECONDS = 0.1;

/** What both kinds of sequence need to put a frame on screen. */
interface FrameCanvas {
  readonly canvas: HTMLCanvasElement;
  readonly context: CanvasRenderingContext2D;
}

function createFrameCanvas(width: number, height: number): FrameCanvas {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d');
  if (!context) {
    throw new Error('This browser could not make a canvas for the frames.');
  }
  return { canvas, context };
}

/**
 * Play an animated GIF, WebP or PNG. Returns null if the file holds a single
 * picture, or if this browser cannot decode frames one at a time, so the
 * caller can load it as a still instead.
 *
 * An `<img>` plays an animation on screen, but WebGL only ever reads its
 * first frame. `ImageDecoder` gives each frame on request, with how long it
 * lasts, so the frame for any moment can be found and drawn.
 */
export async function createAnimatedInput(file: File): Promise<SequenceInput | null> {
  if (typeof ImageDecoder === 'undefined' || !(await ImageDecoder.isTypeSupported(file.type))) {
    return null;
  }
  const decoder = new ImageDecoder({ data: file.stream(), type: file.type });
  await decoder.tracks.ready;
  // The frame count is only final once the whole file has arrived.
  await decoder.completed;
  const track = decoder.tracks.selectedTrack;
  if (!track?.animated || track.frameCount < 2) {
    decoder.close();
    return null;
  }

  // Each frame says how long it lasts, but only once it has been decoded. One
  // pass over the file collects the moment each frame ends, so that later any
  // time can be turned into a frame number.
  const ends: number[] = [];
  let total = 0;
  let width = 0;
  let height = 0;
  for (let index = 0; index < track.frameCount; index += 1) {
    const { image } = await decoder.decode({ frameIndex: index });
    // A frame's duration is in millionths of a second.
    total += image.duration ? image.duration / 1e6 : DEFAULT_FRAME_SECONDS;
    ends.push(total);
    width = image.displayWidth;
    height = image.displayHeight;
    image.close();
  }

  const { canvas, context } = createFrameCanvas(width, height);
  let revision = 0;
  /** The frame on the canvas, and the one being decoded, if any. */
  let shown = -1;
  let pending = -1;
  let disposed = false;

  const show = (index: number): void => {
    if (index === shown || pending !== -1) {
      return;
    }
    pending = index;
    void decoder
      .decode({ frameIndex: index })
      .then(({ image }) => {
        if (!disposed) {
          context.clearRect(0, 0, width, height);
          context.drawImage(image, 0, 0);
          shown = index;
          revision += 1;
        }
        image.close();
      })
      .finally(() => {
        pending = -1;
      });
  };
  show(0);

  return {
    kind: 'sequence',
    label: file.name,
    element: canvas,
    dynamic: false,
    frameCount: track.frameCount,
    frameRate: null,
    setFrameRate: () => {
      // An animated image keeps the timing stored in its file.
    },
    get revision() {
      return revision;
    },
    width,
    height,
    update: (seconds) => {
      // Where this moment falls in the loop, then the first frame that has
      // not ended by then.
      const moment = seconds % total;
      const index = ends.findIndex((end) => moment < end);
      show(index === -1 ? 0 : index);
    },
    dispose: () => {
      disposed = true;
      decoder.close();
    },
  };
}

/**
 * Play a set of image files as frames, in the order of their names. Numbers
 * in the names are compared as numbers, so `frame9` comes before `frame10`.
 * Only the frame on screen is held in memory: each file is decoded when its
 * turn comes.
 */
export async function createFileSequence(files: readonly File[]): Promise<SequenceInput> {
  const frames = [...files].sort((first, second) =>
    first.name.localeCompare(second.name, undefined, { numeric: true, sensitivity: 'base' }),
  );
  const [firstFile] = frames;
  if (!firstFile) {
    throw new Error('A sequence needs at least one image.');
  }

  // The first frame sets the size of the picture. Later frames of another
  // size are stretched to it.
  const first = await createImageBitmap(firstFile);
  const { canvas, context } = createFrameCanvas(first.width, first.height);
  context.drawImage(first, 0, 0);
  first.close();

  let frameRate = DEFAULT_FRAME_RATE;
  let revision = 1;
  let shown = 0;
  let pending = -1;
  let disposed = false;

  const show = (index: number): void => {
    const file = frames[index];
    if (index === shown || pending !== -1 || !file) {
      return;
    }
    pending = index;
    void createImageBitmap(file)
      .then((bitmap) => {
        if (!disposed) {
          context.clearRect(0, 0, canvas.width, canvas.height);
          context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
          shown = index;
          revision += 1;
        }
        bitmap.close();
      })
      .catch(() => {
        // A file that is not a picture is skipped, and the frame before it
        // stays on screen.
      })
      .finally(() => {
        pending = -1;
      });
  };

  return {
    kind: 'sequence',
    label: firstFile.name,
    element: canvas,
    dynamic: false,
    frameCount: frames.length,
    get frameRate() {
      return frameRate;
    },
    setFrameRate: (framesPerSecond) => {
      frameRate = framesPerSecond;
    },
    get revision() {
      return revision;
    },
    width: canvas.width,
    height: canvas.height,
    update: (seconds) => {
      // Count frames from the start of time and wrap at the end, so the
      // sequence loops and a given moment always shows the same frame.
      show(Math.floor(seconds * frameRate) % frames.length);
    },
    dispose: () => {
      disposed = true;
    },
  };
}
