/**
 * @name Hidden Line
 * @what Draws a city of striped towers the way a pen plotter would: dark
 *       lines on bare paper, with every stripe and edge that a nearer tower
 *       hides left out, as the camera slowly circles the city.
 * @how  Each pixel's ray walks the city's grid one cell at a time and tests
 *       the tower standing in each cell exactly, so the first tower it meets
 *       is the only surface that pixel can see. Ray differentials, where the
 *       rays of the neighbouring pixels land on the same face, turn the hit
 *       point's distance from the face's stripes and edges into pixels, and
 *       the pen is drawn wherever that distance is inside its width. With
 *       Hidden lines up, the walk carries on behind the first tower and draws
 *       the faces it passes through as faint dashes.
 * @interview Hidden-line removal falls out of ray casting: a grid walk finds
 *            the nearest tower for each pixel, and ray differentials measure
 *            its distance from each stripe and edge in pixels, so every line
 *            keeps one width at any distance.
 */

// The look follows ln, the 3D line art engine by Michael Fogleman
// (https://github.com/fogleman/ln, MIT licence), and its striped skyscrapers
// example. No code is taken from it: ln chops 3D paths into points and tests
// each one against the scene, where this shader works per pixel.

#include "noise.glsl"
#include "color.glsl"

// How many towers stand along each side of the square city.
uniform int uHiddenLineTowers; // @ui label="Towers across" group="Form" min=3 max=24 default=11

// How much taller than the shortest tower the tallest may be, in cell
// widths. The shortest stand half a cell high.
uniform float uHiddenLineHeight; // @ui label="Height" group="Form" min=0.5 max=8 step=0.1 default=3

// How much of its plot a tower covers. Low leaves wide streets, high packs
// the towers wall to wall.
uniform float uHiddenLineFootprint; // @ui label="Footprint" group="Form" min=0.3 max=0.95 step=0.01 default=0.7

// Picks one arrangement of heights, widths and empty plots.
uniform int uHiddenLineSeed; // @ui label="Seed" group="Form" min=0 max=999 default=1

// How many bands each wall is divided into by vertical stripes. 0 and 1
// leave the walls bare, so only the edges are drawn.
uniform int uHiddenLineStripes; // @ui label="Stripes" group="Pen" min=0 max=24 default=6

// How thick the pen is, in pixels of a 1080-pixel-high frame.
uniform float uHiddenLineWeight; // @ui label="Line weight" group="Pen" min=0.5 max=4 step=0.05 default=1.4

// How strongly the lines of the towers behind the nearest one show through,
// as dashes. 0 hides them, which is a true hidden-line drawing.
uniform float uHiddenLineHidden; // @ui label="Hidden lines" group="Pen" min=0 max=1 step=0.01 default=0

// The colour of the pen.
uniform vec3 uHiddenLineInk; // @ui label="Ink" group="Colour" default=#0c0c0d

// The colour of the paper.
uniform vec3 uHiddenLinePaper; // @ui label="Paper" group="Colour" default=#f2f0eb

// How fast the camera circles the city. 0 holds it still.
uniform float uHiddenLineOrbit; // @ui label="Orbit speed" group="View" min=0 max=1 step=0.01 default=0.15

// How high the camera looks down from, as an angle above the horizon in
// radians: from a street-level glance up to nearly straight down.
uniform float uHiddenLineElevation; // @ui label="Camera height" group="View" min=0.05 max=1.4 step=0.01 default=0.55

// The camera's vertical field of view in degrees. Wide exaggerates the
// perspective of the towers; narrow flattens it toward a plan drawing.
uniform float uHiddenLineLens; // @ui label="Field of view" group="View" min=15 max=90 step=1 default=35

// How far the pointer turns and tilts the camera. 0 switches it off.
uniform float uHiddenLinePointer; // @ui label="Pointer" group="View" min=0 max=1 step=0.01 default=0.3

// The Towers across control's upper limit; the grid walk is sized for it.
const int MAX_TOWERS = 24;

// A straight line crosses at most two cells per row of a square grid, plus
// the one it starts in, so this many steps always reach the far side.
const int MAX_CELLS = 2 * MAX_TOWERS + 2;

