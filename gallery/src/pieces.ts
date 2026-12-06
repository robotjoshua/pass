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

/** A run of pieces the gallery shows under one heading. */
export interface PieceGroup {
  readonly title: string;
  /** One sentence on what the pieces in the group have in common. */
  readonly note: string;
  readonly pieces: readonly Piece[];
}

/** Effects that work on the picture frame by frame, keeping at most the last frame. */
const EFFECT_PIECES: readonly Piece[] = [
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

/**
 * The compositions PASS ships: pairs of layers built on the emergent
 * systems, where the second works on what the first makes.
 */
const SYSTEM_PIECES: readonly Piece[] = [
  {
    id: 'nutrient-cycle',
    title: 'Nutrient Cycle',
    note: 'Herds graze the picture and leave nutrients behind; a slime mould reads that field and threads its veins between the richest ground.',
  },
  {
    id: 'heat-over-the-network',
    title: 'Heat over the Network',
    note: "A slime mould's bright veins become burners; the air above them rises in plumes that schlieren optics make visible.",
  },
  {
    id: 'lensed-interference',
    title: 'Lensed Interference',
    note: 'A beam diffracts through four slits; a black hole and its companions lens the fringes into rings and arcs.',
  },
  {
    id: 'frost-under-water',
    title: 'Frost under Water',
    note: 'Frost ferns grow and crumble on the floor of a pool; the moving surface above lenses them and draws caustics across the crystals.',
  },
  {
    id: 'parasite-on-a-quasicrystal',
    title: 'Parasite on a Quasicrystal',
    note: 'The picture is laid as a Penrose mosaic; a parasite colonises the tile joints, the strongest edges it can find.',
  },
  {
    id: 'observed-slice',
    title: 'Observed Slice',
    note: 'A plaster cube morphs as a hyperplane sweeps through a tesseract; a camera films its own monitor, each screen a moment further back.',
  },
  {
    id: 'fossil-attractor',
    title: 'Fossil Attractor',
    note: 'The Lorenz attractor turns in silver strands; its motion is pressed into limestone as trackways that weather slowly.',
  },
  {
    id: 'weather-over-sand',
    title: 'Weather over Sand',
    note: 'The picture crumbles into heaps of sand; the heaps are terrain, and clouds form over them and cast their shadows.',
  },
  {
    id: 'sand-as-food',
    title: 'Sand as Food',
    note: "A ringing plate sorts sand into a Chladni figure; the sand's density, wired in as food, draws a slime mould along the nodal lines.",
  },
  {
    id: 'resonant-strata',
    title: 'Resonant Strata',
    note: 'Coupled oscillators ring out as engraved contours; each moment of them is laid down as a stratum that folds and compacts.',
  },
  {
    id: 'excavated-focus',
    title: 'Excavated Focus',
    note: "A dig cuts terraces through dust into the picture's past; its depth map sets a lens's focus, so the deep strata blur.",
  },
  {
    id: 'shattered-filings',
    title: 'Shattered Filings',
    note: 'Iron filings gather on a magnetised word; the frame cracks into shards, each holding a moment of the filings settling.',
  },
  {
    id: 'spectral-domains',
    title: 'Spectral Domains',
    note: 'Magnetic domains coarsen across the picture; crown glass splits the light at every domain wall into a faint true spectrum.',
  },
  {
    id: 'margins-remembered',
    title: 'Margins Remembered',
    note: 'Colonies of Life live in the empty space around the forms; what they do is remembered, then fades to sepia and paper.',
  },
  {
    id: 'remembered-tissue',
    title: 'Remembered Tissue',
    note: "Tissue grows from the picture's tones in spots and labyrinths; a memory of it holds the centre and lets the rest blur and fade.",
  },
  {
    id: 'sand-on-a-cracked-plate',
    title: 'Sand on a Cracked Plate',
    note: "Varnish crazes under load; the cracked picture's colours become sand that a ringing plate gathers into a figure.",
  },
];

/** The groups, in the order the gallery shows them. */
export const PIECE_GROUPS: readonly PieceGroup[] = [
  {
    title: 'Emergent systems',
    note: 'Simulations and kept frames in pairs, where the second layer works on what the first makes, as food, terrain, heat, depth or light.',
    pieces: SYSTEM_PIECES,
  },
  {
    title: 'Effects',
    note: 'Post-processing, generated pictures and a transition, each a chain of passes over the picture.',
    pieces: EFFECT_PIECES,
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
