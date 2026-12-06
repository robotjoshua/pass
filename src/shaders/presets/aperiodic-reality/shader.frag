/**
 * @name Aperiodic Reality
 * @what Lays a tiling that never repeats over input A: Penrose's rhombs,
 *       or the square-and-rhomb tiling of Ammann and Beenker, each tile
 *       filled with the picture beneath it and outlined with a fine line.
 *       The tiling drifts and breathes slowly, and its tiles flip one at a
 *       time as the pattern shifts.
 * @how  The tiling is computed exactly for every pixel with de Bruijn's
 *       method: five families of evenly spaced parallel lines (four for
 *       the eight-fold tiling) at equal angles, each shifted by an offset.
 *       Every crossing of two lines is one tile, a rhomb with sides along
 *       the two families, placed at the sum of the line counts times the
 *       family directions. The shader finds which crossing's tile covers
 *       the pixel by testing the few crossings near the pixel's estimate in
 *       grid space. The offsets sum to zero for a true Penrose tiling; they
 *       drift slowly along that plane, which moves the tiling through its
 *       own phason flips. The breathing is a plain zoom, not an inflation.
 * @interview Each pixel works out its Penrose tile directly with de
 *            Bruijn's pentagrid: the crossing of two grid lines that owns
 *            the pixel gives the rhomb, and the rhomb samples the picture
 *            at its centre, so the tiling is exact, infinite and costs no
 *            recursion.
 */

#include "noise.glsl"
#include "color.glsl"

// Which tiling: Penrose's five-fold thick and thin rhombs, or the eight-fold
// tiling of squares and rhombs.
uniform int uAperiodicTiling; // @ui label="Tiling" group="Tiling" options="Penrose rhombs,Ammann-Beenker" default=0

// The length of a tile's side, as a share of the frame height.
uniform float uAperiodicTileSize; // @ui label="Tile size" group="Tiling" min=0.015 max=0.2 step=0.001 default=0.055

// The turn of the whole tiling, in degrees.
uniform float uAperiodicRotation; // @ui label="Rotation" group="Tiling" min=0 max=72 step=0.5 default=9

// Picks another of the uncountably many tilings: other offsets for the
// grid lines.
uniform int uAperiodicSeed; // @ui label="Seed" group="Tiling" min=0 max=999 default=11

// How a tile shows the picture: one flat colour from what lies under it,
// the picture itself tinted by the tile's kind, or flat colour shaded as a
// facet that faces its own way.
uniform int uAperiodicFill; // @ui label="Fill" group="Look" options="Mosaic,Glaze,Relief" default=0

// How strongly the two kinds of tile differ in tone.
uniform float uAperiodicContrast; // @ui label="Tile contrast" group="Look" min=0 max=1 step=0.01 default=0.25

// How far the thin tiles (or squares) are filled with the line colour.
uniform float uAperiodicInlay; // @ui label="Inlay" group="Look" min=0 max=1 step=0.01 default=0

// The width of the lines between tiles, in pixels on a frame 1080 high.
uniform float uAperiodicLineWidth; // @ui label="Line width" group="Look" min=0 max=6 step=0.05 default=1.2

// The colour of the lines.
uniform vec3 uAperiodicLineColor; // @ui label="Line colour" group="Look" default=#1c1d1f

// How fast the grid offsets drift, which flips tiles one at a time.
uniform float uAperiodicDrift; // @ui label="Drift" group="Motion" min=0 max=1 step=0.01 default=0.2

// How much the tiling slowly zooms in and out.
uniform float uAperiodicBreath; // @ui label="Breath" group="Motion" min=0 max=1 step=0.01 default=0.3

// How fast the tiling slides across the picture.
uniform float uAperiodicPan; // @ui label="Pan" group="Motion" min=0 max=1 step=0.01 default=0.15

// How far the pointer slides the tiling. 0 ignores it.
uniform float uAperiodicPointer; // @ui label="Pointer" group="Motion" min=0 max=1 step=0.01 default=0.3

// The most line families: five for Penrose. Ammann-Beenker uses four.
const int MAX_FAMILIES = 5;

// A full turn and the golden ratio.
const float TAU = 6.2831853;
const float GOLDEN = 1.6180340;

// The direction of line family `index` when there are `families` of them.
// Penrose's five point at fifths of a turn; the eight-fold tiling's four at
// eighths, which with their opposites make the eight directions of its
// edges.
vec2 familyDirection(int index, int families) {
  // The angle step: a fifth of a turn, or an eighth.
  float step = families == 5 ? TAU / 5.0 : TAU / 8.0;
  // The direction at that many steps.
  return vec2(cos(step * float(index)), sin(step * float(index)));
}

// The offset of each family's lines, from the seed, drifting with time.
// Penrose needs the five offsets to sum to a whole number (here 0), or the
// tiling is a different, non-Penrose one; the drift keeps the sum.
float familyOffset(int index, int families, float time) {
  // A fixed random offset for this family, -0.5 to 0.5.
  float fixedPart = hash(vec2(float(index) + 0.5, float(uAperiodicSeed) * 3.7 + 1.0)) - 0.5;
  // A slow wander, each family at its own pace and phase.
  float wander = 0.6 * sin(time * (0.11 + 0.03 * float(index)) + float(index) * 2.1);
  return fixedPart + wander;
}

