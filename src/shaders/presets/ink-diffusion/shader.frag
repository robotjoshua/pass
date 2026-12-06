/**
 * @name Ink Diffusion
 * @what Drops of ink fall into still water, seen from the side. Each one
 *       sinks as a plume that rolls into a mushroom head, and the slow
 *       currents then pull it out into fine folded veils before it thins
 *       away.
 * @how  The picture is its own memory. Every frame, each pixel asks where
 *       the water now at that pixel was a moment ago, and takes the colour
 *       the last frame had there, so the ink is carried along by the flow.
 *       The flow is built from a stream function, a height map whose
 *       contour lines are the paths the water follows, which is why it
 *       never piles ink up or tears holes in it: slow noise gives the
 *       eddies and each drop adds a pair of counter-turning swirls that
 *       travel downward. New ink is laid in at each drop, and all of it
 *       fades slowly toward the colour of the water.
 * @interview Ink diffusion carries last frame's picture backward along a
 *            flow that is the curl of a stream function, so the flow has no
 *            sources or sinks and the ink folds into thin sheets the way
 *            real dye does.
 */

#include "noise.glsl"
#include "color.glsl"

// How many places ink is dropped from at once.
uniform int uInkDroppers; // @ui label="Droppers" group="Ink" min=1 max=6 default=3

// The seconds between one drop and the next from the same dropper.
uniform float uInkInterval; // @ui label="Interval" group="Ink" min=1 max=20 step=0.1 default=7

// How much ink is in each drop: low is a thin wash, high is nearly solid.
uniform float uInkAmount; // @ui label="Amount" group="Ink" min=0 max=2 step=0.01 default=0.8

// How wide a drop is when it enters the water, as a share of the frame's height.
uniform float uInkDropSize; // @ui label="Drop size" group="Ink" min=0.01 max=0.12 step=0.001 default=0.04

// How long ink stays before it has thinned away, in seconds.
uniform float uInkLifetime; // @ui label="Lifetime" group="Ink" min=2 max=120 step=1 default=30

// Picks different places and moments for the drops, and different currents.
uniform int uInkSeed; // @ui label="Seed" group="Ink" min=0 max=999 default=11

// How fast everything happens. 0 freezes the water.
uniform float uInkSpeed; // @ui label="Speed" group="Flow" min=0 max=3 step=0.01 default=1

// How hard each drop drives downward, which is how far it travels and how
// strongly its head rolls up.
uniform float uInkPlume; // @ui label="Plume" group="Flow" min=0 max=1 step=0.01 default=0.45

// How fast all the water drifts downward, carrying old ink out of the frame.
uniform float uInkSink; // @ui label="Sink" group="Flow" min=0 max=0.2 step=0.001 default=0.012

// How strong the slow currents are that stretch and fold the ink.
uniform float uInkTurbulence; // @ui label="Turbulence" group="Flow" min=0 max=1 step=0.01 default=0.3

// How large those currents are, as a share of the frame's height.
uniform float uInkEddySize; // @ui label="Eddy size" group="Flow" min=0.08 max=1 step=0.01 default=0.35

// How much the ink spreads into the water around it as it travels.
uniform float uInkSoftness; // @ui label="Softness" group="Flow" min=0 max=1 step=0.01 default=0.06

// How much ink the pointer trails through the water. 0 ignores it.
uniform float uInkPointer; // @ui label="Pointer" group="Flow" min=0 max=1 step=0.01 default=0.5

// The two inks. Each drop is one or the other.
uniform vec3 uInkColorA; // @ui label="First ink" group="Colour" default=#16233f
uniform vec3 uInkColorB; // @ui label="Second ink" group="Colour" default=#16233f

// The colour of the water and whatever is behind it.
uniform vec3 uInkPaperColor; // @ui label="Water" group="Colour" default=#f3f0e8

// Off: the ink absorbs light, as on paper. On: the ink gives off light, for
// a dye that glows in dark water.
uniform bool uInkLuminous; // @ui label="Luminous" group="Colour" default=false

// The most droppers there can be, which sizes the lists below.
const int MAX_DROPPERS = 6;

// Where each dropper's current drop is: x and y in frame heights, and the
// radius of its swirls. Filled in once per pixel, at the start of main.
vec3 dropPlace[MAX_DROPPERS];

// How hard each drop is driving downward at this moment, in frame heights
// a second.
float dropPush[MAX_DROPPERS];

// How much ink each drop is letting go of at this moment, 0 to 1.
float dropFlow[MAX_DROPPERS];

// Which of the two inks each drop is: 0 the first, 1 the second.
float dropInk[MAX_DROPPERS];

// How far apart the two points are that a slope of the stream function is
// measured between, in frame heights. Small against the smallest eddy.
const float SLOPE_REACH = 0.003;

