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
 *       copy.
 * @interview Trails are a feedback loop: I blend each new frame with a
 *            slightly faded copy of the pass's own previous output, so old
 *            frames decay instead of disappearing.
 */

// How much of the last frame survives into this one. 0 leaves no trail and
// values close to 1 leave very long ones.
uniform float uPersistence; // @ui label="Persistence" group="Trail" min=0 max=0.99 step=0.01 default=0.9

// How far the history grows each frame. Above zero the trail drifts outward
// from the centre; below zero it sinks inward.
uniform float uZoom; // @ui label="Zoom" group="Trail" min=-0.03 max=0.03 step=0.001 default=0

// A colour the history is multiplied by each frame, so the trail shifts
// toward it as it ages. White leaves the colours alone.
uniform vec3 uTint; // @ui label="Tint" group="Trail" default=#ffffff

// One of the 256 levels a texture can hold in each channel.
const float ONE_LEVEL = 1.0 / 255.0;

void main() {
  // The picture arriving from the layer before this one.
  vec3 fresh = texture(uInput, vUv).rgb;

  // Where to read the history. Measuring from the centre and shrinking that
  // distance reads a slightly smaller area, which makes the history look
  // slightly larger each frame.
  vec2 historyUv = (vUv - 0.5) * (1.0 - uZoom) + 0.5;

  // This pass's own output from the last frame.
  vec3 history = texture(uFeedback, historyUv).rgb;

  // Dim the history so it fades, and tint it so it changes colour as it does.
  vec3 faded = history * uPersistence * uTint;

  // Take one more level off, and never go below black. A texture holds only
  // 256 levels per channel, and a dark level multiplied by 0.99 rounds
  // straight back to itself. Without this, a long trail would stop fading
  // part of the way down and leave a faint ghost that never clears.
  faded = max(faded - ONE_LEVEL, 0.0);

  // Keep the brighter of the two at each pixel. The new picture always shows
  // in full, and the trail only shows where it is brighter than what is there.
  vec3 color = max(fresh, faded);

  // Write the result, fully opaque. PASS hands this back as uFeedback on the
  // next frame.
  fragColor = vec4(color, 1.0);
}
