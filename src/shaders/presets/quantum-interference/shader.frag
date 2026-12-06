/**
 * @name Quantum Interference
 * @what A quantum wave packet sent at a wall with slits in it. The packet
 *       spreads through the slits into fans that cross and interfere, and
 *       a detector strip on the right slowly builds up the familiar bands
 *       one point of light at a time. The wall can be two or more slits
 *       or the dark parts of the picture.
 * @how  The wave function is stepped with the two-dimensional
 *       time-dependent Schrödinger equation, using Visscher's scheme: its
 *       real and imaginary parts are kept apart and updated in turn, half
 *       a step out of phase, which is stable for small steps and keeps the
 *       total probability nearly exact. The wall is a high potential, so a
 *       little of the wave tunnels into it; a band of damping along the
 *       edges absorbs what reaches them, and a source to the left emits
 *       packets of one energy. The density shown is the wave's squared
 *       size, the probability of finding the particle there, and the
 *       detector adds it up over time, drawing points at random in
 *       proportion to it. The detector's slowly fading count is rounded to
 *       the half-float grid at random, so its slow changes add up.
 * @interview Quantum interference here is a Schrödinger equation solved on
 *            the GPU with Visscher's staggered real and imaginary parts, so
 *            the fringes behind the slits are not drawn from a formula: they
 *            appear because the wave really goes through both slits.
 * @simulate 16 0.375
 * @outputs Image, Density
 */

#include "noise.glsl"
#include "color.glsl"
#include "half-float.glsl"

// What the wave meets: a wall with slits, or the picture, whose dark parts
// (or light parts) become walls and the rest open space.
uniform int uQuantumBarrier; // @ui label="Barrier" group="Barrier" options="Slits,Dark parts,Light parts" default=0

// How many slits the wall has.
uniform int uQuantumSlits; // @ui label="Slits" group="Barrier" min=1 max=5 default=2

// How wide each slit is, in frame heights.
uniform float uQuantumSlitWidth; // @ui label="Slit width" group="Barrier" min=0.015 max=0.12 step=0.001 default=0.035

// The distance from one slit's centre to the next, in frame heights.
uniform float uQuantumSlitSpacing; // @ui label="Slit spacing" group="Barrier" min=0.05 max=0.4 step=0.005 default=0.14

// How high the wall's potential is, as a multiple of the wave's energy.
// Below 1 the wave passes over it; a little above, it tunnels through.
uniform float uQuantumWallHeight; // @ui label="Wall height" group="Barrier" min=0.5 max=6 step=0.05 default=4

// How the source sends the wave: a packet every so often, or a steady beam.
uniform int uQuantumSource; // @ui label="Source" group="Wave" options="Packets,Beam" default=0

// The seconds between one packet and the next.
uniform float uQuantumInterval; // @ui label="Interval" group="Wave" min=4 max=30 step=0.5 default=12

// The wave's wavelength, in frame heights: the spacing of its crests,
// which sets how wide the fringes spread.
uniform float uQuantumWavelength; // @ui label="Wavelength" group="Wave" min=0.02 max=0.08 step=0.001 default=0.035

// How fast the packets travel. The wave's energy rises with it, so the
// physics is the same, only quicker.
uniform float uQuantumSpeed; // @ui label="Speed" group="Wave" min=0.25 max=2 step=0.01 default=1

// How tall the source is, in frame heights: a tall source sends nearly
// flat wavefronts, a short one round ones.
uniform float uQuantumSourceHeight; // @ui label="Source height" group="Wave" min=0.05 max=0.6 step=0.01 default=0.3

// How strongly the pointer, once it moves, puts a round obstacle in the
// wave's way. 0 ignores it.
uniform float uQuantumPointer; // @ui label="Pointer" group="Wave" min=0 max=1 step=0.01 default=1

// Picks the detector's points and where the first packet starts.
uniform int uQuantumSeed; // @ui label="Seed" group="Wave" min=0 max=999 default=2

// How bright the probability density is drawn.
uniform float uQuantumExposure; // @ui label="Exposure" group="Look" min=0.2 max=8 step=0.05 default=2

