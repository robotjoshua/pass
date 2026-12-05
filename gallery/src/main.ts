import type { PieceCard } from './piece-card';
import { createPieceCard } from './piece-card';
import { createPieceDialog } from './piece-dialog';
import { PIECES } from './pieces';
import { createPlayback } from './playback';

/**
 * How many pieces play at once. A browser keeps about sixteen WebGL
 * contexts; six leaves room for the detail's player and for other tabs,
 * and is more than a screen of the grid shows.
 */
const PLAYING_LIMIT = 6;

/** How much of a piece must be in view before it plays. */
const IN_VIEW = 0.25;

const grid = document.getElementById('pieces');
if (!grid) {
  throw new Error('The gallery page has no #pieces list.');
}

// Someone who has asked for less motion sees the posters until they open a piece.
const calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const playback = createPlayback(calm ? 0 : PLAYING_LIMIT);
const dialog = createPieceDialog((open) => {
  playback.hold(open);
});

const cards = PIECES.map((piece) =>
  createPieceCard(piece, (chosen, file) => {
    dialog.open(chosen, file);
  }),
);
grid.append(...cards.map((card) => card.element));

const byElement = new Map<Element, PieceCard>(cards.map((card) => [card.element, card]));
const observer = new IntersectionObserver(
  (entries) => {
    for (const entry of entries) {
      const card = byElement.get(entry.target);
      if (card) {
        if (entry.isIntersecting) {
          playback.show(card);
        } else {
          playback.hide(card);
        }
      }
    }
  },
  { threshold: IN_VIEW },
);
for (const card of cards) {
  observer.observe(card.element);
}
