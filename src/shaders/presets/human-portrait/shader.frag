/**
 * @name Human Portrait
 * @what Turns a portrait into computational print: a dot screen, a
 *       one-bit dither, rows of typed characters or dabs of paint. The
 *       sitter is a sculpted head and shoulders that turns slowly under
 *       studio light, or any picture or camera wired to the input.
 * @how  The first draw makes the portrait. The built-in sitter is a
 *       distance function, rounded shapes for the skull, jaw, brow, nose,
 *       lips, ears, neck and shoulders melted into one another, found by
 *       ray marching and lit by a key lamp, a fill and a rim light. The
 *       second draw cuts the frame into cells, reads the portrait once at
 *       the middle of each cell, and redraws the cell as a dot, a
 *       threshold pattern, a character or a dab whose size or density
 *       stands for that one tone.
 * @interview The portrait is rendered once into a texture and a second draw
 *            resamples it at cell centres, so every print style is the
 *            same idea: quantise position into cells, then spend each
 *            cell's ink in proportion to its tone.
 * @iterate 1
 */

#include "noise.glsl"
#include "color.glsl"

// Who sits for the portrait: the built-in sculpted head, or the picture
// wired to the Image input, which can be a photograph or the camera.
uniform int uPortraitSource; // @ui label="Source" group="Form" options="Sculpted bust,Picture" default=0

// Picks one sitter: the seed varies the jaw, nose, brow and hair of the
// sculpted head, and rearranges the dabs of the Pointillism style.
uniform int uPortraitSeed; // @ui label="Seed" group="Form" min=0 max=999 default=12

// How the portrait is printed.
uniform int uPortraitStyle; // @ui label="Style" group="Style" options="Dither,Halftone,ASCII,Pointillism" default=1

// The size of one cell of the print, in pixels of a 1080-pixel-high frame:
// a halftone dot's spacing, a dab of paint, or the width of a character.
uniform float uPortraitCellSize; // @ui label="Cell size" group="Style" min=3 max=40 step=0.1 default=12

// How much the print takes its colours from the portrait instead of from
// the ink alone. 0 is a one-colour print.
uniform float uPortraitColour; // @ui label="Colour" group="Colour" min=0 max=1 step=0.01 default=0

// The colour of the ink, and of the darkest paint.
uniform vec3 uPortraitInk; // @ui label="Ink" group="Colour" default=#16171a

// The colour of the paper or canvas.
uniform vec3 uPortraitPaper; // @ui label="Paper" group="Colour" default=#ece8de

// Brightens or darkens the portrait before it is printed, in photographic
// stops: each whole step doubles or halves the light.
uniform float uPortraitExposure; // @ui label="Exposure" group="Light" min=-2 max=2 step=0.01 default=0

// How far apart the print pushes the light and dark tones.
uniform float uPortraitContrast; // @ui label="Contrast" group="Light" min=0.5 max=2 step=0.01 default=1.1

// Where the key lamp stands around the sculpted head: 0 is beside the
// camera, either end is square to one side.
uniform float uPortraitLightDirection; // @ui label="Light direction" group="Light" min=-1 max=1 step=0.01 default=-0.55

// How fast the sculpted head turns from side to side. 0 holds it still.
uniform float uPortraitTurnSpeed; // @ui label="Turn speed" group="Motion" min=0 max=2 step=0.01 default=0.5

// How far the sculpted head turns to follow the pointer. 0 ignores it.
uniform float uPortraitPointer; // @ui label="Pointer" group="Motion" min=0 max=1 step=0.01 default=0.4

// The most steps a ray may take to find the sculpted head.
uniform int uPortraitSteps; // @ui label="Ray steps" group="Quality" min=24 max=160 default=56

// The places of the styles in the Style menu, counted from 0.
const int DITHER = 0;
const int HALFTONE = 1;
const int ASCII = 2;
const int POINTILLISM = 3;

// How far the camera is from the sitter, in head-widths, and how long its
// lens is in frame heights. A long lens from far away flattens the face
// the way a portrait lens does.
const float CAMERA_DISTANCE = 9.0;
const float LENS = 2.5;

