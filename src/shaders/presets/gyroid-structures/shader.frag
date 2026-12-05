/**
 * @name Gyroid Structures
 * @what Flies slowly along a passage of a gyroid, an endless curved wall
 *       that divides space into two tangled networks of tunnels, shown as
 *       a lattice of bone-like struts or as a thin sheet, lit and fogged
 *       like a material-science render of printed ceramic.
 * @how  A gyroid is the set of points where a short sum of sines and
 *       cosines is zero. Each pixel sends a ray from the camera and walks
 *       it forward (ray marching) by the sum's value divided by the fastest
 *       it can change, which is never further than the nearest wall. Where
 *       the ray lands, the slope of the sum gives the wall's facing
 *       direction for the lighting, a few more readings give the shadow
 *       and the soft shade in the creases, and distance fades it into fog.
 * @interview A gyroid is one line of trigonometry, so I ray march it as a
 *            distance estimate: the formula's value over the largest slope
 *            it can have is a safe step, and the same formula gives the
 *            normal, the shadow, the ambient occlusion and the pores.
 */

#include "noise.glsl"
#include "color.glsl"

// How thick the wall is. Thin walls read as a film or as wire, thick ones
// as cast ceramic.
uniform float uGyroidThickness; // @ui label="Wall" group="Form" min=0.02 max=0.4 step=0.005 default=0.1

// Shifts the wall off the middle of the two networks. At 0 it is a sheet
// with equal passages either side. Below zero the camera's passage widens
// and the other network shrinks, until near -1 it is a lattice of struts.
uniform float uGyroidOpening; // @ui label="Opening" group="Form" min=-1.4 max=0.4 step=0.01 default=-1.15

// Blends the gyroid toward the Schwarz P surface, a related endless wall
// made of rounded chambers joined by six necks each.
uniform float uGyroidMorph; // @ui label="Morph" group="Form" min=0 max=1 step=0.01 default=0

// Turns the solid wall into a lattice by cutting a second, finer gyroid
// through it, as a printer fills a part. 0 leaves the wall solid.
uniform float uGyroidLattice; // @ui label="Lattice" group="Form" min=0 max=1 step=0.01 default=0

// How fast the camera travels down the tunnel, rolling slowly as it
// goes. 0 holds it still.
uniform float uGyroidSpeed; // @ui label="Speed" group="Motion" min=0 max=2 step=0.01 default=0.35

// How wide the view is, in degrees. Wide views stretch the tunnel walls
// past the edges of the frame; narrow ones flatten it like a long lens.
uniform float uGyroidLens; // @ui label="Lens" group="View" min=40 max=120 step=1 default=96

// How far the pointer turns the camera away from straight ahead.
uniform float uGyroidPointer; // @ui label="Pointer" group="View" min=0 max=1 step=0.01 default=0.4

// How quickly the structure fades into the fog with distance.
uniform float uGyroidFog; // @ui label="Fog" group="Light" min=0.03 max=0.4 step=0.005 default=0.055

// How dark the shadows and the creases get. 0 gives flat, even light.
uniform float uGyroidOcclusion; // @ui label="Shade" group="Light" min=0 max=1 step=0.01 default=0.8

// How strongly the fine grooves of printed layers show on the wall.
uniform float uGyroidLayers; // @ui label="Layer lines" group="Light" min=0 max=1 step=0.01 default=0.2

// The colour of the wall's material.
uniform vec3 uGyroidSurfaceColor; // @ui label="Surface" group="Colour" default=#e6e0d4

// The colour of the fog, which is also the dim light that fills the shade.
uniform vec3 uGyroidFogColor; // @ui label="Fog" group="Colour" default=#141b24

// The colour of the key light.
uniform vec3 uGyroidLightColor; // @ui label="Light" group="Colour" default=#ffe9cf

// The most steps a ray may take. More steps reach deeper into the fog and
// through tighter gaps; fewer are faster.
uniform int uGyroidSteps; // @ui label="Ray steps" group="Quality" min=24 max=160 default=96

// Half a turn, used to place the camera and to turn degrees into radians.
const float PI = 3.14159265;

// How many times finer the lattice is than the wall it is cut from.
const float LATTICE_SCALE = 6.0;

// How far the camera rolls around its direction of travel, in radians for
// each unit of distance it covers: one full roll in about a hundred.
const float ROLL_RATE = 0.06;

// Where the key light sits around the direction of travel, in radians:
// 55 degrees, up and to one side.
const float LIGHT_TURN = 0.96;

