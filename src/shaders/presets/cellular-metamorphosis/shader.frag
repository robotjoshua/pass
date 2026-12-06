/**
 * @name Cellular Metamorphosis
 * @what The picture turns into living tissue. Its tones become a skin of
 *       cells: pale areas break into scattered spots, middle tones into
 *       worm-like stripes and dark areas into a dense labyrinth with holes,
 *       so the picture still reads, as a halftone that grows. A slow tide
 *       moves every tone along that scale, and the tissue changes form.
 * @how  A Gray-Scott reaction-diffusion system: two chemicals spread at
 *       different speeds, one feeds on the other, and the pattern that
 *       settles depends on the feed and kill rates. Here the kill rate is set
 *       per pixel from the picture's tone, along a path through Pearson's
 *       map of Gray-Scott patterns from empty through spots, stripes and
 *       labyrinths to holes, and a slow oscillation shifts the whole path.
 *       The diffusion is scaled to the state's size so a cell is the same
 *       size in the frame at every quality, up to the largest size a stable
 *       explicit step allows. The tissue is shaded with a soft relief from
 *       the chemical's slope.
 * @interview Cellular Metamorphosis is Gray-Scott reaction-diffusion whose
 *            kill rate is read from the picture's tone, so each tone settles
 *            into a different pattern from Pearson's map, and a slow drift of
 *            that rate makes the tissue morph from spots to stripes to
 *            labyrinths.
 * @simulate 12 0.5
 * @outputs Image, Density
 */

#include "noise.glsl"
#include "color.glsl"

// The size of one cell of tissue, from one spot or stripe to the next, as a
// share of the frame's height.
uniform float uMetamorphosisCellSize; // @ui label="Cell size" group="Tissue" min=0.008 max=0.04 step=0.001 default=0.018

// Moves every tone along the scale of forms: below 0 the tissue thins
// toward spots, above 0 it thickens toward labyrinths and holes.
uniform float uMetamorphosisForm; // @ui label="Form" group="Tissue" min=-1 max=1 step=0.01 default=0

// How far the slow tide carries the forms back and forth. 0 holds them.
uniform float uMetamorphosisDrift; // @ui label="Drift" group="Tissue" min=0 max=1 step=0.01 default=0.25

// How long one tide takes, in seconds.
uniform float uMetamorphosisCycle; // @ui label="Cycle" group="Tissue" min=10 max=240 step=1 default=90

// How hard the picture's tones are pushed apart before they choose a
// form: high gives each area one clear pattern.
uniform float uMetamorphosisContrast; // @ui label="Contrast" group="Picture" min=0.5 max=3 step=0.01 default=1.2

// Off: dark tones grow the densest tissue. On: light tones do.
uniform bool uMetamorphosisInvert; // @ui label="Invert" group="Picture" default=false

// Picks a different scatter of first cells.
uniform int uMetamorphosisSeed; // @ui label="Seed" group="Picture" min=0 max=999 default=3

// The colour of the tissue where the picture gives none.
uniform vec3 uMetamorphosisInkColor; // @ui label="Tissue" group="Colour" default=#2a2622

// The colour of the ground between cells.
uniform vec3 uMetamorphosisPaperColor; // @ui label="Ground" group="Colour" default=#ece6da

// How much the tissue takes its colour from the picture: 0 one ink, 1 the
// picture's own colours, deepened.
uniform float uMetamorphosisPictureColor; // @ui label="Picture colour" group="Colour" min=0 max=1 step=0.01 default=0.6

// How strongly the tissue is lit from the upper left, as a soft relief.
uniform float uMetamorphosisRelief; // @ui label="Relief" group="Colour" min=0 max=1 step=0.01 default=0.35

// The feed rate of Gray-Scott, held fixed: along it the kill rates below
// pass through every form (from the parameter map of Pearson, 1993).
const float FEED = 0.037;

// The kill rate for the palest tone (no tissue survives) and for the
// darkest (a solid sheet with holes). Spots sit near 0.0625, stripes near
// 0.0605 and labyrinths near 0.0585.
const float KILL_PALE = 0.066;
const float KILL_DARK = 0.0575;