// How many steps the shadow ray takes, and how much of the main ray's steps
// low quality keeps.
#if PASS_QUALITY == 1
const int SHADOW_STEPS = 16; // high: a clean shadow under the nose and chin
const float STEP_SHARE = 1.0; // high: every step the control asks for
#else
const int SHADOW_STEPS = 10; // low: a slightly blockier shadow
const float STEP_SHARE = 0.65; // low: fewer steps, soft edges a little rougher
#endif

// The sitter's proportions, set from the seed once per pixel: each is a
// small departure from an average face.
float jawWidth;
float noseLength;
float browWeight;
float faceLength;
float hairVolume;

// A random number 0-1 for one of the sitter's features, fixed by the seed.
float feature(float which) {
  return hash(vec2(which, float(uPortraitSeed) + 0.5));
}

// The union of two shapes with the seam between them melted over a width
// of `blend`: where the two distances are close, the result dips below
// both, which fills the crease with a smooth fillet.
float meltTogether(float first, float second, float blend) {
  // 0 where the second shape is much nearer, 1 where the first is.
  float share = clamp(0.5 + 0.5 * (second - first) / blend, 0.0, 1.0);
  // The nearer distance, lowered most where the two are equal.
  return mix(second, first, share) - blend * share * (1.0 - share);
}

// Cut the second shape out of the first, with the rim of the cut rounded
// over a width of `blend`.
float carveOut(float body, float cutter, float blend) {
  // 1 where the cutter reaches well inside the body.
  float share = clamp(0.5 - 0.5 * (body + cutter) / blend, 0.0, 1.0);
  // The body's distance, raised to the cutter's where it cuts.
  return mix(body, -cutter, share) + blend * share * (1.0 - share);
}

// The distance from a point to a ball.
float ball(vec3 point, vec3 centre, float radius) {
  return length(point - centre) - radius;
}

// The distance from a point to an egg shape with a different radius along
// each axis. It is close to the true distance near the surface, which is
// all ray marching needs.
float ellipsoid(vec3 point, vec3 centre, vec3 radii) {
  // The point as the shape sees it, from its own centre.
  vec3 local = point - centre;
  // 1 on the surface, less inside, more outside.
  float scaled = length(local / radii);
  // How fast that number changes with distance here, kept above zero so
  // the division is safe at the centre.
  float slope = max(length(local / (radii * radii)), 0.0001);
  // The step from this point to where the number equals 1.
  return scaled * (scaled - 1.0) / slope;
}

// The distance from a point to a rod with rounded ends that runs from
// `start` to `end`, `startRadius` thick at one end and `endRadius` at the
// other.
float taperedRod(vec3 point, vec3 start, vec3 end, float startRadius, float endRadius) {
  // How far along the rod the nearest point of its axis is, 0 to 1.
  vec3 axis = end - start;
  float along = clamp(dot(point - start, axis) / dot(axis, axis), 0.0, 1.0);
  // The distance to that point, less the thickness there.
  return length(point - start - axis * along) - mix(startRadius, endRadius, along);
}

