/**
 * @name Pixel Ecology
 * @what A food chain lives on the picture. The picture is grass; herds of
 *       herbivores sweep across it in waves and spirals, grazing its colour
 *       away to grey, predators follow the herds and thin them, and behind
 *       them the colour grows back. Dark places grow less grass.
 * @how  A three-level spatial food chain as reaction–diffusion. Grass grows
 *       back toward a capacity set by the picture's brightness and is
 *       eaten in proportion to grass times herbivores. Herbivores breed on
 *       grass with an Allee effect (a thin herd breeds slower than a dense
 *       one), so the system is excitable: a herd spreads as a front, eats
 *       the grass bare and starves behind it, and the grass must regrow
 *       before the next front can pass, which makes travelling waves and,
 *       where a front breaks, spirals. Predators hunt herbivores with a
 *       saturating (Holling type II) rate and trail behind the fronts. Both
 *       animals diffuse; grass does not move. Rare small herds wander in so
 *       life always returns, and every value is rounded to the half-float
 *       grid at random, so slow regrowth is not lost to rounding. Drawn as
 *       halftone dots over the grazed picture.
 * @interview Pixel Ecology is a grass–herbivore–predator food chain solved as
 *            reaction–diffusion on the picture: herbivores breed with an
 *            Allee threshold, which makes the medium excitable, so herds
 *            travel as grazing fronts and spirals, predators trail them,
 *            and the picture's colour grows back behind.
 * @simulate 8 0.5
 * @outputs Image, Density, Nutrients
 */

#include "noise.glsl"
#include "color.glsl"
#include "half-float.glsl"

// How fast grazed grass grows back, per second.
uniform float uEcologyRegrowth; // @ui label="Regrowth" group="Grass" min=0.02 max=1 step=0.01 default=0.3

// How much less grass the dark places grow: 0 the whole picture is equally
// fertile, 1 the dark is almost bare.
uniform float uEcologyBarren; // @ui label="Barren dark" group="Grass" min=0 max=1 step=0.01 default=0.3

// How fast herbivores eat grass.
uniform float uEcologyGrazing; // @ui label="Grazing" group="Herbivores" min=0.5 max=6 step=0.1 default=3

// How fast herbivores breed on full grass.
uniform float uEcologyBreeding; // @ui label="Breeding" group="Herbivores" min=1 max=12 step=0.1 default=8

// How fast herbivores starve, per second.
uniform float uEcologyHunger; // @ui label="Hunger" group="Herbivores" min=0.1 max=2 step=0.01 default=1.2

// How far herbivores wander, in frame heights squared per second; wider
// roaming makes wider, faster waves.
uniform float uEcologyRoaming; // @ui label="Roaming" group="Herbivores" min=0.00005 max=0.001 step=0.00005 default=0.00015

// How readily a moved pointer releases a herd under it.
uniform float uEcologyPointer; // @ui label="Pointer" group="Herbivores" min=0 max=1 step=0.01 default=0.5

// Chooses where the first herds and predators stand; read only at restart.
uniform int uEcologySeed; // @ui label="Seed" group="Herbivores" min=0 max=999 default=11

// How fast predators catch herbivores.
uniform float uEcologyHunting; // @ui label="Hunting" group="Predators" min=0.5 max=6 step=0.1 default=3

// How fast predators die without prey, per second.
uniform float uEcologyPredatorDeath; // @ui label="Die-off" group="Predators" min=0.1 max=2 step=0.01 default=0.5

// The tint grazed ground takes as its colour is eaten away.
uniform vec3 uEcologyGrazedColor; // @ui label="Grazed ground" group="Colour" default=#d9d2c3

// The colour of the herbivores' dots.
uniform vec3 uEcologyHerbivoreColor; // @ui label="Herbivores" group="Colour" default=#6b5a44

// The colour of the predators' dots.
uniform vec3 uEcologyPredatorColor; // @ui label="Predators" group="Colour" default=#22262b

// How strongly the animals' dots are inked over the picture.
uniform float uEcologyInk; // @ui label="Ink" group="Colour" min=0 max=1 step=0.01 default=0.7

// The size of the state in cells, read once in main.
ivec2 stateSize;

// How much grass the picture can carry here: 0.1 to 1, less in the dark.
float capacityAt(vec2 uv) {
  // The picture's brightness here.
  float lum = luminance(texture(uInput, uv).rgb);
  // Blend from equal fertility toward brightness, and keep a little everywhere.
  return mix(1.0, lum, uEcologyBarren) * 0.9 + 0.1;
}

