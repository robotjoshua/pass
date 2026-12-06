/**
 * @name Chronological Fracture
 * @what The frame cracks into shards, and each shard holds a different
 *       moment. Some show the picture a few frames behind, some are frozen
 *       at the moment they broke away and only now and then catch a new
 *       one. Fine cracks run between them, widening as they age, and new
 *       cracks keep spreading slowly across the frame.
 * @how  The shards are the cells of a weighted Voronoi diagram: each pixel
 *       belongs to the nearest of a set of seeded points, and a point that
 *       has not cracked yet carries a handicap that melts away over a few
 *       seconds, so its shard grows out of its neighbours as a crack
 *       opens. Ragged edges come from bending the positions with noise
 *       first. A moving shard reads the kept frames at its own delay. A
 *       frozen shard is kept in a simulation: the state remembers which
 *       shard each place belonged to, and copies the picture in only when
 *       that changes, so it holds the moment it broke for as long as it
 *       lasts.
 * @interview Chronological fracture is a growing Voronoi diagram where
 *            every cell is a window onto its own time: a delay into the
 *            kept frames, or a snapshot taken by a simulation at the moment
 *            the cell cracked off.
 * @simulate 1 0.5
 * @history 32
 */

#include "noise.glsl"
#include "color.glsl"
#include "history.glsl"

// How many shards the frame ends up broken into.
uniform int uFractureShards; // @ui label="Shards" group="Fracture" min=2 max=48 default=18

// The seconds until the last crack opens. Cracks open steadily over this
// time, the first few at once.
uniform float uFractureSpread; // @ui label="Spread" group="Fracture" min=0 max=180 step=1 default=45

// How ragged the cracks are.
uniform float uFractureRaggedness; // @ui label="Raggedness" group="Fracture" min=0 max=1 step=0.01 default=0.4

// How far the shards have shifted from their places, as a share of the frame.
uniform float uFractureDisplacement; // @ui label="Displacement" group="Fracture" min=0 max=0.04 step=0.0005 default=0.012

// The furthest back in frames a moving shard is behind the present.
uniform float uFractureReach; // @ui label="Reach" group="Time" min=0 max=31 step=0.5 default=24

// The share of shards frozen at a moment rather than moving behind the
// present.
uniform float uFractureFrozen; // @ui label="Frozen" group="Time" min=0 max=1 step=0.01 default=0.4

// The seconds a frozen shard holds its moment before it catches a new one.
uniform float uFractureRecapture; // @ui label="Recapture" group="Time" min=2 max=120 step=1 default=20

// How wide the cracks are once they have opened, in pixels.
uniform float uFractureCrackWidth; // @ui label="Crack width" group="Look" min=0 max=4 step=0.05 default=1.2

// The colour inside the cracks.
uniform vec3 uFractureCrackColor; // @ui label="Crack colour" group="Look" default=#151515

// How brightly each shard's broken edge catches the light.
uniform float uFractureEdgeLight; // @ui label="Edge light" group="Look" min=0 max=1 step=0.01 default=0.35

// How much the shards differ in tone, as panes of glass catching light at
// slightly different angles.
uniform float uFractureTone; // @ui label="Tone" group="Look" min=0 max=1 step=0.01 default=0.4

// Picks other places for the shards, other moments and another crack order.
uniform int uFractureSeed; // @ui label="Seed" group="Fracture" min=0 max=999 default=9

// The most shards there can be, which bounds the loops below.
const int MAX_SHARDS = 48;

// The seconds a crack takes to open fully once it starts.
const float OPENING = 4.0;

// How large the handicap of an unopened shard is, in frame heights: larger
// than any distance in the frame, so it cannot win any pixel.
const float HANDICAP = 2.5;

// The nearest shards to a point.
struct Shards {
  float nearest;    // the weighted distance to the nearest shard's point
  float second;     // the same for the second nearest
  float index;      // which shard is nearest
  float opened;     // how far its crack has opened, 0 to 1
  float bornAt;     // the time its crack started to open, in seconds
  vec2 toNearest;   // the direction from the nearest shard's point to here
  vec2 toSecond;    // the same from the second nearest
};