// The distance from a point to the sitter's head, about 2.4 units from chin
// to crown, facing along +z, with y up.
float headDistance(vec3 point) {
  // A face is the same on both sides, so paired features are placed once
  // and looked up with the point folded onto the right-hand side.
  vec3 folded = vec3(abs(point.x), point.y, point.z);

  // The skull: a large egg, longer front to back than side to side.
  float stone = ellipsoid(point, vec3(0.0, 0.3, -0.1), vec3(0.76, 0.86, 0.93));
  // The face: a narrower egg hung from the front of the skull.
  stone = meltTogether(
    stone,
    ellipsoid(point, vec3(0.0, -0.28 * faceLength, 0.16), vec3(0.57 * jawWidth, 0.78 * faceLength, 0.66)),
    0.25
  );
  // The corners of the jaw, below the ears.
  stone = meltTogether(stone, ball(folded, vec3(0.43 * jawWidth, -0.58 * faceLength, 0.0), 0.2), 0.3);
  // The chin: wider than it is tall.
  stone = meltTogether(
    stone,
    ellipsoid(point, vec3(0.0, -0.98 * faceLength, 0.45), vec3(0.23 * jawWidth, 0.16, 0.19)),
    0.2
  );
  // The cheekbones.
  stone = meltTogether(stone, ball(folded, vec3(0.42, -0.1, 0.42), 0.22), 0.3);
  // The brow: a ridge over each eye.
  stone = meltTogether(
    stone,
    ellipsoid(folded, vec3(0.23, 0.28, 0.68), vec3(0.24, 0.09 * browWeight, 0.13)),
    0.13
  );
  // The eye sockets, scooped out under the brow.
  stone = carveOut(stone, ball(folded, vec3(0.29, 0.09, 0.86), 0.17), 0.17);

  // The eyes, carved the way a classical bust has them: a blank eyeball
  // between two lids.
  vec3 eyeCentre = vec3(0.3, 0.085, 0.63);
  stone = meltTogether(stone, ball(folded, eyeCentre, 0.145), 0.03);
  // How far across the eye the point is, -1 at the inner corner and 1 at
  // the outer.
  float acrossEye = (folded.x - eyeCentre.x) / 0.17;
  // The gap between the lids: widest in the middle and closing to nothing
  // at the corners, which gives the eye its almond outline.
  float gap = 0.057 * (1.0 - acrossEye * acrossEye);
  // The lids are a shell just proud of the eyeball, kept only above and
  // below that gap.
  float lids = max(ball(folded, eyeCentre, 0.164), gap - abs(folded.y - eyeCentre.y + 0.005));
  stone = meltTogether(stone, lids, 0.035);

  // The nose: a bridge that widens toward the tip, the tip itself, and a
  // wing over each nostril.
  float noseTip = 1.02 + 0.07 * noseLength;
  float noseBottom = -0.27 - 0.06 * noseLength;
  stone = meltTogether(
    stone,
    taperedRod(point, vec3(0.0, 0.22, 0.79), vec3(0.0, noseBottom, noseTip), 0.055, 0.085),
    0.11
  );
  stone = meltTogether(stone, ball(point, vec3(0.0, noseBottom - 0.02, noseTip + 0.005), 0.092), 0.07);
  stone = meltTogether(stone, ball(folded, vec3(0.09, noseBottom - 0.05, noseTip - 0.2), 0.068), 0.1);

  // The mouth sits lower on a longer face.
  float mouthHeight = -0.63 * faceLength - 0.03;
  // The muzzle: the soft mound around the mouth that the lips sit on.
  stone = meltTogether(
    stone,
    ellipsoid(point, vec3(0.0, mouthHeight + 0.03, 0.6), vec3(0.27, 0.2, 0.17)),
    0.2
  );
  // The lips: two small eggs, the upper one thinner. The narrow blend
  // between them leaves the line of the closed mouth.
  float lips = meltTogether(
    ellipsoid(point, vec3(0.0, mouthHeight + 0.05, 0.765), vec3(0.23, 0.055, 0.08)),
    ellipsoid(point, vec3(0.0, mouthHeight - 0.06, 0.755), vec3(0.19, 0.07, 0.085)),
    0.012
  );
  stone = meltTogether(stone, lips, 0.04);

  // The ears.
  stone = meltTogether(stone, ellipsoid(folded, vec3(0.75, -0.08, -0.05), vec3(0.06, 0.21, 0.13)), 0.05);

  // The hair: a cap only just larger than the skull, so it reads as hair
  // by its texture and not as a hat with a brim.
  float cap = ellipsoid(
    point,
    vec3(0.0, 0.38, -0.16),
    vec3(0.77, 0.87, 0.95) + 0.015 + 0.05 * hairVolume
  );
  // The hairline: a slanted plane that keeps the cap off the forehead,
  // lets it fall to the nape at the back, and drops in front of the ears
  // at the temples. A shallow wave keeps its edge from being a ruled
  // line. Negative where there is hair.
  float hairline = 0.8 - (0.7 - point.z) * 1.05 - point.y - 0.9 * max(folded.x - 0.5, 0.0);
  hairline += 0.03 * sin(point.x * 13.0 + 1.0);
  float hair = max(cap, hairline * 0.7);
  // Locks combed back: broad waves 0.012 units deep with a finer ripple of
  // 0.005 over them, both running from front to back and bent so they are
  // not ruled lines.
  float bend = 2.2 * sin(point.z * 5.0 + point.y * 3.0);
  hair += 0.012 * sin(point.x * 17.0 + bend) + 0.005 * sin(point.x * 53.0 + bend * 2.0);

  // Join hair and head with a soft blend, so the hairline is a gentle step.
  return meltTogether(stone, hair, 0.04);
}

