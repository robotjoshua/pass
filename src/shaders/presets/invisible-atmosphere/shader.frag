/**
 * @name Invisible Atmosphere
 * @what Makes air visible. Warm air rises in plumes from the bright parts
 *       of the picture, from burners along the bottom and from the
 *       pointer, and the picture is seen through it the way a laboratory
 *       schlieren or shadowgraph system sees it: every shimmer of heat
 *       becomes light and shade in relief.
 * @how  The air is a grid fluid in the Boussinesq approximation: warm air
 *       is pushed upward in proportion to how much warmer it is than the
 *       room. Each step carries velocity and temperature along the flow by
 *       looking back along it (semi-Lagrangian advection), adds the lift,
 *       a little vorticity confinement to keep the swirls, cooling and
 *       heating, and takes one Jacobi step toward the pressure that keeps
 *       the flow from compressing, so the air is only nearly
 *       incompressible. The temperature is rounded to the half-float grid
 *       at random, so slow cooling adds up. Warmer air has a lower
 *       refractive index; the picture is shifted by that index's slope and
 *       lit by the slope across a knife edge (schlieren) or by its
 *       curvature (shadowgraph).
 *       The response is graded (a power below one) rather than linear, so
 *       faint air high in a plume shows beside the hot core. Burners puff
 *       and sway on slow noise, which a real flame does with no help, and
 *       the room's stirring is drifting curl noise, not resolved turbulence.
 * @interview Schlieren imaging turns the slope of air's refractive index
 *            into brightness, so I simulate buoyant warm air as a grid
 *            fluid and shade the picture by the temperature gradient across
 *            a virtual knife edge.
 * @simulate 8 0.375
 * @outputs Image, Temperature, Velocity
 */

#include "noise.glsl"
#include "color.glsl"
#include "half-float.glsl"

// What heats the air: the bright parts of the picture (lamps, the sun,
// white paper in light), its dark parts (dark things in sunlight soak up
// heat), or only the burners.
uniform int uAtmosphereSource; // @ui label="Heat from" group="Heat" options="Bright parts,Dark parts,Burners only" default=0

// Where in the picture's brightness heating starts: only what is brighter
// than this (or, for dark parts, darker than its opposite) gives off heat.
uniform float uAtmosphereThreshold; // @ui label="Threshold" group="Heat" min=0.5 max=0.99 step=0.005 default=0.88

// How hot the heated parts of the picture make the air, on the temperature
// scale where 0 is the room and 0.5 boils water.
uniform float uAtmosphereHeat; // @ui label="Heat" group="Heat" min=0 max=0.6 step=0.005 default=0.25

// How many burners stand along the bottom of the frame, each sending up a
// thin plume like a candle's.
uniform int uAtmosphereBurners; // @ui label="Burners" group="Heat" min=0 max=5 default=2

// How much heat the pointer gives off, like a warm hand, once it moves away
// from the middle. 0 ignores it.
uniform float uAtmospherePointer; // @ui label="Pointer" group="Heat" min=0 max=1 step=0.01 default=0.6

// Picks the burners' places and the starting shimmer.
uniform int uAtmosphereSeed; // @ui label="Seed" group="Heat" min=0 max=999 default=3

// How strongly warm air rises, in frame heights a second squared for each
// unit of temperature.
uniform float uAtmosphereBuoyancy; // @ui label="Buoyancy" group="Air" min=0 max=6 step=0.05 default=3

// How quickly warm air gives its heat to the room, a share a second.
uniform float uAtmosphereCooling; // @ui label="Cooling" group="Air" min=0 max=2 step=0.01 default=0.15

// How strongly small swirls are kept alive: more curls the plumes into
// turbulence, 0 lets them rise smoothly.
uniform float uAtmosphereSwirl; // @ui label="Swirl" group="Air" min=0 max=1 step=0.01 default=0.5

// How restless the room's air is: slow stirring that makes plumes wander
// and break up. 0 is perfectly still air.
uniform float uAtmosphereUnrest; // @ui label="Unrest" group="Air" min=0 max=1 step=0.01 default=0.5

// A slow side draught, in frame heights a second: plus blows right.
uniform float uAtmosphereDraught; // @ui label="Draught" group="Air" min=-0.3 max=0.3 step=0.005 default=0

