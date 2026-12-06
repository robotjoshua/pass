/**
 * @name Vacuum Collapse
 * @what False vacuum decay over the picture. Bubbles of a lower-energy
 *       vacuum appear at random and at the pointer, swell at close to the
 *       speed of light with thin ringing walls, and inside them the picture
 *       collapses into another state; where bubbles meet, their walls
 *       collide and ring.
 * @how  A scalar field obeys the relativistic wave equation (the
 *       Klein-Gordon equation with a phi-four potential): two valleys, one
 *       a little lower than the other, so the field rests in the higher
 *       one, the false vacuum, until a bubble of the lower one forms. A
 *       bubble larger than the critical size grows, its wall pushed by the
 *       energy difference and slowed by a friction term, so walls approach
 *       but never reach light speed. It is stepped with semi-implicit
 *       Euler, which is stable at the step used. Bubbles are planted, not
 *       found by quantum tunnelling, the picture's brightness tilts the
 *       potential a little so walls run faster through light areas, and
 *       a slow alternating tilt lets the old vacuum return, so the cycle
 *       repeats.
 * @interview False vacuum decay is a phi-four field stepped by the wave
 *            equation: plant a bubble past its critical radius and the
 *            energy difference drives its wall outward at nearly light
 *            speed, and the picture inside is redrawn in the new vacuum.
 * @simulate 8 0.5
 * @outputs Image, Energy
 */

#include "noise.glsl"
#include "color.glsl"

// How much lower the true vacuum lies than the false one. More drives the
// walls harder and lets smaller bubbles survive.
uniform float uVacuumBias; // @ui label="Energy gap" group="Field" min=0.03 max=0.35 step=0.005 default=0.14

// How many new bubbles appear in a second, on average.
uniform float uVacuumRate; // @ui label="Nucleation rate" group="Field" min=0 max=3 step=0.01 default=0.3

// The speed of light in the field, in frame heights a second: the speed
// the walls approach and that ripples travel at.
uniform float uVacuumLightSpeed; // @ui label="Light speed" group="Field" min=0.03 max=0.4 step=0.005 default=0.11

// How thick a bubble's wall is, in frame heights.
uniform float uVacuumWallWidth; // @ui label="Wall width" group="Field" min=0.004 max=0.03 step=0.0005 default=0.009

// A friction on the field, a share a second: it holds the walls below light
// speed and lets the ringing inside the bubbles die away.
uniform float uVacuumFriction; // @ui label="Friction" group="Field" min=0 max=4 step=0.01 default=0.9

// The seconds the tilt between the two vacua takes to swing one way and
// back, which lets the old vacuum return in bubbles of its own. 0 never
// swings: once the frame has fallen, it stays fallen.
uniform float uVacuumCycle; // @ui label="Cycle" group="Field" min=0 max=120 step=1 default=44

// How much the picture's brightness tilts the vacua: walls run faster
// through light areas and slower through dark ones. 0 ignores the picture.
uniform float uVacuumPictureBias; // @ui label="Picture tilt" group="Field" min=0 max=1 step=0.01 default=0.5

// How readily the pointer plants a bubble where it rests, once it has left
// the middle. 0 ignores it.
uniform float uVacuumPointer; // @ui label="Pointer" group="Field" min=0 max=1 step=0.01 default=1

// Picks where and when bubbles appear.
uniform int uVacuumSeed; // @ui label="Seed" group="Field" min=0 max=999 default=5

// What the picture becomes inside the true vacuum: its tones turned
// inside out, flattened into a few bands, or dimmed nearly to dark.
uniform int uVacuumState; // @ui label="Inside" group="Look" options="Negative,Flattened,Darkened" default=1

// How brightly the bubble walls and their ringing are drawn.
uniform float uVacuumWallLight; // @ui label="Walls" group="Look" min=0 max=1 step=0.01 default=0.55

// How much the field bends the picture seen through it, at the walls and
// in the ripples.
uniform float uVacuumRefraction; // @ui label="Refraction" group="Look" min=0 max=1 step=0.01 default=0.4

// The dark and light ends of the collapsed picture's tones.
uniform vec3 uVacuumInk; // @ui label="Ink" group="Look" default=#16191d
uniform vec3 uVacuumPaper; // @ui label="Paper" group="Look" default=#d8d2c4

// The colour of the walls' light.
uniform vec3 uVacuumWallColor; // @ui label="Wall colour" group="Look" default=#efe9dc

// How many bubble streams there are. Each plants one bubble in each of its
// own intervals, at a random moment within it.
const int STREAMS = 4;

