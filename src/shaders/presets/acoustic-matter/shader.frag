/**
 * @name Acoustic Matter
 * @what The picture is a layer of coloured sand poured on a metal plate.
 *       The plate is set ringing by the sound, and the sand slides off the
 *       moving metal and heaps into ridges along the still lines, carrying
 *       the picture's colours with it, then flows on to a new figure when
 *       the note changes. Without a sound the plate sweeps slowly through
 *       its resonances by itself.
 * @how  A continuum model of the grains rather than the figure itself: the
 *       state is the amount of sand in each cell and the colour it carries.
 *       A ringing plate shakes hardest at its antinodes, so the sand drifts
 *       down the slope of the shaking's energy toward the still lines, and
 *       bounces about (spreads) in proportion to it; where sand piles up
 *       past one layer it slumps outward under its own weight. Every move
 *       is a flow through the face between two cells, counted the same from
 *       both sides, so no sand is made or lost. The plate's shape is a
 *       standing wave of two cosine modes; the sound's bass and middle pick
 *       the mode, its treble how the two join, and its level how hard the
 *       plate rings. A simplification: grains are not tracked one by one,
 *       and the plate's figures are those of an ideal free plate.
 * @interview The sand is a conserved density that drifts down the gradient
 *            of a Chladni mode's vibration energy and diffuses where the
 *            plate shakes, so it migrates into ridges on the nodal lines
 *            and flows to a new figure whenever the sound picks a new mode.
 * @simulate 4 0.5
 * @outputs Image, Density
 */

#include "noise.glsl"
#include "color.glsl"

// How hard the plate rings when there is no sound, 0 to 1. With a sound,
// the sound's level sets it instead.
uniform float uAcousticAmplitude; // @ui label="Amplitude" group="Plate" min=0 max=1 step=0.01 default=0.7

// Seconds the plate holds each resonance before moving to the next, when
// there is no sound.
uniform float uAcousticHold; // @ui label="Hold" group="Plate" min=3 max=60 step=0.5 default=14

// Which resonance the slow sweep starts on.
uniform int uAcousticStartMode; // @ui label="First figure" group="Plate" min=0 max=11 default=2

// How many resonances the sweep passes through before it starts again.
// 1 holds a single figure.
uniform int uAcousticModeCount; // @ui label="Figures" group="Plate" min=1 max=12 default=12

// How fast the sand slides toward the still lines, in frame heights a
// second at full ringing.
uniform float uAcousticDrift; // @ui label="Drift" group="Sand" min=0 max=0.5 step=0.005 default=0.12

// How much the grains bounce about on moving metal, which blurs the ridges
// and lets sand cross between them.
uniform float uAcousticAgitation; // @ui label="Agitation" group="Sand" min=0 max=1 step=0.01 default=0.3

// How far a heap slumps out when it piles past a single layer: low keeps
// thin sharp ridges, high broad soft ones.
uniform float uAcousticSlump; // @ui label="Slump" group="Sand" min=0 max=1 step=0.01 default=0.35

// How much sand covers the plate at the start, in layers.
uniform float uAcousticSandAmount; // @ui label="Amount" group="Sand" min=0.1 max=1.5 step=0.01 default=0.7

// Picks a different scatter of sand at the start.
uniform int uAcousticSeed; // @ui label="Seed" group="Sand" min=0 max=999 default=4

// How much the picture's own colour stays in the sand: 0 is plain sand of
// the colour below, 1 the picture's colours.
uniform float uAcousticPictureColor; // @ui label="Picture colour" group="Colour" min=0 max=1 step=0.01 default=1

// The sand's own colour, where the picture's is not used.
uniform vec3 uAcousticSandColor; // @ui label="Sand" group="Colour" default=#d8cdb8

// The plate's metal.
uniform vec3 uAcousticPlateColor; // @ui label="Plate" group="Colour" default=#1c1e21

// How strongly the heaps are shaded by a light from the upper left.
uniform float uAcousticRelief; // @ui label="Relief" group="Colour" min=0 max=1 step=0.01 default=0.55

// How hard a finger on the plate stills it: the sand then gathers under the
// pointer. 0 ignores the pointer.
uniform float uAcousticPointer; // @ui label="Pointer" group="Plate" min=0 max=1 step=0.01 default=0.6

// Half a turn.
const float PI = 3.14159265;

