/**
 * @name Microscopic Organisms
 * @what Shows a living cell culture as an interference-contrast microscope
 *       does: a sheet of clear cells that looks carved in relief and lit
 *       from one side, each with a raised nucleus and grainy contents, the
 *       cells slowly shifting against their neighbours while a ciliate, a
 *       diatom and a few bacteria swim over them.
 * @how  The shader first builds a height map of how much glass-like matter
 *       the light passes through at each point. Cells come from a Voronoi
 *       pattern: every point belongs to the nearest of a set of drifting
 *       centres, and its distance to the border with the next nearest
 *       shapes the cell's rounded edge. A nucleus, grains of noise and the
 *       swimmers, each a simple outline, add their own thickness. The
 *       microscope's trick is then to show not the height but its slope
 *       along one direction, so slopes facing the light turn bright, slopes
 *       facing away turn dark, and flat areas stay mid grey.
 * @interview Interference contrast displays the directional derivative of
 *            optical thickness, so I build a height field from Voronoi
 *            cells and signed distance swimmers and shade it by its slope
 *            along the shear axis, which gives transparent cells their
 *            embossed look.
 */

#include "noise.glsl"
#include "color.glsl"

// How large the cells look, like changing the microscope's objective.
uniform float uMicroscopicMagnification; // @ui label="Magnification" group="Form" min=0.5 max=2.5 step=0.01 default=1

// How much of the dish the culture has covered: low leaves islands of cells
// in open medium, 1 is a closed sheet.
uniform float uMicroscopicConfluence; // @ui label="Confluence" group="Form" min=0.1 max=1 step=0.01 default=0.62

// How grainy the insides of the cells are.
uniform float uMicroscopicGranularity; // @ui label="Granules" group="Form" min=0 max=1 step=0.01 default=0.5

// How many free-swimming organisms cross the culture. They take turns
// being a ciliate, a clump of bacteria and a diatom.
uniform int uMicroscopicSwimmers; // @ui label="Swimmers" group="Form" min=0 max=6 default=3

// Each number lays out a different culture.
uniform int uMicroscopicSeed; // @ui label="Seed" group="Form" min=0 max=999 default=52

// How fast everything lives: cells shifting, grains streaming, swimmers
// swimming. 0 holds it still.
uniform float uMicroscopicSpeed; // @ui label="Speed" group="Motion" min=0 max=3 step=0.01 default=1

// How far the pointer slides the dish under the lens. 0 ignores it.
uniform float uMicroscopicPointer; // @ui label="Pointer" group="Motion" min=0 max=1 step=0.01 default=0.3

// How the microscope makes clear cells visible. Interference: relief lit
// from one side. Darkfield: only edges glow, on black. Fluorescence: stained
// parts glow in their dye's colour, on black.
uniform int uMicroscopicContrast; // @ui label="Contrast" group="Light" options="Interference,Darkfield,Fluorescence" default=0

// How strongly slopes turn bright and dark.
uniform float uMicroscopicRelief; // @ui label="Relief" group="Light" min=0.2 max=3 step=0.01 default=1

// The direction the relief appears lit from, in degrees.
uniform float uMicroscopicShearAngle; // @ui label="Light angle" group="Light" min=0 max=360 step=1 default=135

// The colour of the lit field behind the cells.
uniform vec3 uMicroscopicFieldColor; // @ui label="Field" group="Colour" default=#8f9a90

// The dye that marks the nuclei.
uniform vec3 uMicroscopicNucleusStain; // @ui label="Nucleus stain" group="Colour" default=#4a7dff

// The dye that marks membranes and granules.
uniform vec3 uMicroscopicMembraneStain; // @ui label="Membrane stain" group="Colour" default=#58e08a

// How much dye the culture has taken up. In interference contrast it tints
// the cells faintly; in the other two it colours the glow.
uniform float uMicroscopicStain; // @ui label="Stain" group="Colour" min=0 max=1 step=0.01 default=0.1

#if PASS_QUALITY == 1
// High: two sizes of granule inside the cells.
const int GRANULE_LAYERS = 2;
#else
// Low: one size of granule, which halves the work spent on them.
const int GRANULE_LAYERS = 1;
#endif

// A full turn in radians.
const float TWO_PI = 6.2831853;

// How many cells fit up the frame at magnification 1.
const float CELLS_ACROSS = 5.5;

