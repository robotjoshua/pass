/**
 * @name Orbital Patterns
 * @what Bodies circle a centre on Kepler's ellipses and leave hairline
 *       trails that build up into rosettes, like a long exposure on an
 *       astronomical plate; lines strung between neighbouring bodies
 *       weave the figures their periods make together.
 * @how  Each body's place on its ellipse is found from the time by
 *       solving Kepler's equation with a few rounds of Newton's method,
 *       so it moves fastest where it is nearest the centre. Every frame
 *       the short line from where each body was to where it is now is
 *       added to the last frame's picture, which PASS hands back as
 *       feedback, after that picture has been dimmed by a share that
 *       depends on how long the frame lasted. The bodies and the centre
 *       are drawn over the top and taken off again before the next frame,
 *       so only the trails are remembered.
 * @interview Orbit trails are temporal accumulation: each frame adds one
 *            line segment per body to a feedback buffer that decays by a
 *            half-life scaled with the frame time, so the picture is the
 *            same at any frame rate.
 */

#include "noise.glsl"
#include "color.glsl"

// How many bodies circle the centre.
uniform int uOrbitalBodies; // @ui label="Bodies" group="Form" min=1 max=8 default=4

// How many times longer each body takes to go round than the one inside
// it. Simple fractions lock neighbours into a repeating figure: 1.625 is
// 13 to 8, the rhythm of Venus and the Earth.
uniform float uOrbitalRatio; // @ui label="Period ratio" group="Form" min=1.1 max=3 step=0.001 default=1.625

// How stretched the orbits are. 0 gives circles.
uniform float uOrbitalEccentricity; // @ui label="Eccentricity" group="Form" min=0 max=0.8 step=0.01 default=0.18

// How fast each ellipse itself turns, which opens a closed orbit into a
// rosette. Below zero it turns backwards.
uniform float uOrbitalPrecession; // @ui label="Precession" group="Form" min=-1 max=1 step=0.01 default=0.12

// A different arrangement of orbits for every number.
uniform int uOrbitalSeed; // @ui label="Seed" group="Form" min=0 max=999 default=3

// Where the system is watched from. From the first body, the centre and
// the other bodies loop forwards and backwards as the planets do in the
// Earth's sky.
uniform int uOrbitalFrame; // @ui label="Seen from" group="View" options="Centre,First body" default=0

// How far the orbits are tipped away from the viewer, in degrees.
uniform float uOrbitalTilt; // @ui label="Tilt" group="View" min=0 max=75 step=1 default=0

// How fast time runs. At 1 the innermost body goes round in four seconds.
// 0 holds everything still.
uniform float uOrbitalSpeed; // @ui label="Speed" group="Motion" min=0 max=3 step=0.01 default=1

// How many seconds a trail takes to fade to half its brightness.
uniform float uOrbitalTrailLife; // @ui label="Trail life" group="Motion" min=0.5 max=120 step=0.5 default=20

// How bright the lines strung between neighbouring bodies are. 0 leaves
// them out.
uniform float uOrbitalChords; // @ui label="Chords" group="Lines" min=0 max=1 step=0.01 default=0

// How wide the lines are, in pixels of a frame 1080 pixels tall.
uniform float uOrbitalLineWeight; // @ui label="Weight" group="Lines" min=0.6 max=4 step=0.1 default=1.2

// The colour of the trails and the bodies.
uniform vec3 uOrbitalTrailColor; // @ui label="Trails" group="Colour" default=#d5deea

// The colour of the chords and the centre.
uniform vec3 uOrbitalChordColor; // @ui label="Chords" group="Colour" default=#d9b680

// The colour of the empty plate.
uniform vec3 uOrbitalBackground; // @ui label="Background" group="Colour" default=#05070b

// A full turn.
const float TAU = 6.28318531;

// The most bodies the Bodies control allows.
const int MAX_BODIES = 8;

// How many chords are strung for each trip of the innermost body. They
// are strung at fixed moments, not once a frame, so the weave is the same
// at any frame rate.
const float CHORDS_PER_ORBIT = 36.0;

// The most chords one frame may string, after a long pause between frames.
const int MOST_CHORDS = 3;

// How many straight pieces a frame's stretch of trail is drawn with. A
// frame is short, so the pieces are nearly a curve; low quality draws one.
#if PASS_QUALITY == 1
const int TRAIL_PIECES = 3;
#else
const int TRAIL_PIECES = 1;
#endif

