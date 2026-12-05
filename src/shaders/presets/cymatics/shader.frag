/**
 * @name Cymatics
 * @what A vibrating metal plate seen from above, strewn with fine sand
 *       that gathers into the geometric figures of the plate's resonances
 *       and regroups as the frequency climbs from one figure to the next.
 * @how  A plate ringing at one of its resonant frequencies moves up and
 *       down in a fixed pattern (a standing wave) with lines that stay
 *       still. That pattern is a product of cosines on a square plate, and
 *       of a Bessel function and a cosine on a round one. The frame is cut
 *       into cells a few pixels wide, and each cell holds a grain of sand
 *       only where the plate is nearly still at its centre, so the grains
 *       trace the still lines. Grains on moving metal are redrawn in new
 *       places many times a second.
 * @interview Chladni figures are the zero lines of a standing wave, so I
 *            evaluate the plate's mode shape per pixel and keep a hashed
 *            grain of sand only where its amplitude is near zero.
 */

#include "noise.glsl"
#include "color.glsl"

// The outline of the plate.
uniform int uCymaticsPlate; // @ui label="Plate" group="Form" options="Square,Round" default=0

// Which resonance the plate rings at, low to high. Whole numbers are pure
// figures; in between, the sand moves from one figure to the next.
uniform float uCymaticsFrequency; // @ui label="Frequency" group="Form" min=0 max=16 step=0.01 default=7

// Each resonance is a pair of mirror-image waves. This is how the second
// joins the first: -1 and 1 give the two classic figures, values between
// give lopsided ones.
uniform float uCymaticsSymmetry; // @ui label="Symmetry" group="Form" min=-1 max=1 step=0.01 default=-1

// How much of the frame's shorter side the plate covers.
uniform float uCymaticsPlateSize; // @ui label="Plate size" group="Form" min=0.4 max=1.6 step=0.01 default=0.8

// Scatters the sand differently. The figures stay the same.
uniform int uCymaticsSeed; // @ui label="Seed" group="Form" min=0 max=999 default=7

// How much sand is on the plate.
uniform float uCymaticsSandAmount; // @ui label="Amount" group="Sand" min=0 max=1 step=0.01 default=0.8

// How wide one grain is, in pixels of a frame 1080 pixels tall.
uniform float uCymaticsGrainSize; // @ui label="Grain size" group="Sand" min=1.4 max=6 step=0.1 default=2.4

// How completely the sand has left the moving metal. 0 leaves it evenly
// scattered, 1 packs it into thin lines.
uniform float uCymaticsGather; // @ui label="Gather" group="Sand" min=0 max=1 step=0.01 default=0.9

// How fast the frequency climbs by itself, in figures a second. 0 holds it.
uniform float uCymaticsSweep; // @ui label="Sweep" group="Motion" min=0 max=0.5 step=0.005 default=0.06

// How hard the plate shakes the grains that have not yet settled.
uniform float uCymaticsAgitation; // @ui label="Agitation" group="Motion" min=0 max=1 step=0.01 default=0.4

// How far the pointer bends the figure: across the frame changes the
// symmetry, up and down nudges the frequency.
uniform float uCymaticsPointer; // @ui label="Pointer" group="Motion" min=0 max=1 step=0.01 default=0.3

// The colour of the sand.
uniform vec3 uCymaticsSandColor; // @ui label="Sand" group="Colour" default=#eadfca

// The colour of the plate.
uniform vec3 uCymaticsPlateColor; // @ui label="Plate" group="Colour" default=#08090b

// The colour of the bench the plate stands over.
uniform vec3 uCymaticsGroundColor; // @ui label="Ground" group="Colour" default=#1c1e22

// Half a turn.
const float PI = 3.14159265;

// How many resonances the Frequency control passes through before it
// starts again.
const int MODE_COUNT = 16;

// The resonances, lowest first. Each is a pair of whole numbers: how many
// half-waves fit across the plate one way and the other. A plate's pitch
// rises with the sum of their squares, which orders the list. Every pair
// has an odd number in it, which makes the centre of the plate a still
// point, as it must be: that is where the plate is bolted to its stand.
const vec2 MODES[MODE_COUNT] = vec2[MODE_COUNT](
  vec2(1.0, 2.0), vec2(2.0, 3.0), vec2(1.0, 4.0), vec2(3.0, 4.0),
  vec2(2.0, 5.0), vec2(1.0, 6.0), vec2(4.0, 5.0), vec2(3.0, 6.0),
  vec2(2.0, 7.0), vec2(5.0, 6.0), vec2(4.0, 7.0), vec2(3.0, 8.0),
  vec2(6.0, 7.0), vec2(5.0, 8.0), vec2(4.0, 9.0), vec2(7.0, 8.0)
);