// The most swimmers the view can hold; the Swimmers control picks how many.
const int MAX_SWIMMERS = 6;

// How far a cell can reach from its centre, in cell spacings. Inside a
// packed sheet its neighbours stop it sooner; at the edge of the culture
// this rounds it off.
const float CELL_REACH = 0.68;

// How wide the sloping rim of a cell is, in cell spacings.
const float RIM_WIDTH = 0.3;

// The radius of a nucleus, in cell spacings.
const float NUCLEUS_RADIUS = 0.17;

// The nine cell centres around this pixel, measured from the corner of its
// grid square, two random numbers for each, and whether a cell has grown
// there at all (1) or the spot is still open medium (0). Worked out once
// per pixel and read by each of the three height samples.
vec2 siteAt[9];
vec2 chanceAt[9];
float grownAt[9];

// The cell this pixel belongs to, also worked out once per pixel: which of
// the nine it is (-1 for none), its centre, its two random numbers, how far
// it reaches at this moment, where its nucleus is and how large, and where
// the nucleoli sit inside the nucleus.
int ownerSlot;
vec2 ownerSite;
vec2 ownerChance;
float ownerReach;
vec2 nucleusPlace;
float nucleusSize;
vec2 nucleolusOffset;

// The owning cell's border with each of the other eight: the direction
// facing that neighbour, and how far along that direction the border lies.
vec2 borderFacing[9];
float borderPlace[9];

// Each swimmer, worked out once per pixel: where it is, the direction it
// points, its length, one random number of its own, and whether this pixel
// is anywhere near it.
vec2 swimmerPlace[MAX_SWIMMERS];
vec2 swimmerHeading[MAX_SWIMMERS];
float swimmerSpan[MAX_SWIMMERS];
float swimmerChance[MAX_SWIMMERS];
bool swimmerNear[MAX_SWIMMERS];

// A random number 0-1 for a whole-number grid square and a channel, tied to
// the Seed control.
float seeded(vec2 square, float channel) {
  return hash(square + vec2(float(uMicroscopicSeed) * 13.0 + channel * 57.0, channel * 31.0));
}

// Turn a point by an angle, counter-clockwise.
vec2 turned(vec2 point, float angle) {
  // The sine and cosine of the angle.
  float sine = sin(angle);
  float cosine = cos(angle);
  return vec2(cosine * point.x - sine * point.y, sine * point.x + cosine * point.y);
}

// Small round grains, at most one to a grid square, each with its own place
// and size. Returns 1 at a grain's middle, falling to 0 at its edge.
float grainDots(vec2 point) {
  // The grid square this point is in, and where it sits inside it.
  vec2 square = floor(point);
  vec2 inside = fract(point);
  // One random number for the square; its later digits serve as three more.
  float chance = hash(square);
  float chanceB = fract(chance * 64.0);
  float chanceC = fract(chance * 4096.0);
  // The grain's centre, kept clear of the square's edges so it is never cut.
  vec2 center = 0.3 + 0.4 * vec2(chanceB, chanceC);
  // Its radius, between a tenth and a quarter of the square.
  float radius = 0.1 + 0.15 * fract(chance * 512.0);
  // Two squares in five are left empty, so the grains do not form a grid.
  float present = step(0.4, chance);
  return (1.0 - smoothstep(radius * 0.5, radius, distance(inside, center))) * present;
}

// Cells pack like a honeycomb, not like tiles, so their centres are dealt
// out on a slanted grid: each row sits half a step to the side of the row
// below and 0.866 of a step above it (the height of an equal-sided
// triangle). These two functions go from grid numbers to a real position
// and back.
vec2 fromGrid(vec2 grid) {
  return vec2(grid.x + 0.5 * grid.y, 0.8660254 * grid.y);
}

vec2 toGrid(vec2 position) {
  // Undo the row height first, then the sideways slide.
  float row = position.y / 0.8660254;
  return vec2(position.x - 0.5 * row, row);
}

