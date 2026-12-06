/**
 * @name Impossible Space
 * @what Calm architecture that cannot exist. A small plaster pavilion whose
 *       doorway opens onto a hall far larger than the pavilion itself, with
 *       input A hung on its back wall and the same pavilion standing inside,
 *       room within room; or Penrose's impossible triangle, which closes
 *       only from the one view the camera rests at, while its shadow on the
 *       wall shows the truth.
 * @how  Both scenes are signed distance fields, ray-marched under one soft
 *       key light with soft shadows and ambient occlusion. The doorway is a
 *       portal: when a ray crosses its plane inside the opening, its
 *       position is mapped into the hall by an affine change of
 *       coordinates (shift the doorway to the hall's door, scale by the
 *       inside scale), and the march goes on in the hall's own frame,
 *       distances counted back in outside units. The hall holds the same
 *       pavilion at the same place in its frame, so the map repeats for
 *       each room within. The triangle is three square beams along x, y
 *       and z, an open path from (0,0,0) to (L,L,L); seen orthographically
 *       along (1,1,1) the two ends project onto the same corner, so the
 *       path looks closed. Turning the view a little opens it.
 * @interview The doorway is a portal in a ray marcher: a ray that crosses
 *            it is moved into a larger coordinate frame and marched on, so
 *            the room inside is bigger than the building, and the Penrose
 *            triangle is a real open 3D path that only closes along one
 *            orthographic line of sight.
 */

#include "noise.glsl"
#include "color.glsl"

// Which impossible thing stands in the frame.
uniform int uImpossibleScene; // @ui label="Scene" group="Space" options="Larger inside,Impossible triangle" default=0

// How many times larger the hall is than the pavilion that holds it.
uniform float uImpossibleScale; // @ui label="Inside scale" group="Space" min=2.5 max=8 step=0.1 default=5

// How many rooms open one inside another before the last doorway is dark.
uniform int uImpossibleRooms; // @ui label="Rooms within" group="Space" min=1 max=4 default=2

// How much of input A hangs on the hall's back wall. 0 leaves bare plaster.
uniform float uImpossiblePicture; // @ui label="Picture" group="Space" min=0 max=1 step=0.01 default=1

// How far the view sways slowly around its resting place.
uniform float uImpossibleSway; // @ui label="Sway" group="View" min=0 max=1 step=0.01 default=0.3

// How slowly it sways, in seconds for one swing.
uniform float uImpossiblePeriod; // @ui label="Period" group="View" min=8 max=120 step=1 default=40

// How far the pointer turns the view. 0 ignores it.
uniform float uImpossiblePointer; // @ui label="Pointer" group="View" min=0 max=1 step=0.01 default=0.5

// The colour of the stone or plaster.
uniform vec3 uImpossibleStone; // @ui label="Stone" group="Look" default=#ddd6ca

// The colour of the ground, the walls behind and the air.
uniform vec3 uImpossibleGround; // @ui label="Ground" group="Look" default=#c2bbb0

// Where the sun comes from, in degrees around the scene.
uniform float uImpossibleSun; // @ui label="Sun" group="Look" min=-60 max=60 step=1 default=25

// How strong the faint mottling of the plaster is.
uniform float uImpossibleMottle; // @ui label="Mottle" group="Look" min=0 max=1 step=0.01 default=0.4

// Moves the plaster's mottling to another random pattern.
uniform int uImpossibleSeed; // @ui label="Seed" group="Look" min=0 max=999 default=7

// The most steps a ray takes to find a surface, shared by every room.
uniform int uImpossibleSteps; // @ui label="Ray steps" group="Quality" min=48 max=240 default=120

#if PASS_QUALITY == 1
// High: every step the control allows and finer shadows.
const float STEP_SHARE = 1.0;
const int SHADOW_STEPS = 24;
#else
// Low: three fifths of the steps and coarser shadows.
const float STEP_SHARE = 0.6;
const int SHADOW_STEPS = 12;
#endif

