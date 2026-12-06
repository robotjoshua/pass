/**
 * @name Attractor Engine
 * @what Half a million points of silver dust, each following its own path
 *       through a strange attractor, so the attractor's folded shape
 *       appears as a slowly turning cloud: Lorenz's butterfly, Rössler's
 *       band, the Aizawa sphere and the other classics. Ignores input A.
 * @how  Every point keeps its own position in the attractor's space and
 *       steps it each tick: the six flows (Lorenz, Rössler, Aizawa, Thomas,
 *       Halvorsen and Custom, which is Lorenz's 1984 quadratic circulation
 *       model with its four coefficients free) by fourth-order Runge-Kutta,
 *       the two maps (Clifford, De Jong) by applying the map once. A point
 *       that leaves the attractor's bounds, stalls on a fixed point or turns
 *       non-finite is reborn at random and run forward until it lands on
 *       the attractor again. The cloud is fitted to the frame per
 *       attractor, turned in 3D, and every point is weighted by its speed so
 *       slow, crowded stretches do not burn out; the picture is a snapshot
 *       of the points, not an accumulated exposure.
 * @interview Each of half a million particles integrates the attractor's
 *            equations with RK4 on the GPU through transform feedback, so
 *            the cloud's density is the attractor's own invariant measure,
 *            drawn as additive points and turned slowly in 3D.
 * @particles 524288
 * @simulate 2
 */

#include "noise.glsl"

// Which attractor the points follow. Each has its own parameters, view and
// pace; switching restarts every point on the new one.
uniform int uAttractorType; // @ui label="Attractor" group="System" options="Lorenz,Rössler,Aizawa,Thomas,Halvorsen,Clifford,De Jong,Custom" default=0

// Four nudges to the attractor's own parameters, from -1 to 1, with 0 the
// classic values. What each moves is listed at parametersFor(); a flow with
// fewer than four parameters leaves the spare ones unused.
uniform float uAttractorA; // @ui label="a" group="Parameters" min=-1 max=1 step=0.01 default=0
uniform float uAttractorB; // @ui label="b" group="Parameters" min=-1 max=1 step=0.01 default=0
uniform float uAttractorC; // @ui label="c" group="Parameters" min=-1 max=1 step=0.01 default=0
uniform float uAttractorD; // @ui label="d" group="Parameters" min=-1 max=1 step=0.01 default=0

// How far the parameters wander on their own, slowly, so the shape breathes.
uniform float uAttractorDrift; // @ui label="Drift" group="Parameters" min=0 max=1 step=0.01 default=0.15

// How fast the points travel along the flows. Maps take one step a tick
// whatever this is.
uniform float uAttractorSpeed; // @ui label="Speed" group="Motion" min=0 max=3 step=0.01 default=1

// How long a strand is: each strand is a run of points riding one after
// another along a single path, up to two laps of the attractor long. 0
// scatters every point on its own, which shows the attractor as dust.
uniform float uAttractorTrail; // @ui label="Trail" group="Motion" min=0 max=1 step=0.01 default=0.35

// How fast the 3D cloud turns about its axis, in turns a minute.
uniform float uAttractorTurn; // @ui label="Turn" group="View" min=-3 max=3 step=0.05 default=0.8

// How far the view looks down onto the cloud, in radians.
uniform float uAttractorElevation; // @ui label="Elevation" group="View" min=-1.2 max=1.2 step=0.01 default=0.25

// How much of the frame the cloud fills.
uniform float uAttractorSize; // @ui label="Size" group="View" min=0.4 max=1.6 step=0.01 default=1

// How far the pointer turns and tips the view. 0 ignores it.
uniform float uAttractorPointer; // @ui label="Pointer" group="View" min=0 max=1 step=0.01 default=0.5

// How bright the cloud is overall.
uniform float uAttractorExposure; // @ui label="Exposure" group="Look" min=0.1 max=4 step=0.01 default=1