// Find the nine cell centres around a grid square and store them, measured
// from that square's corner. Each centre has a resting place inside its own
// square and circles it slowly, which is what makes the cells shift against
// one another.
void placeSites(vec2 square, float time) {
  // The Seed slides the pattern of islands along, so each seed grows the
  // culture in different places.
  float islandShift = float(uMicroscopicSeed) * 2.4;
  // Confluence sets how much of the dish counts as reached: about a tenth
  // of it at the lowest setting, all of it at 1. Squaring the control makes
  // the sheet close up faster toward the top of its range, as a real
  // culture does.
  float cover = mix(0.25, 1.03, uMicroscopicConfluence * uMicroscopicConfluence);
  for (int row = -1; row <= 1; row++) {
    for (int column = -1; column <= 1; column++) {
      // This neighbour's place in the list, its offset and its own square.
      int slot = (row + 1) * 3 + column + 1;
      vec2 offset = vec2(column, row);
      vec2 neighbour = square + offset;
      // Its two random numbers: one drawn, the other its later digits.
      float drawn = seeded(neighbour, 1.0);
      vec2 chance = vec2(drawn, fract(drawn * 64.0));
      // Its resting place: the middle of its square, strayed by up to a
      // quarter of a step each way. Small enough that no cell outside these
      // nine can ever reach this pixel.
      vec2 rest = fromGrid(offset + 0.5) + 0.5 * (chance - 0.5);
      // A small circle traced around that place at the cell's own pace.
      vec2 drift = 0.07 * vec2(sin(time * (0.4 + 0.5 * chance.x) + chance.y * 40.0), cos(time * (0.35 + 0.5 * chance.y) + chance.x * 40.0));
      siteAt[slot] = rest + drift;
      chanceAt[slot] = chance;
      // Has the culture reached this square? Three broad waves crossing in
      // different directions add up to soft islands a few cells across, and
      // their sum runs from 0 to 1. Squares where it is under the cover
      // level have a cell.
      float reached =
        0.5 +
        0.167 *
          (sin(dot(neighbour, vec2(0.72, 0.3)) + islandShift) +
            sin(dot(neighbour, vec2(-0.4, 0.61)) + islandShift * 1.7) +
            sin(dot(neighbour, vec2(0.16, -0.92)) + islandShift * 2.9));
      grownAt[slot] = step(reached, cover);
    }
  }
}

// Decide which cell a point belongs to and prepare everything about that
// cell that the three height samples share. `local` is the point measured
// from the grid square's corner, in cell spacings.
void chooseOwner(vec2 local, float time) {
  // The nearest centre where a cell has grown owns the point. Squares the
  // culture has not reached are passed over.
  float nearest = 8.0;
  ownerSlot = -1;
  for (int slot = 0; slot < 9; slot++) {
    float away = distance(local, siteAt[slot]);
    if (grownAt[slot] > 0.5 && away < nearest) {
      nearest = away;
      ownerSlot = slot;
    }
  }
  // No cell anywhere near: open medium, nothing more to prepare.
  if (ownerSlot < 0) {
    return;
  }
  // The owning cell's centre and random numbers.
  ownerSite = siteAt[ownerSlot];
  ownerChance = chanceAt[ownerSlot];
  // The cell breathes: its reach swells and shrinks a little at its own pace.
  ownerReach = CELL_REACH * (1.0 + 0.06 * sin(time * (0.6 + ownerChance.x) + ownerChance.y * 50.0));
  // The nucleus sits a little off centre, and its size varies cell to cell.
  nucleusPlace = ownerSite + 0.1 * (ownerChance.yx - 0.5);
  nucleusSize = NUCLEUS_RADIUS * (0.85 + 0.3 * ownerChance.y);
  // The two nucleoli sit either side of the nucleus's middle, along a
  // direction picked by the cell's numbers.
  nucleolusOffset = nucleusSize * 0.42 * vec2(cos(ownerChance.x * TWO_PI), sin(ownerChance.x * TWO_PI));

  // The border with each neighbouring cell is the line halfway between the
  // two centres. Store the direction facing the neighbour and how far along
  // it the halfway point lies; a sample then finds its distance to the
  // border with one multiplication.
  for (int slot = 0; slot < 9; slot++) {
    if (slot != ownerSlot && grownAt[slot] > 0.5) {
      // From this cell's centre toward the neighbour's, at length 1.
      vec2 toward = siteAt[slot] - ownerSite;
      vec2 facing = toward / max(length(toward), 1e-4);
      borderFacing[slot] = facing;
      borderPlace[slot] = dot(0.5 * (ownerSite + siteAt[slot]), facing);
    } else {
      // No neighbour there: a border too far away to ever matter.
      borderFacing[slot] = vec2(0.0);
      borderPlace[slot] = 8.0;
    }
  }
}

