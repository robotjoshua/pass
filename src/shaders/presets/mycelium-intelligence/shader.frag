/**
 * @name Mycelium Intelligence
 * @what A slime mould forages across the picture. Thousands of tiny agents
 *       wander, follow each other's trails and settle into a transport
 *       network of pale veins that links the bright places of the picture,
 *       which it treats as food, and lets the dark places go.
 * @how  A lattice version of Jeff Jones's Physarum model. Each cell of the
 *       state holds at most one agent, with its heading and its place inside
 *       the cell, and two chemicals: the trail the agents lay and the scent
 *       of food, which the picture's brightness (and a Nutrients field)
 *       gives off. Steps alternate. On a sensing step each agent smells three
 *       points ahead and turns toward the strongest, and both chemicals
 *       spread and fade. On a moving step each agent steps forward; a cell
 *       can only be entered while empty, so every empty cell gathers the
 *       agents that want to enter it and takes the one with the highest
 *       random priority, and the losers turn away, as in Jones's model.
 *       Agents starve slowly away from food and new ones sprout on it. The
 *       simplifications: one agent per cell, positions kept to 1/32 of a
 *       cell, and a smooth trail sampled between cells.
 * @interview Mycelium Intelligence is Jones's Physarum model run as a lattice
 *            automaton: each agent smells its trail at three points ahead and
 *            turns toward the strongest, every empty cell pulls in one of the
 *            agents heading for it by a random priority, and bright pixels
 *            act as food, so the agents' trails reinforce into veins that
 *            join the picture's highlights.
 * @simulate 4 0.5
 * @outputs Image, Density
 */

#include "noise.glsl"
#include "color.glsl"

// How far to each side of straight ahead the two side sensors point, in
// degrees. Narrow angles make long straight veins, wide ones a tight mesh.
uniform float uMyceliumSensorAngle; // @ui label="Sensor angle" group="Agents" min=5 max=90 step=0.5 default=30

// How far ahead the agents smell, as a share of the frame's height. This
// sets the size of the network's loops.
uniform float uMyceliumSensorDistance; // @ui label="Sensor distance" group="Agents" min=0.004 max=0.06 step=0.001 default=0.016

// How far an agent turns when one side smells stronger, in degrees.
uniform float uMyceliumTurnAngle; // @ui label="Turn angle" group="Agents" min=5 max=90 step=0.5 default=30

// How fast the agents crawl, in frame heights a second.
uniform float uMyceliumSpeed; // @ui label="Speed" group="Agents" min=0.01 max=0.3 step=0.005 default=0.1

// How many agents there are: the share of cells that hold one at the
// start, and how readily new ones sprout on food.
uniform float uMyceliumPopulation; // @ui label="Population" group="Agents" min=0.02 max=0.4 step=0.01 default=0.1

// How long an agent lasts away from food, in seconds. On food it lasts
// several times longer.
uniform float uMyceliumLifespan; // @ui label="Lifespan" group="Agents" min=1 max=30 step=0.5 default=6

// Picks a different scatter of agents at the start.
uniform int uMyceliumSeed; // @ui label="Seed" group="Agents" min=0 max=999 default=7

// How much trail an agent lays each time it moves.
uniform float uMyceliumDeposit; // @ui label="Deposit" group="Trail" min=0.05 max=1 step=0.01 default=0.4

// How long a trail lasts once nothing walks it, in seconds.
uniform float uMyceliumTrailLife; // @ui label="Trail life" group="Trail" min=0.1 max=4 step=0.05 default=0.8

// How fast the trail spreads sideways, which softens and widens the veins.
uniform float uMyceliumSpread; // @ui label="Spread" group="Trail" min=0 max=1 step=0.01 default=0.15

// How strongly the agents are drawn to the scent of food against their own
// trails. 0 makes the network ignore the picture.
uniform float uMyceliumFood; // @ui label="Food pull" group="Food" min=0 max=1 step=0.01 default=0.5

// How bright a part of the picture must be before it counts as food.
uniform float uMyceliumFoodThreshold; // @ui label="Threshold" group="Food" min=0 max=0.95 step=0.01 default=0.45

// How much food the pointer drops where it is, once it has moved. 0
// ignores the pointer.
uniform float uMyceliumPointer; // @ui label="Pointer" group="Food" min=0 max=1 step=0.01 default=0.5