// How much a point's brightness follows its speed: 0 shows raw density,
// with burnt-out crowds where paths slow down; 1 draws every stretch of a
// path equally bright.
uniform float uAttractorEvenness; // @ui label="Evenness" group="Look" min=0 max=1 step=0.01 default=0.6

// How much the far side of the cloud fades, which gives it depth.
uniform float uAttractorDepth; // @ui label="Depth" group="Look" min=0 max=1 step=0.01 default=0.55

// The width of a point, in pixels on a frame 1080 pixels high.
uniform float uAttractorGrain; // @ui label="Grain" group="Look" min=0.6 max=4 step=0.05 default=1.4

// The colour of the dust.
uniform vec3 uAttractorInk; // @ui label="Ink" group="Look" default=#e6e2d8

// Picks another scatter of starting points.
uniform int uAttractorSeed; // @ui label="Seed" group="System" min=0 max=999 default=1

// The eight attractors, by their place in the menu.
const int LORENZ = 0;
const int ROSSLER = 1;
const int AIZAWA = 2;
const int THOMAS = 3;
const int HALVORSEN = 4;
const int CLIFFORD = 5;
const int DE_JONG = 6;
const int CUSTOM = 7;

// How many steps a newly placed point is run before it is shown, so it has
// fallen onto the attractor and forgotten where it started. Low quality runs
// fewer, which leaves a faint haze for the first seconds.
#if PASS_QUALITY == 1
const int SETTLE_STEPS = 160;
#else
const int SETTLE_STEPS = 80;
#endif

// How many steps carry a strand's points apart along their shared path.
const int SPREAD_STEPS = 48;

// How many points make one strand: a short stretch of a single path, drawn
// as a line of dots. 524288 points make 1024 strands.
const int STRAND_POINTS = 512;

// How long a strand lives, in seconds, before it is reborn elsewhere: the
// shortest life, and how much longer a strand may live at random. A path's
// own small errors grow chaotically, so a strand that lived for ever would
// slowly fray into dust.
const float LIFE_SHORTEST = 9.0;
const float LIFE_SPREAD = 9.0;

// A turn in radians.
const float TAU = 6.2831853;

// One parameter, moved from its classic value toward `low` as the control
// goes to -1 and toward `high` as it goes to 1.
float vary(float classic, float low, float high, float control) {
  // Below 0, slide toward the low end; above 0, toward the high end.
  return control < 0.0 ? mix(classic, low, -control) : mix(classic, high, control);
}

// The four controls with the slow drift added. Each wanders on its own slow
// sine, so the four never line up; drift never pushes past the control's
// range. `time` is the simulation's own clock.
vec4 drifted(float time) {
  // Periods of about 90 to 140 seconds, far slower than any motion.
  vec4 wander = sin(time * vec4(0.07, 0.053, 0.061, 0.045) + vec4(0.0, 1.7, 3.1, 4.4));
  // Half the control's range at full drift, kept inside -1..1.
  return clamp(vec4(uAttractorA, uAttractorB, uAttractorC, uAttractorD) + 0.5 * uAttractorDrift * wander, -1.0, 1.0);
}

