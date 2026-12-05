/**
 * @name Radiolaria
 * @what Draws the glassy skeleton of a radiolarian, a single-celled sea
 *       animal, as a scanning electron microscope shows it: a hollow ball of
 *       silica pierced by a honeycomb of holes, with shells nested inside it
 *       and long spines, turning slowly against a dark ground in grey tones
 *       with bright edges.
 * @how  A ray is marched from the camera through each pixel until it meets
 *       the skeleton, which is described as a signed distance (how far a
 *       point is from the surface). Mirrors fold all of space into one small
 *       wedge of a regular solid, so a few holes and one spine of each kind,
 *       measured in that wedge, repeat around the whole ball with perfect
 *       symmetry. The holes sit on a triangular grid laid on the solid's
 *       flat face and pushed out onto the sphere. The surface is then shaded
 *       as an electron microscope does: brighter the more it turns away from
 *       the viewer, darker where it is hemmed in, and dimmer with depth.
 * @interview The skeleton is a ray-marched distance field in which mirror
 *            folds reduce the whole sphere to one wedge of an icosahedron,
 *            so a single triangular grid of holes becomes a seamless
 *            geodesic lattice, shaded bright at grazing angles like an
 *            electron micrograph.
 */

#include "noise.glsl"
#include "color.glsl"

// How many holes fit along one edge of the solid the lattice is built on.
// Higher gives a finer honeycomb.
uniform int uRadiolariaLattice; // @ui label="Lattice" group="Form" min=2 max=8 default=4

// How much of the shell the holes take. Higher leaves thinner bars.
uniform float uRadiolariaHoleSize; // @ui label="Hole size" group="Form" min=0.3 max=0.92 step=0.01 default=0.74

// How many shells are nested inside one another.
uniform int uRadiolariaShells; // @ui label="Shells" group="Form" min=1 max=3 default=2

// Which regular solid the skeleton copies: twenty faces, eight or four.
uniform int uRadiolariaSymmetry; // @ui label="Symmetry" group="Form" options="Icosahedral,Octahedral,Tetrahedral" default=0

// Where the spines grow: from the solid's corners, the middles of its
// faces, both, or those and the middles of its edges.
uniform int uRadiolariaSpines; // @ui label="Spines" group="Form" options="None,Corners,Faces,Corners and faces,All" default=1

// How far the spines reach beyond the outer shell, in shell radii.
uniform float uRadiolariaSpineLength; // @ui label="Spine length" group="Form" min=0.05 max=1.5 step=0.01 default=0.55

// How many skeletons are in view. The extra ones are smaller and farther.
uniform int uRadiolariaSpecimens; // @ui label="Specimens" group="Form" min=1 max=3 default=1

// Each number turns the skeletons to a new angle and moves the extra ones.
uniform int uRadiolariaSeed; // @ui label="Seed" group="Form" min=0 max=999 default=12

// How fast the skeletons tumble. 0 holds them still.
uniform float uRadiolariaSpeed; // @ui label="Tumble" group="Motion" min=0 max=2 step=0.01 default=0.35

// How far the pointer swings the camera around the specimen. 0 ignores it.
uniform float uRadiolariaPointer; // @ui label="Pointer" group="Motion" min=0 max=1 step=0.01 default=0.4

// How bright the surface gets where it turns away from the viewer, which is
// what gives an electron micrograph its glowing outlines.
uniform float uRadiolariaEdgeLight; // @ui label="Edge light" group="Light" min=0 max=2 step=0.01 default=1

// The colour of the picture's light tones. A micrograph has no colour of its
// own, so this is the tint of the print.
uniform vec3 uRadiolariaTint; // @ui label="Tint" group="Colour" default=#e6e9ea

// How far the camera is from the specimen, in shell radii.
uniform float uRadiolariaDistance; // @ui label="Distance" group="View" min=3 max=9 step=0.05 default=5

// The most steps a ray may take. More steps resolve fine bars at a cost.
uniform int uRadiolariaSteps; // @ui label="Ray steps" group="Quality" min=24 max=160 default=72