// How many rounds of Newton's method solve Kepler's equation. Four is
// exact to a pixel for the most stretched orbit the controls allow.
const int KEPLER_ROUNDS = 4;

// The steps the trails are kept in: 255 above black, which with black is
// what an 8-bit texture holds. PASS keeps the picture in finer steps where
// the browser allows, but rounding to these makes the trails fade the
// same way on every machine.
const float LEVELS = 255.0;

// How bright the faint outlines of the orbits are against a trail.
const float OUTLINE = 0.09;

// The size of the outermost orbit on screen, as a share of the frame's
// shorter side, from the centre to its farthest point.
const float FIT = 0.44;

// A random number for a body that stays the same from frame to frame.
float bodyNumber(int index, float which) {
  return hash(vec2(float(index) * 13.0 + which, float(uOrbitalSeed) * 7.0 + 1.0));
}

// How long body `index` takes to go round, counted in trips of the
// innermost body.
float bodyPeriod(int index) {
  return pow(uOrbitalRatio, float(index));
}

// The size of body `index`'s orbit (its semi-major axis: half the long
// way across the ellipse). Kepler's third law: the square of the period
// goes as the cube of the size, so the size is the period to the power
// two thirds.
float bodySize(int index) {
  return pow(bodyPeriod(index), 2.0 / 3.0);
}

// How stretched body `index`'s orbit is, 0 to 0.85. Each body gets from
// half to one and a half times the control's amount.
float bodyStretch(int index) {
  return min(uOrbitalEccentricity * (0.5 + bodyNumber(index, 1.0)), 0.85);
}

// The angle body `index`'s ellipse is turned to at a moment: its own
// random direction, plus the slow turning of precession, which is quicker
// for the inner orbits as it is for the planets. At full strength an
// ellipse turns a quarter of the way round for each trip of its body.
float bodyTurn(int index, float trips) {
  return TAU * (bodyNumber(index, 3.0) + uOrbitalPrecession * 0.25 * trips / bodyPeriod(index));
}

// Where body `index` is at a moment, measured in trips of the innermost
// body, in the plane of the orbits with the centre at zero.
vec2 bodyPlace(int index, float trips) {
  // The orbit's period, size and stretch.
  float period = bodyPeriod(index);
  float size = bodySize(index);
  float stretch = bodyStretch(index);

  // The mean anomaly: the angle the body would have reached had it moved
  // at a steady rate, starting from a random point. Taking the fraction
  // first keeps the angle small and exact however long PASS has run.
  float mean = TAU * fract(trips / period + bodyNumber(index, 2.0));

  // Kepler's equation says mean = E - stretch * sin(E), where E (the
  // eccentric anomaly) is the angle that gives the body's real place. It
  // cannot be turned round into a formula for E, so start from a good
  // guess and let Newton's method close in on it.
  float anomaly = mean + stretch * sin(mean);
  for (int iteration = 0; iteration < KEPLER_ROUNDS; iteration++) {
    // How far off the guess is, divided by how fast that error changes.
    anomaly -= (anomaly - stretch * sin(anomaly) - mean) / (1.0 - stretch * cos(anomaly));
  }

  // The body's place on an ellipse whose focus, where the centre sits, is
  // at zero and whose long axis lies along x.
  vec2 place = size * vec2(cos(anomaly) - stretch, sqrt(1.0 - stretch * stretch) * sin(anomaly));

  // Turn the ellipse to its own direction.
  float turn = bodyTurn(index, trips);
  return mat2(cos(turn), sin(turn), -sin(turn), cos(turn)) * place;
}

// How faint the outline of an orbit is drawn at a pixel, 0 to 1: a
// hairline along the ellipse body `index` is on at this moment. `plane`
// is the pixel's place in the plane of the orbits, and `pixelSize` the
// width of a pixel there.
float orbitOutline(int index, float trips, vec2 plane, float pixelSize) {
  float size = bodySize(index);
  float stretch = bodyStretch(index);
  // Undo the ellipse's turn, and move from its focus to its middle,
  // which lies the size times the stretch along its long axis.
  float turn = bodyTurn(index, trips);
  vec2 local = mat2(cos(turn), -sin(turn), sin(turn), cos(turn)) * plane + vec2(size * stretch, 0.0);
  // The ellipse's half-widths the long way and the short way.
  vec2 halves = size * vec2(1.0, sqrt(1.0 - stretch * stretch));
  // A point is on the ellipse where this is 1.
  vec2 scaled = local / halves;
  float level = length(scaled);
  // How fast that changes from pixel to pixel turns the difference from
  // 1 into a distance in pixels, near enough for a thin line.
  float slope = length(scaled / halves) / max(level, 0.0001);
  float fromOrbit = abs(level - 1.0) / max(slope * pixelSize, 0.000001);
  // A hairline about a pixel wide.
  return clamp(1.0 - fromOrbit, 0.0, 1.0);
}

