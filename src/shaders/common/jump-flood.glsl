// Shared helpers for a jump flood, the GPU way to find, for every pixel, the
// nearest pixel of a shape. PASS pastes this file in place of the line
// `#include "jump-flood.glsl"`, and the Compiled view shows it where it lands.
//
// An effect whose header carries `@iterate 13` is drawn 13 times before its
// result, each draw reading the one before through `uIterated`. Draw 0 plants
// seeds: every pixel of the shape writes its own position, and every other
// pixel writes "no seed". Each draw after that looks at eight pixels a fixed
// step away in a square around it, and keeps whichever of their seeds is
// nearest. The step starts at 2048 pixels and halves every draw down to 1,
// so after a dozen draws every pixel holds its nearest seed, on any field up
// to 4096 pixels across. Checking every pixel against every other would take
// millions of reads per pixel; the jump flood takes nine per draw.
//
// Each pixel keeps two seeds at once: the nearest pixel inside the shape in
// red and green, and the nearest pixel outside it in blue and alpha. From the
// two, a signed distance follows: how far a pixel outside is from the shape,
// and, as a negative number, how far a pixel inside is from its outline.
//
// The draws are stored as half floats, 16 bits a channel. They hold whole
// numbers exactly up to 2048, so a seed's position is exact on most frames
// and at most a pixel out on larger ones. Eight bits could only hold 256
// positions across the whole frame.
//
// Positions are pixels of the field, the textures the flood is drawn into.
// At high quality the field is the frame's size. At low quality it is half
// that each way, so each draw shades a quarter of the pixels; the effect
// then converts between the frame's pixels and the field's.

// The value a pixel writes when it has no seed yet. Positions are pixel
// numbers, never negative, so any negative number is free to mean "none".
const vec2 NO_SEED = vec2(-1.0);

// The distance reported to a seed that does not exist: farther than any two
// pixels of a frame can be.
const float NO_DISTANCE = 1.0e5;

// The whole-pixel position of the pixel being drawn: gl_FragCoord is the
// pixel's centre, such as 10.5, and floor drops the half.
vec2 floodPixel() {
  return floor(gl_FragCoord.xy);
}

// Plant this pixel's seeds in draw 0. A pixel of the shape is its own nearest
// inside seed and has no outside seed yet; any other pixel the other way
// round.
vec4 jumpFloodSeed(bool insideShape) {
  // Where this pixel is, as a seed.
  vec2 here = floodPixel();
  // Inside: this pixel in red and green, nothing in blue and alpha.
  // Outside: nothing in red and green, this pixel in blue and alpha.
  return insideShape ? vec4(here, NO_SEED) : vec4(NO_SEED, here);
}

// How far this pixel is from a seed, in pixels, or NO_DISTANCE for none.
float seedDistance(vec2 seed) {
  // A negative position marks a missing seed.
  return seed.x < 0.0 ? NO_DISTANCE : distance(seed, floodPixel());
}

// One jump of the flood, for draws 1 onward: look a step away in eight
// directions and keep the nearest inside seed and the nearest outside seed
// seen, this pixel's own included.
vec4 jumpFloodStep() {
  // The size of the field in pixels: the frame's size.
  ivec2 size = textureSize(uIterated, 0);
  // Where this pixel is in the field, as whole numbers for texelFetch.
  ivec2 here = ivec2(floodPixel());
  // How far this draw jumps: 2048 pixels for draw 1, half that for each draw
  // after it, 1 for the last. `uIterations - 1 - uIteration` counts down to
  // 0, and shifting 1 left by it makes the power of two.
  int stepSize = 1 << max(uIterations - 1 - uIteration, 0);

  // What this pixel holds already. texelFetch reads one pixel exactly, with
  // no blending between neighbours, which would mix two positions into one
  // that is neither.
  vec4 best = texelFetch(uIterated, here, 0);

  // A step at least as large as the frame lands every neighbour outside it,
  // so the draw has nothing to learn and keeps what it has: one read in
  // place of nine on the first draws of a small frame.
  if (stepSize >= max(size.x, size.y)) {
    return best;
  }

  // How far this pixel's current seeds are, which a neighbour's seed must
  // beat to be kept.
  float bestInside = seedDistance(best.rg);
  float bestOutside = seedDistance(best.ba);

  // The eight neighbours a step away: left, right, up, down and the corners.
  for (int row = -1; row <= 1; row++) {
    for (int column = -1; column <= 1; column++) {
      // The centre is this pixel, already read.
      if (row == 0 && column == 0) {
        continue;
      }
      // The neighbour's position, a step away in this direction.
      ivec2 neighbour = here + ivec2(column, row) * stepSize;
      // A neighbour outside the frame has nothing to offer.
      if (any(lessThan(neighbour, ivec2(0))) || any(greaterThanEqual(neighbour, size))) {
        continue;
      }
      // The neighbour's two seeds.
      vec4 seeds = texelFetch(uIterated, neighbour, 0);
      // Keep its inside seed if that is nearer to this pixel than the one
      // held. Distances are measured from this pixel, not the neighbour.
      float inside = seedDistance(seeds.rg);
      if (inside < bestInside) {
        bestInside = inside;
        best.rg = seeds.rg;
      }
      // The same for the outside seed.
      float outside = seedDistance(seeds.ba);
      if (outside < bestOutside) {
        bestOutside = outside;
        best.ba = seeds.ba;
      }
    }
  }
  return best;
}

// The signed distance from a point to the outline of the shape, in pixels of
// the finished flood `field`: positive outside the shape, negative inside,
// about NO_DISTANCE if the shape is empty and about -NO_DISTANCE if it covers
// the whole frame. `position` is measured in the field's pixels, so pixel 10
// spans 10 to 11 and its centre is 10.5. It need not be a pixel's centre:
// when the field is smaller than the frame, as at low quality, a frame
// pixel's centre lands between them, and measuring from that point rather
// than from the field pixel it falls in keeps the distance smooth. Half a
// pixel is taken off each side, because the outline runs between the last
// pixel in and the first pixel out, so the distance passes through 0 there
// instead of jumping from -1 to 1.
float floodSignedDistance(sampler2D field, vec2 position) {
  // The field pixel the point falls in, kept inside the field.
  ivec2 pixel = clamp(ivec2(floor(position)), ivec2(0), textureSize(field, 0) - 1);
  // That pixel's two nearest seeds.
  vec4 seeds = texelFetch(field, pixel, 0);
  // How far the point is from the centre of each seed, NO_DISTANCE for none.
  // A seed is a pixel number, so its centre is half a pixel further on.
  float toInside = seeds.r < 0.0 ? NO_DISTANCE : distance(seeds.rg + 0.5, position);
  float toOutside = seeds.b < 0.0 ? NO_DISTANCE : distance(seeds.ba + 0.5, position);
  // A pixel is its own seed, at distance 0, so the nearer kind says which
  // side of the outline the point is on. Comparing the two, rather than
  // testing for 0, stays right on frames over 2048 pixels, where a half
  // float can round a position by a pixel.
  if (toInside < toOutside) {
    // Inside: the distance to the nearest pixel outside, as a negative
    // number, which stays about -NO_DISTANCE when there is none.
    return min(0.5 - toOutside, 0.0);
  }
  // Outside: the distance to the nearest pixel of the shape.
  return max(toInside - 0.5, 0.0);
}
