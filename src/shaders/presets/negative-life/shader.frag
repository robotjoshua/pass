/**
 * @name Negative Life
 * @what Game of Life colonies live only in the picture's empty space. They
 *       start along the outlines of its forms, never enter them, roam the
 *       background as gliders and swarms, and wherever they pass the
 *       picture turns to its negative for a while. The ground's dominant
 *       tone counts as empty, so on a light picture they live in the light.
 * @how  Conway's Game of Life (born on three neighbours, survives on two or
 *       three) on a wrapped lattice, one generation every few steps. A cell
 *       on a form, a place whose tone differs from the ground by more than
 *       Shyness, is always dead. Small random soups are sown in three by
 *       three blocks just outside the forms, found by probing the picture a
 *       short reach away in eight directions, so colonies keep starting at
 *       the outlines. Cells age, and a colony older than its lifespan dies
 *       and cannot give birth, so still lifes give way and the space keeps
 *       changing. A trail that fades in seconds records where life has been;
 *       the picture is drawn as its negative under it. The simplifications:
 *       the ground's tone is judged from nine samples of the picture, and
 *       the forms are a threshold on tone rather than a segmentation.
 * @interview Negative Life is Conway's Game of Life confined to the picture's
 *            empty space: forms are cells that can never live, random soups
 *            are sown along their outlines, colonies age out so they keep
 *            moving, and every cell they pass reveals the picture's negative.
 * @simulate 1 0.25
 * @outputs Image, Mask
 */

#include "noise.glsl"
#include "color.glsl"

// Generations per second.
uniform float uNegativeSpeed; // @ui label="Generations" group="Life" min=2 max=30 step=1 default=12

// How far a tone may differ from the ground's before it counts as a form
// that life avoids: low keeps life to the emptiest places, high lets it
// cover all but the strongest forms.
uniform float uNegativeRepel; // @ui label="Shyness" group="Life" min=0.05 max=0.9 step=0.01 default=0.35

// How often new soups are sown along the outlines of the forms.
uniform float uNegativeSpawn; // @ui label="Spawning" group="Life" min=0 max=1 step=0.01 default=0.4

// How far outside a form its outline reaches, as a share of the frame height.
uniform float uNegativeReach; // @ui label="Reach" group="Life" min=0.005 max=0.08 step=0.001 default=0.03

// How many generations a colony lives before it dies of age.
uniform float uNegativeLifespan; // @ui label="Lifespan" group="Life" min=10 max=400 step=1 default=150

// How readily a moved pointer sows life under it.
uniform float uNegativePointer; // @ui label="Pointer" group="Life" min=0 max=1 step=0.01 default=0.5

// Chooses the first colonies; read only at restart.
uniform int uNegativeSeed; // @ui label="Seed" group="Life" min=0 max=999 default=3

// Seconds the trail of passing life takes to fade.
uniform float uNegativeFade; // @ui label="Trail" group="Trace" min=0.5 max=20 step=0.1 default=3

// How fully the picture turns to its negative under the trail.
uniform float uNegativeInvert; // @ui label="Negative" group="Trace" min=0 max=1 step=0.01 default=0.6

// The colour of living cells on a dark ground.
uniform vec3 uNegativeCellColor; // @ui label="Cells on dark" group="Colour" default=#ece6d8

// The colour of living cells on a light ground.
uniform vec3 uNegativeInkColor; // @ui label="Cells on light" group="Colour" default=#23262a

// The size of the state in cells, read once in main.
ivec2 stateSize;
// 1 when the picture's ground is light, so life lives in the light.
float lightGround;

// A random number in 0..1 for this cell and step; salt picks one stream.
float randomAt(ivec2 cell, uint salt) {
  // Mix the cell's index with the step number and the salt into one hash.
  uint mixed = scramble((uint(cell.x) + 4096u * uint(cell.y)) ^ scramble(uint(uStep) * 4u + salt));
  // Turn the 32-bit hash into a fraction.
  return float(mixed) / 4294967295.0;
}