// The diffusion speeds of the two chemicals in cells squared per step at
// full strength (the second spreads at half the speed of the first, which
// is what makes Turing patterns). 1 is the most a nine-point step keeps
// stable.
const float SPREAD_A = 1.0;
const float SPREAD_B = 0.5;

// At full diffusion one cell of tissue spans about nine state cells; the
// Cell size control scales the diffusion down from there.
const float CELLS_AT_FULL_SPREAD = 9.0;

// The state's size in cells, read once at the start of main.
ivec2 stateSize;

// State, one texture (RGBA16F, the state's size):
//   r  chemical A, the food, 0 to 1 (1 where nothing grows)
//   g  chemical B, the tissue, 0 to 1 (about 0.25 to 0.4 in living cells)
//   b, a  unused
//
// Steps: 0 seeds a stipple of B from the picture; every later step is one
// Gray-Scott step of length 1 in its own time units.

// How dense the tissue should be at a place, 0 (none) to 1 (solid), from
// the picture's tone.
float densityAt(vec2 uv) {
  // Perceived brightness of the picture here.
  float brightness = luminance(texture(uInput, uv).rgb);
  // Dark tones grow dense tissue, unless inverted.
  float density = uMetamorphosisInvert ? brightness : 1.0 - brightness;
  // Push the tones apart around the middle grey.
  return clamp((density - 0.5) * uMetamorphosisContrast + 0.5, 0.0, 1.0);
}

// One Gray-Scott step for this cell.
vec4 reactionStep(ivec2 cell) {
  // The two chemicals here.
  vec2 here = texelFetch(uState, cell, 0).rg;
  // The Laplacian: how much each chemical here differs from its
  // surroundings. Nine points: the four sides weigh 0.2 and the four
  // corners 0.05, which keeps the spread round rather than square.
  vec2 laplacian = -here;
  for (int dy = -1; dy <= 1; dy++) {
    for (int dx = -1; dx <= 1; dx++) {
      // The weight of this neighbour (the centre is counted above).
      float weight = (dx == 0 || dy == 0) ? 0.2 : 0.05;
      weight = (dx == 0 && dy == 0) ? 0.0 : weight;
      // Edges clamp: the border behaves like a mirror, with no seam.
      laplacian += weight * texelFetch(uState, clamp(cell + ivec2(dx, dy), ivec2(0), stateSize - 1), 0).rg;
    }
  }

  // Scale the diffusion so a cell of tissue spans the chosen share of the
  // frame: the pattern's size grows with the square root of the diffusion.
  // Capped at 1, the stable limit. Kept above 0.45, about six state cells
  // a pattern, because finer patterns line up with the grid of cells; in a
  // small state the tissue is then a little coarser than asked.
  float cellsWanted = uMetamorphosisCellSize * float(stateSize.y);
  float spread = clamp(pow(cellsWanted / CELLS_AT_FULL_SPREAD, 2.0), 0.45, 1.0);

  // The slow tide, in the simulation's own seconds: a sine that carries the
  // forms back and forth once a Cycle.
  float tide = uMetamorphosisDrift * 0.5 * sin(6.28318530718 * uTime / uMetamorphosisCycle);
  // This place's position on the scale of forms.
  float form = clamp(densityAt(vUv) + uMetamorphosisForm * 0.5 + tide, 0.0, 1.0);
  // Its kill rate.
  float kill = mix(KILL_PALE, KILL_DARK, form);

  // The reaction: B eats A, and needs two of itself to do it (A + 2B ->
  // 3B), so it grows only where it is already gathered.
  float reaction = here.r * here.g * here.g;
  // A is fed back toward 1 at the feed rate; B is removed at feed + kill.
  float nextA = here.r + SPREAD_A * spread * laplacian.r - reaction + FEED * (1.0 - here.r);
  float nextB = here.g + SPREAD_B * spread * laplacian.g + reaction - (FEED + kill) * here.g;
  // Both stay in 0-1, which they never leave when stable; the clamp is a
  // guard.
  return vec4(clamp(nextA, 0.0, 1.0), clamp(nextB, 0.0, 1.0), 0.0, 1.0);
}