// The parameters of the chosen attractor, from the four controls. The
// ranges keep each system chaotic and bounded across the whole slider.
vec4 parametersFor(int type, vec4 control) {
  if (type == LORENZ) {
    // Lorenz: sigma (how fast x follows y), rho (the heating, which sets
    // the size) and beta (the shape of the cells). Classic 10, 28, 8/3.
    // Rho stays above 25, where the butterfly is the only attractor.
    return vec4(vary(10.0, 6.0, 16.0, control.x), vary(28.0, 25.0, 45.0, control.y), vary(2.6667, 1.5, 3.0, control.z), 0.0);
  }
  if (type == ROSSLER) {
    // Rössler: a (the outward spiral), b and c (how high and how often the
    // band folds up). Classic 0.2, 0.2, 5.7.
    return vec4(vary(0.2, 0.1, 0.26, control.x), vary(0.2, 0.05, 1.0, control.y), vary(5.7, 4.0, 9.0, control.z), 0.0);
  }
  if (type == AIZAWA) {
    // Aizawa: a, b (the sphere's size and opening), d (the spin about the
    // axis) and e (how tightly the tube at the top is drawn in). Classic
    // 0.95, 0.7, 3.5, 0.25; c = 0.6 and f = 0.1 stay fixed in aizawaFlow.
    return vec4(vary(0.95, 0.75, 1.0, control.x), vary(0.7, 0.62, 0.8, control.y), vary(3.5, 2.0, 5.0, control.z), vary(0.25, 0.12, 0.4, control.w));
  }
  if (type == THOMAS) {
    // Thomas: b, the friction. Lower wanders further through the lattice
    // of cells; higher splits the attractor in two. Classic 0.19.
    return vec4(vary(0.19, 0.15, 0.21, control.x), 0.0, 0.0, 0.0);
  }
  if (type == HALVORSEN) {
    // Halvorsen: a, the friction on each axis. Classic 1.89.
    return vec4(vary(1.89, 1.3, 2.3, control.x), 0.0, 0.0, 0.0);
  }
  if (type == CLIFFORD) {
    // Clifford: a, b (the frequencies of the sines), c, d (the weights of
    // the cosines). Classic -1.4, 1.6, 1.0, 0.7.
    return vec4(-1.4, 1.6, 1.0, 0.7) + control * vec4(0.6, 0.6, 0.5, 0.4);
  }
  if (type == DE_JONG) {
    // De Jong: four frequencies. Classic 1.4, -2.3, 2.4, -2.1.
    return vec4(1.4, -2.3, 2.4, -2.1) + control * 0.6;
  }
  // Custom, Lorenz's 1984 circulation model: a (damping of the westerly
  // wind), b (how strongly it carries the eddies), F and G (the two
  // forcings). Classic 0.25, 4, 8, 1.
  return vec4(vary(0.25, 0.2, 0.32, control.x), vary(4.0, 3.0, 5.0, control.y), vary(8.0, 6.0, 9.0, control.z), vary(1.0, 0.6, 1.4, control.w));
}

// The velocity of a flow at a point: how fast and which way it moves.
vec3 flowVelocity(int type, vec3 p, vec4 k) {
  if (type == LORENZ) {
    // Convection in a heated layer: x the roll's speed, y and z its
    // temperature differences.
    return vec3(k.x * (p.y - p.x), p.x * (k.y - p.z) - p.y, p.x * p.y - k.z * p.z);
  }
  if (type == ROSSLER) {
    // A spiral in x and y that z lifts and folds back once it passes c.
    return vec3(-p.y - p.z, p.x + k.x * p.y, k.y + p.z * (p.x - k.z));
  }
  if (type == AIZAWA) {
    // A spin about z (rate d), drawn up a central tube and spread over a
    // sphere by the cubic terms. c = 0.6 and f = 0.1.
    float radiusSquared = p.x * p.x + p.y * p.y;
    return vec3(
      (p.z - k.y) * p.x - k.z * p.y,
      k.z * p.x + (p.z - k.y) * p.y,
      0.6 + k.x * p.z - p.z * p.z * p.z / 3.0 - radiusSquared * (1.0 + k.w * p.z) + 0.1 * p.z * p.x * p.x * p.x
    );
  }
  if (type == THOMAS) {
    // Each axis pushed by the sine of the next and slowed by friction b:
    // a point wanders through a lattice of cells.
    return sin(p.yzx) - k.x * p;
  }
  if (type == HALVORSEN) {
    // Three-fold symmetric: each axis pulled down by the other two and by
    // the square of the next.
    return vec3(
      -k.x * p.x - 4.0 * p.y - 4.0 * p.z - p.y * p.y,
      -k.x * p.y - 4.0 * p.z - 4.0 * p.x - p.z * p.z,
      -k.x * p.z - 4.0 * p.x - 4.0 * p.y - p.x * p.x
    );
  }
  // Custom, Lorenz 1984: x the westerly wind, y and z an eddy's two phases.
  return vec3(
    -p.y * p.y - p.z * p.z - k.x * p.x + k.x * k.z,
    p.x * p.y - k.y * p.x * p.z - p.y + k.w,
    k.y * p.x * p.y + p.x * p.z - p.z
  );
}