// How many bubbles are already growing at the start.
const int STARTING_BUBBLES = 3;

// The fastest the field may change and the furthest it may stray, which
// keeps a bad moment from ever running away.
const float FIELD_LIMIT = 3.0;
const float RATE_LIMIT = 400.0;

// The steepest the energy gap may get: past about 0.38 the false vacuum
// stops being a valley at all and the whole frame would fall at once.
const float GAP_LIMIT = 0.36;

// How strongly the rate is smoothed toward its neighbours each step, which
// damps ripples only a cell or two long (see the step).
const float GRID_DAMPING = 0.12;

// The tension of a wall in the field's own units: the energy per length of
// the kink tanh(x / sqrt 2), which is 2 sqrt(2) / 3.
const float WALL_TENSION = 0.9428;

// The field at a cell, held inside the grid: the field, then how fast it changes.
vec2 fieldAt(ivec2 cell, ivec2 size) {
  return texelFetch(uState, clamp(cell, ivec2(0), size - 1), 0).xy;
}

// Which way the tilt leans at a time: +1 makes -1 the true vacuum, -1
// makes +1 the true vacuum, with a smooth swing between.
float tiltSign(float time) {
  // Without a cycle the tilt never swings.
  if (uVacuumCycle <= 0.0) {
    return 1.0;
  }
  // A cosine flattened at its top and bottom, so the tilt holds steady
  // most of the time and swings over in about a tenth of the cycle.
  return clamp(cos(6.2831853 * time / uVacuumCycle) * 3.0, -1.0, 1.0);
}

// The wall's shape across a bubble's edge at a distance past its radius,
// in wall widths: the kink tanh(x / sqrt 2) that solves the field equation.
float wallProfile(float beyond) {
  return tanh(clamp(beyond * 0.70710678, -9.0, 9.0));
}

// The wall width actually used: never thinner than one and a half cells,
// or the grid could not draw it.
float wallWidth(float cellSize) {
  return max(uVacuumWallWidth, 1.5 * cellSize);
}

// The radius a planted bubble starts at: a little past the critical radius
// at which it can grow (the wall tension over the energy gap, in wall
// widths), held to a size that fits the frame.
float plantRadius(float width) {
  return min(1.25 * WALL_TENSION / max(uVacuumBias, 0.01) * width + 2.0 * width, 0.2);
}

// Plant a bubble of the vacuum with sign `trueSign` at `centre`: the field
// is pulled to that vacuum inside the radius and left as it is outside.
vec2 plant(vec2 field, vec2 point, vec2 centre, float radius, float width, float trueSign) {
  // The kink, -1 inside and +1 outside, turned to the true vacuum's sign.
  float profile = -trueSign * wallProfile((distance(point, centre) - radius) / width);
  // Keep whichever is nearer the true vacuum, so a bubble planted where the
  // field has already fallen changes nothing.
  return trueSign < 0.0 ? (profile < field.x ? vec2(profile, 0.0) : field) : (profile > field.x ? vec2(profile, 0.0) : field);
}

