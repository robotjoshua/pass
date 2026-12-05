/**
 * @name Fingerprints
 * @what Inked fingerprints on a record card: ridges that sweep around a
 *       core as a loop, a whorl or an arch, with the forks, dead ends and
 *       uneven pressure of a real print, slowly rearranging themselves.
 * @how  Each print has a map of which way its ridges run. The map is built
 *       from the print's singular points: the direction turns by half a
 *       turn around a core and by half a turn the other way around a
 *       delta. Hundreds of small patches of straight stripes are then
 *       scattered over the print, each turned to follow the map, and added
 *       up. Where neighbouring patches agree the stripes join into long
 *       ridges; where they cannot, a ridge ends or forks. The sum is cut
 *       off at a level to give ink or paper.
 * @interview The ridges are Gabor noise steered by an orientation field:
 *            small striped kernels aligned to a direction map built from
 *            the print's cores and deltas, summed and thresholded, so the
 *            forks and endings appear wherever the kernels disagree.
 */

#include "noise.glsl"
#include "color.glsl"

// The kind of print. A loop's ridges enter from one side, turn around the
// core and leave the same side. A whorl's circle the core. An arch's rise
// in the middle and have no core at all. With several prints on the card,
// this is the first and the others take the kinds in turn.
uniform int uFingerprintPattern; // @ui label="Pattern" group="Form" options="Loop,Whorl,Arch" default=0

// How many prints are on the card: one row of up to five, or two rows.
uniform int uFingerprintCount; // @ui label="Prints" group="Form" min=1 max=10 default=1

// How many ridges cross the print from top to bottom.
uniform float uFingerprintRidges; // @ui label="Ridges" group="Form" min=14 max=60 step=1 default=34

// How often a ridge ends or forks. Low gives long unbroken ridges.
uniform float uFingerprintMinutiae; // @ui label="Minutiae" group="Form" min=0 max=1 step=0.01 default=0.4

// How far the whole print is pulled out of shape, as skin is when a
// finger is pressed and rolled.
uniform float uFingerprintDistortion; // @ui label="Distortion" group="Form" min=0 max=1 step=0.01 default=0.35

// A different finger for every number.
uniform int uFingerprintSeed; // @ui label="Seed" group="Form" min=0 max=999 default=12

// How wide the inked ridges are against the gaps between them.
uniform float uFingerprintWeight; // @ui label="Weight" group="Ink" min=0 max=1 step=0.01 default=0.5

// How uneven the inking is: patches pressed hard and patches barely
// touched, and a ragged edge.
uniform float uFingerprintPressure; // @ui label="Pressure" group="Ink" min=0 max=1 step=0.01 default=0.5

// How fast the ridges rearrange themselves. 0 holds them still.
uniform float uFingerprintEvolve; // @ui label="Evolve" group="Motion" min=0 max=1 step=0.01 default=0.25

// Enlarges the card about its centre. High values look into one print.
uniform float uFingerprintZoom; // @ui label="Zoom" group="View" min=0.6 max=5 step=0.01 default=1

// How far the pointer drags the cores of the prints with it.
uniform float uFingerprintPointer; // @ui label="Pointer" group="View" min=0 max=1 step=0.01 default=0.5

// How strongly the card's printed boxes show around the prints.
uniform float uFingerprintCard; // @ui label="Card lines" group="View" min=0 max=1 step=0.01 default=0.5

// The colour of the ink.
uniform vec3 uFingerprintInkColor; // @ui label="Ink" group="Colour" default=#14151a

// The colour of the card.
uniform vec3 uFingerprintPaperColor; // @ui label="Paper" group="Colour" default=#ece6d8

// A full turn, for waves.
const float TAU = 6.28318531;

// How wide a print is for its height.
const float PRINT_ASPECT = 0.74;

// How wide the box around a print is for its height.
const float BOX_ASPECT = 0.82;

// How many striped patches each cell of the scattering grid holds. Fewer
// at low quality: the ridges keep their look but fork in other places.
#if PASS_QUALITY == 1
const int PATCHES = 3;
#else
const int PATCHES = 2;
#endif

// Multiply two directions written as complex numbers (x + iy), which adds
// their angles.
vec2 turnBy(vec2 direction, vec2 turn) {
  return vec2(direction.x * turn.x - direction.y * turn.y, direction.x * turn.y + direction.y * turn.x);
}

// The direction from a singular point to a place, as a unit vector. The
// max() keeps the length away from zero at the point itself.
vec2 directionFrom(vec2 point, vec2 place) {
  vec2 offset = place - point;
  return offset / max(length(offset), 0.0001);
}