#if PASS_QUALITY == 1
// High: rays may use every step asked for, and hemmed-in places are found
// with four test points.
const float STEP_SHARE = 1.0;
const int SHADOW_TAPS = 4;
#else
// Low: rays take half the steps and shadows use one test point,
// so fine bars are a little rougher and shadows a little flatter.
const float STEP_SHARE = 0.5;
const int SHADOW_TAPS = 1;
#endif

// Half a turn, in radians.
const float PI = 3.14159265;

// The most skeletons the view can hold; the Specimens control picks how many.
const int MAX_SPECIMENS = 3;

// How many times space is folded. Five folds are enough to bring any point
// of the twenty-faced solid into the one wedge; the simpler solids need
// fewer, and extra folds change nothing.
const int FOLD_COUNT = 5;

// How long the camera's lens is: higher flattens the view, as a microscope
// does. 3 is a long portrait lens.
const float FOCAL_LENGTH = 3.0;

// Each shell's radius as a share of the one outside it.
const float SHELL_STEP = 0.58;

// How thick a spine is at its root and at its tip, in shell radii.
const float SPINE_ROOT = 0.034;
const float SPINE_TIP = 0.004;

// A ray stops when it is this close to the surface, in shell radii.
const float HIT_DISTANCE = 0.0015;

// The ground's brightness, as a share of the tint. A micrograph's
// background is nearly black.
const float GROUND_LEVEL = 0.004;

// Where each skeleton sits, how large it is and how it is turned. Filled in
// once per pixel by main(), then read by every measurement along the ray.
vec3 specimenCenter[MAX_SPECIMENS];
float specimenSize[MAX_SPECIMENS];
mat3 specimenTurn[MAX_SPECIMENS];

// The third mirror of the fold, and the three corners of the wedge it
// leaves: the directions of the solid's corner, face middle and edge middle.
vec3 foldMirror;
vec3 cornerAxis;
vec3 faceAxis;
vec3 edgeAxis;

// The flat face the lattice is drawn on: two directions across it, where
// the solid's corner lands on it, and half the length of the face's edge.
vec3 faceAcross;
vec3 faceAlong;
vec3 faceCorner;
float faceHalfEdge;

// A random number 0-1 for a whole-number index and a channel, tied to the
// Seed control, so each seed deals a new arrangement.
float seeded(int index, float channel) {
  return hash(vec2(float(index) + float(uRadiolariaSeed) * 7.0, channel));
}

// A matrix that turns space by an angle around an axis of length 1.
mat3 turnAround(vec3 axis, float angle) {
  // The sine and cosine of the angle, and what is left of a full cosine.
  float sine = sin(angle);
  float cosine = cos(angle);
  float rest = 1.0 - cosine;
  // The standard axis-and-angle rotation, written out column by column.
  return mat3(
    cosine + axis.x * axis.x * rest,
    axis.y * axis.x * rest + axis.z * sine,
    axis.z * axis.x * rest - axis.y * sine,
    axis.x * axis.y * rest - axis.z * sine,
    cosine + axis.y * axis.y * rest,
    axis.z * axis.y * rest + axis.x * sine,
    axis.x * axis.z * rest + axis.y * sine,
    axis.y * axis.z * rest - axis.x * sine,
    cosine + axis.z * axis.z * rest
  );
}

// The larger of two distances, with the crease where they meet rounded off
// over the given width. Used to cut holes without leaving a knife edge.
float smoothMax(float first, float second, float width) {
  // How far into the rounded zone this point is: 0 outside it, 1 at its middle.
  float blend = max(width - abs(first - second), 0.0) / width;
  // The plain larger value, raised a little inside the zone.
  return max(first, second) + blend * blend * width * 0.25;
}

