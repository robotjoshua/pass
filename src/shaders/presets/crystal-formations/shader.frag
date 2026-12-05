/**
 * @name Crystal Formations
 * @what Makes a slice of rock seen through a polarising microscope: a
 *       mosaic of angular crystal grains in greys, straw yellows, purples
 *       and blues, striped and fanned inside, each going dark in turn as
 *       the stage rotates.
 * @how  A Voronoi partition cuts the frame into straight-edged grains, and
 *       each grain is given a crystal direction, a strength and an inner
 *       structure: plain, striped with twins, or a fan of radiating blades.
 *       A crystal splits polarised light into two rays that travel at
 *       different speeds, so one falls behind. The shader works out how far
 *       behind, and from that how much of a red, a green and a blue band of
 *       light gets through the second, crossed polariser.
 * @interview Interference colour in a crystal is the retardation between
 *            its two rays: thickness times birefringence sets a phase per
 *            wavelength, the crossed polarisers pass sin squared of half
 *            that phase, and the grain's angle to them scales it, which is
 *            why each grain goes dark four times a turn.
 */

#include "noise.glsl"
#include "color.glsl"

// How large a typical grain is, as a share of the frame's height.
uniform float uCrystalGrainSize; // @ui label="Grain size" group="Form" min=0.04 max=0.6 step=0.005 default=0.17

// How drawn-out the grains are. 0 gives chunky grains, 1 long laths that
// lie along one direction, as crystals do in rock that flowed.
uniform float uCrystalElongation; // @ui label="Elongation" group="Form" min=0 max=1 step=0.01 default=0.25

// The share of grains that grew as fans of blades from one point.
uniform float uCrystalFans; // @ui label="Fans" group="Form" min=0 max=1 step=0.01 default=0.2

// The share of grains striped with twins: bands where the crystal's
// direction flips, so neighbouring stripes go dark at different angles.
uniform float uCrystalTwinning; // @ui label="Twinning" group="Form" min=0 max=1 step=0.01 default=0.4

// How strongly a grain's colour changes in rings from its core to its rim,
// a record of how it grew.
uniform float uCrystalZoning; // @ui label="Zoning" group="Form" min=0 max=1 step=0.01 default=0.5

// How many specks, cleavage cracks and opaque grains the slice has.
uniform float uCrystalImperfections; // @ui label="Imperfections" group="Form" min=0 max=1 step=0.01 default=0.4

// Chooses a different mosaic.
uniform int uCrystalSeed; // @ui label="Seed" group="Form" min=0 max=999 default=12

// How thick the slice is, in thousandths of a millimetre. Thicker slices
// climb further up the colour series: greys, then yellow, purple, blue and
// green, then paler repeats. A standard slice is 30.
uniform float uCrystalThickness; // @ui label="Thickness" group="Light" min=4 max=90 step=1 default=24

// The stage's rotation, in degrees. Grains brighten and go dark as it turns.
uniform float uCrystalStageTurn; // @ui label="Stage turn" group="Light" min=0 max=180 step=1 default=18

// How far the second polariser is turned away from crossed, in degrees. At
// 0 the field is dark and only crystals show; at 90 the polarisers line up
// and the colours swap for their opposites on a bright field.
uniform float uCrystalAnalyser; // @ui label="Uncross" group="Light" min=0 max=90 step=1 default=0

// Slides in a tint plate: a crystal sheet that holds one colour back by a
// full wave, so greys become magenta, and grains lying one way turn blue
// and the other way yellow.
uniform bool uCrystalTintPlate; // @ui label="Tint plate" group="Light" default=false

// The colour of the microscope's lamp.
uniform vec3 uCrystalLamp; // @ui label="Lamp" group="Colour" default=#fff4e6

// How fast the stage rotates by itself, in degrees a second. 0 holds it.
uniform float uCrystalStageSpeed; // @ui label="Stage speed" group="Motion" min=0 max=40 step=0.5 default=5

// How far moving the pointer across the frame turns the stage. 0 ignores
// the pointer.
uniform float uCrystalPointer; // @ui label="Pointer" group="Motion" min=0 max=1 step=0.01 default=0.5

