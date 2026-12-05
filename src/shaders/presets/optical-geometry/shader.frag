/**
 * @name Optical Geometry
 * @what Makes a studio still life of glass and chrome solids that hover
 *       over a dark polished floor, lit by one soft box and one thin strip
 *       light, with coloured fringes where the glass bends the light.
 * @how  For each pixel a ray leaves the camera and walks forward by the
 *       distance to the nearest solid until it touches one. On glass the
 *       ray splits: one part bounces off, the other bends in, crosses the
 *       solid and bends out again, a little differently for red, green and
 *       blue. Whatever those rays reach, the lights, the walls or the
 *       floor, becomes the pixel's colour. The floor carries a soft shadow,
 *       a mirror image of the solids and the light the glass focuses.
 * @interview Sphere tracing a signed distance field, with Snell's law at
 *            both faces of the glass, a different refractive index per
 *            colour channel on the way out for dispersion, Schlick's
 *            Fresnel term to split reflection from refraction, and
 *            Beer-Lambert absorption along the path inside.
 */

#include "noise.glsl"
#include "color.glsl"

// Which solid to show. Mixed lets the seed pick a shape for each one.
uniform int uOpticalShape; // @ui label="Shape" group="Form" options="Mixed,Sphere,Cube,Prism,Octahedron,Ring" default=0

// How many solids stand in the frame: one large one alone, or a large one
// with up to three smaller ones around it.
uniform int uOpticalSolids; // @ui label="Solids" group="Form" min=1 max=4 default=3

// Chooses a different arrangement: which shape goes where, how each one is
// tilted, and which are chrome.
uniform int uOpticalSeed; // @ui label="Seed" group="Form" min=0 max=999 default=18

// How fast the solids turn and bob. 0 holds them still.
uniform float uOpticalSpeed; // @ui label="Speed" group="Motion" min=0 max=2 step=0.01 default=0.4

// How fast the camera circles the solids, in degrees a second. 0 holds it
// still, and negative values circle the other way.
uniform float uOpticalOrbitSpeed; // @ui label="Orbit" group="Motion" min=-30 max=30 step=0.5 default=4

// How far the pointer swings the camera once it leaves the centre of the
// frame. 0 ignores the pointer.
uniform float uOpticalPointer; // @ui label="Pointer" group="Motion" min=0 max=1 step=0.01 default=0.5

// The glass's refractive index: how much it slows and bends light. Water is
// 1.33, window glass 1.5, diamond 2.4.
uniform float uOpticalIndex; // @ui label="Index" group="Light" min=1.05 max=2.4 step=0.01 default=1.5

// How differently the glass bends red, green and blue, which is what
// splits white light into coloured fringes. 0 bends them all alike.
uniform float uOpticalDispersion; // @ui label="Dispersion" group="Light" min=0 max=1 step=0.01 default=0.45

// The share of the solids that are chrome instead of glass. 0 is all
// glass, 1 is all chrome.
uniform float uOpticalChrome; // @ui label="Chrome" group="Light" min=0 max=1 step=0.01 default=0.3

// How strongly the floor is ruled with fine lines, like the top of an
// optical bench. The glass bends them and splits them into colours, and
// the chrome mirrors them. 0 leaves the floor plain.
uniform float uOpticalLines; // @ui label="Floor lines" group="Light" min=0 max=1 step=0.01 default=0.5

// The colour of the glass. Thick glass shows more of it than thin glass.
uniform vec3 uOpticalGlassColor; // @ui label="Glass" group="Colour" default=#e4f1ee

// The colour of the soft box and the strip light.
uniform vec3 uOpticalLightColor; // @ui label="Lamp" group="Colour" default=#fff3e2

// The colour of the floor and the studio walls.
uniform vec3 uOpticalBackdrop; // @ui label="Backdrop" group="Colour" default=#0c0d10

// How far the camera stands from the solids.
uniform float uOpticalDistance; // @ui label="Distance" group="View" min=3 max=9 step=0.05 default=4.8

// The most steps a ray may take to find a solid. More steps keep glancing
// edges clean and cost more.
uniform int uOpticalSteps; // @ui label="Ray steps" group="Quality" min=24 max=160 default=64

// The most solids the scene can hold.
const int SOLID_LIMIT = 4;

// A distance further than anything in the scene.
const float FAR = 60.0;

// How far the smaller solids stand from the large one in the middle.
const float RING_RADIUS = 1.5;

// Where the soft box stands around the solids and how high above the
// floor, as angles in radians (about 40 and 55 degrees), and how high the
// strip light stands (about 35 degrees). At that height a glass ball
// shows the strip as thin arcs near its rim.
const float LAMP_TURN = 0.7;
const float LAMP_HEIGHT = 0.96;
const float STRIP_HEIGHT = 0.6;

// The measurements of the five shapes, as shares of a solid's size: the
// sphere's radius, half the cube's width and how far its edges are
// rounded, the distance from the middle of the prism's triangle to each
// side and half the prism's length, the octahedron's reach along each
// axis, and the radius of the ring and of its tube. Each shape fits
// inside a ball of radius 1.
const float SPHERE_RADIUS = 0.72;
const float CUBE_HALF = 0.52;
const float CUBE_ROUNDING = 0.035;
const float PRISM_INSET = 0.37;
const float PRISM_HALF_LENGTH = 0.62;
const float OCTAHEDRON_REACH = 0.95;
const float RING_RADIUS_SHARE = 0.68;
const float RING_TUBE = 0.26;

// The cosine and sine of 30 degrees, the tilt of the prism's two sloping
// sides.
const vec2 PRISM_SLOPE = vec2(0.866025, 0.5);

// The distance between the lines ruled on the floor, and half the width
// of one line.
const float LINE_SPACING = 0.5;
const float LINE_HALF_WIDTH = 0.004;

// How bright the soft box, the strip light and the fill light are, next
// to a white wall at 1. Lights are many times brighter than anything they
// light.
const float LAMP_POWER = 4.0;
const float STRIP_POWER = 4.0;
const float FILL_POWER = 0.5;

