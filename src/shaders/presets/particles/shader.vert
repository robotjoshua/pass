/**
 * @name Particles
 * @what Draws thousands of drifting points of light that gather to spell out
 *       the bright parts of the second input, so a logo or a word forms out
 *       of dust as progress rises.
 * @how  This is a vertex shader: it runs once per particle and decides where
 *       that particle is drawn. Each particle gets a random drifting
 *       position, and a home found by trying random spots on the second
 *       input until one lands on a bright area. Progress moves the particle
 *       from the first to the second, each with its own short delay, and
 *       the pointer pushes nearby particles aside.
 * @interview The particles are stateless: every frame the vertex shader
 *            recomputes each point's position from its index alone, using
 *            hashes for randomness and rejection sampling of a texture to
 *            find a spot inside the logo.
 * @particles 60000
 */

#include "noise.glsl"

// The colour most particles are.
uniform vec3 uColor; // @ui label="Colour" group="Look" default=#ffffff

// A second colour some particles lean toward, for variety.
uniform vec3 uColorB; // @ui label="Second colour" group="Look" default=#6b8afd

// The width of a particle, in pixels on a frame 1080 pixels high.
uniform float uPointSize; // @ui label="Size" group="Look" min=1 max=12 step=0.1 default=3.5

// How bright each particle is. Particles add up where they overlap.
uniform float uBrightness; // @ui label="Brightness" group="Look" min=0.05 max=1 step=0.01 default=0.3

// How far the loose particles wander around their starting places.
uniform float uDrift; // @ui label="Drift" group="Motion" min=0 max=0.3 step=0.005 default=0.05

// How fast they wander.
uniform float uSpeed; // @ui label="Speed" group="Motion" min=0 max=2 step=0.01 default=0.3

// How much the gathered particles tremble in place. 0 holds them still.
uniform float uShimmer; // @ui label="Shimmer" group="Motion" min=0 max=0.02 step=0.0005 default=0.002

// How far the pointer pushes particles away, as a fraction of the frame height.
uniform float uRepel; // @ui label="Strength" group="Pointer" min=0 max=0.3 step=0.005 default=0.03

// How far from the pointer that push reaches.
uniform float uRepelRadius; // @ui label="Radius" group="Pointer" min=0.02 max=0.5 step=0.01 default=0.12

// How many random spots a particle tries when looking for a bright area.
// Every try is a texture read for every particle, so low quality tries fewer
// and leaves a few more particles without a home.
#if PASS_QUALITY == 1
const int HOME_ATTEMPTS = 32;
#else
const int HOME_ATTEMPTS = 16;
#endif

// How much each channel adds to perceived brightness.
const vec3 LUMA_WEIGHTS = vec3(0.2126, 0.7152, 0.0722);

// A full turn in radians.
const float FULL_TURN = 6.2831853;

// One of many unrelated random numbers, 0 to 1, belonging to one particle.
// `seed` identifies the particle and `which` picks the number. The same
// inputs always give the same answer, which is what lets a particle keep its
// place from frame to frame without anything being stored.
float random(vec2 seed, float which) {
  // The odd fractions stop one particle's numbers from landing on another's.
  return hash(seed + which * vec2(0.1031, 0.2377));
}

void main() {
  // gl_VertexID is this particle's number, counting from 0. Splitting it
  // into a row and column gives every particle its own pair of small whole
  // numbers, which the hash function handles more evenly than one large one.
  vec2 seed = vec2(float(gl_VertexID % 256), float(gl_VertexID / 256));

  // The particle's loose position: a random spot on the frame.
  vec2 loose = vec2(random(seed, 1.0), random(seed, 2.0));

  // Wander around that spot. Smooth noise picks a direction that changes
  // slowly over time, and nearby particles get similar directions, so they
  // drift in loose currents instead of jittering.
  float heading = valueNoise(loose * 3.0 + uTime * uSpeed * 0.2) * FULL_TURN * 2.0;

  // Each particle goes its own fraction of the full distance. If they all
  // went the same distance, neighbours would stay in step and the dust would
  // bunch into hard lines where two currents meet.
  float reach = uDrift * random(seed, 8.0);
  loose += vec2(cos(heading), sin(heading)) * reach;

  // Look for a home on a bright part of the second input. This is rejection
  // sampling: pick a random spot, keep it if the picture is bright there,
  // otherwise try again. Bright areas end up with the most particles.
  vec2 home = vec2(0.5);
  float foundHome = 0.0;
  for (int attempt = 0; attempt < HOME_ATTEMPTS; attempt++) {
    // Three fresh random numbers for this try: a spot and a pass mark.
    float tryNumber = float(attempt) * 3.0 + 10.0;
    vec2 spot = vec2(random(seed, tryNumber), random(seed, tryNumber + 1.0));
    float passMark = random(seed, tryNumber + 2.0);

    // The brightness of the second input at that spot. A vertex shader must
    // say which size of the texture to read, and 0 is full size.
    float brightness = dot(textureLod(uInputB, spot, 0.0).rgb, LUMA_WEIGHTS);

    // Keep the spot if it is brighter than the pass mark. A random pass mark
    // means a half-bright area keeps about half the particles that try it.
    // The small floor stops pure black from ever passing.
    if (brightness > passMark * 0.9 + 0.05) {
      home = spot;
      foundHome = 1.0;
      break;
    }
  }

  // A slight tremble around home so the gathered shape looks alive. Each
  // particle has its own rhythm.
  float tremble = uTime * 3.0 + random(seed, 3.0) * FULL_TURN;
  home += vec2(cos(tremble), sin(tremble * 1.3)) * uShimmer;

  // Each particle leaves at its own moment: its delay is up to half of the
  // progress range, and its trip takes the other half.
  float delay = random(seed, 4.0) * 0.5;

  // How far this particle is along its trip, eased so it starts and stops
  // gently.
  float gathered = smoothstep(delay, delay + 0.5, uProgress);

  // Move from the loose position to home.
  vec2 position = mix(loose, home, gathered);

  // Width divided by height, used to measure distance evenly on both axes.
  float aspect = uResolution.x / uResolution.y;

  // The arrow from the pointer to the particle, and its length.
  vec2 fromPointer = (position - uMouse) * vec2(aspect, 1.0);
  float distanceToPointer = length(fromPointer);

  // Push the particle straight away from the pointer. The push is full at
  // the pointer and fades to nothing at the radius. The max() avoids
  // dividing by zero for a particle exactly under the pointer.
  float push = uRepel * (1.0 - smoothstep(0.0, uRepelRadius, distanceToPointer));
  position += fromPointer / max(distanceToPointer, 0.0001) * push / vec2(aspect, 1.0);

  // Place the point. Positions on screen run from -1 to 1, so the 0-1
  // position is stretched to fit.
  gl_Position = vec4(position * 2.0 - 1.0, 0.0, 1.0);

  // The size of the point in real pixels, scaled with the frame so it looks
  // the same at any resolution, and varied a little between particles.
  gl_PointSize = uPointSize * (uResolution.y / 1080.0) * mix(0.6, 1.4, random(seed, 5.0));

  // Most particles take the main colour; a random share lean to the second.
  vec3 color = mix(uColor, uColorB, random(seed, 6.0) * random(seed, 7.0));

  // A particle that found no home fades out as the shape gathers, so stray
  // points do not blur the result.
  float visible = mix(1.0, foundHome, gathered);

  // Hand the colour and brightness to PASS's point shader, which draws the
  // particle as a soft round dot.
  vColor = vec4(color, uBrightness * visible);
}
