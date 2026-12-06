/**
 * @name Photonic Fluid
 * @what The picture lies at the bottom of a shallow pool in sunlight. Wind
 *       ripples and raindrops move the water, and the surface gathers the
 *       sun into the bright, shifting net of caustics on the picture below,
 *       which is itself seen wavering through the water. The pointer drops
 *       stones in.
 * @how  Raindrops and stones are simulated: a height field stepped by the
 *       damped wave equation (semi-implicit Euler, nine-point Laplacian),
 *       with the frame's edges as the pool's walls. The wind's swell is a
 *       sum of travelling waves, exact solutions of the same equation,
 *       added on top with their slopes and curvatures in closed form. Light
 *       from straight above is bent at the surface by Snell's law in the
 *       small-slope limit and lands on the floor shifted by the depth times
 *       the slope times (1 - 1/n). The brightness of the floor is the
 *       area of surface over the area of floor it lights: one over the
 *       determinant of that map's Jacobian, from the surface's curvature,
 *       softened by the sun's width. It is taken at the surface point
 *       straight above rather than traced back to the true source, which
 *       keeps each line single where folds would give several sheets but
 *       places it up to the picture's own wavering away, and does not
 *       conserve the light exactly. Each colour uses water's own index for its wavelength, so
 *       caustic edges fringe faintly. The picture is seen through the
 *       surface shifted by the same rule.
 * @interview Caustics are refracted light changing area: the floor's
 *            brightness is one over the Jacobian determinant of the
 *            refraction map, which the curvature of the simulated waves
 *            gives directly.
 * @simulate 8 0.5
 * @outputs Image, Pressure
 */

#include "noise.glsl"
#include "color.glsl"

// How many raindrops fall on the pool in a second, on average.
uniform float uFluidRain; // @ui label="Rain" group="Water" min=0 max=4 step=0.01 default=0.6

// How wide a drop's dimple is, in frame heights.
uniform float uFluidDropSize; // @ui label="Drop size" group="Water" min=0.008 max=0.05 step=0.0005 default=0.018

// How deep a drop's dimple is.
uniform float uFluidDropStrength; // @ui label="Drop strength" group="Water" min=0 max=2 step=0.01 default=1

// How steep the wind's ripples are: they keep a net of caustics moving
// across the whole pool even when no drop falls.
uniform float uFluidSwell; // @ui label="Swell" group="Water" min=0 max=1 step=0.01 default=0.35

// The length of the wind's ripples, in frame heights.
uniform float uFluidRippleLength; // @ui label="Ripple length" group="Water" min=0.05 max=0.5 step=0.005 default=0.15

// How fast waves cross the water, in frame heights a second.
uniform float uFluidWaveSpeed; // @ui label="Wave speed" group="Water" min=0.05 max=0.5 step=0.005 default=0.2

// How quickly the drops' rings die away, a share a second.
uniform float uFluidDamping; // @ui label="Damping" group="Water" min=0.05 max=2 step=0.01 default=0.35

// How hard the pointer drops stones in, once it has left the middle. 0
// ignores it.
uniform float uFluidPointer; // @ui label="Pointer" group="Water" min=0 max=1 step=0.01 default=1

// Picks the wind's ripples and where and when the drops fall.
uniform int uFluidSeed; // @ui label="Seed" group="Water" min=0 max=999 default=8

// How deep the water over the picture is, in frame heights. Deeper water
// focuses the light more sharply and shifts the picture further.
uniform float uFluidDepth; // @ui label="Depth" group="Light" min=0.02 max=0.6 step=0.005 default=0.2

// The water's refractive index for yellow light: 1.333 is water, 1 is no
// bending at all.
uniform float uFluidIndex; // @ui label="Refractive index" group="Light" min=1 max=1.8 step=0.001 default=1.333

// How much the index differs between red and blue light, as a multiple of
// real water's: 1 is water, 0 none, more a strongly dispersive liquid.
uniform float uFluidDispersion; // @ui label="Dispersion" group="Light" min=0 max=10 step=0.1 default=1

// How strong the sunlight is against the light from the sky all round.
uniform float uFluidSunlight; // @ui label="Sunlight" group="Light" min=0 max=1 step=0.01 default=0.6

// How wide the sun looks: a wider sun blurs the caustics' sharpest lines.
uniform float uFluidSunSize; // @ui label="Sun size" group="Light" min=0.02 max=0.5 step=0.005 default=0.1

// How much the water's own colour shows: real water absorbs red first.
uniform float uFluidTint; // @ui label="Water colour" group="Light" min=0 max=1 step=0.01 default=0.25

