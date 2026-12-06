/**
 * @name Structural Fatigue
 * @what The picture as a thin brittle coat on a backing that is slowly
 *       being strained. Cracks start at the picture's edges and other weak
 *       places, run across it, branch and join into a network, and the
 *       pieces between them pull slightly apart.
 * @how  The coat is a lattice of springs, each cell tied to its four
 *       neighbours and lightly to the backing beneath. The load is a
 *       shrinking of the coat that grows over time and pulses gently; the
 *       cells' displacements are relaxed toward balance by Jacobi
 *       iterations, one per step. From the bonds' tensions each cell's
 *       largest principal stress is found, and a cell breaks when that
 *       passes its strength. A broken cell carries no load, so the stress
 *       gathers at the crack's tip and the crack runs on, across the
 *       direction of greatest pull. Cells kept under high stress also
 *       weaken slowly, which is fatigue; the strength is rounded to the
 *       half-float grid at random, so that slow loss adds up. A
 *       simplification: the springs are not a full elastic continuum, and
 *       the relaxation is not fully converged between breaks.
 * @interview A spring lattice on an elastic backing is relaxed by Jacobi
 *            iterations while its rest length shrinks, and any cell whose
 *            principal stress beats its strength breaks, so stress gathers
 *            at crack tips and the cracks run across the pull.
 * @simulate 8 0.5
 * @outputs Image, Stress
 */

#include "noise.glsl"
#include "color.glsl"
#include "half-float.glsl"

// How fast the load grows, as a share of the coat's average breaking
// strain a second. Cracks begin once it passes the weakest places.
uniform float uFatigueLoadRate; // @ui label="Load rate" group="Load" min=0 max=0.5 step=0.001 default=0.07

// The largest load, as a multiple of the average breaking strain. Just
// above 1 leaves a few long cracks; higher breaks the coat into smaller
// pieces.
uniform float uFatigueMaxLoad; // @ui label="Max load" group="Load" min=0.8 max=3 step=0.01 default=1.2

// How the coat is pulled: shrinking evenly (a crazed glaze, a cracked
// varnish), pulled across, or pulled up and down (parallel cracks).
uniform int uFatigueDirection; // @ui label="Direction" group="Load" options="Even,Across,Up and down" default=0

// How strongly the load pulses about its value, which is what wears the
// coat by fatigue.
uniform float uFatiguePulse; // @ui label="Pulse" group="Load" min=0 max=0.5 step=0.01 default=0.12

// How hard the pointer presses: it adds load in a patch around it, as a
// share of the breaking strain. 0 ignores the pointer.
uniform float uFatiguePointer; // @ui label="Pointer" group="Load" min=0 max=2 step=0.01 default=1

// How uneven the strength is from place to place. More gives wandering,
// branching cracks; less gives straight ones.
uniform float uFatigueFlaws; // @ui label="Flaws" group="Material" min=0 max=1 step=0.01 default=0.45

// How much weaker the coat is along the picture's edges, so cracks follow
// its outlines.
uniform float uFatigueEdgeWeakness; // @ui label="Edge weakness" group="Material" min=0 max=1 step=0.01 default=0.55

// How far the pull of a crack reaches into the coat beside it, in frame
// heights. Larger reach gives larger pieces.
uniform float uFatigueReach; // @ui label="Reach" group="Material" min=0.01 max=0.1 step=0.001 default=0.05

// How fast a crack runs, in frame heights a second.
uniform float uFatigueCrackSpeed; // @ui label="Crack speed" group="Material" min=0.01 max=0.6 step=0.01 default=0.12

// How fast cells under high stress lose strength, per second.
uniform float uFatigueWear; // @ui label="Wear" group="Material" min=0 max=0.2 step=0.001 default=0.03

// Picks a different scatter of flaws.
uniform int uFatigueSeed; // @ui label="Seed" group="Material" min=0 max=999 default=21

// How far apart the pieces are drawn, as a multiple of how far they
// really moved.
uniform float uFatigueGap; // @ui label="Gap" group="Picture" min=0 max=6 step=0.1 default=2.5

// How wide a crack is drawn, in pixels of a frame 1080 pixels tall.
uniform float uFatigueCrackWidth; // @ui label="Crack width" group="Picture" min=0.5 max=4 step=0.01 default=1.6

// The colour seen down a crack.
uniform vec3 uFatigueCrackColor; // @ui label="Crack" group="Colour" default=#1b1a19

// How much a piece's broken edge catches the light.
uniform float uFatigueRelief; // @ui label="Relief" group="Colour" min=0 max=1 step=0.01 default=0.25