// Food handed on by another system, for instance what a grazing layer left.
// Unwired it reads 0, which adds no food.
uniform sampler2D uMyceliumNutrients; // @ui label="Nutrients" field="nutrients"

// The colour of the veins.
uniform vec3 uMyceliumVeinColor; // @ui label="Veins" group="Colour" default=#e9e2d0

// The colour of the ground the mould grows on.
uniform vec3 uMyceliumGroundColor; // @ui label="Ground" group="Colour" default=#15130f

// How bold the veins are drawn: low shows only the main routes.
uniform float uMyceliumWeight; // @ui label="Vein weight" group="Colour" min=0.1 max=4 step=0.01 default=1

// How much of the picture shows through the ground.
uniform float uMyceliumPicture; // @ui label="Picture" group="Colour" min=0 max=1 step=0.01 default=0.15

// A full turn in radians, for turning headings (kept in turns) into angles.
const float TAU = 6.28318530718;

// An agent's place inside its cell is kept to 1/32 of a cell each way, so
// both parts fit exactly in one half-float channel (32 x 32 = 1024 codes,
// and half floats hold every whole number up to 2048 exactly).
const float OFFSET_STEPS = 32.0;

// The most trail a cell can hold. Far above what a busy vein reaches, it
// only stops a runaway value.
const float TRAIL_LIMIT = 8.0;

// How long the scent of food lingers once it has spread from its source,
// in seconds. Long enough to reach a little beyond the food.
const float SCENT_LIFE = 1.5;

// Sensing and moving steps alternate, so one of each takes two steps'
// time (uDelta is one step's length: 4 steps a sixtieth of a second gives
// 120 sensing and 120 moving steps a second).
const float STEPS_PER_PAIR = 2.0;

// The state's size in cells, read once at the start of main.
ivec2 stateSize;

// State, one texture (RGBA16F, the state's size):
//   r  trail laid by the agents, 0 to TRAIL_LIMIT
//   g  scent of food, 0 to 1
//   b  the agent's heading in turns, 0 to 1, or -1 where the cell is empty
//   a  the agent's place inside the cell, a whole number 0 to 1023
//
// Steps: 0 seeds the state; odd steps sense (turn, spread, fade); even
// steps move (gather, lay trail, sprout and starve).

// How much food there is at a place: the bright parts of the picture, any
// Nutrients wired in, and a crumb under the pointer once it has moved.
float foodAt(vec2 uv) {
  // Perceived brightness of the picture here.
  float brightness = luminance(texture(uInput, uv).rgb);
  // Food starts at the threshold and is full 0.35 brighter, so a highlight
  // is a rich source and a mid tone a poor one.
  float food = clamp((brightness - uMyceliumFoodThreshold) / 0.35, 0.0, 1.0);
  // Ease both ends so the edge of a food patch is soft.
  food = food * food * (3.0 - 2.0 * food);
  // Nutrients from another layer count as food too.
  food = max(food, texture(uMyceliumNutrients, uv).r);
  // The pointer rests at the centre until it is used, so it only drops food
  // once it has moved away from there (a millimetre of tolerance).
  vec2 fromCentre = uMouse - 0.5;
  float moved = step(0.000004, dot(fromCentre, fromCentre));
  // Distance to the pointer in units of 0.03 frame heights, with the width
  // corrected so the crumb is round.
  vec2 away = (uv - uMouse) * vec2(uResolution.x / max(uResolution.y, 1.0), 1.0) / 0.03;
  // A soft round crumb of food under the pointer.
  return max(food, uMyceliumPointer * moved * exp(-dot(away, away)));
}

// Whether a cell lies inside the state. Agents never step out of it.
bool inside(ivec2 cell) {
  return all(greaterThanEqual(cell, ivec2(0))) && all(lessThan(cell, stateSize));
}

// A random number 0-1 for this cell and this step; `salt` gives each use
// its own number. Whole-number hashing, so it never repeats with time.
float randomAt(ivec2 cell, uint salt) {
  // Mix the cell's two coordinates with the step number and the salt.
  uint mixed = scramble((uint(cell.x) + 4096u * uint(cell.y)) ^ scramble(uint(uStep) * 8u + salt));
  // Scale the 32-bit result into 0-1.
  return float(mixed) / 4294967295.0;
}