// The resonances the plate can ring at, lowest first: how many half-waves
// fit across it one way and the other (x and y), and how the mirror-image
// wave joins the first (z, -1 to 1). The two numbers always differ, since
// a pair of equal numbers cancels to a plate that does not move, and the
// joins vary, because with -1 alone every figure would share a still line
// along the diagonal and all the sand would end up there.
const int MODE_COUNT = 12;
const vec3 MODES[MODE_COUNT] = vec3[MODE_COUNT](
  vec3(1.0, 2.0, -1.0), vec3(1.0, 3.0, 0.6), vec3(2.0, 3.0, -1.0), vec3(1.0, 4.0, 1.0),
  vec3(3.0, 4.0, -0.6), vec3(2.0, 5.0, 1.0), vec3(1.0, 5.0, -1.0), vec3(3.0, 5.0, 0.7),
  vec3(4.0, 5.0, -1.0), vec3(2.0, 7.0, 1.0), vec3(4.0, 7.0, -0.7), vec3(5.0, 7.0, 1.0)
);

// The most sand one cell keeps from flowing outward, in layers, before the
// heap slumps.
const float LAYER = 1.0;

// How the plate moves at a place for one resonance: a Chladni figure, a
// standing wave joined with its mirror image (mode.z sets the join, -1 a
// difference, 1 a sum). Zero on the still lines, about -2 to 2 elsewhere.
// The place is 0-1 across and up the plate.
float plateShape(vec2 place, vec3 mode) {
  vec2 phaseA = PI * mode.x * place;
  vec2 phaseB = PI * mode.y * place;
  return cos(phaseA.x) * cos(phaseB.y) + mode.z * cos(phaseB.x) * cos(phaseA.y);
}

// The plate's ringing at this moment: the resonance now and the next, how
// far the plate has passed from one to the other (0 to 1), and how hard it
// rings (0 to 1). Picks the resonance from the sound, or from the slow
// sweep. The same for every place, so it is worked out once per cell.
void ringing(float time, out vec3 modeNow, out vec3 modeNext, out float handover, out float strength) {
  // Whether a sound is playing: any of the four bands above a whisper.
  if (dot(uSound, vec4(1.0)) > 0.02) {
    // The bass picks the first number, the middle how far the second is
    // above it, so a deeper sound gives a broader figure.
    float first = 1.0 + floor(clamp(uSound.y, 0.0, 0.999) * 4.0);
    float second = first + 1.0 + floor(clamp(uSound.z, 0.0, 0.999) * 4.0);
    // The treble sets how the mirror wave joins, from a difference to a sum.
    modeNow = vec3(first, second, mix(-1.0, 1.0, clamp(uSound.w, 0.0, 1.0)));
    // A sound holds its figure; nothing to hand over to.
    modeNext = modeNow;
    handover = 0.0;
    // The sound's level sets how hard the plate rings.
    strength = clamp(uSound.x * 1.5, 0.0, 1.0);
    return;
  }
  // The slow sweep: which resonance now, and how far into its hold.
  float count = float(max(uAcousticModeCount, 1));
  float position = time / uAcousticHold;
  float held = floor(position);
  float through = position - held;
  // The resonance now and the next, as places in the list.
  int now = int(mod(float(uAcousticStartMode) + mod(held, count), float(MODE_COUNT)));
  int next = int(mod(float(uAcousticStartMode) + mod(held + 1.0, count), float(MODE_COUNT)));
  // The plate passes from one to the next over the last tenth of the hold,
  // so the sand starts moving before the new figure is fully set.
  handover = smoothstep(0.9, 1.0, through);
  // Read both from the list; the loop finds them without indexing the list
  // by a number that changes, which some GPUs dislike.
  modeNow = MODES[0];
  modeNext = MODES[0];
  for (int index = 0; index < MODE_COUNT; index++) {
    modeNow = index == now ? MODES[index] : modeNow;
    modeNext = index == next ? MODES[index] : modeNext;
  }
  // Without a sound, the Amplitude control sets how hard it rings.
  strength = uAcousticAmplitude;
}

// The energy of the plate's shaking at a place, 0 at a still line and up to
// about 1 at the strongest antinodes, already scaled by how hard it rings.
float shakingEnergy(vec2 place, vec3 modeNow, vec3 modeNext, float handover, float strength, float aspect) {
  // The plate's movement in both resonances.
  float shapeNow = plateShape(place, modeNow);
  float shapeNext = plateShape(place, modeNext);
  // Their energies (the movement squared, scaled down to about 0-1),
  // blended over the handover, times how hard the plate rings.
  float energy = 0.25 * mix(shapeNow * shapeNow, shapeNext * shapeNext, handover) * strength;
  // A finger on the plate stills it in a patch around the pointer, once the
  // pointer has left the centre where it rests before it moves.
  vec2 fromCentre = uMouse - 0.5;
  if (uAcousticPointer > 0.0 && dot(fromCentre, fromCentre) > 0.000004) {
    vec2 toPointer = (place - uMouse) * vec2(aspect, 1.0);
    energy *= 1.0 - uAcousticPointer * exp(-dot(toPointer, toPointer) / 0.01);
  }
  return energy;
}

