/**
 * @name Brutalist Architecture
 * @what Draws a monumental concrete building under a hard low sun: a long
 *       podium, a slab of deep window recesses hanging over it, a finned
 *       tower, a broad stair and one small figure for scale, as a
 *       black-and-white photograph that can turn into an architect's line
 *       drawing or a blueprint.
 * @how  The first draw finds the building by ray marching: each pixel's ray
 *       steps forward by the distance to the nearest surface, which a
 *       distance function made of boxes with window openings cut out
 *       supplies. It lights the point it hits with a sun, a shadow ray, sky
 *       light and ambient occlusion, and stores the tone with the surface's
 *       facing direction and its depth. The second draw reads that picture
 *       at five points to find where depth or direction jumps, which are
 *       the building's edges, and inks them over the photograph or onto
 *       bare paper.
 * @interview The building is a signed distance field of carved boxes, ray
 *            marched once into a small G-buffer of tone, normal and depth,
 *            so a second draw can find edges by comparing neighbouring
 *            pixels and turn the photograph into a line drawing.
 * @iterate 1
 */

#include "noise.glsl"
#include "color.glsl"

// How many window bays the facades are divided into. Higher gives a finer,
// more repetitive grid.
uniform float uBrutalistRepetition; // @ui label="Repetition" group="Form" min=0.4 max=2.5 step=0.01 default=1

// How far the windows are set back into the concrete, in metres. Deeper
// recesses hold more shadow.
uniform float uBrutalistRecess; // @ui label="Recess depth" group="Form" min=0 max=2.5 step=0.01 default=1.3

// Picks one arrangement of the volumes: their sizes, and which side the
// tower stands on.
uniform int uBrutalistSeed; // @ui label="Seed" group="Form" min=0 max=999 default=7

// Where the sun stands around the building: 0 is behind the camera, which
// lights the front flatly; toward either end it swings round to one side,
// rakes along the facade, and finally shines from behind the building.
uniform float uBrutalistSunDirection; // @ui label="Sun direction" group="Light" min=-1 max=1 step=0.01 default=-0.8

// How high the sun is, from just above the horizon to high overhead.
uniform float uBrutalistSunHeight; // @ui label="Sun height" group="Light" min=0.05 max=1 step=0.01 default=0.4

// How dark the shadows and the insides of the recesses are. 0 fills them
// with sky light, 1 leaves them nearly black.
uniform float uBrutalistShadowDepth; // @ui label="Shadow depth" group="Light" min=0 max=1 step=0.01 default=0.7

// How much the air between the camera and the building washes it out.
uniform float uBrutalistHaze; // @ui label="Haze" group="Light" min=0 max=1 step=0.01 default=0.2

// How strongly the building's edges are inked over the photograph.
uniform float uBrutalistLinework; // @ui label="Linework" group="Style" min=0 max=1 step=0.01 default=0

// How thick the inked lines are, in pixels of a 1080-pixel-high frame.
uniform float uBrutalistLineWeight; // @ui label="Line weight" group="Style" min=0.5 max=4 step=0.05 default=1.2

// 0 is the photograph; 1 removes its tones and leaves a line drawing on
// bare paper, with the shadows hatched.
uniform float uBrutalistDrawing; // @ui label="Drawing" group="Style" min=0 max=1 step=0.01 default=0

// The colour of the darkest tone and of the lines.
uniform vec3 uBrutalistInk; // @ui label="Ink" group="Colour" default=#0c0c0d

// The colour of the lightest tone and of the bare paper.
uniform vec3 uBrutalistPaper; // @ui label="Paper" group="Colour" default=#f2f0eb

// How fast the camera slides sideways past the building. 0 holds it still.
uniform float uBrutalistDrift; // @ui label="Camera drift" group="View" min=0 max=2 step=0.01 default=0.5

// The most steps a ray may take to reach the building. More steps find
// thin edges and far surfaces more surely and cost more.
uniform int uBrutalistSteps; // @ui label="Ray steps" group="Quality" min=24 max=160 default=96

// How far a ray travels before it is taken to have reached the sky, in
// metres. The stored depth is a share of this.
const float FAR = 300.0;

// How close to a surface a ray must come to count as having hit it, per
// metre travelled, so that distant hits are allowed to be coarser.
const float HIT_DISTANCE = 0.0015;

// The camera's lens: how far the film is from the pinhole, in frame heights.
const float LENS = 0.85;

// The volumes the building is made of: podium, slab, tower, the core the
// slab rests on, the box that juts from the tower, and a far block.
const int BLOCK_COUNT = 6;

// The height and depth of one step of the stair, in metres. Far larger than
// a real step, which is what makes the stair monumental.
const float STEP_SIZE = 0.42;