// What makes one print different from another: its kind, where its cores
// and deltas are, and how strongly its ridges arch.
struct Print {
  // 0 loop, 1 whorl, 2 arch.
  int pattern;
  // The two cores. A loop uses only the first.
  vec2 coreA;
  vec2 coreB;
  // The two deltas. A loop uses only the first.
  vec2 deltaA;
  vec2 deltaB;
  // How steeply ridges rise over the middle of the print.
  float arch;
};

// Which way the ridges run at a place on a print, as the direction across
// them (the "normal"), a unit vector. Places are measured from the print's
// centre in half print-heights.
vec2 ridgeNormal(Print print, vec2 place) {
  // Start with ridges lying flat and bulging upward in the middle. The
  // slope of a bump exp(-x^2) is steepest either side of its top; the
  // second bell keeps the bulge to the middle of the print's height.
  float slope = -print.arch * place.x * exp(-place.x * place.x * 4.0) * exp(-place.y * place.y * 1.5);

  // A ridge's direction has no arrow: pointing left is pointing right. So
  // the map stores twice the angle, for which both give the same value.
  // For a slope t these are the cosine and sine of twice its angle.
  vec2 doubled = vec2(1.0 - slope * slope, 2.0 * slope) / (1.0 + slope * slope);

  if (print.pattern != 2) {
    // A core adds the angle around itself to twice the ridge angle, so the
    // ridges turn half a turn in one trip around it. A delta takes its
    // angle away, turning them half a turn the other way.
    doubled = turnBy(doubled, directionFrom(print.coreA, place));
    doubled = turnBy(doubled, directionFrom(print.deltaA, place) * vec2(1.0, -1.0));
  }
  if (print.pattern == 1) {
    // A whorl has a second core and a second delta.
    doubled = turnBy(doubled, directionFrom(print.coreB, place));
    doubled = turnBy(doubled, directionFrom(print.deltaB, place) * vec2(1.0, -1.0));
  }

  // Halve the angle. The direction midway between "east" and the doubled
  // direction has half its angle; when the doubled one points due west
  // the two cancel, and the answer is straight up.
  vec2 along = doubled.x > -0.9999 ? normalize(vec2(1.0 + doubled.x, doubled.y)) : vec2(0.0, 1.0);

  // Across the ridges is a quarter turn from along them.
  return vec2(-along.y, along.x);
}

