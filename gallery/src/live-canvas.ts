import type { PassPlayer, PlayerFile } from '../../player/src/pass-player';
import { createPlayer } from '../../player/src/pass-player';
import { el } from '../../src/ui/dom';

/** A piece playing on a canvas of its own, laid over its poster. */
export interface LiveCanvas {
  /** Stop playing, give the WebGL context back and take the canvas away. */
  dispose(): void;
}

/** Wait until every picture a Player file names is decoded, so the first frames are not drawn without them. */
async function picturesReady(file: PlayerFile): Promise<void> {
  const urls = [file.media.a, file.media.b, file.media.depth, ...file.shots];
  await Promise.all(
    urls.map(async (url) => {
      if (url !== null) {
        const image = new Image();
        image.src = url;
        // A picture that cannot be decoded is drawn as black by the player too.
        await image.decode().catch(() => undefined);
      }
    }),
  );
}

/** The width of a piece's poster in pixels, or 0 if it has none or it cannot be decoded. */
async function posterWidth(file: PlayerFile): Promise<number> {
  if (file.poster === null) {
    return 0;
  }
  const image = new Image();
  image.src = file.poster;
  return image.decode().then(
    () => image.naturalWidth,
    () => 0,
  );
}

/**
 * Play a piece on a new canvas in `frame`, over its poster. A context once
 * given back cannot be had again from the same canvas, so each start makes
 * a canvas of its own. The canvas shows only once the player has had two
 * frames with its pictures in place, so starting never flashes black over
 * the poster. Returns null where the browser has no WebGL2, which leaves
 * the poster in place.
 */
export function playOn(frame: HTMLElement, file: PlayerFile): LiveCanvas | null {
  const canvas = el('canvas', { class: 'live-canvas', attrs: { 'aria-hidden': 'true' } });
  frame.append(canvas);
  let player: PassPlayer | null = null;
  try {
    player = createPlayer(canvas, file);
  } catch {
    canvas.remove();
    return null;
  }
  let disposed = false;
  void Promise.all([picturesReady(file), posterWidth(file)]).then(([, width]) => {
    // A simulation drawn smaller than it was made looks coarser and runs
    // differently, so a small card draws at the poster's width, which is
    // the preview's when the piece was exported, and is scaled down.
    player?.setMinimumWidth(width);
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        if (!disposed) {
          canvas.classList.add('live-canvas--shown');
        }
      });
    });
  });
  return {
    dispose: () => {
      disposed = true;
      player?.dispose();
      player = null;
      canvas.remove();
    },
  };
}
