/**
 * @name River Systems
 * @what Makes an aerial survey of a river valley: a main river winding
 *       along the frame, trees of tributaries joining it from ridged,
 *       gullied hills, drawn as a shaded relief map with muted tints,
 *       contour lines and one colour of water.
 * @how  The main river is a wavy line. Around it a grid of scattered points
 *       is linked into streams: each point drains to a lower neighbour,
 *       chosen partly at random, so streams merge into branching trees that
 *       all end in the river. The land's height is then built from how far
 *       each pixel is from the nearest river, stream and gully, which puts
 *       every channel in a valley and a sharp ridge between each pair.
 *       Water fills everything below the water level, and the slope of the
 *       height lights the land from a low sun.
 * @interview The drainage network is a random forest: every point of a
 *            jittered grid links to one lower neighbour, so paths can only
 *            merge downhill, and the terrain is the distance field of that
 *            network, which makes each stream a valley by construction.
 */

#include "noise.glsl"
#include "color.glsl"

// How much land the frame covers. Higher looks from farther up.
uniform float uRiverScale; // @ui label="Scale" group="Form" min=0.8 max=6 step=0.01 default=2.3

// How tall the land is, which deepens every shadow.
uniform float uRiverRelief; // @ui label="Relief" group="Form" min=0.1 max=2.5 step=0.01 default=1

// How deeply streams and gullies have cut into the hills. 0 leaves smooth
// slopes with only the main valley.
uniform float uRiverErosion; // @ui label="Erosion" group="Form" min=0 max=1 step=0.01 default=0.6

// How many streams feed the river: low gives a few long tributaries, high
// a dense net of short ones.
uniform float uRiverBranching; // @ui label="Branching" group="Form" min=0 max=1 step=0.01 default=0.5

// How much the river and its streams wind.
uniform float uRiverMeander; // @ui label="Meander" group="Form" min=0 max=1 step=0.01 default=0.5

// How many sand bars break the river's bed into braided threads.
uniform float uRiverBraiding; // @ui label="Braiding" group="Form" min=0 max=1 step=0.01 default=0.3

// How high the water stands. Low leaves thin threads; high drowns the
// valleys into a branching lake.
uniform float uRiverWaterLevel; // @ui label="Water level" group="Form" min=0 max=1 step=0.01 default=0.25

// Chooses a different country.
uniform int uRiverSeed; // @ui label="Seed" group="Form" min=0 max=999 default=42

// The compass direction the sunlight comes from, in degrees.
uniform float uRiverSunAngle; // @ui label="Sun" group="Light" min=0 max=360 step=1 default=135

// How strongly contour lines, the lines of equal height, are drawn.
uniform float uRiverContours; // @ui label="Contours" group="Light" min=0 max=1 step=0.01 default=0.3

// How fast the survey flies downstream. 0 holds it still.
uniform float uRiverDriftSpeed; // @ui label="Drift" group="Motion" min=0 max=1 step=0.01 default=0.2

// How far moving the pointer across the frame swings the sun. 0 ignores
// the pointer.
uniform float uRiverPointer; // @ui label="Pointer" group="Motion" min=0 max=1 step=0.01 default=0.5

// The tint of the valley floors.
uniform vec3 uRiverLowColor; // @ui label="Lowland" group="Colour" default=#b9c2b0

// The tint of the ridge tops.
uniform vec3 uRiverHighColor; // @ui label="Upland" group="Colour" default=#efe8da

// The colour of water.
uniform vec3 uRiverWaterColor; // @ui label="Water" group="Colour" default=#2c5a6e

// A full turn in radians.
const float TAU = 6.28318530718;

// How far apart neighbouring main rivers are, in land units. The frame is
// uRiverScale units tall, so at the default one river is in view.
const float RIVER_SPACING = 2.8;

// How many cells of the stream grid are looked at around a pixel, along
// each side. A reach of stream never leaves its own cell and the one next
// to it, so four cells each way, placed around the pixel, catch every reach
// within STREAM_REACH of it.
const int GRID_SIDE = 4;

// The farthest from a stream, in grid cells, that the distance to it is
// still exact with that block of cells. Distances are held to this.
const float STREAM_REACH = 0.75;

