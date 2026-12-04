/** Global quality level. Shaders branch on it with `#if PASS_QUALITY == 1`. */
export type Quality = 'high' | 'low';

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
  | 'uOutput'
  | 'uParticleCount';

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

/** More points than this would stall most GPUs, so a larger number is capped. */
const MAX_PARTICLES = 1_000_000;

/**
 * The text PASS puts in front of every effect shader. Together with expanded
 * includes it is the only thing added to the author's source, and the
 * Compiled view shows it in full.
 */
function createPrelude(quality: Quality, particles: boolean): string {
  const shared = `#version 300 es
precision highp float;
#define PASS_QUALITY ${quality === 'high' ? 1 : 0}          // 1 = high, 0 = low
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
uniform int uIterations;        // iterate effects: how many draws come before the result`;
  const common = `
uniform vec2 uResolution;       // render target size in pixels
uniform float uTime;            // seconds since the stack started
uniform float uDelta;           // seconds since the frame before this one
uniform vec2 uMouse;            // pointer position, 0-1, origin bottom-left
uniform float uProgress;        // transition progress, 0-1
uniform int uOutput;            // which of the node's outputs is being drawn, from 0`;
  const ending = particles
    ? `
uniform int uParticleCount;     // how many points this pass draws
out vec4 vColor;                // the colour and opacity of this point
#line 1
`
    : `
in vec2 vUv;                    // 0-1 across the frame, origin bottom-left
out vec4 fragColor;             // the colour this pass writes
#line 1
`;
  return shared + (particles ? '' : frame) + common + ending;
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

  const lines = createPrelude(quality, particleCount !== null).split('\n');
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

  return { text: lines.join('\n'), addedLines, particleCount };
}
