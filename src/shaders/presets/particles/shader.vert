/**
 * @name Particles
 * @what Draws thousands of drifting points of light that gather to spell out
 *       the bright parts of the second input, so a logo or a word forms out
 *       of dust as progress rises.
 * @how  This is a vertex shader: it runs once per particle and decides where
 *       that particle is drawn. Each particle gets a random spot and is
 *       carried away from it along a slowly changing flow built from smooth
 *       noise: one part stirs the dust in swirls without ever squeezing it
 *       together, and a second part gathers it into strands. It also gets a
 *       home, found by trying random spots on the second input until one
 *       lands on a bright area. Progress moves the particle from the first
 *       to the second, each with its own short delay, and the pointer pushes
 *       nearby particles aside.
 * @interview The particles are stateless: every frame the vertex shader
 *            recomputes each point's position from its index alone, using
 *            hashes for randomness, a few steps along curl noise for the
 *            drift, and rejection sampling of a texture to find a spot
 *            inside the logo.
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

// How far the flow carries the loose particles from their starting places,
// as a fraction of the frame height.
uniform float uDrift; // @ui label="Drift" group="Motion" min=0 max=0.3 step=0.005 default=0.05

// How fast the flow changes.
uniform float uSpeed; // @ui label="Speed" group="Motion" min=0 max=2 step=0.01 default=0.3

// How wide one swirl of the flow is, as a fraction of the frame height.
uniform float uSwirlSize; // @ui label="Swirl size" group="Motion" min=0.15 max=1 step=0.01 default=0.35

// How much the flow gathers the dust into strands. 0 only stirs it and
// leaves it evenly spread.
uniform float uWisps; // @ui label="Wisps" group="Motion" min=0 max=1 step=0.01 default=0.6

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

// How many short steps a particle takes along the flow. More steps follow
// the curves of the swirls more closely. Every step measures the flow, which
// costs eight noise lookups, so low quality takes fewer and cuts corners a
// little on the tightest swirls.
#if PASS_QUALITY == 1
const int FLOW_STEPS = 8;
#else
const int FLOW_STEPS = 4;
#endif

// The longest a single step may be, in swirls, for a flow of speed 1. A
// longer step overshoots the tightest curves and folds the dust over on
// itself, which shows as bright creases. At high quality the controls never
// ask for more than this. At low quality, with half the steps, the widest
// Drift through the smallest swirls is cut short instead.
const float MAX_STRIDE = 0.125;

// How wide the band along each edge of the frame is in which the flow turns
// to run beside the edge, in swirls.
const float WALL_WIDTH = 0.5;

// Scales the flow so that Drift reads as a distance. The slope of the
// landscape is mostly between 0 and 2, so half of it carries a typical
// particle a little under the full Drift.
const float FLOW_GAIN = 0.5;

// How far to either side the flow looks to measure a slope, in swirls. Small
// enough to follow the noise closely, large enough for the difference
// between the two readings to be well above rounding error.
const float SLOPE_REACH = 0.05;

// How strong the gathering flow is beside the stirring one with Wisps at 1.
// At two and a half times as strong, a middling Drift is enough to draw the
// dust into strands.
const float GATHER_GAIN = 2.5;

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

// The landscape the flow is made from: a smooth surface of hills and
// hollows, one number for each place, that changes as `moment` goes by.
// Hills are above zero and hollows below. `point` is measured in swirls.
float flowHeight(vec2 point, float moment) {
  // Two layers of smooth noise sliding across each other. One layer alone
  // would only slide along in one piece. Two crossing make hills that rise,
  // sink and merge, so the swirls keep changing shape. The second layer is
  // turned by LAYER_TURN, from noise.glsl, and moved aside: the noise is
  // built on a square grid, and two grids lying the same way would leave
  // strands that run dead straight across and up. Each layer runs from 0 to
  // 1, so taking 1 off the pair centres the landscape on zero.
  return valueNoise(point + vec2(moment, 0.0)) +
    valueNoise(LAYER_TURN * point + vec2(31.7, 11.3) - vec2(0.0, moment)) -
    1.0;
}

// How freely the flow moves at a place: 0 at the edges of the frame, rising
// to 1 a band's width inside. `frame` is the size of the frame in swirls.
float wallFade(vec2 point, vec2 frame) {
  // How far this place is from the nearest edge.
  vec2 fromEdges = min(point, frame - point);
  float fromEdge = min(fromEdges.x, fromEdges.y);

  // That distance as a share of the band, on a curve that climbs at once
  // and levels off as it reaches 1.
  float inward = clamp(fromEdge / WALL_WIDTH, 0.0, 1.0);
  return inward * (2.0 - inward);
}

// Which way the flow moves at a place, and how fast. It is the sum of two
// flows read from the same landscape.
//
// The first follows the contour lines: it circles every hill and hollow and
// never runs uphill or downhill. This is curl noise, from "Curl-Noise for
// Procedural Fluid Flow" by Bridson, Houriham and Nordenstam (2007). A flow
// like that cannot pile up anywhere or leave a gap, because as much always
// arrives at a place as leaves it, so it stirs the dust and keeps it evenly
// spread.
//
// The second runs straight downhill, and does the opposite: it gathers the
// dust along the valley floors, where it shows as strands. `gather` sets how
// much of it is added.
vec2 flowAt(vec2 point, vec2 frame, float moment, float gather) {
  // A short way right and a short way up, to look to either side with.
  vec2 aside = vec2(SLOPE_REACH, 0.0);
  vec2 ahead = vec2(0.0, SLOPE_REACH);

  // The height a little to the right, left, above and below.
  float right = flowHeight(point + aside, moment);
  float left = flowHeight(point - aside, moment);
  float above = flowHeight(point + ahead, moment);
  float below = flowHeight(point - ahead, moment);

  // The slope: how fast the height rises going right, and going up. Each is
  // the difference between two readings divided by the distance between
  // them. The slope points straight uphill.
  vec2 slope = vec2(right - left, above - below) / (2.0 * SLOPE_REACH);

  // The same slope for a landscape flattened to nothing along the edges of
  // the frame. A landscape that is level along an edge has the edge itself
  // as a contour line, so a flow along its contours runs beside the edges
  // and never across them. No dust leaves the frame and none leaves a gap
  // behind it. This is how the curl noise paper keeps a flow inside walls.
  vec2 walledSlope =
    vec2(
      right * wallFade(point + aside, frame) - left * wallFade(point - aside, frame),
      above * wallFade(point + ahead, frame) - below * wallFade(point - ahead, frame)
    ) /
    (2.0 * SLOPE_REACH);

  // A quarter turn of a slope runs along the contour line: the stirring flow.
  vec2 stirring = vec2(walledSlope.y, -walledSlope.x);

  // Straight downhill is the slope turned around: the gathering flow. It
  // fades out toward the edges so that it cannot carry dust over them.
  vec2 gathering = -slope * wallFade(point, frame);

  return stirring + gathering * gather * GATHER_GAIN;
}

void main() {
  // gl_VertexID is this particle's number, counting from 0. Splitting it
  // into a row and column gives every particle its own pair of small whole
  // numbers, which the hash function handles more evenly than one large one.
  vec2 seed = vec2(float(gl_VertexID % 256), float(gl_VertexID / 256));

  // The particle's loose position: a random spot on the frame.
  vec2 loose = vec2(random(seed, 1.0), random(seed, 2.0));

  // Width divided by height, used to measure distance evenly on both axes.
  float aspect = uResolution.x / uResolution.y;

  // The size of the frame measured in swirls, and where the particle's spot
  // is in it. Stretching x by the aspect keeps the swirls round on a wide
  // frame.
  vec2 frame = vec2(aspect, 1.0) / uSwirlSize;
  vec2 adrift = loose * frame;

  // Each particle is carried its own share of the full distance, from 0.3 to
  // all of it, so neighbours part company and the dust has some depth.
  // Under the stirring flow every share stays evenly spread on its own, so
  // the mix does too.
  float reach = uDrift * mix(0.3, 1.0, random(seed, 8.0));

  // The length of one step, in swirls, for a flow of speed 1, and never
  // longer than a step can safely be.
  float stride = min(reach / uSwirlSize * FLOW_GAIN / float(FLOW_STEPS), MAX_STRIDE);

  // Carry the particle along the flow a step at a time: ask the flow which
  // way it runs here, move a short way, and ask again. Nothing is remembered
  // from the frame before. The whole trip is walked afresh every frame, from
  // the same starting spot, through a flow that has changed very slightly,
  // so the particle's place moves smoothly as time passes. Dust that is
  // being gathered gets part of the way to a valley floor in one trip and no
  // farther, which is why the strands stay soft.
  for (int stepNumber = 0; stepNumber < FLOW_STEPS; stepNumber++) {
    adrift += flowAt(adrift, frame, uTime * uSpeed, uWisps) * stride;
  }

  // Back from swirls to a 0-1 position on the frame.
  loose = adrift / frame;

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