// How fast sand spreads at a cell, as a share moved to a neighbour a step:
// bouncing where the plate shakes, slumping where the heap is high.
float spreadAt(float energy, float sand, float cellsPerFrame) {
  // Bouncing grows with the shaking, written in frame units: a spread of
  // so many frame heights squared a second, times the cells per frame
  // height squared and the step's length.
  float bounce = uAcousticAgitation * 0.0004 * energy * cellsPerFrame * cellsPerFrame * uDelta;
  // Slumping grows with how far the heap is above a layer.
  float slump = uAcousticSlump * 0.05 * max(sand - LAYER, 0.0);
  // Kept under a quarter, the most four neighbours can share out in one
  // step and stay stable.
  return min(bounce + slump, 0.24);
}

// Rounds each amount to a number a half float holds exactly, up or down at
// random, with the chance of going up equal to how far the amount is past
// the number below. The state keeps only half floats, and plain rounding
// loses the small flows into a tall heap every step, so the sand would
// slowly vanish; rounded this way, nothing is gained or lost on average.
vec4 roundForHalf(vec4 value, float chance) {
  // Each value's power of two, read from its bits, never below that of the
  // smallest ordinary half float (2 to the -14).
  ivec4 power = max(ivec4((floatBitsToUint(value) >> 23u) & 0xffu) - 127, ivec4(-14));
  // The gap between neighbouring half floats there, ten bits finer than
  // the power. Built from bits, so it is exact on every GPU.
  vec4 gap = uintBitsToFloat(uvec4(power - 10 + 127) << 23u);
  // The half float just below the value.
  vec4 lower = floor(value / gap) * gap;
  // How far past it the value is, as a share of the gap.
  vec4 past = (value - lower) / gap;
  // Up one gap with that chance, else down.
  return lower + step(vec4(chance), past) * gap;
}

