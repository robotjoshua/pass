/**
 * One piece in the gallery. Its files sit in `gallery/public/pieces/` under
 * its id: the Player file PASS exports (`<id>.pass-player.json`), which the
 * gallery plays, and the stack file PASS saves (`<id>.pass.json`), which
 * Open in PASS loads into the studio.
 */
export interface Piece {
  readonly id: string;
  readonly title: string;
  /** One or two sentences on what the piece shows and how. */
  readonly note: string;
}

/** The pieces, in the order the gallery shows them. */
export const PIECES: readonly Piece[] = [
  {
    id: 'afterglow',
    title: 'Afterglow',
    note: 'Highlights spread through a pyramid of half-size blurs and are added back in linear light, then graded warm under fine grain.',
  },
  {
    id: 'broadcast',
    title: 'Broadcast',
    note: 'The colour channels drift apart, then a tube screen adds its curve, scanlines and phosphor mask.',
  },
  {
    id: 'press-proof',
    title: 'Press Proof',
    note: 'Four rotated screens of ink dots, cyan, magenta, yellow and black, rebuild the landscape as print.',
  },
  {
    id: 'haze',
    title: 'Haze',
    note: 'A depth map drives both effects: fog thickens with distance and focus falls away from a chosen plane.',
  },
  {
    id: 'low-bit',
    title: 'Low Bit',
    note: 'A colour field gradient reduced to two inks, with an 8 by 8 Bayer pattern standing in for every shade between them.',
  },
  {
    id: 'drift',
    title: 'Drift',
    note: 'Rings spread across the shapes, and a feedback buffer keeps a fading copy of every frame behind the next.',
  },
  {
    id: 'current',
    title: 'Current',
    note: 'Domain-warped noise moves through three colours like ink in water, its brightest streaks lifted by bloom.',
  },
  {
    id: 'crossing',
    title: 'Crossing',
    note: 'A timeline of two shots, joined by a dissolve that eats the first away in ragged patches behind a glowing edge.',
  },
];

/** Where a piece's Player file is, from the gallery's page. */
export function playerFileOf(piece: Piece): string {
  return `pieces/${piece.id}.pass-player.json`;
}

/** Where a piece's stack file is, from the gallery's page. */
export function stackFileOf(piece: Piece): string {
  return `pieces/${piece.id}.pass.json`;
}

/**
 * The studio with a piece's stack open in it. The studio sits in `studio/`
 * beside the gallery, and opens a stack its link names from the same site.
 */
export function studioLinkOf(piece: Piece): string {
  return `studio/?stack=${encodeURIComponent(`../${stackFileOf(piece)}`)}`;
}