// The distance from a point to the sitter's neck, shoulders and chest.
float bodyDistance(vec3 point) {
  // Both sides are alike, so the point is folded onto the right-hand one.
  vec3 folded = vec3(abs(point.x), point.y, point.z);
  // The neck, widening as it meets the shoulders.
  float stone = taperedRod(point, vec3(0.0, -0.7, -0.12), vec3(0.0, -1.9, -0.3), 0.42, 0.52);
  // The muscle that slopes from the neck out to each shoulder.
  stone = meltTogether(
    stone,
    taperedRod(folded, vec3(0.0, -1.45, -0.35), vec3(1.25, -2.05, -0.35), 0.3, 0.34),
    0.3
  );
  // The shoulders and the chest.
  stone = meltTogether(stone, ellipsoid(point, vec3(0.0, -2.35, -0.3), vec3(1.9, 0.5, 0.75)), 0.35);
  return meltTogether(stone, ellipsoid(point, vec3(0.0, -2.95, -0.1), vec3(1.5, 0.9, 0.85)), 0.3);
}

// The distance from a point to the whole sitter: a head and shoulders
// carved from one block of stone.
float bustDistance(vec3 point) {
  // The body is a handful of shapes and is always worked out.
  float body = bodyDistance(point);
  // The head is some twenty shapes, so it is worked out only for points
  // near it: a ball of radius 1.45 holds all of it, and for a point more
  // than 0.3 outside that ball the distance to the ball is close enough.
  float head = length(point - vec3(0.0, 0.08, -0.05)) - 1.45;
  if (head < 0.3) {
    head = headDistance(point);
  }
  // Melt the two together where the neck meets the jaw.
  return meltTogether(head, body, 0.2);
}

// Which way the sitter's surface faces at a point: the direction in which
// the distance grows fastest, from four lookups around the point.
vec3 bustNormal(vec3 point) {
  // The corners of a small tetrahedron, 0.004 units from the point.
  const vec2 corner = vec2(1.0, -1.0) * 0.004;
  return normalize(
    corner.xyy * bustDistance(point + corner.xyy) +
    corner.yyx * bustDistance(point + corner.yyx) +
    corner.yxy * bustDistance(point + corner.yxy) +
    corner.xxx * bustDistance(point + corner.xxx)
  );
}

// How much of a lamp reaches a point: 1 lit, 0 in shadow. A ray marches
// from the point toward the lamp and notes how nearly it grazes the head.
float lampVisibility(vec3 point, vec3 lampDirection) {
  float visibility = 1.0;
  // Start a little off the surface.
  float travelled = 0.04;
  for (int step = 0; step < SHADOW_STEPS; step++) {
    float clearance = bustDistance(point + lampDirection * travelled);
    // A near miss dims the light by how close it was against how far the
    // ray had come. 9 gives the wide soft edge of a large studio lamp.
    visibility = min(visibility, 9.0 * clearance / travelled);
    // Stop once fully shadowed or clear of the sitter.
    if (visibility < 0.01 || travelled > 4.0) {
      break;
    }
    // Step on, by at least 0.03 so the ray cannot stall on the surface.
    travelled += max(clearance, 0.03);
  }
  return clamp(visibility, 0.0, 1.0);
}

// Ambient occlusion: how open a point is, from 0 in a tight crease to 1 on
// an open surface. Three probes along the facing direction compare how far
// the nearest surface really is with how far it would be in the open.
float openness(vec3 point, vec3 normal) {
  float shortfall = 0.0;
  // Probes at 0.05, 0.13 and 0.29 units, the nearest counting most.
  shortfall += (0.05 - bustDistance(point + normal * 0.05)) * 4.0;
  shortfall += (0.13 - bustDistance(point + normal * 0.13)) * 2.0;
  shortfall += (0.29 - bustDistance(point + normal * 0.29)) * 1.0;
  return clamp(1.0 - shortfall, 0.0, 1.0);
}

// Turn a point around the upright axis by an angle.
vec3 turnAround(vec3 point, float angle) {
  float cosine = cos(angle);
  float sine = sin(angle);
  return vec3(point.x * cosine - point.z * sine, point.y, point.x * sine + point.z * cosine);
}

