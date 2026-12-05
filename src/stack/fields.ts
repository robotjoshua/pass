/**
 * Fields: pictures that carry a quantity instead of a colour. A simulation
 * that moves ink can hand on where the ink is (Density) and how fast it moves
 * (Velocity), and a later layer can read them and act on them, the way the
 * effects after Parallax read the depth map it moved.
 *
 * A field travels down the stack like a depth map: a layer that reads a field
 * is wired to the nearest layer before it that writes one of the same kind.
 * Each kind has a contract, below, that says which channels hold what and in
 * what units, so a layer written today can read a field written by one
 * written later.
 *
 * Every field is a half-float picture like any other (see "Precision" in
 * the pass-glsl skill), so it can hold values below 0 and above 1, and an
 * unwired field input reads 0 in every channel, which each contract below
 * makes mean "nothing": no flow, no matter, ambient temperature.
 */

/** The kinds of field. The colour picture itself is not a field. */
export type FieldKind =
  | 'velocity'
  | 'density'
  | 'temperature'
  | 'pressure'
  | 'nutrients'
  | 'stress'
  | 'depth'
  | 'age'
  | 'mask'
  | 'energy'
  | 'memory';

/** How the field view draws a field so a person can read it. */
export type FieldView = 'picture' | 'amount' | 'signed' | 'vector' | 'heat';

/** One kind of field and its contract. */
export interface FieldInfo {
  readonly kind: FieldKind;
  /** The label of its sockets and outputs, and its name in the interface. */
  readonly label: string;
  /** Which channels hold what, in what units. */
  readonly contract: string;
  readonly view: FieldView;
  /** The value the field view draws at full strength. */
  readonly scale: number;
}

export const FIELDS: readonly FieldInfo[] = [
  {
    kind: 'velocity',
    label: 'Velocity',
    contract:
      'Red and green are how fast things move across and up the frame, in frame heights a second. 0 is still.',
    view: 'vector',
    scale: 0.5,
  },
  {
    kind: 'density',
    label: 'Density',
    contract:
      'Red is how much matter or how many living things are here: 0 none, 1 full, more where it piles up.',
    view: 'amount',
    scale: 1,
  },
  {
    kind: 'temperature',
    label: 'Temperature',
    contract:
      'Red is temperature on a scale where 0 is the room, 0.25 melts, 0.5 boils and 0.75 ionises. Below 0 is colder than the room.',
    view: 'heat',
    scale: 1,
  },
  {
    kind: 'pressure',
    label: 'Pressure',
    contract: 'Red is pressure above (positive) or below (negative) the surrounding air.',
    view: 'signed',
    scale: 1,
  },
  {
    kind: 'nutrients',
    label: 'Nutrients',
    contract: 'Red is food left to eat: 1 untouched, 0 used up.',
    view: 'amount',
    scale: 1,
  },
  {
    kind: 'stress',
    label: 'Stress',
    contract: 'Red is strain on a material: 0 at rest, 1 where it breaks.',
    view: 'heat',
    scale: 1,
  },
  {
    kind: 'depth',
    label: 'Depth',
    contract: 'Red is distance from the camera: 0 nearest, 1 farthest.',
    view: 'amount',
    scale: 1,
  },
  {
    kind: 'age',
    label: 'Age',
    contract: 'Red is how long the matter here has existed, in seconds. 0 is new or empty.',
    view: 'amount',
    scale: 30,
  },
  {
    kind: 'mask',
    label: 'Mask',
    contract: 'Red is how much of an effect applies here: 0 none, 1 all of it.',
    view: 'amount',
    scale: 1,
  },
  {
    kind: 'energy',
    label: 'Energy',
    contract: 'Red is activity or excitation: 0 at rest, 1 strongly excited, more in a burst.',
    view: 'heat',
    scale: 1,
  },
  {
    kind: 'memory',
    label: 'Memory',
    contract:
      'Red, green and blue are a remembered picture; alpha is how strongly it is remembered, 0 forgotten to 1 vivid.',
    view: 'picture',
    scale: 1,
  },
];

/** A field kind by its label, as an output's name or a socket's label. */
export function fieldByLabel(label: string): FieldInfo | undefined {
  return FIELDS.find((field) => field.label === label);
}

/** A field kind by its id, as a sampler's `field` annotation names it. */
export function fieldByKind(kind: string): FieldInfo | undefined {
  return FIELDS.find((field) => field.kind === kind);
}

/**
 * Whether a wire from an output of one kind may plug into an input of
 * another. A picture fits anywhere, and any field can be looked at as a
 * picture, but one field cannot stand in for another: a velocity read as a
 * temperature would mean nothing. `null` is a picture.
 */
export function fieldsFit(output: FieldKind | null, input: FieldKind | null): boolean {
  return output === null || input === null || output === input;
}