// How far the picture's tone here is from the ground's: 0 empty, 1 a strong form.
float formAt(vec2 uv) {
  // The picture's brightness here.
  float lum = luminance(texture(uInput, uv).rgb);
  // On a dark ground brightness is form; on a light ground darkness is.
  return mix(lum, 1.0 - lum, lightGround);
}

// 1 if the picture is mostly light, judged from a three by three grid of samples.
float groundIsLight() {
  // The sum of the samples' brightness.
  float sum = 0.0;
  // Each row of the grid.
  for (int y = 0; y < 3; y++) {
    // Each column of the grid.
    for (int x = 0; x < 3; x++) {
      // Sample the middle of this ninth of the picture.
      sum += luminance(texture(uInput, (vec2(x, y) + 0.5) / 3.0).rgb);
    }
  }
  // Light when the average is over half.
  return step(0.5, sum / 9.0);
}

// The strongest form found a reach away in eight directions.
float nearForm(vec2 uv) {
  // Scale offsets so the reach is round on a wide frame.
  vec2 aspect = vec2(float(stateSize.y) / float(stateSize.x), 1.0);
  // The strongest form found so far.
  float most = 0.0;
  // Eight directions, 45 degrees apart.
  for (int i = 0; i < 8; i++) {
    // This direction's angle in radians.
    float angle = float(i) * 0.785398;
    // The offset a reach away in that direction.
    vec2 offset = vec2(cos(angle), sin(angle)) * uNegativeReach * aspect;
    // Keep the strongest.
    most = max(most, formAt(uv + offset));
  }
  // The strongest form nearby.
  return most;
}

// One step of life for this cell.
// State (RGBA16F): r alive 0|1   g trail 0..1   b age in generations 0..1000   a unused
vec4 lifeStep(ivec2 cell) {
  // This cell as it was.
  vec4 here = texelFetch(uState, cell, 0);
  // The trail fades every step with the chosen time constant.
  float trail = here.g * exp(-uDelta / uNegativeFade);
  // Steps between generations for the chosen speed.
  int every = max(int(60.0 / uNegativeSpeed + 0.5), 1);
  // Between generations only the trail changes.
  if (uStep % every != 0) {
    // Same life and age; the trail never drops below living cells.
    return vec4(here.r, max(trail, here.r), here.b, 0.0);
  }
  // Living neighbours.
  int neighbours = 0;
  // The age of the oldest living neighbour.
  float oldest = 0.0;
  // Visit the eight neighbours.
  for (int dy = -1; dy <= 1; dy++) {
    // Each column of the three-by-three block.
    for (int dx = -1; dx <= 1; dx++) {
      // Skip the cell itself.
      if (dx == 0 && dy == 0) continue;
      // The neighbour, wrapping around the frame's edges.
      ivec2 there = (cell + ivec2(dx, dy) + stateSize) % stateSize;
      // Read it.
      vec4 other = texelFetch(uState, there, 0);
      // Count it if alive.
      neighbours += other.r > 0.5 ? 1 : 0;
      // Note its age if alive.
      oldest = max(oldest, other.r > 0.5 ? other.b : 0.0);
    }
  }
  // Whether this cell lives now.
  bool alive = here.r > 0.5;
  // Conway's rule: survive on two or three, born on three; the old neither
  // survive nor give birth.
  bool next = alive ? (neighbours == 2 || neighbours == 3) && here.b < uNegativeLifespan : neighbours == 3 && oldest < uNegativeLifespan;
  // How much of a form this place is.
  float form = formAt(vUv);
  // Nothing lives on a form.
  if (form > uNegativeRepel) next = false;
  // 1 just outside a form: empty here, a form within reach.
  float outline = step(uNegativeRepel, nearForm(vUv)) * (1.0 - step(uNegativeRepel, form));
  // The pointer's offset from the centre, where it rests.
  vec2 fromCentre = uMouse - 0.5;
  // 1 once the pointer has been moved, so a still or export is untouched.
  float moved = step(0.000004, dot(fromCentre, fromCentre));
  // Distance to the pointer in units of 0.03 frame heights.
  vec2 away = (vUv - uMouse) * vec2(float(stateSize.x) / float(stateSize.y), 1.0) / 0.03;
  // Blocks per frame area grow with the state's size, so the sowing rate
  // per block is scaled to keep the same rate over the frame.
  float perArea = min(pow(135.0 / float(stateSize.y), 2.0), 9.0);
  // Where soups may be sown: along outlines, and under a moved pointer.
  float sowing = outline * uNegativeSpawn * 0.004 * perArea + moved * uNegativePointer * 0.05 * step(dot(away, away), 1.0) * (1.0 - step(uNegativeRepel, form));
  // The three by three block this cell belongs to.
  ivec2 block = cell / 3;
  // One random number per block per step, so a whole block is sown at once.
  float blockChance = float(scramble(uint(block.x) + 4096u * uint(block.y) + scramble(uint(uStep)))) / 4294967295.0;
  // A sown block becomes a random soup, half its cells alive.
  if (blockChance < sowing && randomAt(cell, 1u) < 0.5) next = true;
  // 1 alive, 0 dead.
  float life = next ? 1.0 : 0.0;
  // Living cells age by one generation; the dead are reset.
  float age = next ? min(here.b + 1.0, 1000.0) : 0.0;
  // Life, the trail it leaves, and its age.
  return vec4(life, max(trail, life), age, 0.0);
}