// Of the water leaving a stream point, the share that runs straight toward
// the river and the share that runs diagonally, toward the river and
// downstream at once. The rest runs straight downstream. These three ways
// are what let streams wander into each other and merge.
const float SHARE_ACROSS = 0.3;
const float SHARE_DIAGONAL = 0.4;

// A turn of about 37 degrees (a 3-4-5 triangle) so noise layers do not align.
const mat2 DETAIL_TURN = mat2(0.8, 0.6, -0.6, 0.8);

// How many layers the fine relief has. Low quality keeps the larger ones.
#if PASS_QUALITY == 1
const int DETAIL_LAYERS = 4;
#else
const int DETAIL_LAYERS = 2;
#endif

// What a look at a drainage network finds around a pixel.
struct Reach {
  // The distance to the nearest reach of stream, in land units, held to
  // STREAM_REACH cells.
  float distance;
  // The direction from that reach to the pixel, one unit long, or zero when
  // no reach is within range. Walking this way is the fastest way to get
  // farther from the stream, which makes it the slope of the distance.
  vec2 away;
  // How much water the reach carries at its nearest spot: 1 for a reach
  // fed from upstream, rising from 0 to 1 along a reach that starts at a
  // spring.
  float fullness;
};

// A number per seed that is added to every random draw, so each seed gives
// unrelated rivers. Set once in main().
float seedSalt;

// The main river nearest the pixel, by number, and where the two waves of
// its curve start, for it and for the river on each side. They are drawn
// once in main() so the stream grid does not draw them again per point.
float nearBand;
vec2 phasesBelow;
vec2 phasesNear;
vec2 phasesAbove;

// Where the long and the short wave of a river's curve start, drawn from
// the river's number so no two wind alike.
vec2 riverPhases(float band) {
  return vec2(hash(vec2(band, seedSalt)), hash(vec2(band, seedSalt + 9.0))) * TAU;
}

// The phases of river number `band`, which is the nearest one or a
// neighbour of it.
vec2 phasesOf(float band) {
  float bandsAway = band - nearBand;
  return bandsAway < -0.5 ? phasesBelow : bandsAway > 0.5 ? phasesAbove : phasesNear;
}

// Positions from here on are in the river's own frame: x runs downstream
// and y across the valley, both in land units.

// How far a main river sits from its straight centre line at a point along
// it: a long swing and a shorter one. The Meander control scales both; they
// stay well under half the spacing so rivers never cross.
float riverCurve(float downstream, vec2 phases) {
  float swing = 0.2 * sin(downstream * 1.15 + phases.x) + 0.09 * sin(downstream * 2.7 + phases.y);
  return RIVER_SPACING * swing * (0.35 + 0.65 * uRiverMeander);
}

// How steeply that curve is turning away from straight at the same point:
// the derivative of riverCurve.
float riverCurveSlope(float downstream, vec2 phases) {
  float swingSlope = 0.2 * 1.15 * cos(downstream * 1.15 + phases.x) + 0.09 * 2.7 * cos(downstream * 2.7 + phases.y);
  return RIVER_SPACING * swingSlope * (0.35 + 0.65 * uRiverMeander);
}

// The distance from a point to main river number `band`: positive on one
// bank, negative on the other.
float riverOffset(vec2 inFrame, float band) {
  // How far the point is from the curve, measured straight across.
  vec2 phases = phasesOf(band);
  float offset = inFrame.y - band * RIVER_SPACING - riverCurve(inFrame.x, phases);
  // Where the curve runs at a slant, straight across overstates the
  // distance. Dividing by the slant's length corrects it.
  float slope = riverCurveSlope(inFrame.x, phases);
  return offset / sqrt(1.0 + slope * slope);
}

