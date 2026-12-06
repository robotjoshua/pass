/**
 * @name Visual Resonance
 * @what Turns input A into a sheet of tiny coupled clocks. Each ticks at a
 *       rate set by the picture's brightness and pulls on its neighbours,
 *       so patches fall into step and send slow rings and spirals across
 *       the picture, drawn as fine contour lines over it. Bright shapes
 *       become pacemakers whose rings outline them.
 * @how  A Kuramoto lattice: every cell is an oscillator with a phase, kept
 *       as a unit vector so it never wraps, rounded to the half-float grid
 *       at random so slow turns add up. Each step it turns at its own
 *       natural frequency (from the picture's luminance, plus a small fixed
 *       scatter) and is turned toward the phase of its eight neighbours in
 *       proportion to the sine of the difference, the Kuramoto coupling.
 *       Above a critical coupling, neighbouring cells lock; faster cells
 *       lead and their phase spreads outward as target waves, and the
 *       twists left from the start become spiral waves. The picture draw
 *       reads the phase between cells and draws its level lines.
 * @interview It is a Kuramoto model on a grid, where each pixel is an
 *            oscillator whose natural frequency comes from the image's
 *            brightness, so when the coupling crosses its threshold the
 *            picture organises itself into phase waves that trace its
 *            shapes.
 * @simulate 8 0.5
 * @outputs Image, Energy
 */

#include "noise.glsl"
#include "color.glsl"
#include "half-float.glsl"

// How strongly each oscillator pulls on its neighbours. Low leaves them in
// a restless scatter; past about a third they lock into waves; high spreads
// the waves wider and smoother.
uniform float uResonanceCoupling; // @ui label="Coupling" group="Oscillators" min=0 max=1 step=0.01 default=0.4

// The natural frequency of a mid-grey cell, in cycles a second.
uniform float uResonanceFrequency; // @ui label="Frequency" group="Oscillators" min=0.02 max=0.6 step=0.01 default=0.18

// How much brighter cells run faster than darker ones, in cycles a second
// from black to white. This is what makes the picture's shapes into
// pacemakers.
uniform float uResonanceSpread; // @ui label="Picture" group="Oscillators" min=0 max=1 step=0.01 default=0.45

// A small fixed scatter of frequency between cells, which seeds spirals
// and keeps flat areas alive.
uniform float uResonanceScatter; // @ui label="Scatter" group="Oscillators" min=0 max=1 step=0.01 default=0.2

// How the start is arranged: smooth random phases with this many twists
// across the frame.
uniform float uResonanceTwist; // @ui label="Start twists" group="Oscillators" min=0 max=8 step=0.1 default=3

// Picks another start.
uniform int uResonanceSeed; // @ui label="Seed" group="Oscillators" min=0 max=999 default=5

// How the phase is drawn over the picture: fine contour lines, broad bands
// of light and shade, or the phase alone, ink on a light ground.
uniform int uResonanceView; // @ui label="View" group="Look" options="Contours,Bands,Phase only" default=0

// How many lines or bands make one full cycle of phase.
uniform int uResonanceLines; // @ui label="Lines per cycle" group="Look" min=1 max=6 default=2

// How strong the lines or bands are.
uniform float uResonanceStrength; // @ui label="Strength" group="Look" min=0 max=1 step=0.01 default=0.65

// The width of a contour line, in pixels on a frame 1080 high.
uniform float uResonanceLineWidth; // @ui label="Line width" group="Look" min=0.5 max=4 step=0.05 default=1.3

// The colour of the lines over light parts of the picture.
uniform vec3 uResonanceInk; // @ui label="Ink" group="Look" default=#15171a

// The colour of the lines over dark parts, so they read everywhere.
uniform vec3 uResonanceLightInk; // @ui label="Light ink" group="Look" default=#e4e0d6

// How strongly the pointer acts as a pacemaker, a spot that runs fast and
// sends out rings. 0 ignores it.
uniform float uResonancePointer; // @ui label="Pointer" group="Look" min=0 max=1 step=0.01 default=0.5

// The phase diffuses across the lattice at Coupling 1 with this constant,
// in frame heights squared a second. It sets how wide the waves are.
const float MOST_DIFFUSION = 0.0005;

// The share of the explicit step's stability limit the coupling may use.
// The stencil below stays stable while step × rate stays under about 1.25;
// keeping it under 0.9 leaves a margin. At very large states the coupling
// is capped here rather than allowed to blow up.
const float STABLE_SHARE = 0.9;

// A turn in radians.
const float TAU = 6.2831853;