// How many steps the shadow ray takes and how much of the main ray's steps
// low quality keeps.
#if PASS_QUALITY == 1
const int SHADOW_STEPS = 36; // high: clean shadow edges inside the recesses
const float STEP_SHARE = 1.0; // high: every step the control asks for
#else
const int SHADOW_STEPS = 18; // low: coarser shadow edges
const float STEP_SHARE = 0.6; // low: fewer steps, far edges a little rougher
#endif

// Each volume's centre and half its size along each axis, in metres, worked
// out from the seed once per pixel and then read by every distance lookup.
vec3 blockCentre[BLOCK_COUNT];
vec3 blockHalf[BLOCK_COUNT];
// How many windows each volume has across and up, and what share of each
// window's bay is open, across and up. No windows when the count is 0.
vec2 blockWindows[BLOCK_COUNT];
vec2 blockOpening[BLOCK_COUNT];
// Where the stair is: the x of its middle, and the height it climbs to.
float stairMiddle;
float stairTop;
// Which side the tower stands on: 1 for the right, -1 for the left.
float towerSide;
// Set by sceneDistance: 1 when the nearest surface is dark and glossy (the
// glass at the back of a window recess, or the figure's coat), 0 when it is
// concrete.
float nearestIsGlass;
// Where the lone figure stands on the plaza.
vec3 figureFoot;

// A random number 0-1 for one of the building's choices, fixed by the seed.
float choice(float which) {
  // The seed and the number of the choice together pick the value.
  return hash(vec2(which, float(uBrutalistSeed) + 0.5));
}

// Lay the building out. Each volume has a role, and the seed varies its
// proportions within a range that keeps the composition standing.
void layOutBuilding() {
  // The tower stands on the right for half the seeds and on the left for
  // the rest; everything else mirrors with it.
  float side = choice(0.0) < 0.5 ? -1.0 : 1.0;
  towerSide = side;

  // The podium: a long low base, 4 to 7 metres high.
  float podiumHalfHeight = 2.0 + 1.5 * choice(1.0);
  blockHalf[0] = vec3(25.0 + 5.0 * choice(2.0), podiumHalfHeight, 9.0);
  blockCentre[0] = vec3(0.0, podiumHalfHeight, 0.0);
  // One row of wide openings along it, like a loading dock or a foyer.
  blockWindows[0] = vec2(max(2.0, floor(5.0 * uBrutalistRepetition + 0.5)), 1.0);
  blockOpening[0] = vec2(0.82, 0.5);

  // The slab: the main mass, on the side away from the tower.
  vec3 slabHalf = vec3(14.0 + 4.0 * choice(3.0), 5.0 + 2.5 * choice(4.0), 6.5);
  // The gap between the podium's roof and the slab's underside.
  float gap = 2.4;
  // It hangs 3 metres out over the podium's front edge, which puts a deep
  // shadow under it.
  vec3 slabCentre = vec3(
    -side * (5.0 + 4.0 * choice(5.0)),
    podiumHalfHeight * 2.0 + gap + slabHalf.y,
    5.5
  );
  blockHalf[1] = slabHalf;
  blockCentre[1] = slabCentre;
  // A grid of windows about 3 metres across and one storey high.
  blockWindows[1] = vec2(
    max(2.0, floor(slabHalf.x * 0.75 * uBrutalistRepetition + 0.5)),
    max(1.0, floor(slabHalf.y * 0.62 * uBrutalistRepetition + 0.5))
  );
  blockOpening[1] = vec2(0.76, 0.68);

  // The tower: tall and narrow, set back behind the podium's front.
  vec3 towerHalf = vec3(4.0 + 1.5 * choice(6.0), 17.0 + 5.0 * choice(7.0), 4.5);
  vec3 towerCentre = vec3(side * (15.0 + 5.0 * choice(8.0)), towerHalf.y, -3.0);
  blockHalf[2] = towerHalf;
  blockCentre[2] = towerCentre;
  // Tall slit windows, a few across.
  blockWindows[2] = vec2(
    max(1.0, floor(2.0 * uBrutalistRepetition + 0.5)),
    max(2.0, floor(towerHalf.y * 0.2 * uBrutalistRepetition + 0.5))
  );
  blockOpening[2] = vec2(0.28, 0.72);

  // The core: a smaller windowless block between podium and slab, set back
  // so that the slab seems to float.
  blockHalf[3] = vec3(slabHalf.x - 4.0, gap * 0.5 + 0.1, 3.0);
  blockCentre[3] = vec3(slabCentre.x, podiumHalfHeight * 2.0 + gap * 0.5, 2.0);
  blockWindows[3] = vec2(0.0);
  blockOpening[3] = vec2(0.0);

  // The cantilever: a box that juts sideways out of the tower, high up.
  vec3 cantileverHalf = vec3(6.5, 2.0, 3.6);
  blockHalf[4] = cantileverHalf;
  blockCentre[4] = vec3(
    towerCentre.x - side * (towerHalf.x + cantileverHalf.x - 2.0),
    towerHalf.y * (1.2 + 0.35 * choice(9.0)),
    towerCentre.z + 1.6
  );
  // One long ribbon window.
  blockWindows[4] = vec2(1.0, 1.0);
  blockOpening[4] = vec2(0.86, 0.34);

  // A far block behind everything on the tower's side, for depth: the
  // haze turns it pale.
  blockHalf[5] = vec3(13.0, 13.0 + 8.0 * choice(10.0), 7.0);
  blockCentre[5] = vec3(side * (62.0 + 16.0 * choice(11.0)), blockHalf[5].y, -120.0);
  blockWindows[5] = vec2(
    max(2.0, floor(7.0 * uBrutalistRepetition + 0.5)),
    max(2.0, floor(blockHalf[5].y * 0.5 * uBrutalistRepetition + 0.5))
  );
  blockOpening[5] = vec2(0.7, 0.6);

  // The stair climbs to the podium's roof on the tower's side.
  stairMiddle = side * (4.0 + 5.0 * choice(12.0));
  stairTop = podiumHalfHeight * 2.0;

  // One person stands on the plaza a few metres in front of the stair's
  // foot. Nothing else in the picture says how large the building is.
  figureFoot = vec3(
    stairMiddle - side * (1.0 + 5.0 * choice(13.0)),
    0.0,
    blockHalf[0].z + stairTop + 3.0 + 4.0 * choice(14.0)
  );
}

