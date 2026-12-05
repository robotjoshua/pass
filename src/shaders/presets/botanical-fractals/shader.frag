/**
 * @name Botanical Fractals
 * @what Grows branching plants from a single rule and prints them like a
 *       cyanotype, the blue sun-print of early botany: pale stems and
 *       half-transparent leaves on a deep blue sheet. The plants can fork
 *       like a tree or carry side shoots like a fern, unfold generation by
 *       generation, and sway.
 * @how  A plant is one rule applied to its own result: every branch ends in
 *       smaller copies of itself, turned by the branching angle. A shader
 *       cannot call itself, so each pixel walks the tree with a short list
 *       that remembers where it is on each level, and skips any branch whose
 *       whole offspring is too far away to touch the pixel. The walk keeps
 *       the distance to the nearest stem and the nearest leaf, and those two
 *       distances are drawn as a print: opaque where a stem blocked the sun,
 *       half exposed through a leaf, and full blue elsewhere.
 * @interview The plant is an L-system walked depth-first for every pixel
 *            with an explicit stack, pruned by a circle that bounds each
 *            branch's descendants, so thousands of branches cost only the
 *            few dozen near the pixel.
 */

#include "noise.glsl"
#include "color.glsl"

// How the plant branches. Forked: every branch splits in two. Alternate:
// the stem carries on and throws one side shoot, left then right. Opposite:
// the stem carries on with a pair of side shoots. With several specimens on
// the sheet, each takes the next habit in the list.
uniform int uBotanicalHabit; // @ui label="Habit" group="Form" options="Forked,Alternate,Opposite" default=1

// How many times the rule is applied: the number of generations of branches.
uniform int uBotanicalGenerations; // @ui label="Generations" group="Form" min=3 max=10 default=8

// The angle between a branch and the shoot that leaves it, in degrees.
uniform float uBotanicalAngle; // @ui label="Angle" group="Form" min=8 max=80 step=0.5 default=45

// How long each generation is compared with the one before. Lower gives a
// stocky plant, higher a long open one.
uniform float uBotanicalTaper; // @ui label="Taper" group="Form" min=0.5 max=0.85 step=0.005 default=0.8

// How much each branch strays from the rule in angle and length. 0 is a
// perfect diagram; higher looks like a living plant.
uniform float uBotanicalIrregularity; // @ui label="Irregularity" group="Form" min=0 max=1 step=0.01 default=0.3

// How large the leaves at the tips are. 0 leaves bare twigs.
uniform float uBotanicalLeafSize; // @ui label="Leaf size" group="Form" min=0 max=1 step=0.01 default=0.8

// How many plants share the sheet, side by side.
uniform int uBotanicalSpecimens; // @ui label="Specimens" group="Form" min=1 max=3 default=1

// Each number grows a different plant from the same rule.
uniform int uBotanicalSeed; // @ui label="Seed" group="Form" min=0 max=999 default=21

// How far the plant has unfolded: 0 is a bare sheet, 1 fully grown. Each
// generation extends in turn.
uniform float uBotanicalGrowth; // @ui label="Growth" group="Motion" min=0 max=1 step=0.005 default=1

// How far the branches sway. 0 holds the plant still.
uniform float uBotanicalSway; // @ui label="Sway" group="Motion" min=0 max=1 step=0.01 default=0.3

// How far the plant leans toward the pointer. 0 ignores it.
uniform float uBotanicalPointer; // @ui label="Pointer" group="Motion" min=0 max=1 step=0.01 default=0.4

// The colour of the exposed sheet. A cyanotype is Prussian blue.
uniform vec3 uBotanicalFieldColor; // @ui label="Sheet" group="Colour" default=#12365a

// The colour left where the plant shielded the sheet from the sun.
uniform vec3 uBotanicalSpecimenColor; // @ui label="Specimen" group="Colour" default=#e6edf0

// How large the plant is on the sheet.
uniform float uBotanicalScale; // @ui label="Scale" group="View" min=0.4 max=1.6 step=0.01 default=1

