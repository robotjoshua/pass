/**
 * @name Optical Parasite
 * @what An infection creeps along the edges of the picture. Glassy colonies
 *       take hold on its outlines and run along them; the infected tissue is
 *       a mass of small lens-like cells that bend and re-sample the picture
 *       beneath, and where it heals it leaves pale scars until the immunity
 *       wanes and it is caught again. A moved pointer seeds a new colony.
 * @how  A susceptible–infected–recovered–susceptible epidemic as
 *       reaction–diffusion. Infection grows in proportion to infected times
 *       susceptible and spreads by diffusion, both scaled by a conductivity
 *       read from the Sobel edge strength of the picture (with a little
 *       noise for an organic front), so where Edge pull is high the infection
 *       heals faster than it grows on flat areas and fronts can only travel
 *       along edges; lower it and fronts cross the flats. Infected cells heal
 *       at a fixed rate into immunity, which wanes. Spores land now and then
 *       on strong edges so the infection never dies out for good, and values
 *       are rounded to the half-float grid at random so slow waning is not
 *       lost. The picture is drawn through the infection: its slope bends
 *       the picture at the fronts like a membrane lit from the upper left,
 *       and inside a colony a Voronoi cell pattern acts as a sheet of small
 *       lenses, each shifting the picture by its own offset. The frame's
 *       border is not counted as an edge.
 * @interview Optical Parasite is an SIRS epidemic whose conductivity is the
 *            picture's Sobel edge strength, so infection fronts run along
 *            outlines, heal into immunity that wanes, and the infected tissue
 *            refracts the picture through its slope and a sheet of Voronoi
 *            lens cells.
 * @simulate 4 0.5
 * @outputs Image, Mask
 */

#include "noise.glsl"
#include "color.glsl"
#include "half-float.glsl"

// How far the infection reaches by diffusion, in frame heights squared per
// second; wider spread makes broader, faster fronts.
uniform float uParasiteSpread; // @ui label="Spread" group="Infection" min=0.00005 max=0.001 step=0.00001 default=0.0002

// How fast the infection takes hold on an edge, per second.
uniform float uParasiteGrowth; // @ui label="Growth" group="Infection" min=0.5 max=8 step=0.1 default=3

// How strictly the infection keeps to edges: 0 it spreads over everything
// alike, 1 only along strong edges.
uniform float uParasiteEdges; // @ui label="Edge pull" group="Infection" min=0 max=1 step=0.01 default=0.85

// How fast infected tissue heals, per second.
uniform float uParasiteHealing; // @ui label="Healing" group="Infection" min=0.05 max=1 step=0.01 default=0.4

// Seconds healed tissue stays immune (the time constant of waning).
uniform float uParasiteImmunity; // @ui label="Immunity" group="Infection" min=2 max=120 step=1 default=10

// How many colonies land on the outlines at the start.
uniform float uParasiteColonies; // @ui label="Colonies" group="Infection" min=0 max=1 step=0.01 default=0.5

// How often spores land on strong edges and start new colonies.
uniform float uParasiteSpores; // @ui label="Spores" group="Infection" min=0 max=1 step=0.01 default=0.5

// How strongly a moved pointer seeds a colony under it.
uniform float uParasitePointer; // @ui label="Pointer" group="Infection" min=0 max=1 step=0.01 default=0.6

// Chooses where the first colonies land; read only at restart.
uniform int uParasiteSeed; // @ui label="Seed" group="Infection" min=0 max=999 default=9

// How strongly the infection bends the picture.
uniform float uParasiteRefraction; // @ui label="Refraction" group="Look" min=0 max=1 step=0.01 default=0.7

// How clearly the infected tissue shows its cells.
uniform float uParasiteTissue; // @ui label="Tissue" group="Look" min=0 max=1 step=0.01 default=0.4

// How clearly healed tissue shows as pale scars while it is immune.
uniform float uParasiteScars; // @ui label="Scars" group="Look" min=0 max=1 step=0.01 default=0.3

// The colour of the infected tissue and its membrane.
uniform vec3 uParasiteTint; // @ui label="Tint" group="Look" default=#b9c8c4

// How strongly the infected tissue is tinted.
uniform float uParasiteTintAmount; // @ui label="Tint amount" group="Look" min=0 max=1 step=0.01 default=0.45

// The size of the state in cells, read once in main.
ivec2 stateSize;

