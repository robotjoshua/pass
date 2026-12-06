/**
 * @name Granular World
 * @what The picture is a wall of loosely packed coloured sand. It crumbles
 *       a grain at a time, from the bottom up or wherever the pointer
 *       touches, and the grains pour down and heap into a striped pile
 *       that keeps the picture's colours in layers.
 * @how  A falling-sand cellular automaton on the Margolus neighbourhood:
 *       the state is cut into blocks of two by two cells, and the blocks
 *       are shifted by one cell on every other step. Each block rearranges
 *       its four cells by a few rules (a grain over air falls, a grain on a
 *       grain slides down a diagonal into air, a grain at rest sticks by
 *       friction), so grains are only ever moved, never made or lost. The
 *       grains are cells rather than bodies with a velocity, so they fall
 *       at a steady speed instead of accelerating.
 * @interview Falling sand on a Margolus neighbourhood updates two-by-two
 *            blocks that shift every other step, so a fragment shader can
 *            move grains without two cells ever claiming the same one.
 * @simulate 8 0.33
 * @outputs Image, Density
 */

#include "noise.glsl"
#include "color.glsl"

// Which grains let go first: a front rising from the bottom, a front
// coming down from the top, or a scatter that eats the wall all over.
uniform int uGranularRelease; // @ui label="Release" group="Crumble" options="Bottom up,Top down,Scattered" default=0

// How fast the crumbling front travels, in frame heights a second. 0 leaves
// the wall standing except where the pointer touches it.
uniform float uGranularRate; // @ui label="Rate" group="Crumble" min=0 max=0.2 step=0.001 default=0.035

// Seconds the wall stands whole before it starts to crumble.
uniform float uGranularHold; // @ui label="Hold" group="Crumble" min=0 max=10 step=0.1 default=1.5

// How ragged the crumbling front is, as a share of the frame height.
uniform float uGranularRaggedness; // @ui label="Raggedness" group="Crumble" min=0 max=0.5 step=0.01 default=0.12

// How much of the wall is sand: the rest is air held between the grains,
// so a wall that is half sand falls into a pile half its height.
uniform float uGranularPacking; // @ui label="Packing" group="Sand" min=0.1 max=0.9 step=0.01 default=0.5

// Which part of the picture is sand: all of it, only its light parts, or
// only its dark parts (the rest is air from the start).
uniform int uGranularMatter; // @ui label="Matter" group="Sand" options="All of it,Light parts,Dark parts" default=0

// How readily a grain stops on a slope: low lets grains run down into
// smooth 45 degree heaps, high leaves steep ragged cliffs.
uniform float uGranularFriction; // @ui label="Friction" group="Sand" min=0 max=0.95 step=0.01 default=0.3

// How unevenly grains fall: high breaks a falling stream into a loose
// spray of grains.
uniform float uGranularScatter; // @ui label="Scatter" group="Sand" min=0 max=1 step=0.01 default=0.25

// How fast a grain falls through air, in frame heights a second.
uniform float uGranularFallSpeed; // @ui label="Fall speed" group="Sand" min=0.1 max=1.2 step=0.01 default=0.6

// Picks a different scatter of grains and a different ragged front.
uniform int uGranularSeed; // @ui label="Seed" group="Sand" min=0 max=999 default=3

// How wide a hole the pointer crumbles, as a share of the frame height.
// 0 ignores the pointer.
uniform float uGranularPointer; // @ui label="Pointer" group="Sand" min=0 max=0.2 step=0.001 default=0.05

// The colour behind the wall, seen where the sand has gone.
uniform vec3 uGranularBackground; // @ui label="Behind" group="Colour" default=#16171a

// How much of the picture stays behind as a faint stain where the sand
// stood.
uniform float uGranularGhost; // @ui label="Ghost" group="Colour" min=0 max=0.5 step=0.01 default=0.08

// How strongly each grain is shaded as a small round bead.
uniform float uGranularRelief; // @ui label="Relief" group="Colour" min=0 max=1 step=0.01 default=0.5