// How much of a pixel a line covers, 0 to 1, given the pixel's distance
// from the line's middle and the line's width, both in pixels.
float lineCover(float fromLine, float width) {
  return clamp(0.5 + 0.5 * width - fromLine, 0.0, 1.0);
}

// How much of this pixel a piece of trail from `start` to `end` covers.
// The piece has square ends and owns only the pixels beside it, not
// beyond its ends, so the pieces of successive frames sit end to end
// without overlapping and the trail does not come out beaded.
float pieceCover(vec2 pixel, vec2 start, vec2 end, float width) {
  vec2 along = end - start;
  float lengthSquared = dot(along, along);
  // A piece with no length, as when time stands still, covers nothing.
  if (lengthSquared < 0.000001) {
    return 0.0;
  }
  // How far along the piece the pixel is, 0 at the start and 1 at the end.
  float share = dot(pixel - start, along) / lengthSquared;
  // Beside the piece, or beyond one of its ends.
  float beside = step(0.0, share) * step(share, 1.0);
  // The pixel's distance from the line the piece lies on.
  float fromLine = abs((pixel.x - start.x) * along.y - (pixel.y - start.y) * along.x) / sqrt(lengthSquared);
  return beside * lineCover(fromLine, width);
}

// How much of this pixel a chord from `start` to `end` covers. A chord
// is a whole line with round ends.
float chordCover(vec2 pixel, vec2 start, vec2 end, float width) {
  vec2 along = end - start;
  // The nearest point of the chord to the pixel, as a share of its length.
  float share = clamp(dot(pixel - start, along) / max(dot(along, along), 0.000001), 0.0, 1.0);
  return lineCover(distance(pixel, start + along * share), width);
}

// A small bright disc with a faint halo, for a body or the centre:
// `radius` and the distance are in pixels.
float discGlow(float fromCentre, float radius) {
  // The disc, with an edge a pixel wide.
  float disc = clamp(radius + 0.5 - fromCentre, 0.0, 1.0);
  // The halo: a fifth as bright at the disc's edge, gone by six radii.
  float halo = 0.2 * exp(-max(fromCentre - radius, 0.0) / (radius * 1.5));
  return max(disc, halo);
}