// The sun's colour.
uniform vec3 uFluidSunColor; // @ui label="Sun" group="Light" default=#fff3df

// The height a stored 1 stands for, in frame heights. Storing heights in
// this unit keeps them near 1, where half floats are most precise.
const float HEIGHT_UNIT = 0.002;

// How many wind ripples cross the pool, each from its own direction.
const int RIPPLES = 10;

// How steep each ripple is at Swell 1: its height times its wavenumber.
const float STEEPNESS = 0.25;

// Where the light starts to roll off, so a caustic on white paper reaches
// white smoothly rather than clipping in a hard edge.
const float SHOULDER = 0.5;

// How many streams of raindrops there are.
const int DROP_STREAMS = 4;

// The seconds between the pointer's stones.
const float STONE_INTERVAL = 1.1;

// How far real water's index changes from red to blue: about 1.331 at 650
// nanometres and 1.337 at 450, against 1.333 for yellow.
const vec3 WATER_DISPERSION = vec3(-0.002, 0.0, 0.004);

// How strongly pure water absorbs each channel, per frame height of depth:
// red most, blue least, which is why deep water looks blue-green.
const vec3 WATER_ABSORPTION = vec3(2.2, 0.55, 0.3);

// The most a height or rate may reach, which keeps any accident finite.
const float HEIGHT_LIMIT = 30.0;
const float RATE_LIMIT = 600.0;

// The surface's height and rate at a cell of the state, held inside the
// grid.
vec2 surfaceAt(ivec2 cell, ivec2 size) {
  return texelFetch(uState, clamp(cell, ivec2(0), size - 1), 0).xy;
}

// The simulated height at a point in 0-1, in frame heights.
float simulatedHeight(vec2 uv) {
  return textureLod(uState, uv, 0.0).x * HEIGHT_UNIT;
}

// The wind's swell at a point (in frame heights) and time: its height, its
// slope, and its curvature (xx, yy, xy), in closed form.
void swell(vec2 point, float time, out float height, out vec2 slope, out vec3 curvature) {
  height = 0.0;
  slope = vec2(0.0);
  curvature = vec3(0.0);
  // The base wavenumber of the ripples.
  float wavenumber = 6.2831853 / uFluidRippleLength;
  for (int ripple = 0; ripple < RIPPLES; ripple++) {
    // A direction spread evenly over a half turn and jittered, a starting
    // phase, and a length from half to twice the base, so the ripples
    // never lock into one grid; all from the seed.
    float angle = (float(ripple) + hash(vec2(float(ripple), float(uFluidSeed)))) * 3.1415927 / float(RIPPLES);
    float start = hash(vec2(float(ripple) + 5.0, float(uFluidSeed) + 1.0)) * 6.2831853;
    float ownWavenumber = wavenumber * exp2(mix(-1.0, 1.0, hash(vec2(float(ripple) + 9.0, float(uFluidSeed)))));
    vec2 direction = vec2(cos(angle), sin(angle));
    // Each travels at the wave speed: its phase at this point and time.
    float phase = ownWavenumber * (dot(direction, point) - uFluidWaveSpeed * time) + start;
    // The same steepness for every length, as wind waves keep: the height
    // is the steepness over the wavenumber.
    float amplitude = uFluidSwell * STEEPNESS / ownWavenumber;
    float wave = cos(phase);
    float turn = sin(phase);
    // Height, its first derivatives and its second, of A cos(k d.x - w t).
    height += amplitude * wave;
    slope -= amplitude * ownWavenumber * turn * direction;
    float bend = -amplitude * ownWavenumber * ownWavenumber * wave;
    curvature += bend * vec3(direction.x * direction.x, direction.y * direction.y, direction.x * direction.y);
  }
}

// The simulated surface's slope at a point in 0-1, from differences across
// one state cell, in frame heights per frame height.
vec2 simulatedSlope(vec2 uv, vec2 cellUv, float cellSize) {
  float right = simulatedHeight(uv + vec2(cellUv.x, 0.0));
  float left = simulatedHeight(uv - vec2(cellUv.x, 0.0));
  float up = simulatedHeight(uv + vec2(0.0, cellUv.y));
  float down = simulatedHeight(uv - vec2(0.0, cellUv.y));
  return vec2(right - left, up - down) / (2.0 * cellSize);
}

// A drop's dimple at a point: a smooth hollow as wide as the drop size, but
// never narrower than three cells, which the grid could not carry cleanly.
float dimple(vec2 point, vec2 centre, float cellSize) {
  vec2 offset = (point - centre) / max(uFluidDropSize, 3.0 * cellSize);
  return -5.0 * uFluidDropStrength * exp(-dot(offset, offset));
}

