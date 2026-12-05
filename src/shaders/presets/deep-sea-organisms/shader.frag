/**
 * @name Deep-Sea Organisms
 * @what Shows jellyfish and comb jellies drifting in black water far below
 *       the reach of daylight: clear bells whose edges catch a faint light,
 *       thin canals inside them, trailing tentacles that sway, and points of
 *       living light that travel along them, with specks of marine snow
 *       sinking past at several depths.
 * @how  Each animal is drawn flat but shaded as a hollow ball of jelly. For
 *       every pixel inside a bell the shader works out which way the ball's
 *       surface faces there; where the surface turns edge-on to the viewer
 *       the jelly looks thickest, so it glows brightest, which is what makes
 *       the bell read as round and clear. Canals are lines of longitude on
 *       that ball, tentacles are wavy lines hung from its rim, and the animals
 *       are drawn nearest first so that a near bell can bend the view of
 *       whatever lies behind it, as a lens would.
 * @interview Each bell is an analytic ellipsoid shaded by a Fresnel-style
 *            edge term, with canals as lines of longitude and tentacles as
 *            swaying curves, layered nearest first so a bell's surface normal
 *            can offset the lookup for everything behind it, which fakes
 *            refraction without a ray march.
 */

#include "noise.glsl"
#include "color.glsl"

// How many animals drift through the view. The first is the nearest and
// largest; each one after it is farther away, smaller, dimmer and softer.
uniform int uDeepSeaAnimals; // @ui label="Animals" group="Form" min=1 max=5 default=2

// Which animals they are. A medusa is a jellyfish with a pulsing bell and
// tentacles; a comb jelly is egg-shaped with rows of light running along it.
uniform int uDeepSeaSpecies; // @ui label="Species" group="Form" options="Medusa,Comb jelly,Mixed" default=0

// How long the tentacles trail. 0 removes them.
uniform float uDeepSeaTentacles; // @ui label="Tentacles" group="Form" min=0 max=2 step=0.01 default=1

// How many canals run down each bell, or rows of light along a comb jelly.
uniform int uDeepSeaCanals; // @ui label="Canals" group="Form" min=4 max=16 default=8

// Each number places and shapes the animals differently.
uniform int uDeepSeaSeed; // @ui label="Seed" group="Form" min=0 max=999 default=5

// How fast everything moves: drifting, pulsing, swaying, sinking snow.
// 0 holds it still.
uniform float uDeepSeaSpeed; // @ui label="Speed" group="Motion" min=0 max=3 step=0.01 default=1

// How hard the bells squeeze with each stroke. 0 leaves them slack.
uniform float uDeepSeaPulse; // @ui label="Pulse" group="Motion" min=0 max=1 step=0.01 default=0.6

// How far the pointer shifts the view. Near animals move more than far
// ones, which gives the scene depth. 0 ignores it.
uniform float uDeepSeaPointer; // @ui label="Pointer" group="Motion" min=0 max=1 step=0.01 default=0.4

// How bright the animals' own points of light are.
uniform float uDeepSeaLuminescence; // @ui label="Luminescence" group="Light" min=0 max=2 step=0.01 default=1

// How much marine snow, the drifting specks, hangs in the water.
uniform float uDeepSeaSnow; // @ui label="Marine snow" group="Light" min=0 max=1 step=0.01 default=0.4

// How strongly a bell bends the view of what lies behind it.
uniform float uDeepSeaRefraction; // @ui label="Refraction" group="Light" min=0 max=1 step=0.01 default=0.5

// The colour of the jelly where light catches it.
uniform vec3 uDeepSeaBodyColor; // @ui label="Body" group="Colour" default=#a9cdf2

// The colour of the animals' own light.
uniform vec3 uDeepSeaLightColor; // @ui label="Light" group="Colour" default=#58f0d0

// How large the animals appear.
uniform float uDeepSeaScale; // @ui label="Scale" group="View" min=0.5 max=2 step=0.01 default=1

