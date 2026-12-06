/**
 * @name Dimensional Slicing
 * @what A four-dimensional object passing slowly through our three
 *       dimensions: we only ever see the slice where it crosses, a plaster
 *       form that swells, splits and changes shape as the slice moves along
 *       the fourth axis. A tesseract, a Clifford torus or a quaternion Julia
 *       set. Ignores input A.
 * @how  Each object is a signed distance function in four dimensions. A
 *       point of 3D space is lifted onto a hyperplane at height w, turned
 *       by a slow 4D rotation (in the xw and zw planes) and measured
 *       against the object; since the distance in 4D never exceeds the
 *       distance within the slice, the slice can be ray-marched safely.
 *       The tesseract is the distance to its 24 square faces (or its solid),
 *       the Clifford torus the distance to the flat torus |xy| = |zw|, and
 *       the Julia set the usual distance estimate for z -> z^2 + c with
 *       quaternions. Lit by one soft key light with soft shadows and
 *       ambient occlusion on a paper ground.
 * @interview The shader ray-marches a 3D cross-section of a 4D distance
 *            field: every point is placed on a moving hyperplane, rotated
 *            in four dimensions and measured, so a tesseract or a
 *            quaternion Julia set morphs as the slice sweeps through it.
 */

#include "noise.glsl"
#include "color.glsl"

// Which four-dimensional object passes through.
uniform int uSlicingObject; // @ui label="Object" group="Object" options="Tesseract,Clifford torus,Quaternion Julia" default=0

// The tesseract as its frame of edges or as a solid.
uniform bool uSlicingSolid; // @ui label="Solid tesseract" group="Object" default=false

// How thick the tesseract's edges and the torus's tube are.
uniform float uSlicingThickness; // @ui label="Thickness" group="Object" min=0.02 max=0.4 step=0.005 default=0.07

// The Julia set's constant c, as two of its four parts; small moves change
// its shape a lot.
uniform vec2 uSlicingJulia; // @ui label="Julia c" group="Object" min=-1 max=1 step=0.001 default=-0.291,-0.399

// Where the slice sits along the fourth axis when the sweep is still.
uniform float uSlicingDepth; // @ui label="Slice" group="Slice" min=-1 max=1 step=0.01 default=0

// How far the slice sweeps either way along the fourth axis.
uniform float uSlicingSweep; // @ui label="Sweep" group="Slice" min=0 max=1.2 step=0.01 default=0.6

// How fast the slice sweeps, in sweeps a minute.
uniform float uSlicingSpeed; // @ui label="Speed" group="Slice" min=0 max=6 step=0.05 default=2

// How fast the object turns in four dimensions, which changes the shape of
// every slice.
uniform float uSlicingTurn; // @ui label="4D turn" group="Slice" min=0 max=1 step=0.01 default=0.3

// The colour of the plaster.
uniform vec3 uSlicingColor; // @ui label="Plaster" group="Look" default=#e4ddd0

// The colour of the ground and the air.
uniform vec3 uSlicingGround; // @ui label="Ground" group="Look" default=#cfcac1

// How much the surface is tinted by which way it moves as the slice goes
// deeper: ochre where the slice is growing, slate where it shrinks.
uniform float uSlicingGrowth; // @ui label="Growth tint" group="Look" min=0 max=1 step=0.01 default=0

// How far the pointer turns the view. 0 ignores it.
uniform float uSlicingPointer; // @ui label="Pointer" group="Look" min=0 max=1 step=0.01 default=0.5

// Tips the object into the fourth axis at other fixed angles, so each seed
// sweeps through a different family of slices. 0 is the drawn default.
uniform int uSlicingSeed; // @ui label="Seed" group="Slice" min=0 max=999 default=0

// The most steps a ray takes to find the surface.
uniform int uSlicingSteps; // @ui label="Ray steps" group="Quality" min=32 max=200 default=90

#if PASS_QUALITY == 1
// High: every ray step the control allows, ten Julia iterations, softer
// shadows.
const float STEP_SHARE = 1.0;
const int JULIA_ITERATIONS = 10;
const int SHADOW_STEPS = 20;
#else
// Low: three fifths of the steps, fewer iterations (the set's finest
// filaments soften), coarser shadows.
const float STEP_SHARE = 0.6;
const int JULIA_ITERATIONS = 7;
const int SHADOW_STEPS = 10;
#endif