// A random number in 0..1 for this cell and step; salt picks one stream.
float randomAt(ivec2 cell, uint salt) {
  // Mix the cell's index with the step number and the salt into one hash.
  uint mixed = scramble((uint(cell.x) + 4096u * uint(cell.y)) ^ scramble(uint(uStep) * 4u + salt));
  // Turn the 32-bit hash into a fraction.
  return float(mixed) / 4294967295.0;
}

// One cell of the state; the border repeats its edge cells, so nothing
// flows out of the frame.
vec4 readCell(ivec2 cell) {
  // Clamp to the state so the border reads its nearest cell.
  return texelFetch(uState, clamp(cell, ivec2(0), stateSize - 1), 0);
}

// One step of the food chain for this cell.
// State (RGBA16F): r grass 0..1   g herbivores 0..2   b predators 0..2   a grass capacity 0.1..1
vec4 ecologyStep(ivec2 cell) {
  // This cell as it was.
  vec4 here = texelFetch(uState, cell, 0);
  // The four neighbours that share an edge, summed.
  vec4 around = readCell(cell + ivec2(1, 0)) + readCell(cell - ivec2(1, 0)) + readCell(cell + ivec2(0, 1)) + readCell(cell - ivec2(0, 1));
  // The five-point Laplacian: how much the neighbours exceed this cell.
  vec4 laplace = around - 4.0 * here;
  // The state's height in cells, the unit frame sizes are measured in.
  float height = float(stateSize.y);
  // Seconds per step.
  float dt = uDelta;
  // Roaming in cells per step, held under the explicit scheme's limit of 0.25.
  float diffusion = min(uEcologyRoaming * height * height * dt, 0.24);
  // Grass here.
  float grass = here.r;
  // Herbivores here.
  float herbivores = here.g;
  // Predators here.
  float predators = here.b;
  // How much grass the picture carries here.
  float capacity = capacityAt(vUv);
  // Grass eaten this second: grass times herbivores (mass action).
  float eaten = uEcologyGrazing * grass * herbivores;
  // Herbivores caught this second, saturating when herbivores are plenty.
  float hunted = uEcologyHunting * herbivores * predators / (herbivores + 0.3);
  // Herbivores born this second; the extra herbivores / (herbivores + 0.1)
  // is the Allee effect that gives the herd a threshold to spread.
  float born = uEcologyBreeding * grass * herbivores * herbivores / (herbivores + 0.1);
  // Grass grows back toward capacity and is eaten.
  grass += dt * (uEcologyRegrowth * (capacity - grass) - eaten);
  // Herbivores breed, starve, are hunted and wander.
  herbivores += dt * (born - uEcologyHunger * herbivores - hunted) + diffusion * laplace.g;
  // Predators feed, die off and wander at half the herbivores' range; a
  // trickle arrives wherever there are herbivores, so they always return.
  predators += dt * (hunted * 0.8 - uEcologyPredatorDeath * predators + 0.002 * herbivores) + diffusion * 0.5 * laplace.b;
  // The pointer's offset from the centre, where it rests.
  vec2 fromCentre = uMouse - 0.5;
  // 1 once the pointer has been moved, so a still or export is untouched.
  float moved = step(0.000004, dot(fromCentre, fromCentre));
  // Distance to the pointer in units of 0.02 frame heights.
  vec2 away = (vUv - uMouse) * vec2(float(stateSize.x) / height, 1.0) / 0.02;
  // A moved pointer releases herbivores in a soft spot under it.
  herbivores += moved * uEcologyPointer * dt * 4.0 * exp(-dot(away, away));
  // The frame divided into plots a fortieth of its height across.
  ivec2 plot = ivec2(vUv * vec2(40.0 * float(stateSize.x) / height, 40.0));
  // One random number per plot per step, the same for all its cells.
  uint wander = scramble(uint(plot.x) + 4096u * uint(plot.y) + scramble(uint(uStep)));
  // Now and then a small herd wanders into a plot of full grass, about one
  // in four seconds over the frame, so life always comes back.
  herbivores += float(wander < 1000u) * step(0.8 * capacity, grass);
  // Grass in range, rounded to the half-float grid at random.
  grass = halfRound(clamp(grass, 0.0, 1.0), randomAt(cell, 1u));
  // Herbivores in range, rounded the same way.
  herbivores = halfRound(clamp(herbivores, 0.0, 2.0), randomAt(cell, 2u));
  // Predators in range, rounded the same way.
  predators = halfRound(clamp(predators, 0.0, 2.0), randomAt(cell, 3u));
  // Keep the capacity alongside, so the picture can tell how much is grazed.
  return vec4(grass, herbivores, predators, capacity);
}