// The kinds of cell, stored in the state's alpha channel. A free grain's
// alpha is 1 plus a tone (0 to 0.45) plus 0.5 once it has stuck; a held
// grain's is 2 plus its tone; held air is 3. The edge of the state reads
// as a wall that is never stored.
const float KIND_AIR = 0.0;
const float KIND_GRAIN = 1.0;
const float KIND_HELD_GRAIN = 2.0;
const float KIND_HELD_AIR = 3.0;
const float KIND_WALL = 4.0;

// Which kind a stored alpha is. The small lift keeps 0.999 from reading
// as the kind below after half-float rounding.
float kindOf(vec4 cell) {
  return floor(cell.a + 0.02);
}

// Whether a cell holds a grain that is free to move.
bool isFree(vec4 cell) {
  return kindOf(cell) == KIND_GRAIN;
}

// Whether a cell is open air a grain can move into.
bool isAir(vec4 cell) {
  return kindOf(cell) == KIND_AIR;
}

// Whether a free grain has stuck by friction (the 0.5 above its kind).
bool isStuck(vec4 cell) {
  return isFree(cell) && fract(cell.a + 0.02) > 0.5;
}

// The same grain, loose again: drop the 0.5 that marks it stuck.
vec4 loosen(vec4 cell) {
  return isStuck(cell) ? vec4(cell.rgb, cell.a - 0.5) : cell;
}

// The same grain, stuck: add the 0.5 if it is not stuck already.
vec4 stick(vec4 cell) {
  return isFree(cell) && !isStuck(cell) ? vec4(cell.rgb, cell.a + 0.5) : cell;
}

// A random number 0-1 for one block on this step. All four cells of a
// block call it with the same block and salt, so all four agree on what
// happens to the block, which is what keeps grains from being doubled.
float blockRandom(ivec2 block, int salt) {
  // Scramble the step and the salt, then the block's row and column, into
  // one whole number (see scramble in noise.glsl).
  uint mixed = scramble(uint(uStep) * 8u + uint(salt));
  mixed = scramble(uint(block.y) ^ mixed);
  mixed = scramble(uint(block.x) ^ mixed);
  // Scale it down to 0-1.
  return float(mixed) / 4294967295.0;
}

// The moment, in seconds, a held cell at this place lets go. The ragged
// offset was stored in the cell's red channel at step 0.
float releaseTime(vec2 place, float ragged) {
  // With no rate the wall never crumbles by itself.
  if (uGranularRate < 0.0005) {
    return 1.0e6;
  }
  // How far along the release order this place is, 0 first to 1 last.
  float order = place.y;
  // Top down reverses the order.
  if (uGranularRelease == 1) {
    order = 1.0 - place.y;
  }
  // Scattered ignores height: the ragged offset alone orders the cells,
  // spread over the whole frame instead of a band.
  if (uGranularRelease == 2) {
    order = ragged * 0.5 + 0.5;
  }
  // The front reaches this place a little earlier or later than its
  // height says, by the ragged offset times the Raggedness control.
  float front = order + ragged * uGranularRaggedness * (uGranularRelease == 2 ? 0.0 : 1.0);
  // Time is distance over speed, after the hold.
  return uGranularHold + max(front, 0.0) / uGranularRate;
}

