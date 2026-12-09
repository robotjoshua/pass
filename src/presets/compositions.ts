import { SAMPLES } from '../media/samples';
import { DEFAULT_TEXT } from '../media/text-input';
import type { Composition } from './composition-stack';
import type { SavedInputs } from './saved-inputs';
import { STARTING_INPUTS } from './saved-inputs';

// The stills the Compositions dialog shows are the pictures in
// `docs/compositions.md`, drawn by the validation suite from the
// composition as it opens.
const STILL_FOLDER = '../../docs/screenshots/compositions';
const stills = import.meta.glob<string>('../../docs/screenshots/compositions/*.webp', {
  query: '?url',
  import: 'default',
  eager: true,
});

/** The still of a composition, as a URL, or null before one has been drawn. */
export function compositionStill(composition: Composition): string | null {
  return stills[`${STILL_FOLDER}/${composition.id}.webp`] ?? null;
}

/** Inputs with one of PASS's samples, by its label, in input A. */
function sampleInA(label: string): SavedInputs {
  const sample = SAMPLES.find((each) => each.label === label);
  if (!sample) {
    throw new Error(`PASS has no sample called ${label}.`);
  }
  return {
    ...STARTING_INPUTS,
    slots: {
      ...STARTING_INPUTS.slots,
      a: { ...STARTING_INPUTS.slots.a, source: { kind: 'sample', sample } },
    },
  };
}

/** Inputs with a line of text in input A or B, in PASS's own face. */
function textIn(slot: 'a' | 'b', text: string): SavedInputs {
  return {
    ...STARTING_INPUTS,
    slots: {
      ...STARTING_INPUTS.slots,
      [slot]: {
        ...STARTING_INPUTS.slots[slot],
        source: { kind: 'text', settings: { ...DEFAULT_TEXT, text }, font: null },
      },
    },
  };
}

/**
 * The compositions that ship with PASS. Each is a few library effects
 * art-directed to act on each other: a layer reads what one before it
 * computed (a field, its picture as food or terrain, its motion as history).
 */