void main() {
  // Centre the frame on zero and measure in frame heights, then shrink
  // the measurements to enlarge the card.
  float aspect = uResolution.x / uResolution.y;
  vec2 screen = (gl_FragCoord.xy - 0.5 * uResolution) / uResolution.y / uFingerprintZoom;

  // The card is cut into boxes, one for each print: a single row for up
  // to five, and two rows, as on a ten-print record card, for more.
  float count = float(uFingerprintCount);
  float rows = count > 5.0 ? 2.0 : 1.0;
  float columns = ceil(count / rows);
  float columnWidth = aspect / columns;
  float rowHeight = 1.0 / rows;
  // Which column and row this pixel is in, counted from the top left.
  float column = clamp(floor((screen.x + 0.5 * aspect) / columnWidth), 0.0, columns - 1.0);
  float row = clamp(floor((0.5 - screen.y) / rowHeight), 0.0, rows - 1.0);
  // The print's number, counted along the rows, and whether the card has
  // that many: an odd count leaves the last box of the second row empty.
  float number = row * columns + column;
  float taken = step(number, count - 0.5);
  // The middle of the box.
  vec2 boxCentre = vec2((column + 0.5) * columnWidth - 0.5 * aspect, 0.5 - (row + 0.5) * rowHeight);

  // The box's height: 84 hundredths of its row, or less if the column is
  // too narrow for a box that tall.
  float boxHeight = min(0.84 * rowHeight, columnWidth * 0.9 / BOX_ASPECT);
  // Half the print's height: the print fills 86 hundredths of its box.
  float printHalf = 0.5 * boxHeight * 0.86;

  // This pixel's place on the print, in half print-heights from its
  // centre, and the size of a pixel in the same units.
  vec2 place = (screen - boxCentre) / printHalf;
  float pixel = 1.0 / (printHalf * uFingerprintZoom * uResolution.y);

  // A number that is different for every print and every seed, used to
  // send the random numbers somewhere new.
  float identity = float(uFingerprintSeed) * 7.0 + number * 131.0;
  vec2 key = vec2(identity, identity * 0.37 + 5.0);

  // Slow, smooth wandering for the singular points: two noise readings
  // per point that drift with time, centred on zero.
  float drift = uTime * uFingerprintEvolve * 0.15;
  vec2 wanderA = vec2(valueNoise(key + vec2(drift, 0.0)), valueNoise(key + vec2(0.0, drift + 9.0))) - 0.5;
  vec2 wanderB = vec2(valueNoise(key + vec2(drift + 21.0, 4.0)), valueNoise(key + vec2(4.0, drift + 33.0))) - 0.5;

  // The pointer's pull on the cores. It rests at the middle of the frame.
  vec2 pull = (uMouse - 0.5) * uFingerprintPointer * 0.6;

  // Describe this print. The side its loop leans to is random.
  Print print;
  print.pattern = (uFingerprintPattern + int(number)) % 3;
  float lean = hash(key + 2.0) < 0.5 ? -1.0 : 1.0;
  if (print.pattern == 0) {
    // A loop: the core above the middle, the delta below and to one side.
    print.coreA = vec2(-0.06 * lean, 0.1) + wanderA * 0.25 + pull;
    print.deltaA = vec2(0.42 * lean, -0.52) + wanderB * 0.12;
    print.arch = 0.6;
  } else if (print.pattern == 1) {
    // A whorl: two cores close together, one above the other, and a delta
    // low on each side.
    print.coreA = vec2(0.04 * lean, 0.2) + wanderA * 0.2 + pull;
    print.coreB = vec2(-0.04 * lean, 0.0) + wanderB * 0.2 + pull;
    print.deltaA = vec2(-0.5, -0.5) + wanderB * 0.08;
    print.deltaB = vec2(0.5, -0.52) + wanderA * 0.08;
    print.arch = 0.3;
  } else {
    // An arch: no singular points, only a strong rise in the middle.
    print.arch = 2.6 + wanderA.x * 1.5;
  }

  // The outline of the print: an oval, 1 at its edge. Squaring the
  // squares makes it squarer than an ellipse, like a pressed fingertip.
  vec2 oval = place / vec2(PRINT_ASPECT, 1.0);
  float fromMiddle = pow(dot(oval * oval, oval * oval), 0.25);

  // A ragged edge that reaches in and out of that outline.
  float ragged = fbm(place * 5.0 + key + 90.0) - 0.475;
  // 1 well inside the print, fading to 0 at its ragged edge.
  float inside = 1.0 - smoothstep(0.74, 1.0, fromMiddle + ragged * 0.3 * (0.3 + uFingerprintPressure));

  // Whether any of the print reaches this pixel. Most of a card is bare
  // paper, and there the ridges, which are most of the work, are skipped.
  bool printed = inside > 0.0 && taken > 0.5;

  // The place on the skin, and how hard this part of the finger was
  // pressed, about 0 to 1. Bare paper keeps these plain values.
  vec2 skin = place;
  float pressed = 0.475;
  if (printed) {
    // Pull the print out of shape: move every place by a slowly varying
    // amount, read from two fields of smooth noise, one for each axis.
    vec2 warp = vec2(fbm(place * 1.2 + key), fbm(place * 1.2 + key + 40.0)) - 0.475;
    skin = place + warp * uFingerprintDistortion * 0.35;
    // The pressure comes in large soft patches.
    pressed = fbm(place * 2.2 + key + 70.0);
  }

  // The distance from one ridge to the next, in half print-heights.
  float wavelength = 2.0 / uFingerprintRidges;
  // How far each striped patch reaches, in ridges. Small patches disagree
  // with their neighbours more often, which makes more forks and endings.
  float reach = mix(7.0, 2.4, uFingerprintMinutiae) * wavelength;

  // The scattering grid: cells one patch-reach wide. A patch can only
  // touch this pixel from this cell or one of its eight neighbours.
  vec2 gridPlace = skin / reach;
  vec2 homeCell = floor(gridPlace);

  // The running sum of the stripes, and of the patches' strengths squared,
  // which says how large the sum would be expected to get.
  float stripes = 0.0;
  float expected = 0.0;
  if (printed) {
    for (int row = -1; row <= 1; row++) {
      for (int columnStep = -1; columnStep <= 1; columnStep++) {
        // One of the nine cells.
        vec2 cell = homeCell + vec2(columnStep, row);
        for (int index = 0; index < PATCHES; index++) {
          // A place in the random numbers for this patch.
          vec2 patchKey = cell + key + float(index) * vec2(17.0, 59.0);
          // Where the patch sits in its cell, 0-1 each way.
          vec2 inCell = vec2(hash(patchKey), hash(patchKey + 7.0));
          // A small circle the patch travels around over time, a quarter of
          // a cell across, each patch starting at a different point of it.
          // This is what keeps the ridges slowly rearranging.
          float swing = uTime * uFingerprintEvolve * 0.5 + hash(patchKey + 13.0) * TAU;
          inCell += 0.12 * vec2(cos(swing), sin(swing));
          // The patch's centre on the print.
          vec2 centre = (cell + inCell) * reach;

          // From the centre to this pixel, and how far that is as a share
          // of the patch's reach, squared.
          vec2 fromCentre = skin - centre;
          float share = dot(fromCentre, fromCentre) / (reach * reach);
          if (share < 1.0) {
            // The patch's strength: full at its centre, fading smoothly to
            // nothing at its edge.
            float strength = (1.0 - share) * (1.0 - share);
            // The ridge direction halfway between the centre and the pixel.
            // Reading it there, not at the centre, lets the stripes curve
            // with the map instead of running straight.
            vec2 normal = ridgeNormal(print, 0.5 * (skin + centre));
            // The stripes: a wave across the ridges with a crest through
            // the patch's centre.
            stripes += strength * cos(TAU * dot(normal, fromCentre) / wavelength);
            // A wave's square averages a half.
            expected += 0.5 * strength * strength;
          }
        }
      }
    }
  }
  // Scale the sum so that it swings about as far everywhere, however
  // many patches happened to land here: about -1.5 to 1.5.
  float ridge = stripes / sqrt(expected + 0.02);

  // The level the stripes are cut at. A heavier weight or a harder press
  // lowers it, which widens the ridges; toward the edge it rises until
  // the ridges thin out and break up.
  float level = (0.5 - uFingerprintWeight) * 1.6
    - (pressed - 0.475) * uFingerprintPressure * 2.4
    + (1.0 - inside) * 1.6;

  // Ink where the stripes are above the level, with an edge one pixel
  // wide: fwidth() is how much the value changes from this pixel to the
  // next.
  float edgeWidth = max(fwidth(ridge), 0.0001);
  float ink = smoothstep(-0.6 * edgeWidth, 0.6 * edgeWidth, ridge - level);

  // Pores: sweat glands open along the top of every ridge and leave
  // pinholes in the ink. One possible pore per cell of a fine grid, shown
  // only near the middle of a ridge.
  vec2 poreGrid = skin / (wavelength * 0.8);
  vec2 poreCell = floor(poreGrid);
  vec2 poreCentre = 0.5 + (vec2(hash(poreCell + key), hash(poreCell + key + 3.0)) - 0.5) * 0.6;
  float fromPore = distance(fract(poreGrid), poreCentre);
  // A pore is a sixth of a ridge-to-ridge distance across, soft-edged.
  float poreWidth = pixel / (wavelength * 0.8);
  float pore = 1.0 - smoothstep(0.13 - poreWidth, 0.13 + poreWidth, fromPore);
  ink *= 1.0 - 0.8 * pore * smoothstep(level + 0.3, level + 0.9, ridge);

  // The ink is not laid evenly: fine mottling, and less of it where the
  // finger pressed lightly.
  float mottle = valueNoise(skin * 160.0 + key);
  float density = (0.78 + 0.22 * mottle) * mix(1.0, 0.55 + 0.6 * pressed, uFingerprintPressure);
  // The share of this pixel covered by ink, none outside the print.
  float cover = ink * clamp(density, 0.0, 1.0) * smoothstep(0.0, 0.25, inside) * taken;

  // The card's printed box around each print: a hairline one and a half
  // pixels wide. Distances here are in frame heights before the zoom.
  vec2 boxHalf = 0.5 * vec2(boxHeight * BOX_ASPECT, boxHeight);
  vec2 fromBox = abs(screen - boxCentre) - boxHalf;
  float boxEdge = abs(max(fromBox.x, fromBox.y));
  float hairline = 1.5 / (uFingerprintZoom * uResolution.y);
  float boxLine = (1.0 - smoothstep(0.3 * hairline, 1.0 * hairline, boxEdge)) * uFingerprintCard * 0.6;

  // The card: its colour, with the soft cloudiness and the fine fibres
  // of paper. The fibres are noise stretched along one direction.
  vec2 sheet = (gl_FragCoord.xy - 0.5 * uResolution) / uResolution.y;
  float cloud = fbm(sheet * 3.0 + 11.0);
  float fibre = valueNoise(vec2(sheet.x * 60.0 + sheet.y * 25.0, sheet.y * 500.0));
  float paperTone = 1.0 + (cloud - 0.475) * 0.1 + (fibre - 0.5) * 0.04;

  // Colours as amounts of light.
  vec3 paperLight = toLinear(uFingerprintPaperColor) * paperTone;
  vec3 inkLight = toLinear(uFingerprintInkColor);

  // A faint grey smear where the fingertip touched between the ridges.
  float smear = 0.07 * smoothstep(0.0, 0.6, inside) * uFingerprintPressure * taken;

  // Ink covers the paper by the share worked out above. Covering is a
  // matter of area, so the blend is of amounts of light.
  vec3 light = mix(paperLight, inkLight, max(cover, max(boxLine, smear)));

  // Back to display values, with a little noise against banding.
  vec3 color = dither(toDisplay(light), gl_FragCoord.xy);

  // Write the result, fully opaque.
  fragColor = vec4(color, 1.0);
}
