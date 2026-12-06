/**
 * @name Digital Archaeology
 * @what An excavation through time. The present lies under a crust of dust;
 *       slow brushes, and the pointer when it moves, dig down through it in
 *       stepped trenches, and every step down uncovers an older picture:
 *       a few frames ago, half a second ago, the long past and, at the
 *       bottom, the oldest picture the dig remembers. Dust slowly settles
 *       back into the trenches.
 * @how  A simulation keeps the depth dug at each place. Each step digs
 *       under the brushes, more slowly the deeper it goes, and lets dust
 *       settle back a little everywhere. The picture cuts that depth into
 *       terraces, one for each stratum, and lights their walls from one
 *       side so the edges of the dig stand out. Each stratum reads its own
 *       moment: the kept frames for the upper ones, and two running
 *       averages kept by the simulation for the deep ones, the deepest
 *       slow enough to hold the picture as it was minutes ago. The stored
 *       values are rounded to the half-float grid at random, so their slow
 *       changes add up instead of being lost.
 * @interview Digital archaeology maps a dug depth to time: a simulation
 *            accumulates excavation under moving brushes, the depth is cut
 *            into terraces, and each terrace reads the picture from further
 *            back, from kept frames down to slow running averages.
 * @simulate 1 0.5
 * @history 32
 * @outputs Image, Depth
 */

#include "noise.glsl"
#include "color.glsl"
#include "history.glsl"
#include "half-float.glsl"

// How many slow brushes work the site on their own.
uniform int uArchaeologyBrushes; // @ui label="Brushes" group="Dig" min=0 max=4 default=2

// How wide a brush is, as a share of the frame's height.
uniform float uArchaeologyBrushSize; // @ui label="Brush size" group="Dig" min=0.02 max=0.2 step=0.001 default=0.1

// How fast a brush digs down, in strata a second at the surface.
uniform float uArchaeologyDigSpeed; // @ui label="Dig speed" group="Dig" min=0 max=2 step=0.01 default=0.8

// How fast the brushes wander across the site.
uniform float uArchaeologyWander; // @ui label="Wander" group="Dig" min=0 max=1 step=0.01 default=0.3

// How much the pointer digs when it moves over the picture. 0 ignores it.
uniform float uArchaeologyPointer; // @ui label="Pointer" group="Dig" min=0 max=1 step=0.01 default=1

// The seconds dust takes to fill a trench half way back up.
uniform float uArchaeologySettling; // @ui label="Settling" group="Dig" min=5 max=300 step=1 default=80

// How many frames back the first stratum below the dust is.
uniform float uArchaeologyRecent; // @ui label="Recent" group="Time" min=1 max=31 step=0.5 default=10

// The seconds the long-past stratum averages over; the bedrock averages
// over eight times as long.
uniform float uArchaeologyDeepTime; // @ui label="Deep time" group="Time" min=2 max=60 step=0.5 default=12

// How thickly dust covers the present.
uniform float uArchaeologyDust; // @ui label="Dust" group="Surface" min=0 max=1 step=0.01 default=0.6

// The colour of the dust.
uniform vec3 uArchaeologyDustColor; // @ui label="Dust colour" group="Surface" default=#b8aa94

// The colour of the soil in the trench walls.
uniform vec3 uArchaeologySoilColor; // @ui label="Soil colour" group="Surface" default=#5a4c3c

// How strongly the terraces' walls are lit and shaded.
uniform float uArchaeologyRelief; // @ui label="Relief" group="Surface" min=0 max=2 step=0.01 default=1

// How visible the survey grid of strings over the site is.
uniform float uArchaeologyGrid; // @ui label="Survey grid" group="Surface" min=0 max=1 step=0.01 default=0.15

// Picks other starting pits, other brush paths and other dust.
uniform int uArchaeologySeed; // @ui label="Seed" group="Dig" min=0 max=999 default=6

// The most brushes, which bounds the loop below.
const int MAX_BRUSHES = 4;

// How many strata there are, the dust included: dust, recent, the kept
// frames' end, the long past and the bedrock.
const float STRATA = 5.0;

// The share of each stratum's depth its wall takes: the rest is its floor.
const float WALL = 0.18;

// The direction the light comes from: up and to the left, low.
const vec3 LAMP = vec3(-0.55, 0.55, 0.63);

