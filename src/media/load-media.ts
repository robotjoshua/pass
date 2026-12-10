import type { MediaInput, PictureInput } from './media-input';
import { isModelFile, loadModelFromFiles, loadModelFromUrl } from './model-input';
import { createAnimatedInput, createFileSequence } from './sequence-input';
import { createSvgInput } from './svg-input';
import { countFrames } from './video-frames';

const SVG_TYPE = 'image/svg+xml';

/** The kinds of image file that can hold an animation. */
const ANIMATED_TYPES: readonly string[] = ['image/gif', 'image/webp', 'image/png'];

/**
 * Load what the user dropped or picked. One file is an image, an animation,
 * a video or a 3D model. Several images together are the frames of a
 * sequence, and a `.gltf` model comes with the files it keeps beside it.
 */
export async function loadMediaFromFiles(files: readonly File[]): Promise<MediaInput> {
  const [file] = files;
  if (!file) {
    throw new Error('No file was chosen.');
  }
  if (files.some(isModelFile)) {
    return loadModelFromFiles(files);
  }
  if (files.length > 1) {
    const images = files.filter((each) => each.type.startsWith('image/'));
    if (images.length < 2) {
      throw new Error('A sequence needs two or more image files.');
    }
    return createFileSequence(images);
  }
  if (ANIMATED_TYPES.includes(file.type)) {
    const animated = await createAnimatedInput(file);
    if (animated) {
      return animated;
    }
  }

  const url = URL.createObjectURL(file);
  const revoke = (): void => {
    URL.revokeObjectURL(url);
  };
  try {
    if (file.type.startsWith('video/')) {
      return await createVideoInput(url, file.name, revoke);
    }
    if (file.type === SVG_TYPE) {
      return await createSvgInput(url, file.name, revoke);
    }
    if (file.type.startsWith('image/')) {
      return await createImageInput(url, file.name, revoke);
    }
  } catch (error) {
    revoke();
    throw error;
  }

  revoke();
  throw new Error(`${file.name} is not an image, a video or a 3D model.`);
}

/**
 * Load a sample that ships with PASS, by its `url`: its path in `public/`,
 * which is also how saved stacks name it. It is fetched from under wherever
 * PASS is served, which need not be the site's root.
 */
export function loadSample(url: string, label: string): Promise<MediaInput> {
  const address = `${import.meta.env.BASE_URL}${url.replace(/^\//, '')}`;
  if (url.endsWith('.glb')) {
    return loadModelFromUrl(address, label);
  }
  return url.endsWith('.svg')
    ? createSvgInput(address, label, noop)
    : createImageInput(address, label, noop);
}

/** Ask for the webcam and start streaming it. Rejects if access is refused. */
export async function loadWebcam(): Promise<MediaInput> {
  const stream = await navigator.mediaDevices.getUserMedia({
    video: { width: { ideal: 1280 }, height: { ideal: 720 } },
    audio: false,
  });
  return createLiveInput(stream, 'webcam', 'Webcam');
}

/**
 * Ask the browser to share a screen, a window or a tab and start streaming
 * it. The browser shows its own picker, and rejects if the user closes it.
 */
export async function loadScreen(): Promise<MediaInput> {
  let stream: MediaStream;
  try {
    stream = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: false });
  } catch {
    // Closing the picker is the usual reason, and the browser's own wording
    // for it ("Permission denied") reads as a fault.
    throw new Error('No screen or window was shared.');
  }
  return createLiveInput(stream, 'screen', 'Screen');
}

/** Play a camera or screen stream through a video element the renderer can read. */
async function createLiveInput(
  stream: MediaStream,
  kind: 'webcam' | 'screen',
  label: string,
): Promise<PictureInput> {
  const stopTracks = (): void => {
    for (const track of stream.getTracks()) {
      track.stop();
    }
  };

  const video = createSilentVideo();
  video.srcObject = stream;
  try {
    await video.play();
  } catch (error) {
    stopTracks();
    throw error;
  }

  const frames = countFrames(video);
  return {
    kind,
    label,
    element: video,
    dynamic: true,
    get revision() {
      return frames.count;
    },
    get width() {
      return video.videoWidth;
    },
    get height() {
      return video.videoHeight;
    },
    dispose: () => {
      frames.stop();
      video.pause();
      video.srcObject = null;
      stopTracks();
    },
  };
}

async function createImageInput(
  url: string,
  label: string,
  release: () => void,
): Promise<PictureInput> {
  const image = new Image();
  image.src = url;
  // decode() resolves once the pixels are ready to upload, so the first frame
  // never shows a half-loaded picture.
  await image.decode();

  return {
    kind: 'image',
    label,
    element: image,
    dynamic: false,
    revision: 0,
    width: image.naturalWidth,
    height: image.naturalHeight,
    dispose: release,
  };
}

async function createVideoInput(
  url: string,
  label: string,
  release: () => void,
): Promise<PictureInput> {
  const video = createSilentVideo();
  video.loop = true;
  video.src = url;
  await video.play();

  const frames = countFrames(video);
  return {
    kind: 'video',
    label,
    element: video,
    dynamic: true,
    get revision() {
      return frames.count;
    },
    get width() {
      return video.videoWidth;
    },
    get height() {
      return video.videoHeight;
    },
    dispose: () => {
      frames.stop();
      video.pause();
      video.removeAttribute('src');
      video.load();
      release();
    },
  };
}

/** Browsers only allow video to start without a click when it is muted. */
function createSilentVideo(): HTMLVideoElement {
  const video = document.createElement('video');
  video.muted = true;
  video.playsInline = true;
  return video;
}

function noop(): void {
  // Nothing to release for media that PASS did not create a URL for.
}