#if PASS_QUALITY == 1
// High: every generation asked for, up to 260 branches tried per pixel, and
// branches followed until their offspring are smaller than a pixel and a half.
const int GENERATION_CAP = 10;
const int VISIT_LIMIT = 260;
const float SMALLEST_DETAIL = 1.5;
#else
// Low: at most eight generations, 120 branches per pixel, and branches
// dropped once their offspring are smaller than three pixels, so the finest
// twigs of a dense plant are left out.
const int GENERATION_CAP = 8;
const int VISIT_LIMIT = 120;
const float SMALLEST_DETAIL = 3.0;
#endif

// The most levels the walk's memory holds: one for each generation.
const int MAX_LEVELS = 10;

// The most plants on the sheet; the Specimens control picks how many.
const int MAX_SPECIMENS = 3;

// How thick a trunk is as a share of its length, and how much thinner each
// generation is than the one before.
const float TRUNK_WIDTH = 0.013;
const float WIDTH_STEP = 0.74;

// How much of the sun a leaf lets through: it prints at 0.4 of a stem's
// strength, so leaves read as a paler blue with white veins.
const float LEAF_STRENGTH = 0.4;

// The walk's memory, two entries per level, packed four numbers to an entry
// so the GPU reads and writes each level in two moves. `placeAt` holds where
// that branch ends (x, y), which way it points (z, radians from straight up)
// and how long the rule says it is (w). `traitAt` holds how wide it is (x),
// its own random number (y), which side it leans to (z) and which of its
// shoots comes next (w).
vec4 placeAt[MAX_LEVELS];
vec4 traitAt[MAX_LEVELS];

// For a shoot with a given number of generations still to come, the circle
// that holds it and all its offspring: how far along the shoot its centre
// is (x) and how large it is (y), both in lengths of the shoot. Worked out
// once per plant, then used to skip branches that cannot touch the pixel.
vec2 boundAt[MAX_LEVELS + 1];

// What the walk has found so far for this pixel: the gap to the nearest
// stem's edge, the gap to the nearest leaf's edge, where the pixel sits on
// that leaf (x along it 0-1, y across it in leaf half-widths) and that
// leaf's half-width.
float stemGap;
float leafGap;
vec2 leafPoint;
float leafWidth;

// How large one pixel is and how soft the printed edge is, in frame
// half-heights. Set by main() before any plant is walked.
float pixel;
float softness;

// Measure one branch against the pixel and keep it if it is the nearest.
// The branch runs from `base` in `direction` for `reach`; `width` and
// `endWidth` are its half-thickness at each end; `leaf` is the length of the
// leaf it ends in, 0 for none.
void measureBranch(vec2 point, vec2 base, vec2 direction, float reach, float width, float endWidth, float leaf) {
  // The pixel as seen from the branch's base: how far along it and how far
  // to the side.
  vec2 fromBase = point - base;
  float along = dot(fromBase, direction);
  float aside = dot(fromBase, vec2(direction.y, -direction.x));

  // The nearest point on the branch's centre line, and the pixel's distance
  // from it.
  float onStem = clamp(along, 0.0, reach);
  float toStem = length(vec2(along - onStem, aside));
  // The branch tapers from one width to the other along its length, and is
  // never drawn thinner than a third of a pixel, so the finest twigs do not
  // break into dots.
  float taper = max(mix(width, endWidth, onStem / max(reach, 1e-5)), pixel * 0.35);
  // Keep the smallest gap to any stem's edge.
  stemGap = min(stemGap, toStem - taper);

  if (leaf > 0.0) {
    // The leaf starts halfway along the branch, which serves as its stalk,
    // and runs on past the branch's end. `across` runs 0 at the leaf's base
    // to 1 at its tip.
    float across = (along - reach * 0.5) / leaf;
    // Its half-width at its widest: a quarter of its length.
    float widest = leaf * 0.25;
    // The outline: zero at both ends, widest a third of the way along and
    // drawn out to a point at the tip.
    float inside = clamp(across, 0.0, 1.0);
    float outline = widest * pow(4.0 * inside * (1.0 - inside), 0.8) * (1.3 - 0.6 * inside);
    // The gap to the leaf's edge: sideways inside its length, and measured
    // from the nearer end beyond it.
    float beyond = max(max(-across, across - 1.0), 0.0) * leaf;
    float gap = max(abs(aside) - outline, beyond);
    if (gap < leafGap) {
      // The nearest leaf so far: remember where the pixel sits on it.
      leafGap = gap;
      leafPoint = vec2(inside, aside / widest);
      leafWidth = widest;
    }
  }
}

