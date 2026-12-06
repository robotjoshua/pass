import { createPassPlayer } from 'virtual:pass-runtime';
import type { InputName, PassPlayer, PictureElement, PlayerFile } from './types';

const INPUTS: readonly InputName[] = ['a', 'b', 'depth'];

/**
 * Play a Player file on a canvas until `dispose()` is called. The canvas is
 * drawn at its size on the page times the display's pixel ratio, so it stays
 * sharp, or wider if `setMinimumWidth` asks, and the stack's own pictures
 * are shown until you give it others.
 * Throws if the browser has no WebGL2.
 */
export function createPlayer(canvas: HTMLCanvasElement, file: PlayerFile): PassPlayer {
  const runtime = createPassPlayer(canvas, file.stack);
  let disposed = false;
  /** The inputs and shots given a picture from outside, which the file's own must not replace. */
  const replaced = new Set<string>();

  /**
   * How many of the file's pictures are still on their way. The clock starts
   * once none are, so a simulation that starts from the picture sees it on
   * its first step rather than an empty input. A picture that fails counts
   * as come.
   */
  let waiting = 0;
  /** Load one of the file's pictures and hand it over, unless it has been replaced by then. */
  const load = (url: string, place: string, use: (image: HTMLImageElement) => void): void => {
    waiting += 1;
    const image = new Image();
    image.addEventListener('load', () => {
      if (!disposed && !replaced.has(place)) {
        use(image);
      }
      waiting -= 1;
    });
    image.addEventListener('error', () => {
      waiting -= 1;
    });
    image.src = url;
  };
  for (const name of INPUTS) {
    const url = file.media[name];
    if (url) {
      load(url, name, (image) => {
        runtime.setInput(name, image);
      });
    }
  }
  file.shots.forEach((url, index) => {
    if (url) {
      load(url, `shot ${index}`, (image) => {
        runtime.setShot(index, image);
      });
    }
  });

  let startedAt: number | null = null;
  /** The fewest pixels wide to draw, from `setMinimumWidth`. */
  let minimumWidth = 0;
  const draw = (now: number): void => {
    if (startedAt === null && waiting > 0) {
      frame = requestAnimationFrame(draw);
      return;
    }
    startedAt ??= now;
    const scale = window.devicePixelRatio;
    const shown = Math.max(1, Math.round(canvas.clientWidth * scale));
    // Below the minimum, the frame grows to it and keeps the canvas's shape.
    const width = Math.max(shown, minimumWidth);
    runtime.resize(width, Math.max(1, Math.round((canvas.clientHeight * scale * width) / shown)));
    runtime.render((now - startedAt) / 1000);
    frame = requestAnimationFrame(draw);
  };
  let frame = requestAnimationFrame(draw);

  return {
    set: (key, value) => {
      runtime.set(key, value);
    },
    setInput: (name, element: PictureElement) => {
      replaced.add(name);
      runtime.setInput(name, element);
    },
    setShot: (index, element) => {
      replaced.add(`shot ${index}`);
      runtime.setShot(index, element);
    },
    setProgress: (value) => {
      runtime.setProgress(value);
    },
    play: () => {
      runtime.play();
    },
    pause: () => {
      runtime.pause();
    },
    seek: (seconds) => {
      runtime.seek(seconds);
    },
    get currentTime() {
      return runtime.time;
    },
    get duration() {
      return runtime.duration;
    },
    setAudio: (source) => {
      runtime.setAudio(source);
    },
    setMinimumWidth: (pixels) => {
      minimumWidth = Math.max(0, Math.round(pixels));
    },
    dispose: () => {
      disposed = true;
      cancelAnimationFrame(frame);
      runtime.dispose();
    },
  };
}