// The distance from a point to a box centred on the origin, negative inside.
float boxDistance(vec3 point, vec3 halfSize) {
  // How far the point is beyond each pair of faces.
  vec3 beyond = abs(point) - halfSize;
  // Outside, the distance to the nearest face, edge or corner; inside, how
  // deep the point is under the nearest face.
  return length(max(beyond, 0.0)) + min(max(beyond.x, max(beyond.y, beyond.z)), 0.0);
}

// The distance from a point to one volume, with its windows cut into it.
// Also reports through `glass` whether the nearest surface is a window's
// glass.
float blockDistance(vec3 point, int index, out float glass) {
  // The point as the volume sees it, from its own centre.
  vec3 local = point - blockCentre[index];
  vec3 halfSize = blockHalf[index];
  // The plain box.
  float box = boxDistance(local, halfSize);
  // Not glass unless found to be below.
  glass = 0.0;

  // The tower's front carries vertical fins that stand 0.9 metres proud.
  float fins = 1e5;
  if (index == 2) {
    // The fins repeat every 2 metres across the tower.
    float across = (fract(local.x / 2.0 + 0.5) - 0.5) * 2.0;
    // A fin is a thin tall box: 0.36 metres wide, a metre short of the
    // tower's top and bottom, and reaching 0.9 metres past its front.
    fins = max(
      max(abs(across) - 0.18, abs(local.y) - (halfSize.y - 1.0)),
      max(abs(local.z) - (halfSize.z + 0.9), abs(local.x) - (halfSize.x - 0.3))
    );
  }

  // Far from the box none of its detail can be the nearest surface, so the
  // plain box is the answer. 1.5 metres clears the fins.
  vec2 windows = blockWindows[index];
  if (box > 1.5 || windows.x < 0.5 || uBrutalistRecess <= 0.0) {
    return min(box, fins);
  }

  // The part of the face the windows share, across and up: all of it but a
  // border of plain concrete 0.9 metres wide.
  vec2 gridHalf = max(halfSize.xy - 0.9, 0.1);
  // The size of one window's bay.
  vec2 bay = gridHalf * 2.0 / windows;
  // Where the point is inside its own bay, measured from the bay's middle.
  vec2 inBay = (fract((local.xy + gridHalf) / bay) - 0.5) * bay;
  // The distance to the bay's opening, a rectangle seen from the front:
  // negative inside it.
  vec2 fromOpening = abs(inBay) - blockOpening[index] * bay * 0.5;
  float opening = max(fromOpening.x, fromOpening.y);
  // The distance to the edge of the whole grid, so no window is cut in the
  // border.
  float grid = max(abs(local.x) - gridHalf.x, abs(local.y) - gridHalf.y);
  // How far the point is behind the front face, or in front of the back
  // one, less the recess depth: negative within that depth of either face.
  float behindFace = halfSize.z - abs(local.z) - uBrutalistRecess;
  // The recess is the part of the openings that lies within the recess
  // depth of the front or back face: a set of pockets in each.
  float recess = max(max(opening, grid), behindFace);
  // Cutting the pockets out of the box leaves the carved volume.
  float carved = max(box, -recess);

  // The point is on glass when it is in an opening and at the pocket's back.
  // The allowance of 0.2 metres is wider than the ray's own hit distance,
  // so a ray that stops just short of the glass still finds it.
  if (opening < 0.0 && grid < 0.0 && abs(behindFace) < 0.2) {
    glass = 1.0;
  }
  return min(carved, fins);
}

