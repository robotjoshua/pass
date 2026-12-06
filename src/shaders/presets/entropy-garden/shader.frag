/**
 * @name Entropy Garden
 * @what Frost-like crystals grow out of the bright places of the picture,
 *       branch into the dark, grey with age and crumble to ash, and new
 *       seeds take their place. Balance tips the garden between growth and
 *       entropy.
 * @how  Diffusion-limited growth on a lattice. Each cell holds solid
 *       crystal, partial mass, dissolved material (solute), ash and the age
 *       of its crystal. Solute diffuses every step and is replenished by the
 *       picture's brightness, more where it is bright and a little in the
 *       dark; it is rounded to the half-float grid at random, so that slow
 *       replenishing adds up. A cell beside young crystal takes solute in
 *       proportion to what it finds, so tips that reach fresh solute
 *       outgrow the sheltered places between them and the crystal branches;
 *       when its mass is full it turns solid. New crystals nucleate at
 *       random where solute is rich and the picture bright. Crystal ages in
 *       quarter seconds; past middle age it stops feeding growth, and at
 *       the end of its life it crumbles to ash, which blocks growth for a
 *       few seconds as it settles. The simplifications: growth is a
 *       deterministic accumulation with a random rate per cell rather than
 *       random walkers, and the growth rate scales with the square root of
 *       the state's height, a compromise between keeping the crystals'
 *       shape and their speed across qualities.
 * @interview Entropy Garden is diffusion-limited growth with a lifespan:
 *            solute diffuses from the picture's bright places, sticks where
 *            it meets young crystal so tips outrun the gaps and branch, and
 *            every crystal crumbles to ash at the end of its life, so growth
 *            and entropy hold the garden in balance.
 * @simulate 8 0.5
 * @outputs Image, Age
 */

#include "noise.glsl"
#include "color.glsl"
#include "half-float.glsl"

// How the garden leans: toward 0 crystals grow slowly and die young, toward
// 1 they grow fast and live long; at 1 nothing dies.
uniform float uGardenBalance; // @ui label="Balance" group="Garden" min=0 max=1 step=0.01 default=0.55

// How fast crystal grows, roughly in frame heights per second at the tips.
uniform float uGardenGrowth; // @ui label="Growth speed" group="Garden" min=0.005 max=0.1 step=0.001 default=0.03

// How strongly tips outgrow the crowded places between them: 0 grows
// compact, plump crystals, 1 thin, far-reaching branches.
uniform float uGardenBranching; // @ui label="Branching" group="Garden" min=0 max=1 step=0.01 default=0.6

// The crystal habit: 0 grows on diagonals too, like frost ferns, 1 only
// straight across and down, like needles.
uniform float uGardenCrystal; // @ui label="Crystal" group="Garden" min=0 max=1 step=0.01 default=0

// How often new crystals start on the picture's bright places.
uniform float uGardenSeeds; // @ui label="Seeds" group="Garden" min=0.05 max=1 step=0.01 default=0.4

// Seconds a crystal lives at the middle of the Balance range before it
// crumbles to ash.
uniform float uGardenLifetime; // @ui label="Old age" group="Entropy" min=2 max=60 step=0.5 default=14

// How readily a moved pointer seeds new crystal under it.
uniform float uGardenPointer; // @ui label="Pointer" group="Garden" min=0 max=1 step=0.01 default=0.5

// Chooses where the first seeds fall; read only when the garden restarts.
uniform int uGardenSeed; // @ui label="Seed" group="Garden" min=0 max=999 default=5

// The colour of young crystal.
uniform vec3 uGardenCrystalColor; // @ui label="Crystal" group="Colour" default=#eef1f2

// The colour crystal fades to as it ages, and the tint of its ash.
uniform vec3 uGardenOldColor; // @ui label="Old growth" group="Colour" default=#7e8790

// The colour of the bare ground.
uniform vec3 uGardenGroundColor; // @ui label="Ground" group="Colour" default=#181b1f