// Read one cell of the block for a step, at a cell position in the state.
// A cell outside the state is a wall. A held cell whose moment has come is
// turned loose here: a held grain becomes a free grain with the picture's
// colour, and held air becomes open air.
vec4 readCell(ivec2 cell, ivec2 size) {
  // Outside the state: a wall that holds grains up and never moves.
  if (any(lessThan(cell, ivec2(0))) || any(greaterThanEqual(cell, size))) {
    return vec4(0.0, 0.0, 0.0, KIND_WALL);
  }
  // The cell as the last step left it.
  vec4 stored = texelFetch(uState, cell, 0);
  float kind = kindOf(stored);
  // Free grains and air pass through unchanged.
  if (kind < KIND_HELD_GRAIN) {
    return stored;
  }
  // The cell's centre as a place across the frame, 0-1.
  vec2 place = (vec2(cell) + 0.5) / vec2(size);
  // Whether its moment has come, by the clock.
  bool released = uTime >= releaseTime(place, stored.r);
  // Whether the pointer is crumbling it. The pointer rests at the exact
  // centre until it first moves, and is ignored there so a still frame
  // is not holed in the middle.
  vec2 fromCentre = uMouse - 0.5;
  if (uGranularPointer > 0.0 && dot(fromCentre, fromCentre) > 0.000004) {
    // Distance to the pointer in frame heights, so the hole is round.
    float aspect = float(size.x) / float(size.y);
    vec2 toPointer = (place - uMouse) * vec2(aspect, 1.0);
    released = released || dot(toPointer, toPointer) < uGranularPointer * uGranularPointer;
  }
  // Still held: leave it as it is.
  if (!released) {
    return stored;
  }
  // Held air opens into air.
  if (kind == KIND_HELD_AIR) {
    return vec4(0.0, 0.0, 0.0, KIND_AIR);
  }
  // A held grain becomes a free grain carrying the picture's colour as it
  // is at this moment, and keeps its tone (stored in green).
  return vec4(texture(uInput, place).rgb, KIND_GRAIN + stored.g);
}

// The starting state: every cell is held, as sand or as air.
vec4 startingCell(ivec2 cell, ivec2 size) {
  // The cell's centre as a place across the frame, 0-1.
  vec2 place = (vec2(cell) + 0.5) / vec2(size);
  // A number per seed that moves every random draw below elsewhere.
  vec2 seedOffset = vec2(float(uGranularSeed) * 13.71, float(uGranularSeed) * 7.13);
  // How bright the picture is here, which the Matter menu can read.
  float brightness = luminance(texture(uInput, place).rgb);
  // How much of this place is sand: all of it, or a smooth share by tone.
  float matter = 1.0;
  if (uGranularMatter == 1) {
    // Light parts: dark places are air.
    matter = smoothstep(0.12, 0.4, brightness);
  }
  if (uGranularMatter == 2) {
    // Dark parts: light places are air.
    matter = 1.0 - smoothstep(0.6, 0.88, brightness);
  }
  // Whether this cell is a grain: a coin weighted by the packing.
  bool grain = hash(vec2(cell) + seedOffset) < uGranularPacking * matter;
  // The ragged offset of the front here, -1 to 1: large soft lumps from
  // smooth noise plus a little per-grain chance so the edge is granular.
  float aspect = float(size.x) / float(size.y);
  float lumps = fbm(place * vec2(aspect, 1.0) * 6.0 + seedOffset) * 2.0 - 1.0;
  float ragged = clamp(lumps * 1.6 + (hash(vec2(cell) + seedOffset + 91.0) - 0.5) * 0.35, -1.0, 1.0);
  // Each grain gets a tone, 0 to 0.45, which shades it a little lighter or
  // darker than its neighbours so the sand reads as grains.
  float tone = hash(vec2(cell) + seedOffset + 37.0) * 0.45;
  // Held cells keep the ragged offset in red and the tone in green; the
  // picture itself is read live, so a moving picture stays live too.
  return vec4(ragged, tone, 0.0, grain ? KIND_HELD_GRAIN + tone : KIND_HELD_AIR);
}