// A full turn and a half turn in radians.
const float TAU = 6.28318530718;
const float PI = 3.14159265359;

// The middle of the red, green and blue bands of light, as waves per
// nanometre: 1/610, 1/545 and 1/455.
const vec3 BAND_CENTRE = vec3(1.0 / 610.0, 1.0 / 545.0, 1.0 / 455.0);

// How wide each band is, in the same unit: a spread of 29, 27 and 20
// nanometres divided by the centre wavelength squared. The width is what
// makes the colours pale as the retardation grows.
const vec3 BAND_WIDTH = vec3(29.0 / (610.0 * 610.0), 27.0 / (545.0 * 545.0), 20.0 / (455.0 * 455.0));

// The strongest birefringence in the slice: the difference between the
// refractive indices of a crystal's two rays. 0.034 is about that of the
// colourful rock-forming minerals, olivine and pyroxene.
const float STRONG_BIREFRINGENCE = 0.034;

// The birefringence of the weak grains, about that of quartz and feldspar,
// which stay grey and white in a standard slice.
const float WEAK_BIREFRINGENCE = 0.009;

// How far a tint plate holds one ray back, in nanometres: one whole wave of
// green light, which is why it cancels green and leaves magenta.
const float TINT_PLATE_RETARDATION = 530.0;

// How far a twin's crystal direction is turned from its host, in radians
// (about 32 degrees), so the two never go dark together.
const float TWIN_ANGLE = 0.56;

// The share of light the crossed polarisers pass for a red, a green and a
// blue band, when one ray has fallen behind the other by this many
// nanometres (the retardation).
vec3 fringe(float retardation) {
  // How many waves of each band fit in the retardation, as an angle.
  vec3 phase = TAU * retardation * BAND_CENTRE;

  // A band is many wavelengths whose fringes drift apart as the
  // retardation grows, so the band fades toward an even half. Averaging a
  // cosine over a bell-shaped band gives this bell-shaped fade.
  vec3 spread = TAU * retardation * BAND_WIDTH;
  vec3 contrast = exp(-0.5 * spread * spread);

  // Sine squared of half the phase, written with a cosine: zero when the
  // rays are back in step, one when they are half a wave apart.
  return 0.5 - 0.5 * cos(phase) * contrast;
}

// Two random numbers, each 0 to 1, for a grid cell: where its grain's seed
// point sits. Kept away from the cell's walls so no grain is a sliver.
vec2 seedPoint(vec2 cell) {
  return 0.12 + 0.76 * vec2(hash(cell), hash(cell + vec2(71.0, 113.0)));
}

// How many cells out from a grain's own the search for its faces looks. Two
// finds every face. Low quality looks one cell out, which is under half the
// work and now and then misses a far face of a long grain, leaving its
// outline a little thin there.
#if PASS_QUALITY == 1
const int FACE_REACH = 2;
#else
const int FACE_REACH = 1;
#endif

// The share of chessboard-white cells that give their ground to a
// neighbour. Joined cells make larger grains with notched, uneven outlines,
// so the mosaic does not look like tiles of one size.
const float JOINED_SHARE = 0.42;

// Which grain a grid cell belongs to, named by a cell. Most cells are their
// own grain. Some cells on the white squares of a chessboard join one of
// their four neighbours instead, which are all black squares and never join
// anything themselves, so a grain is always one cell and its joiners.
vec2 grainOfCell(vec2 cell) {
  // Black squares, where the two coordinates add up to an odd number, and
  // the white squares that lose the draw, keep their own grain.
  bool isBlackSquare = mod(cell.x + cell.y, 2.0) > 0.5;
  if (isBlackSquare || hash(cell + 127.0) > JOINED_SHARE) {
    return cell;
  }
  // Pick one of the four neighbours at random: right, left, up or down.
  float side = floor(hash(cell + 131.0) * 4.0);
  vec2 toNeighbour = side < 1.0 ? vec2(1.0, 0.0) : side < 2.0 ? vec2(-1.0, 0.0) : side < 3.0 ? vec2(0.0, 1.0) : vec2(0.0, -1.0);
  return cell + toNeighbour;
}