// The radius of a sphere that holds every object; rays that miss it see
// only the ground.
const float BOUND = 1.75;

// Where the ground is, below the object.
const float GROUND_HEIGHT = -1.45;

// The direction toward the key light: high, to the left and in front.
const vec3 LIGHT_TOWARD = vec3(-0.55, 0.75, -0.4);

// A full turn.
const float TAU = 6.2831853;

// Turn a 4D point in the plane of two of its axes.
vec2 turnPlane(vec2 axes, float angle) {
  return mat2(cos(angle), sin(angle), -sin(angle), cos(angle)) * axes;
}

// The slice's height along the fourth axis at this moment.
float sliceHeight() {
  return uSlicingDepth + uSlicingSweep * sin(uTime * uSlicingSpeed * TAU / 60.0);
}

// Lift a point of 3D space onto the hyperplane at height `w`, then turn it
// in four dimensions. The tesseract starts already tipped into the fourth
// axis, or every slice would be the same cube.
vec4 lift(vec3 point, float w) {
  vec4 q = vec4(point, w);
  // The slow 4D turn, plus a fixed tip.
  float turn = uTime * uSlicingTurn * 0.25;
  // The seed's change to the fixed tips: none for seed 0, otherwise up to
  // half a radian either way in each plane.
  float seeded = uSlicingSeed == 0 ? 0.0 : 1.0;
  vec3 tipShift = seeded * (vec3(hash(vec2(float(uSlicingSeed), 1.0)), hash(vec2(float(uSlicingSeed), 2.0)), hash(vec2(float(uSlicingSeed), 3.0))) - 0.5);
  // Turn in the xw plane.
  q.xw = turnPlane(q.xw, 0.55 + tipShift.x + turn);
  // Turn in the zw plane, at a different pace so the two never line up.
  q.zw = turnPlane(q.zw, 0.4 + tipShift.y + turn * 0.618);
  // A small turn in the yw plane too, fixed, so no face lies flat.
  q.yw = turnPlane(q.yw, 0.3 + tipShift.z);
  return q;
}

// The tesseract of half-width 0.85: the distance to its solid, or to its
// 24 square faces, whose slices are the edges of the slice.
float tesseract(vec4 q) {
  // Fold into one corner of the hypercube: every corner is the same.
  vec4 out4 = abs(q) - 0.85;
  if (uSlicingSolid) {
    // A box's distance: outside, how far beyond the faces; inside, how far
    // to the nearest face (negative).
    return length(max(out4, 0.0)) + min(max(max(out4.x, out4.y), max(out4.z, out4.w)), 0.0) - 0.02;
  }
  // How far beyond the box along each axis (0 inside it).
  vec4 beyond = max(out4, 0.0);
  float beyondSquared = dot(beyond, beyond);
  // A face fixes two coordinates at the edge and lets the other two run
  // across it: its distance is those two offsets plus how far the other
  // two stray past the box. Try all six pairs of axes.
  vec4 offsetSquared = out4 * out4;
  float nearest = beyondSquared - beyond.x * beyond.x - beyond.y * beyond.y + offsetSquared.x + offsetSquared.y;
  nearest = min(nearest, beyondSquared - beyond.x * beyond.x - beyond.z * beyond.z + offsetSquared.x + offsetSquared.z);
  nearest = min(nearest, beyondSquared - beyond.x * beyond.x - beyond.w * beyond.w + offsetSquared.x + offsetSquared.w);
  nearest = min(nearest, beyondSquared - beyond.y * beyond.y - beyond.z * beyond.z + offsetSquared.y + offsetSquared.z);
  nearest = min(nearest, beyondSquared - beyond.y * beyond.y - beyond.w * beyond.w + offsetSquared.y + offsetSquared.w);
  nearest = min(nearest, beyondSquared - beyond.z * beyond.z - beyond.w * beyond.w + offsetSquared.z + offsetSquared.w);
  // The rods: that distance less their radius.
  return sqrt(max(nearest, 0.0)) - uSlicingThickness * 0.6;
}

// The Clifford torus: the flat torus where the xy circle and the zw circle
// both have radius 0.9, thickened into a tube.
float cliffordTorus(vec4 q) {
  // How far from each circle.
  vec2 offCircles = vec2(length(q.xy) - 0.9, length(q.zw) - 0.9);
  return length(offCircles) - uSlicingThickness * 3.0;
}

