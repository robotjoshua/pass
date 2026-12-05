import type { PlayerFile } from '../../player/src/pass-player';
import { fetchPlayerFile } from '../../player/src/pass-player';
import { el } from '../../src/ui/dom';
import type { LiveCanvas } from './live-canvas';
import { playOn } from './live-canvas';
import { layersOf } from './piece-layers';
import type { Piece } from './pieces';
import { playerFileOf } from './pieces';
import type { Playable } from './playback';

/** A piece in the grid: its poster, playing while the gallery lets it. */
export interface PieceCard extends Playable {
  readonly element: HTMLLIElement;
}

/** How the layers of a piece are listed under its title. */
const LAYER_SEPARATOR = ' · ';

/**
 * Make a piece's card. It loads the piece's Player file at once, for the
 * poster and the names of the layers, but plays only when started.
 * Choosing it calls `onOpen` with the file.
 */
export function createPieceCard(
  piece: Piece,
  onOpen: (piece: Piece, file: PlayerFile) => void,
): PieceCard {
  const poster = el('img', { class: 'piece__poster', attrs: { alt: '' } });
  const frame = el('div', { class: 'piece__frame' }, [poster]);
  const layers = el('span', { class: 'piece__layers', text: ' ' });
  const open = el(
    'button',
    { class: 'piece__open', attrs: { type: 'button', 'aria-haspopup': 'dialog', disabled: '' } },
    [frame, el('span', { class: 'piece__title', text: piece.title }), layers],
  );
  const element = el('li', { class: 'piece' }, [open]);

  let file: PlayerFile | null = null;
  let live: LiveCanvas | null = null;
  // Whether the gallery wants the piece playing, which may be before its file has arrived.
  let wanted = false;

  const start = (): void => {
    wanted = true;
    if (file && !live) {
      live = playOn(frame, file);
    }
  };

  open.addEventListener('click', () => {
    if (file) {
      onOpen(piece, file);
    }
  });

  fetchPlayerFile(playerFileOf(piece)).then(
    (loaded) => {
      file = loaded;
      if (loaded.poster !== null) {
        poster.src = loaded.poster;
      }
      layers.textContent = layersOf(loaded)
        .map((layer) => layer.name)
        .join(LAYER_SEPARATOR);
      open.disabled = false;
      if (wanted) {
        start();
      }
    },
    () => {
      layers.textContent = 'This piece could not be loaded.';
    },
  );

  return {
    element,
    start,
    stop: () => {
      wanted = false;
      live?.dispose();
      live = null;
    },
  };
}