void main() {
  // Width divided by height, so grains keep their shape on any frame.
  float aspect = uResolution.x / uResolution.y;

  // This pixel's position, centred, in units of the frame's height.
  vec2 position = (vUv - 0.5) * vec2(aspect, 1.0);

  // The size of one pixel in the same units, for one-pixel-soft edges.
  float pixel = 1.0 / uResolution.y;

  // A whole-number offset per seed, so each seed reads an unrelated part
  // of the random grid.
  vec2 seedOffset = vec2(float(uCrystalSeed) * 31.0, float(uCrystalSeed) * 17.0);

  // The direction the laths lie along, chosen by the seed.
  float fabricAngle = hash(seedOffset + 5.0) * PI;
  vec2 fabricAlong = vec2(cos(fabricAngle), sin(fabricAngle));
  vec2 fabricAcross = vec2(-fabricAlong.y, fabricAlong.x);

  // How many times longer than wide the grid's cells are drawn: 1 to 3.5.
  float stretch = mix(1.0, 3.5, uCrystalElongation);

  // The grid is squeezed along the fabric and widened across it by the
  // square root of the stretch, so grains get longer without getting
  // bigger in area.
  vec2 squeeze = vec2(1.0 / sqrt(stretch), sqrt(stretch));

  // The position in grid units: one cell is about one grain.
  vec2 straightGrid = vec2(dot(position, fabricAlong), dot(position, fabricAcross)) * squeeze / uCrystalGrainSize;

  // Real grain faces are never ruler-straight. Two readings of noise nudge
  // the position used to find the grain by up to 2 percent of a grain,
  // which puts a slight waver in every face without rounding the corners.
  // Stripes and fans inside a grain are measured from the straight
  // position, because a crystal's own planes are perfectly flat.
#if PASS_QUALITY == 1
  vec2 waver = vec2(valueNoise(straightGrid * 2.3 + seedOffset + 19.0), valueNoise(straightGrid * 2.3 + seedOffset + 43.0)) - 0.5;
  vec2 grid = straightGrid + waver * 0.04;
#else
  // Low quality skips the waver and leaves the faces straight.
  vec2 grid = straightGrid;
#endif

  // The cell this pixel is in and where it sits inside it.
  vec2 cell = floor(grid);
  vec2 inside = fract(grid);

  // First pass of the Voronoi partition: among this cell and its eight
  // neighbours, find the seed point nearest this pixel. Every pixel that
  // shares a nearest seed belongs to the same piece of a grain.
  float nearest = 1e9;
  vec2 nearestCell = vec2(0.0);
  vec2 toNearest = vec2(0.0);
  for (int row = -1; row <= 1; row++) {
    for (int column = -1; column <= 1; column++) {
      // The neighbouring cell and the vector from this pixel to its seed.
      vec2 neighbour = vec2(column, row);
      vec2 toSeed = neighbour + seedPoint(cell + neighbour + seedOffset) - inside;
      // Keep the closest one.
      float distanceSquared = dot(toSeed, toSeed);
      if (distanceSquared < nearest) {
        nearest = distanceSquared;
        nearestCell = neighbour;
        toNearest = toSeed;
      }
    }
  }

  // The grain this piece belongs to: its own cell's, or the neighbour it
  // joined.
  vec2 grainId = grainOfCell(cell + nearestCell + seedOffset);

  // Second pass: the distance to the grain's nearest face. Each face lies
  // halfway between this piece's seed and a neighbour's, so the distance to
  // it is measured along the line joining the two seeds.
  float faceDistance = 1e9;
  for (int row = -FACE_REACH; row <= FACE_REACH; row++) {
    for (int column = -FACE_REACH; column <= FACE_REACH; column++) {
      // A cell near the grain's own, and the vector to its seed.
      vec2 neighbour = nearestCell + vec2(column, row);
      vec2 toSeed = neighbour + seedPoint(cell + neighbour + seedOffset) - inside;
      // The vector between the two seeds. Skip the piece itself, and any
      // piece of the same grain, because there is no face between those.
      vec2 between = toSeed - toNearest;
      vec2 otherGrain = grainOfCell(cell + neighbour + seedOffset);
      if (dot(between, between) > 0.0001 && distance(otherGrain, grainId) > 0.5) {
        // The direction across the face, and the distance to it in grid
        // units.
        vec2 faceNormal = normalize(between);
        float inGrid = dot(0.5 * (toNearest + toSeed), faceNormal);
        // The grid is squeezed, so a grid distance is longer or shorter on
        // screen depending on which way the face runs. Dividing by the
        // squeezed normal's length gives the true distance, in frame
        // heights.
        float onScreen = inGrid / length(faceNormal * squeeze) * uCrystalGrainSize;
        faceDistance = min(faceDistance, onScreen);
      }
    }
  }

  // The vector from this pixel to the seed of the grain's own cell, which
  // every piece of the grain measures from, so stripes and fans run
  // unbroken across the pieces.
  vec2 toGrainSeed = grainId - seedOffset + seedPoint(grainId) - straightGrid;

  // The vector from the grain's seed to this pixel, turned back out of the
  // squeezed grid into frame heights.
  vec2 unsqueezed = -toGrainSeed / squeeze * uCrystalGrainSize;
  vec2 fromSeed = fabricAlong * unsqueezed.x + fabricAcross * unsqueezed.y;

  // The grain's crystal direction: the angle its slower ray vibrates along.
  // Random, but pulled toward the fabric as the grains get longer, because
  // a lath's crystal axis runs along its length.
  float randomAngle = hash(grainId + 3.0) * PI;
  float crystalAngle = mix(randomAngle, fabricAngle + (randomAngle - 0.5 * PI) * 0.3, uCrystalElongation * 0.8);

  // What kind of grain this is. Three unrelated random numbers decide
  // whether it is a fan, whether it is twinned and whether it is opaque.
  float fanChance = hash(grainId + 11.0);
  float twinChance = hash(grainId + 23.0);
  float opaqueChance = hash(grainId + 37.0);
  bool isFan = fanChance < uCrystalFans * 0.6;
  bool isTwinned = !isFan && twinChance < uCrystalTwinning * 0.75;

  // Twinned grains are the weak, grey mineral (as feldspar is in real
  // rock), along with a third of the rest; the others are the strong one.
  bool isWeak = isTwinned || hash(grainId + 41.0) < 0.33;

  // How the slice happens to cut this crystal: seen along its axis a
  // crystal shows no birefringence, seen side-on it shows all of it. The
  // square root favours the higher values, as a random cut does.
  float cut = mix(0.12, 1.0, sqrt(hash(grainId + 53.0)));
  float birefringence = (isWeak ? WEAK_BIREFRINGENCE : STRONG_BIREFRINGENCE) * cut;

  // How dark thin lines inside the grain make this pixel: 1 leaves it
  // alone, 0 is a black line.
  float lines = 1.0;

  if (isFan) {
    // A fan grows from a point off to one side of the grain. The offset's
    // direction and length are random; 0.35 grain sizes keeps it inside.
    float nucleusAngle = hash(grainId + 61.0) * TAU;
    vec2 nucleus = vec2(cos(nucleusAngle), sin(nucleusAngle)) * 0.35 * uCrystalGrainSize;
    vec2 fromNucleus = fromSeed - nucleus;

    // The direction from the nucleus to this pixel, as a share of a turn,
    // and its distance in grain sizes.
    float around = atan(fromNucleus.y, fromNucleus.x) / TAU;
    float outward = length(fromNucleus) / uCrystalGrainSize;

    // How many blades the fan has in a full turn: 22 to 46.
    float bladeCount = floor(mix(22.0, 46.0, hash(grainId + 67.0)));

    // Which blade this pixel is in. A little noise that changes with
    // distance lets blades widen, narrow and wander as real ones do.
    float bladePosition = around * bladeCount + (valueNoise(vec2(outward * 2.5, hash(grainId) * 90.0)) - 0.5) * 0.5;
    float blade = floor(bladePosition);

    // Each blade's crystal axis points along the blade, away from the
    // nucleus, with a small random lean. Because the axes fan out, the dark
    // bands of a fan form a cross that stays put while the stage turns.
    crystalAngle = (blade + 0.5) / bladeCount * TAU + (hash(vec2(blade, grainId.x + grainId.y)) - 0.5) * 0.5;

    // Blades differ a little in how strongly they split the light.
    birefringence *= mix(0.75, 1.0, hash(vec2(blade + 7.0, grainId.x - grainId.y)));

    // A thin dark seam between blades: the distance to the blade's edge,
    // turned from blade widths into frame heights, drawn one pixel wide.
    float toSeam = min(fract(bladePosition), 1.0 - fract(bladePosition));
    float seamDistance = toSeam / bladeCount * TAU * length(fromNucleus);
    lines *= mix(0.55, 1.0, smoothstep(0.0, pixel * 1.5, seamDistance));
  } else {
    // The direction across the grain's stripes: square to its long axis.
    vec2 across = vec2(-sin(crystalAngle), cos(crystalAngle));

    // This pixel's place across the grain, in stripes. A grain has 5 to 14
    // stripes across its width.
    float stripeCount = mix(5.0, 14.0, hash(grainId + 73.0));
    float stripePosition = dot(fromSeed, across) / uCrystalGrainSize * stripeCount + hash(grainId + 79.0);
    float stripe = floor(stripePosition);
    float inStripe = fract(stripePosition);

    if (isTwinned) {
      // Each stripe is either the host crystal (0) or its twin (1), by a
      // random draw, which gives stripes of uneven width like real twins.
      float here = step(0.55, hash(vec2(stripe, grainId.x * 0.5 + grainId.y)));
      float before = step(0.55, hash(vec2(stripe - 1.0, grainId.x * 0.5 + grainId.y)));
      float after = step(0.55, hash(vec2(stripe + 1.0, grainId.x * 0.5 + grainId.y)));

      // The width of one pixel measured in stripes, so the change from one
      // stripe to the next is one pixel soft.
      float soft = clamp(pixel * stripeCount / uCrystalGrainSize, 0.001, 0.5);

      // Blend toward the stripe before at this stripe's start and toward
      // the stripe after at its end.
      float twin = mix(mix(before, here, 0.5), here, smoothstep(0.0, soft, inStripe));
      twin = mix(twin, mix(here, after, 0.5), smoothstep(1.0 - soft, 1.0, inStripe));

      // A twin's crystal direction is turned from its host's.
      crystalAngle += twin * TWIN_ANGLE;
    }

    // Cleavage: fine parallel cracks along the crystal's planes of
    // weakness, four to a stripe. Noise breaks them into short dashes and
    // leaves most of the grain clear.
    float crackPosition = stripePosition * 4.0;
    float toCrack = min(fract(crackPosition), 1.0 - fract(crackPosition));
    float crackDistance = toCrack / (stripeCount * 4.0) * uCrystalGrainSize;
    float crackPresent = smoothstep(0.62, 0.75, valueNoise(vec2(floor(crackPosition) * 3.7, dot(fromSeed, vec2(across.y, -across.x)) / uCrystalGrainSize * 6.0) + grainId));
    float crack = (1.0 - smoothstep(0.0, pixel * 1.2, crackDistance)) * crackPresent;
    lines *= 1.0 - crack * 0.45 * uCrystalImperfections;
  }

  // A strained crystal's direction drifts a few degrees across the grain,
  // so darkness sweeps over it like a shadow instead of switching at once.
  crystalAngle += (valueNoise(position / uCrystalGrainSize * 1.7 + grainId * 0.37) - 0.5) * 0.22;

  // How far in from the faces this pixel is, in grain sizes.
  float depthInGrain = faceDistance / uCrystalGrainSize;

  // Zoning: the crystal's make-up changed as it grew, in layers parallel to
  // its faces. A slow drift from rim to core plus fine rings, each ring
  // about a twentieth of a grain wide.
  float drift = 1.0 - exp(-depthInGrain * 5.0);
  float rings = sin(depthInGrain * 60.0 + hash(grainId + 89.0) * TAU) * (1.0 - drift * 0.6);
  float zoning = 1.0 + uCrystalZoning * (0.16 * (drift - 0.6) + 0.035 * rings);

  // The retardation in nanometres: how far the slow ray falls behind. The
  // thickness is in thousandths of a millimetre, so times 1000.
  float retardation = uCrystalThickness * 1000.0 * birefringence * zoning;

  // The stage's angle in radians: the control, the slow turn over time and
  // the pointer, which swings it up to a quarter turn either way.
  float stage = radians(uCrystalStageTurn + uTime * uCrystalStageSpeed);
  stage += (uMouse.x - 0.5) * PI * uCrystalPointer;

  // The crystal's angle to the first polariser. Turning the stage one way
  // is the same as turning both polarisers the other, so the picture can
  // hold still while the light changes.
  float toPolariser = crystalAngle - stage;

  // The second polariser's angle to the first: a quarter turn when crossed.
  float analyser = radians(90.0 - uCrystalAnalyser);

  // How much the crystal's angle lets the fringe show. With crossed
  // polarisers this is sin squared of twice the angle: zero whenever the
  // crystal lines up with either polariser, which happens four times a turn.
  float exposure = sin(2.0 * toPolariser) * sin(2.0 * (toPolariser - analyser));

  // The light that gets through with no crystal in the way: none when the
  // polarisers are crossed, all of it when they line up.
  float field = cos(analyser) * cos(analyser);

  // The share of each band that passes: the empty field, less what the
  // crystal's fringe takes out of it (or adds, when crossed).
  vec3 passed = field - exposure * fringe(retardation);

  if (uCrystalTintPlate) {
    // The tint plate sits at 45 degrees and adds a full wave of
    // retardation. A crystal lying the same way adds its own to that, one
    // lying across it subtracts, and one lined up with a polariser changes
    // nothing: sine of twice its angle covers all three cases.
    float combined = TINT_PLATE_RETARDATION + retardation * sin(2.0 * toPolariser);
    // The plate itself is always at its brightest angle.
    float plateExposure = sin(2.0 * (0.25 * PI - analyser));
    passed = field - plateExposure * fringe(combined);
  }

  // Specks: bubbles and dust trapped in the crystal. A fine grid with a
  // random dot in some cells, about 14 cells to a grain.
  vec2 speckGrid = position / uCrystalGrainSize * 14.0 + grainId * 0.61;
  vec2 speckCell = floor(speckGrid);
  vec2 speckCentre = 0.2 + 0.6 * vec2(hash(speckCell + 97.0), hash(speckCell + 101.0));
  // The dot's radius in cells, and whether this cell has one at all.
  float speckRadius = mix(0.03, 0.16, hash(speckCell + 103.0));
  float speckPresent = step(1.0 - 0.2 * uCrystalImperfections, hash(speckCell + 107.0));
  // One pixel measured in speck cells, so the dot's edge is one pixel soft.
  float speckSoft = pixel / uCrystalGrainSize * 14.0;
  float speck = 1.0 - smoothstep(speckRadius - speckSoft, speckRadius + speckSoft, length(fract(speckGrid) - speckCentre));
  lines *= 1.0 - speck * speckPresent * 0.7;

  // The grain's boundary: a thin dim line, about a pixel wide, where two
  // crystals meet and the slice scatters light.
  float boundary = mix(0.3, 1.0, smoothstep(pixel * 0.25, pixel * 1.25, faceDistance));

  // Opaque grains, such as iron ores, pass no light at all.
  float opaque = step(opaqueChance, 0.09 * uCrystalImperfections);

  // The microscope's field is a little darker toward its edge.
  float fieldFalloff = 1.0 - 0.3 * dot(position, position);

  // The light that reaches the eyepiece: the lamp, through the polarisers
  // and the crystal, darkened by lines, boundaries and opaque grains.
  vec3 light = toLinear(uCrystalLamp) * max(passed, 0.0) * lines * boundary * (1.0 - opaque) * fieldFalloff;

  // Back to display values, with a little noise against banding, fully
  // opaque.
  fragColor = vec4(dither(toDisplay(light), gl_FragCoord.xy), 1.0);
}
