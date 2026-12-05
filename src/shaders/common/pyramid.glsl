// Shared helpers for pyramid effects. PASS pastes this file in place of the
// line `#include "pyramid.glsl"`, and the Compiled view shows it where it
// lands.
//
// An effect whose header carries `@pyramid 6` is drawn many times a frame.
// Going down (uStage 1), each draw shrinks the picture from the draw before
// into a texture half the size, six times over. Coming back up (uStage 2),
// each draw enlarges the smaller picture beneath it and combines it with what
// its own level held on the way down. A last draw (uStage 0) is at full size.
// Shrinking by half is cheap, and every halving doubles how far a blur
// reaches, so a very wide blur costs little more than a narrow one.
//
// The pictures in between hold amounts of light, not display values, so that
// bright areas spread the way they do through a lens. They are stored as the
// square root of the light. PASS keeps them in half floats where the browser
// allows, but elsewhere a texture has only 256 levels per channel, and the
// square root gives more of them to the dark end, where a soft glow lives
// and where steps between levels would show first.

// The effect says how a tap of the Image input becomes light at the first
// level, where the pyramid starts. Bloom keeps only the highlights there; a
// plain blur keeps everything. The effect defines this function.
vec3 firstLevelLight(vec3 picture);

// Read the picture from the draw before as light.
vec3 readPrevious(vec2 position) {
  vec3 stored = texture(uPyramid, position).rgb;
  // At the first level that picture is the Image input, so the effect
  // decides. After that it is a level of the pyramid, stored as a square
  // root, and squaring undoes that.
  return uLevel == 1 && uStage == 1 ? firstLevelLight(stored) : stored * stored;
}

// Shrink the picture from the draw before to half its size, for the way down.
// Returns light.
vec3 shrink(vec2 position) {
  // The size of one pixel of the picture being read, in 0-1 units.
  vec2 texel = 1.0 / vec2(textureSize(uPyramid, 0));

#if PASS_QUALITY == 1
  // High quality reads 13 positions in a pattern that covers a 6 by 6 patch.
  // Each read is itself blended from four pixels by the texture's smooth
  // sampling. This is the downsample from Jorge Jimenez's talk on Call of
  // Duty: Advanced Warfare. Reading so widely stops small bright details
  // from flickering as they move between pixels.

  // The centre.
  vec3 centre = readPrevious(position);

  // Four positions one pixel out, on the diagonals.
  vec3 inner =
    readPrevious(position + texel * vec2(-1.0, -1.0)) +
    readPrevious(position + texel * vec2(1.0, -1.0)) +
    readPrevious(position + texel * vec2(-1.0, 1.0)) +
    readPrevious(position + texel * vec2(1.0, 1.0));

  // Four positions two pixels out, straight up, down, left and right.
  vec3 edges =
    readPrevious(position + texel * vec2(-2.0, 0.0)) +
    readPrevious(position + texel * vec2(2.0, 0.0)) +
    readPrevious(position + texel * vec2(0.0, -2.0)) +
    readPrevious(position + texel * vec2(0.0, 2.0));

  // Four positions two pixels out, on the diagonals.
  vec3 corners =
    readPrevious(position + texel * vec2(-2.0, -2.0)) +
    readPrevious(position + texel * vec2(2.0, -2.0)) +
    readPrevious(position + texel * vec2(-2.0, 2.0)) +
    readPrevious(position + texel * vec2(2.0, 2.0));

  // Nearer positions count for more. The weights add up to 1, so the
  // picture keeps its brightness: 0.125 + 4 x 0.125 + 4 x 0.0625 + 4 x 0.03125.
  return centre * 0.125 + inner * 0.125 + edges * 0.0625 + corners * 0.03125;
#else
  // Low quality reads only the four inner positions. It is a third of the
  // work, and small bright details flicker a little more.
  return (
    readPrevious(position + texel * vec2(-1.0, -1.0)) +
    readPrevious(position + texel * vec2(1.0, -1.0)) +
    readPrevious(position + texel * vec2(-1.0, 1.0)) +
    readPrevious(position + texel * vec2(1.0, 1.0))
  ) * 0.25;
#endif
}

// Enlarge the picture from the draw before, which is half the size of the
// one being drawn, for the way up and for the full-size draw. Returns light.
vec3 enlarge(vec2 position) {
  // The size of one pixel of the smaller picture, in 0-1 units.
  vec2 texel = 1.0 / vec2(textureSize(uPyramid, 0));

#if PASS_QUALITY == 1
  // High quality reads a 3 by 3 block with the centre counted most and the
  // corners least: a "tent" shape. Enlarging with one read would leave
  // square steps in the glow; this smooths them away.

  // The centre, weight 4.
  vec3 total = readPrevious(position) * 4.0;

  // The four neighbours that share a side with it, weight 2 each.
  total +=
    (
      readPrevious(position + texel * vec2(-1.0, 0.0)) +
      readPrevious(position + texel * vec2(1.0, 0.0)) +
      readPrevious(position + texel * vec2(0.0, -1.0)) +
      readPrevious(position + texel * vec2(0.0, 1.0))
    ) * 2.0;

  // The four on the diagonals, weight 1 each.
  total +=
    readPrevious(position + texel * vec2(-1.0, -1.0)) +
    readPrevious(position + texel * vec2(1.0, -1.0)) +
    readPrevious(position + texel * vec2(-1.0, 1.0)) +
    readPrevious(position + texel * vec2(1.0, 1.0));

  // The weights add up to 16.
  return total / 16.0;
#else
  // Low quality reads four positions half a pixel out, which is a smaller
  // version of the same shape.
  return (
    readPrevious(position + texel * vec2(-0.5, -0.5)) +
    readPrevious(position + texel * vec2(0.5, -0.5)) +
    readPrevious(position + texel * vec2(-0.5, 0.5)) +
    readPrevious(position + texel * vec2(0.5, 0.5))
  ) * 0.25;
#endif
}

// What this level held on the way down, as light. Only the way up has it.
vec3 readHeld(vec2 position) {
  vec3 stored = texture(uPyramidDown, position).rgb;
  // Squaring undoes the square root the level was stored with.
  return stored * stored;
}

// Turn light into what a level of the pyramid stores: its square root.
vec4 storeLight(vec3 light) {
  return vec4(sqrt(max(light, 0.0)), 1.0);
}