// The quaternion Julia set of z -> z^2 + c: a distance estimate from how
// fast the iteration escapes, 0.5 |z| log|z| / |dz|.
float juliaSet(vec4 q) {
  // The constant: two parts from the control, two fixed, drifting a little.
  vec4 constant = vec4(uSlicingJulia, 0.339, 0.437);
  // z and how fast it changes with the starting point (its derivative).
  vec4 z = q;
  float derivative = 1.0;
  float sizeSquared = dot(z, z);
  for (int index = 0; index < JULIA_ITERATIONS; index++) {
    // The derivative of z^2 is 2z times the derivative.
    derivative *= 2.0 * sqrt(sizeSquared);
    // Square z as a quaternion: (a, v)^2 = (a^2 - v.v, 2 a v); add c.
    z = vec4(z.x * z.x - dot(z.yzw, z.yzw), 2.0 * z.x * z.yzw) + constant;
    sizeSquared = dot(z, z);
    // Escaped: no need to go on.
    if (sizeSquared > 64.0) {
      break;
    }
  }
  // The estimate; the floor keeps log away from 0 inside the set.
  float size = sqrt(sizeSquared);
  return 0.5 * size * log(max(size, 1.0001)) / max(derivative, 0.0001);
}

// The object's distance at a point of 3D space, on the slice at height w.
float object(vec3 point, float w) {
  // Lift onto the slice and turn in 4D.
  vec4 q = lift(point, w);
  if (uSlicingObject == 1) {
    return cliffordTorus(q);
  }
  if (uSlicingObject == 2) {
    // The Julia set is drawn half as large again as its natural size.
    return juliaSet(q / 1.5) * 1.5;
  }
  return tesseract(q);
}

// The scene: the object, and the flat ground under it.
float scene(vec3 point, float w) {
  return min(object(point, w), point.y - GROUND_HEIGHT);
}

// Soft shadow toward the light: march toward it and keep the narrowest
// gap passed, relative to the distance travelled (0 dark, 1 lit).
float softShadow(vec3 start, vec3 toward, float w) {
  float lit = 1.0;
  // Start a random short way out, different for each pixel, so the few
  // steps do not leave rings in the shadow.
  float travelled = 0.02 + 0.04 * hash(gl_FragCoord.xy);
  for (int index = 0; index < SHADOW_STEPS; index++) {
    // How close the object passes here.
    float gap = object(start + toward * travelled, w);
    // 8 sets the softness: a narrow gap far away gives a soft edge.
    lit = min(lit, 8.0 * gap / travelled);
    // Step on, at least a little, at most a fifth of the bound.
    travelled += clamp(gap, 0.03, 0.35);
    // Fully dark, or past the object: stop.
    if (lit < 0.01 || travelled > 4.0) {
      break;
    }
  }
  return clamp(lit, 0.0, 1.0);
}

// Ambient occlusion: how much the nearby surface shuts out the sky, from
// five short probes along the normal.
float occlusion(vec3 point, vec3 normal, float w) {
  float shut = 0.0;
  for (int index = 1; index <= 5; index++) {
    // Probe further each time.
    float reach = 0.06 * float(index);
    // How much less room there is than the reach, nearer probes counting
    // more.
    shut += (reach - scene(point + normal * reach, w)) / float(index);
  }
  return clamp(1.0 - 1.6 * shut, 0.0, 1.0);
}