// The strain at which the coat breaks on average: a shrinking of 4%. Only
// the load's share of it matters for where cracks run; it sets how far the
// pieces move, and so how wide the cracks open.
const float BREAKING_STRAIN = 0.04;

// The four neighbours, as steps on the lattice.
const ivec2 NEIGHBOUR_STEPS[4] = ivec2[4](ivec2(1, 0), ivec2(-1, 0), ivec2(0, 1), ivec2(0, -1));

// The load at a place and time, as strain across and up the frame.
vec2 loadAt(vec2 place, float time, float aspect) {
  // The strain grows at the load rate up to its largest value, both as
  // shares of the breaking strain.
  float strain = min(uFatigueLoadRate * time, uFatigueMaxLoad) * BREAKING_STRAIN;
  // A slow pulse about that value, once every six seconds.
  strain *= 1.0 + uFatiguePulse * sin(time * 1.0471976);
  // The pointer adds strain in a round patch a sixth of the frame across,
  // once it has left the centre where it rests before it ever moves.
  vec2 fromCentre = uMouse - 0.5;
  if (uFatiguePointer > 0.0 && dot(fromCentre, fromCentre) > 0.000004) {
    vec2 toPointer = (place - uMouse) * vec2(aspect, 1.0);
    strain += uFatiguePointer * BREAKING_STRAIN * exp(-dot(toPointer, toPointer) / 0.007);
  }
  // Split by direction: evenly, or mostly one way with a little the other.
  if (uFatigueDirection == 1) {
    return strain * vec2(1.3, 0.25);
  }
  if (uFatigueDirection == 2) {
    return strain * vec2(0.25, 1.3);
  }
  return vec2(strain);
}

// A cell of the lattice, or a broken empty cell beyond the edge (a free
// edge: the coat is not held at the frame's border).
vec4 cellAt(ivec2 cell, ivec2 size) {
  // Beyond the edge: no material, so no bond.
  if (any(lessThan(cell, ivec2(0))) || any(greaterThanEqual(cell, size))) {
    return vec4(0.0);
  }
  return texelFetch(uState, cell, 0);
}

// The stresses at a cell from the tensions in its bonds: x is the stress
// across, y the stress up, z the shear. In strain units (springs of
// stiffness 1). `load` is the coat's shrinking strain there.
vec3 stressAt(ivec2 cell, ivec2 size, vec2 load) {
  // The cell and its four neighbours.
  vec4 here = cellAt(cell, size);
  vec4 right = cellAt(cell + ivec2(1, 0), size);
  vec4 left = cellAt(cell - ivec2(1, 0), size);
  vec4 up = cellAt(cell + ivec2(0, 1), size);
  vec4 down = cellAt(cell - ivec2(0, 1), size);
  // A bond is as sound as the less sound of its two cells.
  float bondRight = min(here.b, right.b);
  float bondLeft = min(here.b, left.b);
  float bondUp = min(here.b, up.b);
  float bondDown = min(here.b, down.b);
  // The tension in each bond: how much longer it is than its shrunk rest
  // length, along the bond.
  float tensionRight = bondRight * (right.x - here.x + load.x);
  float tensionLeft = bondLeft * (here.x - left.x + load.x);
  float tensionUp = bondUp * (up.y - here.y + load.y);
  float tensionDown = bondDown * (here.y - down.y + load.y);
  // The stress across and up is the average tension of the two bonds that
  // way; the shear is how much the cells beside slide past each other.
  float across = 0.5 * (tensionRight + tensionLeft);
  float upward = 0.5 * (tensionUp + tensionDown);
  float shear = 0.25 * (min(bondRight, bondLeft) * (right.y - left.y) + min(bondUp, bondDown) * (up.x - down.x));
  return vec3(across, upward, shear);
}

// The largest principal stress: the strongest pull in any direction at
// the cell, from Mohr's circle of the three stresses.
float principalStress(vec3 stress) {
  // The centre of the circle and its radius.
  float middle = 0.5 * (stress.x + stress.y);
  float halfDifference = 0.5 * (stress.x - stress.y);
  // The radius is a length, so its square is never negative.
  float radius = sqrt(halfDifference * halfDifference + stress.z * stress.z);
  return middle + radius;
}

// A random number 0-1 for a cell on this step.
float cellRandom(ivec2 cell) {
  // Fold the step and both coordinates into one whole number.
  uint mixed = scramble(uint(uStep));
  mixed = scramble(uint(cell.y) ^ mixed);
  mixed = scramble(uint(cell.x) ^ mixed);
  // Scale it down to 0-1.
  return float(mixed) / 4294967295.0;
}