// How much the wave's phase shows: the crests and troughs as a warm and a
// cool tone within the density. 0 shows only the density.
uniform float uQuantumPhase; // @ui label="Phase" group="Look" min=0 max=1 step=0.01 default=0.35

// How much the detector strip has collected before it shows points, and
// so how quickly it fills.
uniform float uQuantumDetector; // @ui label="Detector" group="Look" min=0 max=1 step=0.01 default=0.6

// How much of the picture shows beneath the wave.
uniform float uQuantumPicture; // @ui label="Picture" group="Look" min=0 max=1 step=0.01 default=0

// The colour of the wave's light, and the two tones of its phase.
uniform vec3 uQuantumLight; // @ui label="Density" group="Look" default=#ece6d8
uniform vec3 uQuantumWarm; // @ui label="Crest" group="Look" default=#e4c99a
uniform vec3 uQuantumCool; // @ui label="Trough" group="Look" default=#9fb4c4

// The ground behind everything, a dark slate.
uniform vec3 uQuantumGround; // @ui label="Ground" group="Look" default=#121417

// How the wave moves through a cell, in frame heights squared a second, at
// Speed 1: Planck's constant over the particle's mass, in frame units.
const float DIFFUSIVITY = 0.00067;

// Where the source and the wall stand, as shares of the frame's width, and
// the wall's thickness in frame heights.
const float SOURCE_ACROSS = 0.12;
const float WALL_ACROSS = 0.42;
const float WALL_THICKNESS = 0.02;

// Where the detector strip stands, as a share of the frame's width: far
// enough past the wall for the fans to have crossed into clear bands.
const float DETECTOR_ACROSS = 0.8;

// The band along every edge that absorbs the wave, in frame heights, and
// its strongest damping, a share a second.
const float ABSORBER_WIDTH = 0.1;
const float ABSORBER_STRENGTH = 14.0;

// How long the detector remembers, in seconds: hits older than this fade,
// so the strip never fills solid.
const float DETECTOR_MEMORY = 60.0;

// The wave maker's band: its half-width in frame heights, and how fast it
// pulls the wave to the wave it makes, a share a second.
const float SOURCE_BAND = 0.02;
const float SOURCE_PULL = 40.0;

// The most a part of the wave may grow to, which keeps any accident finite.
const float WAVE_LIMIT = 20.0;

// The wave function at a cell, held inside the grid: real part, imaginary
// part, then the detector's count.
vec4 waveAt(ivec2 cell, ivec2 size) {
  return texelFetch(uState, clamp(cell, ivec2(0), size - 1), 0);
}

// The wavelength used: never shorter than six cells, or the grid would
// bend the wave's speed and direction out of true.
float wavelength(float cellSize) {
  return max(uQuantumWavelength, 6.0 * cellSize);
}

// The potential at a point in frame heights, in units of the wave's energy:
// 0 in open space, the wall height in a wall.
float potential(vec2 point, vec2 uv, float aspect, float cellSize) {
  float wall = 0.0;
  if (uQuantumBarrier == 0) {
    // A wall across the frame, softened over a cell so it has no stairs.
    float acrossWall = abs(point.x - WALL_ACROSS * aspect) - 0.5 * WALL_THICKNESS;
    float inWall = 1.0 - smoothstep(-cellSize, cellSize, acrossWall);
    // The slits, centred on the middle of the frame's height.
    float open = 0.0;
    for (int slit = 0; slit < 5; slit++) {
      if (slit >= uQuantumSlits) {
        continue;
      }
      // This slit's centre: the slits spread evenly about the middle.
      float centre = 0.5 + (float(slit) - 0.5 * float(uQuantumSlits - 1)) * uQuantumSlitSpacing;
      float fromSlit = abs(point.y - centre) - 0.5 * uQuantumSlitWidth;
      open = max(open, 1.0 - smoothstep(-cellSize, cellSize, fromSlit));
    }
    wall = inWall * (1.0 - open);
  } else {
    // The picture: dark parts are walls and light parts open space, or the
    // other way round, with a soft ramp between.
    float brightness = luminance(textureLod(uInput, uv, 0.0).rgb);
    wall = 1.0 - smoothstep(0.25, 0.45, uQuantumBarrier == 1 ? brightness : 1.0 - brightness);
  }

  // The pointer's obstacle, a round bump, once it has left the middle,
  // where PASS reports it before it has moved.
  vec2 fromMiddle = uMouse - 0.5;
  if (uQuantumPointer > 0.0 && dot(fromMiddle, fromMiddle) > 0.000004) {
    float fromPointer = distance(point, vec2(uMouse.x * aspect, uMouse.y)) - 0.04 * uQuantumPointer;
    wall = max(wall, 1.0 - smoothstep(-cellSize, cellSize, fromPointer));
  }
  return wall * uQuantumWallHeight;
}

