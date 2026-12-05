import { ChevronRight, X } from 'lucide';
import type { PlayerFile } from '../../player/src/pass-player';
import { el, icon, iconButton } from '../../src/ui/dom';
import type { LiveCanvas } from './live-canvas';
import { playOn } from './live-canvas';
import { layersOf } from './piece-layers';
import type { Piece } from './pieces';
import { playerFileOf, stackFileOf, studioLinkOf } from './pieces';

/** The detail of one piece: playing large, with its layers' shaders and its files. */
export interface PieceDialog {
  open(piece: Piece, file: PlayerFile): void;
}

/**
 * Make the dialog that shows a piece in detail. Nothing is hidden: each
 * layer's shader is listed exactly as the GPU runs it. `onToggle` is told
 * when it opens and closes, so the grid can stop playing behind it and give
 * its WebGL contexts to this one.
 */
export function createPieceDialog(onToggle: (open: boolean) => void): PieceDialog {
  const poster = el('img', { class: 'detail__poster', attrs: { alt: '' } });
  const stage = el('div', { class: 'detail__stage' }, [poster]);
  const title = el('h2', { class: 'dialog__title' });
  const note = el('p', { class: 'detail__note' });
  const layers = el('ul', { class: 'detail__layers' });
  const playerLink = el('a', { class: 'button detail__action', text: 'Player file' });
  const stackLink = el('a', { class: 'button detail__action', text: 'Stack file' });
  const studioLink = el('a', {
    class: 'button button--primary detail__action',
    text: 'Open in PASS',
  });
  const dialog = el(
    'dialog',
    { class: 'dialog detail', attrs: { 'aria-labelledby': 'detail-title' } },
    [
      stage,
      el('div', { class: 'detail__side' }, [
        el('header', { class: 'dialog__header' }, [
          title,
          iconButton({
            icon: X,
            label: 'Close',
            onClick: () => {
              dialog.close();
            },
          }),
        ]),
        el('div', { class: 'dialog__body detail__body' }, [
          note,
          el('section', { class: 'detail__section' }, [
            el('h3', { class: 'label', text: 'Layers' }),
            layers,
          ]),
        ]),
        el('div', { class: 'detail__actions' }, [playerLink, stackLink, studioLink]),
      ]),
    ],
  );
  title.id = 'detail-title';
  document.body.append(dialog);

  let live: LiveCanvas | null = null;
  dialog.addEventListener('close', () => {
    live?.dispose();
    live = null;
    onToggle(false);
  });
  // A click on the backdrop lands on the dialog itself, outside its two panes.
  dialog.addEventListener('click', (event) => {
    if (event.target === dialog) {
      dialog.close();
    }
  });

  /** A layer's row: its name, which unfolds the shader it runs. */
  const layerRow = (name: string, shader: string): HTMLLIElement =>
    el('li', {}, [
      el('details', { class: 'detail__layer' }, [
        el('summary', { class: 'detail__summary' }, [
          icon(ChevronRight, 'small'),
          el('span', { text: name }),
        ]),
        el('pre', { class: 'detail__shader' }, [el('code', { text: shader })]),
      ]),
    ]);

  return {
    open: (piece, file) => {
      title.textContent = piece.title;
      note.textContent = piece.note;
      layers.replaceChildren(...layersOf(file).map((layer) => layerRow(layer.name, layer.shader)));
      poster.src = file.poster ?? '';
      poster.hidden = file.poster === null;
      playerLink.href = playerFileOf(piece);
      playerLink.download = `${piece.id}.pass-player.json`;
      stackLink.href = stackFileOf(piece);
      stackLink.download = `${piece.id}.pass.json`;
      studioLink.href = studioLinkOf(piece);
      onToggle(true);
      dialog.showModal();
      live = playOn(stage, file);
    },
  };
}