void main() {
  // Width over height, and this pixel on the camera's film.
  float aspect = uResolution.x / uResolution.y;
  vec2 film = (vUv - 0.5) * 2.0 * vec2(aspect, 1.0) / min(aspect, 1.0);

  // The slice's height for this frame.
  float w = sliceHeight();

  // The camera orbits slowly, pulled a little by the pointer.
  vec2 pointer = (uMouse - 0.5) * uSlicingPointer;
  float orbit = uTime * 0.04 + pointer.x * 1.5;
  float rise = 0.42 + pointer.y * 0.6;
  vec3 camera = 5.0 * vec3(sin(orbit) * cos(rise), sin(rise), -cos(orbit) * cos(rise));
  // Looking at the middle of the object.
  vec3 forward = normalize(-camera);
  vec3 right = normalize(cross(vec3(0.0, 1.0, 0.0), forward));
  vec3 up = cross(forward, right);
  // The ray through this pixel; 2.6 is the lens, a gentle telephoto.
  vec3 ray = normalize(forward * 2.6 + right * film.x + up * film.y);

  // The ground's colour and the light's direction.
  vec3 ground = toLinear(uSlicingGround);
  vec3 toLight = normalize(LIGHT_TOWARD);

  // The background: the ground's colour, a touch lighter toward the top.
  vec3 light = ground * (0.9 + 0.15 * ray.y);

  // Where the ray meets the ground plane, if it points down.
  float groundAt = ray.y < -0.001 ? (GROUND_HEIGHT - camera.y) / ray.y : 1e6;

  // Where the ray enters and leaves the bounding sphere, if it does.
  float centreAlong = -dot(camera, ray);
  float missBy = dot(camera, camera) - centreAlong * centreAlong;
  float hitAt = 1e6;
  if (missBy < BOUND * BOUND) {
    // Half the length of the chord through the sphere.
    float halfChord = sqrt(BOUND * BOUND - missBy);
    float travelled = max(centreAlong - halfChord, 0.0);
    float leave = centreAlong + halfChord;
    // March: step by the distance to the object, which can never jump
    // through it. Julia's estimate is looser, so its steps are shortened.
    float safety = uSlicingObject == 2 ? 0.6 : 0.9;
    int limit = int(float(uSlicingSteps) * STEP_SHARE);
    for (int index = 0; index < 200; index++) {
      // Stop at the step limit.
      if (index >= limit) {
        break;
      }
      float gap = object(camera + ray * travelled, w);
      // Close enough, scaled with distance so far surfaces are not
      // over-refined: a hit.
      if (gap < 0.0008 * travelled) {
        hitAt = travelled;
        break;
      }
      travelled += gap * safety;
      // Out of the sphere: a miss.
      if (travelled > leave) {
        break;
      }
    }
  }

  if (hitAt < groundAt) {
    // The object. Its normal from the distance's slope, by a tetrahedron of
    // four samples.
    vec3 point = camera + ray * hitAt;
    vec2 tiny = vec2(1.0, -1.0) * 0.0015;
    vec3 normal = normalize(
      tiny.xyy * object(point + tiny.xyy, w) +
      tiny.yyx * object(point + tiny.yyx, w) +
      tiny.yxy * object(point + tiny.yxy, w) +
      tiny.xxx * object(point + tiny.xxx, w)
    );
    // Diffuse light from the key, shadowed; a cool sky from above; light
    // bounced up from the ground.
    float key = max(dot(normal, toLight), 0.0) * softShadow(point + normal * 0.01, toLight, w);
    float sky = 0.5 + 0.5 * normal.y;
    float bounce = 0.5 - 0.5 * normal.y;
    float ambient = occlusion(point, normal, w);

    // The plaster's colour, optionally tinted by growth: measure how the
    // distance changes as the slice moves deeper. Negative means the
    // object is reaching out here (the slice is growing).
    vec3 plaster = toLinear(uSlicingColor);
    // Divided by the step it is the rate of change along the fourth axis,
    // which a distance can never make steeper than 1.
    float change = (object(point, w + 0.02) - object(point, w - 0.02)) / 0.04;
    float growing = clamp(-change, -1.0, 1.0);
    // Ochre for growing, slate for shrinking (as light), mixed in by how
    // fast the surface moves.
    vec3 tint = growing > 0.0 ? vec3(0.55, 0.3, 0.09) : vec3(0.1, 0.14, 0.2);
    plaster = mix(plaster, tint, uSlicingGrowth * sqrt(abs(growing)) * 0.8);

    light = plaster * (1.25 * key + ambient * (0.28 * sky + 0.12 * bounce * ground));
  } else if (groundAt < 1e5) {
    // The ground: lit by the key, with the object's soft shadow on it and
    // a little occlusion under it.
    vec3 point = camera + ray * groundAt;
    float shade = softShadow(point + vec3(0.0, 0.01, 0.0), toLight, w);
    float under = occlusion(point, vec3(0.0, 1.0, 0.0), w);
    // The ground fades into the air with distance, so the horizon is soft.
    float haze = 1.0 - exp(-groundAt * 0.08);
    vec3 lit = ground * (0.55 + 0.45 * shade) * mix(0.75, 1.0, under);
    light = mix(lit, light, haze);
  }

  // A soft roll-off so the brightest plaster never clips flat.
  light = light / (1.0 + 0.15 * light);

  // Back to display values, dithered against banding.
  fragColor = vec4(dither(toDisplay(light), gl_FragCoord.xy), 1.0);
}