// The largest slope the gyroid's formula can have, with a little spare. The
// formula's value divided by this is never more than the true distance to
// the wall, so a step of that size cannot pass through it. At the origin
// the three slopes are all 1, a length of the square root of 3 (1.732).
const float SLOPE_BOUND = 1.75;

// How close to the camera the rays start. The camera's path keeps further
// than this from the walls.
const float NEAR = 0.05;

// The radius of the corkscrew the camera flies along, in the gyroid's own
// units, where one repeat of the pattern is two pi (about 6.28) across. A
// gyroid's passages wind around straight lines; at this distance from the
// line the formula stays above 1.4 of its largest value of 1.5, which is
// the middle of the passage, as far from every wall as a point can be.
const float HELIX = 0.75;

// How many readings the creases' shade takes off the wall, and how many
// steps the shadow ray takes toward the light. Low quality takes fewer and
// comes out slightly flatter, with a softer shadow.
#if PASS_QUALITY == 1
const int OCCLUSION_TAPS = 5;
const int SHADOW_STEPS = 14;
// The shortest and longest stride of the shadow ray.
const float SHADOW_SHORT = 0.1;
const float SHADOW_LONG = 0.7;
#else
const int OCCLUSION_TAPS = 3;
const int SHADOW_STEPS = 7;
// Twice the stride, so half the steps still reach as far.
const float SHADOW_SHORT = 0.2;
const float SHADOW_LONG = 1.4;
#endif

// How far a shadow ray looks for something between a point and the light,
// about one repeat of the pattern.
const float SHADOW_REACH = 6.0;

// The formula whose zero is the wall: positive in one network of passages
// and negative in the other.
float surfaceValue(vec3 point) {
  // The gyroid: sin x cos y + sin y cos z + sin z cos x.
  float gyroid = dot(sin(point), cos(point.yzx));
  // The Schwarz P surface, with y moved a quarter repeat so that its open
  // chambers line up with the gyroid tunnel the camera flies down.
  float schwarz = cos(point.x) + sin(point.y) + cos(point.z);
  // Blend from one to the other. A blend of two formulas cannot be steeper
  // than the steeper of them, so the same slope bound holds throughout.
  return mix(gyroid, schwarz, uGyroidMorph);
}

// A safe estimate of the distance from a point to the wall: zero on it,
// positive in the open, negative inside the material.
float wallDistance(vec3 point) {
  // How far the formula is from the chosen level, less half the wall's
  // thickness: negative inside the wall. Dividing by the slope bound turns
  // a difference in the formula's value into a distance in space.
  float wall = (abs(surfaceValue(point) - uGyroidOpening) - uGyroidThickness) / SLOPE_BOUND;

  // With no lattice the wall is solid. And well away from the wall the
  // lattice cannot be any nearer than the wall is, so the second formula
  // is only worked out close to it, which saves half the work in the open.
  if (uGyroidLattice <= 0.0 || wall > 0.25) {
    return wall;
  }

  // The same gyroid again, much finer.
  vec3 finePoint = point * LATTICE_SCALE;
  float fine = dot(sin(finePoint), cos(finePoint.yzx));
  // How much of the fine pattern is kept as material: at 1.6, above the
  // formula's largest value of 1.5, all of it; at 0.25 only thin sheets.
  float kept = mix(1.6, 0.25, uGyroidLattice);
  // The fine wall's distance. Its formula changes faster by the scale, so
  // the bound is divided by the scale as well.
  float fineWall = (abs(fine) - kept) / (SLOPE_BOUND * LATTICE_SCALE);

  // Material is only where both walls are: the larger of two distances is
  // the distance to the overlap of two solids.
  return max(wall, fineWall);
}

// The direction the wall faces at a point on it: the direction in which the
// distance grows fastest, measured from four readings around the point.
vec3 wallNormal(vec3 point, float reach) {
  // Four corners of a tetrahedron, the fewest readings that give a slope
  // in all three directions.
  const vec2 CORNER = vec2(1.0, -1.0);
  return normalize(
    CORNER.xyy * wallDistance(point + CORNER.xyy * reach) +
    CORNER.yyx * wallDistance(point + CORNER.yyx * reach) +
    CORNER.yxy * wallDistance(point + CORNER.yxy * reach) +
    CORNER.xxx * wallDistance(point + CORNER.xxx * reach)
  );
}