// Tip a point forward or back around the side-to-side axis by an angle.
vec3 nod(vec3 point, float angle) {
  float cosine = cos(angle);
  float sine = sin(angle);
  return vec3(point.x, point.y * cosine - point.z * sine, point.y * sine + point.z * cosine);
}

// The first draw for the sculpted head: the studio photograph, as light.
vec3 studioPortrait() {
  // The sitter's proportions, each within about a tenth of the average.
  jawWidth = 0.92 + 0.18 * feature(1.0);
  noseLength = feature(2.0);
  browWeight = 0.8 + 0.5 * feature(3.0);
  faceLength = 0.95 + 0.1 * feature(4.0);
  hairVolume = feature(5.0);

  // Width divided by height, so the picture is not stretched.
  float aspect = uResolution.x / uResolution.y;
  // This pixel's place on the film, centred, in units of the frame's height.
  vec2 film = (vUv - 0.5) * vec2(aspect, 1.0);

  // The camera looks straight at the sitter from in front, aimed at the
  // mouth so that the head sits in the upper half of the frame.
  vec3 eye = vec3(0.0, -0.42, CAMERA_DISTANCE);
  vec3 ray = normalize(vec3(film, -LENS));

  // How far the head is turned. It swings slowly to either side, 0.45
  // radians each way, and the pointer adds up to 0.6 more. Turning the
  // rays the other way is the same as turning the head.
  float turn = sin(uTime * uPortraitTurnSpeed * 0.35) * 0.45;
  turn += (uMouse.x - 0.5) * uPortraitPointer * 1.2;
  // The pointer also lifts or lowers the chin a little.
  float tilt = (uMouse.y - 0.5) * uPortraitPointer * -0.5;

  // The key lamp: above the sitter and round to one side by the control,
  // up to 80 degrees.
  float lampTurn = uPortraitLightDirection * 1.4;
  vec3 keyDirection = normalize(vec3(sin(lampTurn), 0.55, cos(lampTurn)));
  // The rim light: behind the sitter on the other side, to pick the edge
  // of the head and shoulder out of the background.
  vec3 rimDirection = normalize(vec3(-sign(lampTurn + 0.0001) * 0.8, 0.35, -0.6));

  // The backdrop: a dark paper with a soft pool of light behind the
  // sitter, placed on the side away from the key lamp, so the lit cheek
  // meets a dark background and the shadowed cheek a lighter one.
  vec2 pool = film - vec2(-sin(lampTurn) * 0.35, 0.05);
  vec3 backdrop = vec3(0.02, 0.024, 0.032) + vec3(0.11, 0.13, 0.17) * exp(-dot(pool, pool) * 3.2);

  // March the ray toward the sitter. Nothing lies nearer than 6 units or
  // farther than 12, so the march starts and stops there.
  float travelled = CAMERA_DISTANCE - 3.0;
  float clearance = 1.0;
  vec3 point;
  // Low quality takes a share of the steps the control asks for.
  int stepLimit = int(float(uPortraitSteps) * STEP_SHARE);
  for (int step = 0; step < stepLimit; step++) {
    // The point in the sitter's own frame: the world turned the other way.
    point = nod(turnAround(eye + ray * travelled, -turn), -tilt);
    clearance = bustDistance(point);
    // Stop when touching, or when past the sitter.
    if (clearance < 0.002 || travelled > CAMERA_DISTANCE + 3.0) {
      break;
    }
    // A slightly short step: the blended shapes give a distance that is a
    // little generous.
    travelled += clearance * 0.9;
  }
  // A ray that ends within 0.02 units of the surface has reached it: rays
  // that skim the outline run out of steps just short, and counting them
  // as misses would leave holes along the edge of the head.
  if (clearance > 0.02) {
    return backdrop;
  }

  // The surface's facing direction, the lamps and the view, all in the
  // sitter's own frame.
  vec3 normal = bustNormal(point);
  vec3 key = nod(turnAround(keyDirection, -turn), -tilt);
  vec3 rim = nod(turnAround(rimDirection, -turn), -tilt);
  vec3 view = nod(turnAround(-ray, -turn), -tilt);

  // The stone: a warm white, faintly clouded so it is not a flat tone.
  vec3 material = vec3(0.7, 0.66, 0.6) * (0.9 + 0.2 * fbm(point.xy * 2.3 + point.z * 1.7));

  // How open the surface is: creases around the nose, lips and lids take
  // less of every light.
  float open = openness(point, normal);

  // The key lamp, wrapped a little past the edge of the lit side as a
  // large soft lamp does, and blocked where the head shadows itself.
  float keyLight = clamp((dot(normal, key) + 0.12) / 1.12, 0.0, 1.0);
  if (keyLight > 0.0) {
    keyLight *= lampVisibility(point + normal * 0.01, key);
  }
  // The fill: weak, even light from the camera's side, so the shadows keep
  // some detail.
  float fillLight = (0.5 + 0.5 * dot(normal, view)) * open;
  // The rim: strongest where the surface turns edge-on to the camera.
  float edge = pow(1.0 - max(dot(normal, view), 0.0), 2.5);
  float rimLight = max(dot(normal, rim), 0.0) * edge;
  // A soft highlight where the key lamp reflects toward the camera, as
  // polished stone has.
  float gloss = pow(max(dot(normal, normalize(key + view)), 0.0), 24.0);

  // Add the lamps: a warm key, a cool fill, a cool rim.
  vec3 light = material * (keyLight * (0.6 + 0.4 * open) * vec3(1.28, 1.12, 0.92) + fillLight * vec3(0.07, 0.085, 0.11));
  light += material * rimLight * vec3(0.5, 0.6, 0.75);
  light += gloss * keyLight * 0.08;
  return light;
}