// How many towers behind the nearest one the walk carries on through when
// hidden lines are shown. More would only add dashes too faint to read.
const int MAX_BEHIND = 3;

// Room for the nearest tower and the ones behind it.
const int HIT_LIMIT = 1 + MAX_BEHIND;

// The share of plots left empty, which opens a few squares in the city.
const float EMPTY_SHARE = 0.06;

// Where the camera starts its circle, in radians from the x axis: about 37
// degrees, a three-quarter view that shows two walls of every tower.
const float FIRST_ANGLE = 0.65;

// How many radians a second the camera turns with Orbit speed at 1: a full
// circle in about 16 seconds, so the default takes almost two minutes.
const float ORBIT_RATE = 0.4;

// How far the pointer at the frame's edge turns and tilts the camera, in
// radians, with Pointer at 1.
const float POINTER_TURN = 1.2;
const float POINTER_TILT = 0.5;

// How close the camera stands, as a share of the distance at which a ball
// round the whole city would just fit the frame's narrower side. The city is far
// flatter than that ball, so standing at 0.75 of it fills the frame without
// cutting off the corners as the camera circles.
const float FRAMING = 0.75;

// How long one dash of a hidden line is, and the gap after it, in pixels.
const float DASH_PIXELS = 5.0;

// Rays per pixel along each side. The lines are smoothed by measuring their
// distance in pixels, but where a tower's outline meets the paper a ray
// either hits or misses, so four rays smooth that edge at high quality.
#if PASS_LEVEL >= 2
const int SAMPLES_ACROSS = 2; // high and ultra: 2 by 2 rays, smooth outlines
#else
const int SAMPLES_ACROSS = 1; // low and medium: one ray, outlines slightly stepped
#endif

// What a ray met: how far along it the tower's face is, the face's outward
// direction, and the tower's box as its lowest and highest corners.
struct Hit {
  float distance;
  vec3 normal;
  vec3 low;
  vec3 high;
};

// The towers the current ray met, nearest first, and how many there are.
Hit hits[HIT_LIMIT];
int hitCount;

// The camera, worked out once per pixel in main and read by rayThrough.
vec3 cameraOrigin;
vec3 cameraForward;
vec3 cameraRight;
vec3 cameraUp;
// How far the film sits from the pinhole, in frame heights; sets the zoom.
float cameraFocal;

// The box of the tower on one plot of the grid, or false for an empty plot.
bool towerInCell(ivec2 cell, float halfGrid, out vec3 low, out vec3 high) {
  // A key for this plot that the seed shifts, so each seed is a new city.
  vec2 key = vec2(cell) + float(uHiddenLineSeed) * vec2(37.1, 11.7);
  // Leave a few plots empty.
  if (hash(key) < EMPTY_SHARE) return false;
  // A random 0-1 for the height, raised to a power so short towers are
  // common and tall ones stand out, as in a real skyline.
  float tallness = pow(hash(key + vec2(5.3, 1.9)), 1.5);
  // Two random 0-1 numbers for the width and depth.
  vec2 widthShare = vec2(hash(key + vec2(2.7, 8.1)), hash(key + vec2(9.4, 3.6)));
  // Half the tower's width and depth: between three quarters and all of the
  // footprint. Footprint tops out at 0.95, so a tower never leaves its plot,
  // which the grid walk relies on.
  vec2 halfSize = 0.5 * uHiddenLineFootprint * mix(vec2(0.75), vec2(1.0), widthShare);
  // The plot's centre, with the whole city centred on the origin.
  vec2 centre = vec2(cell) + 0.5 - halfGrid;
  // The tower's height, from half a cell up to the Height control above it.
  float height = 0.5 + uHiddenLineHeight * tallness;
  // The box runs from the ground to the roof.
  low = vec3(centre - halfSize, 0.0);
  high = vec3(centre + halfSize, height);
  return true;
}