// The pavilion: half its width, height and depth (it stands on y = 0).
const vec3 PAVILION_HALF = vec3(0.5, 0.42, 0.5);

// The doorway in the pavilion's front (+z) face: half its width, its height.
const vec2 DOOR = vec2(0.21, 0.62);

// The hall in its own frame, in units of the inside scale: half its width,
// its height, its depth, and how far its middle sits to the right of the
// pavilion inside it.
const vec4 HALL = vec4(1.0, 0.9, 1.7, 0.35);

// How far in front of the inner pavilion the hall's doorway wall stands,
// in units of the inside scale.
const float HALL_FRONT = 0.75;

// The plaque that carries the picture on the hall's back wall, in units
// of the inside scale: across to its middle, up to its middle, and half its
// height (its width follows the frame's shape).
const vec3 PLAQUE = vec3(0.0, 0.4, 0.17);

// The impossible triangle: each beam's length, and its square thickness.
const float BEAM_LENGTH = 2.0;
const float BEAM_WIDTH = 0.36;

// A full turn.
const float TAU = 6.2831853;

// Distance to a box with half sizes "size" around the origin.
float box(vec3 point, vec3 size) {
  // How far outside each pair of faces the point is (negative inside).
  vec3 outside = abs(point) - size;
  // Outside: the length of the positive part; inside: the nearest face.
  return length(max(outside, 0.0)) + min(max(outside.x, max(outside.y, outside.z)), 0.0);
}

// The doorway's middle at the threshold, in the hall's frame.
vec3 hallDoor() {
  // To the right of the inner pavilion by the hall's offset, at its front.
  return vec3(HALL.w, 0.0, HALL_FRONT) * uImpossibleScale;
}

// Move a point from a room's frame through the pavilion's doorway into the
// next room's frame: shift the doorway to the origin, scale, then shift to
// the hall's doorway.
vec3 throughDoor(vec3 point) {
  return (point - vec3(0.0, 0.0, PAVILION_HALF.z)) * uImpossibleScale + hallDoor();
}

// The pavilion: a block with a thin cornice and a doorway cut into its
// front. The doorway is a shallow recess; a ray that reaches its plane in
// the opening is sent on into the next room before it can touch the back.
float pavilion(vec3 point) {
  // The block, standing on the ground.
  float block = box(point - vec3(0.0, PAVILION_HALF.y, 0.0), PAVILION_HALF);
  // A cornice slab a little wider than the block, at its top.
  float cornice = box(point - vec3(0.0, 2.0 * PAVILION_HALF.y + 0.03, 0.0), PAVILION_HALF * vec3(1.06, 0.0, 1.06) + vec3(0.0, 0.03, 0.0)) - 0.005;
  // The recess of the doorway: as deep as a fifth of the block.
  float doorway = box(point - vec3(0.0, 0.5 * DOOR.y, PAVILION_HALF.z), vec3(DOOR.x, 0.5 * DOOR.y, 0.2));
  // Block and cornice together, less the doorway.
  return max(min(block, cornice), -doorway);
}