// A random number in 0..1 for this cell and step; salt picks one stream.
float randomAt(ivec2 cell, uint salt) {
  // Mix the cell's index with the step number and the salt into one hash.
  uint mixed = scramble((uint(cell.x) + 4096u * uint(cell.y)) ^ scramble(uint(uStep) * 4u + salt));
  // Turn the 32-bit hash into a fraction.
  return float(mixed) / 4294967295.0;
}

// One cell of the state; the border repeats its edge cells.
vec4 readCell(ivec2 cell) {
  // Clamp to the state so the border reads its nearest cell.
  return texelFetch(uState, clamp(cell, ivec2(0), stateSize - 1), 0);
}

// The picture's edge strength here, 0 flat to 1 a strong edge, from a Sobel
// filter whose taps are 0.008 frame heights apart (at least one and a half
// state cells), so the edges make a band fronts can travel and soft glows
// do not count, alike at every size.
float edgeAt(vec2 uv) {
  // The state's height in cells.
  float height = float(stateSize.y);
  // The gap between taps in frame heights.
  float gap = max(0.008, 1.5 / height);
  // The gap in frame units, across and up.
  vec2 texel = vec2(gap * height / float(stateSize.x), gap);
  // Top left.
  float tl = luminance(texture(uInput, uv + texel * vec2(-1.0, 1.0)).rgb);
  // Top.
  float t = luminance(texture(uInput, uv + texel * vec2(0.0, 1.0)).rgb);
  // Top right.
  float tr = luminance(texture(uInput, uv + texel * vec2(1.0, 1.0)).rgb);
  // Left.
  float l = luminance(texture(uInput, uv + texel * vec2(-1.0, 0.0)).rgb);
  // Right.
  float r = luminance(texture(uInput, uv + texel * vec2(1.0, 0.0)).rgb);
  // Bottom left.
  float bl = luminance(texture(uInput, uv + texel * vec2(-1.0, -1.0)).rgb);
  // Bottom.
  float b = luminance(texture(uInput, uv + texel * vec2(0.0, -1.0)).rgb);
  // Bottom right.
  float br = luminance(texture(uInput, uv + texel * vec2(1.0, -1.0)).rgb);
  // Horizontal Sobel gradient.
  float gx = (tr + 2.0 * r + br) - (tl + 2.0 * l + bl);
  // Vertical Sobel gradient.
  float gy = (tl + 2.0 * t + tr) - (bl + 2.0 * b + br);
  // How far this point is from the nearest side of the frame, in filter widths.
  vec2 inside = min(uv, 1.0 - uv) / texel;
  // The frame's border is not an edge of the picture: fade edges out there.
  float border = smoothstep(1.0, 2.0, min(inside.x, inside.y));
  // Ease the gradient's size so soft gradients count as flat.
  return smoothstep(0.12, 0.35, length(vec2(gx, gy))) * border;
}