// How far along the ray it enters a box, or -1 when it misses. Also gives
// the outward direction of the face it enters through.
float enterBox(vec3 origin, vec3 inverseDirection, vec3 low, vec3 high, out vec3 normal) {
  // Where the ray crosses each pair of parallel walls, as distances along it.
  vec3 toLow = (low - origin) * inverseDirection;
  vec3 toHigh = (high - origin) * inverseDirection;
  // Of each pair, the wall it crosses first and the one it crosses last.
  vec3 nearSide = min(toLow, toHigh);
  vec3 farSide = max(toLow, toHigh);
  // The ray is inside the box only once it is past all three near walls...
  float enter = max(max(nearSide.x, nearSide.y), nearSide.z);
  // ...and until it reaches the first far wall.
  float leave = min(min(farSide.x, farSide.y), farSide.z);
  // No overlap, or a box behind the camera, is a miss.
  if (enter > leave || leave < 0.0) return -1.0;
  // The face it enters through is the near wall it crossed last. Its
  // outward direction points back against the ray along that axis.
  if (enter == nearSide.x) {
    normal = vec3(-sign(inverseDirection.x), 0.0, 0.0);
  } else if (enter == nearSide.y) {
    normal = vec3(0.0, -sign(inverseDirection.y), 0.0);
  } else {
    normal = vec3(0.0, 0.0, -sign(inverseDirection.z));
  }
  return enter;
}

// Walks the ray across the city's grid, cell by cell in the order it crosses
// them, and records the towers it enters, nearest first, until it has
// `wanted` of them or leaves the city. Each tower sits inside its own plot,
// so the first tower found is the nearest one along the ray.
void castRay(vec3 origin, vec3 direction, int wanted) {
  // Nothing found yet.
  hitCount = 0;
  // How many towers stand along a side, and half of that, the distance from
  // the city's centre to its edge in cell widths.
  int towers = uHiddenLineTowers;
  float halfGrid = 0.5 * float(towers);
  // Nudge any part of the direction that is exactly 0 to a tiny number, so
  // dividing by it gives a huge distance instead of infinity.
  vec3 safeDirection = mix(direction, vec3(1e-6), lessThan(abs(direction), vec3(1e-6)));
  // Dividing by the direction once here makes every wall test a multiply.
  vec3 inverseDirection = 1.0 / safeDirection;

  // Where the ray enters and leaves the box the whole city fits inside.
  vec3 cityLow = vec3(-halfGrid, -halfGrid, 0.0);
  vec3 cityHigh = vec3(halfGrid, halfGrid, 0.5 + uHiddenLineHeight);
  vec3 toLow = (cityLow - origin) * inverseDirection;
  vec3 toHigh = (cityHigh - origin) * inverseDirection;
  vec3 nearSide = min(toLow, toHigh);
  vec3 farSide = max(toLow, toHigh);
  float enter = max(max(nearSide.x, nearSide.y), nearSide.z);
  float leave = min(min(farSide.x, farSide.y), farSide.z);
  // A ray that passes the city by sees only paper.
  if (enter > leave || leave < 0.0) return;

  // Start the walk where the ray comes into the city, or at the camera.
  float travelled = max(enter, 0.0);
  // The plot the ray is over there, kept on the grid against rounding.
  vec2 start = origin.xy + direction.xy * travelled;
  ivec2 cell = clamp(ivec2(floor(start + halfGrid)), ivec2(0), ivec2(towers - 1));
  // Which way the walk moves along x and y: one plot forward or back.
  ivec2 cellStep = ivec2(sign(safeDirection.xy));
  // How far along the ray the next plot boundary is in x and in y: the
  // boundary on the side the ray is heading toward.
  vec2 nextBoundary =
    (vec2(cell) + step(0.0, safeDirection.xy) - halfGrid - origin.xy) * inverseDirection.xy;
  // How much further along the ray each boundary after that comes: one cell
  // width, stretched by how steeply the ray crosses that axis.
  vec2 crossing = abs(inverseDirection.xy);

  // Visit the plots in the order the ray crosses them.
  for (int visited = 0; visited < MAX_CELLS; visited++) {
    // Test this plot's tower, if it has one.
    vec3 low;
    vec3 high;
    if (towerInCell(cell, halfGrid, low, high)) {
      // Find where the ray enters it and through which face.
      vec3 normal;
      float distanceIn = enterBox(origin, inverseDirection, low, high, normal);
      // A hit in front of the camera is recorded in the order it was found.
      if (distanceIn > 0.0) {
        hits[hitCount] = Hit(distanceIn, normal, low, high);
        hitCount++;
        // Stop as soon as there are enough towers.
        if (hitCount >= wanted) return;
      }
    }
    // The ray leaves this plot at whichever boundary comes first. Once that
    // is past where it leaves the city, there is nothing more to meet.
    if (min(nextBoundary.x, nextBoundary.y) > leave) return;
    // Step into the next plot across that boundary.
    if (nextBoundary.x < nextBoundary.y) {
      cell.x += cellStep.x;
      nextBoundary.x += crossing.x;
    } else {
      cell.y += cellStep.y;
      nextBoundary.y += crossing.y;
    }
    // A step off the grid has left the city.
    if (any(lessThan(cell, ivec2(0))) || any(greaterThanEqual(cell, ivec2(towers)))) return;
  }
}