// One step of a map: the next point of the sequence. Maps live in the
// plane, so z stays 0.
vec3 mapStep(int type, vec3 p, vec4 k) {
  if (type == CLIFFORD) {
    // Clifford Pickover's map: a sine of the other axis plus a cosine of
    // its own.
    return vec3(sin(k.x * p.y) + k.z * cos(k.x * p.x), sin(k.y * p.x) + k.w * cos(k.y * p.y), 0.0);
  }
  // Peter de Jong's map: a sine of one axis less a cosine of the other.
  return vec3(sin(k.x * p.y) - cos(k.y * p.x), sin(k.z * p.x) - cos(k.w * p.y), 0.0);
}

// Whether the type is one of the two maps rather than a flow.
bool isMap(int type) {
  return type == CLIFFORD || type == DE_JONG;
}

// One step of fourth-order Runge-Kutta: sample the velocity four times
// across the step and take their weighted average. Far more accurate than
// a single Euler step, which spirals out of a chaotic flow.
vec3 rungeKutta(int type, vec3 p, vec4 k, float h) {
  // The velocity at the start.
  vec3 k1 = flowVelocity(type, p, k);
  // At the middle, reached with the first estimate.
  vec3 k2 = flowVelocity(type, p + 0.5 * h * k1, k);
  // At the middle again, reached with the second.
  vec3 k3 = flowVelocity(type, p + 0.5 * h * k2, k);
  // At the end, reached with the third.
  vec3 k4 = flowVelocity(type, p + h * k3, k);
  // Weight the middle twice, as Simpson's rule does.
  return p + h / 6.0 * (k1 + 2.0 * k2 + 2.0 * k3 + k4);
}

// The attractor's centre (xyz) and radius (w) in its own units, measured
// once from long runs at the classic parameters; Lorenz and Rössler grow
// with their main parameter, so their fit follows it. For the maps the
// bounds are exact: every term is a sine or cosine.
vec4 fitFor(int type, vec4 k) {
  if (type == LORENZ) {
    // The wings sit around z = 0.89 rho and reach about rho from there.
    return vec4(0.0, 0.0, 0.89 * k.y, 1.02 * k.y);
  }
  if (type == ROSSLER) {
    // The band sits low with spikes above; it scales with c.
    float scale = k.z / 5.7;
    return vec4(1.1, -1.5, 6.0 * scale, 14.0 * scale);
  }
  if (type == AIZAWA) {
    // A sphere about 1.5 across, a little above the origin.
    return vec4(0.0, 0.0, 0.74, 1.5);
  }
  if (type == THOMAS) {
    // Symmetric about the origin, about four across each axis.
    return vec4(0.0, 0.0, 0.0, 4.6);
  }
  if (type == HALVORSEN) {
    // Three lobes about the diagonal, centred below the origin.
    return vec4(-2.9, -2.9, -2.9, 12.0);
  }
  if (type == CLIFFORD) {
    // x stays within 1 + |c| of 0 and y within 1 + |d|.
    return vec4(0.0, 0.0, 0.0, 1.0 + max(abs(k.z), abs(k.w)));
  }
  if (type == DE_JONG) {
    // Both axes stay within 2 of 0.
    return vec4(0.0, 0.0, 0.0, 2.0);
  }
  // Custom: the circulation's wind sits near x = 0.9.
  return vec4(0.9, 0.1, 0.07, 2.3);
}

