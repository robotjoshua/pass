import type { FieldKind } from './fields';
import { fieldByKind, fieldByLabel } from './fields';
import { LAYER_MASK, MAIN_INPUT } from './layer';

/** One input of a node: a sampler uniform a wire can be plugged into. */
export interface InputSocket {
  /** The sampler uniform that reads this input. */
  readonly name: string;
  /** The name shown beside the socket. */
  readonly label: string;
  /** The kind of field the input reads, or null for a picture. */
  readonly field: FieldKind | null;
  /**
   * Whether the effect needs the field to do its work. An unwired field
   * still reads 0, so the effect runs, but the Info tab says what is missing.
   */
  readonly required: boolean;
}

/** The inputs and outputs a shader gives its node. */
export interface Sockets {
  readonly inputs: readonly InputSocket[];
  /** The names of the outputs, in order. There is always at least one. */
  readonly outputs: readonly string[];
}

/**
 * The kind of field an output carries, or null for a picture. An output
 * named after a field, as in `@outputs Image, Density`, carries that field.
 */
export function outputField(sockets: Sockets, output: number): FieldKind | null {
  return fieldByLabel(sockets.outputs[output] ?? '')?.kind ?? null;
}

/** The name of the second built-in input. */
export const SECOND_INPUT = 'uInputB';

/** The name of the built-in input that carries a depth map. */
export const DEPTH_INPUT = 'uDepth';

/** Samplers PASS declares itself. A shader cannot declare them again. */
const BUILT_IN_SAMPLERS: readonly string[] = [
  MAIN_INPUT,
  SECOND_INPUT,
  DEPTH_INPUT,
  'uFeedback',
  'uPyramid',
  'uPyramidDown',
  'uIterated',
  'uState',
  LAYER_MASK,
];

/**
 * The input a node hands on in place of one of its outputs when the node is
 * skipped or taken out: the input with the same name as the output, or the
 * main input when there is none. So a bypassed node with Image and Depth
 * outputs passes its picture on as the picture and its depth map as the
 * depth map. A field output hands on the node's input of the same kind of
 * field, or nothing, which reads as an empty field, when it has none: a
 * picture passed on as a density would be read as matter.
 */
export function passedInput(sockets: Sockets, output: number): string | null {
  const name = sockets.outputs[output];
  const field = outputField(sockets, output);
  if (field !== null) {
    return sockets.inputs.find((input) => input.field === field)?.name ?? null;
  }
  return sockets.inputs.find((input) => input.label === name)?.name ?? MAIN_INPUT;
}

/** A sampler a shader declares for itself: `uniform sampler2D uMask; // @ui label="Mask"`. */
const SAMPLER_LINE = /^\s*uniform\s+sampler2D\s+([A-Za-z_]\w*)\s*;\s*(?:\/\/(.*))?$/;

/** The label in a sampler's annotation. */
const LABEL = /@ui\b.*?\blabel=(?:"([^"]*)"|(\S+))/;

/** The field a sampler reads: `field="density"`. */
const FIELD = /@ui\b.*?\bfield=(?:"([^"]*)"|(\S+))/;

/** The flag that marks a field the effect cannot do without: `required`. */
const REQUIRED = /@ui\b.*?\brequired\b/;

/** The header tag that names a node's outputs: `@outputs Red, Green, Blue`. */
const OUTPUTS_TAG = /@outputs[ \t]+([^\n]+)/;

const BLOCK_COMMENT = /\/\*[\s\S]*?\*\//g;

/** The names of the samplers a shader declares for itself, in order. */
export function parseSamplers(source: string): InputSocket[] {
  const samplers: InputSocket[] = [];
  // A declaration inside a block comment is not a real uniform. Lines may
  // end in CR LF, which the pattern's `$` would not match before.
  for (const line of source.replace(BLOCK_COMMENT, '').split(/\r?\n/)) {
    const [, name, comment = ''] = SAMPLER_LINE.exec(line) ?? [];
    if (name !== undefined && !BUILT_IN_SAMPLERS.includes(name)) {
      const [, quoted, bare] = LABEL.exec(comment) ?? [];
      const [, fieldQuoted, fieldBare] = FIELD.exec(comment) ?? [];
      // A field input is labelled with the field's name unless it says otherwise.
      const field = fieldByKind(fieldQuoted ?? fieldBare ?? '') ?? null;
      samplers.push({
        name,
        label: quoted ?? bare ?? field?.label ?? name,
        field: field?.kind ?? null,
        required: field !== null && REQUIRED.test(comment),
      });
    }
  }
  return samplers;
}

/**
 * Read a node's sockets from its shader. Every node has the main input, even
 * if its shader never reads it, because that is what the node's opacity and
 * blend mode mix over and what a bypassed node passes on. The second built-in
 * input and the depth input each become a socket when the shader mentions
 * them, each sampler the shader declares for itself becomes one more, and
 * every node ends with the Mask input, which the blend step reads and the
 * shader never does. An `@outputs` tag in the header names the outputs.
 */
export function parseSockets(source: string): Sockets {
  const inputs: InputSocket[] = [
    { name: MAIN_INPUT, label: 'Image', field: null, required: false },
  ];
  if (/\buInputB\b/.test(source)) {
    inputs.push({ name: SECOND_INPUT, label: 'B', field: null, required: false });
  }
  if (/\buDepth\b/.test(source)) {
    // The built-in depth input is a depth field like any other.
    inputs.push({ name: DEPTH_INPUT, label: 'Depth', field: 'depth', required: false });
  }
  inputs.push(...parseSamplers(source));
  // A picture, not a field, so a picture or a Mask field can be wired to it
  // and nothing is wired to it unasked.
  inputs.push({ name: LAYER_MASK, label: 'Mask', field: null, required: false });

  const outputs = (OUTPUTS_TAG.exec(source)?.[1] ?? '')
    .split(',')
    .map((name) => name.trim())
    .filter((name) => name !== '');
  return { inputs, outputs: outputs.length > 0 ? outputs : ['Image'] };
}