// The direction of the camera's ray through a point of the frame, in pixels.
vec3 rayThrough(vec2 pixel) {
  // The point on the film, in frame heights from the centre, so the
  // picture keeps its proportions at any frame shape.
  vec2 film = (pixel - 0.5 * uResolution) / uResolution.y;
  // Aim from the pinhole through that point.
  return normalize(cameraForward * cameraFocal + cameraRight * film.x + cameraUp * film.y);
}

// Where a neighbouring pixel's ray lands on the plane of the face that this
// pixel's ray hit, as an offset from this pixel's hit point: a ray
// differential. It says how far one pixel of the frame spans on the face.
vec3 shiftOnFace(vec3 neighbourDirection, vec3 point, vec3 normal) {
  // How squarely the neighbour's ray meets the face. A ray that runs along
  // it or away from it is held at a grazing angle, so the face, seen edge-on,
  // fills with ink rather than dividing by zero.
  float facing = min(dot(normal, neighbourDirection), -1e-3);
  // How far along the neighbour's ray the face's plane is.
  float along = dot(normal, point - cameraOrigin) / facing;
  // Where it lands, relative to this pixel's hit.
  return cameraOrigin + neighbourDirection * along - point;
}

// How much pen covers a point that lies `pixelsFromLine` pixels from the
// middle of a line `halfWidth` pixels wide on each side: 1 inside, 0 outside,
// with one soft pixel between so the line's edge does not step.
float lineInk(float pixelsFromLine, float halfWidth) {
  return 1.0 - smoothstep(halfWidth - 0.5, halfWidth + 0.5, pixelsFromLine);
}

// 1 on a dash and 0 in the gap after it, for a point `pixelsAlong` pixels
// along a line.
float dashMask(float pixelsAlong) {
  // A dash and its gap make one period of twice the dash length.
  return step(fract(pixelsAlong / (2.0 * DASH_PIXELS)), 0.5);
}