// Read the cell sheet at a point. `spot` is the point in cell spacings,
// `local` the same point measured from the grid square's corner, and `time`
// the moment. Returns thickness, nucleus and membrane.
vec3 readSheet(vec2 spot, vec2 local, float time) {
  // Open medium: nothing but flat liquid.
  if (ownerSlot < 0) {
    return vec3(0.0);
  }
  // How far the point is from the cell's centre.
  float nearest = distance(local, ownerSite);

  // Find how far the point is from the cell's border: its distance to the
  // nearest of the halfway lines. Where two borders meet, the smaller of
  // the two is eased into the other, which rounds the cell's corners.
  float toBorder = 8.0;
  for (int slot = 0; slot < 9; slot++) {
    // How far short of this border the point is.
    float toLine = borderPlace[slot] - dot(local, borderFacing[slot]);
    // A smooth minimum: where the two are within 0.12 of each other the
    // result dips a little below both.
    float ease = max(0.12 - abs(toBorder - toLine), 0.0) / 0.12;
    toBorder = min(toBorder, toLine) - ease * ease * 0.03;
  }

  // How far inside the cell's edge this point is. The edge is the border
  // with the next cell or the cell's own reach, whichever comes first.
  float inside = min(toBorder, ownerReach - nearest);
  // The cell body, pillow-shaped: zero at the edge, climbing steeply at
  // first and then levelling off across the rim's width.
  float climb = clamp(inside / RIM_WIDTH, 0.0, 1.0);
  float body = climb * (2.0 - climb);
  float height = body * (0.72 + 0.28 * (1.0 - nearest / ownerReach));

  // The nucleus is a low raised disc.
  float toNucleus = distance(local, nucleusPlace);
  float nucleus = (1.0 - smoothstep(nucleusSize * 0.72, nucleusSize, toNucleus)) * body;
  // Inside it, two nucleoli: small dense dots.
  float nucleoli =
    (1.0 - smoothstep(nucleusSize * 0.12, nucleusSize * 0.24, distance(local, nucleusPlace + nucleolusOffset))) +
    (1.0 - smoothstep(nucleusSize * 0.1, nucleusSize * 0.2, distance(local, nucleusPlace - nucleolusOffset * 0.8)));
  height += nucleus * 0.42 + nucleoli * nucleus * 0.3;

  // Granules: the grainy contents of the cell, as small round droplets
  // that stream slowly through it. They stay clear of the rim and the
  // nucleus itself.
  float grains = 0.0;
  float grainSize = 9.0;
  float grainHeight = 1.0;
  vec2 stream = time * 0.05 * (ownerChance - 0.5);
  for (int layer = 0; layer < GRANULE_LAYERS; layer++) {
    // This layer's droplets, offset by the cell's numbers so no two cells
    // share a pattern.
    grains += grainHeight * grainDots((spot + stream) * grainSize + ownerChance * 20.0);
    // The second layer is about twice as fine and half as tall.
    grainSize *= 2.3;
    grainHeight *= 0.5;
  }
  grains *= smoothstep(0.05, 0.3, inside) * (1.0 - nucleus) * uMicroscopicGranularity;
  height += grains * 0.2;

  // The membrane: a band just inside the cell's edge. Granules take the
  // same dye, more faintly.
  float membrane = smoothstep(0.0, 0.04, inside) * (1.0 - smoothstep(0.04, 0.13, inside)) + grains * 0.5;

  return vec3(height, nucleus, membrane);
}