// Work out the mirrors and the face for the chosen solid. Three mirrors that
// meet at set angles generate all the symmetries of a regular solid; the
// angle between the second and third is half a turn divided by 5, 4 or 3.
void prepareSymmetry() {
  // 5 for the twenty-faced solid, 4 for the eight-faced, 3 for the four-faced.
  float order = float(5 - clamp(uRadiolariaSymmetry, 0, 2));
  // The cosine of the angle between the second and third mirrors.
  float cosine = cos(PI / order);
  // The third mirror's facing direction. It meets the first mirror (the
  // plane x = 0) at 60 degrees, which is the -0.5, and the second (y = 0) at
  // the angle above; its last part makes its length 1.
  foldMirror = vec3(-0.5, -cosine, sqrt(max(0.75 - cosine * cosine, 0.0)));

  // The wedge's corners are the lines where two mirrors cross. The first two
  // mirrors cross along z, which passes through the middle of an edge.
  edgeAxis = vec3(0.0, 0.0, 1.0);
  // The second and third cross on the solid's corner.
  cornerAxis = normalize(vec3(2.0 * foldMirror.z, 0.0, 1.0));
  // The first and third cross on the middle of a face.
  faceAxis = normalize(vec3(0.0, foldMirror.z / cosine, 1.0));

  // The face is the flat plane at distance 1 along the face axis. Find
  // where the edge middle and the corner land on it.
  vec3 edgeOnFace = edgeAxis / dot(edgeAxis, faceAxis);
  faceCorner = cornerAxis / dot(cornerAxis, faceAxis);
  // One direction across the face runs from its middle to the edge...
  faceAcross = normalize(edgeOnFace - faceAxis);
  // ...and the other runs along that edge.
  faceAlong = cross(faceAxis, faceAcross);
  // From the edge's middle to the corner is half the edge.
  faceHalfEdge = length(faceCorner - edgeOnFace);
}

// Fold a point into the one wedge of space the mirrors leave, by reflecting
// it back whenever it is on the wrong side of one of them.
vec3 foldIntoWedge(vec3 point) {
  for (int fold = 0; fold < FOLD_COUNT; fold++) {
    // The first two mirrors are the planes x = 0 and y = 0.
    point.xy = abs(point.xy);
    // Reflect in the third mirror if the point is behind it.
    point -= 2.0 * min(0.0, dot(point, foldMirror)) * foldMirror;
  }
  return point;
}

// How far a folded point is from one perforated shell of the given radius,
// whose face edge holds `frequency` holes.
float shellDistance(vec3 folded, float radius, float frequency) {
  // How far the point is from the centre.
  float fromCenter = length(folded);
  // The cosine of the angle between the point and the face's middle. The
  // wedge keeps it well above zero.
  float towardFace = max(dot(folded, faceAxis) / max(fromCenter, 1e-4), 0.2);

  // Slide the point along its line from the centre onto the flat face, and
  // measure it there from the solid's corner: once along the edge and once
  // across the face.
  vec3 onFace = folded / max(dot(folded, faceAxis), 1e-4) - faceCorner;
  vec2 facePoint = vec2(dot(onFace, faceAlong), dot(onFace, faceAcross));

  // The spacing of the holes: the face's edge divided by the frequency.
  float spacing = 2.0 * faceHalfEdge / frequency;
  // A triangular grid is two rectangular grids, one shifted by half a cell.
  // 1.7320508 is the square root of 3, the height of two rows.
  vec2 cell = vec2(spacing, spacing * 1.7320508);
  // The point measured from the nearest hole centre of each grid.
  vec2 fromFirst = mod(facePoint + cell * 0.5, cell) - cell * 0.5;
  vec2 fromSecond = mod(facePoint, cell) - cell * 0.5;
  // Keep whichever centre is nearer.
  vec2 fromHole = dot(fromFirst, fromFirst) < dot(fromSecond, fromSecond) ? fromFirst : fromSecond;

  // A six-sided measure of that distance: the largest of the distances
  // toward the six neighbouring holes. 0.8660254 is the sine of 60 degrees.
  float sixSided = max(
    abs(fromHole.x),
    max(abs(fromHole.x * 0.5 + fromHole.y * 0.8660254), abs(fromHole.x * 0.5 - fromHole.y * 0.8660254))
  );
  // Blend the round and six-sided measures, so the holes are rounded
  // hexagons, as in a real skeleton.
  float holeMeasure = mix(length(fromHole), sixSided, 0.6);

  // The hole's radius on the face: the Hole size share of half the spacing.
  float holeRadius = uRadiolariaHoleSize * spacing * 0.5;
  // A length on the face is longer than the same length on the sphere, more
  // so toward the face's corners. Scaling by the radius and the squared
  // cosine converts it back and never overestimates, which keeps the march
  // from stepping through a bar. Positive inside a hole.
  float insideHole = (holeRadius - holeMeasure) * fromCenter * towardFace * towardFace;

  // How wide a bar between two holes is on the sphere, roughly.
  float barWidth = (1.0 - uRadiolariaHoleSize) * spacing * radius * 0.5;
  // The shell is about a third as thick as a bar is wide, plus a little, so
  // bars come out as slim rounded ribs.
  float halfThickness = 0.008 * radius + barWidth * 0.35;
  // How far the point is from the solid shell without its holes.
  float solidShell = abs(fromCenter - radius) - halfThickness;

  // Cut the holes out of the shell, rounding the rims by half a thickness.
  return smoothMax(solidShell, insideHole, halfThickness);
}