// One step of the epidemic for this cell.
// State (RGBA16F): r infected 0..1   g immune 0..1 (with infected, at most 1)   b, a unused
vec4 parasiteStep(ivec2 cell) {
  // This cell as it was.
  vec4 here = texelFetch(uState, cell, 0);
  // The four neighbours that share an edge, summed.
  vec4 around = readCell(cell + ivec2(1, 0)) + readCell(cell - ivec2(1, 0)) + readCell(cell + ivec2(0, 1)) + readCell(cell - ivec2(0, 1));
  // The five-point Laplacian of the infection.
  float laplace = around.r - 4.0 * here.r;
  // The state's height in cells, the unit frame sizes are measured in.
  float height = float(stateSize.y);
  // Seconds per step.
  float dt = uDelta;
  // The picture's edge strength here.
  float edge = edgeAt(vUv);
  // A fixed noise, forty cells per frame height, that roughens the front.
  float grain = valueNoise(vUv * vec2(float(stateSize.x) / height, 1.0) * 40.0);
  // How well the infection travels here: high on edges, low on flat areas.
  float conductivity = mix(0.35, mix(0.05, 1.0, edge), uParasiteEdges) * mix(0.6, 1.4, grain);
  // Spread in cells per step, held under the explicit scheme's limit of 0.25.
  float diffusion = min(uParasiteSpread * height * height * dt * conductivity, 0.24);
  // Infected share of the tissue here.
  float infected = here.r;
  // Immune share.
  float immune = here.g;
  // The rest can be caught.
  float susceptible = max(1.0 - infected - immune, 0.0);
  // New infections this second: infected meets susceptible.
  float caught = uParasiteGrowth * conductivity * infected * susceptible;
  // Healed this second.
  float healed = uParasiteHealing * infected;
  // Infection grows, heals and spreads into what can still be caught.
  infected += dt * (caught - healed) + diffusion * laplace * susceptible;
  // Immunity gathers from the healed and wanes.
  immune += dt * (healed - immune / uParasiteImmunity);
  // The frame divided into plots a thirtieth of its height across.
  ivec2 plot = ivec2(vUv * vec2(30.0 * float(stateSize.x) / height, 30.0));
  // One random number per plot per step, the same for all its cells.
  uint spore = scramble(uint(plot.x) + 4096u * uint(plot.y) + scramble(uint(uStep)));
  // Now and then a spore lands on a plot and infects its strong edges.
  infected += float(spore < uint(uParasiteSpores * 120000.0)) * smoothstep(0.4, 0.8, edge) * susceptible * 0.8;
  // The pointer's offset from the centre, where it rests.
  vec2 fromCentre = uMouse - 0.5;
  // 1 once the pointer has been moved, so a still or export is untouched.
  float moved = step(0.000004, dot(fromCentre, fromCentre));
  // Distance to the pointer in units of 0.035 frame heights.
  vec2 away = (vUv - uMouse) * vec2(float(stateSize.x) / height, 1.0) / 0.035;
  // A moved pointer seeds a colony in a soft spot under it.
  infected += moved * uParasitePointer * dt * 20.0 * exp(-dot(away, away)) * susceptible;
  // Infection in range, rounded to the half-float grid at random.
  infected = halfRound(clamp(infected, 0.0, 1.0), randomAt(cell, 1u));
  // Immunity in range and never more than the tissue left, rounded the same way.
  immune = halfRound(clamp(immune, 0.0, 1.0 - infected), randomAt(cell, 2u));
  // The new state.
  return vec4(infected, immune, 0.0, 0.0);
}

// The tissue at restart: a few solid colonies sitting on strong edges, in
// places chosen by the seed.
vec4 startingState(ivec2 cell) {
  // The picture's edge strength here.
  float edge = edgeAt(vUv);
  // This cell in frame heights.
  vec2 place = vec2(cell) / float(stateSize.y);
  // The frame divided into blocks a tenth of its height across.
  vec2 block = floor(place * 10.0);
  // The seed as a number to offset the hashes by.
  float seed = float(uParasiteSeed);
  // A fixed random number per block, chosen by the seed.
  float chance = hash(block + seed * 5.3);
  // The colony's centre somewhere inside its block, also chosen by the seed.
  vec2 centre = (block + 0.2 + 0.6 * vec2(hash(block + 17.1 + seed), hash(block + 41.7 + seed))) / 10.0;
  // Distance from the centre in units of the colony's reach, 0.045 frame heights.
  float away = length(place - centre) / 0.045;
  // Up to about one block in four holds a colony, by the Colonies control.
  float chosen = step(chance, 0.25 * uParasiteColonies);
  // A colony is the stretch of strong edge within its reach: a solid blot on the outline.
  float colony = chosen * (1.0 - smoothstep(0.6, 1.0, away)) * smoothstep(0.4, 0.7, edge);
  // Infected colonies; nothing immune yet.
  return vec4(colony, 0.0, 0.0, 0.0);
}

// The tissue's cells near a point (in cell units): how close the point is to
// a wall between two cells (0 on a wall), and the offset from the point to
// its own cell's centre, which the cell uses as a small lens.
vec3 tissueCells(vec2 point) {
  // The grid square the point falls in.
  vec2 square = floor(point);
  // The point's place inside its square.
  vec2 inSquare = point - square;
  // The nearest centre's distance so far.
  float nearest = 8.0;
  // The second nearest centre's distance so far.
  float second = 8.0;
  // The offset to the nearest centre.
  vec2 toNearest = vec2(0.0);
  // Look through the three by three squares around the point.
  for (int y = -1; y <= 1; y++) {
    // Each column of that block.
    for (int x = -1; x <= 1; x++) {
      // The neighbouring square.
      vec2 offset = vec2(float(x), float(y));
      // Its cell centre, placed at random inside it.
      vec2 centre = offset + 0.15 + 0.7 * vec2(hash(square + offset), hash(square + offset + 31.7));
      // The offset from the point to that centre.
      vec2 to = centre - inSquare;
      // Its distance.
      float distance = length(to);
      // A new nearest pushes the old one to second.
      if (distance < nearest) {
        // The old nearest becomes the second.
        second = nearest;
        // Keep the new nearest.
        nearest = distance;
        // And its offset.
        toNearest = to;
      } else if (distance < second) {
        // Otherwise it may be the second nearest.
        second = distance;
      }
    }
  }
  // Close to a wall the two nearest centres are almost equally far.
  return vec3(second - nearest, toNearest);
}