// How many layers of grains are scattered over each other, and how much
// each layer's share of filled cells is raised to make up for having
// fewer. Low quality scatters two fuller layers in place of three.
#if PASS_QUALITY == 1
const int GRAIN_LAYERS = 3;
const float LAYER_FILL = 1.0;
#else
const int GRAIN_LAYERS = 2;
const float LAYER_FILL = 1.4;
#endif

// How many samples the Bessel function below adds up. Its answer is exact
// to a few thousandths for the plate's highest resonance with this many,
// and both quality levels use it so the figures never change shape.
const int BESSEL_SAMPLES = 32;

// The Bessel function of the first kind: the shape a circular wave takes
// from the centre outward, as a cosine is the shape of a straight one. It
// has no short formula, but it equals the average of
// cos(order * t - reach * sin t) as t goes from 0 to half a turn, and an
// average of evenly spaced samples of that is very accurate.
float bessel(float order, float reach) {
  // The running total of the samples.
  float total = 0.0;
  for (int index = 0; index < BESSEL_SAMPLES; index++) {
    // This sample's angle: the middle of its slice of the half turn.
    float angle = PI * (float(index) + 0.5) / float(BESSEL_SAMPLES);
    // Add the sample.
    total += cos(order * angle - reach * sin(angle));
  }
  // The average.
  return total / float(BESSEL_SAMPLES);
}

// One standing wave on the square plate, -1 to 1: across half-waves one
// way times up half-waves the other. The plate's edges are free, so the
// wave is at a crest or a trough along them, which a cosine from the
// corner gives.
float squareWave(vec2 place, float across, float up) {
  return cos(across * PI * place.x) * cos(up * PI * place.y);
}

// One standing wave on the round plate, about -1 to 1: the first number
// is how many still lines cross the centre, the second how many still
// circles there are. Distance is 0 at the centre and 1 at the rim.
float roundWave(float distance, float angle, float spokes, float rings) {
  // How many times the wave swings between the centre and the rim. This
  // puts a crest near the rim, which is free to move.
  float reach = PI * (rings + 0.5 * spokes + 0.25);
  // A Bessel function's swings shrink with distance, as one over the
  // square root of it. Multiplying by that square root (the 1 keeps it
  // from reaching zero at the centre) evens them out to about 1, so sand
  // gathers as sharply at the rim as near the middle.
  float evenOut = sqrt(1.0 + 0.5 * PI * reach * distance);
  // The wave's shape outward times its shape around.
  return evenOut * bessel(spokes, reach * distance) * cos(spokes * angle);
}

// How far the plate moves at a place on it for one resonance, -1 to 1.
// `place` runs 0 to 1 across the square plate; `offset` is the same place
// measured from the centre, 1 at the rim, for the round one.
float plateMotion(vec2 place, vec2 offset, vec2 mode, float symmetry) {
  // The pair of mirror-image waves: the two numbers either way round.
  float first;
  float second;
  if (uCymaticsPlate == 0) {
    first = squareWave(place, mode.x, mode.y);
    second = squareWave(place, mode.y, mode.x);
  } else {
    // Distance from the centre and the angle around it.
    float distance = length(offset);
    float angle = atan(offset.y, offset.x);
    first = roundWave(distance, angle, mode.x, mode.y);
    second = roundWave(distance, angle, mode.y, mode.x);
  }
  // Add the second to the first by the Symmetry control, and divide by
  // the most the sum can be so the result stays within -1 to 1.
  return (first + symmetry * second) / (1.0 + abs(symmetry));
}