// Where the stream point of one grid cell sits. `offset` is set to how far
// the point is from its main river, measured straight across the valley:
// positive on one bank, negative on the other, and 0 when the point is on
// the river.
vec2 streamPoint(vec2 id, float frequency, float salt, out float offset) {
  // The point sits at a random spot in the middle half of its cell. Kept
  // that central, two reaches can meet at a point but never cross. One
  // random number gives both coordinates: multiplying by 4096 and keeping
  // the fraction reads its finer digits as a second number.
  float spot = hash(id + salt);
  vec2 point = (id + 0.25 + 0.5 * vec2(spot, fract(spot * 4096.0))) / frequency;

  // How far the point is from the nearest main river's curve, measured
  // straight across the valley.
  float band = floor(point.y / RIVER_SPACING + 0.5);
  offset = point.y - band * RIVER_SPACING - riverCurve(point.x, phasesOf(band));

  // Points within eight tenths of a cell of the river are moved onto it.
  // Of two neighbouring points with the river between them, one is always
  // that close, so no stream ever crosses the river: it ends in it.
  if (abs(offset) < 0.8 / frequency) {
    point.y -= offset;
    offset = 0.0;
  }
  return point;
}

// Look at one drainage network around a point. `frequency` is how many
// grid cells fit in one land unit, `salt` gives each network its own random
// draws, and `findSprings` says whether to work out how full each reach is.
Reach nearestReach(vec2 inFrame, float frequency, float salt, bool findSprings) {
  // The grid cell this pixel is in, and where it sits inside it.
  vec2 grid = inFrame * frequency;
  vec2 cell = floor(grid);

  // The four-by-four block of cells to look at: one cell beyond the pixel's
  // own on the far side and two on the side the pixel is nearer to.
  vec2 firstCell = cell - 1.0 - step(fract(grid), vec2(0.5));

  // Until a reach is found: the farthest distance that counts, no slope,
  // and a full stream.
  Reach result = Reach(STREAM_REACH / frequency, vec2(0.0), 1.0);

  for (int row = 0; row < GRID_SIDE; row++) {
    for (int column = 0; column < GRID_SIDE; column++) {
      // This cell and its stream point.
      vec2 id = firstCell + vec2(column, row);
      float offset;
      vec2 point = streamPoint(id, frequency, salt, offset);
      // Which bank the point is on: -1 or 1, or 0 on the river.
      float side = sign(offset);

      // Which neighbouring cell this point's water drains to, by a random
      // draw that belongs to the cell: the one toward the river, the one
      // diagonally toward the river and downstream, or the one downstream.
      // Water never runs upstream or away from the river, so paths can
      // merge but never circle back.
      float draw = hash(id + salt + 91.0);
      vec2 toNeighbour = vec2(step(SHARE_ACROSS, draw), -side * step(draw, SHARE_ACROSS + SHARE_DIAGONAL));
      float neighbourOffset;
      vec2 drainsTo = streamPoint(id + toNeighbour, frequency, salt, neighbourOffset);

      // A stream whose neighbour is on the river joins the river by its own
      // shortest way instead: straight across, leaning downstream by six
      // tenths of the distance. Every stream on a bank then meets the river
      // at the same angle, so two of them can never cross on the way in.
      if (neighbourOffset == 0.0) {
        float band = floor(point.y / RIVER_SPACING + 0.5);
        float landing = point.x + 0.6 * abs(offset);
        drainsTo = vec2(landing, band * RIVER_SPACING + riverCurve(landing, phasesOf(band)));
      }

      // The line between the two points is one reach of stream. Find the
      // spot on it nearest the pixel: 0 at the start to 1 at the end. The
      // small number keeps the division safe if the two points coincide.
      vec2 along = drainsTo - point;
      float place = clamp(dot(inFrame - point, along) / max(dot(along, along), 0.000001), 0.0, 1.0);
      vec2 fromReach = inFrame - point - along * place;
      float reachDistance = length(fromReach);

      // Keep the nearest reach. A point on the river draws none: the river
      // itself is its reach.
      if (side != 0.0 && reachDistance < result.distance) {
        result.distance = reachDistance;
        result.away = fromReach / max(reachDistance, 0.000001);

        if (findSprings) {
          // A reach is fed if any of the three cells that could drain into
          // its start drew this cell: the one farther from the river, the
          // one diagonally upstream of that, or the one straight upstream.
          float drawBeyond = hash(id + vec2(0.0, side) + salt + 91.0);
          float drawDiagonal = hash(id + vec2(-1.0, side) + salt + 91.0);
          float drawUpstream = hash(id + vec2(-1.0, 0.0) + salt + 91.0);
          bool fed = drawBeyond < SHARE_ACROSS
            || (drawDiagonal >= SHARE_ACROSS && drawDiagonal <= SHARE_ACROSS + SHARE_DIAGONAL)
            || drawUpstream > SHARE_ACROSS + SHARE_DIAGONAL;
          // An unfed reach starts at a spring and swells along its length.
          result.fullness = fed ? 1.0 : place;
        }
      }
    }
  }
  return result;
}