// How much of the picture shows through the ground.
uniform float uGardenPicture; // @ui label="Picture" group="Colour" min=0 max=1 step=0.01 default=0.25

// The solute the darkest places still give, so branches can reach into them.
const float DARK_SUPPLY = 0.3;
// Ages are counted in quarter seconds, which half floats hold exactly.
const float AGE_TICK = 0.25;
// The oldest age kept, in seconds, far below the half float limit.
const float AGE_LIMIT = 500.0;
// The state height the growth rate is tuned at (the state of a 960 by 540 frame).
const float REFERENCE_HEIGHT = 270.0;

// The size of the state in cells, read once in main.
ivec2 stateSize;

// A random number in 0..1 for this cell and step; salt picks one stream.
float randomAt(ivec2 cell, uint salt) {
  // Mix the cell's index with the step number and the salt into one hash.
  uint mixed = scramble((uint(cell.x) + 4096u * uint(cell.y)) ^ scramble(uint(uStep) * 8u + salt));
  // Turn the 32-bit hash into a fraction.
  return float(mixed) / 4294967295.0;
}

// How bright the picture is here, eased so near-black counts as nothing.
float brightAt(vec2 uv) {
  // Ease the picture's luminance from 0.08 (nothing) to 0.7 (full).
  return smoothstep(0.08, 0.7, luminance(texture(uInput, uv).rgb));
}

// One cell of the state; the border repeats its edge cells.
vec4 readCell(ivec2 cell) {
  // Clamp to the state so the border reads its nearest cell.
  return texelFetch(uState, clamp(cell, ivec2(0), stateSize - 1), 0);
}