// Work out where every drop is and what it is doing at a time.
void placeDrops(float time, float aspect) {
  for (int index = 0; index < MAX_DROPPERS; index++) {
    // A number that is different for every dropper and every seed.
    float dropper = float(index) * 7.0 + float(uInkSeed) * 31.0;

    // Count this dropper's drops. Each dropper starts part of the way
    // through its interval, so they do not all let go together, except the
    // first, which lets go a moment after the start so a restart is never
    // an empty tank.
    float phase = index == 0 ? 1.0 - 0.3 / uInkInterval : hash(vec2(dropper, 3.0));
    float count = time / uInkInterval + phase;
    // Which drop this is, and how many seconds ago it was let go.
    float number = floor(count);
    float age = (count - number) * uInkInterval;

    // Each drop enters somewhere new across the width, clear of the sides,
    // and near the top of the frame.
    float across = mix(0.1, 0.9, hash(vec2(dropper, number))) * aspect;
    float top = mix(0.86, 0.97, hash(vec2(number, dropper + 5.0)));

    // A drop's push dies away as it mixes with still water. It is nearly
    // spent by the time the next drop comes, so the swirls do not jump.
    float lifetime = uInkInterval * 0.42;
    float push = uInkPlume * exp(-age / lifetime);
    // A pair of swirls carries itself along at about half the speed of
    // the water between them. Adding that speed up over the drop's age
    // gives how far it has sunk.
    float sunk = 0.5 * uInkPlume * lifetime * (1.0 - exp(-age / lifetime));

    // The swirls start a little wider than the drop and widen as the plume
    // draws in the water around it.
    float radius = uInkDropSize * (1.7 + 0.35 * age);

    // The ink runs out of the dropper over the first half second or so,
    // easing in and out so the head of the plume is rounded.
    float flow = smoothstep(0.0, 0.08, age) * (1.0 - smoothstep(0.35, 0.7, age));

    // Store it all for the stream function and the inking to read.
    dropPlace[index] = vec3(across, top - sunk, radius);
    dropPush[index] = push;
    dropFlow[index] = flow;
    dropInk[index] = step(0.5, hash(vec2(dropper + 11.0, number)));
  }
}

// The stream function: a height map of the flow. Water runs along its
// contour lines, faster where they are closer together.
float streamFunction(vec2 point, float time) {
  // The slow currents: smooth noise, read at the eddy size and drifting
  // with time so the currents themselves keep changing. The noise lives on
  // a square grid, and turning it (by the 37 degrees of LAYER_TURN) keeps
  // that grid from lining up with the frame.
  vec2 eddyPoint = LAYER_TURN * point / uInkEddySize + float(uInkSeed) * 3.7;
  float eddies = valueNoise(eddyPoint + vec2(0.0, time * 0.11));
  // A second set, turned again and a little finer, so the swirls do not
  // sit in the rows and columns of one grid.
  eddies += 0.7 * valueNoise(LAYER_TURN * eddyPoint * 1.4 + vec2(time * 0.09, 23.0));
#if PASS_QUALITY == 1
  // High: a third, finer set at lower strength, which folds the ink into
  // thinner sheets.
  eddies += 0.4 * valueNoise(LAYER_TURN * LAYER_TURN * eddyPoint * 2.6 + vec2(time * 0.17, 40.0));
#endif
  // Scaled by the eddy size so that a larger eddy is not also a faster one.
  float stream = eddies * uInkTurbulence * 0.3 * uInkEddySize;

  // Each drop adds two swirls turning opposite ways, side by side: a hill
  // on one side of the drop and a hollow on the other. Between them the
  // water is driven straight down, and it returns upward round the outside.
  for (int index = 0; index < uInkDroppers; index++) {
    // Measure from the drop.
    vec2 fromDrop = point - dropPlace[index].xy;
    float radius = dropPlace[index].z;
    // The sideways distance makes the hill and the hollow, and the bell
    // curve fades them out beyond the swirls' radius.
    stream += dropPush[index] * fromDrop.x * exp(-dot(fromDrop, fromDrop) / (radius * radius));
  }
  return stream;
}