void main() {
  // This pixel, in pixels from the middle of the frame.
  vec2 pixel = gl_FragCoord.xy - 0.5 * uResolution;

  // How many real pixels one pixel of a 1080-tall frame is, so lines and
  // bodies cover the same share of the picture at any resolution.
  float pixelScale = uResolution.y / 1080.0;
  float lineWidth = uOrbitalLineWeight * pixelScale;

  // The moment now and at the frame before, counted in trips of the
  // innermost body: a quarter of a trip a second at a speed of 1.
  float tripsNow = uTime * uOrbitalSpeed * 0.25;
  float tripsBefore = (uTime - uDelta) * uOrbitalSpeed * 0.25;

  // How many bodies there are, kept within what the loops allow.
  int bodies = clamp(uOrbitalBodies, 1, MAX_BODIES);
  // Whether the system is watched from the first body.
  bool fromBody = uOrbitalFrame == 1;

  // How far the picture can reach from its middle, in the orbits' own
  // units: the farthest point of the outermost orbit, plus that of the
  // first body's when everything is measured from there.
  float outer = bodySize(bodies - 1) * (1.0 + bodyStretch(bodies - 1));
  float inner = bodySize(0) * (1.0 + bodyStretch(0));
  float extent = fromBody ? outer + inner : outer;
  // The scale that fits that reach into the frame's shorter side, in
  // pixels for each orbit unit.
  float scale = FIT * min(uResolution.x, uResolution.y) / extent;
  // Tipping the orbits away squeezes them along the frame's height.
  vec2 squeeze = vec2(scale, scale * cos(radians(uOrbitalTilt)));

  // Where the picture is measured from, now and at the frame before: the
  // first body, or the centre.
  vec2 originNow = fromBody ? bodyPlace(0, tripsNow) : vec2(0.0);
  vec2 originBefore = fromBody ? bodyPlace(0, tripsBefore) : vec2(0.0);

  // This pixel's place in the plane of the orbits, with the tilt's
  // squeeze undone, and its distance from the middle there, for skipping
  // orbits that pass nowhere near it.
  vec2 plane = pixel / squeeze;
  float pixelReach = length(plane);
  // Some slack in the same units, enough for a line's width and for the
  // halo around a body.
  float slack = (lineWidth + 18.0 * pixelScale) / squeeze.y;

  // The light this frame adds to the trails, and the light of the bodies
  // and the centre, which is drawn but not kept. The second is worked out
  // twice: as it is now, and as it was in the frame before, to take it
  // off that frame's picture.
  vec3 added = vec3(0.0);
  float bodiesNow = 0.0;
  float bodiesBefore = 0.0;
  // The faint outlines of the orbits, likewise drawn but not kept, now
  // and in the frame before.
  float outlinesNow = 0.0;
  float outlinesBefore = 0.0;

  // The size of a body's disc, in pixels.
  float bodyRadius = 2.4 * pixelScale;

  for (int index = 0; index < MAX_BODIES; index++) {
    if (index >= bodies) {
      break;
    }
    // Seen from the first body, that body does not move: it is the middle.
    if (fromBody && index == 0) {
      continue;
    }
    // The nearest and farthest this body's trail can be from the middle,
    // widened by the first body's own swing when measured from there.
    float size = bodySize(index);
    float stretch = bodyStretch(index);
    float swing = fromBody ? inner : 0.0;
    // If this pixel is not in that ring, the body adds nothing to it and
    // all the work below can be skipped.
    if (pixelReach < size * (1.0 - stretch) - swing - slack || pixelReach > size * (1.0 + stretch) + swing + slack) {
      continue;
    }

    // Seen from the centre, show the ellipse the body is on as a faint
    // outline, so the system reads before any trail has built up. Seen
    // from the first body the paths are not ellipses and are left out.
    if (!fromBody) {
      outlinesNow = max(outlinesNow, orbitOutline(index, tripsNow, plane, 1.0 / squeeze.y));
      outlinesBefore = max(outlinesBefore, orbitOutline(index, tripsBefore, plane, 1.0 / squeeze.y));
    }

    // Draw the stretch of path the body covered this frame as a few
    // straight pieces, each starting where the last one ended.
    vec2 pieceStart = (bodyPlace(index, tripsBefore) - originBefore) * squeeze;
    // The body's disc as it was in the frame before.
    bodiesBefore = max(bodiesBefore, discGlow(distance(pixel, pieceStart), bodyRadius));
    for (int piece = 1; piece <= TRAIL_PIECES; piece++) {
      // The moment this piece ends, a share of the way through the frame.
      float share = float(piece) / float(TRAIL_PIECES);
      float tripsThen = mix(tripsBefore, tripsNow, share);
      // The picture's origin moves through the frame as well.
      vec2 originThen = fromBody ? bodyPlace(0, tripsThen) : vec2(0.0);
      vec2 pieceEnd = (bodyPlace(index, tripsThen) - originThen) * squeeze;
      // Add the piece in the trail colour.
      added += pieceCover(pixel, pieceStart, pieceEnd, lineWidth);
      pieceStart = pieceEnd;
    }
    // The body's disc as it is now, at the end of the last piece.
    bodiesNow = max(bodiesNow, discGlow(distance(pixel, pieceStart), bodyRadius));
  }

  // The centre: a larger disc. Seen from the first body it moves, and
  // leaves a trail of its own.
  vec2 centreNow = -originNow * squeeze;
  vec2 centreBefore = -originBefore * squeeze;
  float centreGlowNow = discGlow(distance(pixel, centreNow), 3.6 * pixelScale);
  float centreGlowBefore = discGlow(distance(pixel, centreBefore), 3.6 * pixelScale);
  if (fromBody) {
    added += pieceCover(pixel, centreBefore, centreNow, lineWidth);
  }

  // The trail colour and the chord colour as amounts of light.
  vec3 trailLight = toLinear(uOrbitalTrailColor);
  vec3 chordLight = toLinear(uOrbitalChordColor);
  // So far `added` holds how much of the pixel new trail covers; give it
  // the trail's colour.
  added *= trailLight;

  // The chords. One is strung between every pair of neighbours each time
  // the clock passes a multiple of a fixed interval, so count the
  // multiples that fell inside this frame.
  if (uOrbitalChords > 0.0 && bodies > 1) {
    float firstChord = floor(tripsBefore * CHORDS_PER_ORBIT) + 1.0;
    float lastChord = floor(tripsNow * CHORDS_PER_ORBIT);
    for (int chord = 0; chord < MOST_CHORDS; chord++) {
      // This chord's number, and nothing to do once past the last.
      float chordNumber = firstChord + float(chord);
      if (chordNumber > lastChord) {
        break;
      }
      // The moment it is strung, and the picture's origin at that moment.
      float tripsThen = chordNumber / CHORDS_PER_ORBIT;
      vec2 originThen = fromBody ? bodyPlace(0, tripsThen) : vec2(0.0);
      // Walk outward through the bodies, stringing each to the next.
      vec2 chordStart = (bodyPlace(0, tripsThen) - originThen) * squeeze;
      for (int index = 1; index < MAX_BODIES; index++) {
        if (index >= bodies) {
          break;
        }
        vec2 chordEnd = (bodyPlace(index, tripsThen) - originThen) * squeeze;
        // A chord is fainter than a trail, so that hundreds of them build
        // up into a figure without burning out: at most a third.
        added += chordLight * chordCover(pixel, chordStart, chordEnd, lineWidth) * uOrbitalChords * 0.35;
        chordStart = chordEnd;
      }
    }
  }

  // The empty plate, slightly darker toward the corners, with a little
  // noise against banding. The noise depends only on the pixel, so the
  // plate is exactly the same every frame and can be taken off again.
  vec2 fromMiddle = pixel / uResolution.y;
  vec3 plate = uOrbitalBackground * (1.0 - 0.35 * smoothstep(0.2, 0.9, length(fromMiddle)));
  plate = max(dither(plate, gl_FragCoord.xy), 0.0);

  // What was drawn over the trails in the frame before: the plate, the
  // outlines, the bodies and the centre. This must match the sum at the
  // end of main().
  vec3 overBefore = plate
    + uOrbitalTrailColor * max(bodiesBefore, OUTLINE * outlinesBefore)
    + uOrbitalChordColor * centreGlowBefore;

  // The last frame's picture with those taken off again leaves the trails
  // alone, as display values. Never below zero.
  vec3 trails = max(texture(uFeedback, vUv).rgb - overBefore, 0.0);
  // The trails were written as whole levels, so round to the nearest one.
  // That throws away the small error the texture makes in storing the
  // sum, which would otherwise build up frame after frame.
  trails = floor(trails * LEVELS + 0.5) / LEVELS;

  // The share of a trail's light that survives this frame: a half for
  // every Trail life that passes. A frame that lasted no time dims
  // nothing.
  float kept = pow(0.5, uDelta / uOrbitalTrailLife);

  // Dim the trails and add the new light, as amounts of light. They are
  // combined so that the total can never pass 1 however many lines cross:
  // each takes its share of what is still dark.
  vec3 trailLightNow = 1.0 - (1.0 - toLinear(trails) * kept) * (1.0 - clamp(added, 0.0, 1.0));

  // Back to display values, counted in whole levels. A long trail loses
  // less than half a level in one frame, and rounded to the nearest level
  // it would never fade. So round at random: 3.2 goes up to 4 in two
  // frames out of ten and down to 3 in the other eight, which is 3.2 on
  // average. The random number is new for every pixel and every frame.
  vec3 levels = toDisplay(trailLightNow) * LEVELS;
  levels = floor(levels + hash(gl_FragCoord.xy + uTime));
  trails = levels / LEVELS;

  // The finished picture: the plate, the trails, and over them the bodies
  // and the centre as they are now.
  vec3 color = plate
    + trails
    + uOrbitalTrailColor * max(bodiesNow, OUTLINE * outlinesNow)
    + uOrbitalChordColor * centreGlowNow;

  // Write the result, fully opaque. PASS hands this back as uFeedback on
  // the next frame.
  fragColor = vec4(color, 1.0);
}