// The shape of a valley's side. x is the height: 0 in the stream's bed, 1
// on the ridge. y is how fast that height rises per grid cell walked away
// from the stream. The distance is in grid cells.
vec2 valleySide(float cellsFromStream) {
  // Round the very bottom of the V: within about a twentieth of a cell the
  // distance eases to zero instead of reaching it at a point, so the bed
  // is a smooth trough with no crease to catch the light.
  float eased = sqrt(cellsFromStream * cellsFromStream + 0.0025) - 0.05;
  float easedSlope = cellsFromStream / (eased + 0.05);

  // How far up the side this is, 0 to 1, and how wide the side is in cells.
  float sideWidth = STREAM_REACH - 0.05;
  float place = clamp(eased / sideWidth, 0.0, 1.0);

  // The side leaves the bed steeply and levels off as it reaches the
  // ridge, a parabola lying on its side: V-shaped valleys, rounded tops.
  float rise = 1.0 - (1.0 - place) * (1.0 - place);
  float risePerCell = 2.0 * (1.0 - place) / sideWidth * easedSlope;
  return vec2(rise, risePerCell);
}

// Smooth noise that also reports its slope. x is the value, 0 to 1; y and z
// are how fast it rises to the right and upward.
vec3 noiseWithSlope(vec2 point) {
  // The grid square this position is in, and where it sits inside it.
  vec2 cell = floor(point);
  vec2 inside = fract(point);

  // The random value at each corner of the square.
  float bottomLeft = hash(cell);
  float bottomRight = hash(cell + vec2(1.0, 0.0));
  float topLeft = hash(cell + vec2(0.0, 1.0));
  float topRight = hash(cell + vec2(1.0, 1.0));

  // The same easing curve valueNoise() uses, and how fast it changes.
  vec2 blend = inside * inside * inside * (inside * (inside * 6.0 - 15.0) + 10.0);
  vec2 blendSlope = 30.0 * inside * inside * (inside * (inside - 2.0) + 1.0);

  // The blend of the four corners.
  float value = mix(mix(bottomLeft, bottomRight, blend.x), mix(topLeft, topRight, blend.x), blend.y);

  // Its slope each way: the difference between the two sides, times how
  // fast the easing moves from one to the other.
  float slopeX = mix(bottomRight - bottomLeft, topRight - topLeft, blend.y) * blendSlope.x;
  float slopeY = mix(topLeft - bottomLeft, topRight - bottomRight, blend.x) * blendSlope.y;
  return vec3(value, slopeX, slopeY);
}

// Fine relief in the manner of eroded ground: layered noise in which each
// finer layer is weakened wherever the layers before it are already steep.
// Steep slopes shed their small bumps and flat ground keeps them, as real
// hillsides do. Returns about 0 to 1.
float erodedDetail(vec2 point) {
  float total = 0.0;
  float strength = 0.5;
  // The running sum of the layers' slopes so far.
  vec2 slopeSoFar = vec2(0.0);
  for (int layer = 0; layer < DETAIL_LAYERS; layer++) {
    // Read this layer and add its slope to the sum.
    vec3 noise = noiseWithSlope(point);
    slopeSoFar += noise.yz;
    // Add the layer, divided down by how steep the ground already is.
    total += strength * noise.x / (1.0 + dot(slopeSoFar, slopeSoFar));
    // The next layer is twice as fine, turned, and half as strong.
    point = DETAIL_TURN * point * 2.0 + 17.0;
    strength *= 0.5;
  }
  return total;
}

// How much a distance changes from this pixel to the next one right and
// the next one up, given the direction in which the distance grows fastest
// and the position it is measured at. The position's own change per pixel
// comes from the GPU, which carries the meander's bending through.
vec2 distancePerPixel(vec2 away, vec2 position) {
  return vec2(dot(away, dFdx(position)), dot(away, dFdy(position)));
}