// The starting strength of a cell: the average, lowered at flaws and along
// the picture's edges.
float startingStrength(ivec2 cell, ivec2 size) {
  // The cell's centre as a place across the frame, and one cell's size.
  vec2 place = (vec2(cell) + 0.5) / vec2(size);
  vec2 cellStep = 1.0 / vec2(size);
  // The seed moves every random draw elsewhere.
  vec2 seedOffset = vec2(float(uFatigueSeed) * 9.13, float(uFatigueSeed) * 4.71);
  float aspect = float(size.x) / float(size.y);
  // Flaws: smooth noise at two sizes (large soft zones, small weak spots)
  // plus a little per cell, about -1 to 1.
  float zones = fbm(place * vec2(aspect, 1.0) * 7.0 + seedOffset) * 2.0 - 1.0;
  float spots = hash(vec2(cell) + seedOffset) - 0.5;
  float flaw = clamp(zones * 1.4 + spots * 0.8, -1.0, 1.0);
  // Edges: how fast the picture's brightness changes across this cell,
  // from the brightness one cell to each side.
  float rightSide = luminance(textureLod(uInput, place + vec2(cellStep.x, 0.0), 0.0).rgb);
  float leftSide = luminance(textureLod(uInput, place - vec2(cellStep.x, 0.0), 0.0).rgb);
  float above = luminance(textureLod(uInput, place + vec2(0.0, cellStep.y), 0.0).rgb);
  float below = luminance(textureLod(uInput, place - vec2(0.0, cellStep.y), 0.0).rgb);
  float edge = smoothstep(0.03, 0.25, length(vec2(rightSide - leftSide, above - below)));
  // The strength: the average, varied by the flaws, cut along edges.
  float strength = BREAKING_STRAIN * (1.0 + 0.45 * uFatigueFlaws * flaw) * (1.0 - 0.5 * uFatigueEdgeWeakness * edge);
  // Never quite zero, so no cell is broken before any load.
  return max(strength, 0.002);
}