// The axis the cloud turns about: the attractor's own axis of symmetry.
vec3 axisFor(int type) {
  // Thomas and Halvorsen are symmetric about the diagonal.
  if (type == THOMAS || type == HALVORSEN) {
    return vec3(0.57735);
  }
  // Lorenz 1984's eddies turn about the wind, x.
  if (type == CUSTOM) {
    return vec3(1.0, 0.0, 0.0);
  }
  // The rest stand on z.
  return vec3(0.0, 0.0, 1.0);
}

// How much simulated time passes per second at Speed 1, so every flow loops
// at a calm pace of a few seconds a lap.
float paceFor(int type) {
  if (type == LORENZ) return 0.15;
  if (type == ROSSLER) return 1.0;
  if (type == AIZAWA) return 0.35;
  if (type == THOMAS) return 1.6;
  if (type == HALVORSEN) return 0.2;
  return 0.6;
}

// The longest step RK4 takes on each flow, safely inside its stability
// limit. Used to settle new points quickly.
float settleStepFor(int type) {
  if (type == LORENZ) return 0.01;
  if (type == ROSSLER) return 0.05;
  if (type == AIZAWA) return 0.03;
  if (type == THOMAS) return 0.15;
  if (type == HALVORSEN) return 0.01;
  return 0.03;
}

// A typical speed of a point on each attractor, in its units per unit of
// its time (from the same long runs), so speed can be weighed.
float typicalSpeedFor(int type, vec4 fit) {
  if (type == LORENZ) return 96.0 * fit.w / 28.5;
  if (type == ROSSLER) return 8.7 * fit.w / 14.0;
  if (type == AIZAWA) return 2.6;
  if (type == THOMAS) return 0.72;
  if (type == HALVORSEN) return 38.0;
  // The maps' "speed" is the length of a jump, typically about a radius.
  if (isMap(type)) return fit.w;
  return 5.2;
}

// A random place near the attractor's centre, from a number naming the
// strand (or point) and a salt that changes with each life.
vec3 randomStart(int type, vec4 fit, float name, float salt) {
  // Three unrelated random numbers, -1 to 1.
  vec3 random = vec3(
    hash(vec2(name, salt + 0.5)),
    hash(vec2(name + 0.25, salt + 7.5)),
    hash(vec2(name + 0.75, salt + 13.5))
  ) * 2.0 - 1.0;
  // Maps start anywhere in their bounds, in the plane.
  if (isMap(type)) {
    return vec3(random.xy * fit.w, 0.0);
  }
  // Aizawa also keeps a resting point under its sphere; starting in the
  // upper half keeps points off it.
  if (type == AIZAWA) {
    return vec3(random.xy * 0.4, 0.3 + 0.5 * abs(random.z));
  }
  // Flows start within a third of the radius of the centre.
  return fit.xyz + random * fit.w * 0.33;
}

// Run a point forward `count` steps of length `h` (`count` at most
// SETTLE_STEPS): a map applies itself, a flow takes RK4 steps.
vec3 runForward(int type, vec3 p, vec4 k, int count, float h) {
  for (int index = 0; index < SETTLE_STEPS; index++) {
    // Stop once enough steps are taken.
    if (index >= count) {
      break;
    }
    // One step of the map or of the flow.
    p = isMap(type) ? mapStep(type, p, k) : rungeKutta(type, p, k, h);
  }
  return p;
}

// Where a newly born point starts: a random place run onto the attractor,
// then, for a strand, carried `lead` of simulated time further along the
// path, so the strand's points lie one after another along it.
vec3 birthPlace(int type, vec4 fit, vec4 k, float name, float salt, float lead) {
  // Land on the attractor.
  vec3 p = runForward(type, randomStart(type, fit, name, salt), k, SETTLE_STEPS, settleStepFor(type));
  // Then move ahead along the path in equal steps. A map ignores this.
  return isMap(type) ? p : runForward(type, p, k, SPREAD_STEPS, lead / float(SPREAD_STEPS));
}