void main() {
  // State (RGBA16F, half the frame each way):
  //   rgb the colour of the sand here times its amount, as light, 0..64
  //   a   the amount of sand, in layers, 0..64
  ivec2 size = textureSize(uState, 0);
  vec2 sizeCells = vec2(size);
  float aspect = sizeCells.x / sizeCells.y;

  // Step 0: an even layer of sand in the picture's colours, a little
  // patchy, as if poured by hand.
  if (uStep == 0) {
    ivec2 cell = ivec2(gl_FragCoord.xy);
    vec2 place = (vec2(cell) + 0.5) / sizeCells;
    // Gentle patches of more and less sand, moved by the seed.
    vec2 seedOffset = vec2(float(uAcousticSeed) * 7.31, float(uAcousticSeed) * 3.17);
    float patchy = 0.8 + 0.4 * valueNoise(place * vec2(aspect, 1.0) * 9.0 + seedOffset);
    float sand = uAcousticSandAmount * patchy * (0.85 + 0.3 * hash(vec2(cell) + seedOffset));
    // The sand's colour: the picture's, or the plain sand colour.
    vec3 color = mix(toLinear(uAcousticSandColor), toLinear(texture(uInput, place).rgb), uAcousticPictureColor);
    fragColor = vec4(color * sand, sand);
    return;
  }

  // Later steps: move sand between this cell and its four neighbours.
  if (uStep > 0) {
    ivec2 cell = ivec2(gl_FragCoord.xy);
    vec4 here = texelFetch(uState, cell, 0);
    vec2 place = (vec2(cell) + 0.5) / sizeCells;
    // How the plate rings this step, the same for every place.
    vec3 modeNow;
    vec3 modeNext;
    float handover;
    float strength;
    ringing(uTime, modeNow, modeNext, handover, strength);
    // The shaking and spread at this cell.
    float energyHere = shakingEnergy(place, modeNow, modeNext, handover, strength, aspect);
    float spreadHere = spreadAt(energyHere, here.a, sizeCells.y);
    // How far sand drifts across a face, in cells a step, for each unit of
    // energy it falls through between the two cells' centres. The energy's
    // steepest fall is about 2 times pi times the mode number over the size
    // in cells, so the size goes in twice to keep the Drift control in
    // frame heights a second at full ringing, on any size of state.
    float driftScale = sizeCells.y * sizeCells.y * uAcousticDrift * uDelta / 6.0;
    // The sand that leaves this cell this step, in amount and colour.
    vec4 change = vec4(0.0);
    for (int index = 0; index < 4; index++) {
      // The four neighbours in turn: right, left, up, down.
      ivec2 offset = index == 0 ? ivec2(1, 0) : index == 1 ? ivec2(-1, 0) : index == 2 ? ivec2(0, 1) : ivec2(0, -1);
      ivec2 other = cell + offset;
      // The plate's edge is a wall: no sand flows through it.
      if (any(lessThan(other, ivec2(0))) || any(greaterThanEqual(other, size))) {
        continue;
      }
      vec4 there = texelFetch(uState, other, 0);
      vec2 otherPlace = (vec2(other) + 0.5) / sizeCells;
      // The shaking next door.
      float energyThere = shakingEnergy(otherPlace, modeNow, modeNext, handover, strength, aspect);
      // The drift through the face between the two cells: downhill, from
      // the more shaken cell toward the stiller one, never more than a fifth
      // of a cell a step, which keeps the upwind flow below stable.
      float across = clamp((energyHere - energyThere) * driftScale, -0.2, 0.2);
      // Upwind: sand leaves with the amount and colour of the cell it
      // leaves from, so it never goes below zero for a stable drift.
      vec4 carried = across > 0.0 ? here * across : there * across;
      // Spreading through the face: the average of the two cells' rates,
      // times the difference in what they hold.
      float spreadThere = spreadAt(energyThere, there.a, sizeCells.y);
      vec4 spread = 0.5 * (spreadHere + spreadThere) * (here - there);
      // What leaves through this face. The neighbour works out the same
      // number with the signs swapped, so the sand is conserved.
      change -= carried + spread;
    }
    // Keep amounts and colours finite and never negative. The ceiling is
    // far above any heap the slumping allows, so it never takes sand away.
    vec4 moved = clamp(here + change, vec4(0.0), vec4(64.0));
    // A random number for this cell and step, 0 to 1, for the rounding.
    uint mixed = scramble(uint(cell.x) * 73856093u ^ uint(cell.y) * 19349663u ^ uint(uStep) * 83492791u);
    float chance = float(mixed >> 8u) / 16777216.0;
    // Rounded at random to what the state can hold, so no sand is lost.
    fragColor = roundForHalf(moved, chance);
    return;
  }

  // The picture. The sand, smoothly read.
  vec4 sand = texture(uState, vUv);

  // Density output: the sand's amount, in layers: 1 a full layer, more in
  // the heaps.
  if (uOutput == 1) {
    fragColor = vec4(sand.a, 0.0, 0.0, 1.0);
    return;
  }

  // The sand's colour: its carried light over its amount.
  vec3 sandColor = sand.rgb / max(sand.a, 0.0001);

  // How much of the plate the sand hides: a thin scatter shows the metal
  // between grains, a full layer hides it.
  float cover = 1.0 - exp(-4.0 * sand.a);
  // Grains: the frame cut into cells about two pixels of a 1080 frame
  // across, each a grain with a chance equal to the cover, so thin sand
  // breaks up into separate grains instead of fading.
  float grainSize = max(uResolution.y / 540.0, 1.0);
  vec2 grainCell = floor(gl_FragCoord.xy / grainSize);
  float grainChance = hash(grainCell + vec2(float(uAcousticSeed), 3.0));
  float grain = smoothstep(grainChance - 0.08, grainChance + 0.08, cover);
  // Each grain a little lighter or darker than the next.
  sandColor *= 0.85 + 0.3 * hash(grainCell + 17.0);

  // Relief: the heaps' height is the sand's amount; its slope, measured a
  // state cell either side, tilts the surface toward or away from a light
  // at the upper left.
  vec2 cellSize = 1.0 / sizeCells;
  float slopeX = texture(uState, vUv + vec2(cellSize.x, 0.0)).a - texture(uState, vUv - vec2(cellSize.x, 0.0)).a;
  float slopeY = texture(uState, vUv + vec2(0.0, cellSize.y)).a - texture(uState, vUv - vec2(0.0, cellSize.y)).a;
  float lit = 1.0 + uAcousticRelief * clamp(dot(vec2(slopeX, slopeY), vec2(-0.6, 0.6)), -0.6, 0.6);

  // The plate: brushed metal, a faint streak of grain along the width.
  float brushed = 0.96 + 0.08 * valueNoise(vec2(vUv.x * 3.0, vUv.y * uResolution.y * 0.25));
  vec3 plate = toLinear(uAcousticPlateColor) * brushed;
  // A soft shadow of the sand on the metal around the heaps.
  plate *= 1.0 - 0.35 * cover;

  // Sand over the plate, by grain.
  vec3 light = mix(plate, sandColor * lit, grain);

  // Back to display values, dithered.
  fragColor = vec4(dither(toDisplay(light), gl_FragCoord.xy), 1.0);
}