// The hall around a point of its frame: room left inside its walls, its
// columns and the plaque that holds the picture. Positive is open air.
float hall(vec3 point) {
  // The hall's size in this frame.
  float scale = uImpossibleScale;
  // The middle of the open interior.
  vec3 middle = vec3(HALL.w, 0.5 * HALL.y, HALL_FRONT - HALL.z * 0.5) * scale;
  // The air inside the walls is the inside of a box, turned out.
  float air = -box(point - middle, vec3(HALL.x, 0.5 * HALL.y, 0.5 * HALL.z) * scale);
  // The doorway through the front wall, where the rays come in.
  float doorway = box(point - hallDoor() - vec3(0.0, 0.5 * DOOR.y * scale, 0.0), vec3(DOOR.x, 0.5 * DOOR.y, 0.3) * scale);
  // A long opening down the middle of the ceiling, the skylight.
  float skylight = box(point - vec3(middle.x, HALL.y * scale, middle.z), vec3(0.24, 0.3, 0.42 * HALL.z) * scale);
  // Open air is inside the walls, in the doorway or in the skylight.
  float open = max(max(air, -doorway), -skylight);
  // Beams across the skylight, one every 0.21 of the scale, which throw
  // stripes of shadow on the floor.
  vec3 across = point - vec3(middle.x, HALL.y * scale - 0.035 * scale, middle.z);
  across.z -= 0.21 * scale * clamp(floor(across.z / (0.21 * scale) + 0.5), -3.0, 3.0);
  float beam = box(across, vec3(0.26, 0.035, 0.025) * scale);
  open = min(open, beam);
  // Two rows of columns along the hall, four in each, by repeating one.
  vec3 local = point - vec3(middle.x, 0.0, HALL_FRONT * scale);
  // Mirror the two rows onto one, then find the nearest column in it.
  local.x = abs(local.x) - 0.76 * scale;
  float row = clamp(floor(-local.z / (0.42 * scale) - 0.62 + 0.5), 0.0, 3.0);
  local.z += (row + 0.62) * 0.42 * scale;
  // A round shaft with a square base, from floor to ceiling.
  float shaft = length(local.xz) - 0.035 * scale;
  float base = box(local - vec3(0.0, 0.03 * scale, 0.0), vec3(0.07, 0.03, 0.07) * scale);
  float column = min(shaft, base);
  // The plaque on the back wall, a thin slab standing out of it.
  float plaque = box(point - vec3(PLAQUE.x, PLAQUE.y, HALL_FRONT - HALL.z) * scale, vec3(PLAQUE.z * uResolution.x / uResolution.y, PLAQUE.z, 0.012) * scale);
  // With no picture there is no plaque either.
  plaque = uImpossiblePicture > 0.001 ? plaque : 1e3;
  // Open air is distance to the walls; with the columns and the plaque it
  // is the distance to the nearest solid.
  return min(min(open, column), plaque);
}

// The first room is open ground; every room within is a hall. Each holds
// the pavilion at its origin.
float room(vec3 point, int level) {
  // The pavilion stands in every room.
  float solid = pavilion(point);
  if (level == 0) {
    // Outside: the pavilion on open ground.
    return min(solid, point.y);
  }
  // Inside: the pavilion and the hall around it. The hall's distance is
  // already distance to its nearest solid part.
  return min(solid, hall(point));
}

// The impossible triangle: three square beams, an open path from the
// origin along x, then y, then z, centred on the origin.
float triangle(vec3 point) {
  // Move so the middle of the three corners is at the origin, which puts
  // the triangle in the middle of the resting view.
  vec3 local = point + vec3((2.0 * BEAM_LENGTH - 0.5 * BEAM_WIDTH) / 3.0, (BEAM_LENGTH + 0.5 * BEAM_WIDTH) / 3.0, 0.5 * BEAM_WIDTH);
  // Half the beam's thickness, and the middle of its long side.
  float halfWidth = 0.5 * BEAM_WIDTH;
  float along = 0.5 * BEAM_LENGTH;
  // Along x, from the start corner.
  float first = box(local - vec3(along, halfWidth, halfWidth), vec3(along, halfWidth, halfWidth));
  // Up y, from the far end of the first.
  float second = box(local - vec3(BEAM_LENGTH - halfWidth, along, halfWidth), vec3(halfWidth, along, halfWidth));
  // Out along z, from the top of the second, to (L, L, L).
  float third = box(local - vec3(BEAM_LENGTH - halfWidth, BEAM_LENGTH - halfWidth, along), vec3(halfWidth, halfWidth, along));
  // The three together, edges eased a little.
  return min(first, min(second, third)) - 0.004;
}

// The plane of the wall behind the triangle: it faces the resting view
// along (1, 1, 1), 1.8 units behind the middle.
float backWall(vec3 point) {
  return dot(point, normalize(vec3(1.0))) + 1.8;
}