// The portrait at a place in the frame, as a display colour, after the
// Exposure and Contrast controls.
vec3 sitterColour(vec2 place) {
  // The stored portrait is light. Each stop of exposure doubles it.
  vec3 light = texture(uIterated, clamp(place, 0.0, 1.0)).rgb * exp2(uPortraitExposure);
  // To display values, then spread around middle grey by the contrast.
  vec3 display = (toDisplay(light) - 0.5) * uPortraitContrast + 0.5;
  return clamp(display, 0.0, 1.0);
}

// The Bayer threshold for a block, between 0 and 1: an 8 by 8 grid that
// holds each of 64 levels once, arranged so that levels close in value sit
// far apart. It is built from the bits of the block's position.
float bayerThreshold(ivec2 block) {
  int level = 0;
  for (int bit = 0; bit < 3; bit++) {
    // One bit of each coordinate, the lowest first.
    int across = (block.x >> bit) & 1;
    int up = (block.y >> bit) & 1;
    // The 2 by 2 pattern 0, 2 / 3, 1 for these two bits. The lowest bits
    // go in last multiplied by the most, so neighbours differ the most.
    level = level * 4 + ((across ^ up) * 2 + up);
  }
  // The middle of the level's share of 0-1.
  return (float(level) + 0.5) / 64.0;
}

// Whether one dot of a character is inked. The characters are drawn on a
// grid 5 dots wide and 7 tall, stored as bits: the top four rows in one
// whole number and the bottom three in another, a row's left dot first.
// `rank` picks the character, from 0, a space, to 9, the densest.
float glyphDot(int rank, ivec2 dot) {
  // Outside the 5 by 7 grid is the gap between characters.
  if (dot.x < 0 || dot.x > 4 || dot.y < 0 || dot.y > 6) {
    return 0.0;
  }
  // The characters   . : - = + % * # @   in order of how much ink each
  // uses, after the space.
  const int TOP_ROWS[10] = int[10](0, 0, 128, 458752, 14336, 1020032, 139635, 1030816, 359754, 718382);
  const int BOTTOM_ROWS[10] = int[10](0, 128, 128, 0, 14, 132, 26434, 686, 10591, 30781);
  // Pick the number that holds this row, and the bit that holds this dot.
  int bits = dot.y < 4 ? TOP_ROWS[rank] : BOTTOM_ROWS[rank];
  int place = (dot.y < 4 ? dot.y : dot.y - 4) * 5 + dot.x;
  return float((bits >> place) & 1);
}