// The priority of the agent in a cell when two want the same empty cell.
// Both the cell being entered and the cell being left work it out from the
// same numbers, so they always agree on the winner.
uint priorityOf(ivec2 cell) {
  return scramble((uint(cell.x) + 4096u * uint(cell.y)) ^ scramble(uint(uStep) * 8u));
}

// Write a place inside a cell (-0.5 to 0.5 each way) as one whole number.
float packOffset(vec2 offset) {
  // Which of the 32 slots it falls in, each way.
  vec2 slots = clamp(floor((offset + 0.5) * OFFSET_STEPS), 0.0, OFFSET_STEPS - 1.0);
  // Row by row: x plus 32 times y.
  return slots.x + slots.y * OFFSET_STEPS;
}

// Read a place inside a cell back from its whole number.
vec2 unpackOffset(float packed) {
  // Round to the whole number it holds; the clamp guards a stray value.
  float code = clamp(floor(packed + 0.5), 0.0, OFFSET_STEPS * OFFSET_STEPS - 1.0);
  // Split it into its two slots.
  vec2 slots = vec2(mod(code, OFFSET_STEPS), floor(code / OFFSET_STEPS));
  // The middle of each slot, back in -0.5 to 0.5.
  return (slots + 0.5) / OFFSET_STEPS - 0.5;
}

// How far an agent moves in one moving step, in cells. The speed is in
// frame heights a second, so it is turned into cells by the state's height
// and into one step by the step's length. Kept under a cell, so an agent
// only ever moves into a neighbour.
float stepLength() {
  return min(uMyceliumSpeed * float(stateSize.y) * STEPS_PER_PAIR * uDelta, 0.95);
}

// Where an agent wants to be after its next move, relative to its own
// cell's centre, from its heading and its place in the cell.
vec2 intendedPlace(vec4 cellState) {
  // The heading is kept in turns; as an angle in radians.
  float angle = cellState.b * TAU;
  // Its place now, plus one step along the heading.
  return unpackOffset(cellState.a) + stepLength() * vec2(cos(angle), sin(angle));
}

// The cell a place relative to a cell's centre falls in.
ivec2 cellOf(ivec2 cell, vec2 place) {
  return cell + ivec2(floor(place + 0.5));
}

// Of the agents around an empty cell that want to step into it, the one
// with the highest priority, or (-1, -1) if none does. Each neighbour is
// read whole, so its wish is worked out exactly as it works it out itself.
ivec2 winnerFor(ivec2 target) {
  // No winner yet.
  ivec2 winner = ivec2(-1);
  uint best = 0u;
  // Look at the eight neighbours (the cell itself is skipped below).
  for (int dy = -1; dy <= 1; dy++) {
    for (int dx = -1; dx <= 1; dx++) {
      // The neighbour, and the same cell kept inside the state for reading.
      ivec2 source = target + ivec2(dx, dy);
      ivec2 safe = clamp(source, ivec2(0), stateSize - 1);
      vec4 there = texelFetch(uState, safe, 0);
      // It claims this cell if it holds an agent, really is a neighbour
      // (not a clamped copy, not the cell itself) and its next place falls
      // here.
      bool claims = there.b > -0.5 && safe == source && source != target &&
        cellOf(source, intendedPlace(there)) == target;
      // Its priority this step.
      uint priority = priorityOf(source);
      // Keep the strongest claim.
      if (claims && (winner.x < 0 || priority > best)) {
        best = priority;
        winner = source;
      }
    }
  }
  return winner;
}

// What an agent smells at one sensor: the trail, plus the scent of food
// weighted by the Food pull. Read between cells, so the smell is smooth.
float sensorReading(vec2 position, float angle, float reach) {
  // The sensor's place, in cells.
  vec2 sensor = position + reach * vec2(cos(angle), sin(angle));
  // Trail and scent there; the edges clamp, so the border smells like the
  // cells beside it.
  vec2 there = texture(uState, sensor / vec2(stateSize)).rg;
  // Food counts up to four times a trail, so a strong pull overrides the
  // network's own routes.
  return there.r + there.g * uMyceliumFood * 4.0;
}

