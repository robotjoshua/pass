/**
 * @name Chromatic Evolution
 * @what A mosaic of tiny organisms, each a tile of one colour crossed by a
 *       soft stripe, that starts as random noise and slowly evolves into
 *       the picture: tiles that match the picture where they live breed
 *       into their neighbours, with small copying errors, until the image
 *       emerges over a minute or two, and adapts again when it changes.
 * @how  Natural selection on a lattice. Each cell holds a genome: a colour
 *       in OKLab, and a pattern gene, the strength and angle of a stripe
 *       across the tile. Its fitness is how closely that colour and stripe
 *       match the picture at four points inside the tile, measured in OKLab
 *       so that equal differences look equal. At random moments a cell is
 *       challenged by the mutated offspring of a neighbour (or of a distant
 *       cell, by migration, or of itself), and the offspring takes the cell
 *       with a chance that rises steeply with how much fitter it is (a Fermi
 *       rule, whose steepness is the selection pressure). Each organism's
 *       age is rounded to the half-float grid at random, so its small steps
 *       add up. A simplification: fitness is set by the picture directly,
 *       not by competition for food.
 * @interview Each tile carries a colour and a stripe as genes, and mutated
 *            offspring of its neighbours replace it with a probability that
 *            grows with how much closer they match the picture in OKLab, so
 *            the image evolves out of noise by selection alone.
 * @simulate 2 0.125
 * @outputs Image, Age
 */

#include "noise.glsl"
#include "color.glsl"
#include "half-float.glsl"

// How many times a second each cell is challenged by an offspring, on
// average. Higher evolves faster.
uniform float uEvolutionGenerations; // @ui label="Generations" group="Selection" min=0.1 max=20 step=0.1 default=0.7

// How far an offspring's genes stray from its parent's.
uniform float uEvolutionMutation; // @ui label="Mutation" group="Selection" min=0 max=1 step=0.01 default=0.35

// How strictly fitness decides who wins. Low lets poorer tiles survive by
// chance, so the picture stays loose and lively; high locks in every gain.
uniform float uEvolutionPressure; // @ui label="Pressure" group="Selection" min=0 max=1 step=0.01 default=0.55

// The chance that a challenger comes from far away instead of from next
// door, which carries good colours across the frame.
uniform float uEvolutionMigration; // @ui label="Migration" group="Selection" min=0 max=0.5 step=0.005 default=0.04

// How far a migrant can come from, in frame heights.
uniform float uEvolutionRange; // @ui label="Range" group="Selection" min=0.02 max=0.5 step=0.01 default=0.15

// Whether the stripe gene evolves at all. Off: flat tiles of colour.
uniform bool uEvolutionPattern; // @ui label="Pattern gene" group="Selection" default=true

// How varied the starting noise is, from muted greys to stronger colour.
uniform float uEvolutionNoiseColor; // @ui label="Starting colour" group="Selection" min=0 max=1 step=0.01 default=0.35

// Picks a different starting population.
uniform int uEvolutionSeed; // @ui label="Seed" group="Selection" min=0 max=999 default=12

// How wide the gap between tiles is, as a share of a tile.
uniform float uEvolutionGap; // @ui label="Gap" group="Picture" min=0 max=0.4 step=0.01 default=0.07

// How round the tiles' corners are.
uniform float uEvolutionRoundness; // @ui label="Roundness" group="Picture" min=0 max=1 step=0.01 default=0.4

// The colour between the tiles.
uniform vec3 uEvolutionGround; // @ui label="Ground" group="Colour" default=#e9e5dc

// How much of that colour shows between the tiles: 0 shows each tile's
// own colour, darkened, as a shadowed joint; 1 the ground colour.
uniform float uEvolutionGroundAmount; // @ui label="Ground amount" group="Colour" min=0 max=1 step=0.01 default=0

// How hard the pointer pushes evolution: tiles under it are challenged
// many times faster. 0 ignores the pointer.
uniform float uEvolutionPointer; // @ui label="Pointer" group="Selection" min=0 max=1 step=0.01 default=0.5

// Two pi.
const float TAU = 6.2831853;

// The four points inside a tile where fitness is measured, a quarter of a
// tile from its middle each way.
const vec2 PROBES[4] = vec2[4](vec2(-0.25, -0.25), vec2(0.25, -0.25), vec2(-0.25, 0.25), vec2(0.25, 0.25));

// A random number 0-1 for a cell on this step, with a salt for each draw.
float cellRandom(ivec2 cell, int salt) {
  // Fold the step, the salt and both coordinates into one number. Each step
  // has room for 32 salts, more than the shader uses, so no salt on one step
  // repeats a salt of the next.
  uint mixed = scramble(uint(uStep) * 32u + uint(salt));
  mixed = scramble(uint(cell.y) ^ mixed);
  mixed = scramble(uint(cell.x) ^ mixed);
  // Scale it down to 0-1.
  return float(mixed) / 4294967295.0;
}