// Which life a strand is in, and how far through it (0 to 1), at a time.
// Each strand has its own length of life and its own starting phase, so
// rebirths are spread out and never happen together.
vec2 lifeOf(float strand, float time) {
  // This strand's life, in seconds.
  float life = LIFE_SHORTEST + LIFE_SPREAD * hash(vec2(strand, 91.5));
  // The count of lives so far, offset by a random phase.
  float lives = time / life + hash(vec2(strand, 47.5));
  // The whole part numbers the life, the rest is how far through it.
  return vec2(floor(lives), fract(lives));
}

void main() {
  // State: xyz the point's position in the attractor's own units; w names
  // the attractor it belongs to (its menu place) plus 8 times the life its
  // strand is in (counted modulo 4096), so a change of attractor or a new
  // life is noticed and the point is born again.
  float index = float(gl_VertexID);
  // The strand this point belongs to, and its place along it, 0 the tail
  // to 1 the head.
  float strand = floor(index / float(STRAND_POINTS));
  float along = mod(index, float(STRAND_POINTS)) / float(STRAND_POINTS - 1);
  // The seed shifts every random draw.
  float seed = float(uAttractorSeed) * 31.0;
  // The parameters as they are at this moment of the simulation's clock.
  vec4 parameters = parametersFor(uAttractorType, drifted(uTime));
  // Where this attractor sits and how big it is.
  vec4 fit = fitFor(uAttractorType, parameters);
  // Which life the strand is in and how far through it.
  vec2 life = lifeOf(strand, uTime);
  // The label the state carries for this attractor and life.
  float label = float(uAttractorType) + 8.0 * mod(life.x, 4096.0);
  // How far ahead of the tail this point rides, in simulated time: up to
  // two laps of the attractor at a full Trail. At Trail 0 the strand
  // falls apart into independent points (dust).
  float lead = along * uAttractorTrail * 9.0 * paceFor(uAttractorType);
  // A strand's points share their random start; dust points each have
  // their own. A map has no path between its points, so it is always dust.
  float name = uAttractorTrail > 0.0 && !isMap(uAttractorType) ? strand : index;

  if (uStep >= 0) {
    // The point as it was, or nothing yet at the start.
    vec3 p = aState.xyz;
    // Step it: the map once, or the flow by RK4 for this tick's share of
    // the simulated time.
    vec3 next = isMap(uAttractorType)
      ? mapStep(uAttractorType, p, parameters)
      : rungeKutta(uAttractorType, p, parameters, uDelta * paceFor(uAttractorType) * uAttractorSpeed);

    // How far from the centre it now is, in radii. NaN fails every
    // comparison, so `!(away < 3.0)` also catches a non-finite point.
    float away = length(next - fit.xyz) / fit.w;
    // A flow point all but standing still has fallen onto a fixed point
    // and would sit there as a bright dot.
    float speed = isMap(uAttractorType) ? 1.0 : length(flowVelocity(uAttractorType, next, parameters)) / typicalSpeedFor(uAttractorType, fit);
    // Born again at the start, at the end of a life, when the attractor
    // changes, or when the point has escaped or stalled.
    bool reborn = uStep == 0 || abs(aState.w - label) > 0.5 || !(away < 3.0) || !(speed > 0.002);
    if (reborn) {
      // A new place, salted by the life so each life starts elsewhere.
      next = birthPlace(uAttractorType, fit, parameters, name, seed + life.x * 0.37, lead);
    }
    // Keep the state finite whatever happened.
    next = clamp(next, fit.xyz - fit.w * 4.0, fit.xyz + fit.w * 4.0);
    vState = vec4(next, label);
    return;
  }

  // Draw. A point not yet moved to this attractor is hidden.
  if (abs(mod(aState.w, 8.0) - float(uAttractorType)) > 0.5) {
    // Outside the frame and of no size.
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    gl_PointSize = 0.0;
    vColor = vec4(0.0);
    return;
  }

  // The point relative to the centre, in radii.
  vec3 local = (aState.xyz - fit.xyz) / fit.w;

  // The axis the cloud turns about, and two directions across it.
  vec3 axis = axisFor(uAttractorType);
  // Any direction not along the axis gives the first; the second is square
  // to both.
  vec3 across = normalize(cross(axis, abs(axis.x) > 0.9 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0)));
  vec3 beyond = cross(axis, across);
  // The point in that frame: two sideways coordinates and a height.
  vec3 framed = vec3(dot(local, across), dot(local, beyond), dot(local, axis));

  // The pointer, from the middle where it rests, scaled by its control.
  vec2 pointer = (uMouse - 0.5) * uAttractorPointer;
  // The turn about the axis: the slow spin plus the pointer's sideways pull.
  float turn = uTime * uAttractorTurn * TAU / 60.0 + pointer.x * 2.0;
  // How far the view looks down: the control plus the pointer's height.
  float elevation = uAttractorElevation - pointer.y * 1.2;

  // Turn about the axis (sideways x, depth y).
  vec2 turned = mat2(cos(turn), sin(turn), -sin(turn), cos(turn)) * framed.xy;
  // Tip the view: height and depth trade places as it looks down.
  vec2 screen = vec2(turned.x, framed.z * cos(elevation) - turned.y * sin(elevation));
  float depth = framed.z * sin(elevation) + turned.y * cos(elevation);
  if (isMap(uAttractorType)) {
    // A map is a flat picture: drawn as it is, x across and y up, turned
    // only by the pointer, a little, in its own plane.
    screen = mat2(cos(pointer.x), sin(pointer.x), -sin(pointer.x), cos(pointer.x)) * local.xy;
    depth = 0.0;
  }

  // Into the frame: 0.85 of the half height at Size 1, the same scale
  // across as up so the shape is not stretched.
  vec2 place = screen * 0.85 * uAttractorSize;
  place.x *= uResolution.y / uResolution.x;
  gl_Position = vec4(place, 0.0, 1.0);

  // Point width in real pixels, never under one, so it always lands.
  float width = max(1.0, uAttractorGrain * uResolution.y / 1080.0);
  gl_PointSize = width;

  // How fast the point moves, against the attractor's typical speed: the
  // flow's velocity, or the length of the map's next jump.
  float speed = isMap(uAttractorType)
    ? length(mapStep(uAttractorType, aState.xyz, parameters) - aState.xyz)
    : length(flowVelocity(uAttractorType, aState.xyz, parameters));
  float relativeSpeed = clamp(speed / typicalSpeedFor(uAttractorType, fit), 0.05, 8.0);
  // Points crowd where paths slow down; weighing each by its speed evens
  // the crowds out, as far as the Evenness control asks.
  float weight = pow(relativeSpeed, uAttractorEvenness);

  // Far points fade, near ones keep their light. depth runs about -1
  // (near) to 1 (far).
  float nearness = clamp(0.5 - 0.5 * depth, 0.0, 1.0);
  float fade = mix(1.0, 0.25 + 0.75 * nearness, uAttractorDepth);

  // A strand fades in after its birth and out before its rebirth, over a
  // tenth of its life each, so nothing pops. Its tail is fainter than its
  // head, which shows which way the flow runs.
  float lifeFade = smoothstep(0.0, 0.1, life.y) * smoothstep(1.0, 0.9, life.y);
  float taper = isMap(uAttractorType) ? 1.0 : mix(1.0, mix(0.2, 1.0, along), step(0.0001, uAttractorTrail));

  // Share the light out so the whole cloud is about as bright at any size
  // of frame or point: the frame's pixels over the points' total area.
  float share = uResolution.x * uResolution.y / (float(uParticleCount) * width * width);
  // 0.2 sets the overall level: clear grey lines at Exposure 1.
  float brightness = 0.2 * uAttractorExposure * share * weight * fade * lifeFade * taper;

  // The dust's colour; points add, so crowds grow brighter.
  vColor = vec4(uAttractorInk, brightness);
}
