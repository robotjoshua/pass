/**
 * Global quality level. Shaders branch on it with `#if PASS_QUALITY == 1`,
 * which is true at every level but Low, and, where four steps mean
 * something, with `PASS_LEVEL`: 0 Low, 1 Medium, 2 High, 3 Ultra.
 */
export type Quality = 'low' | 'medium' | 'high' | 'ultra';

/** The four levels, cheapest first, as the top bar lists them. */
export const QUALITIES: readonly Quality[] = ['low', 'medium', 'high', 'ultra'];

/** A level's number for `PASS_LEVEL`: 0 Low to 3 Ultra. */
export function qualityLevel(quality: Quality): number {
  return QUALITIES.indexOf(quality);
}

/** The uniforms PASS declares and fills in for every effect. */
export type BuiltinUniform =
  | 'uInput'
  | 'uInputB'
  | 'uDepth'
  | 'uFeedback'
  | 'uPyramid'
  | 'uPyramidDown'
  | 'uStage'
  | 'uLevel'
  | 'uIterated'
  | 'uIteration'
  | 'uIterations'
  | 'uResolution'
  | 'uTime'
  | 'uDelta'
  | 'uMouse'
  | 'uProgress'
  | 'uSound'
  | 'uOutput'
  | 'uParticleCount'
  | 'uState'
  | 'uState2'
  | 'uStep'
  | 'uHistory'
  | 'uHistoryHead'
  | 'uHistoryFrames';

/** A shader with everything PASS adds to it, ready for the GPU. */
export interface AssembledSource {
  /** The exact text sent to the GPU. */
  readonly text: string;
  /**
   * The lines of `text` that PASS added, counted from 1: the prelude and the
   * contents of any `#include`. Every other line is the author's, untouched.
   */
  readonly addedLines: readonly number[];
  /**
   * How many points to draw if this is a particle effect, a vertex shader
   * that places points, or null for an ordinary full-frame fragment shader.
   */
  readonly particleCount: number | null;
  /** Whether the shader keeps state between frames, from a `@simulate` tag. */
  readonly simulates: boolean;
  /**
   * Whether a simulation keeps a second state as well, because the shader
   * reads `uState2`. Its step draws then write two pictures at once.
   */
  readonly secondState: boolean;
}

// The shared GLSL helpers in `src/shaders/common/`, by file name. Vite inlines
// each file's text at build time.
const commonFiles = new Map(
  Object.entries(
    import.meta.glob<string>('../shaders/common/*.glsl', {
      query: '?raw',
      import: 'default',
      eager: true,
    }),
  ).map(([path, text]) => [path.split('/').at(-1) ?? path, text]),
);

/** An include line: `#include "noise.glsl"`. Captures the file name. */
const INCLUDE_LINE = /^\s*#include\s+"([\w.-]+)"\s*$/;

/** The header tag that marks a particle effect and says how many points it draws. */
const PARTICLES_TAG = /@particles\s+(\d+)/;

/** The header tag that makes an effect a simulation; see `readShaderTraits`. */
const SIMULATE_MARK = /@simulate[ \t]+\d/;

/** More points than this would stall most GPUs, so a larger number is capped. */
const MAX_PARTICLES = 1_000_000;

/**
 * The text PASS puts in front of every effect shader. Together with expanded
 * includes it is the only thing added to the author's source, and the
 * Compiled view shows it in full.
 */