// How much of the key light reaches a point on the wall, 0 to 1: a short
// walk from the point toward the light that remembers how nearly it was
// blocked. A ray that only just clears a wall is in the soft edge of that
// wall's shadow.
float keyShadow(vec3 point, vec3 toLight) {
  // Fully lit until something comes close.
  float reached = 1.0;
  // Start a little way off the wall so the walk does not catch on it.
  float along = 0.12;
  for (int stepIndex = 0; stepIndex < SHADOW_STEPS; stepIndex++) {
    // The gap to the nearest wall at this point of the walk.
    float gap = wallDistance(point + toLight * along);
    // A gap that is small for how far we have come blocks more light. The
    // 6 sets how soft the shadow's edge is: lower is softer.
    reached = min(reached, 6.0 * gap / along);
    // Walk on by the gap, but never by less than the short stride so the
    // walk gets somewhere, and never by more than the long one so thin
    // struts are not missed.
    along += clamp(gap, SHADOW_SHORT, SHADOW_LONG);
    // Stop once the light is fully blocked or the walk has gone far enough.
    if (reached < 0.02 || along > SHADOW_REACH) {
      break;
    }
  }
  return clamp(reached, 0.0, 1.0);
}

void main() {
  // Centre the frame on zero and measure in frame heights, so the picture
  // is not stretched at any shape of frame.
  vec2 screen = (gl_FragCoord.xy - 0.5 * uResolution) / uResolution.y;

  // How far down the tunnel the camera has travelled. The pattern repeats
  // every two pi, so the distance is wrapped to one repeat: the view is the
  // same, and the numbers stay small and exact however long PASS runs.
  float travel = mod(uTime * uGyroidSpeed, 2.0 * PI);

  // The radius of the camera's corkscrew. The Schwarz surface's passages
  // are straight, so the corkscrew tightens to a line as the morph grows.
  float helix = HELIX * (1.0 - uGyroidMorph);

  // The camera's place. A gyroid's passage winds once around the line
  // y = pi/2, z = 0 for every repeat of the pattern, and the camera winds
  // with it, staying in the middle of the passage.
  vec3 eye = vec3(travel, PI * 0.5 - helix * sin(travel), helix * cos(travel));

  // Where the camera looks: along its own path, which is the slope of the
  // line above, turned by the pointer, which rests at the middle of the
  // frame and so turns it by nothing there.
  vec2 glance = (uMouse - 0.5) * uGyroidPointer * 1.6;
  vec3 forward = normalize(vec3(1.0, glance.y - helix * cos(travel), glance.x - helix * sin(travel)));

  // The camera's roll, in radians, growing with the distance travelled.
  float roll = uTime * uGyroidSpeed * ROLL_RATE;
  // An "up" turned by the roll around the tunnel's axis.
  vec3 skyward = vec3(0.0, cos(roll), sin(roll));
  // The camera's own right and up, square to the way it looks.
  vec3 right = normalize(cross(forward, skyward));
  vec3 up = cross(right, forward);

  // How far the frame's top is from its centre at a distance of 1: the
  // tangent of half the view angle.
  float lens = tan(radians(uGyroidLens) * 0.5);
  // The direction this pixel looks in.
  vec3 ray = normalize(forward + (screen.x * right + screen.y * up) * 2.0 * lens);

  // How wide one pixel is at a distance of 1. The ray stops once a wall
  // is closer than half a pixel's width at the distance it has reached,
  // which stops distant edges from sparkling.
  float pixelWidth = 2.0 * lens / uResolution.y;

  // Beyond this distance the fog has hidden all but a hundredth of the
  // wall (e to the power -4.6), so the rays stop there.
  float farthest = 4.6 / uGyroidFog;

  // Low quality takes six tenths of the steps.
#if PASS_QUALITY == 1
  int stepLimit = uGyroidSteps;
#else
  int stepLimit = (uGyroidSteps * 6) / 10;
#endif

  // Walk the ray forward until it meets the wall or leaves the fog.
  float travelled = NEAR;
  for (int stepIndex = 0; stepIndex < stepLimit; stepIndex++) {
    // How far the nearest wall is from the ray's current point, at least.
    float gap = wallDistance(eye + ray * travelled);
    // Step forward by the gap, which cannot overshoot.
    travelled += gap;
    // Stop once the wall is closer than half a pixel's width, or once the
    // ray is past the fog's end, where there is nothing left to see. A ray
    // that runs out of steps has slowed down beside a wall, and is shaded
    // as that wall.
    if (gap < 0.5 * pixelWidth * travelled || travelled > farthest) {
      break;
    }
  }

  // The fog's colour as an amount of light.
  vec3 fogLight = toLinear(uGyroidFogColor);
  // Start from fog, which is what a ray that hit nothing shows.
  vec3 light = fogLight;

  if (travelled < farthest) {
    // The point on the wall and the direction the wall faces there. The
    // readings are taken a pixel's width apart, wider when far away, which
    // keeps distant detail from flickering.
    vec3 point = eye + ray * travelled;
    vec3 normal = wallNormal(point, max(pixelWidth * travelled, 0.002));

    // The key light: behind the camera, and off to one side by its turn
    // around the tunnel.
    vec3 toLight = normalize(vec3(-1.0, 0.7 * cos(LIGHT_TURN), 0.7 * sin(LIGHT_TURN)));

    // How squarely the wall faces the light, 0 to 1. Starting the falloff
    // slightly behind the edge (a "wrap") keeps the shadow side soft, as
    // matte ceramic scatters light under its surface.
    float facing = clamp((dot(normal, toLight) + 0.25) / 1.25, 0.0, 1.0);

    // Ambient occlusion: step off the wall along its facing direction and
    // compare how far the nearest wall is with how far we stepped. In a
    // crease the wall stays close, so less ambient light reaches it.
    float blocked = 0.0;
    float weight = 1.0;
    for (int tap = 1; tap <= OCCLUSION_TAPS; tap++) {
      // The readings are spread evenly out to 0.45 from the wall, however
      // many there are.
      float reach = 0.45 * float(tap) / float(OCCLUSION_TAPS);
      // The shortfall between the step and the open distance found there.
      blocked += weight * max(reach - wallDistance(point + normal * reach), 0.0);
      // Farther readings count for less.
      weight *= 0.7;
    }
    // Five readings add up to more than three, so scale the total to what
    // five would give and both qualities shade alike.
    blocked *= 5.0 / float(OCCLUSION_TAPS);
    // Turn the shortfall into the share of light let through. The 2.2
    // scales it so a tight neck goes nearly dark at full strength.
    float open = clamp(1.0 - blocked * 2.2 * uGyroidOcclusion, 0.0, 1.0);

    // The key light's shadow, walked from just off the wall. The Shade
    // control fades it out, so 0 gives flat light.
    float lit = mix(1.0, keyShadow(point + normal * 0.03, toLight), uGyroidOcclusion);

    // Printed layers: fine grooves stacked along the tunnel's cross axis.
    // 46 grooves fit in one repeat of the gyroid. They fade with distance
    // before they get finer than a pixel and shimmer.
    float groove = 0.5 + 0.5 * cos(point.y * 46.0);
    float grooveFade = exp(-travelled * 0.35);
    // The grooves darken the wall by up to a fifth, mostly where the wall
    // runs across the layers and they would show as steps.
    float layers = 1.0 - uGyroidLayers * 0.2 * groove * grooveFade * (1.0 - abs(normal.y));

    // The material's colour as an amount of light.
    vec3 surface = toLinear(uGyroidSurfaceColor) * layers;

    // The key light, cut by the shadow and softened by the creases.
    vec3 keyLight = toLinear(uGyroidLightColor) * 1.5 * facing * lit * mix(0.6, 1.0, open);
    // The fill: the fog's own colour, lifted so it reads on a dark fog,
    // plus a little white bounce, both dimmed in the creases and stronger
    // on faces that look toward the camera's "up", as light from a sky is.
    vec3 fillLight = (fogLight * 2.0 + 0.07) * open * (0.65 + 0.35 * dot(normal, skyward));

    // A broad, weak sheen where the wall mirrors the light toward the
    // camera, as glazed or polished material shows. The power of 24 sets
    // how tight the sheen is.
    vec3 halfway = normalize(toLight - ray);
    float sheen = pow(max(dot(normal, halfway), 0.0), 24.0) * 0.12 * lit * open;

    // The wall's light: its colour under both lights, plus the sheen.
    vec3 wallLight = surface * (keyLight + fillLight) + sheen * toLinear(uGyroidLightColor);

    // The share of the wall's light that survives the fog on its way to
    // the camera, falling off evenly with distance.
    float clear = exp(-travelled * uGyroidFog);
    // Blend from fog to wall by that share.
    light = mix(fogLight, wallLight, clear);
  }

  // Back to display values, with a little noise against banding in the fog.
  vec3 color = dither(toDisplay(light), gl_FragCoord.xy);

  // Write the result, fully opaque.
  fragColor = vec4(color, 1.0);
}