// The distance from a point to the stair: steps that climb away from the
// camera to the podium's roof.
float stairDistance(vec3 point) {
  // How far back from the foot of the stair the point is, and how high.
  // The foot is as far in front of the podium's face as the stair is tall.
  float run = blockHalf[0].z + stairTop - point.z;
  float rise = point.y;
  // Seen from the side, a stair is a zigzag along a 45 degree slope. Turn
  // the view so that slope lies flat: `along` runs up the slope and
  // `above` is the height over it.
  float along = (run + rise) * 0.70710678;
  float above = (rise - run) * 0.70710678;
  // One step is this long measured along the slope.
  float period = STEP_SIZE * 1.41421356;
  // Where the point is within its step, from the step's nose.
  float inStep = (fract(along / period + 0.5) - 0.5) * period;
  // The zigzag: each step's tread and riser are lines at 45 degrees to the
  // slope that meet at the nose, so the distance to the nearer of the two
  // is this sum scaled by the cosine of 45 degrees.
  float zigzag = (above + abs(inStep) - period * 0.5) * 0.70710678;
  // Keep only the part of the zigzag that is 7 metres wide, below the
  // podium's roof and in front of the podium.
  float width = abs(point.x - stairMiddle) - 3.5;
  return max(max(zigzag, width), max(rise - stairTop, -run));
}

// The distance from a point to the figure: a rounded column for the body
// in a long coat, and a ball for the head.
float figureDistance(vec3 point) {
  // The point as measured from the figure's feet.
  vec3 local = point - figureFoot;
  // The body is every point within a set reach of an upright line from
  // 0.15 to 1.36 metres above the ground. The reach narrows from 0.22
  // metres at the shoulders to 0.1 at the ankles, as a coat hangs.
  float reach = mix(0.1, 0.22, smoothstep(0.0, 1.3, local.y));
  float body = length(vec3(local.x, local.y - clamp(local.y, 0.15, 1.36), local.z)) - reach;
  // The head is a ball 0.24 metres across, centred 1.62 metres up.
  float head = length(local - vec3(0.0, 1.62, 0.0)) - 0.12;
  return min(body, head);
}

// The distance from a point to the nearest thing that stands on the
// ground: the volumes, the stair and the figure.
float buildingDistance(vec3 point) {
  // Farther than anything until something nearer is found.
  float nearest = 1e5;
  nearestIsGlass = 0.0;
  for (int index = 0; index < BLOCK_COUNT; index++) {
    // This volume's distance, and whether its nearest surface is glass.
    float glass;
    float block = blockDistance(point, index, glass);
    // Keep the closer surface, and remember what it is made of.
    if (block < nearest) {
      nearest = block;
      nearestIsGlass = glass;
    }
  }
  // The stair is concrete.
  float stair = stairDistance(point);
  if (stair < nearest) {
    nearest = stair;
    nearestIsGlass = 0.0;
  }
  // The figure's coat is dark, and is shaded like the glass.
  float figure = figureDistance(point);
  if (figure < nearest) {
    nearest = figure;
    nearestIsGlass = 1.0;
  }
  return nearest;
}

// The distance from a point to the nearest surface of the whole scene: the
// building, or the ground, which is the plane at height 0.
float sceneDistance(vec3 point) {
  // The building first, because it sets the glass flag.
  float building = buildingDistance(point);
  if (point.y < building) {
    // The ground is nearer, and it is not glass.
    nearestIsGlass = 0.0;
    return point.y;
  }
  return building;
}

// Which way the surface faces at a point: the direction in which the
// distance grows fastest.
vec3 surfaceNormal(vec3 point, float sampleSize) {
  // Four lookups at the corners of a small tetrahedron around the point,
  // each weighted by its own corner, add up to that direction. Four is the
  // fewest lookups that can give it.
  const vec2 corner = vec2(1.0, -1.0);
  return normalize(
    corner.xyy * sceneDistance(point + corner.xyy * sampleSize) +
    corner.yyx * sceneDistance(point + corner.yyx * sampleSize) +
    corner.yxy * sceneDistance(point + corner.yxy * sampleSize) +
    corner.xxx * sceneDistance(point + corner.xxx * sampleSize)
  );
}