// Draws the picture through the infection, or the Mask field.
vec4 picture() {
  // One state cell in frame units.
  vec2 texel = 1.0 / vec2(stateSize);
  // The state here, smoothly sampled.
  vec4 state = texture(uState, vUv);
  // The infection here.
  float here = state.r;
  // The Mask output: where the infection is.
  if (uOutput == 1) {
    // 0 healthy to 1 fully infected.
    return vec4(here, 0.0, 0.0, 1.0);
  }
  // The infection one cell to the right.
  float right = texture(uState, vUv + vec2(texel.x, 0.0)).r;
  // One cell to the left.
  float left = texture(uState, vUv - vec2(texel.x, 0.0)).r;
  // One cell up.
  float up = texture(uState, vUv + vec2(0.0, texel.y)).r;
  // One cell down.
  float down = texture(uState, vUv - vec2(0.0, texel.y)).r;
  // The slope of the infection per cell, steepest at the fronts.
  vec2 slope = vec2(right - left, up - down) * 0.5;
  // How much of this point is infected tissue, eased.
  float cover = smoothstep(0.05, 0.5, here);
  // Square frame coordinates, forty-five tissue cells per frame height, drifting very slowly.
  vec2 square = vUv * vec2(float(stateSize.x) / float(stateSize.y), 1.0) * 45.0 + uTime * 0.02;
  // The tissue's cells here.
  vec3 cells = tissueCells(square);
  // 1 on a wall between cells, fading to 0 within a fifth of a cell.
  float wall = 1.0 - smoothstep(0.03, 0.2, cells.x);
  // Bend the lookup: the membrane pushes away from the front, and each cell
  // of infected tissue shifts the picture by its offset like a small lens.
  vec2 bent = vUv - slope * uParasiteRefraction * 0.08 / max(length(texel), 1e-5) * texel.y + cells.yz * uParasiteRefraction * 0.012 * cover;
  // The picture re-sampled through the infection, in linear light.
  vec3 shown = toLinear(texture(uInput, bent).rgb);
  // The tint in linear light.
  vec3 tint = toLinear(uParasiteTint);
  // Healed, immune tissue as a pale scar: greyed and lifted toward the tint.
  vec3 scarred = mix(vec3(luminance(shown)), tint, 0.35);
  // Scars show where tissue is immune but no longer infected.
  shown = mix(shown, scarred, uParasiteScars * smoothstep(0.1, 0.6, state.g) * (1.0 - cover) * 0.6);
  // Infected tissue as tinted glass: the picture seen through the tint, lifted a little.
  vec3 glass = shown * tint * 1.2 + tint * 0.03;
  // Infected tissue takes on the glass.
  vec3 tinted = mix(shown, glass, uParasiteTintAmount * cover);
  // The cell walls of the infected tissue, drawn in the tint.
  tinted = mix(tinted, tint * 0.9, wall * uParasiteTissue * cover * 0.6);
  // The membrane: where the infection's slope is steep.
  float membrane = smoothstep(0.02, 0.12, length(slope));
  // The side of the membrane that faces the light from the upper left catches it.
  float lit = clamp(dot(slope, vec2(0.7, -0.7)) * 12.0, 0.0, 1.0);
  // A pale membrane along the fronts, brighter on its lit side.
  tinted = mix(tinted, tint, membrane * (0.25 + 0.35 * lit));
  // Back to display values, dithered against banding.
  return vec4(dither(toDisplay(tinted), floor(gl_FragCoord.xy)), 1.0);
}

void main() {
  // Read the state's size once; it shrinks at lower qualities.
  stateSize = textureSize(uState, 0);
  // The state cell this fragment writes during a step.
  ivec2 cell = ivec2(gl_FragCoord.xy);
  // Step 0 lands the first colonies.
  if (uStep == 0) {
    // The starting tissue.
    fragColor = startingState(cell);
    // Nothing more this draw.
    return;
  }
  // Later steps run the epidemic.
  if (uStep > 0) {
    // One step of infection, healing and waning.
    fragColor = parasiteStep(cell);
    // Nothing more this draw.
    return;
  }
  // Step -1 draws the picture.
  fragColor = picture();
}