// How far a folded point is from a spine that runs out from the centre along
// an axis, from a start radius to a tip radius, tapering as it goes.
float spineDistance(vec3 folded, vec3 axis, float start, float tip) {
  // How far along the axis the point is, and how far to the side of it.
  float along = dot(folded, axis);
  float aside = length(folded - axis * along);
  // The spine's thickness here: thick at the start, thin at the tip.
  float thickness = mix(SPINE_ROOT, SPINE_TIP, clamp((along - start) / max(tip - start, 1e-4), 0.0, 1.0));
  // Outside the spine's side, or beyond its tip, whichever is farther.
  return max(aside - thickness, along - tip);
}

// How far a point is from one whole skeleton of radius 1 at the origin.
float skeletonDistance(vec3 point) {
  // Fold the point into the wedge, so everything below repeats all around.
  vec3 folded = foldIntoWedge(point);

  // Start far away and keep the nearest part.
  float nearest = 1e3;
  // The radius and hole frequency of the shell being measured.
  float radius = 1.0;
  float frequency = float(uRadiolariaLattice);
  for (int shell = 0; shell < 3; shell++) {
    // Stop at the number of shells asked for.
    if (shell >= uRadiolariaShells) {
      break;
    }
    // Keep this shell if it is nearer.
    nearest = min(nearest, shellDistance(folded, radius, frequency));
    // The next shell in is smaller and has one hole fewer along each edge.
    radius *= SHELL_STEP;
    frequency = max(frequency - 1.0, 1.0);
  }

  // Spines start at the innermost shell, which they hold in place, and end
  // beyond the outer shell by the Spine length.
  float spineStart = radius / SHELL_STEP;
  float spineTip = 1.0 + uRadiolariaSpineLength;
  // Spines on the solid's corners: choices 1, 3 and 4.
  if (uRadiolariaSpines == 1 || uRadiolariaSpines >= 3) {
    nearest = min(nearest, spineDistance(folded, cornerAxis, spineStart, spineTip));
  }
  // Spines on the middles of its faces: choices 2, 3 and 4. They are a
  // little shorter, so the two kinds read as two ranks.
  if (uRadiolariaSpines >= 2) {
    nearest = min(nearest, spineDistance(folded, faceAxis, spineStart, 1.0 + uRadiolariaSpineLength * 0.7));
  }
  // Short spines on the middles of its edges: choice 4 only.
  if (uRadiolariaSpines == 4) {
    nearest = min(nearest, spineDistance(folded, edgeAxis, spineStart, 1.0 + uRadiolariaSpineLength * 0.4));
  }
  return nearest;
}