// The ink of the lines that cross one of a face's two directions: the two
// edges at either end of the face along `axis`, and with `striped`, the
// stripes between them. The lines run along `alongAxis`, which dashes them.
float axisInk(
  vec3 axis,
  vec3 alongAxis,
  vec3 point,
  Hit hit,
  vec3 direction,
  vec3 shiftRight,
  vec3 shiftUp,
  float pen,
  bool striped,
  bool dashed
) {
  // Where the point lies along the axis, and where the face starts and ends.
  float position = dot(point, axis);
  float low = dot(hit.low, axis);
  float high = dot(hit.high, axis);
  // How far one pixel moves along the axis on this face: the length of the
  // pixel's footprint in that direction, from the two ray differentials.
  float rate = max(length(vec2(dot(shiftRight, axis), dot(shiftUp, axis))), 1e-6);

  // An edge shared with a face that also faces the camera is a crease, and
  // each of the two faces draws half the pen's width of it, so the line comes
  // out one width overall. An edge whose other face is turned away is the
  // tower's outline, and this face draws all of it.
  float lowWidth = dot(-axis, direction) < 0.0 ? 0.5 * pen : pen;
  float highWidth = dot(axis, direction) < 0.0 ? 0.5 * pen : pen;
  // The ink of the two edges, from the point's distance to each in pixels.
  float ink = max(
    lineInk((position - low) / rate, lowWidth),
    lineInk((high - position) / rate, highWidth)
  );

  // The stripes divide the face into equal bands. Fewer than 2 bands leave
  // no stripe between the edges.
  if (striped && uHiddenLineStripes >= 2) {
    // The width of one band, in world units.
    float spacing = (high - low) / float(uHiddenLineStripes);
    // The point's place across the face, counted in bands.
    float bands = (position - low) / spacing;
    // The nearest stripe, kept off the two ends, which are edges.
    float nearest = clamp(round(bands), 1.0, float(uHiddenLineStripes) - 1.0);
    // Its distance from the point, in pixels.
    float pixelsFromStripe = abs(bands - nearest) * spacing / rate;
    // Far away, the bands shrink until the stripes would run together and
    // shimmer, so they fade out as the gap closes to a few pen widths.
    float clearGap = smoothstep(1.5 * pen, 3.0 * pen, spacing / rate);
    // Add the stripe's ink, centred on the stripe.
    ink = max(ink, clearGap * lineInk(pixelsFromStripe, 0.5 * pen));
  }

  // A hidden line is broken into dashes along its length.
  if (dashed) {
    // How far one pixel moves along the line on this face.
    float alongRate = max(length(vec2(dot(shiftRight, alongAxis), dot(shiftUp, alongAxis))), 1e-6);
    // Cut the line into dashes measured in pixels, so they stay one length.
    ink *= dashMask(dot(point, alongAxis) / alongRate);
  }
  return ink;
}

// All the pen on the face a ray hit: its edges, and on walls the stripes.
float faceInk(
  Hit hit,
  vec3 direction,
  vec3 rightDirection,
  vec3 upDirection,
  float pen,
  bool dashed
) {
  // The point the ray hit.
  vec3 point = cameraOrigin + direction * hit.distance;
  // How far one pixel to the right and one pixel up span on this face.
  vec3 shiftRight = shiftOnFace(rightDirection, point, hit.normal);
  vec3 shiftUp = shiftOnFace(upDirection, point, hit.normal);

  // A roof or floor has x and y as its two directions and no stripes: the
  // ln skyscrapers are striped on their walls and outlined on top.
  if (abs(hit.normal.z) > 0.5) {
    return max(
      axisInk(vec3(1.0, 0.0, 0.0), vec3(0.0, 1.0, 0.0), point, hit, direction, shiftRight, shiftUp, pen, false, dashed),
      axisInk(vec3(0.0, 1.0, 0.0), vec3(1.0, 0.0, 0.0), point, hit, direction, shiftRight, shiftUp, pen, false, dashed)
    );
  }
  // A wall runs across in x or y, whichever its face does not point along,
  // and up in z.
  vec3 across = abs(hit.normal.x) > 0.5 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0);
  vec3 upward = vec3(0.0, 0.0, 1.0);
  // Across the wall: the two corner edges and the vertical stripes between
  // them. Up the wall: the roof line and the foot of the wall.
  return max(
    axisInk(across, upward, point, hit, direction, shiftRight, shiftUp, pen, true, dashed),
    axisInk(upward, across, point, hit, direction, shiftRight, shiftUp, pen, false, dashed)
  );
}