// How the air is seen: through a knife edge (light and shade across one
// direction), a two-colour filter in place of the knife edge, or as a
// shadowgraph (bright and dark lines where the slope bends).
uniform int uAtmosphereImaging; // @ui label="Imaging" group="Optics" options="Knife edge,Two-colour filter,Shadowgraph" default=0

// How sensitive the optics are: how much light and shade a given slope makes.
uniform float uAtmosphereSensitivity; // @ui label="Sensitivity" group="Optics" min=0 max=2 step=0.01 default=0.8

// Which way the knife edge cuts, in degrees: 0 shows slopes across the frame.
uniform float uAtmosphereKnifeAngle; // @ui label="Knife angle" group="Optics" min=0 max=180 step=1 default=0

// How far the warm air shifts the picture seen through it.
uniform float uAtmosphereRefraction; // @ui label="Refraction" group="Optics" min=0 max=1 step=0.01 default=0.35

// How much of the picture shows. 0 is the flat grey field of a laboratory
// schlieren photograph, with only the air drawn on it.
uniform float uAtmospherePicture; // @ui label="Picture" group="Optics" min=0 max=1 step=0.01 default=1

// The two colours of the two-colour filter, either side of the slope.
uniform vec3 uAtmosphereWarmColor; // @ui label="Warm filter" group="Optics" default=#c8a46a
uniform vec3 uAtmosphereCoolColor; // @ui label="Cool filter" group="Optics" default=#5f7488

// The most a temperature can reach, and the coldest, on the room scale.
// Keeps a runaway heat source from ever growing without limit.
const float HOTTEST = 1.0;
const float COLDEST = -0.5;

// The fastest the air may move, in frame heights a second.
const float FASTEST = 2.0;

// How quickly heated parts bring the air to their temperature, a share a second.
const float HEATING_RATE = 6.0;

// How much heat spreads between neighbouring cells each second, as a
// diffusion rate in frame heights squared a second: small, so plumes stay sharp.
const float HEAT_DIFFUSION = 0.00004;

// How much the air's motion is damped, a share a second: a stand-in for
// the viscosity a grid this coarse cannot resolve.
const float DRAG = 0.25;

// How wide the band of calm air along the open edges is, in frame heights,
// and how quickly it calms the flow there, a share a second.
const float SPONGE_WIDTH = 0.08;
const float SPONGE_RATE = 4.0;

// The radius of a burner's flame and of the pointer's warm spot, in frame
// heights. A burner is never narrower than two and a half state cells, so
// its plume survives the grid at every quality.
const float BURNER_RADIUS = 0.028;
const float POINTER_RADIUS = 0.03;

// The stray light added under the shading, as light: about a third of the
// way to mid grey on screen, so the air shows over dark parts too.
const float FLARE = 0.07;

// The most burners there can be.
const int MAX_BURNERS = 5;

// Read the first state at a whole cell, held inside the grid: velocity in
// x and y, then temperature.
vec4 stateAt(ivec2 cell, ivec2 size) {
  return texelFetch(uState, clamp(cell, ivec2(0), size - 1), 0);
}

// Read the second state at a whole cell: swirl (vorticity), then pressure.
vec4 secondAt(ivec2 cell, ivec2 size) {
  return texelFetch(uState2, clamp(cell, ivec2(0), size - 1), 0);
}

// Where burner number `index` stands, across the frame in frame heights.
float burnerPlace(int index, float aspect) {
  // Evenly spread across the width, then nudged by the seed.
  float spread = (float(index) + 0.5) / float(max(uAtmosphereBurners, 1));
  float nudge = (hash(vec2(float(index), float(uAtmosphereSeed))) - 0.5) * 0.6 / float(max(uAtmosphereBurners, 1));
  return (spread + nudge) * aspect;
}