void main() {
  // Width over height, so distances are the same both ways.
  float aspect = uResolution.x / uResolution.y;
  // This cell or pixel's place in frame heights.
  vec2 point = vec2(vUv.x * aspect, vUv.y);
  // The state's size in cells, one cell in 0-1, and in frame heights.
  ivec2 size = textureSize(uState, 0);
  vec2 cellUv = 1.0 / vec2(size);
  float cellSize = 1.0 / float(size.y);

  // ---- Step 0: the starting state ----
  if (uStep == 0) {
    // Still water but for a few drops just landed, placed by the seed.
    float height = 0.0;
    for (int drop = 0; drop < 3; drop++) {
      vec2 random = vec2(hash(vec2(float(drop), float(uFluidSeed) + 2.0)), hash(vec2(float(drop) + 4.0, float(uFluidSeed))));
      height += dimple(point, vec2(mix(0.2, 0.8, random.x) * aspect, mix(0.2, 0.8, random.y)), cellSize);
    }
    fragColor = vec4(height, 0.0, 0.0, 0.0);
    return;
  }

  // ---- A step: move the drops' ripples on by one step ----
  if (uStep > 0) {
    ivec2 cell = ivec2(gl_FragCoord.xy);
    float dt = uDelta;
    // The wave speed used: the control, held to half a cell a step, the
    // most the explicit step can carry without going unstable.
    float waveSpeed = min(uFluidWaveSpeed, 0.5 * cellSize / dt);

    // The surface (height, rate of change) here and at its neighbours.
    vec2 here = surfaceAt(cell, size);
    vec2 right = surfaceAt(cell + ivec2(1, 0), size);
    vec2 left = surfaceAt(cell - ivec2(1, 0), size);
    vec2 up = surfaceAt(cell + ivec2(0, 1), size);
    vec2 down = surfaceAt(cell - ivec2(0, 1), size);
    float corners = surfaceAt(cell + ivec2(1, 1), size).x + surfaceAt(cell + ivec2(-1, 1), size).x;
    corners += surfaceAt(cell + ivec2(1, -1), size).x + surfaceAt(cell + ivec2(-1, -1), size).x;
    // The nine-point Laplacian: how far the surface here is below its
    // surroundings, rounder than the five-point form so rings stay round.
    // Neighbours outside the grid repeat the edge, so the walls reflect.
    float laplacian = (4.0 * (right.x + left.x + up.x + down.x) + corners - 20.0 * here.x) / (6.0 * cellSize * cellSize);

    // The damped wave equation, semi-implicit Euler: the rate first, from
    // the pull toward the neighbours and the damping; then the height,
    // with the new rate.
    float rate = here.y + dt * (waveSpeed * waveSpeed * laplacian - uFluidDamping * here.y);
    float height = here.x + dt * rate;

    // Raindrops: each stream lets one fall in each interval of its own, at
    // a random moment and place within it.
    if (uFluidRain > 0.0) {
      float interval = float(DROP_STREAMS) / uFluidRain;
      for (int stream = 0; stream < DROP_STREAMS; stream++) {
        // The streams are staggered so their drops do not fall together.
        float shifted = uTime + float(stream) * interval / float(DROP_STREAMS);
        float number = floor(shifted / interval);
        float moment = number * interval + hash(vec2(number, float(stream) + float(uFluidSeed) * 3.1)) * interval;
        // It lands in the step whose span holds that moment.
        if (moment <= shifted && moment > shifted - dt) {
          vec2 random = vec2(hash(vec2(number + 0.5, float(stream) * 5.0 + float(uFluidSeed))), hash(vec2(float(stream) + 0.25, number * 3.0 + float(uFluidSeed))));
          height += dimple(point, vec2(random.x * aspect, random.y), cellSize);
        }
      }
    }

    // The pointer drops a stone every second or so where it rests, once it
    // has left the middle, where PASS reports it before it has moved.
    vec2 fromMiddle = uMouse - 0.5;
    if (uFluidPointer > 0.0 && dot(fromMiddle, fromMiddle) > 0.000004) {
      float moment = floor(uTime / STONE_INTERVAL) * STONE_INTERVAL;
      if (moment > uTime - dt) {
        height += 1.6 * uFluidPointer * dimple(point, vec2(uMouse.x * aspect, uMouse.y), cellSize);
      }
    }

    // Keep everything finite and in range.
    fragColor = vec4(clamp(height, -HEIGHT_LIMIT, HEIGHT_LIMIT), clamp(rate, -RATE_LIMIT, RATE_LIMIT), 0.0, 0.0);
    return;
  }

  // ---- The picture ----
  // The wind's swell here, added to the drops' ripples.
  float swellHeight;
  vec2 swellSlope;
  vec3 swellCurvature;
  swell(point, uTime, swellHeight, swellSlope, swellCurvature);

  // Output 1: the Pressure field. Under shallow water the pressure on the
  // floor rises and falls with the height of the water above it: 1 here is
  // a rise of one percent of the frame's height.
  if (uOutput == 1) {
    fragColor = vec4((simulatedHeight(vUv) + swellHeight) * 100.0, 0.0, 0.0, 1.0);
    return;
  }

  // How far the light is shifted per unit of slope for each colour: the
  // depth times (1 - 1/n), with n for red, green and blue.
  vec3 index = max(uFluidIndex + WATER_DISPERSION * uFluidDispersion, vec3(1.0));
  vec3 shiftPerSlope = uFluidDepth * (1.0 - 1.0 / index);

  // Looking down into the water, the picture is seen shifted along the
  // surface's slope by the same rule.
  vec2 slopeHere = simulatedSlope(vUv, cellUv, cellSize) + swellSlope;
  vec2 seen = point - shiftPerSlope.g * slopeHere;
  vec2 seenUv = vec2(seen.x / aspect, seen.y);

  // The caustic is taken from the surface right here. Strictly the light
  // on the floor below left a surface point up to k times the slope away;
  // using the point overhead keeps every line single and smooth, and moves
  // the lines by no more than the picture itself wavers.
  // The surface's curvature: the swell's in closed form, plus the
  // simulated ripples' from second differences across one cell.
  vec3 curvature = swellCurvature;
  float centre = simulatedHeight(vUv);
  float acrossRight = simulatedHeight(vUv + vec2(cellUv.x, 0.0));
  float acrossLeft = simulatedHeight(vUv - vec2(cellUv.x, 0.0));
  float alongUp = simulatedHeight(vUv + vec2(0.0, cellUv.y));
  float alongDown = simulatedHeight(vUv - vec2(0.0, cellUv.y));
  float diagonalA = simulatedHeight(vUv + cellUv) + simulatedHeight(vUv - cellUv);
  float diagonalB = simulatedHeight(vUv + vec2(cellUv.x, -cellUv.y)) + simulatedHeight(vUv + vec2(-cellUv.x, cellUv.y));
  float perCellSquared = 1.0 / (cellSize * cellSize);
  curvature.x += (acrossRight - 2.0 * centre + acrossLeft) * perCellSquared;
  curvature.y += (alongUp - 2.0 * centre + alongDown) * perCellSquared;
  curvature.z += (diagonalA - diagonalB) * 0.25 * perCellSquared;

  // For each colour, the map from surface to floor is x - k slope(x). Its
  // Jacobian is the identity less k times the curvature, and the light it
  // carries is spread over the Jacobian's determinant, so the brightness is
  // one over it. Where it nears zero the light is focused; the sun's width
  // keeps that finite.
  vec3 determinant = (1.0 - shiftPerSlope * curvature.x) * (1.0 - shiftPerSlope * curvature.y) - shiftPerSlope * shiftPerSlope * curvature.z * curvature.z;
  vec3 caustic = 1.0 / sqrt(determinant * determinant + uFluidSunSize * uFluidSunSize);
  // Scaled so flat water, a determinant of 1, gives exactly 1.
  caustic *= sqrt(1.0 + uFluidSunSize * uFluidSunSize);

  // The floor's light: the picture, lit by the sky all round (even) and by
  // the sun (gathered into caustics), the two adding to 1 on flat water.
  vec3 picture = toLinear(textureLod(uInput, clamp(seenUv, 0.0, 1.0), 0.0).rgb);
  vec3 sun = toLinear(uFluidSunColor);
  vec3 light = picture * ((1.0 - uFluidSunlight) + uFluidSunlight * caustic * sun);

  // The water's colour: light crossing the water down and back up loses
  // red first, more where the water is deeper.
  light *= exp(-WATER_ABSORPTION * 2.0 * uFluidDepth * uFluidTint);

  // Light past the shoulder rolls off toward white instead of clipping.
  vec3 rolled = SHOULDER + (1.0 - SHOULDER) * (1.0 - exp(-(light - SHOULDER) / (1.0 - SHOULDER)));
  light = mix(light, rolled, step(SHOULDER, light));

  // Output 0: the picture, dithered so the soft light does not band.
  fragColor = vec4(dither(toDisplay(light), gl_FragCoord.xy), 1.0);
}