// How strongly the brushes dig at a point in frame heights at a time.
float brushesAt(vec2 point, float aspect, float time) {
  float total = 0.0;
  float seed = float(uArchaeologySeed);
  for (int index = 0; index < MAX_BRUSHES; index++) {
    // Only as many as the control asks for.
    if (index >= uArchaeologyBrushes) {
      break;
    }
    // Each brush follows its own slow looping path over the site: two
    // unrelated rates up and across, so the path never repeats exactly,
    // with a wobble of smooth noise.
    vec2 key = vec2(float(index) * 3.1, seed * 0.71 + 1.0);
    vec2 rates = mix(vec2(0.05), vec2(0.13), vec2(hash(key), hash(key + 4.0))) * uArchaeologyWander * 2.0;
    vec2 phases = vec2(hash(key + 8.0), hash(key + 12.0)) * 6.2832;
    vec2 centre = vec2(0.5 + 0.38 * sin(time * rates.x + phases.x), 0.5 + 0.36 * sin(time * rates.y + phases.y));
    centre += (vec2(valueNoise(vec2(time * 0.2, key.x)), valueNoise(vec2(key.y, time * 0.2))) - 0.5) * 0.08;
    centre.x *= aspect;
    // A soft brush, its edge roughened so a trench's outline is uneven.
    float ragged = 0.8 + 0.4 * valueNoise(point * 18.0 + seed);
    float reach = distance(point, centre) / uArchaeologyBrushSize;
    total += exp(-2.0 * reach * reach) * ragged;
  }
  // The pointer digs once it has left the exact centre, which is where PASS
  // reports it before it has moved.
  vec2 fromCentre = uMouse - 0.5;
  if (uArchaeologyPointer > 0.0 && dot(fromCentre, fromCentre) > 0.000004) {
    float reach = distance(point, vec2(uMouse.x * aspect, uMouse.y)) / uArchaeologyBrushSize;
    total += exp(-2.0 * reach * reach) * uArchaeologyPointer * 1.5;
  }
  return total;
}

// The terraced height of the site from a dug depth: stepped, each stratum a
// flat floor and a short steep wall, from 0 at the surface to -1 at the
// bottom.
float terrace(float depth) {
  // Depth in strata: the whole number is the floor, the fraction how far
  // across it. The bedrock is the last floor and has no wall below it.
  float strata = depth * STRATA;
  float floorNumber = min(floor(strata), STRATA - 1.0);
  // The wall falls over the last share of each stratum above the bedrock.
  float wall = smoothstep(1.0 - WALL, 1.0, fract(strata)) * step(floorNumber, STRATA - 2.0);
  return -(floorNumber + wall) / (STRATA - 1.0);
}

// A random number from 0 to 1 for this cell of the state and this step, a
// different one for each salt, for rounding stored values at random.
float stepRandom(float salt) {
  // The cell's own random number, moved by the salt, mixed with the step's
  // number so it is new every step.
  return hash(vec2(hash(gl_FragCoord.xy + salt * 7.31), float(uStep)));
}