// A random number with a bell-shaped spread (mean 0, spread 1), from two
// even ones by the Box-Muller method.
float bellRandom(ivec2 cell, int salt) {
  // Keep the first above zero so its logarithm is finite.
  float first = max(cellRandom(cell, salt), 1.0e-6);
  float second = cellRandom(cell, salt + 1);
  return sqrt(-2.0 * log(first)) * cos(TAU * second);
}

// How a genome looks at a point inside its tile, in OKLab: its colour,
// lightened or darkened by its stripe. `genome` is the colour, `pattern`
// is the stripe's strength (x) and angle in turns (y).
vec3 phenotype(vec3 genome, vec2 pattern, vec2 inside) {
  // The stripe runs across the tile in the gene's direction: one soft
  // light band and one dark band per tile.
  vec2 across = vec2(cos(TAU * pattern.y), sin(TAU * pattern.y));
  float stripe = sin(TAU * dot(inside, across));
  return vec3(genome.x + pattern.x * stripe, genome.yz);
}

// How badly a genome fits the picture at a tile: the mean squared OKLab
// difference at the four probe points. 0 is a perfect match.
float misfit(vec3 genome, vec2 pattern, vec3 targets[4]) {
  float total = 0.0;
  for (int index = 0; index < 4; index++) {
    // The difference between what the organism shows and the picture.
    vec3 difference = phenotype(genome, pattern, PROBES[index]) - targets[index];
    total += dot(difference, difference);
  }
  return total * 0.25;
}

// The cell a challenger comes from: a neighbour, a migrant from further
// off, or the cell itself (an offspring of its own).
ivec2 challengerCell(ivec2 cell, ivec2 size) {
  float pick = cellRandom(cell, 2);
  // Migration: anywhere within the range, round on screen.
  if (pick < uEvolutionMigration) {
    float radius = uEvolutionRange * float(size.y) * sqrt(cellRandom(cell, 3));
    float angle = TAU * cellRandom(cell, 4);
    return clamp(cell + ivec2(round(radius * vec2(cos(angle), sin(angle)))), ivec2(0), size - 1);
  }
  // One time in five, a mutant of itself.
  if (pick < uEvolutionMigration + 0.2) {
    return cell;
  }
  // Otherwise one of the eight neighbours, held inside the frame.
  int which = int(floor(cellRandom(cell, 5) * 8.0));
  ivec2 offset = ivec2(which % 3 - 1, which / 3 - 1);
  // The ninth slot of the 3 by 3 would be the cell itself; use the last
  // corner instead so all eight neighbours are equally likely.
  offset = (which == 4) ? ivec2(1, 1) : offset;
  return clamp(cell + offset, ivec2(0), size - 1);
}