// A sensing step: the trail and the scent spread and fade, and every
// agent turns toward what it smells.
vec4 senseStep(ivec2 cell, vec4 here) {
  // Add up trail and scent over the 3 x 3 block around this cell.
  vec2 total = vec2(0.0);
  for (int dy = -1; dy <= 1; dy++) {
    for (int dx = -1; dx <= 1; dx++) {
      total += texelFetch(uState, clamp(cell + ivec2(dx, dy), ivec2(0), stateSize - 1), 0).rg;
    }
  }
  // The time one pair of steps stands for, in seconds.
  float pairTime = STEPS_PER_PAIR * uDelta;
  // How far the trail moves toward its neighbours' average. The spread is
  // a diffusion in frame heights squared a second (Spread x 0.0003), so it
  // is turned into cells by the state's height squared; capped at a full
  // blend, which is the most a 3 x 3 average can do in one step.
  float spreadShare = clamp(uMyceliumSpread * 3e-4 * float(stateSize.y * stateSize.y) * pairTime, 0.0, 1.0);
  // Spread the trail.
  float trail = mix(here.r, total.x / 9.0, spreadShare);
  // Fade it: about a third is left after the Trail life.
  trail = clamp(trail * exp(-pairTime / uMyceliumTrailLife), 0.0, TRAIL_LIMIT);
  // The scent spreads almost fully each step and fades more slowly, so it
  // reaches a little way out from the food...
  float scent = mix(here.g, total.y / 9.0, 0.9) * exp(-pairTime / SCENT_LIFE);
  // ...and the food keeps it topped up where it lies.
  scent = clamp(max(scent, foodAt(vUv)), 0.0, 1.0);

  // The heading, unchanged for an empty cell.
  float heading = here.b;
  if (heading > -0.5) {
    // The agent's exact position, in cells.
    vec2 position = vec2(cell) + 0.5 + unpackOffset(here.a);
    // Its heading as an angle.
    float angle = heading * TAU;
    // The sensors' angle to each side and their reach in cells.
    float sensorAngle = radians(uMyceliumSensorAngle);
    float reach = uMyceliumSensorDistance * float(stateSize.y);
    // Smell ahead, to the left and to the right.
    float front = sensorReading(position, angle, reach);
    float left = sensorReading(position, angle + sensorAngle, reach);
    float right = sensorReading(position, angle - sensorAngle, reach);
    // How far one turn is, in turns.
    float turn = uMyceliumTurnAngle / 360.0;
    // Jones's rule. Straight ahead strongest: keep going. Straight ahead
    // weakest: turn left or right at random. Otherwise turn toward the
    // stronger side.
    float change = 0.0;
    if (front < left && front < right) {
      change = randomAt(cell, 1u) < 0.5 ? turn : -turn;
    } else if (front <= left || front <= right) {
      change = left > right ? turn : (right > left ? -turn : 0.0);
    }
    // Turn, keeping the heading within one turn.
    heading = fract(heading + change);
  }
  // The agent keeps its place; it moves on the next step.
  return vec4(trail, scent, heading, here.a);
}