export const COMPOSITIONS: readonly Composition[] = [
  {
    id: 'nutrient-cycle',
    name: 'Nutrient Cycle',
    description:
      'Herds graze the picture and leave nutrients behind; a slime mould reads that field and threads its veins between the richest ground.',
    inputs: sampleInA('Landscape'),
    layers: [{ effect: 'pixel-ecology' }, { effect: 'mycelium-intelligence' }],
  },
  {
    id: 'heat-over-the-network',
    name: 'Heat over the Network',
    description:
      "A slime mould's bright veins become burners; the air above them rises in plumes that the schlieren optics make visible.",
    inputs: sampleInA('Landscape'),
    layers: [
      { effect: 'mycelium-intelligence', preset: 'Minimal' },
      { effect: 'invisible-atmosphere' },
    ],
  },
  {
    id: 'sand-as-food',
    name: 'Sand as Food',
    description:
      "A ringing plate sorts sand into a Chladni figure; the sand's density, wired in as food, draws a slime mould along the nodal lines.",
    inputs: sampleInA('Landscape'),
    layers: [
      { effect: 'acoustic-matter', preset: 'Minimal' },
      {
        effect: 'mycelium-intelligence',
        preset: 'Experimental',
        wires: { uInput: { layer: 0, output: 'Density' } },
      },
    ],
  },
  {
    id: 'excavated-focus',
    name: 'Excavated Focus',
    description:
      "A dig cuts terraces through dust into the picture's past; the dig's depth map, handed on, sets a lens's focus, so the deep strata blur.",
    inputs: sampleInA('Landscape'),
    layers: [{ effect: 'digital-archaeology' }, { effect: 'focus-blur', preset: 'Portrait lens' }],
  },
  {
    id: 'lensed-interference',
    name: 'Lensed Interference',
    description:
      'A beam diffracts through four slits; a black hole and its companions lens the fringes into rings and arcs.',
    inputs: sampleInA('Landscape'),
    layers: [
      { effect: 'quantum-interference', preset: 'Complex' },
      { effect: 'gravitational-canvas' },
    ],
  },
  {
    id: 'fossil-attractor',
    name: 'Fossil Attractor',
    description:
      'The Lorenz attractor turns in silver strands; its motion is pressed into limestone as trackways that weather slowly.',
    inputs: sampleInA('Landscape'),
    layers: [{ effect: 'attractor-engine' }, { effect: 'temporal-fossils' }],
  },
  {
    id: 'shattered-filings',
    name: 'Shattered Filings',
    description:
      'Iron filings gather on a magnetised word; the frame cracks into shards, each holding a moment of the filings settling.',
    inputs: textIn('a', 'FIELD'),
    layers: [{ effect: 'magnetic-typography' }, { effect: 'chronological-fracture' }],
  },
  {
    id: 'spectral-domains',
    name: 'Spectral Domains',
    description:
      'Magnetic domains coarsen across the picture; crown glass splits the light at every domain wall into a faint true spectrum.',
    inputs: sampleInA('Shapes'),
    layers: [{ effect: 'phase-transition' }, { effect: 'spectral-anatomy', preset: 'Minimal' }],
  },
  {
    id: 'frost-under-water',
    name: 'Frost under Water',
    description:
      'Frost ferns grow and crumble on the floor of a pool; the moving surface above lenses them and draws caustics across the crystals.',
    inputs: sampleInA('Landscape'),
    layers: [{ effect: 'entropy-garden' }, { effect: 'photonic-fluid' }],
  },
  {
    id: 'margins-remembered',
    name: 'Margins Remembered',
    description:
      'Colonies of Life live in the empty space around the forms; what they do is remembered, then fades to sepia and paper.',
    inputs: sampleInA('Shapes'),
    layers: [{ effect: 'negative-life', preset: 'Complex' }, { effect: 'memory-decay' }],
  },
  {
    id: 'resonant-strata',
    name: 'Resonant Strata',
    description:
      'Coupled oscillators ring out as engraved contours; each moment of them is laid down as a stratum that folds and compacts.',
    inputs: sampleInA('Landscape'),
    layers: [
      { effect: 'visual-resonance', preset: 'Experimental' },
      { effect: 'digital-sediment' },
    ],
  },
  {
    id: 'sand-on-a-cracked-plate',
    name: 'Sand on a Cracked Plate',
    description:
      "Varnish crazes under load; the cracked picture's colours become sand that a ringing plate gathers into a figure.",
    inputs: sampleInA('Landscape'),
    layers: [{ effect: 'structural-fatigue' }, { effect: 'acoustic-matter' }],
  },
  {
    id: 'weather-over-sand',
    name: 'Weather over Sand',
    description:
      'The picture crumbles into heaps of sand; the heaps are terrain, and clouds form over them and cast their shadows.',
    inputs: sampleInA('Landscape'),
    layers: [{ effect: 'granular-world' }, { effect: 'synthetic-weather' }],
  },
  {
    id: 'observed-slice',
    name: 'Observed Slice',
    description:
      'A plaster cube morphs as a hyperplane sweeps through a tesseract; a camera films its own monitor, each screen a moment further back.',
    inputs: sampleInA('Landscape'),
    layers: [
      { effect: 'dimensional-slicing' },
      { effect: 'recursive-observer', preset: 'Minimal' },
    ],
  },
  {
    id: 'parasite-on-a-quasicrystal',
    name: 'Parasite on a Quasicrystal',
    description:
      'The picture is laid as a Penrose mosaic; a parasite colonises the tile joints, which are the strongest edges it can find.',
    inputs: sampleInA('Landscape'),
    layers: [{ effect: 'aperiodic-reality' }, { effect: 'optical-parasite' }],
  },
  {
    id: 'remembered-tissue',
    name: 'Remembered Tissue',
    description:
      "Tissue grows from the picture's tones in spots and labyrinths; a memory of it holds the centre and lets the rest blur and fade.",
    inputs: sampleInA('Shapes'),
    layers: [{ effect: 'cellular-metamorphosis' }, { effect: 'memory-decay' }],
  },
  {
    id: 'negative-type',
    name: 'Negative Type',
    description:
      'A plotter drawing of a city is drawn again with ink and paper swapped and shown only through a word in input B, so the lettering reads as a negative cut into it.',
    inputs: textIn('b', 'PASS'),
    layers: [
      { effect: 'hidden-line' },
      {
        effect: 'hidden-line',
        values: { uHiddenLineInk: '#f2f0eb', uHiddenLinePaper: '#0c0c0d' },
        // Levels close together give the letters a clean edge.
        mask: { low: 0.45, high: 0.55 },
        wires: { uLayerMask: { media: 'b' } },
      },
    ],
  },
];