// The colonies at restart: soups along the outlines and in a few patches
// of empty space, chosen by the seed.
vec4 startingState(ivec2 cell) {
  // How much of a form this place is.
  float form = formAt(vUv);
  // Patchy noise, ten cells across, offset by the seed.
  vec2 place = vec2(cell) / 10.0 + float(uNegativeSeed) * 3.1;
  // 1 near a form's outline.
  float outline = step(uNegativeRepel, nearForm(vUv));
  // Soup with about a third of its cells alive, in patches and along outlines.
  float soup = max(step(0.75, valueNoise(place)), outline) * step(0.62, hash(vec2(cell) + float(uNegativeSeed) * 7.7));
  // Never on a form.
  float life = soup * (1.0 - step(uNegativeRepel, form));
  // Alive cells start a trail and are newborn.
  return vec4(life, life, 0.0, 0.0);
}

// Draws the picture with its negative under the trail and the living cells,
// or the Mask field.
vec4 picture() {
  // The state, smoothly sampled.
  vec4 state = texture(uState, vUv);
  // How strongly the negative shows: the trail eased in.
  float trace = state.g * state.g;
  // The Mask output: where the negative is applied.
  if (uOutput == 1) {
    // 0 untouched to 1 fully reversed.
    return vec4(trace * uNegativeInvert, 0.0, 0.0, 1.0);
  }
  // The picture in linear light.
  vec3 shown = toLinear(texture(uInput, vUv).rgb);
  // Its negative, reversed in display values as a photographic negative is.
  vec3 negative = toLinear(vec3(1.0) - toDisplay(shown)) * 0.8;
  // The negative shows where life has passed.
  vec3 light = mix(shown, negative, uNegativeInvert * trace);
  // Living cells in the colour that stands out from the ground.
  light = mix(light, toLinear(mix(uNegativeCellColor, uNegativeInkColor, lightGround)), smoothstep(0.3, 0.7, state.r));
  // Back to display values, dithered against banding.
  return vec4(dither(toDisplay(light), floor(gl_FragCoord.xy)), 1.0);
}

void main() {
  // Read the state's size once; it shrinks at lower qualities.
  stateSize = textureSize(uState, 0);
  // Judge the ground's tone once per draw.
  lightGround = groundIsLight();
  // The state cell this fragment writes during a step.
  ivec2 cell = ivec2(gl_FragCoord.xy);
  // Step 0 sows the first colonies.
  if (uStep == 0) {
    // The starting colonies.
    fragColor = startingState(cell);
    // Nothing more this draw.
    return;
  }
  // Later steps run the generations.
  if (uStep > 0) {
    // One step of life.
    fragColor = lifeStep(cell);
    // Nothing more this draw.
    return;
  }
  // Step -1 draws the picture.
  fragColor = picture();
}