#if PASS_QUALITY == 1
// High: ten tentacles around each bell and three depths of marine snow.
const int TENTACLE_COUNT = 10;
const int SNOW_DEPTHS = 3;
#else
// Low: six tentacles and two depths of snow. The animals keep their shape.
const int TENTACLE_COUNT = 6;
const int SNOW_DEPTHS = 2;
#endif

// The most animals the view can hold; the Animals control picks how many.
const int MAX_ANIMALS = 5;

// How many frilled arms hang from the middle of a medusa.
const int ARM_COUNT = 3;

// Half a turn and a full turn in radians.
const float PI = 3.1415927;
const float TWO_PI = 6.2831853;

// How far below its middle a medusa's bell ends, in bell half-widths.
const float LIP_LEVEL = -0.1;

// How open the bell's mouth looks: the mouth is a circle seen almost from
// the side, so it shows as an oval this many times as tall as it is wide.
const float MOUTH_OPEN = 0.26;

// A random number 0-1 for a whole number and a channel, tied to the Seed
// control.
float seeded(float number, float channel) {
  return hash(vec2(number + float(uDeepSeaSeed) * 13.0, channel * 31.0 + 7.0));
}

// A thin bright line: 1 on the line, 0 past its width, with an edge `soft`
// wide. A line thinner than that edge is drawn at the edge's width and
// dimmed to match, so it fades out and does not flicker.
float strand(float away, float width, float soft) {
  // The width actually drawn.
  float drawn = max(width, soft * 0.7);
  return (1.0 - smoothstep(drawn - soft * 0.7, drawn + soft * 0.7, away)) * (width / drawn);
}

// Read the rows that run from the top of a bell to its rim, like lines of
// longitude on a globe. `around` is how far round the bell this point is,
// `turn` how far the bell itself has turned, `rows` how many rows there are,
// `spread` how many bell half-widths one radian of turn covers on screen
// here, `height` how far up the bell the point is, `time` the moment, and
// `dash` how short the travelling pulses of light are (higher is shorter).
// Returns how much of a row is here, and how much of a row's travelling
// light.
vec2 readRows(float around, float turn, float rows, float spread, float width, float soft, float height, float time, float dash) {
  // Count rows off around the bell; whole numbers fall on a row.
  float count = (around - turn) * rows / TWO_PI;
  float row = floor(count + 0.5);
  // The distance on screen to that nearest row.
  float gap = abs(count - row) * TWO_PI / rows * spread;
  float line = strand(gap, width, soft);
  // Pulses of light run down each row, three eighths of a cycle later on
  // each row than on the one before. Raising the wave to the power `dash`
  // narrows each pulse to a short bright dash.
  float pulse = pow(0.5 + 0.5 * sin(height * 11.0 + time * 2.4 + row * TWO_PI * 3.0 / rows), dash);
  return vec2(line, line * pulse);
}

// One depth of marine snow: sparse round specks, at most one to a grid
// square. `position` is in frame heights, `squareSize` the size of a grid
// square, `radius` the largest speck, `soft` how blurred its edge is, and
// `channel` picks a different scatter for each depth. Returns brightness.
float readSnow(vec2 position, float squareSize, float radius, float soft, float channel) {
  // The grid square this point is in, and where it sits inside it.
  vec2 grid = position / squareSize;
  vec2 square = floor(grid);
  vec2 inside = fract(grid);
  // One random number for the square; its later digits serve as three more.
  float chance = hash(square + vec2(channel * 19.0, float(uDeepSeaSeed) * 7.0));
  float chanceB = fract(chance * 64.0);
  float chanceC = fract(chance * 4096.0);
  // The speck's size, between a third of the largest and the largest.
  float size = radius * (0.35 + 0.65 * fract(chance * 512.0));
  // Its centre, kept far enough from the square's edges that it is not cut.
  float margin = min((radius + soft) / squareSize, 0.45);
  vec2 center = margin + (1.0 - 2.0 * margin) * vec2(chanceB, chanceC);
  // How far this point is from the speck, in frame heights.
  float away = distance(inside, center) * squareSize;
  // A speck smaller than its soft edge is drawn at that size and dimmed by
  // the area it gained, so the smallest specks do not flicker.
  float drawn = max(size, soft);
  float speck = (1.0 - smoothstep(drawn - soft, drawn + soft, away)) * (size * size) / (drawn * drawn);
  // Only some squares hold a speck; the Marine snow control sets how many.
  return speck * step(chance, uDeepSeaSnow * 0.55);
}

