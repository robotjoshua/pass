/**
 * @name Wet Slate
 * @what Makes a dark slate surface with fine grain, faint layers and thin
 *       pale mineral veins, with a thin film of water drifting slowly across
 *       it that darkens the stone and catches soft highlights.
 * @how  Fractal noise stretched sideways gives the slate its layered tones,
 *       and a thin line where a second, bent noise passes its middle value
 *       draws the veins. Two fine noises add the grain. A slow-moving noise
 *       picks where the water lies, and gently bent waves ripple its surface;
 *       the height is read three times close together to find which way the
 *       surface tilts. That tilt is lit by a fixed soft light, so highlights
 *       gather on ripple crests and at the edges of the film.
 * @interview Wet slate is layered fractal noise for the stone plus a drifting
 *            height field for the water, whose slope, found by comparing
 *            nearby heights, is lit like a shiny surface so the highlights
 *            slide along as the film moves.
 */
// Written with Claude from: "Wet slate: a dark stone surface with fine grain and faint mineral veins, with a thin film of water drifting slowly across it that catches soft highlights. Controls for wetness, stone scale and flow speed."

#include "color.glsl"
#include "noise.glsl"

// How much of the stone the water covers. 0 is bone dry, 1 is soaked.
uniform float uWetness; // @ui label="Wetness" group="Water" min=0 max=1 step=0.01 default=0.55

// How fast the water film drifts across the stone. 0 holds it still.
uniform float uFlowSpeed; // @ui label="Flow speed" group="Water" min=0 max=1 step=0.01 default=0.15

// How bright the reflections on the water are.
uniform float uHighlightStrength; // @ui label="Highlights" group="Water" min=0 max=1 step=0.01 default=0.5

// How large the stone's features are. Higher packs more layers and veins in.
uniform float uStoneScale; // @ui label="Scale" group="Stone" min=0.5 max=8 step=0.1 default=2

// The colour of the dry stone: a dark blue-grey, like roofing slate.
uniform vec3 uStoneColor; // @ui label="Colour" group="Stone" default=#3a3f44

// How visible the pale mineral veins are. 0 hides them.
uniform float uVeinAmount; // @ui label="Veins" group="Stone" min=0 max=1 step=0.01 default=0.4

// The colour of the veins: a pale, slightly warm grey, like quartz or calcite.
const vec3 VEIN_COLOR = vec3(0.62, 0.62, 0.58);

// The direction the light comes from: up and to the left, raised high above
// the surface, like a window above the stone. Flat water faces about 15
// degrees away from the mirror angle, so only tilted water lights up.
const vec3 LIGHT_DIRECTION = vec3(-0.3, 0.4, 0.87);

// How far apart the three height readings are, in stone units. Small enough
// to follow a ripple, large enough not to pick up the finest noise.
const float SLOPE_STEP = 0.01;

// How steep the water surface looks. Larger tilts it more, so more ripple
// crests turn toward the light; smaller leaves the film nearly glassy.
const float RIPPLE_DEPTH = 0.07;

// How tight the highlights are. Higher makes thinner, crisper glints; this
// keeps them soft and a few degrees wide.
const float HIGHLIGHT_SHININESS = 90.0;

// How bright a highlight is at its peak, in amounts of light, at full
// Highlights. About a third of white keeps them soft rather than glaring.
const float HIGHLIGHT_PEAK = 0.3;

// A faint even reflection of the sky on all water, so the film reads as a
// surface even where it is flat. In amounts of light.
const float SKY_REFLECTION = 0.01;

// The directions the two sets of ripples run in, about 75 degrees apart, so
// they cross into an uneven lattice rather than parallel stripes.
const vec2 RIPPLE_DIRECTION_A = vec2(0.8, 0.6);
const vec2 RIPPLE_DIRECTION_B = vec2(-0.5, 0.866);

// Where the water lies and how high its surface is at a point of the stone.
// x is the cover (0 dry, 1 wet) and y the height of the film.
vec2 waterAt(vec2 point, vec2 drift, float threshold) {
  // Large, slow noise that decides where the pools of water are.
  float pool = fbm(point * 0.6 + drift);
  // Water lies where that noise is above the threshold, with a soft edge.
  float cover = smoothstep(threshold - 0.05, threshold + 0.05, pool);
  // The ripples move a little faster than the pools.
  vec2 ripplePoint = point + drift * 1.6;
  // Smooth noise that bends the ripples, so their crests curve and wander.
  float bend = valueNoise(ripplePoint * 1.2 + 31.0);
  // Two sets of smooth waves crossing each other, each bent by the noise.
  // Waves have no corners, so the highlights on them are soft curved
  // streaks instead of blocks.
  float ripple =
    0.5 * sin(dot(ripplePoint, RIPPLE_DIRECTION_A) * 5.0 + bend * 4.0) +
    0.3 * sin(dot(ripplePoint, RIPPLE_DIRECTION_B) * 7.0 + bend * 3.0 + 1.7);
  // The film rises at its edge, where water beads up against dry stone, and
  // is rippled on top.
  return vec2(cover, cover * (1.5 + ripple));
}