// Work out where every swimmer is at this moment and whether this pixel is
// near it. `point` is in frame heights, `size` is the length of a cell
// spacing in frame heights.
void placeSwimmers(vec2 point, float size, float time, float aspect) {
  for (int index = 0; index < MAX_SWIMMERS; index++) {
    // Swimmers beyond the number asked for are never near.
    if (index >= uMicroscopicSwimmers) {
      swimmerNear[index] = false;
      continue;
    }
    // The swimmer's four random numbers: two drawn, two from later digits.
    vec2 key = vec2(float(index), 7.0);
    float chanceA = seeded(key, 3.0);
    float chanceB = seeded(key, 4.0);
    float chanceC = fract(chanceA * 64.0);
    float chanceD = fract(chanceB * 64.0);
    // Which kind it is: 0 a ciliate, 1 a clump of bacteria, 2 a diatom.
    int kind = index % 3;

    // Its path: a slow figure made of two sine waves of different pace, wide
    // enough to cross most of the frame. A diatom glides at a third the pace.
    float pace = time * (kind == 2 ? 0.05 : 0.16) * (0.7 + 0.6 * chanceA);
    vec2 phase = vec2(pace + chanceB * TWO_PI, pace * 0.71 + chanceC * TWO_PI);
    vec2 range = vec2(0.42 * aspect, 0.38);
    vec2 center = vec2(sin(phase.x), sin(phase.y)) * range;
    // The direction it is moving in, from how the path changes, is the
    // direction it points. At the rare instant it stands still it points
    // right.
    vec2 moving = vec2(cos(phase.x), 0.71 * cos(phase.y)) * range;
    float quickness = length(moving);
    vec2 heading = quickness > 1e-4 ? moving / quickness : vec2(1.0, 0.0);

    // Its length: a ciliate is a little longer than a cell is wide, bacteria
    // and diatoms smaller.
    float span = size * (kind == 0 ? 0.8 : (kind == 1 ? 0.55 : 0.62)) * (0.85 + 0.3 * chanceD);

    swimmerPlace[index] = center;
    swimmerHeading[index] = heading;
    swimmerSpan[index] = span;
    swimmerChance[index] = chanceA;
    // The outline and its cilia never reach past 1.5 body half-lengths, so
    // beyond 1.7 (2.9 once squared) the pixel can skip this swimmer.
    vec2 away = (point - center) / span;
    swimmerNear[index] = dot(away, away) < 2.9;
  }
}

// Read one swimmer at a point. `point` is in frame heights, `index` says
// which swimmer, and `time` is the moment. Returns thickness, nucleus and
// membrane.
vec3 readSwimmer(vec2 point, int index, float time) {
  // Which kind it is: 0 a ciliate, 1 a clump of bacteria, 2 a diatom.
  int kind = index % 3;
  // The point as the swimmer sees it: centred on it, turned to its heading,
  // and scaled so its half-length is 1.
  vec2 heading = swimmerHeading[index];
  vec2 offset = point - swimmerPlace[index];
  vec2 local = vec2(dot(offset, heading), dot(offset, vec2(-heading.y, heading.x))) / swimmerSpan[index];

  if (kind == 0) {
    // Ciliate: a slipper-shaped body half as wide as long. `oval` is 1 on
    // its outline, less inside, more outside.
    float oval = length(local / vec2(1.0, 0.5 + 0.08 * local.x));
    // A domed body with a short sloping edge.
    float body = 1.0 - smoothstep(0.8, 1.0, oval);
    float height = body * (0.8 + 0.3 * (1.0 - oval));
    // Its large nucleus, a bean-shaped lump behind the middle.
    float nucleus = (1.0 - smoothstep(0.2, 0.3, length((local - vec2(-0.2, 0.04)) / vec2(1.3, 1.0)))) * body;
    // A vacuole near the front that fills and empties: a bubble thinner
    // than the body, so it reads as a dent.
    float vacuole = 1.0 - smoothstep(0.08, 0.14, distance(local, vec2(0.5, -0.08)) / (0.6 + 0.4 * sin(time * 1.7 + swimmerChance[index] * 9.0)));
    height += nucleus * 0.35 - vacuole * body * 0.3;
    // Cilia: fine hairs all around the outline. The angle around the body
    // counts them off, and a wave that travels around it makes them beat.
    float around = atan(local.y * 2.0, local.x);
    float beat = sin(around * 3.0 - time * 7.0) * 0.5;
    float hairs = 1.0 - smoothstep(0.0, 0.45, abs(sin(around * 21.0 + beat)));
    // They show only in a fringe just outside the body.
    float fringe = smoothstep(1.0, 1.06, oval) * (1.0 - smoothstep(1.12, 1.42, oval));
    height += hairs * fringe * 0.16;
    return vec3(height, nucleus, body * smoothstep(0.7, 0.95, oval) + hairs * fringe * 0.6);
  }

  if (kind == 1) {
    // Bacteria: four short rods jiggling near one another.
    float height = 0.0;
    for (int rod = 0; rod < 4; rod++) {
      // Each rod's place in the clump and its own restless angle.
      float rodChance = seeded(vec2(float(index), 7.0), 10.0 + float(rod));
      vec2 rodCenter = 0.75 * vec2(cos(rodChance * TWO_PI + float(rod) * 1.7), sin(rodChance * 29.0 + float(rod) * 2.3));
      float rodAngle = rodChance * TWO_PI + 0.6 * sin(time * (2.0 + rodChance * 2.0) + rodChance * 30.0);
      vec2 rodLocal = turned(local - rodCenter, -rodAngle);
      // A rod is a line 0.36 long with rounded ends; measure from the
      // nearest point of that line.
      float alongRod = clamp(rodLocal.x, -0.18, 0.18);
      float toRod = distance(rodLocal, vec2(alongRod, 0.0));
      // 0.1 thick, with a sloping edge.
      height = max(height, 1.0 - smoothstep(0.05, 0.1, toRod));
    }
    return vec3(height * 0.5, 0.0, height * 0.7);
  }

  // Diatom: a glass shell shaped like a boat seen from above, pointed at
  // both ends. Its half-width shrinks to nothing at the tips.
  float halfWidth = 0.27 * (1.0 - local.x * local.x);
  // How far inside the shell's edge this point is.
  float insideShell = halfWidth - abs(local.y);
  float shell = smoothstep(0.0, 0.05, insideShell) * step(abs(local.x), 1.0);
  // The shell's wall is thicker than its floor, so the rim stands up.
  float rim = shell * (1.0 - smoothstep(0.04, 0.1, insideShell));
  // Fine ribs cross the shell from the centre line to the rim, and a slit
  // runs down the centre line.
  float ribs = 0.5 + 0.5 * sin(local.x * 70.0);
  float slit = 1.0 - smoothstep(0.0, 0.03, abs(local.y));
  float height = shell * (0.45 + 0.14 * ribs - 0.25 * slit) + rim * 0.4;
  return vec3(height, 0.0, rim + shell * ribs * 0.3);
}