// The whole scene at a point, in the room of the given level.
float scene(vec3 point, int level) {
  if (uImpossibleScene == 1) {
    // The triangle in front of its wall.
    return min(triangle(point), backWall(point));
  }
  return room(point, level);
}

// Soft shadow toward the light, inside one room: march toward the light
// and keep the narrowest gap passed relative to the way travelled.
float softShadow(vec3 start, vec3 toward, int level, float size) {
  float lit = 1.0;
  // Start a short way out.
  float travelled = 0.02 * size;
  for (int index = 0; index < SHADOW_STEPS; index++) {
    // Where the probe is now.
    vec3 probe = start + toward * travelled;
    // Out through the hall's skylight, or above the pavilion: lit.
    if (uImpossibleScene == 0 && probe.y > (level == 0 ? 1.0 : HALL.y * uImpossibleScale + 0.05)) {
      break;
    }
    // How close the scene passes here.
    float gap = scene(probe, level);
    // 14 sets the softness: a narrow gap far away gives a soft edge.
    lit = min(lit, 14.0 * gap / travelled);
    // Step on, never too little and never too far.
    travelled += clamp(gap, 0.02 * size, 0.4 * size);
    // Fully dark, or far enough: stop.
    if (lit < 0.01 || travelled > 6.0 * size) {
      break;
    }
  }
  return clamp(lit, 0.0, 1.0);
}

// Ambient occlusion from five short probes along the normal.
float occlusion(vec3 point, vec3 normal, int level, float size) {
  float shut = 0.0;
  for (int index = 1; index <= 5; index++) {
    // Probe further each time.
    float reach = 0.05 * size * float(index);
    // How much less room there is than the reach, nearer probes counting
    // more.
    shut += (reach - scene(point + normal * reach, level)) / (size * float(index));
  }
  return clamp(1.0 - 1.8 * shut, 0.0, 1.0);
}

// The plaster's faint mottling, painted on the face the normal points out
// of, moved by the seed.
float mottle(vec3 point, vec3 normal) {
  // The two coordinates that run across the face.
  vec3 facing = abs(normal);
  vec2 across = facing.x > max(facing.y, facing.z) ? point.yz : (facing.y > facing.z ? point.xz : point.xy);
  // Large soft patches, 0 to 1, about 0.5 on average.
  float patches = fbm(across * 3.0 + float(uImpossibleSeed) * 13.7);
  return 1.0 + (patches - 0.5) * 0.25 * uImpossibleMottle;
}