// The natural frequency of the oscillator at `uv`, in radians a second.
// `scatter` is the cell's own fixed offset, -1 to 1.
float naturalFrequency(vec2 uv, float scatter) {
  // The picture's luminance here, 0 black to 1 white.
  float brightness = luminance(clamp(texture(uInput, uv).rgb, 0.0, 1.0));
  // Mid-grey runs at the base frequency; brighter runs faster.
  float cycles = uResonanceFrequency + uResonanceSpread * (brightness - 0.5) + 0.05 * uResonanceScatter * scatter;
  // The pointer: a fast spot, when the pointer has left its resting place
  // in the middle (where it waits until it first enters the preview).
  float present = step(0.0001, distance(uMouse, vec2(0.5)));
  // How far this cell is from the pointer, in frame heights.
  vec2 offset = (uv - uMouse) * vec2(uResolution.x / uResolution.y, 1.0);
  // A spot about a twentieth of the frame across, running up to half a
  // cycle a second faster.
  cycles += present * uResonancePointer * 0.5 * exp(-dot(offset, offset) / 0.0025);
  return TAU * cycles;
}

void main() {
  // State (RGBA16F, state size): r, g the phase as a unit vector (cos, sin);
  // b the local order, how in step the neighbourhood is (0-1, smoothed);
  // a the cell's fixed frequency scatter (-1 to 1), drawn at the start.
  ivec2 size = textureSize(uState, 0);

  if (uStep == 0) {
    // The start: a smooth random phase, so the first picture is already a
    // set of soft rings with a few twists, rather than noise.
    vec2 place = vUv * vec2(float(size.x) / float(size.y), 1.0);
    // The seed moves the noise far across its plane.
    vec2 seedShift = vec2(float(uResonanceSeed) * 17.31, float(uResonanceSeed) * 9.73);
    // Two layers of smooth noise, the second finer; the twist count scales
    // how many turns of phase they span.
    float turns = uResonanceTwist * (valueNoise(place * 2.0 + seedShift) + 0.35 * valueNoise(place * 5.0 - seedShift));
    float phase = TAU * turns;
    // The fixed scatter, one random number per cell.
    float scatter = hash(floor(vUv * vec2(size)) + seedShift) * 2.0 - 1.0;
    fragColor = vec4(cos(phase), sin(phase), 0.5, scatter);
    return;
  }

  if (uStep > 0) {
    // This cell, and its state.
    ivec2 cell = ivec2(gl_FragCoord.xy);
    vec4 here = texelFetch(uState, cell, 0);
    // Its phase as a unit vector; renormalised in case rounding stretched it.
    vec2 phase = here.rg / max(length(here.rg), 0.0001);

    // The weighted mean of the eight neighbours' phase vectors: 0.2 for
    // each side and 0.05 for each corner, the isotropic stencil that keeps
    // rings round rather than square. The edges repeat their last cells.
    ivec2 last = size - 1;
    vec2 mean = 0.2 * (
      texelFetch(uState, clamp(cell + ivec2(1, 0), ivec2(0), last), 0).rg +
      texelFetch(uState, clamp(cell + ivec2(-1, 0), ivec2(0), last), 0).rg +
      texelFetch(uState, clamp(cell + ivec2(0, 1), ivec2(0), last), 0).rg +
      texelFetch(uState, clamp(cell + ivec2(0, -1), ivec2(0), last), 0).rg
    ) + 0.05 * (
      texelFetch(uState, clamp(cell + ivec2(1, 1), ivec2(0), last), 0).rg +
      texelFetch(uState, clamp(cell + ivec2(-1, 1), ivec2(0), last), 0).rg +
      texelFetch(uState, clamp(cell + ivec2(1, -1), ivec2(0), last), 0).rg +
      texelFetch(uState, clamp(cell + ivec2(-1, -1), ivec2(0), last), 0).rg
    );

    // The coupling rate per second, from a diffusion in frame units: the
    // stencil spreads phase as 0.3 × rate × cell size squared, so the rate
    // is the diffusion over that. The same waves at every state size.
    float cellSize = 1.0 / float(size.y);
    float rate = uResonanceCoupling * MOST_DIFFUSION / (0.3 * cellSize * cellSize);
    // Capped so the explicit step stays stable.
    rate = min(rate, STABLE_SHARE / uDelta);

    // Kuramoto: the pull toward the neighbours is the sine of the phase
    // difference, which for unit vectors is their cross product, scaled by
    // how much the neighbours agree among themselves (|mean|).
    float pull = rate * (phase.x * mean.y - phase.y * mean.x);
    // The turn this step: own frequency plus the pull.
    float turn = (naturalFrequency(vUv, here.a) + pull) * uDelta;
    // Turn the phase vector by that angle.
    vec2 next = vec2(phase.x * cos(turn) - phase.y * sin(turn), phase.x * sin(turn) + phase.y * cos(turn));
    // The local order, eased so it reads smoothly: how well the
    // neighbourhood agrees, 0 scattered to 1 in step.
    float order = mix(here.b, clamp(length(mean), 0.0, 1.0), 0.02);
    // The phase vector is rounded to the half-float grid at random: a slow
    // cell turns by less than the grid's spacing in one step, so plain
    // rounding would undo the turn and it would stand still. Each of its
    // two parts has a random number of its own, new for every cell and
    // step: the cell's own, mixed with the step's number.
    vec2 random = vec2(hash(vec2(hash(gl_FragCoord.xy + 13.1), float(uStep))), hash(vec2(hash(gl_FragCoord.xy + 29.7), float(uStep))));
    // The turned phase, brought back to length 1.
    vec2 unit = normalize(next);
    // Each part rounded with its own number.
    vec2 storedPhase = vec2(halfRound(unit.x, random.x), halfRound(unit.y, random.y));
    // Store the phase, the order and the cell's fixed scatter.
    fragColor = vec4(storedPhase, order, here.a);
    return;
  }

  // The picture. The phase between cells: the state read with blending,
  // which averages the neighbouring vectors; its angle is the phase and its
  // length falls toward 0 at a spiral's core, where phases disagree.
  vec4 state = texture(uState, vUv);
  float coherence = clamp(length(state.rg), 0.0, 1.0);
  float phase = atan(state.g, state.r + 0.000001);

  if (uOutput == 1) {
    // Energy: how excited the cell is, highest at the crest of each wave
    // where the phase passes 0, and only where the neighbourhood is in step.
    fragColor = vec4(0.5 * (1.0 + cos(phase)) * state.b * coherence, 0.0, 0.0, 1.0);
    return;
  }

  // The picture beneath, as light.
  vec3 picture = toLinear(texture(uInput, vUv).rgb);
  // The ink, as light: dark ink over light parts of the picture, light ink
  // over dark parts, blended across the mid-tones so a line never breaks.
  float pictureTone = luminance(toDisplay(picture));
  vec3 ink = mix(toLinear(uResonanceLightInk), toLinear(uResonanceInk), smoothstep(0.2, 0.45, pictureTone));

  // A smooth wave with the chosen number of cycles per turn of phase.
  float lines = float(uResonanceLines);
  float wave = sin(lines * phase);
  // How fast it changes from one pixel to the next, so a line can be drawn
  // at an even width in pixels whatever the spacing of the rings.
  float slope = max(fwidth(wave), 0.0001);
  // Distance to the nearest place the wave crosses 0 going up, in pixels:
  // only the crossings where cos is positive, one line per cycle.
  float toLine = abs(wave) / slope;
  float onRising = step(0.0, cos(lines * phase));
  // The line's half width in pixels at this frame size.
  float halfWidth = 0.5 * uResonanceLineWidth * uResolution.y / 1080.0;
  // 1 on the line, fading over a pixel; fainter at spiral cores, where the
  // phase means little.
  float line = (1.0 - smoothstep(halfWidth - 0.5, halfWidth + 0.5, toLine)) * onRising * smoothstep(0.1, 0.5, coherence);

  vec3 light;
  if (uResonanceView == 1) {
    // Bands: the picture lit and shaded in broad soft stripes that follow
    // the phase, like interference fringes.
    float band = 0.5 + 0.5 * cos(lines * phase);
    light = picture * mix(1.0, mix(0.35, 1.15, band), uResonanceStrength * coherence);
  } else if (uResonanceView == 2) {
    // Phase only: dark ink lines on a ground of the light ink.
    vec3 ground = toLinear(uResonanceLightInk);
    ink = toLinear(uResonanceInk);
    // A soft shade between lines, so the waves read in tone too.
    float band = 0.5 + 0.5 * cos(lines * phase);
    light = mix(ground * mix(0.8, 1.0, band), ink, line * uResonanceStrength);
  } else {
    // Contours: ink lines over the picture.
    light = mix(picture, ink, line * uResonanceStrength);
  }

  // Back to display values, dithered against banding.
  fragColor = vec4(dither(toDisplay(light), gl_FragCoord.xy), 1.0);
}