void main() {
  // State (RGBA16F, an eighth of the frame each way, one cell a tile):
  //   rgb the colour gene in OKLab: lightness 0..1, the two hues -0.4..0.4
  //   a   age of the organism here, seconds, 0..3000
  // State 2:
  //   r stripe strength 0..0.35   g stripe angle, turns 0..1   b unused   a unused
  ivec2 size = textureSize(uState, 0);
  ivec2 cell = ivec2(gl_FragCoord.xy);

  // Step 0: a population of random colours and no stripes.
  if (uStep == 0) {
    // Random numbers for this cell, moved by the seed.
    vec2 seedOffset = vec2(float(uEvolutionSeed) * 11.3, float(uEvolutionSeed) * 5.9);
    float lightness = mix(0.35, 0.88, hash(vec2(cell) + seedOffset));
    float hueA = (hash(vec2(cell) + seedOffset + 13.0) - 0.5) * 0.25 * uEvolutionNoiseColor;
    float hueB = (hash(vec2(cell) + seedOffset + 29.0) - 0.5) * 0.25 * uEvolutionNoiseColor;
    fragColor = vec4(lightness, hueA, hueB, 0.0);
    fragState2 = vec4(0.0, hash(vec2(cell) + seedOffset + 41.0), 0.0, 0.0);
    return;
  }

  // Later steps: perhaps a challenge, then ageing.
  if (uStep > 0) {
    vec4 here = texelFetch(uState, cell, 0);
    vec4 herePattern = texelFetch(uState2, cell, 0);
    vec2 place = (vec2(cell) + 0.5) / vec2(size);

    // The chance this cell is challenged on this step: the generations a
    // second times the step's length, raised under the pointer (ignored
    // at the centre, where it rests before it ever moves).
    float rate = uEvolutionGenerations;
    vec2 fromCentre = uMouse - 0.5;
    if (uEvolutionPointer > 0.0 && dot(fromCentre, fromCentre) > 0.000004) {
      float aspect = float(size.x) / float(size.y);
      vec2 toPointer = (place - uMouse) * vec2(aspect, 1.0);
      rate *= 1.0 + 20.0 * uEvolutionPointer * exp(-dot(toPointer, toPointer) / 0.006);
    }
    bool challenged = cellRandom(cell, 0) < rate * uDelta;

    // Age goes up by the step's length. A half float cannot hold steps
    // this small once the age passes a few seconds, so before it is stored
    // the age is rounded to the half-float grid at random, up or down in
    // proportion to how near each neighbour is, which keeps time on
    // average at every age.
    float aged = here.a + uDelta;

    if (challenged) {
      // The picture at the four probe points of this tile, in OKLab.
      vec3 targets[4];
      for (int index = 0; index < 4; index++) {
        // Read at the picture's own size, since this read sits in a loop.
        vec2 probe = place + PROBES[index] / vec2(size);
        targets[index] = displayToOklab(clamp(textureLod(uInput, probe, 0.0).rgb, 0.0, 1.0));
      }

      // The challenger's parent and its genes.
      ivec2 parentCell = challengerCell(cell, size);
      vec4 parent = texelFetch(uState, parentCell, 0);
      vec4 parentPattern = texelFetch(uState2, parentCell, 0);

      // Mutation: the offspring's genes stray from its parent's by bell-
      // shaped random amounts. A twentieth of OKLab's lightness range at
      // full mutation, less in hue, which the eye reads more finely.
      float spread = uEvolutionMutation * 0.05;
      vec3 childColor = parent.rgb + vec3(bellRandom(cell, 6), bellRandom(cell, 8) * 0.6, bellRandom(cell, 10) * 0.6) * spread;
      vec2 childPattern = parentPattern.rg + vec2(bellRandom(cell, 12) * spread, bellRandom(cell, 14) * spread * 1.5);
      // Keep the genes in their ranges; the angle goes round.
      childColor = clamp(childColor, vec3(0.0, -0.4, -0.4), vec3(1.0, 0.4, 0.4));
      childPattern = vec2(uEvolutionPattern ? clamp(childPattern.x, 0.0, 0.35) : 0.0, fract(childPattern.y));

      // Selection: how much better the offspring fits here than the
      // incumbent does, and the Fermi chance that it takes the cell. The
      // pressure sets the steepness, from a near coin toss to near certain.
      float incumbentMisfit = misfit(here.rgb, uEvolutionPattern ? herePattern.rg : vec2(0.0), targets);
      float childMisfit = misfit(childColor, childPattern, targets);
      float steepness = mix(20.0, 4000.0, uEvolutionPressure * uEvolutionPressure);
      float takes = 1.0 / (1.0 + exp(clamp((childMisfit - incumbentMisfit) * steepness, -30.0, 30.0)));
      if (cellRandom(cell, 16) < takes) {
        // The offspring is a new organism: its age starts again.
        fragColor = vec4(childColor, 0.0);
        fragState2 = vec4(childPattern, 0.0, 0.0);
        return;
      }
    }

    // No change of organism: it just grows older. The age in range, rounded
    // to the half-float grid with this cell's random number for the age.
    float storedAge = halfRound(clamp(aged, 0.0, 3000.0), cellRandom(cell, 1));
    // Store the unchanged genes and the new age.
    fragColor = vec4(here.rgb, storedAge);
    fragState2 = herePattern;
    return;
  }

  // The picture. Which tile this pixel is in, and where inside it (each
  // way -0.5 to 0.5).
  vec2 tilePosition = vUv * vec2(size);
  ivec2 tile = clamp(ivec2(floor(tilePosition)), ivec2(0), size - 1);
  vec2 inside = fract(tilePosition) - 0.5;
  vec4 genome = texelFetch(uState, tile, 0);
  vec4 pattern = texelFetch(uState2, tile, 0);

  // Age output: how long the organism in this tile has lived, in seconds.
  if (uOutput == 1) {
    fragColor = vec4(genome.a, 0.0, 0.0, 1.0);
    return;
  }

  // The organism's colour at this point of its tile, with its stripe.
  vec3 organism = phenotype(genome.rgb, uEvolutionPattern ? pattern.rg : vec2(0.0), inside);
  vec3 light = oklabToLight(organism);

  // The tile's outline: a rounded square inset by half the gap. Its
  // distance is negative inside; one pixel of softness keeps it smooth.
  float tilePixels = uResolution.y / float(size.y);
  float corner = uEvolutionRoundness * 0.3;
  vec2 fromEdge = abs(inside) - (0.5 - 0.5 * uEvolutionGap - corner);
  float outline = length(max(fromEdge, 0.0)) + min(max(fromEdge.x, fromEdge.y), 0.0) - corner;
  float within = 1.0 - smoothstep(-0.5 / tilePixels, 0.5 / tilePixels, outline);

  // The joint between tiles: this tile's colour in shadow, or the ground.
  light = max(light, 0.0);
  vec3 joint = mix(light * 0.45, toLinear(uEvolutionGround), uEvolutionGroundAmount);
  // The tile over its joint.
  light = mix(joint, light, within);

  // Back to display values, dithered.
  fragColor = vec4(dither(clamp(toDisplay(light), 0.0, 1.0), gl_FragCoord.xy), 1.0);
}
