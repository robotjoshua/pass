// Shared helpers for effects that read the past (`@history N`). PASS pastes
// this file in place of the line `#include "history.glsl"`, and the Compiled
// view shows it where it lands.
//
// The kept frames are the layers of `uHistory`, used as a ring: the newest
// frame is in layer `uHistoryHead`, the one before it in the layer before
// that, wrapping round at the end. `uHistoryFrames` says how many layers
// hold a frame yet, which is fewer than the ring's length for a moment after
// PASS starts or the stack restarts.

// How many frames the ring can hold: the number in the `@history` tag.
int historyLength() {
  // The ring's layers are the texture array's depth.
  return textureSize(uHistory, 0).z;
}

// The Image input as it was `framesAgo` frames ago, at a position across the
// frame. 0 is this frame. A request further back than has been kept reads
// the oldest frame there is, so a ring still filling up never shows black.
vec4 pastFrame(vec2 uv, float framesAgo) {
  // Hold the request inside what has been kept: 0 up to one less than the
  // number of frames recorded so far.
  float kept = float(max(uHistoryFrames, 1));
  float back = clamp(framesAgo, 0.0, kept - 1.0);

  // The two whole frames either side of the request, and how far between
  // them it falls, so a fractional delay blends two frames smoothly.
  float older = ceil(back);
  float newer = floor(back);
  float blend = back - newer;

  // Walk back round the ring from the newest layer. Adding the length
  // before taking the remainder keeps the layer number from going negative.
  float ring = float(historyLength());
  float newerLayer = mod(float(uHistoryHead) - newer + ring, ring);
  float olderLayer = mod(float(uHistoryHead) - older + ring, ring);

  // Read both layers at this position and mix them.
  vec4 newerFrame = texture(uHistory, vec3(uv, newerLayer));
  vec4 olderFrame = texture(uHistory, vec3(uv, olderLayer));
  return mix(newerFrame, olderFrame, blend);
}
