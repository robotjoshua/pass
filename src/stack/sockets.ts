import { MAIN_INPUT } from './layer';

/** One input of a node: a sampler uniform a wire can be plugged into. */
export interface InputSocket {
  /** The sampler uniform that reads this input. */
  readonly name: string;
  /** The name shown beside the socket. */
  readonly label: string;
}

/** The inputs and outputs a shader gives its node. */
export interface Sockets {
  readonly inputs: readonly InputSocket[];
  /** The names of the outputs, in order. There is always at least one. */
  readonly outputs: readonly string[];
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
];

/**
 * The input a node hands on in place of one of its outputs when the node is
 * skipped or taken out: the input with the same name as the output, or the
 * main input when there is none. So a bypassed node with Image and Depth
 * outputs passes its picture on as the picture and its depth map as the
 * depth map.
 */
export function passedInput(sockets: Sockets, output: number): string {
  const name = sockets.outputs[output];
  return sockets.inputs.find((input) => input.label === name)?.name ?? MAIN_INPUT;
}

/** A sampler a shader declares for itself: `uniform sampler2D uMask; // @ui label="Mask"`. */
const SAMPLER_LINE = /^\s*uniform\s+sampler2D\s+([A-Za-z_]\w*)\s*;\s*(?:\/\/(.*))?$/;

/** The label in a sampler's annotation. */
const LABEL = /@ui\b.*?\blabel=(?:"([^"]*)"|(\S+))/;

/** The header tag that names a node's outputs: `@outputs Red, Green, Blue`. */
const OUTPUTS_TAG = /@outputs[ \t]+([^\n]+)/;

const BLOCK_COMMENT = /\/\*[\s\S]*?\*\//g;

/** The names of the samplers a shader declares for itself, in order. */
export function parseSamplers(source: string): InputSocket[] {
  const samplers: InputSocket[] = [];
  // A declaration inside a block comment is not a real uniform.
  for (const line of source.replace(BLOCK_COMMENT, '').split('\n')) {
    const [, name, comment = ''] = SAMPLER_LINE.exec(line) ?? [];
    if (name !== undefined && !BUILT_IN_SAMPLERS.includes(name)) {
      const [, quoted, bare] = LABEL.exec(comment) ?? [];
      samplers.push({ name, label: quoted ?? bare ?? name });
    }
  }
  return samplers;
}

/**
 * Read a node's sockets from its shader. Every node has the main input, even
 * if its shader never reads it, because that is what the node's opacity and
 * blend mode mix over and what a bypassed node passes on. The second built-in
 * input and the depth input each become a socket when the shader mentions
 * them, each sampler the shader declares for itself becomes one more, and an
 * `@outputs` tag in the header names the outputs.
 */
export function parseSockets(source: string): Sockets {
  const inputs: InputSocket[] = [{ name: MAIN_INPUT, label: 'Image' }];
  if (/\buInputB\b/.test(source)) {
    inputs.push({ name: SECOND_INPUT, label: 'B' });
  }
  if (/\buDepth\b/.test(source)) {
    inputs.push({ name: DEPTH_INPUT, label: 'Depth' });
  }
  inputs.push(...parseSamplers(source));

  const outputs = (OUTPUTS_TAG.exec(source)?.[1] ?? '')
    .split(',')
    .map((name) => name.trim())
    .filter((name) => name !== '');
  return { inputs, outputs: outputs.length > 0 ? outputs : ['Image'] };
}