void main() {
  // Width divided by height, so the land is not stretched.
  float aspect = uResolution.x / uResolution.y;

  // Everything random starts from the seed.
  seedSalt = float(uRiverSeed) * 7.0;

  // The direction the rivers flow, drawn from the seed, and the direction
  // across them.
  float flowAngle = hash(vec2(seedSalt, 3.0)) * TAU;
  vec2 riverAlong = vec2(cos(flowAngle), sin(flowAngle));
  vec2 riverAcross = vec2(-riverAlong.y, riverAlong.x);

  // This pixel's place on the land: centred, scaled, and carried downstream
  // by the drift so the survey follows the river.
  vec2 world = (vUv - 0.5) * vec2(aspect, 1.0) * uRiverScale;
  world += riverAlong * (uTime * uRiverDriftSpeed * 0.12 + seedSalt * 1.3);

  // The size of one pixel in land units, for one-pixel-soft edges.
  float pixel = uRiverScale / uResolution.y;

  // Meanders: two readings of noise push the whole map sideways by up to
  // a third of a unit, and two finer ones by a tenth, so every straight
  // reach of river and stream bends.
  vec2 broadBend = vec2(valueNoise(world * 0.8 + seedSalt), valueNoise(world * 0.8 + seedSalt + 31.0)) - 0.5;
  vec2 fineBend = vec2(valueNoise(world * 2.6 + seedSalt + 5.0), valueNoise(world * 2.6 + seedSalt + 47.0)) - 0.5;
  vec2 land = world + (broadBend * 0.7 + fineBend * 0.2) * uRiverMeander;

  // The same point in the river's frame: x downstream, y across the valley.
  vec2 inFrame = vec2(dot(land, riverAlong), dot(land, riverAcross));

  // The main river whose centre line is nearest, and the wave phases of it
  // and of the river on each side, drawn once for everything below.
  nearBand = floor(inFrame.y / RIVER_SPACING + 0.5);
  phasesBelow = riverPhases(nearBand - 1.0);
  phasesNear = riverPhases(nearBand);
  phasesAbove = riverPhases(nearBand + 1.0);

  // The distance to the nearest main river: the nearer of the two whose
  // centre lines lie either side of this point. The sign says which bank.
  float lowerBand = floor(inFrame.y / RIVER_SPACING);
  float fromLower = riverOffset(inFrame, lowerBand);
  float fromUpper = riverOffset(inFrame, lowerBand + 1.0);
  float fromRiver = abs(fromLower) < abs(fromUpper) ? fromLower : fromUpper;
  float toRiver = abs(fromRiver);

  // How much that distance changes from this pixel to its neighbours.
  vec2 riverStep = vec2(dFdx(toRiver), dFdy(toRiver));

  // The same distance as a share of the way to the divide, the ridge
  // halfway between two rivers: 0 in the river, 1 on the divide.
  float upValley = clamp(toRiver / (0.5 * RIVER_SPACING), 0.0, 1.0);

  // How many stream points fit in a land unit: 1.3 for a few long
  // tributaries up to 4.2 for a dense net.
  float streamFrequency = mix(1.3, 4.2, uRiverBranching);

  // The nearest stream. The river counts as one too, since every stream
  // ends in it, so whichever is nearer shapes the ground.
  Reach stream = nearestReach(inFrame, streamFrequency, seedSalt + 200.0, true);
  bool riverNearer = toRiver < stream.distance;
  float toStream = riverNearer ? toRiver : stream.distance;
  vec2 streamStep = riverNearer ? riverStep : distancePerPixel(stream.away, inFrame);

  // The height of a stream's valley side here, and how fast it rises.
  vec2 streamSide = valleySide(toStream * streamFrequency);

#if PASS_QUALITY == 1
  // A second, finer network cuts gullies into the slopes between streams.
  // It shapes the land but carries no water. The map is nudged by fine
  // noise first, so gullies do not run as ruler-straight as the grid would
  // draw them.
  float gullyFrequency = streamFrequency * 2.6;
  vec2 gullyBend = vec2(valueNoise(land * 7.0 + seedSalt + 13.0), valueNoise(land * 7.0 + seedSalt + 71.0)) - 0.5;
  vec2 gullyFrame = inFrame + gullyBend * 0.07;
  Reach gully = nearestReach(gullyFrame, gullyFrequency, seedSalt + 400.0, false);
  bool riverNearerThanGully = toRiver < gully.distance;
  float toGully = riverNearerThanGully ? toRiver : gully.distance;
  vec2 gullyStep = riverNearerThanGully ? riverStep : distancePerPixel(gully.away, gullyFrame);
  vec2 gullySide = valleySide(toGully * gullyFrequency);
#else
  // Low quality leaves the gullies out: the slopes between streams stay at
  // half the height gullies would give them, with no slope of their own.
  float gullyFrequency = 1.0;
  vec2 gullyStep = vec2(0.0);
  vec2 gullySide = vec2(0.5, 0.0);
#endif

  // The valley floor beside the river is flat, so streams and gullies only
  // start cutting once the ground has begun to rise.
  float offTheFloor = smoothstep(0.03, 0.3, upValley);

  // Broad variation in how high the hills stand, so the valley's sides are
  // not the same height everywhere: 0.75 to 1.25.
  float hillHeight = 0.75 + 0.5 * valueNoise(land * 0.7 + seedSalt + 61.0);

  // How tall the ridges between streams and between gullies stand here, by
  // as much as the Erosion control allows.
  float streamAmount = offTheFloor * uRiverErosion * 0.3 * hillHeight;
  float gullyAmount = offTheFloor * uRiverErosion * 0.09 * hillHeight;

  // The height the water stands at. Even at its lowest the level sits a
  // little above the river's bed.
  float waterHeight = 0.008 + uRiverWaterLevel * 0.12;

  // The smooth part of the land's height. The main valley is a wide V from
  // the river to the divide.
  float ground = upValley * 0.55 * hillHeight;
  // Fine eroded relief, strongest on the high ground.
  ground += (erodedDetail(land * 5.0 + seedSalt) - 0.3) * 0.05 * (0.3 + 0.7 * offTheFloor);

  // Sand bars: long low humps in the river's bed. They are sized by the
  // river: about two fit across each half of it, and each is four times
  // longer than wide. 2.5 times the water's height is about half the
  // river's width, from the slope of the valley floor.
  float halfWidth = waterHeight * 2.5;
  float barNoise = valueNoise(vec2(inFrame.x * 0.55, fromRiver * 2.2) / halfWidth + seedSalt + 83.0);
  // Bars form in midstream and leave the banks clean.
  float midstream = 1.0 - smoothstep(0.45, 0.85, toRiver / halfWidth);
  float bars = smoothstep(0.5, 0.7, barNoise) * midstream;
  // Their height follows the water level too, so at any level the tallest
  // stand clear of it and split the river into braided threads.
  ground += bars * waterHeight * 2.0 * uRiverBraiding;

  // The land's height, about 0 to 1: the smooth ground plus the ridges
  // between streams and between gullies.
  float height = ground + streamAmount * streamSide.x + gullyAmount * gullySide.x;

  // How much the height changes from this pixel to its neighbours. The
  // smooth parts are differenced by the GPU. The valley sides are worked
  // out exactly from the direction away from the nearest stream, which
  // keeps ridge lines and stream beds sharp to the pixel.
  vec2 heightStep = vec2(dFdx(ground), dFdy(ground));
  heightStep += streamSide.x * vec2(dFdx(streamAmount), dFdy(streamAmount));
  heightStep += gullySide.x * vec2(dFdx(gullyAmount), dFdy(gullyAmount));
  heightStep += streamAmount * streamSide.y * streamFrequency * streamStep;
  heightStep += gullyAmount * gullySide.y * gullyFrequency * gullyStep;

  // How much the height changes across one pixel in any direction, for
  // soft edges on anything drawn from the height.
  float heightPerPixel = max(abs(heightStep.x) + abs(heightStep.y), 0.00001);

  // Flooded ground: everything below the water, with a one-pixel edge.
  float flooded = clamp((waterHeight - height) / heightPerPixel + 0.5, 0.0, 1.0);

  // Streams are drawn as lines, because their beds are too narrow to flood.
  // A stream is widest where it meets the river and thins to nothing a
  // little short of the divide, standing in for the water it has gathered,
  // and a reach that starts at a spring swells from nothing.
  float gathered = pow(1.0 - smoothstep(0.0, 0.85, upValley), 1.5);
  float streamWidth = (0.005 + 0.02 * uRiverWaterLevel) * gathered * stream.fullness;
  // The line's coverage of this pixel, fading out as it gets thinner than
  // a pixel instead of breaking into dots.
  float streamLine = clamp((streamWidth - stream.distance) / pixel + 0.5, 0.0, 1.0) * clamp(streamWidth / pixel, 0.0, 1.0);

  // Water is wherever either kind covers the pixel.
  float water = max(flooded, streamLine);

  // The slope of the land in height per land unit, scaled by the relief.
  vec2 slope = heightStep / pixel * uRiverRelief * 0.75;

  // The direction the ground faces: straight up when flat, tipped away
  // from the uphill side when sloped.
  vec3 normal = normalize(vec3(-slope, 1.0));

  // The sun's direction. The control is a compass bearing: 0 is the top of
  // the frame and angles go clockwise. The pointer swings it up to a
  // quarter turn either way. The sun stands 35 degrees above the horizon,
  // low enough to rake across the relief.
  float sunBearing = radians(uRiverSunAngle) + (uMouse.x - 0.5) * 3.14159 * uRiverPointer;
  vec3 sun = vec3(sin(sunBearing) * 0.819, cos(sunBearing) * 0.819, 0.574);

  // How much sunlight the ground catches, divided by what flat ground
  // catches (0.574, the sine of 35 degrees), so flat land keeps its tint
  // and slopes come out lighter or darker.
  float sunlit = max(dot(normal, sun), 0.0) / 0.574;

  // Steep ground of any facing is a little darker, as in a slope map,
  // which keeps shape in the slopes the sun hits head-on.
  float steepness = 1.0 - normal.z;
  float shade = mix(1.0, sunlit, 0.7) * (1.0 - 0.3 * steepness);

  // The land's tint: from the lowland colour to the upland colour by
  // height, blended in OKLab so the midpoint stays clean.
  float tintPlace = smoothstep(0.0, 0.75, height);
  vec3 tint = oklabToLight(mix(displayToOklab(uRiverLowColor), displayToOklab(uRiverHighColor), tintPlace));

  // The shaded land, as light. Highlights are held to 1.25 times the tint
  // so sunlit slopes do not burn out.
  vec3 light = tint * min(shade, 1.25);

  // Contour lines every 0.05 of height. The distance to the nearest line
  // is measured in pixels so each is drawn about one pixel wide.
  // On nearly level ground a line would swell into a blot, so there the
  // slope is taken to be at least 0.2 and the line thins away instead.
  float contourPlace = height / 0.05;
  float toContour = abs(fract(contourPlace - 0.5) - 0.5) * 0.05 / max(heightPerPixel, 0.2 * pixel);
  float contour = 1.0 - smoothstep(0.4, 1.3, toContour);
  // Every fifth line is an index contour, drawn at full strength; the rest
  // are fainter.
  float isIndex = step(abs(fract(contourPlace / 5.0 - 0.5) - 0.5) * 5.0, 0.5);
  contour *= mix(0.45, 1.0, isIndex);
  // Lines are ink: they darken the land by up to 55 percent.
  light *= 1.0 - contour * uRiverContours * 0.55;

  // Water: the water colour, darker where it is deeper, down to 55 percent
  // so the deepest channel keeps some colour.
  float depth = clamp((waterHeight - height) / 0.12, 0.0, 1.0);
  vec3 waterLight = toLinear(uRiverWaterColor) * mix(1.0, 0.55, depth);

  // A thin dark line along the shore, as a map draws a water's edge: it is
  // strongest where the water coverage is half.
  float shore = 1.0 - abs(flooded * 2.0 - 1.0);
  waterLight *= 1.0 - shore * 0.25;

  // Lay the water over the land.
  light = mix(light, waterLight, water);

  // Back to display values, with a little noise against banding, fully
  // opaque.
  fragColor = vec4(dither(toDisplay(light), gl_FragCoord.xy), 1.0);
}