// How much of the sun reaches a point: 1 in full sun, 0 in shadow. A second
// ray marches from the point toward the sun and notes how nearly it grazes
// anything on the way.
float sunVisibility(vec3 point, vec3 sunDirection) {
  // Fully lit until something gets in the way.
  float visibility = 1.0;
  // Start a little off the surface so the ray does not hit where it began.
  float travelled = 0.08;
  for (int step = 0; step < SHADOW_STEPS; step++) {
    // How close the ray is to a surface here.
    float clearance = sceneDistance(point + sunDirection * travelled);
    // A near miss dims the light by how close it was against how far it
    // had come, which gives the shadow a slightly soft edge that widens
    // with distance, as a real one does. 24 keeps the edge narrow: a hard
    // sun.
    visibility = min(visibility, 24.0 * clearance / travelled);
    // Stop once in full shadow or clear of the building.
    if (visibility < 0.01 || travelled > 80.0) {
      break;
    }
    // Step on by the clearance, but never by less than 6 centimetres, so
    // the ray cannot stall beside a wall.
    travelled += max(clearance, 0.06);
  }
  return clamp(visibility, 0.0, 1.0);
}

// Ambient occlusion: how open to the sky a point is, from 0 in a tight
// corner to 1 on an open face. It probes along the surface's facing
// direction and compares how far away the nearest surface really is with
// how far it would be on an open wall.
float openness(vec3 point, vec3 normal) {
  // The shortfall found so far, and how much the next probe counts.
  float shortfall = 0.0;
  float weight = 1.0;
  for (int probe = 1; probe <= 4; probe++) {
    // Probes at 0.25, 0.7, 1.35 and 2.2 metres: close together near the
    // surface, where corners matter most.
    float reach = 0.1 * float(probe) + 0.11 * float(probe * probe) + 0.04;
    // On an open wall the distance here would equal the reach.
    shortfall += (reach - sceneDistance(point + normal * reach)) * weight;
    // Farther probes count for less.
    weight *= 0.6;
  }
  // 0.5 sets how dark a right-angled corner gets.
  return clamp(1.0 - 0.5 * shortfall, 0.0, 1.0);
}

// How bright the sky is in a direction, as an amount of light. It is the
// sky of a black-and-white photograph taken through a red filter: pale at
// the horizon and dark overhead, a little brighter toward the sun.
float skyLight(vec3 direction, vec3 sunDirection) {
  // How high the direction points, 0 at the horizon and below.
  float height = max(direction.y, 0.0);
  // From 0.5 at the horizon down to 0.012 overhead. Raising the height to
  // the power 0.4 spends most of the change low down, where a real sky has
  // it, and leaves the top of the frame nearly black.
  float sky = mix(0.5, 0.012, pow(height, 0.4));
  // A wide soft brightening around the sun's direction.
  float towardSun = max(dot(direction, sunDirection), 0.0);
  sky += 0.25 * towardSun * towardSun * towardSun;
  return sky;
}

// The tone of bare concrete at a point, before any light: board marks from
// the formwork it was cast in, panel joints, tie holes and rain stains.
float concreteTone(vec3 point, vec3 normal, float pixelSize) {
  // Concrete reflects a little under half the light that reaches it.
  float tone = 0.44;

  // Large slow blotches, where one pour was a different mix from the next.
  tone *= 0.88 + 0.24 * fbm(point.xy * 0.11 + point.z * 0.07);

  if (abs(normal.y) < 0.5) {
    // A wall. Measure across it along whichever axis it runs.
    float across = abs(normal.x) > 0.5 ? point.z : point.x;

    // Board marks: the wall was cast against planks 0.45 metres wide, and
    // each plank left a strip that is a slightly different grey.
    float board = point.y / 0.45;
    // How much of that detail survives at this distance: all of it when a
    // board is six pixels tall or more, none when it is under two, which
    // stops it shimmering.
    float boardDetail = clamp((0.45 / pixelSize - 2.0) / 4.0, 0.0, 1.0);
    tone *= 1.0 + (hash(vec2(floor(board), 3.0)) - 0.5) * 0.14 * boardDetail;
    // A thin dark line where two boards met.
    float boardJoint = abs(fract(board) - 0.5) * 0.45;
    tone *= 1.0 - 0.3 * boardDetail * smoothstep(0.225 - 0.012 - pixelSize, 0.225 - 0.012, boardJoint);

    // Panel joints: the formwork came in panels 2.4 metres wide.
    float panel = abs(fract(across / 2.4) - 0.5) * 2.4;
    tone *= 1.0 - 0.25 * boardDetail * smoothstep(1.2 - 0.02 - pixelSize, 1.2 - 0.02, panel);

    // Rain stains: dark streaks that run down the wall. The noise is read
    // stretched 12 times taller than wide, which draws it out into streaks.
    float streaks = fbm(vec2(across * 0.9, point.y * 0.075) + 31.0);
    tone *= 1.0 - 0.3 * smoothstep(0.45, 0.75, streaks);
  } else if (point.y < 0.05) {
    // The ground: paving slabs 4 metres square with a thin joint.
    vec2 slab = abs(fract(point.xz / 4.0) - 0.5) * 4.0;
    float joint = max(slab.x, slab.y);
    // The joints fade out with distance like the board marks do.
    float jointDetail = clamp(0.25 / pixelSize, 0.0, 1.0);
    tone *= 1.0 - 0.35 * jointDetail * smoothstep(2.0 - 0.03 - pixelSize, 2.0 - 0.03, joint);
    // The plaza is a little darker than the walls and unevenly weathered.
    tone *= 0.42 + 0.26 * fbm(point.xz * 0.2 + 9.0);
  }
  return tone;
}