// Walk one whole plant and record its nearest stem and leaf. `root` is where
// it leaves the ground, `firstLength` the length of its trunk, `habit` how it
// branches, `lean` an angle added at every branch, and `plantSeed` its own
// random number.
void measurePlant(vec2 point, vec2 root, float firstLength, int habit, float lean, float plantSeed) {
  // How many generations to grow: the control, held to what this quality allows.
  int generations = min(uBotanicalGenerations, GENERATION_CAP);
  // The branching angle in radians.
  float spread = radians(uBotanicalAngle);

  // How long a shoot is compared with its parent. A forked plant splits into
  // two equal shoots. In the other habits the stem that carries on keeps
  // most of its length and the side shoots are shorter: shortest where they
  // come in pairs, so the plant stays open instead of filling in solid.
  float carryRatio = habit == 0 ? 0.0 : 0.5 * (uBotanicalTaper + 1.0) - 0.03;
  float sideRatio = uBotanicalTaper * (habit == 0 ? 1.0 : (habit == 1 ? 0.72 : 0.56));
  // The irregularity can lengthen or shorten a shoot by up to a quarter.
  float stretch = 1.0 + 0.25 * uBotanicalIrregularity;
  // How far a carrying stem of an alternate plant turns at each joint, which
  // gives the stem its zigzag.
  float zigzag = habit == 1 ? spread * 0.12 : 0.0;
  // The most a shoot's direction can stray from the rule, in radians: the
  // irregularity, the widest sway of the finest shoots, and the lean.
  float stray = 0.4 * spread * uBotanicalIrregularity + 0.18 * uBotanicalSway + 0.5 * abs(lean);

  // The first and last of the three possible shoots this habit uses: 0
  // carries the stem on, 1 and 2 are the side shoots. A forked plant has no
  // carrying stem and an alternate one has a single side shoot.
  int firstShoot = habit == 0 ? 1 : 0;
  int lastShoot = habit == 1 ? 1 : 2;

  // Work out, for a shoot with each number of generations still to come, a
  // circle that is sure to hold the shoot and all its offspring. The circle
  // sits on the shoot's own line: its centre is so far along it, and it is
  // so large, both in lengths of the shoot as the rule gives it. A shoot of the last generation is itself, up to `stretch` long, plus
  // its leaf, which starts halfway along it and is 0.9 of its parent's
  // length at full Leaf size.
  float leafShare = 0.9 * uBotanicalLeafSize / max(sideRatio, 0.05);
  float lastTop = max(stretch, 0.5 * stretch + leafShare);
  boundAt[1] = vec2(lastTop * 0.5, lastTop * 0.5 + 0.25 * leafShare);
  // The directions of a side shoot and a carrying stem, seen from a parent
  // that points straight up.
  vec2 sideDirection = vec2(sin(spread), cos(spread));
  vec2 carryDirection = vec2(sin(zigzag), cos(zigzag));
  for (int left = 2; left <= MAX_LEVELS; left++) {
    // The circles of this shoot's own shoots, placed at its tip. Each is
    // widened by how far straying could swing it and by how far the tip
    // itself can move when this shoot is stretched or shortened.
    vec2 smaller = boundAt[left - 1];
    float sideReach = sideRatio * smaller.x;
    vec2 sideCircle = vec2(0.0, 1.0) + sideDirection * sideReach;
    float sideSize = sideRatio * smaller.y + stray * sideReach + stretch - 1.0;
    float carryReach = carryRatio * smaller.x;
    vec2 carryCircle = vec2(0.0, 1.0) + carryDirection * carryReach;
    float carrySize = carryRatio * smaller.y + stray * carryReach + stretch - 1.0;
    // The highest and lowest those circles and the shoot itself reach
    // along its line; the new circle is centred between them.
    float top = max(stretch, max(sideCircle.y + sideSize, carryCircle.y + carrySize));
    float bottom = min(0.0, min(sideCircle.y - sideSize, carryCircle.y - carrySize));
    float center = 0.5 * (top + bottom);
    // Its radius is the farthest any of them reaches from that centre.
    float radius = max(center, stretch - center);
    radius = max(radius, distance(sideCircle, vec2(0.0, center)) + sideSize);
    radius = max(radius, distance(carryCircle, vec2(0.0, center)) + carrySize);
    boundAt[left] = vec2(center, radius);
  }

  // How far growth has got, in generations: each one extends in turn.
  float grown = uBotanicalGrowth * float(generations);

  // The trunk: level 0. It leans a little by its own random number.
  float trunkAngle = lean + (hash(vec2(plantSeed, 3.0)) - 0.5) * 0.25 * uBotanicalIrregularity;
  float trunkLength = firstLength * smoothstep(0.0, 1.0, clamp(grown, 0.0, 1.0));
  vec2 trunkDirection = vec2(sin(trunkAngle), cos(trunkAngle));
  // Its width, a little thinner while the plant is young.
  float trunkWidth = firstLength * TRUNK_WIDTH * mix(0.5, 1.0, uBotanicalGrowth);

  // Skip the whole plant if the pixel is outside the circle that holds all of it.
  vec2 plantBound = boundAt[generations] * firstLength;
  if (distance(point, root + trunkDirection * plantBound.x) - plantBound.y > softness || trunkLength <= 0.0) {
    return;
  }

  // Measure the trunk and put it in the walk's memory.
  measureBranch(point, root, trunkDirection, trunkLength, trunkWidth, trunkWidth * WIDTH_STEP, 0.0);
  placeAt[0] = vec4(root + trunkDirection * trunkLength, trunkAngle, firstLength);
  traitAt[0] = vec4(trunkWidth * WIDTH_STEP, plantSeed, 1.0, float(firstShoot));

  // The level the walk is on.
  int level = 0;
  for (int visit = 0; visit < VISIT_LIMIT; visit++) {
    // Read this level's branch out of the memory.
    vec4 place = placeAt[level];
    vec4 trait = traitAt[level];
    // All its shoots have been tried: step back down to its parent. Below
    // the trunk, the whole plant has been walked.
    if (trait.w > float(lastShoot)) {
      level--;
      if (level < 0) {
        break;
      }
      continue;
    }
    // If a stem already covers this pixel completely, nothing can change it.
    if (stemGap < -softness) {
      break;
    }

    // Take this branch's next shoot, and note that it has been taken.
    int shoot = int(trait.w);
    traitAt[level].w = trait.w + 1.0;
    // The branch's end, direction, rule length, width, random number and side.
    vec2 tip = place.xy;
    float parentAngle = place.z;
    float parentLength = place.w;
    float width = trait.x;
    float parentBranch = trait.y;
    float parentSide = trait.z;

    // The shoot's generation, how many generations it still has to come,
    // itself included, and how far it has grown: nothing until growth
    // reaches its generation, then extending smoothly.
    int childLevel = level + 1;
    int left = generations - childLevel;
    float extended = smoothstep(0.0, 1.0, clamp(grown - float(childLevel), 0.0, 1.0));
    if (extended <= 0.0) {
      continue;
    }

    // A first, cheap test before any random numbers are drawn: wherever the
    // shoot points, it and its offspring stay within its circle's far edge
    // of its base. Farther than that from the pixel, skip it.
    float ruleLength = parentLength * (shoot == 0 ? carryRatio : sideRatio);
    vec2 bound = boundAt[left] * ruleLength;
    if (distance(point, tip) - (bound.x + bound.y) > softness) {
      continue;
    }

    // The shoot's own random number, from its parent's and its place.
    float branch = hash(vec2(parentBranch, float(shoot) + 1.0));
    // Which side a single side shoot leaves on: it alternates with each
    // generation, mirrored on branches that themselves lean the other way.
    float alternate = parentSide * (mod(float(level), 2.0) < 0.5 ? 1.0 : -1.0);
    // The side this shoot leaves on: the first side shoot takes the
    // alternating side, the second the other, and a carrying stem keeps its
    // parent's.
    float side = shoot == 0 ? parentSide : (shoot == 1 ? alternate : -alternate);

    // The turn from its parent. A side shoot turns by the branching angle,
    // and a carrying stem zigzags slightly away from the side shoot beside it.
    float turn = shoot == 0 ? -alternate * zigzag : side * spread;
    // Stray from the rule by the shoot's random number.
    turn += (branch - 0.5) * 0.8 * spread * uBotanicalIrregularity;
    // Sway: each shoot rocks on its own beat, finer shoots a little more.
    turn += uBotanicalSway * 0.05 * (1.0 + 0.25 * float(childLevel)) * sin(uTime * (0.7 + 0.5 * branch) + branch * 40.0);
    // Lean toward the pointer, a little more at every generation.
    float angle = parentAngle + turn + lean * 0.5;
    vec2 direction = vec2(sin(angle), cos(angle));

    // The second, exact test: now the direction is known, place the circle
    // that holds the shoot and its offspring. Outside it, skip them all.
    if (distance(point, tip + direction * bound.x) - bound.y > softness) {
      continue;
    }

    // The length the shoot is drawn at: the rule's, stretched or shortened
    // by a second random number, times how far it has grown. The second
    // number is made from the later digits of the first, which is cheaper
    // than drawing a new one. Its own shoots still take their lengths from
    // the rule, so the strays do not add up.
    float reach = ruleLength * (1.0 + (fract(branch * 4096.0) - 0.5) * 0.5 * uBotanicalIrregularity) * extended;
    // Measure the shoot. The last generation ends in leaves.
    float leaf = left == 1 ? parentLength * 0.9 * uBotanicalLeafSize * extended : 0.0;
    measureBranch(point, tip, direction, reach, width, width * WIDTH_STEP, leaf);

    // A shoot of the last generation has no shoots of its own, and neither
    // does one whose whole offspring would be smaller than a pixel or two.
    // The walk stays where it is and goes on to the next shoot.
    if (left <= 1 || bound.y < pixel * SMALLEST_DETAIL) {
      continue;
    }
    // Otherwise step up onto the shoot and remember it.
    level = childLevel;
    placeAt[level] = vec4(tip + direction * reach, angle, ruleLength);
    traitAt[level] = vec4(width * WIDTH_STEP, branch, side, float(firstShoot));
  }
}

