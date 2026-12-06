import type { PieceCard } from './piece-card';
import { el } from '../../src/ui/dom';
import { createPieceCard } from './piece-card';
import { createPieceDialog } from './piece-dialog';
import { PIECE_GROUPS } from './pieces';
import { createPlayback } from './playback';

/**
 * How many pieces play at once. A browser keeps about sixteen WebGL
 * contexts; six leaves room for the detail's player and for other tabs,
 * and is more than a screen of the grid shows.
 */
const PLAYING_LIMIT = 6;

/** How much of a piece must be in view before it plays. */
const IN_VIEW = 0.25;

const main = document.getElementById('groups');
if (!main) {
  throw new Error('The gallery page has no #groups element.');
}

// Someone who has asked for less motion sees the posters until they open a piece.
const calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const playback = createPlayback(calm ? 0 : PLAYING_LIMIT);
const dialog = createPieceDialog((open) => {
  playback.hold(open);
});

const cards: PieceCard[] = [];
PIECE_GROUPS.forEach((group, index) => {
  const groupCards = group.pieces.map((piece) =>
    createPieceCard(piece, (chosen, file) => {
      dialog.open(chosen, file);
    }),
  );
  cards.push(...groupCards);
  // Each group is a section named by its heading, with its note and its grid.
  const headingId = `group-${String(index)}`;
  main.append(
    el('section', { class: 'gallery__group', attrs: { 'aria-labelledby': headingId } }, [
      el('h2', { class: 'label gallery__heading', text: group.title, attrs: { id: headingId } }),
      el('p', { class: 'gallery__note', text: group.note }),
      el(
        'ul',
        { class: 'gallery__grid' },
        groupCards.map((card) => card.element),
      ),
    ]),
  );
});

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