// The radius of a ball that holds a whole skeleton of radius 1, spines and all.
float boundRadius() {
  // The longest spines reach the Spine length past the shell, if there are any.
  return 1.02 + (uRadiolariaSpines > 0 ? uRadiolariaSpineLength : 0.03);
}

// How far a point in the scene is from the nearest skeleton.
float sceneDistance(vec3 point) {
  // The ball each skeleton fits in, for a skeleton of size 1.
  float bound = boundRadius();
  // Start far away and keep the nearest skeleton.
  float nearest = 1e3;
  for (int index = 0; index < MAX_SPECIMENS; index++) {
    // Stop at the number of skeletons asked for.
    if (index >= uRadiolariaSpecimens) {
      break;
    }
    // The point as this skeleton sees it: moved to its centre and scaled so
    // the skeleton has radius 1.
    vec3 local = (point - specimenCenter[index]) / specimenSize[index];
    // How far the point is from the ball around the skeleton.
    float toBall = length(local) - bound;
    if (toBall > 0.3) {
      // Well outside the ball: the ball's distance is a safe, cheap answer.
      nearest = min(nearest, toBall * specimenSize[index]);
    } else {
      // Near or inside: turn the point with the skeleton and measure the
      // real shape, then scale the answer back to scene units.
      nearest = min(nearest, skeletonDistance(specimenTurn[index] * local) * specimenSize[index]);
    }
  }
  return nearest;
}

// The direction the surface faces at a point, from how the distance changes
// around it. Four test points at the corners of a tetrahedron are enough.
vec3 surfaceNormal(vec3 point) {
  // How far from the point the tests are made: about a pixel's width.
  const float REACH = 0.002;
  // Two numbers whose sign patterns give the four corners.
  const vec2 CORNER = vec2(1.0, -1.0);
  // Each corner pulls the answer its own way by the distance it measures.
  return normalize(
    CORNER.xyy * sceneDistance(point + CORNER.xyy * REACH) +
      CORNER.yyx * sceneDistance(point + CORNER.yyx * REACH) +
      CORNER.yxy * sceneDistance(point + CORNER.yxy * REACH) +
      CORNER.xxx * sceneDistance(point + CORNER.xxx * REACH)
  );
}

// How open the space above a surface point is: 1 in the open, toward 0 deep
// inside a hole or between shells. Test points are placed along the facing
// direction; where the scene is closer than the test point is high, something
// is crowding the surface.
float openness(vec3 point, vec3 normal) {
  // The crowding found so far, and how much each test counts.
  float crowding = 0.0;
  float weight = 1.0;
  for (int tap = 1; tap <= SHADOW_TAPS; tap++) {
    // Test points 0.06, 0.12... of a radius above the surface.
    float height = 0.06 * float(tap);
    // The shortfall between the height and the room actually found there.
    crowding += (height - sceneDistance(point + normal * height)) * weight;
    // Farther tests count for less.
    weight *= 0.6;
  }
  // Scale the crowding into a 0-1 darkening; 4 sets how deep shadows get.
  return clamp(1.0 - 4.0 * crowding, 0.0, 1.0);
}

// The grey level of a point on a skeleton, as an electron microscope would
// record it. `ray` is the direction the camera looks along, and `depth` runs
// from 0 at the nearest part of the scene to 1 at the farthest.
float micrographTone(vec3 point, vec3 ray, float depth) {
  // Which way the surface faces here.
  vec3 normal = surfaceNormal(point);
  // 1 where the surface faces the viewer, 0 where it is seen edge-on.
  float facing = clamp(dot(normal, -ray), 0.0, 1.0);
  // Edge light: surfaces seen at a glancing angle give off more electrons,
  // so they record brighter. The power keeps the glow close to the outline.
  float edge = pow(1.0 - facing, 2.5);
  // The detector sits up and to the left, so surfaces turned that way are a
  // little brighter, which gives the form a soft sense of direction.
  float towardDetector = 0.5 + 0.5 * dot(normal, normalize(vec3(-0.5, 0.7, 0.5)));
  // How open the surface is; hemmed-in places record darker.
  float open = openness(point, normal);
  // Fine mottling, like the grain of the silica. 60 sets its size.
  float mottle = 0.85 + 0.3 * valueNoise(point.xy * 60.0 + point.z * 37.0);

  // A dim base tone, the detector's shading and the edge light, all cut by
  // crowding. 0.03, 0.24 and 0.95 balance the three: mostly dark surfaces
  // with bright outlines.
  float tone = (0.03 + 0.24 * towardDetector * mottle + 0.95 * uRadiolariaEdgeLight * edge) * (0.15 + 0.85 * open);
  // Parts deeper in the scene are dimmer, down to a sixth at the very back,
  // so the far wall seen through the holes sinks into the dark.
  return tone * mix(1.0, 0.16, depth);
}