// The first draw: find what this pixel's ray hits, light it, and write the
// tone, the surface's facing direction as the camera sees it, and the depth.
vec4 photograph() {
  // Fix the building's proportions for this frame.
  layOutBuilding();

  // Width divided by height, so the picture is not stretched.
  float aspect = uResolution.x / uResolution.y;
  // This pixel's place on the camera's film, centred, in units of the
  // frame's height.
  vec2 film = (vUv - 0.5) * vec2(aspect, 1.0);

  // The camera stands at head height off the slab's end of the building,
  // so the facade runs away from it toward the tower, and slides slowly
  // from side to side, 7 metres each way. A sine keeps it within that
  // range however long PASS runs.
  float slide = sin(uTime * uBrutalistDrift * 0.08) * 7.0;
  vec3 eye = vec3(-towerSide * 27.0 + slide, 1.6, 36.0);
  // It looks level at a point near the building's middle. Looking level,
  // never up, is what keeps the building's vertical edges parallel, as an
  // architectural photographer's shift lens does.
  vec3 target = vec3(towerSide * 4.0, 1.6, 0.0);
  vec3 forward = normalize(target - eye);
  // The camera's own right and up directions.
  vec3 right = normalize(cross(forward, vec3(0.0, 1.0, 0.0)));
  vec3 up = cross(right, forward);
  // The film is slid 0.31 of its height upward instead of tilting the
  // camera, which puts the horizon low in the frame and leaves room for
  // sky. The 0.85 is the lens: a wide angle, which makes the building loom.
  vec3 ray = normalize(forward * LENS + right * film.x + up * (film.y + 0.34));

  // The sun's direction, from the two controls. The direction control turns
  // it up to 137 degrees to either side of the camera's back; the camera's
  // own heading is added so that 0 is always behind it, and the side is
  // swapped with the tower's so a mirrored building is lit the same way.
  float turn = -towerSide * uBrutalistSunDirection * 2.4 + atan(-forward.x, -forward.z);
  // The height control lifts it from 4 to 62 degrees above the horizon.
  float lift = mix(0.07, 1.08, uBrutalistSunHeight);
  vec3 sunDirection = vec3(sin(turn) * cos(lift), sin(lift), cos(turn) * cos(lift));

  // The angle one pixel covers, which gives the size of a pixel on a
  // surface once the distance to it is known.
  float pixelAngle = 1.0 / (uResolution.y * LENS);

  // March the ray: step forward by the distance to the nearest surface,
  // which can never overshoot, until it touches something or leaves.
  float travelled = 0.0;
  bool hit = false;
  // Where the ray would meet the flat ground, worked out directly, because
  // a ray that skims the ground closes on it too slowly to arrive by
  // stepping. The march below looks only for the building and stops here
  // if it has met nothing by then. A ray that points upward never meets
  // the ground and stops at the far limit.
  float groundAt = ray.y < 0.0 ? min(eye.y / -ray.y, FAR) : FAR;
  // Low quality takes a share of the steps the control asks for.
  int stepLimit = int(float(uBrutalistSteps) * STEP_SHARE);
  for (int step = 0; step < stepLimit; step++) {
    float clearance = buildingDistance(eye + ray * travelled);
    // Close enough to count as touching. The allowance grows with distance
    // because a far pixel covers more of the surface.
    if (clearance < HIT_DISTANCE * travelled) {
      hit = true;
      break;
    }
    // A slightly short step, because cutting the windows out makes the
    // distance a little optimistic near their edges.
    travelled += clearance * 0.92;
    if (travelled > groundAt) {
      break;
    }
  }
  // A ray that ran out of steps beside the building without touching it
  // has still gone past it for the picture's purposes.
  hit = hit && travelled <= groundAt;

  // The light of the sky behind everything, and the tone of the haze, which
  // is the sky at the horizon in the direction the ray travels.
  float sky = skyLight(ray, sunDirection);
  float hazeTone = skyLight(normalize(vec3(ray.x, 0.0, ray.z)), sunDirection);

  // A downward ray that met nothing on the way lands on the ground, at
  // the place worked out above, unless that is beyond the far limit.
  if (!hit && ray.y < 0.0 && groundAt < FAR) {
    travelled = groundAt;
    hit = true;
  }
  if (!hit) {
    // Sky: no surface direction, and the farthest depth there is.
    return vec4(sky, 0.0, 0.0, 1.0);
  }

  // The point the ray reached, and what it is made of.
  vec3 point = eye + ray * travelled;
  sceneDistance(point);
  float glass = nearestIsGlass;
  // The size of one pixel on the surface here.
  float pixelSize = travelled * pixelAngle;
  // The surface's facing direction, sampled across about a pixel.
  vec3 normal = surfaceNormal(point, max(pixelSize, 0.004));

  // Direct sunlight: strongest on faces turned toward the sun, and removed
  // where the shadow ray is blocked.
  float facingSun = max(dot(normal, sunDirection), 0.0);
  float sun = facingSun > 0.0 ? facingSun * sunVisibility(point + normal * 0.03, sunDirection) : 0.0;

  // How open the point is to the sky.
  float open = openness(point, normal);
  // Deeper shadows also deepen the corners.
  float occlusion = mix(1.0, open, 0.45 + 0.55 * uBrutalistShadowDepth);
  // Sky light falls mostly on upward faces; a little bounces off the
  // ground onto downward ones.
  float skyFill = (0.5 + 0.5 * normal.y) + 0.25 * (0.5 - 0.5 * normal.y);
  // The Shadow depth control sets how much of that fill is let in: 0.34
  // at its lowest, 0.03 at its highest.
  float fill = skyFill * occlusion * mix(0.34, 0.03, uBrutalistShadowDepth);

  // Concrete: its own tone times the light that reaches it. The sun is 2.2
  // times as strong as the brightest sky.
  float tone = concreteTone(point, normal, pixelSize) * (sun * 2.2 + fill);

  // Glass: nearly black, with a faint reflection of the sky that
  // strengthens when seen at a glancing angle.
  float glancing = pow(1.0 - max(dot(normal, -ray), 0.0), 3.0);
  float glassTone = 0.012 + sky * (0.03 + 0.3 * glancing) * occlusion;
  tone = mix(tone, glassTone, glass);

  // Haze: the farther the surface, the more of its light is replaced by
  // the air's. The exponential is how light really fades through mist.
  // The control is squared so its lower half stays a light mist; at 1 a
  // surface 40 metres away keeps under a third of its own light.
  float hazed = 1.0 - exp(-travelled * uBrutalistHaze * uBrutalistHaze * 0.03);
  tone = mix(tone, hazeTone, hazed);

  // The surface's facing direction as the camera sees it, to its right and
  // up, which is enough to tell two faces apart.
  vec2 seenNormal = vec2(dot(normal, right), dot(normal, up));
  // Glass is stored turned away slightly, so a window gets an outline.
  seenNormal *= 1.0 - 0.5 * glass;
  // Depth is stored as the distance along the camera's forward direction,
  // not along the ray, because that is the depth whose inverse changes
  // evenly across a flat surface, which the edge finder relies on.
  return vec4(tone, seenNormal, travelled * dot(ray, forward) / FAR);
}