function createPrelude(
  quality: Quality,
  particles: boolean,
  simulates: boolean,
  secondState: boolean,
): string {
  const shared = `#version 300 es
precision highp float;
#define PASS_QUALITY ${quality === 'low' ? 0 : 1}          // 0 = low, 1 = medium, high or ultra
#define PASS_LEVEL ${qualityLevel(quality)}            // 0 = low, 1 = medium, 2 = high, 3 = ultra
uniform sampler2D uInput;       // the picture wired to the node's Image input
uniform sampler2D uInputB;      // the picture wired to its B input, for transitions
uniform sampler2D uDepth;       // the depth map wired to its Depth input: 0 nearest, 1 farthest`;
  const frame = `
uniform sampler2D uFeedback;    // this pass's own output from the last frame
uniform sampler2D uPyramid;     // pyramid effects: the picture from the draw before this one
uniform sampler2D uPyramidDown; // pyramid effects: what this level held on the way down
uniform int uStage;             // pyramid effects: 1 going down, 2 coming back up, 0 the full-size draw
uniform int uLevel;             // pyramid effects: how many times the frame has been halved, from 0
uniform sampler2D uIterated;    // iterate effects: the picture the draw before this one made
uniform int uIteration;         // iterate effects: which draw this is, from 0, and uIterations for the result
uniform int uIterations;        // iterate effects: how many draws come before the result
uniform highp sampler2DArray uHistory; // history effects: the Image input's past frames, one a layer
uniform int uHistoryHead;       // history effects: the layer that holds this frame's picture
uniform int uHistoryFrames;     // history effects: how many layers hold a picture so far`;
  const state = simulates
    ? particles
      ? `
uniform int uStep;              // simulations: which step this draw is, from 0, or -1 to draw the points
in vec4 aState;                 // simulations: this point's state after the last step
out vec4 vState;                // simulations: this point's next state, written in a step draw`
      : `
uniform sampler2D uState;       // simulations: the state after the last step, at the state's own size
uniform sampler2D uState2;      // simulations: the second state, for a shader that keeps two
uniform int uStep;              // simulations: which step this draw is, from 0, or -1 for the picture`
    : '';
  const common = `
uniform vec2 uResolution;       // render target size in pixels
uniform float uTime;            // seconds since the stack started
uniform float uDelta;           // seconds since the frame before this one
uniform vec2 uMouse;            // pointer position, 0-1, origin bottom-left
uniform float uProgress;        // transition progress, 0-1
uniform vec4 uSound;            // the sound input: level, bass, mid and treble, 0-1, all 0 without one
uniform int uOutput;            // which of the node's outputs is being drawn, from 0`;
  const ending = particles
    ? `
uniform int uParticleCount;     // how many points this pass draws
out vec4 vColor;                // the colour and opacity of this point
#line 1
`
    : secondState
      ? `
in vec2 vUv;                    // 0-1 across the frame, origin bottom-left
layout(location = 0) out vec4 fragColor;  // the colour this pass writes, or the next state in a step
layout(location = 1) out vec4 fragState2; // simulations: the next second state, in a step
#line 1
`
      : `
in vec2 vUv;                    // 0-1 across the frame, origin bottom-left
out vec4 fragColor;             // the colour this pass writes, or the next state in a step
#line 1
`;
  return shared + (particles ? '' : frame) + state + common + ending;
}

/**
 * Build the exact shader text sent to the GPU from the author's source.
 *
 * PASS never rewrites that source. It puts the prelude in front, and replaces
 * each `#include "file.glsl"` line with the file's contents. `#line`
 * directives around both keep the compiler's line numbers equal to the
 * editor's, so an error is reported on the line the author sees.
 */
export function assembleSource(source: string, quality: Quality): AssembledSource {
  const count = PARTICLES_TAG.exec(source)?.[1];
  const particleCount =
    count === undefined ? null : Math.min(MAX_PARTICLES, Math.max(1, Number(count)));

  const simulates = SIMULATE_MARK.test(source);
  const secondState = simulates && particleCount === null && /\buState2\b/.test(source);
  const lines = createPrelude(quality, particleCount !== null, simulates, secondState).split('\n');
  // The prelude ends with a line break, which leaves an empty last entry.
  lines.pop();
  const addedLines = lines.map((_, index) => index + 1);

  let includes = 0;
  source.split('\n').forEach((line, index) => {
    const included = commonFiles.get(INCLUDE_LINE.exec(line)?.[1] ?? '');
    if (included === undefined) {
      lines.push(line);
      return;
    }
    includes += 1;
    const first = lines.length + 1;
    lines.push(
      // The second number names the source: 0 is the author's file and each
      // include gets the next number, so errors inside one can be told apart.
      `#line 1 ${includes}`,
      ...included.trimEnd().split('\n'),
      // Back to the author's file, at the line after the include.
      `#line ${index + 2} 0`,
    );
    for (let added = first; added <= lines.length; added += 1) {
      addedLines.push(added);
    }
  });

  return { text: lines.join('\n'), addedLines, particleCount, simulates, secondState };
}