// One step of growth, ageing and decay for this cell.
// State (RGBA16F): r mass 0..0.99, or 1 for solid crystal   g solute 0..1
//                  b ash 0..1                                a age of the crystal, seconds 0..500
vec4 gardenStep(ivec2 cell) {
  // This cell as it was.
  vec4 here = texelFetch(uState, cell, 0);
  // How fast crystals age toward death: 0 when Balance is 1.
  float entropyScale = 2.0 * (1.0 - uGardenBalance);
  // A crystal's life in seconds at this Balance, never divided by zero.
  float lifeSpan = uGardenLifetime / max(entropyScale, 0.001);
  // Solid neighbours that share an edge with this cell.
  float orthogonal = 0.0;
  // Solid neighbours that touch this cell at a corner.
  float diagonal = 0.0;
  // Edge neighbours young enough to still feed growth.
  float youngOrthogonal = 0.0;
  // Corner neighbours young enough to still feed growth.
  float youngDiagonal = 0.0;
  // The neighbours' solute, weighted for a nine-point average.
  float soluteAround = 0.0;
  // Visit the eight neighbours.
  for (int dy = -1; dy <= 1; dy++) {
    // Each column of the three-by-three block.
    for (int dx = -1; dx <= 1; dx++) {
      // Skip the cell itself.
      if (dx == 0 && dy == 0) continue;
      // Read the neighbour.
      vec4 there = readCell(cell + ivec2(dx, dy));
      // True for the four neighbours that share an edge.
      bool side = dx == 0 || dy == 0;
      // 1 where the neighbour is solid crystal.
      float isSolid = step(0.999, there.r);
      // Count it among the edge neighbours...
      orthogonal += side ? isSolid : 0.0;
      // ...or among the corner neighbours.
      diagonal += side ? 0.0 : isSolid;
      // Crystal past about half its life stops feeding growth, so old
      // crystal does not creep on forever.
      float young = isSolid * (1.0 - smoothstep(0.35, 0.6, there.a / lifeSpan));
      // Young edge neighbours.
      youngOrthogonal += side ? young : 0.0;
      // Young corner neighbours.
      youngDiagonal += side ? 0.0 : young;
      // Weight edges 0.2 and corners 0.05, which sum to one.
      soluteAround += (side ? 0.2 : 0.05) * there.g;
    }
  }
  // The state's height in cells, the unit frame sizes are measured in.
  float height = float(stateSize.y);
  // How bright the picture is here.
  float bright = brightAt(vUv);
  // How fast crystal grows and seeds at this Balance: 0.5 to 1.5.
  float growthScale = 0.5 + uGardenBalance;
  // Ash settles with a time constant of three seconds.
  float ash = here.b * exp(-uDelta / 3.0);
  // The crystal's age so far.
  float age = here.a;
  // Solid crystal ages and, at the end of its life, crumbles.
  if (here.r >= 0.999) {
    // Steps in one quarter second at this step size.
    int stepsPerTick = max(int(AGE_TICK / uDelta + 0.5), 1);
    // Add a quarter second once every quarter second, so the age stays exact.
    if (uStep % stepsPerTick == 0) {
      // Older by a quarter second, kept below the limit.
      age = min(age + AGE_TICK, AGE_LIMIT);
    }
    // Each patch of crystal dies a little earlier or later than the next, so
    // it crumbles in pieces rather than all at once.
    float deathAge = lifeSpan * mix(0.7, 1.3, valueNoise(vUv * 14.0 + 3.7));
    // A grain or a thin end with at most one solid neighbour falls once it
    // is middle-aged, so no stray fragments linger.
    float alone = step(7.0, 8.0 - orthogonal - diagonal) * step(0.5 * deathAge, age);
    // At the end of its life the crystal turns to ash and gives no solute.
    if (age >= deathAge || alone > 0.5) {
      // Empty, no solute, full ash, no age.
      return vec4(0.0, 0.0, 1.0, 0.0);
    }
    // Otherwise it stays solid, holds no solute and keeps its age.
    return vec4(1.0, 0.0, ash, age);
  }
  // Solute spreads: move nine tenths of the way to the neighbours' average.
  float solute = mix(here.g, soluteAround, 0.9);
  // What the picture gives here: a little in the dark, full where bright.
  float supply = mix(DARK_SUPPLY, 1.0, bright);
  // Solute is slowly restored toward that supply, not under fresh ash.
  solute = mix(solute, supply, 0.002 * (1.0 - ash));
  // Contact with young crystal: edges count fully, corners by the habit,
  // and fresh ash stops anything sticking.
  float attach = (youngOrthogonal + youngDiagonal * mix(0.7, 0.0, uGardenCrystal)) * (1.0 - smoothstep(0.1, 0.3, ash));
  // How crowded by crystal this cell is.
  float crowd = orthogonal + diagonal;
  // Cells beside a single tip grow faster than cells in a crowded corner.
  float tipBias = mix(1.0, 1.0 / max(crowd, 1.0), uGardenBranching);
  // This step's growth rate, with a random factor per cell for an
  // irregular, natural edge.
  float rate = uGardenGrowth * sqrt(height * REFERENCE_HEIGHT) * uDelta * growthScale * 2.0 * randomAt(cell, 3u);
  // Solute taken from this cell: more where it is rich, never more than there is.
  float absorbed = min(solute, rate * min(attach, 2.0) * tipBias * clamp(solute, 0.0, 1.0));
  // Mass builds where crystal touches; away from it partial mass wastes away.
  float mass = attach > 0.0 ? here.r + absorbed * 4.0 : here.r * 0.99;
  // The solute taken is gone from the liquid.
  solute -= absorbed;
  // New crystal starts at random where solute is rich and the picture
  // bright, at a rate per area of the frame, never under fresh ash.
  float nucleate = (1.0 - ash) * uGardenSeeds * 0.15 / (height * height) * solute * solute * bright * bright * growthScale;
  // The pointer's offset from the centre, where it rests.
  vec2 fromCentre = uMouse - 0.5;
  // 1 once the pointer has been moved, so a still or export is untouched.
  float moved = step(0.000004, dot(fromCentre, fromCentre));
  // Distance to the pointer in units of 0.02 frame heights.
  vec2 away = (vUv - uMouse) * vec2(float(stateSize.x) / height, 1.0) / 0.02;
  // A moved pointer seeds crystal in a small soft spot under it.
  nucleate += moved * uGardenPointer * 0.004 * exp(-dot(away, away));
  // A full cell, or a new seed, becomes solid crystal of age zero.
  if (mass >= 1.0 || randomAt(cell, 2u) < nucleate) {
    // Solid, no solute, keeping its ash, newborn.
    return vec4(1.0, 0.0, ash, 0.0);
  }
  // The solute in range, rounded to the half-float grid at random: its slow
  // restoring toward the supply moves it by less than the grid's spacing in
  // one step, so plain rounding would undo it and solute used up would
  // never come back.
  float storedSolute = halfRound(clamp(solute, 0.0, 1.0), randomAt(cell, 4u));
  // Otherwise keep the partial mass, the solute and the ash, all in range.
  return vec4(clamp(mass, 0.0, 0.99), storedSolute, ash, 0.0);
}