void main() {
  // Width divided by height, and this place in frame heights.
  float aspect = uResolution.x / uResolution.y;
  vec2 point = vec2(vUv.x * aspect, vUv.y);

  // State (RGBA16F, half the frame each way):
  //   r   depth dug, 0 the surface to 1 the bottom
  //   gba the long past: a running average over Deep time seconds
  // State2:
  //   rgb the bedrock: a running average over eight times as long
  //   a   unused
  if (uStep == 0) {
    // The dig has already begun in a few places: pits where slow noise is
    // high, a little more than half way down at their deepest.
    float pits = smoothstep(0.52, 0.75, fbm(point * 1.8 + float(uArchaeologySeed) * 5.3));
    vec3 now = texture(uInput, vUv).rgb;
    // Both averages start as the picture itself.
    fragColor = vec4(pits * 0.75, now);
    fragState2 = vec4(now, 1.0);
    return;
  }
  if (uStep > 0) {
    // What was here.
    vec4 held = texture(uState, vUv);
    vec4 heldDeep = texture(uState2, vUv);

    // Digging: the brushes dig at their speed, more slowly the deeper they
    // are, as the ground gets harder, and never past the bottom.
    float dig = brushesAt(point, aspect, uTime) * uArchaeologyDigSpeed / STRATA;
    float depth = held.r + dig * uDelta * (1.0 - 0.7 * held.r);

    // Settling: dust drifts back, halving the depth in the Settling time.
    depth *= exp(-0.6931 / max(uArchaeologySettling, 1.0) * uDelta);

    // The running averages: each moves a share toward the present, the
    // share for one step's length of its averaging time.
    vec3 now = texture(uInput, vUv).rgb;
    float deepTime = max(uArchaeologyDeepTime, 0.5);
    vec3 longPast = mix(held.gba, now, 1.0 - exp(-uDelta / deepTime));
    vec3 bedrock = mix(heldDeep.rgb, now, 1.0 - exp(-uDelta / (deepTime * 8.0)));

    // Keep it all finite and in range, then round it to the half-float grid
    // at random: settling, the fringe of a brush and the running averages
    // move by less than the grid's spacing in one step, so plain rounding
    // would undo every step and the trenches would never fill back in.
    // The depth, rounded with a random number of its own.
    float storedDepth = halfRound(clamp(depth, 0.0, 1.0), stepRandom(1.0));
    // The long past, each channel with its own random number.
    vec3 storedPast = halfRound(clamp(longPast, 0.0, 1.0), vec3(stepRandom(2.0), stepRandom(3.0), stepRandom(4.0)));
    // The bedrock, each channel with its own random number.
    vec3 storedBedrock = halfRound(clamp(bedrock, 0.0, 1.0), vec3(stepRandom(5.0), stepRandom(6.0), stepRandom(7.0)));
    // Store them.
    fragColor = vec4(storedDepth, storedPast);
    fragState2 = vec4(storedBedrock, 1.0);
    return;
  }

  // The picture. The dug depth here, and a texel of the state.
  vec2 texel = 1.0 / vec2(textureSize(uState, 0));
  vec4 state = texture(uState, vUv);
  float depth = state.r;
  float height = terrace(depth);

  // Output 1 is the Depth field: 0 nearest the camera, which looks down on
  // the site, so the surface is 0 and the bottom of the dig is 1.
  if (uOutput == 1) {
    fragColor = vec4(-height, 0.0, 0.0, 1.0);
    return;
  }

  // The slope of the terraced ground, from its height a texel either side,
  // for the light. Relief sets how steep the walls look.
  float right = terrace(texture(uState, vUv + vec2(texel.x, 0.0)).r);
  float left = terrace(texture(uState, vUv - vec2(texel.x, 0.0)).r);
  float up = terrace(texture(uState, vUv + vec2(0.0, texel.y)).r);
  float down = terrace(texture(uState, vUv - vec2(0.0, texel.y)).r);
  vec2 slope = vec2(right - left, up - down) / (2.0 * texel.y) * 0.02 * uArchaeologyRelief;
  vec3 facing = normalize(vec3(-slope, 1.0));
  float lit = 0.3 + 0.85 * max(dot(facing, LAMP), 0.0);

  // Which stratum is exposed here: the floor number of the terrace.
  float stratum = min(floor(depth * STRATA), STRATA - 1.0);
  // How far across the wall this pixel is, 0 on a floor, 1 down a wall.
  float onWall = smoothstep(1.0 - WALL, 1.0 - WALL * 0.3, fract(depth * STRATA)) * step(stratum, STRATA - 2.0);

  // Each stratum's moment.
  vec3 present = texture(uInput, vUv).rgb;
  vec3 recent = pastFrame(vUv, uArchaeologyRecent).rgb;
  vec3 oldest = pastFrame(vUv, 1e3).rgb;
  vec3 longPast = state.gba;
  vec3 bedrock = texture(uState2, vUv).rgb;

  // The dust over the present: a crust of the dust colour, mottled and
  // grainy, through which the present shows faintly.
  float seed = float(uArchaeologySeed);
  float mottle = fbm(point * 6.0 + seed * 3.3);
  float grains = hash(floor(gl_FragCoord.xy * 0.7) + seed);
  vec3 dust = toLinear(uArchaeologyDustColor) * (0.93 + 0.08 * mottle + 0.16 * (grains - 0.5));
  // The crust is a little thicker in some places than others, in small
  // drifts, so it reads as a layer of fine powder.
  float drifts = fbm(point * 22.0 + seed * 1.7);
  float crust = uArchaeologyDust * clamp(0.8 + 0.5 * (drifts - 0.45), 0.0, 1.0);
  vec3 surface = mix(toLinear(present), dust, crust);

  // Pick the exposed stratum's picture.
  vec3 picture = surface;
  picture = mix(picture, toLinear(recent), step(0.5, stratum));
  picture = mix(picture, toLinear(oldest), step(1.5, stratum));
  picture = mix(picture, toLinear(longPast), step(2.5, stratum));
  picture = mix(picture, toLinear(bedrock), step(3.5, stratum));
  // Things long buried are stained by the soil: each stratum down loses
  // more of its colour to the soil's tone and a little of its light, so the
  // strata read apart even when they hold the same picture.
  vec3 soil = toLinear(uArchaeologySoilColor);
  float buried = max(stratum - 1.0, 0.0) / (STRATA - 2.0);
  vec3 stained = soil * luminance(picture) / max(luminance(soil), 0.001);
  picture = mix(picture, stained, buried * 0.55) * (1.0 - 0.18 * buried);
  // A dug floor is soil with the picture lying on it, so even a black
  // picture leaves an earthen floor, a little darker the deeper it is.
  float dug = step(0.5, stratum);
  picture = mix(picture, picture * 0.85 + soil * (0.22 - 0.08 * buried), dug);
  // A faint scatter of soil left on every dug floor.
  picture *= 1.0 - 0.1 * step(0.5, stratum) * (grains * mottle);

  // A wall shows the cut through the soil: the soil colour in fine
  // horizontal bands, as layers in a trench section.
  float bands = 0.5 + 0.5 * sin(point.y * 420.0 + fbm(point * 9.0) * 6.0);
  vec3 wallColor = soil * (0.75 + 0.35 * bands);
  picture = mix(picture, wallColor, onWall);

  // The light.
  vec3 light = picture * lit;

  // The survey grid: thin strings over the site, in squares of a quarter of
  // the frame's height, casting no shadow; seen over every depth.
  vec2 cell = abs(fract(point * 4.0 + 0.5) - 0.5) / 4.0 * uResolution.y;
  float string = 1.0 - smoothstep(0.4, 1.2, min(cell.x, cell.y));
  light = mix(light, toLinear(vec3(0.9, 0.88, 0.82)), string * uArchaeologyGrid * 0.6);

  // Back to a display colour, dithered.
  fragColor = vec4(dither(toDisplay(light), gl_FragCoord.xy), 1.0);
}