// The ink's colour for a cell: the chosen ink, or with the Colour control
// up, a darkened version of the portrait's own colour there.
vec3 inkFor(vec3 sitter) {
  // The portrait's colour with its brightness set to the ink's, so that a
  // coloured dot stands out from the paper as much as a plain one. The
  // smallest brightness allowed keeps the division safe on black.
  vec3 tinted = sitter / max(luminance(sitter), 0.04) * max(luminance(uPortraitInk), 0.12);
  return mix(uPortraitInk, clamp(tinted, 0.0, 1.0), uPortraitColour);
}

// How much ink a cell of a given tone needs, 0 to 1. With dark ink on light
// paper the dark tones take the ink; with light ink on dark paper it is the
// other way round, so the print is never a negative.
float inkNeeded(float tone) {
  return luminance(uPortraitInk) < luminance(uPortraitPaper) ? 1.0 - tone : tone;
}

void main() {
  // The first draw makes the portrait and stores it as light.
  if (uIteration < uIterations) {
    vec3 portrait = uPortraitSource == 0 ? studioPortrait() : toLinear(texture(uInput, vUv).rgb);
    fragColor = vec4(portrait, 1.0);
    return;
  }

  // The second draw prints it. One cell, in this frame's pixels.
  float cell = uPortraitCellSize * uResolution.y / 1080.0;
  // This pixel's position, in pixels from the bottom left.
  vec2 pixel = gl_FragCoord.xy;
  // How much of this pixel is inked, 0 to 1, and with what colour.
  float inked = 0.0;
  vec3 ink = uPortraitInk;
  // The colour under the ink.
  vec3 ground = uPortraitPaper;

  if (uPortraitStyle == DITHER) {
    // Dither: square blocks, each either inked or bare. A block is 0.4 of
    // a cell and never smaller than a pixel.
    float blockSize = max(cell * 0.4, 1.0);
    vec2 block = floor(pixel / blockSize);
    // The portrait at the block's middle.
    vec3 sitter = sitterColour((block + 0.5) * blockSize / uResolution);
    // Ink the block when the ink it needs is more than its place's
    // threshold.
    inked = step(bayerThreshold(ivec2(block)), inkNeeded(luminance(sitter)));
    ink = inkFor(sitter);
  } else if (uPortraitStyle == HALFTONE) {
    // Halftone: round dots on a grid turned 45 degrees, the angle print
    // uses for black because the eye notices a diagonal grid least.
    const mat2 SCREEN_TURN = mat2(0.70710678, 0.70710678, -0.70710678, 0.70710678);
    // This pixel on the turned grid, in cells.
    vec2 onScreen = SCREEN_TURN * pixel / cell;
    // The middle of the cell it falls in, turned back to the frame.
    vec2 centre = transpose(SCREEN_TURN) * (floor(onScreen) + 0.5) * cell;
    vec3 sitter = sitterColour(centre / uResolution);
    // How much of the cell should be ink, 0 to 1.
    float coverage = inkNeeded(luminance(sitter));
    // A dot's area must match that, so its radius goes with the square
    // root. At 0.71 of a cell the dots of a solid tone have merged.
    float radius = sqrt(coverage) * 0.71;
    // The distance from the dot's middle, in cells, and one pixel in the
    // same units for a soft edge.
    float fromCentre = length(fract(onScreen) - 0.5);
    float soft = 0.75 / cell;
    inked = smoothstep(radius + soft, radius - soft, fromCentre);
    ink = inkFor(sitter);
  } else if (uPortraitStyle == ASCII) {
    // ASCII: a grid of character cells, each 6 dots wide and 9 tall with
    // the character's 5 by 7 dots inside it. A dot is a fifth of a cell.
    float dotSize = max(cell * 0.2, 1.0);
    vec2 characterSize = vec2(6.0, 9.0) * dotSize;
    vec2 character = floor(pixel / characterSize);
    // The portrait at the character cell's middle.
    vec3 sitter = sitterColour((character + 0.5) * characterSize / uResolution);
    // Cells that need more ink get denser characters: ten ranks, 0 to 9.
    int rank = int(clamp(inkNeeded(luminance(sitter)) * 10.0, 0.0, 9.0));
    // Average the character over four points inside this pixel, so the
    // edges of its dots are smooth at any size.
    for (int tap = 0; tap < 4; tap++) {
      // The four points sit a quarter of a pixel from the middle.
      vec2 offset = vec2(float(tap & 1), float(tap >> 1)) * 0.5 - 0.25;
      // Which dot of the character this point is in. Rows are counted
      // from the top, and the character starts one dot up from the
      // bottom of its cell.
      vec2 inCharacter = (pixel + offset - character * characterSize) / dotSize;
      ivec2 dot = ivec2(int(floor(inCharacter.x)), 7 - int(floor(inCharacter.y)));
      inked += glyphDot(rank, dot) * 0.25;
    }
    ink = inkFor(sitter);
  } else {
    // Pointillism: round dabs of paint on a loose grid, two coats deep,
    // each dab taking the portrait's colour at its own middle. The coats
    // are painted in order, and within a coat a pixel looks at the nine
    // cells around it because dabs overlap their neighbours.
    // The canvas starts with a thin wash of the portrait over the paper,
    // as a painter blocks a picture in before the dabs go on, so the gaps
    // between dabs are close to the right tone and do not sparkle.
    vec3 under = sitterColour(vUv);
    vec3 underPlain = oklabToDisplay(
      mix(displayToOklab(uPortraitInk), displayToOklab(uPortraitPaper), luminance(under))
    );
    vec3 canvas = mix(uPortraitPaper, mix(underPlain, under, uPortraitColour), 0.8);
    for (int coat = 0; coat < 2; coat++) {
      // The second coat is shifted half a cell so its dabs fall between
      // those of the first.
      vec2 shift = vec2(float(coat)) * 0.5;
      vec2 home = floor(pixel / cell - shift);
      // The dab that ends up on top at this pixel, and how much it covers.
      float topOrder = -1.0;
      float topCover = 0.0;
      vec3 topPaint = canvas;
      for (int row = -1; row <= 1; row++) {
        for (int column = -1; column <= 1; column++) {
          // One neighbouring cell, and numbers that are random but fixed
          // for it: where its dab sits, and when it was painted.
          vec2 cellPlace = home + vec2(column, row);
          vec2 key = cellPlace + vec2(float(coat) * 71.0, float(uPortraitSeed));
          vec2 jitter = vec2(hash(key), hash(key + 19.0)) - 0.5;
          float order = hash(key + 43.0);
          // The dab's middle, in pixels: up to 0.35 of a cell off centre.
          vec2 centre = (cellPlace + shift + 0.5 + jitter * 0.7) * cell;
          // The portrait under the dab.
          vec3 sitter = sitterColour(centre / uResolution);
          float tone = luminance(sitter);
          // Dark dabs are large and overlap; light ones are small and
          // leave canvas between them. The first coat is the bolder.
          float radius = cell * mix(0.72, 0.34, tone) * (coat == 0 ? 1.0 : 0.8);
          // How much of this pixel the dab covers, with a soft pixel edge.
          float cover = smoothstep(radius + 0.75, radius - 0.75, distance(pixel, centre));
          // Keep the dab painted last among those that reach this pixel.
          if (cover > 0.0 && order > topOrder) {
            topOrder = order;
            topCover = cover;
            // The paint: the portrait's own colour, or with Colour down,
            // a mix of ink and paper of the same tone. Blended in OKLab.
            vec3 plain = oklabToDisplay(
              mix(displayToOklab(uPortraitInk), displayToOklab(uPortraitPaper), tone)
            );
            vec3 paint = displayToOklab(mix(plain, sitter, uPortraitColour));
            // No two dabs are mixed alike: nudge the lightness and, with
            // Colour up, the hue of each a little.
            paint.x += (hash(key + 61.0) - 0.5) * 0.06;
            paint.yz += (vec2(hash(key + 83.0), hash(key + 97.0)) - 0.5) * 0.05 * uPortraitColour;
            topPaint = oklabToDisplay(paint);
          }
        }
      }
      // Lay the winning dab over what was there.
      canvas = mix(canvas, topPaint, topCover);
    }
    // The canvas is the finished colour; no ink goes over it.
    ground = canvas;
  }

  // Print: ink over the ground, blended as light so a half-covered pixel
  // at a dot's edge is the right brightness.
  vec3 color = toDisplay(mix(toLinear(ground), toLinear(ink), inked));

  // Write the result, fully opaque.
  fragColor = vec4(color, 1.0);
}