// How strongly the edges absorb at a point, a share a second: rising as
// the square of the depth into the band, which reflects least.
float absorber(vec2 point, float aspect) {
  float edge = min(min(point.x, aspect - point.x), min(point.y, 1.0 - point.y));
  float depth = clamp(1.0 - edge / ABSORBER_WIDTH, 0.0, 1.0);
  return ABSORBER_STRENGTH * depth * depth;
}

// How strongly the source is emitting at a time, 0 to 1.
float sourceEnvelope(float time) {
  if (uQuantumSource == 1) {
    // A beam: switched on smoothly over the first two seconds.
    return smoothstep(0.0, 2.0, time);
  }
  // Packets: a smooth pulse about a second and a half long in the middle
  // of every interval.
  float phase = mod(time, uQuantumInterval) - 0.5 * uQuantumInterval;
  return exp(-phase * phase / (2.0 * 0.55 * 0.55));
}

void main() {
  // Width over height, so distances are the same both ways.
  float aspect = uResolution.x / uResolution.y;
  // This cell or pixel's place in frame heights.
  vec2 point = vec2(vUv.x * aspect, vUv.y);
  // The state's size in cells, and one cell in frame heights.
  ivec2 size = textureSize(uState, 0);
  float cellSize = 1.0 / float(size.y);

  // The wave's numbers: its wavenumber (crests per frame height, as an
  // angle), the diffusivity at this speed, and the energy and angular
  // frequency they give, E = D k^2 / 2.
  float waveLength = wavelength(cellSize);
  float wavenumber = 6.2831853 / waveLength;
  float diffusivity = DIFFUSIVITY * uQuantumSpeed * (waveLength / 0.035);

  // ---- Step 0: the starting state ----
  if (uStep == 0) {
    float energy = 0.5 * diffusivity * wavenumber * wavenumber;
    // One packet already on its way, a little before the wall, so the
    // first frame shows it and the first seconds show it pass the slits.
    vec2 start = vec2(WALL_ACROSS * aspect - 0.28, 0.5 + (hash(vec2(float(uQuantumSeed), 4.0)) - 0.5) * 0.04);
    vec2 offset = point - start;
    // A Gaussian packet: round-ended, as tall as the source.
    float envelope = exp(-offset.x * offset.x / (2.0 * 0.06 * 0.06) - offset.y * offset.y / (2.0 * pow(0.5 * uQuantumSourceHeight, 2.0)));
    // Moving right: its phase advances with x. The imaginary part is taken
    // half a step later, as Visscher's scheme keeps it.
    float later = -energy * uDelta;
    float real = envelope * cos(wavenumber * offset.x);
    float imaginary = envelope * sin(wavenumber * offset.x + later);
    fragColor = vec4(real, imaginary, 0.0, 1.0);
    return;
  }

  // ---- A step: advance one part of the wave ----
  if (uStep > 0) {
    ivec2 cell = ivec2(gl_FragCoord.xy);
    // Each part is advanced over two draws, so its step is twice a draw's.
    float dt = 2.0 * uDelta;
    // The potential here, in units of the wave's energy, then in its own.
    float energy = 0.5 * diffusivity * wavenumber * wavenumber;
    float wallHere = potential(point, vUv, aspect, cellSize) * energy;
    // Visscher's scheme is stable while the step times the largest energy
    // the grid can hold stays below 2. The largest is the kinetic part of
    // the finest ripple (8/3 D / cell^2 for this Laplacian) plus the wall.
    // If a very large frame would break that, the wave slows instead.
    float maxDiffusivity = (1.8 / dt - wallHere) * cellSize * cellSize / 2.6667;
    float stepDiffusivity = min(diffusivity, maxDiffusivity);

    // This cell and its eight neighbours.
    vec4 here = waveAt(cell, size);
    vec4 sides = waveAt(cell + ivec2(1, 0), size) + waveAt(cell - ivec2(1, 0), size);
    sides += waveAt(cell + ivec2(0, 1), size) + waveAt(cell - ivec2(0, 1), size);
    vec4 corners = waveAt(cell + ivec2(1, 1), size) + waveAt(cell + ivec2(-1, 1), size);
    corners += waveAt(cell + ivec2(1, -1), size) + waveAt(cell + ivec2(-1, -1), size);
    // The nine-point Laplacian of both parts, per cell squared: rounder
    // than the five-point one, so the fringes fan out evenly.
    vec2 laplacian = (4.0 * sides.xy + corners.xy - 20.0 * here.xy) / (6.0 * cellSize * cellSize);
    // The Hamiltonian applied to each part: kinetic (minus half the
    // diffusivity times the Laplacian) plus potential (the wall times the part).
    vec2 hamiltonian = -0.5 * stepDiffusivity * laplacian + wallHere * here.xy;

    // The source is a wave maker: in a band on the left, the wave is pulled
    // toward a wave travelling right at the chosen wavelength and energy,
    // as tall as the source and as strong as its envelope at this moment.
    // To the right of the band the wave runs on by itself; what it sends
    // left is taken up by the absorbing edge.
    vec2 fromSource = point - vec2(SOURCE_ACROSS * aspect, 0.5);
    float band = exp(-fromSource.x * fromSource.x / (2.0 * SOURCE_BAND * SOURCE_BAND));
    float profile = exp(-fromSource.y * fromSource.y / (2.0 * pow(0.5 * uQuantumSourceHeight, 2.0)));
    float target = profile * sourceEnvelope(uTime);
    float travel = wavenumber * fromSource.x - energy * uTime;
    // How much of the way to the target this step goes.
    float pull = 1.0 - exp(-SOURCE_PULL * band * dt);

    // The edges' damping over this step.
    float damping = exp(-absorber(point, aspect) * dt);

    vec4 next = here;
    if (uStep % 2 == 1) {
      // Odd draws advance the real part from the imaginary part's
      // Hamiltonian: dR/dt = H I.
      next.x = (here.x + dt * hamiltonian.y) * damping;
      next.x = mix(next.x, target * cos(travel), pull);
    } else {
      // Even draws advance the imaginary part from the new real part's:
      // dI/dt = -H R.
      next.y = (here.y - dt * hamiltonian.x) * damping;
      next.y = mix(next.y, target * sin(travel), pull);
      // The detector adds up the density it has seen and lets it fade,
      // keeping about a third of it after DETECTOR_MEMORY seconds, so it
      // remembers about a minute.
      next.z = here.z * exp(-dt / DETECTOR_MEMORY) + dot(here.xy, here.xy) * dt;
    }

    // Keep every part finite and in range.
    next.xy = clamp(next.xy, -WAVE_LIMIT, WAVE_LIMIT);
    next.z = clamp(next.z, 0.0, 1000.0);
    // The detector's count is rounded to the half-float grid at random: a
    // draw's fading, and its adding where the wave is faint, change it by
    // far less than the grid's spacing, so plain rounding would undo them
    // and it would never forget. On odd draws it is unchanged and already
    // on the grid, so it stays. The random number is new for each cell and
    // draw: the cell's own, mixed with the draw's number.
    float random = hash(vec2(hash(gl_FragCoord.xy + 23.7), float(uStep)));
    // The count, rounded with it.
    next.z = halfRound(next.z, random);
    // Store the wave and the count.
    fragColor = vec4(next.xyz, 1.0);
    return;
  }

  // ---- The picture ----
  // The four cells around this pixel. The wave turns over every few cells,
  // so blending the parts first and squaring after would dip between
  // cells and stripe the density; instead each cell's density is found
  // and the densities are blended.
  vec2 cellPlace = vUv * vec2(size) - 0.5;
  ivec2 corner = ivec2(floor(cellPlace));
  vec2 blend = cellPlace - floor(cellPlace);
  vec4 wave00 = waveAt(corner, size);
  vec4 wave10 = waveAt(corner + ivec2(1, 0), size);
  vec4 wave01 = waveAt(corner + ivec2(0, 1), size);
  vec4 wave11 = waveAt(corner + ivec2(1, 1), size);
  // The probability density: the wave's squared size, blended.
  float density = mix(mix(dot(wave00.xy, wave00.xy), dot(wave10.xy, wave10.xy), blend.x), mix(dot(wave01.xy, wave01.xy), dot(wave11.xy, wave11.xy), blend.x), blend.y);
  // The nearest cell's wave, for its phase.
  vec4 wave = blend.x < 0.5 ? (blend.y < 0.5 ? wave00 : wave01) : (blend.y < 0.5 ? wave10 : wave11);

  // Output 1: the Density field.
  if (uOutput == 1) {
    fragColor = vec4(density, 0.0, 0.0, 1.0);
    return;
  }

  // The ground, with the picture faintly beneath.
  vec3 picture = toLinear(textureLod(uInput, vUv, 0.0).rgb);
  vec3 light = mix(toLinear(uQuantumGround), picture, uQuantumPicture);

  // The walls, as fine diagonal hatching in a muted bone, the draughtsman's
  // mark for a solid cut through.
  // Walls taken from the picture can fill much of the frame, so they are
  // drawn there as a darker shade with only a faint hatch.
  float wall = potential(point, vUv, aspect, 1.0 / uResolution.y) / max(uQuantumWallHeight, 1e-3);
  float hatch = 1.0 - smoothstep(0.15, 0.35, abs(fract((gl_FragCoord.x + gl_FragCoord.y) / 6.0) - 0.5));
  float wallInk = uQuantumBarrier == 0 ? 0.45 + 0.55 * hatch : 0.25 + 0.2 * hatch;
  float wallTone = uQuantumBarrier == 0 ? 0.22 : 0.06;
  light = mix(light, toLinear(uQuantumLight) * wallTone, wall * wallInk);

  // The density as light. Its square root is taken first, as a
  // photographic plate compresses a wide range, so the faint fans behind
  // the slits show beside the dense packet; then it rises smoothly to a
  // ceiling so a dense spot never clips.
  float shown = 1.0 - exp(-sqrt(density) * uQuantumExposure);
  // Its colour: the density's light, tinted toward the crest or the
  // trough tone by the cosine of the phase.
  float phase = atan(wave.y, wave.x + 1e-9);
  vec3 tone = mix(toLinear(uQuantumCool), toLinear(uQuantumWarm), 0.5 + 0.5 * cos(phase));
  vec3 waveColor = mix(toLinear(uQuantumLight), tone, uQuantumPhase);
  light += waveColor * shown;

  // The detector strip: a thin line where it stands, and points of light
  // inside it, each fixed in place and lit once the density collected at
  // its height passes its own random threshold, so the bands build up one
  // point at a time.
  float detectorX = DETECTOR_ACROSS * aspect;
  float fromDetector = point.x - detectorX;
  float pixel = 1.0 / uResolution.y;
  if (fromDetector > 0.0 && fromDetector < 0.035) {
    // The density this height has collected, read on the detector's line.
    float collected = textureLod(uState, vec2(detectorX / aspect, vUv.y), 0.0).z;
    // Points on a grid of two-pixel squares, each with its own threshold.
    vec2 dot2 = floor(gl_FragCoord.xy / 2.0);
    float threshold = hash(dot2 + float(uQuantumSeed) * 17.0);
    float lit = step(threshold, 1.0 - exp(-collected * uQuantumDetector * 150.0));
    light = mix(light * 0.5, toLinear(uQuantumLight), lit);
  }
  // The detector's edge line, a pixel wide.
  light = mix(light, toLinear(uQuantumLight) * 0.35, 1.0 - smoothstep(0.0, pixel, abs(fromDetector)));

  // Output 0: the picture, dithered so the soft density does not band.
  fragColor = vec4(dither(toDisplay(light), gl_FragCoord.xy), 1.0);
}
