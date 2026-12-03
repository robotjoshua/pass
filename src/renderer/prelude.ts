/** Global quality level. Shaders branch on it with `#if PASS_QUALITY == 1`. */
export type Quality = 'high' | 'low';

/** The uniforms PASS declares and fills in for every effect. */
export type BuiltinUniform =
  'uInput' | 'uInputB' | 'uFeedback' | 'uResolution' | 'uTime' | 'uMouse' | 'uProgress';

/**
 * The text PASS puts in front of every effect shader. It is the only thing
 * added to the author's source, and the Compiled view shows it in full.
 */
export function createPrelude(quality: Quality): string {
  return `#version 300 es
precision highp float;
#define PASS_QUALITY ${quality === 'high' ? 1 : 0}          // 1 = high, 0 = low
uniform sampler2D uInput;       // output of the previous pass
uniform sampler2D uInputB;      // second media input, for transitions
uniform sampler2D uFeedback;    // this pass's own output from the last frame
uniform vec2 uResolution;       // render target size in pixels
uniform float uTime;            // seconds since the stack started
uniform vec2 uMouse;            // pointer position, 0-1, origin bottom-left
uniform float uProgress;        // transition progress, 0-1
in vec2 vUv;                    // 0-1 across the frame, origin bottom-left
out vec4 fragColor;             // the colour this pass writes
#line 1
`;
}

/**
 * Build the exact fragment shader text sent to the GPU: the prelude followed
 * by the author's source, untouched. The prelude ends with `#line 1`, which
 * resets the compiler's line counter so error line numbers match the editor.
 */
export function assembleFragmentSource(source: string, quality: Quality): string {
  return createPrelude(quality) + source;
}

/** How many lines the prelude occupies, so views can mark them as added by PASS. */
export function countPreludeLines(quality: Quality): number {
  return createPrelude(quality).split('\n').length - 1;
}