void main() {
  // Stretch x by the frame's shape so the stone is not squashed, then scale
  // it so larger values pack in more detail.
  vec2 point = vec2(vUv.x * uResolution.x / uResolution.y, vUv.y) * uStoneScale;

  // --- The stone ---

  // Broad patches of lighter and darker stone.
  float patches = fbm(point * 1.2);

  // Slate splits in thin layers, so this noise is stretched sideways to make
  // long, thin horizontal bands of tone.
  float layers = fbm(vec2(point.x * 0.3, point.y * 6.0) + vec2(11.0, 4.0));

  // Combine the two into a brightness factor around 1, roughly 0.4 to 1.6,
  // so the layers and patches show through the dark colour.
  float tone = max(1.0 + (patches - 0.5) * 1.4 + (layers - 0.5) * 1.8, 0.2);

  // The stone's colour as light, so later shading behaves like real light.
  vec3 stone = toLinear(uStoneColor) * tone;

  // Noise bent by the patch noise, so the veins wander instead of looping.
  float veinField = fbm(point * 0.7 + patches * 1.8 + vec2(7.0, 2.0));

  // How much that noise changes across one pixel. Measuring width against it
  // keeps veins thin even where the noise is nearly flat.
  float veinChange = max(fwidth(veinField), 1e-5);

  // The width of the vein here, between one and three pixels, varying slowly
  // along its length so it does not look drawn with one pen.
  float veinWidth = veinChange * (1.0 + 2.0 * valueNoise(point * 3.0 + 21.0));

  // A vein is the thin line where the noise passes its middle value: 1 on
  // the line, fading to 0 just beside it.
  float vein = 1.0 - smoothstep(0.0, veinWidth, abs(veinField - 0.5));

  // Veins fade in and out along their length, as real ones do.
  float veinStrength = smoothstep(0.3, 0.6, valueNoise(point * 1.3 + 40.0));

  // Tint the stone toward the pale mineral along the veins: the vein colour
  // is dimmed so even a full-strength vein stays a faint thread.
  stone = mix(stone, toLinear(VEIN_COLOR) * 0.45, vein * veinStrength * uVeinAmount);

  // Fine grain: two small noises fixed to the stone, one fine, one finer.
  float grain = valueNoise(point * 60.0) * 0.5 + valueNoise(point * 170.0 + 5.0) * 0.5;

  // Lighten and darken the stone by the grain, centred on 1.
  stone *= 0.7 + grain * 0.6;

  // --- The water ---

  // How far the water has drifted, slanted so it flows across and slightly up.
  vec2 drift = uTime * uFlowSpeed * vec2(0.6, 0.25);

  // Turn wetness into the noise level water must exceed. The pool noise sits
  // mostly between 0.3 and 0.65, so 0.68 leaves it dry and 0.28 soaks it.
  float threshold = mix(0.68, 0.28, uWetness);

  // The water here, and a step to the right and a step up.
  vec2 water = waterAt(point, drift, threshold);
  vec2 waterRight = waterAt(point + vec2(SLOPE_STEP, 0.0), drift, threshold);
  vec2 waterUp = waterAt(point + vec2(0.0, SLOPE_STEP), drift, threshold);

  // How fast the height rises to the right and upward: the slope.
  vec2 slope = vec2(waterRight.y - water.y, waterUp.y - water.y) / SLOPE_STEP;

  // The surface's facing direction (its normal): tipped away from the uphill
  // side. Flat water faces straight out of the screen.
  vec3 normal = normalize(vec3(-slope * RIPPLE_DEPTH, 1.0));

  // How much water covers this spot.
  float cover = water.x;

  // Wet stone looks darker and richer: push colour away from its grey...
  vec3 wetStone = mix(vec3(luminance(stone)), stone, 1.5);
  // ...and darken it, as a film of water lets less light scatter back.
  wetStone = max(wetStone, 0.0) * 0.5;

  // Swap dry stone for wet stone where the water lies.
  vec3 light = mix(stone, wetStone, cover);

  // The halfway direction between the light and the viewer, who looks
  // straight down. Reflections are brightest where the surface faces it.
  vec3 halfway = normalize(normalize(LIGHT_DIRECTION) + vec3(0.0, 0.0, 1.0));

  // How squarely the surface faces that halfway direction.
  float facing = max(dot(normal, halfway), 0.0);

  // A soft highlight where the water tilts toward the light, plus the faint
  // even sky reflection, both only on the water.
  float reflection = (pow(facing, HIGHLIGHT_SHININESS) * HIGHLIGHT_PEAK + SKY_REFLECTION) * cover;

  // Add the reflections as a slightly cool light, like a sky.
  light += reflection * uHighlightStrength * vec3(0.85, 0.92, 1.0);

  // Back to display values, with dithering so the dark gradients do not band.
  fragColor = vec4(dither(toDisplay(light), gl_FragCoord.xy), 1.0);
}