// How many steps a ray takes to find the far face of a solid, toward the
// lamp from the floor, and to find a solid in a reflection, and how many
// stretches of glass a ray may cross before it has to leave. Low quality
// takes fewer of each, which rounds off the finest detail in shadows and
// reflections and leaves out the second bounce inside the glass.
#if PASS_QUALITY == 1
const int INSIDE_STEPS = 12;
const int SHADOW_STEPS = 20;
const int MIRROR_STEPS = 28;
const int INSIDE_STRETCHES = 3;
#else
const int INSIDE_STEPS = 8;
const int SHADOW_STEPS = 12;
const int INSIDE_STRETCHES = 2;
#endif

// The furthest a solid can be from a ray toward the lamp and still soften
// the shadow it casts.
const float SHADOW_REACH = 0.6;

// The solids. main() fills these in once per pixel, and the functions
// below read them: where each one's middle is, how big it is, how it is
// turned, which shape it is, and whether it is chrome.
vec3 solidCentre[SOLID_LIMIT];
float solidSize[SOLID_LIMIT];
mat3 solidTurn[SOLID_LIMIT];
int solidShape[SOLID_LIMIT];
bool solidChrome[SOLID_LIMIT];

// How many of them are in use.
int solidCount;

// A ball that holds every solid: its middle and its radius. A ray that
// misses the ball misses every solid, so it need not take any steps.
vec3 clusterCentre;
float clusterRadius;

// The direction toward the soft box, and the two directions that run
// across and along its face. The same three for the strip light and for
// the fill light.
vec3 lampDirection;
vec3 lampAcross;
vec3 lampAlong;
vec3 stripDirection;
vec3 stripAcross;
vec3 stripAlong;
vec3 fillDirection;
vec3 fillAcross;
vec3 fillAlong;

// The colours the controls give, as amounts of light.
vec3 lampColor;
vec3 backdropColor;
vec3 glassColor;

// The refractive index for red, green and blue.
vec3 channelIndex;

// Where the camera is, and how wide one pixel grows with each unit of
// distance from it.
vec3 eye;
float pixelAngle;

// How much of the soft box and the strip light a solid may show: 1
// everywhere except on the rounded edges of a cube, where solidLight()
// lowers it. See there for why.
float lampShare = 1.0;