// Diagonal hatching for the drawing: 1 on bare paper, 0 on a hatch line.
// `darkness` runs from 0, no hatching, to 1, the lines at their thickest.
float hatching(float darkness, float direction) {
  // How far apart the lines are: 7 pixels of a 1080-pixel-high frame.
  float spacing = 7.0 * uResolution.y / 1080.0;
  // Count lines along a diagonal: `direction` is 1 or -1 and picks which.
  float along = (gl_FragCoord.x + direction * gl_FragCoord.y) / spacing;
  // The distance from the middle of the nearest line, 0 on it and 1
  // halfway to the next.
  float fromLine = abs(fract(along) - 0.5) * 2.0;
  // The line's half-width as a share of the spacing, at most 0.45 of it.
  float halfWidth = darkness * 0.45;
  // One pixel as a share of the half-spacing, to soften the line's edge.
  float soft = 2.0 / spacing;
  // Dark inside the half-width, with one soft pixel at the edge.
  return smoothstep(halfWidth - soft, halfWidth + soft, fromLine + (darkness <= 0.0 ? 1.0 : 0.0));
}

void main() {
  // The first draw makes the photograph and stores it for the second.
  if (uIteration < uIterations) {
    fragColor = photograph();
    return;
  }

  // The second draw. The stored picture may be smaller than the frame (it
  // is half the size at low quality), so every offset is at least one of
  // its own pixels.
  vec2 storedPixel = 1.0 / vec2(textureSize(uIterated, 0));
  // The line weight in this frame's pixels, then as a share of the frame.
  float weight = uBrutalistLineWeight * uResolution.y / 1080.0;
  vec2 reach = max(weight / uResolution, storedPixel);

  // Read the stored picture here and at four neighbours, one line weight
  // away on each side.
  vec4 here = texture(uIterated, vUv);
  vec4 left = texture(uIterated, vUv - vec2(reach.x, 0.0));
  vec4 rightward = texture(uIterated, vUv + vec2(reach.x, 0.0));
  vec4 below = texture(uIterated, vUv - vec2(0.0, reach.y));
  vec4 above = texture(uIterated, vUv + vec2(0.0, reach.y));

  // Turn each depth into its inverse, which is what changes evenly across
  // the picture of any flat surface, however steeply it recedes. The
  // smallest depth allowed keeps the division safe.
  float nearHere = 1.0 / max(here.a, 0.0005);
  float nearLeft = 1.0 / max(left.a, 0.0005);
  float nearRight = 1.0 / max(rightward.a, 0.0005);
  float nearBelow = 1.0 / max(below.a, 0.0005);
  float nearAbove = 1.0 / max(above.a, 0.0005);
  // A depth edge: where the value here differs from the average of its
  // neighbours on either side. On a flat wall or floor the two sides cancel
  // exactly; at a silhouette or a step they do not.
  float depthJump = abs(nearLeft + nearRight - 2.0 * nearHere) + abs(nearBelow + nearAbove - 2.0 * nearHere);
  // Measured against the value itself, so far edges count as much as near.
  // The lower limit is above the rounding error of the stored depth.
  float depthEdge = smoothstep(0.012, 0.04, depthJump / nearHere);

  // A crease: where the surface's facing direction changes, as it does
  // along the corner between two walls.
  float turnAcross = max(distance(left.gb, here.gb), distance(rightward.gb, here.gb));
  float turnUp = max(distance(below.gb, here.gb), distance(above.gb, here.gb));
  float creaseEdge = smoothstep(0.2, 0.5, max(turnAcross, turnUp));

  // Either kind of edge is a line.
  float line = max(depthEdge, creaseEdge);

  // The photograph's tone. Light above 1 is rolled off smoothly, as film
  // does, so the sunlit concrete keeps its texture: x / (1 + x) never
  // reaches 1, and the 1.35 sets the exposure.
  float exposed = here.r * 1.35;
  float rolled = exposed / (1.0 + exposed * 0.55);
  // To a display value, 0 black and 1 white.
  float photoTone = clamp(toDisplay(vec3(rolled)).r, 0.0, 1.0);
  // A print's contrast: an S-shaped curve that deepens the shadows and
  // lifts the lights, mixed in at 0.6 so the mid tones keep their detail.
  photoTone = mix(photoTone, photoTone * photoTone * (3.0 - 2.0 * photoTone), 0.6);

  // The drawing's tone: bare paper, hatched where the photograph is dark.
  // One set of lines starts in the mid tones and a second, crossing it,
  // joins in the deepest shadows. The sky is left clean.
  float isSurface = step(here.a, 0.999);
  float hatch = hatching(smoothstep(0.45, 0.08, photoTone) * isSurface, 1.0);
  hatch *= hatching(smoothstep(0.16, 0.02, photoTone) * isSurface, -1.0);
  // The Drawing control fades from the photograph to the hatched paper.
  float tone = mix(photoTone, hatch, uBrutalistDrawing);

  // Ink the lines: at the Linework strength over the photograph, and fully
  // in the drawing.
  tone *= 1.0 - line * max(uBrutalistLinework, uBrutalistDrawing);

  // Colour the tone: 0 is the ink and 1 is the paper, blended in OKLab so
  // that the greys between two chosen colours stay clean.
  vec3 color = oklabToDisplay(mix(displayToOklab(uBrutalistInk), displayToOklab(uBrutalistPaper), tone));

  // Break up banding in the sky's gradient, and write the result.
  fragColor = vec4(dither(color, gl_FragCoord.xy), 1.0);
}