// Read one animal at a point. `local` is the point as the animal sees it:
// centred on its bell, its swimming direction up, and scaled so a relaxed
// medusa's bell is 1 unit to each side. `kind` is 0 for a medusa and 1 for a
// comb jelly, `soft` how blurred edges are in those units, `time` the
// moment, `squeeze` how far through a stroke the bell is (0 slack, 1 fully
// squeezed), `chance` the animal's four random numbers and `order` its place
// in the line from near to far. Returns its light. `lens` receives how far
// the bell bends the view behind it, and `cover` how much of that view it
// dims.
vec3 readAnimal(vec2 local, int kind, float soft, float time, float squeeze, vec4 chance, float order, vec3 bodyTone, vec3 lightTone, out vec2 lens, out float cover) {
  lens = vec2(0.0);
  cover = 0.0;
  vec3 glow = vec3(0.0);
  bool medusa = kind == 0;

  // The bell's half-width and half-height. A medusa's stroke narrows and
  // lengthens the bell; a comb jelly is a tall egg that barely changes.
  float wide = medusa ? 1.0 - 0.22 * squeeze : 0.6 - 0.03 * squeeze;
  float tall = medusa ? 0.78 + 0.2 * squeeze : 1.0 + 0.04 * squeeze;
  // The animal turns slowly about its own axis, one way or the other.
  float turn = chance.y * TWO_PI + time * 0.12 * (chance.x * 2.0 - 1.0);
  float rows = float(uDeepSeaCanals);
  // The half-width of the bell's mouth: the bell's width at the lip level.
  float mouthWide = wide * sqrt(1.0 - (LIP_LEVEL / tall) * (LIP_LEVEL / tall));

  // The point measured in bell half-widths and half-heights, so the bell's
  // outline is a circle of radius 1, and how far inside that circle it is:
  // 1 at the middle, 0 on the outline.
  vec2 onBell = local / vec2(wide, tall);
  float room = 1.0 - dot(onBell, onBell);

  if (room > -3.0 * soft) {
    // How much of this pixel the bell covers, soft at the outline.
    float inside = smoothstep(0.0, 3.0 * soft, room);
    if (medusa) {
      // A medusa's bell is open below. The near edge of its mouth is the
      // lower half of the mouth's oval; cut the bell off under it.
      float lip = LIP_LEVEL - MOUTH_OPEN * sqrt(max(mouthWide * mouthWide - local.x * local.x, 0.0));
      inside *= smoothstep(-soft, soft, local.y - lip);
    }
    // How squarely the bell's surface faces the viewer here: 1 in the
    // middle, 0 at the outline. It is the missing third coordinate of a
    // point on a ball.
    float facing = sqrt(max(room, 0.0));
    // Jelly is clear face-on and bright edge-on, because a sight line that
    // grazes the surface passes through far more of it.
    float edgeOn = 1.0 - facing;
    float skin = 0.035 + 0.9 * edgeOn * edgeOn * sqrt(edgeOn);
    // A comb jelly's body is thinner-walled, so it catches less light.
    skin *= medusa ? 1.0 : 0.7;

    // How far round the bell this point is, on the near surface, and how
    // wide the bell is at this height.
    float around = atan(onBell.x, facing);
    float girth = sqrt(max(1.0 - onBell.y * onBell.y, 0.0));
    // Rows on the near surface, and on the far surface seen through it.
    // One radian of turn moves a row by `facing * wide` on screen, so rows
    // crowd together toward the outline as they do on a real globe.
    // A comb jelly's rows are a little wider and their pulses shorter.
    float rowWidth = medusa ? 0.011 : 0.015;
    float dash = medusa ? 6.0 : 12.0;
    vec2 nearRows = readRows(around, turn, rows, facing * wide, rowWidth, soft, onBell.y, time, dash);
    vec2 farRows = readRows(PI - around, turn, rows, facing * wide, rowWidth, soft, onBell.y, time, dash);
    vec2 rowLight = nearRows + 0.45 * farRows;
    // Rows fade out where they would all meet at the top and bottom, and
    // at the outline, where they crowd into a solid band.
    rowLight *= smoothstep(0.05, 0.3, girth) * smoothstep(0.0, 0.3, facing);

    // The jelly itself, with its canals faintly brighter.
    glow += bodyTone * inside * (skin + (medusa ? 0.22 : 0.08) * rowLight.x);
    // The travelling light: faint in a medusa's canals, the main show on a
    // comb jelly.
    glow += lightTone * inside * rowLight.y * (medusa ? 0.35 : 1.5) * uDeepSeaLuminescence;

    if (medusa) {
      // The stomach: a smaller dome hanging inside the top of the bell,
      // shaded the same way, with a scalloped lower edge.
      vec2 onCore = (local - vec2(0.0, 0.2 * tall)) / vec2(0.5 * wide, 0.46 * tall);
      float coreRoom = 1.0 - dot(onCore, onCore);
      float coreEdge = 1.0 - sqrt(max(coreRoom, 0.0));
      float core = smoothstep(0.0, 6.0 * soft, coreRoom) * (0.05 + 0.4 * coreEdge * coreEdge);
      // Four pouches hang from it; their rounded bottoms make the scallops.
      float scallop = 0.13 * tall + 0.07 * abs(sin(onCore.x * 3.2 + turn * 2.0));
      core *= smoothstep(-soft, soft, local.y - scallop) * 0.7 + 0.3;
      glow += bodyTone * inside * core;
    } else {
      // A comb jelly's gut: a faint line down its middle.
      float gut = strand(abs(local.x), 0.03, soft * 2.0) * smoothstep(-0.8, -0.6, onBell.y) * (1.0 - smoothstep(0.15, 0.4, onBell.y));
      glow += bodyTone * inside * gut * 0.16;
    }

    // The bell bends the view behind it outward from its middle, most near
    // the outline where the surface is steepest, and dims it a little.
    lens = onBell * vec2(wide, tall) * edgeOn * edgeOn * 0.45 * inside;
    cover = inside * min(skin * 1.5, 1.0);
  }

  if (medusa) {
    // The rim of the bell's mouth: a bright oval line. Measure the distance
    // to the oval by how far off its outline the point is, divided by how
    // fast that changes here.
    vec2 onMouth = vec2(local.x / mouthWide, (local.y - LIP_LEVEL) / (mouthWide * MOUTH_OPEN));
    float offOval = length(onMouth);
    vec2 change = vec2(onMouth.x / mouthWide, onMouth.y / (mouthWide * MOUTH_OPEN)) / max(offOval, 1e-4);
    float toRim = abs(offOval - 1.0) / max(length(change), 1e-4);
    // The near half of the rim is bright; the far half, seen through the
    // bell, is dimmer.
    float nearHalf = smoothstep(LIP_LEVEL + 0.03, LIP_LEVEL - 0.03, local.y);
    glow += bodyTone * strand(toRim, 0.013, soft) * mix(0.3, 0.75, nearHalf);
  }

  // Tentacles and arms hang below. Skip them above the mouth, or when the
  // Tentacles control is at 0.
  float hangFrom = medusa ? LIP_LEVEL + MOUTH_OPEN + 0.05 : -0.5;
  if (uDeepSeaTentacles > 0.0 && local.y < hangFrom) {
    // Waves run down the tentacles; this is how far along the waves are.
    float wavePhase = time * 1.3 + chance.w * 20.0;
    // A medusa has a ring of tentacles; a comb jelly has two.
    int threads = medusa ? TENTACLE_COUNT : 2;
    for (int thread = 0; thread < TENTACLE_COUNT; thread++) {
      if (thread >= threads) {
        break;
      }
      // This tentacle's number and its own random number.
      float number = float(thread);
      float luck = seeded(order * 31.0 + number, 5.0);
      // Where it is rooted, and how bright it is: those on the near side of
      // the rim are brighter than those behind.
      vec2 root;
      float nearSide;
      float reach;
      if (medusa) {
        // Spaced evenly around the mouth's rim, turning with the bell.
        float bearing = turn + TWO_PI * number / float(TENTACLE_COUNT);
        root = vec2(mouthWide * sin(bearing), LIP_LEVEL - MOUTH_OPEN * mouthWide * cos(bearing));
        nearSide = 0.7 + 0.3 * cos(bearing);
        // Between 1.2 and 3.6 bell half-widths long at Tentacles 1.
        reach = uDeepSeaTentacles * (1.2 + 2.4 * luck);
      } else {
        // One either side of the body, low down, and longer.
        root = vec2((number * 2.0 - 1.0) * 0.3, -0.55);
        nearSide = 1.0;
        reach = uDeepSeaTentacles * (2.6 + 1.4 * luck);
      }
      // How far down the tentacle this point's height is.
      float along = root.y - local.y;
      if (along < 0.0 || along > reach) {
        continue;
      }
      // The tentacle hangs stiff at its root and loosens over the first
      // half unit.
      float loosen = smoothstep(0.0, 0.5, along);
      // Where the tentacle is at this height: drawn in a little toward the
      // middle lower down, and swung by a slow wide wave and a faster small
      // one, both travelling downward.
      float path =
        root.x * (1.0 - 0.3 * smoothstep(0.0, 1.5, along)) +
        loosen * ((0.05 + 0.07 * min(along, 2.5)) * sin(along * 1.9 - wavePhase + luck * TWO_PI) + 0.03 * sin(along * 5.3 - wavePhase * 1.7 + luck * 40.0));
      float away = abs(local.x - path);
      // It tapers from 0.016 at the root to 0.005 at the tip, and fades out
      // over its last two fifths.
      float line = strand(away, mix(0.016, 0.005, along / reach), soft);
      float fade = 1.0 - smoothstep(0.6 * reach, reach, along);
      glow += bodyTone * line * fade * 0.4 * nearSide;
      // Points of light travel down it, one every 1.25 units. The high
      // power makes each a short bright bead; the bead also lights a small
      // halo of water around itself, 0.04 units wide.
      float bead = pow(0.5 + 0.5 * cos(TWO_PI * (along * 0.8 - time * 0.15 - luck * 7.0)), 24.0);
      float halo = exp(-away * away / (0.0016 + soft * soft));
      glow += lightTone * bead * fade * nearSide * uDeepSeaLuminescence * (line * 1.6 + halo * 0.45);
    }

    if (medusa) {
      // The frilled arms that hang from the middle of the bell: wider,
      // shorter, and clear in the middle with brighter edges, like ribbon.
      for (int arm = 0; arm < ARM_COUNT; arm++) {
        // -1, 0 and 1: left, middle and right.
        float side = float(arm) - 1.0;
        float luck = seeded(order * 31.0 + side, 6.0);
        vec2 root = vec2(side * 0.2 * wide, LIP_LEVEL - 0.05);
        float reach = (0.7 + 1.1 * uDeepSeaTentacles) * (0.8 + 0.4 * luck);
        float along = root.y - local.y;
        if (along < 0.0 || along > reach) {
          continue;
        }
        // It sways more slowly than the tentacles.
        float path = root.x + smoothstep(0.0, 0.5, along) * 0.13 * along * sin(along * 1.3 - wavePhase * 0.6 + side * 2.0);
        float away = abs(local.x - path);
        // Its width ripples along its length, which makes the frill, and
        // narrows to a quarter by the tip.
        float width = (0.075 + 0.035 * sin(along * 11.0 + side * 2.0 - wavePhase)) * (1.0 - 0.75 * along / reach);
        float ribbon = 1.0 - smoothstep(width - soft, width + soft, away);
        // How near the ribbon's edge the point is: 0 in the middle, 1 at
        // the edge. The edge is where the folded frill is thickest.
        float toEdge = min(away / max(width, 1e-3), 1.0);
        float fade = 1.0 - smoothstep(0.5 * reach, reach, along);
        glow += bodyTone * ribbon * fade * (0.05 + 0.26 * toEdge * toEdge * toEdge);
      }
    }
  }

  return glow;
}

