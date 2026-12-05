/**
 * @name Trails
 * @what Leaves a fading trail behind anything that moves, so motion smears
 *       into streaks and echoes instead of vanishing from one frame to the
 *       next.
 * @how  The pass keeps its own output from the last frame. Each frame it
 *       reads that history, optionally enlarged a little so it drifts
 *       outward, dims and tints it, and then keeps whichever is brighter at
 *       each pixel: the faded history or the new picture. Because the result
 *       becomes the next frame's history, every frame adds one more fading
 *       copy. How much the history is dimmed depends on how long the frame
 *       lasted, so a trail lasts as long on a fast screen as on a slow one.
 * @interview Trails are a feedback loop: I blend each new frame with a
 *            faded copy of the pass's own previous output, so old frames
 *            decay instead of disappearing. The fade is raised to the power
 *            of the frame's length, which makes the trail's length a matter
 *            of time and not of frame rate.
 */

#include "noise.glsl"

// How much of the history survives each sixtieth of a second. 0 leaves no
// trail and values close to 1 leave very long ones.
uniform float uPersistence; // @ui label="Persistence" group="Trail" min=0 max=0.99 step=0.01 default=0.9

// How far the history grows each sixtieth of a second. Above zero the trail
// drifts outward from the centre; below zero it sinks inward.
uniform float uZoom; // @ui label="Zoom" group="Trail" min=-0.03 max=0.03 step=0.001 default=0

// A colour the history is multiplied by each sixtieth of a second, so the
// trail shifts toward it as it ages. White leaves the colours alone.
uniform vec3 uTint; // @ui label="Tint" group="Trail" default=#ffffff

// The steps the history is kept in: 255 above black, which with black makes
// the 256 an 8-bit texture holds. PASS keeps the history in half floats where
// the browser allows, which have finer steps, but rounding to these makes a
// trail fade the same way on every machine.
const float LEVELS = 255.0;

void main() {
  // The picture arriving from the layer before this one.
  vec3 fresh = texture(uInput, vUv).rgb;

  // How long this frame lasted, counted in sixtieths of a second. The
  // controls say what happens in one sixtieth, the length of a frame on most
  // screens. On a screen that draws 120 frames a second this is a half, and
  // each frame then does half as much, so the trail comes out the same.
  float sixtieths = uDelta * 60.0;

  // How much the history has grown over the frame. Growing by a share each
  // sixtieth compounds, like interest, so the share is raised to the power
  // of the number of sixtieths. A plain multiplication would drift slightly
  // faster at some frame rates than at others.
  float shrink = pow(1.0 - uZoom, sixtieths);

  // Where to read the history. Measuring from the centre and shrinking that
  // distance reads a slightly smaller area, which makes the history look
  // slightly larger.
  vec2 historyUv = (vUv - 0.5) * shrink + 0.5;

  // This pass's own output from the last frame.
  vec3 history = texture(uFeedback, historyUv).rgb;

  // How much of each channel survives the frame: the share kept in one
  // sixtieth, dimmed and tinted, raised to the power of the number of
  // sixtieths for the same reason as the zoom. The max() keeps the share
  // above zero, where a power is not defined, and is far too small to see.
  vec3 kept = pow(max(uPersistence * uTint, 0.0001), vec3(sixtieths));

  // Dim the history so it fades, and tint it so it changes colour as it
  // does. From here on it is counted in levels, 0 to 255.
  vec3 faded = history * kept * LEVELS;

  // Take one more level off for each sixtieth. A dark level multiplied by
  // 0.99 is still nearer to itself than to the level below, and without
  // this a long trail would stop fading part of the way down and leave a
  // faint ghost that never clears.
  faded -= sixtieths;

  // The history is kept in whole levels, and on a fast screen a frame may
  // take off less than half of one. Rounded to the nearest level it would
  // never change. So round at random instead: a value of 3.2 goes
  // up to 4 in two frames out of ten and down to 3 in the other eight,
  // which is 3.2 on average. Adding a random number between 0 and 1 and
  // dropping the fraction does exactly that. The random number is new for
  // every pixel and, because the time is added, for every frame.
  float chance = hash(gl_FragCoord.xy + uTime);
  faded = floor(faded + chance);

  // Back from levels to 0-1, and never below black.
  faded = max(faded, 0.0) / LEVELS;

  // Keep the brighter of the two at each pixel. The new picture always shows
  // in full, and the trail only shows where it is brighter than what is there.
  vec3 color = max(fresh, faded);

  // Write the result, fully opaque. PASS hands this back as uFeedback on the
  // next frame.
  fragColor = vec4(color, 1.0);
}