void main() {
  // Width divided by height, so the plants are not stretched.
  float aspect = uResolution.x / uResolution.y;
  // This pixel's position with the frame's height running -1 to 1 and the
  // centre at zero.
  vec2 point = (vUv * 2.0 - 1.0) * vec2(aspect, 1.0);
  // How large one pixel is in those units.
  pixel = 2.0 / uResolution.y;
  // How soft the printed edge is: a sun print is never knife sharp, and the
  // edge is never thinner than a pixel and a half, which also smooths it.
  softness = max(pixel * 1.5, 0.0022);

  // Nothing found yet.
  stemGap = 1e3;
  leafGap = 1e3;
  leafPoint = vec2(0.0);
  leafWidth = 1.0;

  // How far the plants lean toward the pointer, in radians at the trunk.
  float lean = (uMouse.x - 0.5) * uBotanicalPointer * 0.5;

  // How many plants, and how far apart their roots are. A narrow frame
  // brings them closer together.
  int specimens = clamp(uBotanicalSpecimens, 1, MAX_SPECIMENS);
  float spacing = min(1.05, aspect * 0.62) * uBotanicalScale;
  // One plant fills the sheet's height; several are each a little smaller.
  float plantHeight = (specimens == 1 ? 1.62 : 1.3) * uBotanicalScale * min(1.0, aspect * 1.3);

  for (int index = 0; index < MAX_SPECIMENS; index++) {
    // Stop at the number of plants asked for.
    if (index >= specimens) {
      break;
    }
    // Each plant has its own random number and takes the next habit in turn.
    float plantSeed = float(uBotanicalSeed) + float(index) * 31.0 + 0.5;
    int habit = (uBotanicalHabit + index) % 3;
    // Roots are spread evenly about the middle, near the bottom of the sheet.
    float offset = (float(index) - 0.5 * float(specimens - 1)) * spacing;
    vec2 root = vec2(offset, -0.86 * uBotanicalScale);
    // The plants beside the first are a little shorter, each by its own
    // amount, and a forked plant among several is smaller again, because
    // its crown spreads as wide as it is tall.
    float size = index == 0 ? 1.0 : mix(0.75, 0.95, hash(vec2(plantSeed, 5.0)));
    size *= specimens > 1 && habit == 0 ? 0.72 : 1.0;

    // Choose the trunk's length so the full plant is about the wanted
    // height: the height is the trunk times the sum of every generation's
    // share. A forked plant climbs by the cosine of its branching angle.
    float climb = habit == 0
      ? uBotanicalTaper * cos(radians(uBotanicalAngle) * 0.7)
      : 0.5 * (uBotanicalTaper + 1.0) - 0.03;
    float generations = float(min(uBotanicalGenerations, GENERATION_CAP));
    float shares = (1.0 - pow(climb, generations)) / max(1.0 - climb, 1e-3);

    // Bend the whole plant into a gentle arc, as a pressed stem lies: the
    // pixel is slid sideways by the square of its height above the root, so
    // the plant is measured as if it were straight. The arc's side and
    // depth come from the plant's random number, and the pointer adds to it.
    float arc = (hash(vec2(plantSeed, 9.0)) - 0.5) * 0.3 * uBotanicalIrregularity + lean * 0.4;
    float above = max(point.y - root.y, 0.0);
    vec2 straightened = vec2(point.x - arc * above * above, point.y);
    measurePlant(straightened, root, plantHeight * size / shares, habit, lean, plantSeed);
  }

  // How strongly the stems shielded this pixel: 1 under a stem, 0 away from it.
  float stemPrint = 1.0 - smoothstep(-softness, softness, stemGap);
  // The same for the nearest leaf.
  float leafPrint = 1.0 - smoothstep(-softness, softness, leafGap);

  // How wide a pixel is across the nearest leaf, in leaf half-widths. Veins
  // are drawn at least this wide and fade out once a pixel is a third of
  // the leaf, where they would only be noise.
  float veinPixel = pixel / leafWidth;
  float veinsShow = 1.0 - smoothstep(0.12, 0.35, veinPixel);
  // The midrib runs down the leaf's centre line...
  float midrib = 1.0 - smoothstep(0.03, 0.06 + veinPixel, abs(leafPoint.y));
  // ...and side veins slant forward from it, seven along the leaf.
  float ribs = abs(fract(leafPoint.x * 7.0 - abs(leafPoint.y) * 1.2) - 0.5);
  float sideVeins = (1.0 - smoothstep(0.04, 0.08 + veinPixel * 2.0, ribs)) * 0.45;
  // The leaf blade lets some sun through; its veins block more.
  float leafStrength = LEAF_STRENGTH + (1.0 - LEAF_STRENGTH) * max(midrib, sideVeins) * veinsShow;

  // How much of the sheet stayed unexposed here: the stronger of stem and leaf.
  float shielded = max(stemPrint, leafPrint * leafStrength);

  // The sheet's coating is never even. Two sizes of soft noise patches make
  // it a little denser here and thinner there...
  float wash = 0.65 * valueNoise(point * 1.4 + 4.0) + 0.35 * valueNoise(point * 4.3 + 9.0) - 0.5;
  // ...and the paper's own grain shows as a fine speckle, one random level
  // for each pixel and a half.
  float grain = hash(floor(gl_FragCoord.xy / 1.5)) - 0.5;
  // The exposed blue: brightest in the middle of the sheet, a little darker
  // toward its edges, mottled by the wash and the grain.
  float density = 1.0 + 0.3 * wash + 0.07 * grain - 0.22 * dot(vUv - 0.5, vUv - 0.5) * 4.0;
  vec3 field = toLinear(uBotanicalFieldColor) * max(density, 0.0);

  // The unexposed colour, with a little of the grain so it is not flat.
  vec3 specimen = toLinear(uBotanicalSpecimenColor) * (1.0 + 0.05 * grain);

  // Mix the two as amounts of light by how much the plant shielded the sheet.
  vec3 light = mix(field, specimen, shielded);

  // Convert to display values, break up banding in the blue, and write the
  // result, fully opaque.
  fragColor = vec4(dither(toDisplay(light), gl_FragCoord.xy), 1.0);
}