// The garden at restart: a few seeds on the brightest places, and solute
// already at the supply the picture gives.
vec4 startingState(ivec2 cell) {
  // How bright the picture is here.
  float bright = brightAt(vUv);
  // A fixed random number for this cell, chosen by the seed.
  float chance = hash(vec2(cell) + float(uGardenSeed) * 13.1);
  // The state's height in cells.
  float height = float(stateSize.y);
  // Seeds per area of the frame, strongly favouring bright places.
  float seeded = step(chance, uGardenSeeds * 50.0 / (height * height) * bright * bright * bright);
  // Seeds are solid; everywhere else holds the supply as solute.
  return vec4(seeded, (1.0 - seeded) * mix(DARK_SUPPLY, 1.0, bright), 0.0, 0.0);
}

// Draws the garden, or the Age field.
vec4 picture() {
  // The state, smoothly sampled so crystal edges are soft.
  vec4 state = texture(uState, vUv);
  // The Age output: seconds the crystal here has existed, 0 where empty.
  if (uOutput == 1) {
    // Read the nearest cell exactly, so ages are not blurred across edges.
    return vec4(texelFetch(uState, ivec2(vUv * vec2(stateSize)), 0).a, 0.0, 0.0, 1.0);
  }
  // How much crystal covers this pixel, softened at its edge.
  float crystal = smoothstep(0.8, 1.0, state.r);
  // How far through its life the crystal here is, 0..1.
  float oldness = clamp(state.a * max(2.0 * (1.0 - uGardenBalance), 0.001) / uGardenLifetime, 0.0, 1.0);
  // The picture in linear light.
  vec3 shown = toLinear(texture(uInput, vUv).rgb);
  // The ground with a little of the picture showing through.
  vec3 ground = toLinear(uGardenGroundColor) + shown * uGardenPicture * 0.4;
  // Ash lies on the ground as a faint stain of old growth.
  ground = mix(ground, toLinear(uGardenOldColor), state.b * 0.35);
  // Crystal fades from its young colour to old growth as it ages.
  vec3 crystalLight = mix(toLinear(uGardenCrystalColor), toLinear(uGardenOldColor), oldness);
  // Lay the crystal over the ground.
  vec3 light = mix(ground, crystalLight, crystal);
  // Back to display values, dithered against banding.
  return vec4(dither(toDisplay(light), floor(gl_FragCoord.xy)), 1.0);
}

void main() {
  // Read the state's size once; it shrinks at lower qualities.
  stateSize = textureSize(uState, 0);
  // The state cell this fragment writes during a step.
  ivec2 cell = ivec2(gl_FragCoord.xy);
  // Step 0 plants the first seeds.
  if (uStep == 0) {
    // The starting garden.
    fragColor = startingState(cell);
    // Nothing more this draw.
    return;
  }
  // Later steps grow, age and crumble.
  if (uStep > 0) {
    // One step of the garden.
    fragColor = gardenStep(cell);
    // Nothing more this draw.
    return;
  }
  // Step -1 draws the picture.
  fragColor = picture();
}