void main() {
  // Width divided by height, so the animals keep their shape in any frame.
  float aspect = uResolution.x / uResolution.y;
  // This pixel's position in frame heights, centred, and the size of one
  // pixel in the same units.
  vec2 point = (vUv - 0.5) * vec2(aspect, 1.0);
  float pixel = 1.0 / uResolution.y;
  // The moment in the scene's life.
  float time = uTime * uDeepSeaSpeed;
  // How far the pointer has shifted the view, at most a fifth of the frame.
  vec2 shift = (uMouse - 0.5) * vec2(aspect, 1.0) * uDeepSeaPointer * 0.4;

  // The two colours as amounts of light.
  vec3 bodyTone = toLinear(uDeepSeaBodyColor);
  vec3 lightTone = toLinear(uDeepSeaLightColor);
  // The colour of the specks: pale, a little toward blue.
  const vec3 SNOW_TONE = vec3(0.5, 0.66, 0.85);

  // The water: almost black, a touch less so toward the top of the frame.
  vec3 light = vec3(0.0004, 0.0012, 0.003) * (0.3 + 1.2 * vUv.y * vUv.y);

  // The nearest snow: a few large specks far out of focus, between the
  // viewer and everything else, sinking and shifting fastest.
  light += SNOW_TONE * 0.03 * readSnow(point + shift * 1.4 + time * vec2(0.006, 0.02), 0.55, 0.028, 0.012, 1.0);

  // What is behind is seen through whatever is in front. `lookup` is where
  // this pixel's sight line lands once nearer bells have bent it, and
  // `clear` how much light still gets through them.
  vec2 lookup = point;
  float clear = 1.0;

  // Two random numbers for the whole scene, which place the animals.
  float sceneA = seeded(50.0, 1.0);
  float sceneB = seeded(50.0, 2.0);

  // Draw the animals nearest first.
  for (int index = 0; index < MAX_ANIMALS; index++) {
    // Stop at the number of animals asked for.
    if (index >= uDeepSeaAnimals) {
      break;
    }
    // This animal's place in the line and its four random numbers.
    float order = float(index);
    vec4 chance = vec4(seeded(order, 1.0), seeded(order, 2.0), seeded(order, 3.0), seeded(order, 4.0));
    // How far away it is: 0 the nearest, 1 the farthest. One animal alone
    // sits near the front.
    float depth = uDeepSeaAnimals == 1 ? 0.1 : order / float(uDeepSeaAnimals - 1);
    // The half-width of its bell in frame heights: far animals are smaller.
    float size = uDeepSeaScale * mix(0.16, 0.055, depth);

    // Where it rests. Stepping by these two odd fractions spreads any
    // number of animals evenly across the frame without them lining up.
    vec2 home = vec2((fract(sceneA + order * 0.618034) - 0.5) * 0.8 * aspect, (fract(sceneB + order * 0.754878) - 0.5) * 0.42 + 0.12);
    // One animal alone keeps nearer the middle of the frame.
    home.x *= uDeepSeaAnimals == 1 ? 0.5 : 1.0;
    // It wanders slowly around that place.
    vec2 wander = vec2(0.06 * sin(time * 0.11 + chance.x * 30.0), 0.04 * sin(time * 0.13 + chance.y * 30.0));
    // It leans to one side and rocks slowly; `up` is the way it swims.
    float lean = 0.7 * (chance.z - 0.5) + 0.22 * sin(time * 0.09 + chance.w * TWO_PI);
    vec2 up = vec2(sin(lean), cos(lean));
    vec2 right = vec2(up.y, -up.x);

    // Its stroke: `beat` runs 0 to 1 once per stroke. The bell squeezes
    // over the first third and relaxes over the rest.
    float beat = fract(time * 0.2 * (0.8 + 0.4 * chance.x) + chance.y);
    float stroke = beat < 0.3 ? smoothstep(0.0, 0.3, beat) : 1.0 - smoothstep(0.3, 1.0, beat);
    // Each stroke pushes it forward a little and it settles back between.
    float lunge = 0.14 * size * (stroke - 0.4) * uDeepSeaPulse;

    // Where it is now. The pointer shifts near animals more than far ones.
    vec2 place = home + wander + up * lunge - shift * (1.0 - 0.8 * depth);
    // The point as the animal sees it.
    vec2 offset = lookup - place;
    vec2 local = vec2(dot(offset, right), dot(offset, up)) / size;

    // Skip the animal when the point is well outside its bell and beyond
    // the longest its tentacles can be.
    float longest = 0.6 + uDeepSeaTentacles * 4.0;
    if (abs(local.x) > 1.9 || local.y > 1.3 || local.y < -longest) {
      continue;
    }

    // Mixed alternates the two kinds.
    int kind = uDeepSeaSpecies == 2 ? index % 2 : uDeepSeaSpecies;
    // Edges are one pixel soft on the nearest animal, and blurrier with
    // distance, as through a lens focused on the front.
    float soft = pixel / size + 0.045 * depth;

    // Read it. Far animals are dimmer and bluer, because water absorbs the
    // light on its way and red goes first.
    vec2 lens;
    float cover;
    vec3 glow = readAnimal(local, kind, soft, time, stroke * uDeepSeaPulse, chance, order, bodyTone, lightTone, lens, cover);
    light += clear * glow * mix(1.0, 0.4, depth) * mix(vec3(1.0), vec3(0.45, 0.72, 1.0), depth);

    // Everything farther away is seen through this bell: bent and dimmed.
    lookup -= (right * lens.x + up * lens.y) * size * uDeepSeaRefraction;
    clear *= 1.0 - 0.35 * cover;
  }

  // The snow behind the animals, at one or two depths: small sharp specks
  // in focus, and finer dimmer ones beyond. Both are read where the bent
  // sight line lands, so a bell in front distorts them.
  float behind = readSnow(lookup + shift * 0.5 + time * vec2(0.003, 0.011), 0.17, 0.0032, pixel, 2.0);
  if (SNOW_DEPTHS > 2) {
    behind += 0.5 * readSnow(lookup + shift * 0.2 + time * vec2(0.002, 0.006), 0.09, 0.0018, pixel, 3.0);
  }
  light += clear * SNOW_TONE * 0.5 * behind;

  // Ease the brightest parts toward white so strong light rolls off softly
  // and never clips hard.
  light = 1.0 - exp(-1.3 * light);

  // Convert to display values, break up banding in the dark water, and
  // write the result, fully opaque.
  fragColor = vec4(dither(toDisplay(light), gl_FragCoord.xy), 1.0);
}