// The meadow at restart: full grass, and scattered herds and packs chosen
// by the seed, placed apart so their fronts break into spirals.
vec4 startingState(ivec2 cell) {
  // How much grass the picture carries here.
  float capacity = capacityAt(vUv);
  // Square frame coordinates, six noise cells per frame height, offset by the seed.
  vec2 place = vUv * vec2(float(stateSize.x) / float(stateSize.y), 1.0) * 6.0 + float(uEcologySeed) * 1.37;
  // Herds where one noise field is high.
  float herbivores = smoothstep(0.72, 0.8, valueNoise(place)) * 0.4;
  // Packs where an unrelated noise field is high.
  float predators = smoothstep(0.72, 0.8, valueNoise(place + 17.3)) * 0.3;
  // Grass at capacity everywhere.
  return vec4(capacity, herbivores, predators, capacity);
}

// Coverage of a halftone dot screen for an amount 0..1, on a grid turned by
// angle, with dots about a hundred and twentieth of the frame height apart.
float halftone(float amount, float angle) {
  // The dot spacing in pixels, never under three.
  float cellPixels = max(3.0, uResolution.y / 120.0);
  // This pixel in turned grid units.
  vec2 grid = mat2(cos(angle), sin(angle), -sin(angle), cos(angle)) * gl_FragCoord.xy / cellPixels;
  // Distance from the centre of the nearest dot.
  float d = length(fract(grid) - 0.5);
  // Dot radius whose area follows the amount; 0.56 lets full dots touch.
  float radius = sqrt(clamp(amount, 0.0, 1.0)) * 0.56;
  // A soft edge of about one pixel.
  float edge = 0.75 / cellPixels;
  // Inside the dot, and no dot at all where the amount is nothing.
  return (1.0 - smoothstep(radius - edge, radius + edge, d)) * smoothstep(0.0, 0.05, amount);
}

// Draws the meadow, or the Density or Nutrients field.
vec4 picture() {
  // The state, smoothly sampled.
  vec4 state = texture(uState, vUv);
  // How much of the grass is left here: 1 untouched, 0 grazed bare.
  float left = clamp(state.r / max(state.a, 0.001), 0.0, 1.0);
  // The Density output: how many herbivores live here.
  if (uOutput == 1) {
    // Herbivores, 0 none to 2 at most.
    return vec4(state.g, 0.0, 0.0, 1.0);
  }
  // The Nutrients output: the grass left to eat.
  if (uOutput == 2) {
    // 1 untouched, 0 used up.
    return vec4(left, 0.0, 0.0, 1.0);
  }
  // The picture in linear light.
  vec3 shown = toLinear(texture(uInput, vUv).rgb);
  // The grazed tint at the brightness of a white, so it tints but does not darken.
  vec3 grazedTint = toLinear(uEcologyGrazedColor) / max(luminance(toLinear(uEcologyGrazedColor)), 0.001);
  // Grazed ground: the picture's brightness without its colour, half tinted.
  vec3 bleached = luminance(shown) * mix(vec3(1.0), grazedTint, 0.5) * 0.85;
  // Colour returns as the grass grows back.
  vec3 light = mix(bleached, shown, smoothstep(0.15, 0.9, left));
  // Herbivores as dots on a 45 degree screen.
  light = mix(light, toLinear(uEcologyHerbivoreColor), uEcologyInk * halftone(smoothstep(0.03, 0.8, state.g), 0.785));
  // Predators as dots on a 15 degree screen, so the two do not beat.
  light = mix(light, toLinear(uEcologyPredatorColor), uEcologyInk * halftone(smoothstep(0.02, 0.3, state.b), 0.26));
  // Back to display values, dithered against banding.
  return vec4(dither(toDisplay(light), floor(gl_FragCoord.xy)), 1.0);
}

void main() {
  // Read the state's size once; it shrinks at lower qualities.
  stateSize = textureSize(uState, 0);
  // The state cell this fragment writes during a step.
  ivec2 cell = ivec2(gl_FragCoord.xy);
  // Step 0 lays out the first meadow.
  if (uStep == 0) {
    // The starting meadow.
    fragColor = startingState(cell);
    // Nothing more this draw.
    return;
  }
  // Later steps run the food chain.
  if (uStep > 0) {
    // One step of grazing, breeding and hunting.
    fragColor = ecologyStep(cell);
    // Nothing more this draw.
    return;
  }
  // Step -1 draws the picture.
  fragColor = picture();
}