void main() {
  // The pen's width in this frame's pixels, so the drawing looks the same at
  // any resolution.
  float pen = uHiddenLineWeight * uResolution.y / 1080.0;

  // The tallest a tower can be, and half the city's width.
  float tallest = 0.5 + uHiddenLineHeight;
  float halfGrid = 0.5 * float(uHiddenLineTowers);
  // The camera circles a point low on the towers, a sixth of the way up the
  // tallest, which keeps the near corner of the city inside the frame.
  vec3 target = vec3(0.0, 0.0, tallest / 6.0);
  // The camera's angle around the city: where it starts, how far it has
  // turned since, and a gentle turn toward the pointer, which rests at the
  // centre and then adds nothing.
  float turn =
    FIRST_ANGLE + uTime * uHiddenLineOrbit * ORBIT_RATE + (uMouse.x - 0.5) * uHiddenLinePointer * POINTER_TURN;
  // Its angle above the horizon, tilted by the pointer and kept short of
  // straight down, where its sense of "up" would be lost.
  float elevation = clamp(uHiddenLineElevation + (uMouse.y - 0.5) * uHiddenLinePointer * POINTER_TILT, 0.05, 1.45);
  // Half the field of view, in radians.
  float halfLens = 0.5 * radians(uHiddenLineLens);
  // The radius of a ball that holds the whole city, measured from its centre.
  float cityRadius = sqrt(2.0 * halfGrid * halfGrid + 0.25 * tallest * tallest);
  // Half the angle the frame's narrower side spans: the height on a wide
  // frame, the width on a tall one, so the city fits either way round.
  float halfNarrow = atan(tan(halfLens) * min(1.0, uResolution.x / uResolution.y));
  // Stand back the share of the distance at which that ball would fit the
  // narrower side that fills the frame with the city.
  float standOff = FRAMING * cityRadius / sin(halfNarrow);
  // Place the camera on its circle and aim it at the target, with z as up.
  cameraOrigin = target + standOff * vec3(cos(elevation) * cos(turn), cos(elevation) * sin(turn), sin(elevation));
  cameraForward = normalize(target - cameraOrigin);
  cameraRight = normalize(cross(cameraForward, vec3(0.0, 0.0, 1.0)));
  cameraUp = cross(cameraRight, cameraForward);
  // The film's distance from the pinhole that gives this field of view.
  cameraFocal = 0.5 / tan(halfLens);

  // Only walk past the nearest tower when the hidden lines will show.
  int wanted = uHiddenLineHidden > 0.0 ? HIT_LIMIT : 1;

  // The ink of the visible lines and of the hidden ones, summed over rays.
  float visibleInk = 0.0;
  float hiddenInk = 0.0;
  // Cast one ray or a small grid of them across the pixel.
  for (int row = 0; row < SAMPLES_ACROSS; row++) {
    for (int column = 0; column < SAMPLES_ACROSS; column++) {
      // Where in the pixel this ray passes, spread evenly about its centre.
      vec2 offset = (vec2(column, row) + 0.5) / float(SAMPLES_ACROSS) - 0.5;
      vec2 pixel = gl_FragCoord.xy + offset;
      // This ray, and the rays one pixel to its right and one above, for the
      // ray differentials.
      vec3 direction = rayThrough(pixel);
      vec3 rightDirection = rayThrough(pixel + vec2(1.0, 0.0));
      vec3 upDirection = rayThrough(pixel + vec2(0.0, 1.0));
      // Find the nearest tower, and the ones behind it if they are wanted.
      castRay(cameraOrigin, direction, wanted);
      // The nearest tower's lines are the drawing.
      if (hitCount > 0) {
        visibleInk += faceInk(hits[0], direction, rightDirection, upDirection, pen, false);
      }
      // The towers behind it add their lines as dashes; the strongest wins.
      float behind = 0.0;
      for (int index = 1; index < hitCount; index++) {
        behind = max(behind, faceInk(hits[index], direction, rightDirection, upDirection, pen, true));
      }
      hiddenInk += behind;
    }
  }
  // Average the rays.
  float rays = float(SAMPLES_ACROSS * SAMPLES_ACROSS);
  visibleInk /= rays;
  hiddenInk /= rays;

  // The pen's cover: the visible lines, or the hidden ones at the strength
  // the control gives them, whichever is darker.
  float cover = max(visibleInk, hiddenInk * uHiddenLineHidden);
  // Lay the ink on the paper as amounts of light, so the soft edge of a line
  // has the brightness a pen stroke that covers part of a pixel would give.
  vec3 light = mix(toLinear(uHiddenLinePaper), toLinear(uHiddenLineInk), cover);
  // Back to display values, fully opaque.
  fragColor = vec4(toDisplay(light), 1.0);
}