void main() {
  // Width divided by height, so the view is not stretched.
  float aspect = uResolution.x / uResolution.y;
  // This pixel's position, centred, with the frame's shorter side spanning
  // -1 to 1 so the specimen fits a tall frame as well as a wide one.
  vec2 screen = (vUv * 2.0 - 1.0) * vec2(aspect, 1.0) / min(aspect, 1.0);

  // Work out the mirrors and the face for the chosen solid.
  prepareSymmetry();

  // The moment in the tumble.
  float turnTime = uTime * uRadiolariaSpeed;
  for (int index = 0; index < MAX_SPECIMENS; index++) {
    // The first skeleton sits at the centre at full size. The others are
    // placed to either side and well behind, at half size or so.
    float side = index == 1 ? -1.0 : 1.0;
    specimenCenter[index] = index == 0
      ? vec3(0.0)
      : vec3(
        side * mix(2.5, 3.4, seeded(index, 1.0)),
        mix(-1.0, 1.0, seeded(index, 2.0)),
        -mix(1.0, 3.0, seeded(index, 3.0))
      );
    specimenSize[index] = index == 0 ? 1.0 : mix(0.4, 0.62, seeded(index, 4.0));
    // Each skeleton tumbles around its own tilted axis, from its own
    // starting angle, the smaller ones a little faster.
    vec3 axis = normalize(vec3(seeded(index, 5.0), seeded(index, 6.0), seeded(index, 7.0)) - 0.5 + vec3(0.0, 0.6, 0.0));
    float angle = seeded(index, 8.0) * 2.0 * PI + turnTime * (0.35 + 0.15 * float(index));
    specimenTurn[index] = turnAround(axis, angle);
  }

  // The pointer swings the camera around the specimen: up to a quarter turn
  // sideways and an eighth up or down at full strength.
  vec2 swing = (uMouse - 0.5) * uRadiolariaPointer * vec2(PI, -PI * 0.5);
  mat3 cameraTurn = turnAround(vec3(0.0, 1.0, 0.0), swing.x) * turnAround(vec3(1.0, 0.0, 0.0), swing.y);
  // The camera's position, and the direction this pixel looks along.
  vec3 origin = cameraTurn * vec3(0.0, 0.0, uRadiolariaDistance);
  vec3 ray = cameraTurn * normalize(vec3(screen, -FOCAL_LENGTH));

  // Find the stretch of the ray that passes through any skeleton's ball, so
  // empty parts of the frame cost nothing.
  float bound = boundRadius();
  float entry = 1e3;
  float exit = -1e3;
  for (int index = 0; index < MAX_SPECIMENS; index++) {
    if (index >= uRadiolariaSpecimens) {
      break;
    }
    // The ball's centre as seen from the camera, and its radius.
    vec3 toCenter = specimenCenter[index] - origin;
    float radius = bound * specimenSize[index];
    // How far along the ray its nearest point to the centre is, and how far
    // that point is from the centre, squared.
    float along = dot(toCenter, ray);
    float missSquared = dot(toCenter, toCenter) - along * along;
    if (missSquared < radius * radius) {
      // The ray passes through: half the chord gives where it enters and leaves.
      float halfChord = sqrt(radius * radius - missSquared);
      entry = min(entry, along - halfChord);
      exit = max(exit, along + halfChord);
    }
  }

  // The range of distances from the camera over which the picture dims with
  // depth: from the front of the central shell to a little past its back.
  // The extra skeletons lie beyond that, so they are dimmest.
  float sceneNear = uRadiolariaDistance - 1.0;
  float sceneFar = uRadiolariaDistance + 1.6;

  // The tone of this pixel's skeleton, and how much of the pixel it covers.
  float tone = 0.0;
  float coverage = 0.0;

  if (exit > entry) {
    // How wide one pixel is at distance 1 from the camera, for smoothing.
    float pixelSpread = 2.0 / (uResolution.y * FOCAL_LENGTH * min(aspect, 1.0));
    // How many steps this ray may take.
    int stepLimit = int(float(uRadiolariaSteps) * STEP_SHARE);

    // How far along the ray the march is, and the distance at the step before.
    float travelled = max(entry, 0.0);
    float before = 1e3;
    // The closest the ray has come to grazing a bar without hitting it, in
    // pixels, and where that was.
    float grazeGap = 1.0;
    float grazeAt = 0.0;
    // Whether the ray ended on a surface.
    bool hit = false;

    for (int stepIndex = 0; stepIndex < stepLimit; stepIndex++) {
      // How far the nearest surface is from this point on the ray.
      float room = sceneDistance(origin + ray * travelled);
      // Close enough, counting how wide a pixel is here: the ray has hit.
      if (room < max(HIT_DISTANCE, 0.25 * pixelSpread * travelled)) {
        hit = true;
        break;
      }
      // The distance is growing again, so the step before was the ray's
      // closest pass by something. If it passed within a pixel, remember it.
      float gapBefore = before / (pixelSpread * max(travelled, 1e-3));
      if (room > before && gapBefore < grazeGap) {
        grazeGap = gapBefore;
        grazeAt = travelled;
      }
      before = room;
      // It is safe to move forward by the room found. 0.9 leaves a margin
      // for the rounded rims, where the estimate is slightly generous.
      travelled += room * 0.9;
      // Past the last ball: nothing more to find.
      if (travelled > exit) {
        break;
      }
    }

    if (hit) {
      // Shade the surface the ray landed on.
      float depth = clamp((travelled - sceneNear) / (sceneFar - sceneNear), 0.0, 1.0);
      tone = micrographTone(origin + ray * travelled, ray, depth);
      coverage = 1.0;
    }
    if (grazeGap < 1.0) {
      // The ray grazed a bar in front of whatever it reached. The bar covers
      // part of the pixel: blend its tone over the rest by that share, which
      // smooths the outlines of thin bars and spines.
      float depth = clamp((grazeAt - sceneNear) / (sceneFar - sceneNear), 0.0, 1.0);
      float grazeTone = micrographTone(origin + ray * grazeAt, ray, depth);
      float grazeCover = 1.0 - grazeGap;
      tone = mix(tone, grazeTone, grazeCover);
      coverage = max(coverage, grazeCover);
    }
  }

  // The ground: nearly black, a touch lighter toward the middle of the frame.
  float ground = GROUND_LEVEL * (1.6 - 0.9 * length(vUv - 0.5));
  // Lay the skeleton over the ground.
  float level = mix(ground, tone, coverage);

  // The fine noise of the detector: a new speckle for each pixel and each
  // twenty-fourth of a second, stronger in the lit areas as in a real scan.
  float speckle = hash(gl_FragCoord.xy + floor(uTime * 24.0) * 61.0) - 0.5;
  level += speckle * (0.002 + 0.06 * level);

  // Tint the grey level, treating it as an amount of light.
  vec3 light = max(level, 0.0) * toLinear(uRadiolariaTint);

  // Convert to display values, break up banding in the dark ground, and
  // write the result, fully opaque.
  fragColor = vec4(dither(toDisplay(light), gl_FragCoord.xy), 1.0);
}