void main() {
  // How many line families this tiling uses.
  int families = uAperiodicTiling == 0 ? 5 : 4;
  // Width over height of the frame.
  float aspect = uResolution.x / uResolution.y;

  // The drift's clock, scaled by its control.
  float driftTime = uTime * uAperiodicDrift;
  // The offsets for this moment, and their mean (subtracted for Penrose so
  // they sum to zero).
  float offsets[MAX_FAMILIES];
  float offsetSum = 0.0;
  // Each family's direction, worked out once here rather than in the
  // search below.
  vec2 directions[MAX_FAMILIES];
  for (int index = 0; index < MAX_FAMILIES; index++) {
    directions[index] = familyDirection(index, families);
    // Families past the count are unused, kept at 0.
    offsets[index] = index < families ? familyOffset(index, families, driftTime) : 0.0;
    offsetSum += offsets[index];
  }
  for (int index = 0; index < MAX_FAMILIES; index++) {
    // Penrose: remove the mean from each of the five. The eight-fold
    // tiling has no such rule.
    offsets[index] -= (families == 5 && index < 5) ? offsetSum / 5.0 : 0.0;
  }

  // This pixel in frame heights, from the middle of the frame.
  vec2 frame = (vUv - 0.5) * vec2(aspect, 1.0);
  // The breath: a slow zoom of up to a golden ratio either way, once a
  // minute.
  float zoom = pow(GOLDEN, uAperiodicBreath * sin(uTime * TAU / 60.0));
  // The pan: a slow slide along a gentle curve, plus the pointer's offset.
  vec2 pan = uAperiodicPan * vec2(uTime * 0.02, 0.4 * sin(uTime * 0.013)) + (uMouse - 0.5) * uAperiodicPointer * 0.5;
  // Turn the tiling by the Rotation control.
  float angle = radians(uAperiodicRotation);
  mat2 turn = mat2(cos(angle), sin(angle), -sin(angle), cos(angle));
  // The point in tiling space, where a tile's side is 1 long.
  vec2 point = turn * (frame / zoom + pan) / uAperiodicTileSize;

  // The tiling and the grid are nearly a scaled copy of each other: a tile
  // sits at about families / 2 times its grid crossing, plus the sum of
  // offset times direction. Undo that to estimate where in the grid this
  // point's crossing is.
  vec2 offsetShift = vec2(0.0);
  for (int index = 0; index < MAX_FAMILIES; index++) {
    // Each family's offset along its direction (unused families add 0).
    offsetShift += offsets[index] * directions[index] * (index < families ? 1.0 : 0.0);
  }
  vec2 gridEstimate = (point - offsetShift) * 2.0 / float(families);

  // The tile found: its corner, its two side directions, its place across
  // them (0-1 each way), and its two families.
  vec2 corner = vec2(0.0);
  vec2 sideA = vec2(1.0, 0.0);
  vec2 sideB = vec2(0.0, 1.0);
  vec2 across = vec2(0.5);
  int familyA = 0;
  int familyB = 1;
  bool found = false;

  // Try every pair of families, and for each the crossings of their lines
  // near the estimate: the line counts from one below to one above the
  // estimate's. Tested over millions of pixels at many sizes and drifts,
  // the right crossing was always among these nine.
  for (int first = 0; first < MAX_FAMILIES - 1; first++) {
    for (int second = 1; second < MAX_FAMILIES; second++) {
      // Each pair once, and only families this tiling has.
      if (second <= first || second >= families || found) {
        continue;
      }
      // The two families' directions.
      vec2 directionA = directions[first];
      vec2 directionB = directions[second];
      // The area their unit sides span; never 0, as the directions differ.
      float span = directionA.x * directionB.y - directionA.y * directionB.x;
      // The estimate's place among each family's lines.
      float lineA = floor(dot(gridEstimate, directionA) + offsets[first]);
      float lineB = floor(dot(gridEstimate, directionB) + offsets[second]);
      for (int stepA = -1; stepA <= 1; stepA++) {
        for (int stepB = -1; stepB <= 1; stepB++) {
          // The line numbers of this crossing.
          float countA = lineA + float(stepA);
          float countB = lineB + float(stepB);
          // Where the two lines cross in the grid: solve the pair of line
          // equations, grid . direction + offset = count, by Cramer's rule.
          vec2 rightSide = vec2(countA - offsets[first], countB - offsets[second]);
          vec2 crossing = vec2(rightSide.x * directionB.y - rightSide.y * directionA.y, rightSide.y * directionA.x - rightSide.x * directionB.x) / span;
          // The tile's corner: every other family's line count at the
          // crossing (rounded up), times its direction, plus these two
          // families' counts.
          vec2 tileCorner = countA * directionA + countB * directionB;
          for (int other = 0; other < MAX_FAMILIES; other++) {
            // Skip the two crossing families and any unused family.
            if (other == first || other == second || other >= families) {
              continue;
            }
            vec2 direction = directions[other];
            tileCorner += ceil(dot(crossing, direction) + offsets[other]) * direction;
          }
          // Where the point is across the tile: solve point - corner =
          // a * directionA + b * directionB.
          vec2 fromCorner = point - tileCorner;
          vec2 place = vec2(fromCorner.x * directionB.y - fromCorner.y * directionB.x, directionA.x * fromCorner.y - directionA.y * fromCorner.x) / span;
          // Inside the rhomb when both are between 0 and 1.
          if (!found && all(greaterThanEqual(place, vec2(0.0))) && all(lessThanEqual(place, vec2(1.0)))) {
            found = true;
            corner = tileCorner;
            sideA = directionA;
            sideB = directionB;
            across = place;
            familyA = first;
            familyB = second;
          }
        }
        // Found: no need to try the other crossings.
        if (found) {
          break;
        }
      }
    }
    // Found: no need to try the other pairs.
    if (found) {
      break;
    }
  }

  // The tile's kind. Penrose: families one apart (or four) meet at 72
  // degrees, a thick rhomb; two apart, at 144 degrees, a thin one. Eight-
  // fold: families two apart meet square; otherwise a 45-degree rhomb.
  int apart = familyB - familyA;
  bool thin = families == 5 ? (apart == 2 || apart == 3) : (apart == 2);

  // The tile's centre in tiling space, and back in the frame's 0-1 units.
  vec2 centre = corner + 0.5 * (sideA + sideB);
  vec2 centreFrame = ((transpose(turn) * (centre * uAperiodicTileSize)) - pan) * zoom;
  vec2 centreUv = centreFrame / vec2(aspect, 1.0) + 0.5;
  // Four points around the centre, halfway to the corners, in 0-1 units,
  // for an average that is steadier than one sample.
  vec2 quarterA = (transpose(turn) * (0.25 * (sideA + sideB) * uAperiodicTileSize)) * zoom / vec2(aspect, 1.0);
  vec2 quarterB = (transpose(turn) * (0.25 * (sideA - sideB) * uAperiodicTileSize)) * zoom / vec2(aspect, 1.0);

  // The tile's colour: the picture averaged over those points, as light.
  vec3 tileLight = (
    toLinear(texture(uInput, centreUv).rgb) * 2.0 +
    toLinear(texture(uInput, centreUv + quarterA).rgb) +
    toLinear(texture(uInput, centreUv - quarterA).rgb) +
    toLinear(texture(uInput, centreUv + quarterB).rgb) +
    toLinear(texture(uInput, centreUv - quarterB).rgb)
  ) / 6.0;
  // The picture itself at this pixel, as light.
  vec3 pictureLight = toLinear(texture(uInput, vUv).rgb);

  // The two kinds of tile, a step apart in tone: thick lighter, thin darker.
  float kindTone = thin ? 1.0 - 0.5 * uAperiodicContrast : 1.0 + 0.3 * uAperiodicContrast;

  vec3 light;
  if (uAperiodicFill == 1) {
    // Glaze: the picture shows through, toned by the kind of tile.
    light = pictureLight * kindTone;
  } else if (uAperiodicFill == 2) {
    // Relief: the tile is a facet tipped toward the direction its long
    // diagonal points, lit from the upper left, so the tiling reads as a
    // carved surface.
    vec2 facing = normalize(sideA + sideB);
    // The facing back in the frame's directions, so the light stays put
    // when the tiling turns.
    vec2 facingFrame = transpose(turn) * facing;
    // How much it faces the light: 1 toward, -1 away.
    float lit = dot(facingFrame, normalize(vec2(-0.6, 0.8)));
    light = tileLight * kindTone * (1.0 + 0.45 * uAperiodicContrast * lit + 0.1 * lit);
  } else {
    // Mosaic: one flat colour per tile.
    light = tileLight * kindTone;
  }

  // Inlay: thin tiles (or squares) filled toward the line colour.
  light = mix(light, toLinear(uAperiodicLineColor), thin ? uAperiodicInlay : 0.0);

  // The distance to the tile's nearest side, in tiling units: the share
  // across times the height of the rhomb, which is the sine of its angle.
  float height = abs(sideA.x * sideB.y - sideA.y * sideB.x);
  float toSide = min(min(across.x, 1.0 - across.x), min(across.y, 1.0 - across.y)) * height;
  // In pixels of this frame.
  float toSidePixels = toSide * uAperiodicTileSize * zoom * uResolution.y;
  // The line's half width in pixels, scaled to the frame's height.
  float halfWidth = 0.5 * uAperiodicLineWidth * uResolution.y / 1080.0;
  // 1 on the line, fading to 0 over one pixel, so the edge is smooth.
  float line = (1.0 - smoothstep(halfWidth - 0.5, halfWidth + 0.5, toSidePixels)) * step(0.001, uAperiodicLineWidth);
  // A pixel no tile was found for (never expected) is drawn as line.
  line = found ? line : 1.0;
  light = mix(light, toLinear(uAperiodicLineColor), line);

  // Back to display values, dithered against banding.
  fragColor = vec4(dither(toDisplay(light), gl_FragCoord.xy), 1.0);
}