void main() {
  // State (RGBA16F, half the frame each way):
  //   rg how far the cell has moved from its place, in cells, -8..8
  //   b  how sound the cell is: 1 whole, 0 broken
  //   a  its strength, in strain at breaking, 0.002..0.2
  ivec2 size = textureSize(uState, 0);
  float aspect = float(size.x) / float(size.y);

  // Step 0: the coat whole and at rest, with its strengths laid down.
  if (uStep == 0) {
    ivec2 cell = ivec2(gl_FragCoord.xy);
    fragColor = vec4(0.0, 0.0, 1.0, startingStrength(cell, size));
    return;
  }

  // The stiffness of the backing against the stiffness of a bond. The pull
  // of a crack reaches about sqrt(1 / backing) cells, so it is set from the
  // Reach control in frame heights times the lattice's height in cells,
  // which makes the pieces the same size at every quality.
  float reachInCells = max(uFatigueReach * float(size.y), 1.0);
  float backing = 1.0 / (reachInCells * reachInCells);

  // Later steps: one Jacobi relaxation, then the breaking test.
  if (uStep > 0) {
    ivec2 cell = ivec2(gl_FragCoord.xy);
    vec4 here = texelFetch(uState, cell, 0);
    vec2 place = (vec2(cell) + 0.5) / vec2(size);
    vec2 load = loadAt(place, uTime, aspect);

    // Jacobi: move the cell to where the springs to its neighbours and
    // the backing would balance if the neighbours stayed put. Each bond
    // pulls it toward the neighbour's position less the shrunk rest length.
    vec2 pulled = vec2(0.0);
    float stiffness = backing;
    for (int index = 0; index < 4; index++) {
      // The neighbour and the bond to it.
      ivec2 offset = NEIGHBOUR_STEPS[index];
      vec4 neighbour = cellAt(cell + offset, size);
      float bond = min(here.b, neighbour.b);
      // Where the bond would put this cell: the neighbour's displacement
      // plus the shrinking strain toward that neighbour.
      pulled += bond * (neighbour.xy + vec2(offset) * load);
      stiffness += bond;
    }
    // The balance point; the backing holds a broken cell at its place.
    vec2 moved = pulled / stiffness;

    // The stresses at this cell, from last step's displacements.
    float pull = principalStress(stressAt(cell, size, load));
    float strength = here.a;
    float sound = here.b;

    // Fatigue: a cell kept above two thirds of its strength loses some of
    // it each second, more the harder it is pulled.
    float overload = max(pull / strength - 0.66, 0.0);
    strength -= uFatigueWear * overload * strength * uDelta;

    // Breaking: a sound cell pulled past its strength breaks, but only at
    // the crack speed: the chance this step is the speed times the step's
    // length times the lattice's height, so a crack covers the same share
    // of the frame a second at every quality.
    float breakChance = clamp(uFatigueCrackSpeed * uDelta * float(size.y), 0.0, 1.0);
    if (sound > 0.5 && pull > strength && cellRandom(cell) < breakChance) {
      sound = 0.0;
    }

    // Keep everything finite and in range. The strength is then rounded to
    // the half-float grid at random: a step of wear takes away far less
    // than the grid's spacing, so plain rounding would undo it and the coat
    // would never tire. Its random number is new for each cell and step,
    // and apart from the one that breaks cells: the cell's own, mixed with
    // the step's number.
    float random = hash(vec2(hash(gl_FragCoord.xy + 31.9), float(uStep)));
    // The strength in range, rounded with it.
    float storedStrength = halfRound(clamp(strength, 0.002, 0.2), random);
    // Store it all; soundness is a whole 0 or 1 and needs no rounding.
    fragColor = vec4(clamp(moved, -8.0, 8.0), sound, storedStrength);
    return;
  }

  // The picture. Where this pixel is on the lattice.
  vec2 cellPosition = vUv * vec2(size) - 0.5;
  ivec2 cell = clamp(ivec2(floor(cellPosition + 0.5)), ivec2(0), size - 1);

  // Stress output: the strongest pull as a share of the cell's strength,
  // 0 at rest and 1 where it breaks. A broken cell carries nothing.
  if (uOutput == 1) {
    vec4 here = texelFetch(uState, cell, 0);
    vec2 place = (vec2(cell) + 0.5) / vec2(size);
    float pull = principalStress(stressAt(cell, size, loadAt(place, uTime, aspect)));
    fragColor = vec4(here.b * clamp(pull / here.a, 0.0, 4.0), 0.0, 0.0, 1.0);
    return;
  }

  // The state read smoothly between cells: displacement and soundness.
  vec4 state = texture(uState, vUv);
  // Draw each piece where it has moved to: read the picture from where the
  // material now at this pixel came from, its displacement scaled by Gap.
  vec2 cellSize = 1.0 / vec2(size);
  vec2 source = vUv - state.xy * cellSize * uFatigueGap;
  vec3 light = toLinear(texture(uInput, source).rgb);

  // Where the coat is broken, as a crack of the chosen width. Soundness,
  // smoothly read, is 0 at the middle of a broken cell and climbs to 1 a
  // cell away, so the crack is where it is below a threshold of half the
  // width in cells. The width is in frame pixels, at least one, so a
  // coarser lattice at low quality does not draw thicker cracks.
  float cellsPerPixel = float(size.y) / uResolution.y;
  float widthInCells = max(uFatigueCrackWidth * float(size.y) / 1080.0, cellsPerPixel);
  // The gap the pieces opened widens the crack too.
  widthInCells += length(state.xy) * uFatigueGap * 0.5;
  float threshold = clamp(0.5 * widthInCells, 0.04, 0.7);
  // Soft by about a pixel either side.
  float softness = max(0.5 * cellsPerPixel, 0.02);
  float crack = 1.0 - smoothstep(threshold - softness, threshold + softness, state.b);

  // The broken edge catches the light on the side facing up and left: the
  // slope of soundness says which way the edge faces.
  vec2 slope = vec2(texture(uState, vUv + vec2(cellSize.x, 0.0)).b - texture(uState, vUv - vec2(cellSize.x, 0.0)).b,
    texture(uState, vUv + vec2(0.0, cellSize.y)).b - texture(uState, vUv - vec2(0.0, cellSize.y)).b);
  float facing = dot(slope, vec2(0.7, -0.7));
  light *= 1.0 + uFatigueRelief * 0.6 * clamp(facing, -1.0, 1.0) * (1.0 - crack);

  // Down the crack is the dark backing, with a little of the picture's
  // colour reflected into it.
  vec3 depth = mix(toLinear(uFatigueCrackColor), light * 0.15, 0.2);
  light = mix(light, depth, crack);

  // Back to display values, dithered.
  fragColor = vec4(dither(toDisplay(light), gl_FragCoord.xy), 1.0);
}