// A moving step: agents step forward by gathering, lay trail, starve away
// from food and sprout on it.
vec4 moveStep(ivec2 cell, vec4 here) {
  // The time one pair of steps stands for, in seconds.
  float pairTime = STEPS_PER_PAIR * uDelta;
  // How much food is here, through its scent.
  float food = min(here.g, 1.0);
  // What this cell becomes if it ends up empty: chemicals kept, no agent.
  vec4 empty = vec4(here.rg, -1.0, 0.0);

  if (here.b > -0.5) {
    // This cell holds an agent: where does it want to go?
    vec2 intended = intendedPlace(here);
    ivec2 target = cellOf(cell, intended);
    // Whether that is another cell.
    bool moving = target != cell;
    // It leaves if that cell is inside, empty, and picks this agent among
    // all that want it. The target runs the same test, so the agent is
    // never lost or copied.
    bool leaves = moving && inside(target) && texelFetch(uState, target, 0).b < -0.5 &&
      winnerFor(target) == cell;
    if (leaves) {
      return empty;
    }
    // An agent that stays may starve: away from food it lasts about its
    // Lifespan, on rich food about three times longer.
    float starveChance = pairTime / uMyceliumLifespan * (1.0 - 0.7 * food);
    if (randomAt(cell, 2u) < starveChance) {
      return empty;
    }
    if (moving) {
      // It was blocked: it stays put, lays nothing and faces a random new
      // way, as in Jones's model.
      return vec4(here.rg, randomAt(cell, 3u), here.a);
    }
    // It moved within its own cell: lay trail and keep the new place.
    return vec4(min(here.r + uMyceliumDeposit, TRAIL_LIMIT), here.g, here.b, packOffset(intended));
  }

  // This cell is empty: take in the strongest agent that wants to enter.
  ivec2 winner = winnerFor(cell);
  if (winner.x >= 0) {
    // The arriving agent.
    vec4 from = texelFetch(uState, winner, 0);
    // Its new place, now measured from this cell's centre.
    vec2 offset = intendedPlace(from) - vec2(cell - winner);
    // It lays trail where it lands and keeps its heading.
    return vec4(min(here.r + uMyceliumDeposit, TRAIL_LIMIT), here.g, from.b, packOffset(offset));
  }
  // Nobody came: on food, a new agent may sprout, more readily on richer
  // food and with a larger Population.
  float sproutChance = pairTime / uMyceliumLifespan * food * uMyceliumPopulation * 1.2;
  if (randomAt(cell, 4u) < sproutChance) {
    // A random heading and a random place in the cell.
    return vec4(here.rg, randomAt(cell, 7u), packOffset(vec2(randomAt(cell, 5u), randomAt(cell, 6u)) - 0.5));
  }
  return empty;
}

// The starting state: spores scattered over the ground, thickest on food,
// with no trail yet.
vec4 startingState(ivec2 cell) {
  // A number for this cell and seed.
  vec2 seed = vec2(cell) + float(uMyceliumSeed) * 17.31;
  // The food here, which also seeds the scent.
  float food = foodAt(vUv);
  // Spores are most likely on food, and still scattered elsewhere.
  bool agent = hash(seed) < uMyceliumPopulation * (0.3 + 1.5 * food);
  // A random heading for a spore, -1 for an empty cell.
  float heading = agent ? hash(seed + 41.7) : -1.0;
  // A random place in the cell.
  vec2 offset = vec2(hash(seed + 3.1), hash(seed + 9.4)) - 0.5;
  return vec4(0.0, food, heading, packOffset(offset));
}

// The picture: the trail drawn as veins over the ground, or the trail
// itself as the Density field.
vec4 picture() {
  // The latest state, blended between cells so the veins are smooth.
  vec4 state = texture(uState, vUv);
  if (uOutput == 1) {
    // Density: how much trail is here. A busy vein reads about 1.
    return vec4(state.r * 0.3, 0.0, 0.0, 1.0);
  }
  // How strongly a vein shows: rises quickly with the trail and eases
  // toward full, so the main routes are solid and faint trails are hazy.
  float vein = 1.0 - exp(-state.r * uMyceliumWeight * 0.3);
  // The picture, as light, for showing through the ground.
  vec3 shown = toLinear(texture(uInput, vUv).rgb);
  // The ground: its own colour, lit faintly by the picture.
  vec3 ground = toLinear(uMyceliumGroundColor) + shown * uMyceliumPicture * 0.5;
  // Veins over the ground, mixed as light.
  vec3 light = mix(ground, toLinear(uMyceliumVeinColor), vein);
  // Back to display values, dithered so the soft halos do not band.
  return vec4(dither(toDisplay(light), floor(gl_FragCoord.xy)), 1.0);
}

void main() {
  // The state's size, which is not the frame's (see @simulate).
  stateSize = textureSize(uState, 0);
  // The cell this draw writes, during a step.
  ivec2 cell = ivec2(gl_FragCoord.xy);
  if (uStep == 0) {
    // Step 0: scatter the spores.
    fragColor = startingState(cell);
    return;
  }
  if (uStep > 0) {
    // A step: odd steps sense, even steps move.
    vec4 here = texelFetch(uState, cell, 0);
    fragColor = (uStep % 2 == 1) ? senseStep(cell, here) : moveStep(cell, here);
    return;
  }
  // The picture draw.
  fragColor = picture();
}