void main() {
  // Width divided by height, so distances are the same in both directions.
  float aspect = uResolution.x / uResolution.y;
  // This pixel's place in frame heights: 0 to the aspect across, 0 to 1 up.
  vec2 point = vec2(vUv.x * aspect, vUv.y);

  // The time the water runs on, and how much of it passed in this frame.
  float time = uTime * uInkSpeed;
  float elapsed = uDelta * uInkSpeed;

  // Find every drop for this moment.
  placeDrops(time, aspect);

  // The flow here is the stream function's slope, turned a quarter turn:
  // water moves along the contour lines, not down the slope. Measure the
  // slope from a point either side in each direction.
  float streamRight = streamFunction(point + vec2(SLOPE_REACH, 0.0), time);
  float streamLeft = streamFunction(point - vec2(SLOPE_REACH, 0.0), time);
  float streamUp = streamFunction(point + vec2(0.0, SLOPE_REACH), time);
  float streamDown = streamFunction(point - vec2(0.0, SLOPE_REACH), time);
  vec2 flow = vec2(streamUp - streamDown, streamLeft - streamRight) / (2.0 * SLOPE_REACH);
  // All the water also sinks slowly.
  flow.y -= uInkSink;

  // Where the water at this pixel was one frame ago.
  vec2 cameFrom = point - flow * elapsed;
  // The same place as a position in the picture, 0 to 1.
  vec2 cameFromUv = vec2(cameFrom.x / aspect, cameFrom.y);

  // The water's own colour, as an amount of light.
  vec3 water = toLinear(uInkPaperColor);

  // Last frame's picture at that place.
  vec4 history = texture(uFeedback, cameFromUv);
#if PASS_QUALITY == 1
  // High: blend in four neighbours a pixel and a half away, which lets the
  // ink spread into the water. The Softness control sets how much, counted
  // per sixtieth of a second so it is the same at any frame rate.
  vec2 spread = 1.5 / uResolution;
  vec4 around = texture(uFeedback, cameFromUv + spread) + texture(uFeedback, cameFromUv - spread);
  around += texture(uFeedback, cameFromUv + spread * vec2(1.0, -1.0));
  around += texture(uFeedback, cameFromUv + spread * vec2(-1.0, 1.0));
  history = mix(history, around * 0.25, 1.0 - pow(1.0 - 0.1 * uInkSoftness, uDelta * 60.0));
#endif

  // Whether that place is inside the frame. Outside it there is only
  // clean water, flowing in.
  vec2 inside = step(vec2(0.0), cameFromUv) * step(cameFromUv, vec2(1.0));
  // PASS starts the memory empty, with an alpha of 0, and this shader
  // always writes 1. So a low alpha means there is no picture there yet.
  float known = inside.x * inside.y * step(0.5, history.a);

  // The picture so far, as light: what was carried here, or clean water.
  vec3 light = mix(water, toLinear(history.rgb), known);

  // The ink thins away: a share of the way back to clean water each frame,
  // chosen so that about a third is left after the Lifetime.
  light = mix(water, light, exp(-elapsed / uInkLifetime));

  // Lay in new ink at each drop that is still running.
  for (int index = 0; index < uInkDroppers; index++) {
    // How far this pixel is from the drop, in drop sizes.
    vec2 fromDrop = (point - dropPlace[index].xy) / uInkDropSize;
    // A soft round blob, strongest at the centre. 16 a second at the
    // centre is enough for a full Amount to come out nearly solid.
    float laid = exp(-dot(fromDrop, fromDrop)) * dropFlow[index] * uInkAmount * 16.0 * elapsed;
    // This drop's ink, as light. Never quite black, since a power of zero
    // would turn the thinnest wash solid.
    vec3 ink = max(toLinear(mix(uInkColorA, uInkColorB, dropInk[index])), 0.012);
    if (uInkLuminous) {
      // Glowing dye adds its light, less as the water nears full
      // brightness, so it can never pass white.
      light += ink * laid * 4.0 * (1.0 - min(light, 1.0));
    } else {
      // Ink absorbs light. Twice as much ink lets through the square of
      // what one layer does, so the colour is raised to the power of the
      // amount: thin ink is a pale tint and thick ink is deep and dark.
      light *= pow(ink, vec3(laid));
    }
  }

  // The pointer trails the first ink, once it has left the exact centre of
  // the frame, which is where PASS reports it before it has ever moved.
  vec2 fromCentre = uMouse - 0.5;
  if (uInkPointer > 0.0 && dot(fromCentre, fromCentre) > 0.000004) {
    // How far this pixel is from the pointer, in drop sizes.
    vec2 fromPointer = (point - vec2(uMouse.x * aspect, uMouse.y)) / (uInkDropSize * 0.6);
    // A smaller blob than a drop, laid in for as long as the pointer stays.
    float laid = exp(-dot(fromPointer, fromPointer)) * uInkPointer * uInkAmount * 10.0 * elapsed;
    vec3 ink = max(toLinear(uInkColorA), 0.012);
    if (uInkLuminous) {
      light += ink * laid * 4.0 * (1.0 - min(light, 1.0));
    } else {
      light *= pow(ink, vec3(laid));
    }
  }

  // Write the picture as a display colour, with an alpha of 1 to mark it
  // as known. PASS hands this back as uFeedback on the next frame.
  fragColor = vec4(toDisplay(light), 1.0);
}