void main() {
  // Width over height, so distances are the same both ways.
  float aspect = uResolution.x / uResolution.y;
  // This cell or pixel's place in frame heights.
  vec2 point = vec2(vUv.x * aspect, vUv.y);
  // The state's size in cells, and one cell in frame heights.
  ivec2 size = textureSize(uState, 0);
  float cellSize = 1.0 / float(size.y);
  float width = wallWidth(cellSize);

  // ---- Step 0: the starting state ----
  if (uStep == 0) {
    // All of space in the false vacuum, +1, at rest.
    vec2 field = vec2(1.0, 0.0);
    // A few bubbles already growing, of different sizes, so the first frame
    // shows the system at work.
    for (int index = 0; index < STARTING_BUBBLES; index++) {
      // A place and an age for this bubble, from the seed.
      vec2 random = vec2(hash(vec2(float(index), float(uVacuumSeed) + 0.3)), hash(vec2(float(index) + 7.0, float(uVacuumSeed))));
      vec2 centre = vec2(mix(0.15, 0.85, random.x) * aspect, mix(0.15, 0.85, random.y));
      float radius = mix(0.05, 0.16, hash(vec2(float(index) + 3.0, float(uVacuumSeed) + 9.0)));
      // How far past its edge this point is, in wall widths.
      float beyond = (distance(point, centre) - radius) / width;
      float profile = wallProfile(beyond);
      // A wall moving outward at half light speed: the field there is
      // falling, by the wall's slope times its speed.
      float sech = 1.0 / cosh(clamp(beyond * 0.70710678, -9.0, 9.0));
      float falling = -0.5 * uVacuumLightSpeed / width * 0.70710678 * sech * sech;
      // Keep the lowest field and its rate of change.
      if (profile < field.x) {
        field = vec2(profile, falling);
      }
    }
    fragColor = vec4(field, 0.0, 1.0);
    return;
  }

  // ---- A step: move the field on by one step ----
  if (uStep > 0) {
    ivec2 cell = ivec2(gl_FragCoord.xy);
    float dt = uDelta;
    // The speed of light used: the control, held to half a cell a step,
    // the most the explicit step can carry without going unstable.
    float lightSpeed = min(uVacuumLightSpeed, 0.5 * cellSize / dt);

    // The field and its neighbours.
    vec2 here = fieldAt(cell, size);
    vec2 rightCell = fieldAt(cell + ivec2(1, 0), size);
    vec2 leftCell = fieldAt(cell - ivec2(1, 0), size);
    vec2 upCell = fieldAt(cell + ivec2(0, 1), size);
    vec2 downCell = fieldAt(cell - ivec2(0, 1), size);
    float right = rightCell.x;
    float left = leftCell.x;
    float up = upCell.x;
    float down = downCell.x;
    // The diagonals, for a rounder Laplacian, so walls grow as circles
    // rather than drifting toward the grid's squares.
    float corners = fieldAt(cell + ivec2(1, 1), size).x + fieldAt(cell + ivec2(-1, 1), size).x;
    corners += fieldAt(cell + ivec2(1, -1), size).x + fieldAt(cell + ivec2(-1, -1), size).x;
    // The Laplacian: how far the field here is below its surroundings, in
    // the nine-point form (two thirds sides, one third corners), per cell squared.
    float laplacian = ((right + left + up + down) * 2.0 / 3.0 + corners / 6.0 - here.x * 10.0 / 3.0) / (cellSize * cellSize);

    // The tilt here: the gap, swung by the cycle, raised in light parts of
    // the picture and lowered in dark ones.
    float tilt = tiltSign(uTime);
    float brightness = luminance(textureLod(uInput, vUv, 0.0).rgb);
    float gap = min(uVacuumBias * (1.0 + uVacuumPictureBias * (brightness - 0.5) * 1.4), GAP_LIMIT);
    // The potential's slope: phi^3 - phi from the two valleys, plus half
    // the gap, which lowers the valley at -1 (or at +1 when the tilt swings).
    float slope = here.x * here.x * here.x - here.x + 0.5 * gap * tilt;

    // The wave equation: the field is pulled toward its neighbours (light
    // speed squared times the Laplacian) and down the potential's slope
    // (scaled by the wall width, which sets the field's natural length),
    // less friction. Semi-implicit Euler: the rate first, then the field
    // with the new rate.
    float rate = here.y + dt * (lightSpeed * lightSpeed * (laplacian - slope / (width * width)) - uVacuumFriction * here.y);
    // A touch of smoothing on the rate, toward its neighbours' average. It
    // barely touches waves many cells long but damps the cell-sized ripples
    // a collision throws off, which the grid cannot carry faithfully and
    // would otherwise leave as a fine checkered shimmer.
    float neighbourRate = 0.25 * (rightCell.y + leftCell.y + upCell.y + downCell.y);
    rate = mix(rate, neighbourRate, GRID_DAMPING);
    float field = here.x + dt * rate;
    vec2 next = vec2(field, rate);

    // Plant bubbles of the true vacuum, but only while the tilt clearly
    // leans one way.
    float trueSign = -sign(tilt);
    if (abs(tilt) > 0.5 && uVacuumRate > 0.0) {
      // Each stream plants one bubble in each interval of its own.
      float interval = float(STREAMS) / uVacuumRate;
      for (int stream = 0; stream < STREAMS; stream++) {
        // The streams' intervals are staggered so they do not plant together.
        float shifted = uTime + float(stream) * interval / float(STREAMS);
        float number = floor(shifted / interval);
        // The moment within the interval this one is planted at.
        float moment = number * interval + hash(vec2(number, float(stream) + float(uVacuumSeed) * 3.1)) * interval;
        // Plant it in the step whose span holds that moment.
        if (moment <= shifted && moment > shifted - dt) {
          vec2 random = vec2(hash(vec2(number + 0.5, float(stream) * 5.0 + float(uVacuumSeed))), hash(vec2(float(stream) + 0.25, number * 3.0 + float(uVacuumSeed))));
          vec2 centre = vec2(random.x * aspect, random.y);
          next = plant(next, point, centre, plantRadius(width), width, trueSign);
        }
      }
    }

    // The pointer holds a bubble open where it rests, once it has left the
    // middle, where PASS reports it before it has moved. It plants a little
    // every step, so dragging it draws a trail of the true vacuum.
    vec2 fromMiddle = uMouse - 0.5;
    if (uVacuumPointer > 0.0 && dot(fromMiddle, fromMiddle) > 0.000004 && abs(tilt) > 0.5) {
      vec2 pointer = vec2(uMouse.x * aspect, uMouse.y);
      next = plant(next, point, pointer, plantRadius(width) * uVacuumPointer, width, trueSign);
    }

    // Keep the field and its rate in a sane range.
    next = clamp(next, vec2(-FIELD_LIMIT, -RATE_LIMIT), vec2(FIELD_LIMIT, RATE_LIMIT));
    fragColor = vec4(next, 0.0, 1.0);
    return;
  }

  // ---- The picture ----
  // One state cell in 0-1, for reading slopes.
  vec2 cellUv = 1.0 / vec2(size);
  vec2 field = textureLod(uState, vUv, 0.0).xy;
  // The field's slope across and up, per frame height.
  float fieldRight = textureLod(uState, vUv + vec2(cellUv.x, 0.0), 0.0).x;
  float fieldLeft = textureLod(uState, vUv - vec2(cellUv.x, 0.0), 0.0).x;
  float fieldUp = textureLod(uState, vUv + vec2(0.0, cellUv.y), 0.0).x;
  float fieldDown = textureLod(uState, vUv - vec2(0.0, cellUv.y), 0.0).x;
  vec2 slope = vec2(fieldRight - fieldLeft, fieldUp - fieldDown) / (2.0 * cellSize);

  // The energy density, in the field's own units: the kinetic part (how
  // fast it changes, in wall-crossing times), the gradient part (how
  // steeply it varies, in wall widths) and the potential's height above
  // the valleys. A wall at rest peaks at 0.5, so doubling it makes a
  // resting wall 1 on the Energy field's scale.
  float lightSpeed = max(uVacuumLightSpeed, 1e-3);
  float kinetic = 0.5 * pow(field.y * width / lightSpeed, 2.0);
  float gradient = 0.5 * dot(slope, slope) * width * width;
  float potential = 0.25 * pow(field.x * field.x - 1.0, 2.0);
  float energy = 2.0 * (kinetic + gradient + potential);

  // Output 1: the Energy field.
  if (uOutput == 1) {
    fragColor = vec4(energy, 0.0, 0.0, 1.0);
    return;
  }

  // The picture seen through the field, bent along its slope as if the
  // field's steep places were lenses, a few wall widths at most.
  vec2 bend = slope * width * width * uVacuumRefraction * 0.6;
  bend = bend / (1.0 + length(bend) / (3.0 * width));
  vec2 seenUv = vUv - bend / vec2(aspect, 1.0);
  vec3 picture = toLinear(textureLod(uInput, seenUv, 0.0).rgb);

  // The picture in the true vacuum: its brightness mapped to a new tone
  // between the ink and the paper.
  float tone = luminance(toDisplay(picture));
  if (uVacuumState == 0) {
    // Negative: light becomes dark and dark light.
    tone = 1.0 - tone;
  } else if (uVacuumState == 1) {
    // Flattened: four broad bands, with soft steps between them so they
    // read as bands rather than as jagged edges.
    float banded = tone * 4.0;
    tone = (floor(banded) + smoothstep(0.42, 0.58, fract(banded))) / 4.0;
    tone = mix(0.2, 0.85, tone);
  } else {
    // Darkened: crushed to the dark end, with only a trace of the picture.
    tone = tone * 0.18;
  }
  vec3 collapsed = mix(toLinear(uVacuumInk), toLinear(uVacuumPaper), tone);

  // How far this point has fallen into the true vacuum: 0 in the false
  // vacuum the picture lives in, 1 in the true one. The sign depends on
  // which vacuum the picture began in, which is +1.
  float fallen = smoothstep(0.6, -0.6, field.x);
  vec3 light = mix(picture, collapsed, fallen);

  // The walls and the ringing: light in proportion to the energy, soft at
  // low levels and held below a ceiling so bright collisions do not clip.
  float glow = energy / (1.0 + energy);
  light = mix(light, toLinear(uVacuumWallColor), glow * uVacuumWallLight);

  // Output 0: the picture, dithered so the flat tones do not band.
  fragColor = vec4(dither(toDisplay(light), gl_FragCoord.xy), 1.0);
}