// One step of the automaton for the cell at this pixel.
vec4 nextCell(ivec2 pixel, ivec2 size) {
  // Every other step the blocks shift by one cell each way, so a grain
  // stuck at the edge of one block is in the middle of the next.
  ivec2 shift = ivec2(uStep % 2);
  // The bottom-left cell of this pixel's block. Adding 2 before dividing
  // keeps the number positive, so the division rounds down.
  ivec2 block = ((pixel - shift + 2) / 2) * 2 - 2 + shift;
  // Where this pixel sits in its block: 0 or 1 across and up.
  ivec2 inside = pixel - block;

  // Read the four cells: bottom left, bottom right, top left, top right.
  vec4 bottomLeft = readCell(block, size);
  vec4 bottomRight = readCell(block + ivec2(1, 0), size);
  vec4 topLeft = readCell(block + ivec2(0, 1), size);
  vec4 topRight = readCell(block + ivec2(1, 1), size);

  // The chances for this step, in frame units so the sand behaves the same
  // at every state size: a fall of one cell covers 1/height of the frame,
  // so the chance of falling this step is the speed times the step's
  // length times the state's height in cells. Scatter lowers it unevenly.
  float fallChance = clamp(uGranularFallSpeed * uDelta * float(size.y), 0.0, 1.0) * (1.0 - 0.6 * uGranularScatter);
  // A slide down a diagonal moves a grain as far as a fall, with friction
  // taking away part of the chance.
  float slideChance = fallChance * (1.0 - uGranularFriction);
  // The chance a grain at rest on a slope sticks there this step. A stuck
  // grain no longer slides, which is what lets high friction keep steep
  // faces. Scaled by the step's length so it is the same at any rate.
  float stickChance = clamp(uGranularFriction * uGranularFriction * uDelta * 60.0, 0.0, 1.0);

  // Whether anything in the block moved, which shakes stuck grains loose.
  bool moved = false;

  // Rule 1: a free grain over air falls straight down (stuck or not, since
  // nothing holds it up).
  if (isFree(topLeft) && isAir(bottomLeft) && blockRandom(block, 0) < fallChance) {
    bottomLeft = loosen(topLeft);
    topLeft = vec4(0.0, 0.0, 0.0, KIND_AIR);
    moved = true;
  }
  if (isFree(topRight) && isAir(bottomRight) && blockRandom(block, 1) < fallChance) {
    bottomRight = loosen(topRight);
    topRight = vec4(0.0, 0.0, 0.0, KIND_AIR);
    moved = true;
  }

  // Rule 2: a loose grain resting on something with air down one diagonal
  // slides into it. Which side tries first is a coin, so heaps do not lean
  // one way.
  bool leftFirst = blockRandom(block, 2) < 0.5;
  for (int turn = 0; turn < 2; turn++) {
    // On the first turn the side the coin picked, on the second the other.
    bool leftTurn = (turn == 0) == leftFirst;
    if (leftTurn) {
      // The top-left grain slides down to the bottom right.
      if (isFree(topLeft) && !isStuck(topLeft) && !isAir(bottomLeft) && isAir(bottomRight) && blockRandom(block, 3) < slideChance) {
        bottomRight = topLeft;
        topLeft = vec4(0.0, 0.0, 0.0, KIND_AIR);
        moved = true;
      }
    } else {
      // The top-right grain slides down to the bottom left.
      if (isFree(topRight) && !isStuck(topRight) && !isAir(bottomRight) && isAir(bottomLeft) && blockRandom(block, 4) < slideChance) {
        bottomLeft = topRight;
        topRight = vec4(0.0, 0.0, 0.0, KIND_AIR);
        moved = true;
      }
    }
  }

  // Rule 3: friction. Movement in a block shakes every grain in it loose,
  // which lets an avalanche travel; in a still block each grain may stick.
  if (moved) {
    bottomLeft = loosen(bottomLeft);
    bottomRight = loosen(bottomRight);
    topLeft = loosen(topLeft);
    topRight = loosen(topRight);
  } else if (blockRandom(block, 5) < stickChance) {
    // Only the top grains can sit on a slope inside this block.
    topLeft = stick(topLeft);
    topRight = stick(topRight);
  }

  // Write whichever of the four cells this pixel is.
  if (inside.y == 0) {
    return inside.x == 0 ? bottomLeft : bottomRight;
  }
  return inside.x == 0 ? topLeft : topRight;
}