void main() {
  // Width over height, and this pixel on the camera's film.
  float aspect = uResolution.x / uResolution.y;
  vec2 film = (vUv - 0.5) * 2.0 * vec2(aspect, 1.0) / min(aspect, 1.0);

  // The slow sway: a sine cubed, so it rests near the middle for long
  // stretches and only swings out now and then.
  float swing = sin(uTime * TAU / uImpossiblePeriod);
  float sway = uImpossibleSway * swing * swing * swing;
  // The pointer's turn, nothing while it rests at the centre.
  vec2 pointer = (uMouse - 0.5) * uImpossiblePointer;

  // The light: high, turned about the scene by the sun control.
  float sunAngle = radians(uImpossibleSun);
  vec3 toLight = normalize(vec3(sin(sunAngle) * 0.55, 0.8, cos(sunAngle) * 0.55));

  // The camera, its ray, and whether it is orthographic.
  vec3 origin;
  vec3 ray;
  if (uImpossibleScene == 1) {
    // The triangle: an orthographic view along (1, 1, 1), turned a little
    // by the sway and the pointer.
    float yaw = TAU / 8.0 + sway * 0.35 + pointer.x * 0.8;
    float rise = asin(1.0 / sqrt(3.0)) + pointer.y * 0.5;
    vec3 backward = vec3(sin(yaw) * cos(rise), sin(rise), cos(yaw) * cos(rise));
    // Up on screen is the projected z axis turned so one beam lies level.
    vec3 right = normalize(cross(vec3(0.0, 1.0, 0.0), -backward));
    vec3 up = cross(-backward, right);
    // Turn the film by a twelfth of a turn so the triangle sits on a side.
    float roll = TAU / 12.0;
    vec3 turnedRight = right * cos(roll) + up * sin(roll);
    vec3 turnedUp = up * cos(roll) - right * sin(roll);
    // Every ray runs parallel, starting on a film 10 units back.
    origin = backward * 10.0 + (turnedRight * film.x + turnedUp * film.y) * 1.7;
    ray = -backward;
    // The wall faces the light a little from the side, so shadows fall on it.
    // The light comes from near the view, tipped upward across the wall
    // (turned by the sun control), so each of the three faces takes its
    // own tone and the shadow falls close below.
    vec3 toward = normalize(vec3(1.0));
    vec3 tip = normalize(vec3(-0.3, 1.0, -0.7));
    tip = tip * cos(sunAngle) + cross(toward, tip) * sin(sunAngle);
    toLight = normalize(toward + 0.5 * tip);
  } else {
    // The pavilion: a perspective view from in front and to the right.
    float yaw = 0.32 + sway * 0.45 + pointer.x * 0.9;
    float rise = 0.1 + pointer.y * 0.25;
    vec3 target = vec3(0.0, 0.42, 0.0);
    origin = target + 2.3 * vec3(sin(yaw) * cos(rise), sin(rise), cos(yaw) * cos(rise));
    vec3 forward = normalize(target - origin);
    vec3 right = normalize(cross(vec3(0.0, 1.0, 0.0), forward));
    vec3 up = cross(forward, right);
    // 2.2 is the lens, a slightly long one.
    ray = normalize(forward * 2.2 + right * film.x + up * film.y);
  }

  // March: step by the distance to the nearest surface. In the pavilion
  // scene a ray that crosses the doorway is moved into the next room.
  vec3 point = origin;
  // The room the ray is in, and how many times larger its units are than
  // outside ones.
  int level = 0;
  float unit = 1.0;
  // How far the ray has gone, in outside units.
  float travelled = 0.0;
  bool hit = false;
  int limit = int(float(uImpossibleSteps) * STEP_SHARE);
  for (int index = 0; index < 240; index++) {
    // Stop at the step limit.
    if (index >= limit) {
      break;
    }
    // The distance to the nearest surface, in this room's units.
    float gap = scene(point, level);
    // Close enough for this pixel's size there: a hit.
    if (gap < 0.0007 * max(travelled, 0.5) * unit) {
      hit = true;
      break;
    }
    // The doorway: if the ray will cross its plane, heading in, before the
    // step ends, and crosses inside the opening, carry it into the next
    // room, unless this is the last room.
    float toDoor = ray.z < 0.0 ? (point.z - PAVILION_HALF.z) / -ray.z : -1.0;
    if (uImpossibleScene == 0 && level < uImpossibleRooms && toDoor >= 0.0 && toDoor <= gap) {
      // Where it crosses the threshold.
      vec3 threshold = point + ray * toDoor;
      if (abs(threshold.x) < DOOR.x && threshold.y > 0.0 && threshold.y < DOOR.y) {
        // Into the next room, just past the doorway.
        point = throughDoor(threshold) + ray * 0.001;
        travelled += toDoor / unit;
        level += 1;
        unit *= uImpossibleScale;
        continue;
      }
    }
    // Step on.
    point += ray * gap;
    travelled += gap / unit;
    // Gone far into the air: a miss.
    if (travelled > 40.0) {
      break;
    }
  }

  // Outside, a ray that ran out of steps while skimming the ground is
  // carried straight down its line to the ground.
  if (!hit && uImpossibleScene == 0 && level == 0 && ray.y < 0.0) {
    point += ray * (-point.y / ray.y);
    travelled = length(point - origin);
    hit = true;
  }

  // The ground's colour and the air.
  vec3 ground = toLinear(uImpossibleGround);
  vec3 stone = toLinear(uImpossibleStone);
  // The air: the ground's colour, a touch lighter toward the top.
  vec3 light = ground * (1.0 + 0.12 * ray.y);

  if (hit) {
    // The normal from the scene's slope, by a tetrahedron of four samples
    // a pixel or so apart.
    vec2 tiny = vec2(1.0, -1.0) * 0.0008 * max(travelled, 0.5) * unit;
    vec3 normal = normalize(
      tiny.xyy * scene(point + tiny.xyy, level) +
      tiny.yyx * scene(point + tiny.yyx, level) +
      tiny.yxy * scene(point + tiny.yxy, level) +
      tiny.xxx * scene(point + tiny.xxx, level)
    );
    // The size of things in this room: the pavilion outside, the hall
    // within. Shadows and occlusion reach by it.
    float size = level == 0 ? 1.0 : 0.5 * uImpossibleScale;
    // Lift off the surface before looking at the light and the sky.
    vec3 lifted = point + normal * 0.004 * size;
    // The key light, shadowed.
    float key = max(dot(normal, toLight), 0.0) * softShadow(lifted, toLight, level, size);
    // Sky from above and light bounced from the ground, both shut out by
    // nearby surfaces.
    float sky = 0.5 + 0.5 * normal.y;
    float bounce = 0.5 - 0.5 * normal.y;
    // Occlusion reaches by the pavilion's size in every room, so the small
    // pavilion inside is not swallowed by it.
    float ambient = occlusion(lifted, normal, level, 1.0);

    // What the surface is made of: stone for the building, the ground's
    // colour for the ground and the wall behind.
    vec3 albedo = stone;
    bool plain = uImpossibleScene == 1 ? triangle(point) > backWall(point) : (level == 0 && point.y < pavilion(point));
    if (plain) {
      albedo = ground;
    }
    // The picture on the hall's back wall: input A on the plaque's face.
    if (uImpossibleScene == 0 && level > 0 && normal.z > 0.9) {
      // Where on the plaque this is, 0 to 1 across and up.
      float scale = uImpossibleScale;
      vec2 onPlaque = (point.xy - PLAQUE.xy * scale) / (vec2(aspect, 1.0) * 2.0 * PLAQUE.z * scale) + 0.5;
      // Only on the plaque's own face, which stands proud of the wall.
      bool onFace = all(greaterThan(onPlaque, vec2(0.0))) && all(lessThan(onPlaque, vec2(1.0))) && abs(point.z - (HALL_FRONT - HALL.z + 0.012) * scale) < 0.004 * scale;
      if (onFace) {
        albedo = mix(albedo, toLinear(texture(uInput, onPlaque).rgb), uImpossiblePicture);
      }
    }
    // The plaster's mottling, fading out where a pixel covers more than
    // its finest detail, so far ground does not shimmer.
    float footprint = 0.0008 * max(travelled, 0.5) * unit / size;
    albedo *= mix(1.0, mottle(point / size, normal), 1.0 / (1.0 + footprint * footprint * 40000.0));

    // Inside a hall the sky is shut out, so ambient light is lower.
    // Inside a hall the sky is partly shut out, but the sunlit floor
    // bounces a warm fill everywhere.
    float open = level == 0 ? 1.0 : 0.75;
    float fill = level == 0 ? 0.0 : 0.1;
    light = albedo * (1.2 * key * vec3(1.0, 0.97, 0.92) + ambient * (open * (0.32 * sky * vec3(0.95, 0.97, 1.0) + 0.1 * bounce) + fill * vec3(1.0, 0.95, 0.88)));
    // The far ground fades into the air, so the horizon is soft.
    if (uImpossibleScene == 0 && level == 0) {
      light = mix(light, ground * (1.0 + 0.12 * ray.y), 1.0 - exp(-travelled * 0.05));
    }
  }

  // A soft roll-off so the brightest stone never clips flat.
  light = light / (1.0 + 0.15 * light);

  // Back to display values, dithered against banding.
  fragColor = vec4(dither(toDisplay(light), gl_FragCoord.xy), 1.0);
}
