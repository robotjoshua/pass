/** The video formats to record in, best first. Browsers differ in which they offer. */
const VIDEO_TYPES = ['video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm'];

/**
 * How much data a second of recording may use. Grain, noise and fine dots do
 * not compress well, so the default rate would smear them.
 */
const BITS_PER_SECOND = 16_000_000;

/**
 * Save what a WebGL canvas shows as a PNG. `draw` renders a frame first: a
 * WebGL canvas forgets its picture once the browser has put it on the screen,
 * so the copy has to be taken in the same turn as the draw.
 */
export function captureFrame(canvas: HTMLCanvasElement, draw: () => void): Promise<Blob> {
  draw();
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) {
        resolve(blob);
      } else {
        reject(new Error('The frame could not be saved.'));
      }
    }, 'image/png');
  });
}

/** The format this browser records video in, or null if it cannot record. */
export function recordingType(): string | null {
  if (typeof MediaRecorder === 'undefined') {
    return null;
  }
  return VIDEO_TYPES.find((type) => MediaRecorder.isTypeSupported(type)) ?? null;
}

export interface RecordOptions {
  /** How long to record for. */
  readonly seconds: number;
  /** Aborting ends the recording early and keeps what there is. */
  readonly signal: AbortSignal;
  /** Called every frame with how far through the recording is, 0–1. */
  readonly onProgress: (fraction: number) => void;
}

/**
 * Record a canvas as it is drawn and return the video as a WebM file. The
 * canvas is recorded at its own pixel size, a frame each time it is drawn.
 */
export function recordCanvas(canvas: HTMLCanvasElement, options: RecordOptions): Promise<Blob> {
  const type = recordingType();
  if (type === null) {
    return Promise.reject(new Error('This browser cannot record video.'));
  }
  const stream = canvas.captureStream();
  const recorder = new MediaRecorder(stream, {
    mimeType: type,
    videoBitsPerSecond: BITS_PER_SECOND,
  });
  const chunks: Blob[] = [];
  recorder.addEventListener('dataavailable', (event) => {
    chunks.push(event.data);
  });

  return new Promise((resolve, reject) => {
    const release = (): void => {
      for (const track of stream.getTracks()) {
        track.stop();
      }
    };
    recorder.addEventListener('stop', () => {
      release();
      resolve(new Blob(chunks, { type: 'video/webm' }));
    });
    recorder.addEventListener('error', () => {
      release();
      reject(new Error('The recording failed.'));
    });
    recorder.start();

    const startedAt = performance.now();
    const tick = (now: number): void => {
      const fraction = Math.min(1, Math.max(0, (now - startedAt) / (options.seconds * 1000)));
      options.onProgress(fraction);
      if (fraction >= 1 || options.signal.aborted) {
        recorder.stop();
      } else {
        requestAnimationFrame(tick);
      }
    };
    requestAnimationFrame(tick);
  });
}