void main() {
  // State (RGBA16F, a third of the frame each way):
  //   free grain   rgb its colour (display values)   a 1 + tone 0-0.45, + 0.5 when stuck
  //   held grain   r ragged offset -1..1  g tone       a 2 + tone
  //   held air     r ragged offset -1..1               a 3
  //   air          rgb 0                               a 0
  ivec2 size = textureSize(uState, 0);

  // Step 0: the whole wall, held.
  if (uStep == 0) {
    fragColor = startingCell(ivec2(gl_FragCoord.xy), size);
    return;
  }

  // Later steps: one turn of the automaton.
  if (uStep > 0) {
    fragColor = nextCell(ivec2(gl_FragCoord.xy), size);
    return;
  }

  // The picture. Which cell of the state this pixel falls in, and where
  // inside that cell (0-1 each way).
  vec2 cellPosition = vUv * vec2(size);
  ivec2 cell = clamp(ivec2(floor(cellPosition)), ivec2(0), size - 1);
  vec2 inside = fract(cellPosition);
  vec4 here = texelFetch(uState, cell, 0);
  float kind = kindOf(here);

  // Density output: how much sand is around here, from the 3 by 3 cells
  // about this one. A held grain counts as sand, held air does not.
  if (uOutput == 1) {
    float sand = 0.0;
    for (int dy = -1; dy <= 1; dy++) {
      for (int dx = -1; dx <= 1; dx++) {
        // Each neighbour, held at the edge of the state.
        vec4 near = texelFetch(uState, clamp(cell + ivec2(dx, dy), ivec2(0), size - 1), 0);
        float nearKind = kindOf(near);
        // Grains, held or free, count as one each.
        sand += (nearKind == KIND_GRAIN || nearKind == KIND_HELD_GRAIN) ? 1.0 : 0.0;
      }
    }
    // The share of the nine that are sand: 1 in a packed heap.
    fragColor = vec4(sand / 9.0, 0.0, 0.0, 1.0);
    return;
  }

  // The picture as it stands, read at the full frame's sharpness.
  vec3 picture = texture(uInput, vUv).rgb;

  // Held cells, grain or air, are the standing wall: the picture itself.
  if (kind >= KIND_HELD_GRAIN) {
    fragColor = vec4(dither(picture, gl_FragCoord.xy), 1.0);
    return;
  }

  // Open air: the ground behind, with a faint stain of the picture.
  vec3 behind = mix(toLinear(uGranularBackground), toLinear(picture) * 0.35, uGranularGhost);

  // A free grain: a bead of the colour it carries.
  vec3 light = behind;
  if (kind == KIND_GRAIN) {
    // The grain's colour as light.
    vec3 grain = toLinear(here.rgb);
    // Its tone shades it up to about a fifth lighter or darker.
    float tone = fract(here.a + 0.02) - (isStuck(here) ? 0.5 : 0.0);
    grain *= 0.86 + 0.6 * tone;
    // A bead lit from the upper left: lighter toward that side, darker
    // toward the lower right, and a little darker at its rim.
    vec2 fromMiddle = inside - 0.5;
    float lit = 1.0 + uGranularRelief * (0.5 * dot(fromMiddle, vec2(-0.7, 0.7)) - 0.6 * dot(fromMiddle, fromMiddle));
    // A grain with air above it is on the surface and catches more light.
    vec4 above = texelFetch(uState, clamp(cell + ivec2(0, 1), ivec2(0), size - 1), 0);
    lit *= isAir(above) ? 1.0 + 0.12 * uGranularRelief : 1.0;
    light = grain * lit;
  } else {
    // Air just under a grain sits in its shadow.
    vec4 above = texelFetch(uState, clamp(cell + ivec2(0, 1), ivec2(0), size - 1), 0);
    light *= isFree(above) ? 1.0 - 0.3 * uGranularRelief * (1.0 - inside.y) : 1.0;
  }

  // Back to display values, dithered so the ground does not band.
  fragColor = vec4(dither(toDisplay(light), gl_FragCoord.xy), 1.0);
}