// The temperature the heat sources hold the air at, at a place in frame
// heights and a moment. 0 where nothing heats.
float sourceHeat(vec2 point, vec2 uv, float aspect, float time) {
  // The picture's brightness here: luminance, perceived brightness.
  // It is averaged over four points a state cell apart, so a hard edge in
  // the picture heats the air with a soft edge the grid can carry, rather
  // than one that shows the grid's steps.
  vec2 spread = 0.5 / vec2(textureSize(uState, 0));
  vec3 picture = textureLod(uInput, uv + spread, 0.0).rgb + textureLod(uInput, uv - spread, 0.0).rgb;
  picture += textureLod(uInput, uv + vec2(spread.x, -spread.y), 0.0).rgb + textureLod(uInput, uv - vec2(spread.x, -spread.y), 0.0).rgb;
  float brightness = luminance(picture * 0.25);
  // The parts past the threshold heat, rising smoothly to full heat.
  float fromPicture = 0.0;
  if (uAtmosphereSource == 0) {
    fromPicture = smoothstep(uAtmosphereThreshold, min(uAtmosphereThreshold + 0.08, 1.0), brightness);
  } else if (uAtmosphereSource == 1) {
    fromPicture = smoothstep(uAtmosphereThreshold, min(uAtmosphereThreshold + 0.08, 1.0), 1.0 - brightness);
  }
  float heat = fromPicture * uAtmosphereHeat;

  // The burners, low in the frame. Each flickers and puffs in strength and
  // sways in place, which is what makes a real flame's plume rise in
  // thermals, waver and break into eddies.
  float radius = max(BURNER_RADIUS, 2.5 / float(textureSize(uState, 0).y));
  for (int index = 0; index < MAX_BURNERS; index++) {
    if (index >= uAtmosphereBurners) {
      continue;
    }
    // A quick random flicker for this burner, 0 to 1.
    float flicker = valueNoise(vec2(time * 2.3, float(index) * 7.0 + float(uAtmosphereSeed)));
    // A slower puffing, about once a second: strong breaths send up
    // separate thermals, weak ones let the column thin.
    float puff = smoothstep(0.25, 0.75, valueNoise(vec2(time * 0.9, float(index) * 13.0 + float(uAtmosphereSeed) * 0.7)));
    // A slow sway from side to side.
    float sway = valueNoise(vec2(time * 0.4, float(index) * 3.0 + float(uAtmosphereSeed) * 1.3)) - 0.5;
    // The flame's place.
    vec2 flame = vec2(burnerPlace(index, aspect) + sway * 0.04 + (flicker - 0.5) * 0.006, 0.06);
    // A round hot spot, hotter than the picture's heat.
    vec2 fromFlame = (point - flame) / radius;
    heat = max(heat, 0.8 * mix(0.45, 1.0, puff) * mix(0.85, 1.0, flicker) * exp(-dot(fromFlame, fromFlame)));
  }

  // The pointer is a warm hand, once it has left the middle, where PASS
  // reports it before it has ever moved.
  vec2 fromMiddle = uMouse - 0.5;
  if (uAtmospherePointer > 0.0 && dot(fromMiddle, fromMiddle) > 0.000004) {
    vec2 fromPointer = (point - vec2(uMouse.x * aspect, uMouse.y)) / POINTER_RADIUS;
    heat = max(heat, 0.35 * uAtmospherePointer * exp(-dot(fromPointer, fromPointer)));
  }
  return heat;
}

// A response that follows its input near 0 and levels off toward -1 and 1
// for large inputs, the way a knife edge passes all the light or none. It
// is written out rather than using tanh, which some GPU drivers get wrong.
float softLimit(float value) {
  return value / sqrt(1.0 + value * value);
}