// Where shard `index` sits, in frame heights, kept a little inside the
// frame, and the time its crack starts to open.
vec3 shardSeed(int index, float aspect) {
  // One scrambled whole number per shard, from its index and the seed. Every
  // pixel looks at every shard, so one scramble here instead of a hash for
  // each number keeps the loop cheap. Its bits are cut into three numbers:
  // ten bits each for across and up, and the rest for the crack's timing.
  uint bits = scramble(uint(index) * 747796405u + uint(uFractureSeed) * 2891336453u + 1u);
  float across = float(bits & 1023u) / 1023.0;
  float up = float((bits >> 10u) & 1023u) / 1023.0;
  float timing = float(bits >> 20u) / 4095.0;
  // Its point, kept a little inside the frame.
  vec2 position = vec2(mix(0.04, 0.96, across) * aspect, mix(0.04, 0.96, up));
  // The first three open at once; the rest open in order over the spread,
  // a little sooner or later at random.
  float order = float(index) / float(max(uFractureShards - 1, 1));
  float bornAt = index < 3 ? 0.0 : uFractureSpread * clamp(order + (timing - 0.5) * 0.15, 0.02, 1.0);
  return vec3(position, bornAt);
}

// Find the two nearest opened shards to a point in frame heights.
Shards shardsAt(vec2 point, float aspect, float time) {
  // Bend the point with smooth noise first, so the cells' edges are ragged
  // rather than straight: large bends and a finer jag on top.
  float seed = float(uFractureSeed) * 1.9;
  // Two layers of smooth noise each way, which is enough for a crack's
  // wander and half the cost of full fractal noise, read for every pixel.
  vec2 bend = vec2(valueNoise(point * 3.0 + seed), valueNoise(point * 3.0 + seed + 31.0));
  bend += 0.5 * vec2(valueNoise(point * 6.3 + seed + 5.0), valueNoise(point * 6.3 + seed + 47.0));
  bend = (bend - 0.75) * 0.6;
  vec2 jag = vec2(valueNoise(point * 28.0 + seed), valueNoise(point * 28.0 + seed + 9.0)) - 0.5;
  vec2 bent = point + (bend * 0.12 + jag * 0.012) * uFractureRaggedness;

  // Start with nothing found: distances far larger than the frame, and
  // directions that are simply opposite, until real ones replace them.
  Shards shards;
  shards.nearest = 1e4;
  shards.second = 1e4;
  shards.index = 0.0;
  shards.opened = 1.0;
  shards.bornAt = 0.0;
  shards.toNearest = vec2(1.0, 0.0);
  shards.toSecond = vec2(-1.0, 0.0);
  for (int index = 0; index < MAX_SHARDS; index++) {
    // Only as many shards as the control asks for.
    if (index >= uFractureShards) {
      break;
    }
    vec3 shard = shardSeed(index, aspect);
    // How far its crack has opened, easing in and out.
    float opened = smoothstep(shard.z, shard.z + OPENING, time);
    // The distance to its point, plus the handicap that melts as it opens.
    float plain = distance(bent, shard.xy);
    float distanceTo = plain + (1.0 - opened) * HANDICAP;
    // The direction from its point to here, kept clear of a zero length.
    vec2 direction = (bent - shard.xy) / max(plain, 1e-4);
    // Keep the nearest two.
    if (distanceTo < shards.nearest) {
      shards.second = shards.nearest;
      shards.toSecond = shards.toNearest;
      shards.nearest = distanceTo;
      shards.toNearest = direction;
      shards.index = float(index);
      shards.opened = opened;
      shards.bornAt = shard.z;
    } else if (distanceTo < shards.second) {
      shards.second = distanceTo;
      shards.toSecond = direction;
    }
  }
  return shards;
}

// Whether a shard is frozen (1) or moving behind the present (0).
float isFrozen(float index) {
  return step(hash(vec2(index * 2.7, float(uFractureSeed) + 40.0)), uFractureFrozen);
}

// How far a shard has shifted from its place, as a share of the frame,
// growing as its crack opens.
vec2 shardShift(float index, float opened, float aspect) {
  // A direction and a distance of its own.
  float angle = hash(vec2(index, float(uFractureSeed) + 11.0)) * 6.2832;
  float reach = 0.4 + 0.6 * hash(vec2(index, float(uFractureSeed) + 12.0));
  return vec2(cos(angle) / aspect, sin(angle)) * reach * uFractureDisplacement * opened;
}