void main() {
  // Centre the frame on zero and measure in frame heights.
  vec2 screen = (gl_FragCoord.xy - 0.5 * uResolution) / uResolution.y;
  // Width over height, and the frame's shorter side in the same units.
  float aspect = uResolution.x / uResolution.y;
  float shortSide = min(1.0, aspect);

  // Half the plate's width, so it fits the shorter side at a size of 1.
  float plateHalf = 0.5 * uCymaticsPlateSize * shortSide;

  // This pixel's place on the plate: -1 to 1 from its centre, and 0 to 1
  // across it.
  vec2 offset = screen / plateHalf;
  vec2 place = offset * 0.5 + 0.5;

  // The pointer's push on the frequency and the symmetry. It rests at the
  // middle of the frame, where it pushes neither.
  vec2 push = (uMouse - 0.5) * uCymaticsPointer;

  // The frequency: the control, plus the sweep, plus the pointer, wrapped
  // so that it starts again after the last resonance.
  float frequency = mod(
    uCymaticsFrequency + uTime * uCymaticsSweep + push.y * 2.0,
    float(MODE_COUNT)
  );
  // The resonance it has reached, kept inside the table, and the one
  // after, which wraps round to the first.
  int lower = min(int(floor(frequency)), MODE_COUNT - 1);
  int upper = (lower + 1) % MODE_COUNT;
  // How far the plate has moved on to the next. It holds each figure for
  // the first half of the way, as a real plate only rings near a
  // resonance, then crosses over smoothly.
  float crossing = smoothstep(0.5, 1.0, fract(frequency));

  // The symmetry with the pointer's push, kept inside its range.
  float symmetry = clamp(uCymaticsSymmetry + push.x * 4.0, -1.0, 1.0);

  // The plate's motion here: a blend of the two resonances' patterns.
  float motion = mix(
    plateMotion(place, offset, MODES[lower], symmetry),
    plateMotion(place, offset, MODES[upper], symmetry),
    crossing
  );
  // How strongly the metal moves, 0 on a still line.
  float shake = abs(motion);

  // How wide a band around the still lines keeps its sand, in the same
  // units as the motion. Wide when the sand has not gathered yet.
  float bandWidth = mix(1.2, 0.03, uCymaticsGather);
  // 1 on a still line, falling to 0 a band-width away, as a bell curve.
  float settled = exp(-shake * shake / (bandWidth * bandWidth));

  // The seed, as an offset that sends the random numbers somewhere new.
  vec2 seedOffset = vec2(float(uCymaticsSeed) * 17.0, float(uCymaticsSeed) * 5.0);

  // How often a grain here is thrown to a new spot, in times a second:
  // not at all on a still line, up to 14 where the plate moves most.
  float hopRate = uCymaticsAgitation * 14.0 * smoothstep(0.03, 0.5, shake);

  // The chance that a cell here holds a grain: high on the still lines
  // and, even with a full plate, never quite certain, so the lines stay
  // grainy. A few stray grains are left everywhere.
  float chance = LAYER_FILL * uCymaticsSandAmount * (0.015 + 0.87 * settled);

  // How many real pixels one pixel of a 1080-tall frame is, so the grains
  // cover the same share of the picture at any resolution.
  float pixelScale = uResolution.y / 1080.0;
  // The width of one cell of sand, in real pixels. Never under a pixel
  // and a half, or the grains would turn to a grey haze.
  float cellWidth = max(uCymaticsGrainSize * pixelScale, 1.5);

  // The grains are scattered in three layers. Each layer is a grid of
  // cells holding at most one grain, and the grids are turned to
  // different angles and made different sizes so that, laid over each
  // other, no rows or columns show.
  float grain = 0.0;
  float grainTone = 0.0;
  for (int layer = 0; layer < GRAIN_LAYERS; layer++) {
    // This layer's turn, about 0, 37 and 74 degrees, and its cell size,
    // from a little smaller than the control's to a little larger.
    float turn = float(layer) * 0.65;
    float layerWidth = cellWidth * (0.8 + 0.3 * float(layer));
    // The pixel's position in this layer's turned grid, in cells.
    vec2 turned = mat2(cos(turn), sin(turn), -sin(turn), cos(turn)) * gl_FragCoord.xy / layerWidth;
    // Which cell that is, and where the pixel sits inside it, 0-1.
    vec2 cell = floor(turned);
    vec2 inCell = fract(turned);

    // A place in the random numbers for this cell of this layer.
    vec2 cellKey = cell + seedOffset + float(layer) * 101.0;
    // Which throw the grain is on now. Each cell starts at a different
    // moment so they do not all jump together.
    float hop = floor(uTime * hopRate + hash(cellKey + 3.0));
    // A place in the random numbers that is also new for every hop.
    vec2 grainKey = cellKey + hop * vec2(31.0, 57.0);

    // 1 if the cell's random number comes in under the chance.
    float present = step(hash(grainKey), chance);

    // Where the grain sits in its cell and how big it is. Both are
    // random, within limits that keep the whole grain inside the cell.
    vec2 grainCentre = 0.5 + (vec2(hash(grainKey + 11.0), hash(grainKey + 23.0)) - 0.5) * 0.44;
    float grainRadius = mix(0.14, 0.27, hash(grainKey + 41.0));
    // How far this pixel is from the grain's centre, in cells.
    float fromGrain = distance(inCell, grainCentre);
    // Half a pixel, in cells, for a soft edge a pixel wide.
    float softness = 0.5 / layerWidth;
    // 1 inside the grain, 0 outside.
    float cover = present * (1.0 - smoothstep(grainRadius - softness, grainRadius + softness, fromGrain));

    // Each grain's own brightness: quartz, feldspar and the odd dark
    // speck. Where grains of two layers overlap, the more solid one shows.
    if (cover > grain) {
      grain = cover;
      grainTone = mix(0.5, 1.0, hash(grainKey + 67.0));
    }
  }

  // Under the grains on a still line lies sand too fine to see singly: a
  // pale ridge, strongest where the band is narrowest.
  float ridge = uCymaticsSandAmount * pow(settled, 3.0) * uCymaticsGather;

  // The shape of the plate. Distance from its edge, in plate half-widths:
  // negative inside. The square has slightly rounded corners.
  
  float edge;
  if (uCymaticsPlate == 0) {
    // How far outside the square on each axis, shrunk by the corner
    // radius of 0.03 and grown back, which rounds the corners.
    vec2 outside = abs(offset) - (1.0 - 0.03);
    edge = length(max(outside, 0.0)) + min(max(outside.x, outside.y), 0.0) - 0.03;
  } else {
    edge = length(offset) - 1.0;
  }
  // One pixel in plate half-widths, for the soft edges below.
  float pixelOnPlate = 1.0 / (plateHalf * uResolution.y);
  // 1 on the plate, 0 off it.
  float onPlate = 1.0 - smoothstep(-pixelOnPlate, pixelOnPlate, edge);

  // Colours as amounts of light.
  vec3 sandLight = toLinear(uCymaticsSandColor);
  vec3 plateLight = toLinear(uCymaticsPlateColor);
  vec3 groundLight = toLinear(uCymaticsGroundColor);

  // The lamp hangs over the plate's centre, so everything dims a little
  // toward the corners of the frame.
  float lamp = 1.0 - 0.45 * smoothstep(0.0, 1.1, length(screen));

  // The bench: its colour, darkened by the plate's soft shadow, which
  // falls a little below the plate because the lamp hangs slightly
  // toward the top of the frame. The shadow fades out under half a
  // half-width from the plate's edge.
  vec2 shadowOffset = offset + vec2(0.0, 0.07);
  float shadowEdge = uCymaticsPlate == 0
    ? max(abs(shadowOffset.x), abs(shadowOffset.y)) - 1.0
    : length(shadowOffset) - 1.0;
  float shadow = 1.0 - 0.3 * (1.0 - smoothstep(-0.15, 0.45, shadowEdge));
  vec3 light = groundLight * lamp * shadow;

  // The plate's face: its colour with a broad soft reflection of the lamp
  // above its centre, and the faint straight grain of brushed metal. The
  // grain is noise stretched far longer one way than the other: three
  // lumps across the plate, and a new streak every two pixels down it.
  float sheen = exp(-dot(offset, offset) * 1.4);
  float brushed = valueNoise(vec2(offset.x * 3.0, gl_FragCoord.y / (2.0 * pixelScale)) + seedOffset);
  vec3 plateFace = plateLight * (0.96 + 0.08 * brushed) + (0.008 + 0.012 * brushed) * sheen;

  // A thin bright line along the rim where the cut edge catches the lamp,
  // two pixels wide, brighter along the top edge than the bottom.
  float rim = 1.0 - smoothstep(0.0, 2.5 * pixelOnPlate, abs(edge + 1.5 * pixelOnPlate));
  float rimFacing = 0.5 + 0.5 * clamp(offset.y, -1.0, 1.0);
  plateFace += rim * mix(0.01, 0.08, rimFacing);

  // The bolt through the centre that holds the plate to its stand: a
  // small disc, lighter than the plate, with a darker ring around it.
  float fromBolt = length(offset);
  float bolt = 1.0 - smoothstep(0.034, 0.034 + pixelOnPlate * 2.0, fromBolt);
  float boltRing = 1.0 - smoothstep(0.0, 0.008, abs(fromBolt - 0.042));
  plateFace = plateFace * (1.0 - 0.6 * boltRing) + bolt * (0.03 + 0.05 * sheen);

  // Sand over the plate: first the pale ridge of fine sand, then the
  // grains, each at its own brightness. The bolt stands above the sand.
  float sandCover = max(ridge * 0.75, grain) * (1.0 - bolt);
  vec3 sandShade = sandLight * mix(0.45, grainTone, grain) * lamp;
  plateFace = mix(plateFace, sandShade, sandCover);

  // The plate over the bench.
  light = mix(light, plateFace, onPlate);

  // Back to display values, with a little noise against banding in the
  // soft shadow and the sheen.
  vec3 color = dither(toDisplay(light), gl_FragCoord.xy);

  // Write the result, fully opaque.
  fragColor = vec4(color, 1.0);
}