void main() {
  // The second state is written only in steps, but every way out of main
  // gives it a value, so no draw leaves an output undefined.
  fragState2 = vec4(0.0);

  // Width over height, so distances are the same both ways.
  float aspect = uResolution.x / uResolution.y;

  // The state's size in cells, which is not the frame's, and one cell in
  // frame heights.
  ivec2 size = textureSize(uState, 0);
  float cellSize = 1.0 / float(size.y);

  // ---- Step 0: the starting state ----
  if (uStep == 0) {
    // This cell's place in frame heights.
    vec2 point = vec2(vUv.x * aspect, vUv.y);
    // Start with the air above each source already warm in loose wisps,
    // so the first frame shows plumes rather than still air: sample the
    // sources a little below, fading with height, broken up by noise.
    float warmth = sourceHeat(point, vUv, aspect, 0.0);
    for (int below = 1; below <= 6; below++) {
      // How far below, and the shimmer that breaks the rising column up.
      float drop = float(below) * 0.035;
      float shimmer = fbm(point * vec2(9.0, 4.0) + float(uAtmosphereSeed) * 1.7 - vec2(0.0, float(below)));
      // A gently swaying column above each source.
      vec2 sway = vec2(0.012 * sin(point.y * 18.0 + float(uAtmosphereSeed)), drop);
      vec2 belowPoint = point - sway;
      warmth = max(warmth, sourceHeat(belowPoint, vec2(belowPoint.x / aspect, belowPoint.y), aspect, 0.0) * (1.0 - float(below) / 7.0) * smoothstep(0.35, 0.6, shimmer));
    }
    // Still air, at those temperatures; no swirl and no pressure yet.
    fragColor = vec4(0.0, 0.0, warmth, 0.0);
    fragState2 = vec4(0.0);
    return;
  }

  // ---- A step: move the air on by one step ----
  if (uStep > 0) {
    // This cell, its place in frame heights and the step's length.
    ivec2 cell = ivec2(gl_FragCoord.xy);
    vec2 point = vec2(vUv.x * aspect, vUv.y);
    float dt = uDelta;

    // The four neighbours of the first state: right, left, up, down.
    vec4 here = stateAt(cell, size);
    vec4 right = stateAt(cell + ivec2(1, 0), size);
    vec4 left = stateAt(cell - ivec2(1, 0), size);
    vec4 up = stateAt(cell + ivec2(0, 1), size);
    vec4 down = stateAt(cell - ivec2(0, 1), size);
    // And of the second: swirl and pressure.
    vec4 secondHere = secondAt(cell, size);
    vec4 secondRight = secondAt(cell + ivec2(1, 0), size);
    vec4 secondLeft = secondAt(cell - ivec2(1, 0), size);
    vec4 secondUp = secondAt(cell + ivec2(0, 1), size);
    vec4 secondDown = secondAt(cell - ivec2(0, 1), size);

    // Advection: the air now here was a step ago upstream, so take the
    // velocity and temperature from there. The step from frame heights to
    // the state's 0-1 divides across by the aspect.
    vec2 cameFrom = vUv - here.xy * dt / vec2(aspect, 1.0);
    vec4 carried = textureLod(uState, cameFrom, 0.0);
    vec2 velocity = carried.xy;
    float temperature = carried.z;

    // Pressure: push the air down its slope, which takes away the part of
    // the flow that would squeeze or stretch it. Pressure is kept in cells,
    // so the push is the slope across two cells.
    velocity -= 0.5 * vec2(secondRight.y - secondLeft.y, secondUp.y - secondDown.y);

    // Buoyancy: warm air rises, cool air sinks, in proportion to how far
    // it is from room temperature.
    velocity.y += uAtmosphereBuoyancy * temperature * dt;

    // Vorticity confinement: find which way the swirl grows stronger and
    // nudge the air round, sideways to that, in the swirl's own sense.
    // That puts back the small eddies a coarse grid smooths away.
    vec2 swirlSlope = vec2(abs(secondRight.x) - abs(secondLeft.x), abs(secondUp.x) - abs(secondDown.x));
    swirlSlope /= length(swirlSlope) + 1e-5;
    velocity += uAtmosphereSwirl * 8.0 * cellSize * vec2(swirlSlope.y, -swirlSlope.x) * secondHere.x * dt;

    // The room's air is never quite still: a slow, gentle stirring, the
    // curl of drifting noise so it neither piles air up nor thins it,
    // nudges the plumes off their straight paths.
    vec2 stirPoint = point * 4.0 + vec2(uTime * 0.15, -uTime * 0.4);
    float stirRight = valueNoise(stirPoint + vec2(0.05, 0.0));
    float stirLeft = valueNoise(stirPoint - vec2(0.05, 0.0));
    float stirUp = valueNoise(stirPoint + vec2(0.0, 0.05));
    float stirDown = valueNoise(stirPoint - vec2(0.0, 0.05));
    vec2 stir = vec2(stirUp - stirDown, stirLeft - stirRight) / 0.1;
    // Near the floor the air is sheltered, as in any room, so the stirring
    // and the draught fade out below the lowest quarter of the frame and the
    // burners' plumes leave them upright.
    float shelter = smoothstep(0.04, 0.25, vUv.y);
    velocity += uAtmosphereUnrest * 0.2 * stir * shelter * dt;

    // The draught leans everything gently, and drag slows the air.
    velocity.x += (uAtmosphereDraught * shelter - velocity.x) * 0.3 * dt;
    velocity *= exp(-DRAG * dt);

    // Heat spreads a little to the neighbours: the Laplacian, the
    // neighbours' average less this cell, over a cell squared.
    float spread = (right.z + left.z + up.z + down.z - 4.0 * here.z) / (cellSize * cellSize);
    temperature += HEAT_DIFFUSION * spread * dt;
    // Air gives its heat to the room.
    temperature *= exp(-uAtmosphereCooling * dt);
    // The sources bring the air toward their temperature, never cooling it.
    float target = sourceHeat(point, vUv, aspect, uTime);
    temperature += max(target - temperature, 0.0) * (1.0 - exp(-HEATING_RATE * dt));

    // The floor: air cannot pass through the bottom of the frame, so
    // velocity fades to 0 in a thin layer along it, a fiftieth of the frame
    // or a cell and a half, whichever is more. The sides and the top open
    // onto the rest of the room, so warm air can leave and cool air come in.
    velocity *= smoothstep(0.0, max(0.02, 1.5 * cellSize), vUv.y);
    // Along the open sides and top, a band of still room air: the flow there
    // is calmed toward rest, so air leaves and enters quietly instead of
    // jetting along the edge of the grid.
    float edgeDistance = min(min(vUv.x * aspect, (1.0 - vUv.x) * aspect), 1.0 - vUv.y);
    float sponge = 1.0 - smoothstep(0.0, SPONGE_WIDTH, edgeDistance);
    velocity *= exp(-SPONGE_RATE * sponge * dt);
    // Warm air that reaches the band is mixed into the room and loses its
    // heat, so it does not pile up under the top of the frame.
    float spongeCooling = exp(-SPONGE_RATE * sponge * dt);

    // The divergence of the flow, in cells: how much air leaves this cell.
    float divergence = 0.5 * (right.x - left.x + up.y - down.y);
    // One Jacobi step toward the pressure whose slope cancels it: the
    // neighbours' average, less a quarter of the divergence. Along the
    // open sides and top the pressure is held at 0, the room's own.
    float pressure = 0.25 * (secondRight.y + secondLeft.y + secondUp.y + secondDown.y - divergence);
    float open = min(min(float(cell.x), float(size.x - 1 - cell.x)), float(size.y - 1 - cell.y));
    pressure *= step(1.0, open);

    // The swirl here, from the velocities around: how much the air turns,
    // a turn rate in radians a second.
    float swirl = ((right.y - left.y) - (up.x - down.x)) / (2.0 * cellSize);

    // Keep every value in a sane range, so nothing can ever blow up.
    velocity = clamp(velocity, -FASTEST, FASTEST);
    temperature = clamp(temperature * spongeCooling, COLDEST, HOTTEST);
    pressure = clamp(pressure, -40.0, 40.0);
    swirl = clamp(swirl, -400.0, 400.0);

    // The temperature is rounded to the half-float grid at random: a step
    // of cooling or spreading changes it by less than the grid's spacing,
    // so plain rounding would undo every step and warm air would never
    // cool to the room. The random number is new for each cell and step:
    // the cell's own, mixed with the step's number.
    float random = hash(vec2(hash(gl_FragCoord.xy + 19.3), float(uStep)));
    // The temperature, rounded with it.
    temperature = halfRound(temperature, random);

    // Store the air's motion and temperature, and its swirl and pressure.
    fragColor = vec4(velocity, temperature, 0.0);
    fragState2 = vec4(swirl, pressure, 0.0, 0.0);
    return;
  }

  // ---- The picture ----
  // One state cell in 0-1, for reading slopes.
  vec2 cellUv = 1.0 / vec2(size);
  vec4 state = textureLod(uState, vUv, 0.0);

  // Output 1: the temperature field, in red on its own scale.
  if (uOutput == 1) {
    fragColor = vec4(state.z, 0.0, 0.0, 1.0);
    return;
  }
  // Output 2: the velocity field, in frame heights a second.
  if (uOutput == 2) {
    fragColor = vec4(state.xy, 0.0, 1.0);
    return;
  }

  // The temperature's slope, across and up, in units of temperature per
  // frame height, from the cells either side.
  float hotRight = textureLod(uState, vUv + vec2(cellUv.x, 0.0), 0.0).z;
  float hotLeft = textureLod(uState, vUv - vec2(cellUv.x, 0.0), 0.0).z;
  float hotUp = textureLod(uState, vUv + vec2(0.0, cellUv.y), 0.0).z;
  float hotDown = textureLod(uState, vUv - vec2(0.0, cellUv.y), 0.0).z;
  vec2 slope = vec2(hotRight - hotLeft, hotUp - hotDown) / (2.0 * cellSize);
  // Its curvature, the Laplacian, for the shadowgraph.
  float curvature = (hotRight + hotLeft + hotUp + hotDown - 4.0 * state.z) / (cellSize * cellSize);

  // Warm air has a lower refractive index (its excess over 1 goes as the
  // density, and so as one over the absolute temperature), so light is
  // bent away from warm air, toward cool: the picture seen through it
  // shifts down the temperature slope.
  vec2 shift = -slope * uAtmosphereRefraction * 0.00025;
  vec2 seen = vUv + shift / vec2(aspect, 1.0);
  vec3 picture = toLinear(textureLod(uInput, seen, 0.0).rgb);
  // The flat field of the schlieren mirror, a mid grey, stands behind the
  // picture as the Picture control fades it.
  vec3 light = picture * uAtmospherePicture + 0.22 * (1.0 - uAtmospherePicture);
  // A little light is added under the shading and taken away after it, so
  // the air still shows over the darkest parts of the picture, as stray
  // light in a real system lets it.
  light += FLARE;

  // The direction across the knife edge.
  float angle = radians(uAtmosphereKnifeAngle);
  vec2 across = vec2(cos(angle), sin(angle));
  // The index's slope across the knife edge: minus the temperature's.
  float edgeSlope = -dot(slope, across) * uAtmosphereSensitivity * 0.25;
  // A graded knife edge rather than a sharp one: its response grows more
  // slowly than the bending, so faint warm air high in a plume still shows
  // while the hot core near the flame is not driven to black and white.
  edgeSlope = sign(edgeSlope) * pow(abs(edgeSlope), 0.6);

  if (uAtmosphereImaging == 0) {
    // Knife edge: light bent one way passes the edge and brightens, light
    // bent the other is cut off and darkens. The response saturates, as
    // the knife can only block all of the light or none of it.
    light *= 1.0 + softLimit(edgeSlope);
  } else if (uAtmosphereImaging == 1) {
    // Two-colour filter: the knife edge is replaced by two coloured
    // halves, so light bent one way takes one colour and light bent the
    // other way takes the other.
    float side = softLimit(edgeSlope);
    vec3 filterColor = mix(vec3(1.0), toLinear(side > 0.0 ? uAtmosphereWarmColor : uAtmosphereCoolColor) * 1.8, min(abs(side) * 2.0, 1.0));
    light *= filterColor * (1.0 + 0.5 * side);
  } else {
    // Shadowgraph: where the slope bends, the light rays crowd together or
    // spread apart, which shows as a bright line beside a dark one.
    // Held to three quarters either way, as a real shadowgraph's screen
    // never goes fully dark: some light always arrives.
    // A gentler grading than the knife edge's keeps the faint parts
    // without lifting the grid's own small ripples into view.
    float bending = curvature * uAtmosphereSensitivity * 0.0016;
    light *= 1.0 + 0.75 * softLimit(sign(bending) * pow(abs(bending), 0.8));
  }

  // Take the stray light away again.
  light = max(light - FLARE, 0.0);

  // Output 0: the picture, dithered so the grey field does not band.
  fragColor = vec4(dither(toDisplay(light), gl_FragCoord.xy), 1.0);
}
