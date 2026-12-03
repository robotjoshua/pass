import type { MediaInput } from './media-input';

/** Load an image or video the user dropped or picked. */
export async function loadMediaFromFile(file: File): Promise<MediaInput> {
  const url = URL.createObjectURL(file);
  const revoke = (): void => {
    URL.revokeObjectURL(url);
  };

  try {
    if (file.type.startsWith('video/')) {
      return await createVideoInput(url, file.name, revoke);
    }
    if (file.type.startsWith('image/')) {
      return await createImageInput(url, file.name, revoke);
    }
  } catch (error) {
    revoke();
    throw error;
  }

  revoke();
  throw new Error(`${file.name} is not an image or video.`);
}

/** Load an image that ships with PASS, such as a sample from `public/`. */
export function loadImageFromUrl(url: string, label: string): Promise<MediaInput> {
  return createImageInput(url, label, noop);
}

/** Ask for the webcam and start streaming it. Rejects if access is refused. */
export async function loadWebcam(): Promise<MediaInput> {
  const stream = await navigator.mediaDevices.getUserMedia({
    video: { width: { ideal: 1280 }, height: { ideal: 720 } },
    audio: false,
  });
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

  return {
    kind: 'webcam',
    label: 'Webcam',
    element: video,
    dynamic: true,
    get width() {
      return video.videoWidth;
    },
    get height() {
      return video.videoHeight;
    },
    dispose: () => {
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
): Promise<MediaInput> {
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
    width: image.naturalWidth,
    height: image.naturalHeight,
    dispose: release,
  };
}

async function createVideoInput(
  url: string,
  label: string,
  release: () => void,
): Promise<MediaInput> {
  const video = createSilentVideo();
  video.loop = true;
  video.src = url;
  await video.play();

  return {
    kind: 'video',
    label,
    element: video,
    dynamic: true,
    get width() {
      return video.videoWidth;
    },
    get height() {
      return video.videoHeight;
    },
    dispose: () => {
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