// Read the whole scene at a point: the cell sheet plus every swimmer near
// this pixel. `bend` is how far the dish is bent at this pixel, which shifts
// the sheet, and `corner` is the real position of the grid square's corner.
vec3 readScene(vec2 point, vec2 bend, vec2 corner, float cells, float time) {
  // The sheet works in cell spacings.
  vec2 spot = (point + bend) * cells;
  vec3 reading = readSheet(spot, spot - corner, time);
  for (int index = 0; index < MAX_SWIMMERS; index++) {
    // A swimmer is above the sheet, and light passes through both, so their
    // thicknesses add.
    if (swimmerNear[index]) {
      reading += readSwimmer(point, index, time);
    }
  }
  return reading;
}

void main() {
  // Width divided by height, so cells are round in any frame.
  float aspect = uResolution.x / uResolution.y;
  // This pixel's position in frame heights, centred.
  vec2 point = (vUv - 0.5) * vec2(aspect, 1.0);
  // The pointer slides the dish under the lens, by up to a third of a frame.
  vec2 slide = (uMouse - 0.5) * uMicroscopicPointer * vec2(aspect, 1.0) * 0.6;

  // The moment in the culture's life.
  float time = uTime * uMicroscopicSpeed;
  // How many cell spacings fit up the frame.
  float cells = CELLS_ACROSS / uMicroscopicMagnification;

  // Three sample points: this pixel, and one step to the right and one step
  // up. A step is a pixel and a half, never less than 0.0014 of the frame,
  // so the relief stays soft on a very large frame.
  float stepSize = max(1.5 / uResolution.y, 0.0014);
  vec2 here = point + slide;

  // Bend the dish gently before the cells are laid out, so their borders
  // curve like living tissue and do not run ruler straight. Two slow waves,
  // each bent by another, push the lookup sideways and up by up to 0.08 of
  // a cell. The waves are about six cells long.
  vec2 wave = here * cells;
  vec2 bend = 0.08 * vec2(sin(wave.y * 1.04 + 1.7 * sin(wave.x * 0.72 + 3.0)), sin(wave.x * 0.88 + 1.7 * sin(wave.y * 0.96 + 31.0))) / cells;

  // Place the nine cell centres around this pixel once, and pick the cell
  // this pixel belongs to; all three samples read the same cell.
  vec2 square = floor(toGrid((here + bend) * cells));
  vec2 corner = fromGrid(square);
  placeSites(square, time);
  chooseOwner((here + bend) * cells - corner, time);
  // Place the swimmers once as well.
  placeSwimmers(here, 1.0 / cells, time, aspect);

  // Read the scene at the three points. The swimmers do not slide with the
  // dish's grid but are read at the same slid position.
  vec3 middle = readScene(here, bend, corner, cells, time);
  float right = readScene(here + vec2(stepSize, 0.0), bend, corner, cells, time).x;
  float above = readScene(here + vec2(0.0, stepSize), bend, corner, cells, time).x;

  // The slope of the thickness, per cell spacing, across and up.
  vec2 slope = vec2(right - middle.x, above - middle.x) / (stepSize * cells);

  // How bright the lamp is here: full in the middle of the field, falling
  // off a little toward the corners, as through a real objective.
  float lamp = 1.0 - 0.3 * dot(point, point);
  // The two dyes as amounts of light.
  vec3 nucleusDye = toLinear(uMicroscopicNucleusStain);
  vec3 membraneDye = toLinear(uMicroscopicMembraneStain);

  vec3 light;
  if (uMicroscopicContrast == 0) {
    // Interference contrast. The direction the relief is lit from.
    float lightAngle = radians(uMicroscopicShearAngle);
    vec2 lightFrom = vec2(cos(lightAngle), sin(lightAngle));
    // The slope along that direction: positive where the surface rises
    // toward the light. 0.16 sets the strength at Relief 1.
    float tilt = dot(slope, lightFrom) * uMicroscopicRelief * 0.16;
    // Squeeze it into -1 to 1 so steep edges saturate softly, not harshly.
    float relief = tilt / (1.0 + abs(tilt));
    // Mid grey where flat, brighter or darker with the relief. Thick parts
    // also absorb a little light.
    float level = (1.0 + 0.85 * relief) * (1.0 - 0.05 * middle.x);
    light = toLinear(uMicroscopicFieldColor) * level * lamp;
    // A faint stain: dyed parts let through more of their dye's colour and
    // less of the rest.
    vec3 dyed = mix(vec3(1.0), nucleusDye * 2.2, middle.y * uMicroscopicStain);
    dyed *= mix(vec3(1.0), membraneDye * 1.6, clamp(middle.z, 0.0, 1.0) * uMicroscopicStain * 0.5);
    light *= dyed;
  } else if (uMicroscopicContrast == 1) {
    // Darkfield: light reaches the eye only where an edge scatters it, so
    // the glow follows how steep the surface is, whichever way it faces.
    float steep = length(slope) * uMicroscopicRelief * 0.11;
    float glow = steep / (1.0 + steep);
    // The glow takes the field's colour, shifted toward each dye where
    // that dye is.
    vec3 glowColor = toLinear(uMicroscopicFieldColor) * 2.0;
    glowColor = mix(glowColor, nucleusDye * 2.0, middle.y * uMicroscopicStain);
    glowColor = mix(glowColor, membraneDye * 2.0, clamp(middle.z, 0.0, 1.0) * uMicroscopicStain);
    // A trace of haze inside thick parts, and the scattered edges.
    light = glowColor * (glow * glow * 1.4 + 0.012 * middle.x) * lamp;
  } else {
    // Fluorescence: each dye glows where it has bound, on black. Edges add
    // a little sparkle to the membrane dye, and thick parts a faint haze.
    float steep = length(slope) * uMicroscopicRelief * 0.05;
    float strength = 0.35 + 0.65 * uMicroscopicStain;
    // The nucleus is mottled, as its tangled contents take the dye unevenly.
    float mottle = 0.7 + 0.5 * valueNoise(here * cells * 26.0);
    light = nucleusDye * middle.y * mottle * (0.7 + 0.5 * steep) * 1.5;
    light += membraneDye * (clamp(middle.z, 0.0, 1.5) * (0.5 + steep) + 0.03 * middle.x);
    light *= strength * lamp * 1.6;
  }

  // The camera's grain: a speckle that changes twenty-four times a second,
  // a little stronger in bright areas.
  float speckle = hash(gl_FragCoord.xy + floor(uTime * 24.0) * 37.0) - 0.5;
  light *= 1.0 + 0.05 * speckle;

  // Convert to display values, break up banding in the smooth field, and
  // write the result, fully opaque.
  fragColor = vec4(dither(toDisplay(light), gl_FragCoord.xy), 1.0);
}