// The starting state: clean food everywhere, and clumps of tissue seeds,
// most where the tissue will be densest, so the picture is there from the
// first frame as a mottled grain.
vec4 startingState(ivec2 cell) {
  // The size of a cell of tissue, in state cells, for sizing the clumps.
  float cellsWanted = max(uMetamorphosisCellSize * float(stateSize.y), 2.0);
  // Smooth noise with blobs about half a cell of tissue across, moved by
  // the seed; a clump is too big to be dissolved by the spread at once.
  float clump = valueNoise(vec2(cell) / (cellsWanted * 0.6) + float(uMetamorphosisSeed) * 7.31);
  // A clump is seeded where the noise is under the density, so dark areas
  // are seeded thickly and pale ones sparsely.
  float seeded = step(clump, densityAt(vUv) * 0.6);
  // Inside a seed, the usual Gray-Scott starting mixture: half the food
  // and a quarter of tissue.
  return mix(vec4(1.0, 0.0, 0.0, 1.0), vec4(0.5, 0.25, 0.0, 1.0), seeded);
}

// The picture: tissue over the ground, shaded as a soft relief, or B as
// the Density field.
vec4 picture() {
  // The size of one state cell, as a share of the frame.
  vec2 texel = 1.0 / vec2(stateSize);
  // The tissue chemical here, blended between cells so the edges are
  // smooth.
  float tissue = texture(uState, vUv).g;
  if (uOutput == 1) {
    // Density: living tissue sits around 0.3, so 0.3 reads as full.
    return vec4(tissue / 0.3, 0.0, 0.0, 1.0);
  }
  // How much of this pixel is tissue: B rises from about 0.1 at a cell's
  // rim to 0.3 in its body. A soft step makes a crisp but smooth edge.
  float cover = smoothstep(0.1, 0.24, tissue);

  // The slope of B across the frame, from the cells either side, for the
  // relief.
  float right = texture(uState, vUv + vec2(texel.x, 0.0)).g;
  float left = texture(uState, vUv - vec2(texel.x, 0.0)).g;
  float up = texture(uState, vUv + vec2(0.0, texel.y)).g;
  float down = texture(uState, vUv - vec2(0.0, texel.y)).g;
  vec2 slope = vec2(right - left, up - down);
  // How much this point faces a light from the upper left: positive where
  // the tissue rises toward the light. 6 sets how steep the relief looks.
  float facing = dot(slope, normalize(vec2(-1.0, 1.0))) * 6.0;
  // Lift the lit side and darken the far side, gently.
  float shade = 1.0 + clamp(facing, -1.0, 1.0) * uMetamorphosisRelief * 0.35;

  // The picture's colour here, as OKLab, with its lightness lowered so the
  // tissue reads as a deeper version of the picture.
  vec3 pictureLab = displayToOklab(texture(uInput, vUv).rgb);
  pictureLab.x = mix(pictureLab.x, 0.25, 0.55);
  // The tissue's colour: the ink, moved toward the deepened picture colour.
  vec3 tissueLab = mix(displayToOklab(uMetamorphosisInkColor), pictureLab, uMetamorphosisPictureColor);
  vec3 tissueLight = max(oklabToLight(tissueLab), 0.0) * shade;

  // The ground, also lifted a little by the relief so rims catch light.
  vec3 groundLight = toLinear(uMetamorphosisPaperColor);
  // Tissue over ground, mixed as light.
  vec3 light = mix(groundLight, tissueLight, cover);
  // Back to display values, dithered against banding.
  return vec4(dither(toDisplay(light), floor(gl_FragCoord.xy)), 1.0);
}

void main() {
  // The state's size, which is not the frame's (see @simulate).
  stateSize = textureSize(uState, 0);
  // The cell this draw writes, during a step.
  ivec2 cell = ivec2(gl_FragCoord.xy);
  if (uStep == 0) {
    // Step 0: the first seeds.
    fragColor = startingState(cell);
    return;
  }
  if (uStep > 0) {
    // A step of the reaction.
    fragColor = reactionStep(cell);
    return;
  }
  // The picture draw.
  fragColor = picture();
}