// Which moment a frozen shard holds: a number that changes each time it
// catches a new one. Each shard keeps its own rhythm.
float captureNumber(float index, float time) {
  // Its own start in the cycle, so they do not all recapture together.
  float offset = hash(vec2(index, float(uFractureSeed) + 21.0)) * uFractureRecapture;
  // Counted modulo 8, which keeps the stored number small and exact.
  return mod(floor((time + offset) / max(uFractureRecapture, 1.0)), 8.0);
}

void main() {
  // Width divided by height, and this pixel in frame heights.
  float aspect = uResolution.x / uResolution.y;
  vec2 point = vec2(vUv.x * aspect, vUv.y);

  // State (RGBA16F, half the frame each way):
  //   rgb a frozen shard's moment, display values 0..1
  //   a   which shard and which capture it belongs to: 1 + shard + 64 ×
  //       capture, a whole number below 600, exact in a half float
  if (uStep >= 0) {
    // The shard here now and which of its moments it should hold.
    Shards shards = shardsAt(point, aspect, uTime);
    float key = 1.0 + shards.index + 64.0 * captureNumber(shards.index, uTime);
    // The picture as it is now where this shard shows it from.
    vec2 shift = shardShift(shards.index, shards.opened, aspect);
    vec3 now = texture(uInput, vUv + shift).rgb;
    if (uStep == 0) {
      // Every shard starts holding the first moment.
      fragColor = vec4(now, key);
      return;
    }
    // What was kept here, and for which shard and capture.
    vec4 held = texture(uState, vUv);
    // A new shard has taken this place, or the shard catches a new moment:
    // copy the present in. Otherwise keep what was held.
    float changed = step(0.5, abs(held.a - key));
    fragColor = vec4(mix(held.rgb, now, changed), key);
    return;
  }

  // The picture. The shard this pixel belongs to.
  Shards shards = shardsAt(point, aspect, uTime);
  float index = shards.index;

  // Where this shard shows the picture from, shifted a little.
  vec2 shift = shardShift(index, shards.opened, aspect);
  vec2 uv = vUv + shift;

  // The moment it shows. A moving shard is a set number of frames behind,
  // its own share of the reach; a frozen one holds its captured moment.
  float framesAgo = hash(vec2(index * 3.3, float(uFractureSeed) + 30.0)) * uFractureReach;
  vec3 moving = pastFrame(uv, framesAgo).rgb;
  vec3 frozen = texture(uState, vUv).rgb;
  vec3 moment = mix(moving, frozen, isFrozen(index));

  // The kept frames are smaller than the picture, so the present's fine
  // detail is added back wherever the shard's moment still looks like the
  // present; where things have moved since, it would only be a ghost.
  vec3 keptNow = pastFrame(uv, 0.0).rgb;
  vec3 detail = texture(uInput, uv).rgb - keptNow;
  float moved = smoothstep(0.04, 0.2, length(moment - keptNow));
  vec3 light = toLinear(clamp(moment + detail * (1.0 - moved), 0.0, 1.0));

  // Each shard is a little lighter or darker, a pane at its own angle.
  light *= 1.0 + (hash(vec2(index, float(uFractureSeed) + 50.0)) - 0.5) * 0.3 * uFractureTone;

  // The crack: how far this pixel is from the edge of its shard, in
  // pixels. The gap between the two nearest distances is 0 on the edge and
  // grows away from it as fast as the two directions differ, so the gap
  // over that rate is the distance to the edge.
  float gapRate = max(length(shards.toNearest - shards.toSecond), 0.05);
  float edgeDistance = (shards.second - shards.nearest) / gapRate * uResolution.y;
  // A crack widens as its shard ages, over the first half minute.
  float age = clamp((uTime - shards.bornAt) / 30.0, 0.0, 1.0);
  float width = uFractureCrackWidth * mix(0.45, 1.0, age) * shards.opened;
  float crack = 1.0 - smoothstep(width * 0.5, width * 0.5 + 1.0, edgeDistance);
  // The broken edge just beside the crack catches the light, a thin bright
  // rim a pixel or two wide.
  float rim = smoothstep(width * 0.5, width * 0.5 + 1.0, edgeDistance) * (1.0 - smoothstep(width * 0.5 + 1.0, width * 0.5 + 2.5, edgeDistance));
  light += rim * uFractureEdgeLight * 0.35 * shards.opened;
  light = mix(light, toLinear(uFractureCrackColor), crack);

  // Back to a display colour, dithered.
  fragColor = vec4(dither(toDisplay(light), gl_FragCoord.xy), 1.0);
}