// A turn by `angle` radians around `axis`, as a matrix (Rodrigues'
// formula). The axis must be one unit long.
mat3 turnAround(vec3 axis, float angle) {
  // The sine and cosine of the angle, and what is left of 1 after the
  // cosine, which appear in every entry.
  float sine = sin(angle);
  float cosine = cos(angle);
  float rest = 1.0 - cosine;
  // Each column is where one of the three axes ends up after the turn.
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

// The distance from a point to the surface of one solid: positive outside
// it, negative inside. Every shape fits inside a ball as wide as the
// solid's size, so the ball can stand in for it from far away.
float solidDistance(int index, vec3 point) {
  // The solid's size, which every measurement below is a share of.
  float size = solidSize[index];
  // The point as the solid sees it: measured from its middle and turned
  // the opposite way to the solid.
  vec3 local = solidTurn[index] * (point - solidCentre[index]);
  // Which shape this solid is.
  int shape = solidShape[index];

  // A sphere: the distance to the middle, less the radius.
  if (shape == 0) {
    return length(local) - SPHERE_RADIUS * size;
  }

  // A cube with slightly rounded edges.
  if (shape == 1) {
    // How far the point is past each pair of faces. Negative is inside.
    vec3 past = abs(local) - CUBE_HALF * size;
    // Outside, the distance to the nearest face, edge or corner. Inside,
    // the distance to the nearest face, as a negative number. Taking a
    // little more off rounds the edges.
    return length(max(past, 0.0)) + min(max(past.x, max(past.y, past.z)), 0.0) - CUBE_ROUNDING * size;
  }

  // A prism: a triangle with three equal sides, drawn out into a bar.
  if (shape == 2) {
    // How far the point is past the nearer sloping side or the flat base,
    // whichever is further.
    float pastSides = max(abs(local.x) * PRISM_SLOPE.x + local.y * PRISM_SLOPE.y, -local.y) - PRISM_INSET * size;
    // How far the point is past either end of the bar.
    float pastEnds = abs(local.z) - PRISM_HALF_LENGTH * size;
    // The solid is where the point is inside both.
    return max(pastSides, pastEnds);
  }

  // An octahedron: two pyramids base to base. Its faces are the places
  // where the three distances from the middle add up to one number. 0.577
  // (1 over the square root of 3) turns that sum into a true distance.
  if (shape == 3) {
    return (abs(local.x) + abs(local.y) + abs(local.z) - OCTAHEDRON_REACH * size) * 0.57735;
  }

  // A ring. First the distance to the circle that runs through the middle
  // of its tube, then less the tube's thickness.
  vec2 fromCircle = vec2(length(local.xz) - RING_RADIUS_SHARE * size, local.y);
  return length(fromCircle) - RING_TUBE * size;
}

// The distance from a point to the nearest solid, and which solid that is.
// A solid further away than `nearEnough` is not measured exactly: the
// distance to the ball that holds it is given instead, which is never more
// than the true distance and so is safe to step by.
float sceneDistance(vec3 point, float nearEnough, out int which) {
  // The nearest found so far. Starts further than anything.
  float nearest = FAR;
  // Solid 0 until a nearer one is found.
  which = 0;
  for (int index = 0; index < SOLID_LIMIT; index++) {
    // Stop at the last solid in use.
    if (index >= solidCount) {
      break;
    }
    // The distance to the ball that holds this solid. The solid itself can
    // only be further away than its ball.
    float toBall = length(point - solidCentre[index]) - solidSize[index];
    // A ball further away than the nearest solid so far cannot win.
    if (toBall > nearest) {
      continue;
    }
    // Far from the ball, its distance is a safe stand-in and saves working
    // out the shape. Close to it, measure the shape itself.
    float gap = toBall > nearEnough ? toBall : solidDistance(index, point);
    // Keep the nearest.
    if (gap < nearest) {
      nearest = gap;
      which = index;
    }
  }
  return nearest;
}

// 1 for a positive number and -1 for a negative one, per axis. Unlike
// sign(), never 0, so a point exactly on an axis still gets a side.
vec3 sideOf(vec3 value) {
  return step(0.0, value) * 2.0 - 1.0;
}

// Which way one solid's surface faces at a point on or just off it. Each
// shape's answer is worked out from its geometry instead of by comparing
// nearby distances, because that comparison blends the two faces at every
// sharp edge into a sliver that catches the lamps in one pixel and misses
// them in the next, and the edges sparkle.
vec3 solidNormal(int index, vec3 point) {
  // The solid's size, the point as the solid sees it, and its shape.
  float size = solidSize[index];
  vec3 local = solidTurn[index] * (point - solidCentre[index]);
  int shape = solidShape[index];
  // The answer in the solid's own frame.
  vec3 facing;

  if (shape == 0) {
    // A sphere faces straight out from its middle.
    facing = local;
  } else if (shape == 1) {
    // The cube's rounded edges are narrow, and from far away narrower
    // than a pixel, where they would sparkle. So the turn from one face to
    // the next is spread over at least three pixels: this is how much
    // wider than the true rounding that is, at this distance.
    float widened = max(1.5 * pixelAngle * length(point - eye) - CUBE_ROUNDING * size, 0.0);
    // A cube: how far the point is past each pair of faces. On a face
    // only one of these is above zero, and the cube faces that way. On a
    // rounded edge or corner two or three are, and it faces between.
    vec3 past = max(abs(local) - (CUBE_HALF * size - widened), 0.0);
    // The tiny amount added keeps the direction defined if all three are
    // zero.
    facing = sideOf(local) * (past + 0.00001);
  } else if (shape == 2) {
    // A prism: how far the point is past the nearer sloping side, the
    // base, and the nearer end. The face it is furthest past is the one
    // it lies on.
    float pastSlope = abs(local.x) * PRISM_SLOPE.x + local.y * PRISM_SLOPE.y - PRISM_INSET * size;
    float pastBase = -local.y - PRISM_INSET * size;
    float pastEnd = abs(local.z) - PRISM_HALF_LENGTH * size;
    if (pastEnd > max(pastSlope, pastBase)) {
      // An end faces along the bar.
      facing = vec3(0.0, 0.0, sideOf(local).z);
    } else if (pastSlope > pastBase) {
      // A sloping side faces out and up, to whichever side the point is.
      facing = vec3(sideOf(local).x * PRISM_SLOPE.x, PRISM_SLOPE.y, 0.0);
    } else {
      // The base faces straight down.
      facing = vec3(0.0, -1.0, 0.0);
    }
  } else if (shape == 3) {
    // An octahedron's eight faces each face the corner of a cube: the
    // one on the point's side of all three axes.
    facing = sideOf(local);
  } else {
    // A ring faces away from the nearest point of the circle that runs
    // through the middle of its tube.
    float fromAxis = max(length(local.xz), 0.0001);
    vec2 onCircle = local.xz / fromAxis * (RING_RADIUS_SHARE * size);
    facing = vec3(local.x - onCircle.x, local.y, local.z - onCircle.y);
  }

  // Back to the scene's frame. Multiplying with the vector on the left
  // undoes the solid's turn. Then make it one unit long.
  return normalize(facing * solidTurn[index]);
}

// Where a ray enters and leaves a ball, as distances along the ray. When
// the ray misses, the leaving distance comes back smaller than the
// entering one.
vec2 ballSpan(vec3 origin, vec3 direction, vec3 centre, float radius) {
  // The ray's start, measured from the ball's middle.
  vec3 offset = origin - centre;
  // How far along the ray its closest point to the middle is, negated.
  float along = dot(offset, direction);
  // The square of half the length of ray inside the ball. Negative when
  // the ray passes outside it.
  float inside = along * along - dot(offset, offset) + radius * radius;
  // A miss.
  if (inside < 0.0) {
    return vec2(1.0, -1.0);
  }
  // Half the length of ray inside the ball.
  float halfChord = sqrt(inside);
  // In and out, either side of the closest point.
  return vec2(-along - halfChord, -along + halfChord);
}

// Walks a ray forward until it touches a solid. Returns how far it went,
// or -1 if it touched nothing. `which` is the solid it touched, and
// `coverage` is how much of the pixel that solid covers: 1 on the solid,
// fading to 0 across the width of one pixel outside its outline, which is
// what smooths the outline. `pixelWidth` is how wide a pixel grows with
// each unit of distance along this ray.
float marchSolids(vec3 origin, vec3 direction, int stepLimit, float pixelWidth, out int which, out float coverage) {
  // Nothing touched yet.
  which = 0;
  coverage = 0.0;
  // Only the stretch of ray inside the ball that holds the solids matters.
  vec2 span = ballSpan(origin, direction, clusterCentre, clusterRadius);
  // Start where the ray enters the ball, or just off the surface it left
  // when it starts inside.
  float travelled = max(span.x, 0.02);
  // The ray misses the ball, or the ball is behind it.
  if (span.y < travelled) {
    return -1.0;
  }
  // The closest the ray has come to a solid, measured in pixels, where
  // along the ray that was, and which solid it was.
  float closest = 1000.0;
  float closestAt = -1.0;
  for (int index = 0; index < stepLimit; index++) {
    // The solid nearest this point and the gap to it.
    int nearestSolid;
    float gap = sceneDistance(origin + direction * travelled, 0.15, nearestSolid);
    // The same gap as a number of pixels at this distance.
    float gapInPixels = gap / (travelled * pixelWidth);
    // Remember the closest approach.
    if (gapInPixels < closest) {
      closest = gapInPixels;
      closestAt = travelled;
      which = nearestSolid;
    }
    // Within a quarter of a pixel counts as touching.
    if (gapInPixels < 0.25) {
      break;
    }
    // The gap is how far the ray can go without passing through anything.
    travelled += gap;
    // Past the far side of the ball there is nothing left to touch.
    if (travelled > span.y) {
      break;
    }
  }
  // Full cover within a quarter of a pixel, none beyond one and a quarter.
  coverage = clamp(1.25 - closest, 0.0, 1.0);
  // A ray that stayed more than a pixel clear touched nothing.
  return coverage > 0.0 ? closestAt : -1.0;
}

// The light arriving from one of the lamps: at its fullest in the middle
// of its rectangle, fading to 0 at its edges. `halfSize` is half its width and height as
// seen from the solids, and `softness` is how wide the fade is.
float lampPanel(vec3 direction, vec3 toward, vec3 across, vec3 along, vec2 halfSize, float softness) {
  // How squarely the direction points at the lamp. Negative points away.
  float facing = dot(direction, toward);
  // Directions pointing away see none of it.
  if (facing < 0.05) {
    return 0.0;
  }
  // Where on the lamp's face the direction lands.
  vec2 onFace = vec2(dot(direction, across), dot(direction, along)) / facing;
  // How far inside the rectangle's edges that is, on each axis.
  vec2 inside = 1.0 - smoothstep(halfSize - softness, halfSize + softness, abs(onFace));
  // A lamp behind a diffusing sheet is brightest in the middle and falls
  // to three quarters at its edges and half in its corners. Without that,
  // a flat mirror facing the lamp would show nothing but an even white.
  vec2 fromMiddle = min(abs(onFace) / halfSize, 1.0);
  float dome = 1.0 - 0.25 * dot(fromMiddle, fromMiddle);
  // Inside both edges, shaped by the dome.
  return inside.x * inside.y * dome;
}

// The studio's walls as seen from a direction: brightest near the floor
// line and darker toward the ceiling, like a backdrop lit from below. This
// is all the camera and the floor see of the studio. The lamps stand out
// of their view, as they would on a set.
vec3 walls(vec3 direction) {
  // A band of light along the floor line: full at the line, gone about 35
  // degrees above it.
  float band = exp(-direction.y * direction.y / 0.1);
  // The backdrop's own colour, from a third of it in the dark above to a
  // little over all of it in the band.
  return backdropColor * mix(0.3, 1.15, band);
}

// The light the studio sends a solid from a direction: the walls and the
// three lamps.
vec3 studio(vec3 direction) {
  // The walls.
  vec3 light = walls(direction);
  // The soft box: a wide rectangle with soft edges.
  float box = lampPanel(direction, lampDirection, lampAcross, lampAlong, vec2(0.62, 0.42), 0.06);
  light += lampColor * LAMP_POWER * box * lampShare;
  // The strip light: tall, thin and sharp, standing behind and to one
  // side. Its thin bright line is what the glass splits into colours.
  float strip = lampPanel(direction, stripDirection, stripAcross, stripAlong, vec2(0.05, 0.75), 0.012);
  light += lampColor * STRIP_POWER * strip * lampShare;
  // The fill light: very wide, dim and soft all the way across, so the
  // dark side of each solid still has something to show.
  float fill = lampPanel(direction, fillDirection, fillAcross, fillAlong, vec2(0.9, 0.6), 0.6);
  light += lampColor * FILL_POWER * fill;
  return light;
}

// A soft dark patch under each solid, standing in for its shadow where a
// real shadow ray would cost too much: in reflections and through glass.
float patchShadow(vec3 point) {
  // Fully lit until a patch says otherwise.
  float lit = 1.0;
  for (int index = 0; index < SOLID_LIMIT; index++) {
    // Stop at the last solid in use.
    if (index >= solidCount) {
      break;
    }
    // Where this solid's shadow falls: its middle, slid along the lamp's
    // rays down to the floor.
    vec3 fallsAt = solidCentre[index] - lampDirection * (solidCentre[index].y / lampDirection.y);
    // This floor point's offset from there.
    vec2 offset = point.xz - fallsAt.xz;
    // The square of the patch's radius: a little smaller than the solid.
    float reach = solidSize[index] * solidSize[index] * 0.5;
    // Darkest in the middle of the patch, fading out smoothly.
    lit *= 1.0 - 0.65 * exp(-dot(offset, offset) / reach);
  }
  return lit;
}

// The light leaving a point on the floor toward the camera. `direction` is
// the way the camera's ray was travelling. `lit` is how much of the lamp
// reaches the point, `focused` is extra light the glass has gathered
// there, and `mirrored` is what the polished floor reflects. `spread` is
// how many times wider than the camera's own the view is: 1 for the
// camera, more for a ray that has been bent or bounced on the way.
vec3 floorLight(vec3 point, vec3 direction, float lit, vec3 focused, vec3 mirrored, float spread) {
  // How much of the light the floor's surface scatters back: the backdrop
  // colour, and never quite nothing, so focused light shows on black.
  vec3 scatter = backdropColor * 0.9 + 0.02;

  // The ruled lines. First how wide this pixel is where the ray lands:
  // wider the further the light has come and the flatter it skims the
  // floor.
  float pixelOnFloor = spread * pixelAngle * length(point - eye) / max(-direction.y, 0.1);
  // The distance from this point to the nearest line each way.
  vec2 toLine = abs(fract(point.xz / LINE_SPACING - 0.5) - 0.5) * LINE_SPACING;
  // How much of the pixel a line covers: all of it on the line, fading
  // out over one pixel's width.
  vec2 covered = clamp((LINE_HALF_WIDTH + 0.5 * pixelOnFloor - toLine) / pixelOnFloor, 0.0, 1.0);
  // A line narrower than the pixel covers only its own share of it.
  covered *= min(1.0, 2.0 * LINE_HALF_WIDTH / pixelOnFloor + 0.3);
  // Either set of lines counts.
  float line = max(covered.x, covered.y);
  // Where pixels are wider than the gaps between lines, single lines
  // cannot be told apart, so fade to the even grey they average out to.
  float average = 4.0 * LINE_HALF_WIDTH / LINE_SPACING;
  line = mix(line, average, smoothstep(0.25, 0.8, pixelOnFloor / LINE_SPACING));
  // Lines are lighter than a dark floor and darker than a light one.
  vec3 lineScatter = mix(scatter + 0.16, scatter * 0.5, smoothstep(0.1, 0.3, luminance(backdropColor)));
  scatter = mix(scatter, lineScatter, line * uOpticalLines);

  // The lamp lights a pool that is brightest under the solids and fades
  // with distance.
  float pool = 1.0 / (1.0 + dot(point.xz, point.xz) * 0.1);
  // Scattered light: a little from the walls all round, and the lamp's
  // own, cut by shadow and raised where the glass focuses it.
  vec3 light = scatter * (0.45 + lampColor * pool * (1.5 * lit + 5.0 * focused));
  // How squarely the ray meets the floor: 1 looking straight down, 0
  // skimming along it.
  float squarely = clamp(-direction.y, 0.0, 1.0);
  // Schlick's approximation of how much a polished surface reflects: 4%
  // looking straight down, rising to everything at a skimming angle.
  float reflectance = 0.04 + 0.96 * pow(1.0 - squarely, 5.0);
  // Add the mirror image over the scattered light.
  light = mix(light, mirrored, reflectance);
  // Far away the floor melts into the wall, so there is no hard horizon.
  float distant = smoothstep(5.0, 16.0, length(point.xz));
  return mix(light, walls(vec3(1.0, 0.0, 0.0)), distant);
}

// What a ray sees once it has left the solids behind: the floor if it
// heads down, the studio if it heads up. The floor here is the cheap one,
// with patch shadows and a mirror image of the walls only.
vec3 surroundings(vec3 origin, vec3 direction) {
  // Heading down, and starting above the floor: it lands on the floor.
  if (direction.y < -0.001 && origin.y > 0.0) {
    // Where it lands.
    vec3 point = origin - direction * (origin.y / direction.y);
    // The walls as the floor mirrors them: the same ray, bounced upward.
    vec3 mirrored = walls(vec3(direction.x, -direction.y, direction.z));
    return floorLight(point, direction, patchShadow(point), vec3(0.0), mirrored, 2.5);
  }
  return studio(direction);
}

// How much of light meeting a glass face head-on bounces off instead of
// going in, from the refractive index (Fresnel's equation at 0 degrees).
float headOnReflectance(float index) {
  // The difference between the glass's index and air's, over their sum.
  float ratio = (index - 1.0) / (index + 1.0);
  // Squared, it is the share of the light that bounces off.
  return ratio * ratio;
}

// A quick shading of a solid for when it is seen second-hand: in the
// floor, in chrome or through glass. Chrome mirrors its surroundings.
// Glass is treated as a thin shell: the ray bends once going in and is
// taken to carry on from there.
vec3 glimpse(vec3 point, vec3 direction, int which) {
  // Which way the surface faces here, and the ray bounced off it.
  vec3 normal = solidNormal(which, point);
  vec3 bounced = reflect(direction, normal);
  // How squarely the ray meets the surface.
  float squarely = clamp(-dot(direction, normal), 0.0, 1.0);
  // Chrome reflects nearly everything from every angle.
  if (solidChrome[which]) {
    return surroundings(point + normal * 0.02, bounced) * mix(0.82, 1.0, pow(1.0 - squarely, 5.0));
  }
  // Glass: how much bounces off, by Schlick's approximation.
  float headOn = headOnReflectance(uOpticalIndex);
  float reflectance = headOn + (1.0 - headOn) * pow(1.0 - squarely, 5.0);
  // The ray bent into the glass, carried straight on to the surroundings
  // from the far side of the solid.
  vec3 bent = refract(direction, normal, 1.0 / uOpticalIndex);
  vec3 through = surroundings(point + bent * solidSize[which], bent) * glassColor;
  // Blend the two by how much bounces off.
  return mix(through, surroundings(point + normal * 0.02, bounced), reflectance);
}

// Looks along a ray that has left a surface for another solid in the way.
// Returns how much of the view that solid covers, and through `seen` what
// it looks like. Low quality skips the search and finds nothing.
float solidBeyond(vec3 origin, vec3 direction, out vec3 seen) {
  // Nothing seen until a solid is found.
  seen = vec3(0.0);
#if PASS_QUALITY == 1
  // Second-hand views can be three times coarser than the camera's own.
  int which;
  float coverage;
  float reached = marchSolids(origin, direction, MIRROR_STEPS, pixelAngle * 3.0, which, coverage);
  // Nothing in the way.
  if (reached < 0.0) {
    return 0.0;
  }
  // A quick shading of the solid that is.
  seen = glimpse(origin + direction * reached, direction, which);
  return coverage;
#else
  return 0.0;
#endif
}

// The full shading of a solid the camera sees directly. `coverage` is how
// much of the pixel the solid covers, which is under 1 only on its outline.
vec3 solidLight(vec3 point, vec3 direction, int which, float coverage) {
  // Which way the surface faces here.
  vec3 normal = solidNormal(which, point);
  // On the outline the ray only passes close by, and the nearest face can
  // be one that points away from the camera. Lean such a normal back until
  // it is side-on to the ray, which is what an outline is.
  float away = dot(normal, direction);
  if (coverage < 1.0 && away > -0.05) {
    normal = normalize(normal - direction * (away + 0.05));
  }
  // The ray bounced off the surface, and how squarely it met it.
  vec3 bounced = reflect(direction, normal);
  float squarely = clamp(-dot(direction, normal), 0.0, 1.0);

  // A cube's rounded edge turns through a right angle in a few pixels, so
  // a lamp mirrored in it is a streak thinner than a pixel, which one ray
  // per pixel catches here and misses there: a dotted line that crawls as
  // the cube turns. The edges are kept steady by showing them the studio
  // without its two bright lamps.
  if (solidShape[which] == 1) {
    // The normal in the cube's own frame. On a face one of its three
    // parts is 1. On an edge the largest is about 0.7.
    vec3 inCube = abs(solidTurn[which] * normal);
    float onEdge = 1.0 - max(inCube.x, max(inCube.y, inCube.z));
    // All of the lamps on a face, none once the surface has turned about
    // 15 degrees away from it.
    lampShare = 1.0 - smoothstep(0.0, 0.03, onEdge);
  }

  // What the bounced ray sees of the surroundings.
  vec3 reflected = surroundings(point + normal * 0.02, bounced);

  // Chrome: a mirror, slightly dimmed head-on and perfect at a glancing
  // angle. Its reflection is the whole picture, so it also looks for
  // other solids in the bounced ray's way.
  if (solidChrome[which]) {
    // The other solids are shown whole, lamps and all.
    lampShare = 1.0;
    vec3 other;
    float otherCover = solidBeyond(point + normal * 0.02, bounced, other);
    return mix(reflected, other, otherCover) * mix(0.82, 1.0, pow(1.0 - squarely, 5.0));
  }

  // Glass. How much bounces off the front face, by Schlick's
  // approximation: little head-on, everything at a glancing angle. The
  // reflection is faint enough that other solids are left out of it.
  float headOn = headOnReflectance(uOpticalIndex);
  float reflectance = headOn + (1.0 - headOn) * pow(1.0 - squarely, 5.0);

  // The part that goes in. Snell's law bends it toward the normal by the
  // ratio of the two indices: air's 1 over the glass's.
  vec3 travelling = refract(direction, normal, 1.0 / uOpticalIndex);

  // Follow it through the glass. Each turn of this loop is one straight
  // stretch, from one face to the next.
  vec3 from = point;
  vec3 leaves = point;
  vec3 farNormal = normal;
  float crossed = 0.0;
  // No stretch is longer than the ball that holds the solid is wide.
  float reach = 2.0 * solidSize[which];
  for (int stretch = 0; stretch < INSIDE_STRETCHES; stretch++) {
    // Finding the far face from inside is slow, because a ray inside a
    // solid is never far from a face. So start from a point on the ray
    // that is certainly past the solid and walk back toward it.
    vec3 past = from + travelling * reach;
    float back = 0.0;
    for (int index = 0; index < INSIDE_STEPS; index++) {
      // The gap between this point and the solid.
      float gap = solidDistance(which, past - travelling * back);
      // Close enough to the far face.
      if (gap < 0.002) {
        break;
      }
      // Move back by the gap.
      back += gap;
    }
    // How long this stretch was, where it ends, and which way the glass
    // faces there.
    float stretchLength = max(reach - back, 0.0);
    leaves = from + travelling * stretchLength;
    farNormal = solidNormal(which, leaves);
    crossed += stretchLength;
    // The sine of the angle at which the ray meets the far face. Snell's
    // law multiplies it by the index on the way out, and when the answer
    // is over 1 no light can leave: the face is a perfect mirror from
    // inside (total internal reflection).
    float sineInside = length(cross(travelling, farNormal));
    if (sineInside * uOpticalIndex < 1.0) {
      break;
    }
    // Trapped: bounce off the face and cross the glass again, unless this
    // was the last stretch allowed.
    if (stretch < INSIDE_STRETCHES - 1) {
      travelling = reflect(travelling, farNormal);
      from = leaves;
    }
  }

  // The largest index that still lets this ray out of the face. A colour
  // whose own index is higher leaves skimming the surface. That keeps a
  // face from showing one colour mirrored and another passing, which
  // paints it flat magenta or green, and it lets out a ray that is still
  // trapped after its last stretch.
  float sineInside = max(length(cross(travelling, farNormal)), 0.0001);
  float escapeIndex = 0.999 / sineInside;

  // Leaving, each colour bends by its own index, which fans white light
  // out into a spectrum. Take red, green and blue in turn.
  vec3 transmitted;
  // What the middle colour's ray sees of other solids behind the glass,
  // found once and shared by all three.
  vec3 behind = vec3(0.0);
  float behindCover = 0.0;
  // Where the middle colour's ray leaves the glass, and which way it goes.
  vec3 behindOrigin = leaves;
  vec3 behindDirection = travelling;
  for (int channel = 0; channel < 3; channel++) {
    // Snell's law again, glass to air, with this colour's index. The
    // normal is flipped because the ray meets the face from inside.
    vec3 outward = refract(travelling, -farNormal, min(channelIndex[channel], escapeIndex));
    // Keep this colour's share of the surroundings it saw.
    transmitted[channel] = surroundings(leaves, outward)[channel];
    // Green, the middle colour, also looks for other solids along its
    // ray.
    if (channel == 1) {
      behindOrigin = leaves + outward * 0.02;
      behindDirection = outward;
    }
  }
  // From here on the lamps show in full again.
  lampShare = 1.0;
  // Look for another solid behind the glass along the middle colour's ray.
  behindCover = solidBeyond(behindOrigin, behindDirection, behind);
  // Lay the solids behind the glass over all three colours alike.
  transmitted = mix(transmitted, behind, behindCover);

  // The glass soaks up a little light for every unit the ray travels in
  // it (the Beer-Lambert law), most in the colours its tint lacks.
  transmitted *= exp(-(1.0 - glassColor) * 1.6 * crossed);

  // Blend the two parts by how much bounces off the front.
  return mix(transmitted, reflected, reflectance);
}

// Follows a ray from a point on the floor toward the soft box. Returns how
// much of the lamp reaches the point, and through `focused` the extra
// light, per colour, that a glass solid in the way gathers onto it. The
// gathered light is an approximation, not a traced caustic: glass throws
// most of its light where its underside faces straight back along the
// lamp's rays, and less toward the rim of its shadow.
float lampReaching(vec3 point, out vec3 focused) {
  // No gathered light unless glass is in the way.
  focused = vec3(0.0);
  // Only the stretch of ray inside the ball that holds the solids matters.
  vec2 span = ballSpan(point, lampDirection, clusterCentre, clusterRadius);
  // Start where the ray enters the ball, or just off the floor.
  float travelled = max(span.x, 0.02);
  // The ray misses the ball: nothing shades this point.
  if (span.y < travelled) {
    return 1.0;
  }
  // Fully lit until something comes close.
  float lit = 1.0;
  // The gap at the step before, for judging how close the ray came between
  // two steps. Starts large so the first step is judged on its own.
  float gapBefore = 10.0;
  for (int index = 0; index < SHADOW_STEPS; index++) {
    // The solid nearest this point on the ray, and the gap to it.
    int which;
    vec3 here = point + lampDirection * travelled;
    float gap = sceneDistance(here, SHADOW_REACH, which);
    // The ray has run into a solid.
    if (gap < 0.004) {
      // Chrome blocks the lamp completely.
      if (solidChrome[which]) {
        return 0.0;
      }
      // Glass lets light through and bends it. How squarely the solid's
      // underside faces back along the lamp's rays here.
      float squarely = max(dot(solidNormal(which, here), -lampDirection), 0.0);
      // Red bends least and blue most, so the gathered patch is widest in
      // red and tightest in blue, which tints its rim warm.
      vec3 rim = vec3(0.5, 0.56, 0.62) + vec3(-0.12, 0.0, 0.12) * uOpticalDispersion;
      focused = smoothstep(rim, rim + 0.3, vec3(squarely));
      // Curved glass, the sphere and the ring, acts as a lens and piles
      // the light up. Flat faces only pass it on, about as bright as the
      // open floor beside the shadow.
      int shape = solidShape[which];
      focused *= shape == 0 || shape == 4 ? 1.0 : 0.22;
      // What is left of the plain light under glass.
      return 0.3;
    }
    // A near miss dims the light, which is what gives the shadow its soft
    // edge. The ray's closest pass usually falls between two steps. The
    // balls of empty space around this step and the one before overlap in
    // a circle. How far back along the ray that circle lies, and its
    // radius, are a better guess at the closest pass than the gap alone,
    // and they keep the soft edge free of rings.
    float circleBack = gap * gap / (2.0 * gapBefore);
    float circleRadius = sqrt(max(gap * gap - circleBack * circleBack, 0.0));
    // Dimmer the nearer the pass was, for how far along the ray it was.
    // Gaps past the shadow's reach are stand-ins and too far to dim
    // anything, so they are left out.
    if (gap < SHADOW_REACH) {
      lit = min(lit, 6.0 * circleRadius / max(travelled - circleBack, 0.01));
    }
    // Remember the gap and move up by it, and never by less than a
    // fiftieth of a unit, so a ray skimming a face cannot stall.
    gapBefore = gap;
    travelled += max(gap, 0.02);
    // Past the far side of the ball nothing is left to block the lamp.
    if (travelled > span.y) {
      break;
    }
  }
  return clamp(lit, 0.0, 1.0);
}

void main() {
  // The colours the controls give, as amounts of light.
  lampColor = toLinear(uOpticalLightColor);
  backdropColor = toLinear(uOpticalBackdrop);
  glassColor = toLinear(uOpticalGlassColor);

  // The refractive index for red, green and blue. Real glass slows blue
  // more than red. The spread here is several times a real glass's, so the
  // fringes are wide enough to see. Never below 1.02, the edge of what
  // bends light at all.
  channelIndex = max(uOpticalIndex + vec3(-0.05, 0.0, 0.08) * uOpticalDispersion, 1.02);

  // The seed as a number to mix into every random choice.
  float seed = float(uOpticalSeed);

  // How far the solids have turned and bobbed.
  float motion = uTime * uOpticalSpeed;

  // How many solids are in use.
  solidCount = clamp(uOpticalSolids, 1, SOLID_LIMIT);

  // Lay the solids out: the first in the middle, the rest in a ring
  // around it.
  for (int index = 0; index < SOLID_LIMIT; index++) {
    // This solid's number, for its random choices.
    float number = float(index);
    // Four random numbers from 0 to 1 that are this solid's own.
    float pickShape = hash(vec2(number * 7.0 + 1.0, seed));
    float pickTilt = hash(vec2(number * 7.0 + 2.0, seed));
    float pickMaterial = hash(vec2(number * 7.0 + 3.0, seed));
    float pickSize = hash(vec2(number * 7.0 + 4.0, seed));

    // The middle one is large, and larger still when it stands alone. The
    // others are about half its size.
    float size = index == 0 ? (solidCount == 1 ? 1.05 : 0.82) : mix(0.42, 0.58, pickSize);
    solidSize[index] = size;

    // Where around the ring this solid stands: each 137.5 degrees (2.4
    // radians) on from the last, with the whole ring turned by the seed.
    // That angle never lines three solids up, however many there are.
    float around = 6.2832 * hash(vec2(5.0, seed)) + number * 2.4;
    // A slow rise and fall, each solid in its own time.
    float bob = 0.05 * sin(motion * 0.9 + number * 2.1);
    // The middle one stays at the centre. All hover just clear of the
    // floor.
    vec2 onFloor = index == 0 ? vec2(0.0) : RING_RADIUS * vec2(cos(around), sin(around));
    solidCentre[index] = vec3(onFloor.x, size * 0.85 + 0.14 + bob, onFloor.y);

    // The shape: the seed's pick of the five when the menu says Mixed,
    // otherwise the menu's.
    solidShape[index] = uOpticalShape == 0 ? int(pickShape * 4.999) : uOpticalShape - 1;

    // Chrome or glass. The control sets the share that are chrome, and
    // each solid's own number decides which side of it it falls.
    solidChrome[index] = pickMaterial < uOpticalChrome;

    // The axis the solid turns around: mostly upright, leaning its own
    // way.
    vec3 axis = normalize(vec3(cos(pickTilt * 6.2832) * 0.6, 1.0, sin(pickTilt * 6.2832) * 0.6));
    // Its angle: a resting tilt of its own, plus a slow turn. Neighbours
    // turn opposite ways.
    float angle = pickSize * 6.2832 + motion * 0.5 * (mod(number, 2.0) * 2.0 - 1.0);
    // The turn that takes a point in the scene to the solid's own frame.
    // A second fixed tilt keeps flat faces from sitting level.
    solidTurn[index] = turnAround(axis, angle) * turnAround(vec3(1.0, 0.0, 0.0), 0.5 + pickTilt);
  }

  // The ball that holds them all: around the one solid when it stands
  // alone, or around the whole ring.
  clusterCentre = vec3(0.0, solidCount == 1 ? solidSize[0] * 0.85 + 0.14 : 0.75, 0.0);
  clusterRadius = solidCount == 1 ? solidSize[0] + 0.08 : RING_RADIUS + 0.72;

  // The direction toward the soft box, from its two fixed angles.
  float lampTurn = LAMP_TURN;
  lampDirection = vec3(cos(lampTurn) * cos(LAMP_HEIGHT), sin(LAMP_HEIGHT), sin(lampTurn) * cos(LAMP_HEIGHT));
  // Across its face runs level, and along its face is square to both.
  lampAcross = normalize(cross(vec3(0.0, 1.0, 0.0), lampDirection));
  lampAlong = cross(lampDirection, lampAcross);

  // The strip light stands 150 degrees round from the soft box, low down.
  float stripTurn = lampTurn + 2.618;
  stripDirection = vec3(cos(stripTurn) * cos(STRIP_HEIGHT), sin(STRIP_HEIGHT), sin(stripTurn) * cos(STRIP_HEIGHT));
  stripAcross = normalize(cross(vec3(0.0, 1.0, 0.0), stripDirection));
  stripAlong = cross(stripDirection, stripAcross);

  // The fill light stands 250 degrees round, about 30 degrees up.
  float fillTurn = lampTurn + 4.363;
  fillDirection = vec3(cos(fillTurn) * 0.866, 0.5, sin(fillTurn) * 0.866);
  fillAcross = normalize(cross(vec3(0.0, 1.0, 0.0), fillDirection));
  fillAlong = cross(fillDirection, fillAcross);

  // Width divided by height, so the picture is not stretched.
  float aspect = uResolution.x / uResolution.y;
  // The solids are laid out wider than they are tall, so on a frame
  // narrower than 3 by 2 the view is widened to keep them all in it.
  float fit = min(aspect / 1.5, 1.0);
  // This pixel's position, centred. On a wide frame the height runs from
  // -1 to 1, and on a narrow one the width runs from -1.5 to 1.5.
  vec2 centred = (vUv - 0.5) * 2.0 * vec2(aspect, 1.0) / fit;

  // How far the pointer is from the centre of the frame, where it rests.
  vec2 pointer = (uMouse - 0.5) * uOpticalPointer;

  // The camera's angle around the solids: a slow circle, swung up to 50
  // degrees either way by the pointer.
  float orbit = radians(uTime * uOpticalOrbitSpeed - pointer.x * 100.0) + 0.6;
  // Its height as an angle: 15 degrees above the floor, raised or lowered
  // up to 12 degrees by the pointer.
  float elevation = radians(15.0 + pointer.y * 24.0);

  // The point the camera looks at: the middle of the solids.
  vec3 target = vec3(0.0, clusterCentre.y * 0.95, 0.0);
  // Where the camera is.
  eye = target + uOpticalDistance * vec3(cos(orbit) * cos(elevation), sin(elevation), sin(orbit) * cos(elevation));
  // The camera's own three directions: forward, to its right, and up.
  vec3 forward = normalize(target - eye);
  vec3 right = normalize(cross(forward, vec3(0.0, 1.0, 0.0)));
  vec3 upward = cross(right, forward);

  // How long the lens is. 2.4 is a mild telephoto, which keeps the solids'
  // shapes true.
  const float LENS = 2.4;
  // The direction of this pixel's ray.
  vec3 direction = normalize(forward * LENS + right * centred.x + upward * centred.y);
  // How wide one pixel grows with each unit of distance from the camera.
  pixelAngle = 2.0 / (LENS * fit * uResolution.y);

  // Low quality takes six tenths of the steps.
#if PASS_QUALITY == 1
  int stepLimit = uOpticalSteps;
#else
  int stepLimit = (uOpticalSteps * 6) / 10;
#endif

  // Walk the camera's ray to the first solid.
  int which;
  float coverage;
  float reached = marchSolids(eye, direction, stepLimit, pixelAngle, which, coverage);

  // What lies behind the solids at this pixel. Only worked out where a
  // solid does not cover the whole pixel.
  vec3 light = vec3(0.0);
  if (coverage < 1.0) {
    if (direction.y < -0.001) {
      // The ray heads down, so it lands on the floor. Where:
      vec3 point = eye - direction * (eye.y / direction.y);
      // The floor's mirror image: the ray bounced upward, which sees the
      // walls and any solid in its way.
      vec3 bounced = vec3(direction.x, -direction.y, direction.z);
      vec3 other;
      float otherCover = solidBeyond(point, bounced, other);
      vec3 mirrored = mix(walls(bounced), other, otherCover);
      // The shadow, and the light the glass focuses.
      vec3 focused;
      float lit = lampReaching(point, focused);
      light = floorLight(point, direction, lit, focused, mirrored, 1.0);
    } else {
      // The ray heads up, to the walls.
      light = walls(direction);
    }
  }

  // The solid, laid over that by how much of the pixel it covers.
  if (coverage > 0.0) {
    light = mix(light, solidLight(eye + direction * reached, direction, which, coverage), coverage);
  }

  // Roll the brightest values off toward white instead of clipping them:
  // below 0.7 nothing changes, and above it values approach 1 ever more
  // slowly, so lamps and glints keep some shape.
  vec3 over = max(light - 0.7, 0.0);
  light = min(light, 0.7) + 0.3 * (1.0 - exp(-over / 0.3));

  // Back to display values, with a little noise against banding in the
  // dark gradients, fully opaque.
  fragColor = vec4(dither(toDisplay(light), gl_FragCoord.xy), 1.0);
}
