/**
 * @name Colour Grade
 * @what Adjusts exposure, contrast, saturation and white balance, shapes the
 *       shadows and midtones, and tints the dark and bright areas
 *       separately, to give footage a look.
 * @how  The picture is first turned from display values into amounts of
 *       light, because that is what a camera's controls act on. Exposure
 *       multiplies the light, white balance scales red against blue,
 *       contrast stretches tones away from mid grey, and saturation moves
 *       each colour away from its own grey. If those steps push white past
 *       what a screen can show, the top of the range is bent over so the
 *       highlights compress and do not clip. Back in display values, lift
 *       raises the blacks, gamma moves the midtones, and split toning mixes
 *       one colour into the dark areas and another into the bright ones.
 * @interview A colour grade is a chain of per-pixel maths with one texture
 *            read. I do the photographic steps in linear light, where a stop
 *            of exposure is a plain multiply by two, roll the highlights off
 *            so they never clip, then shape the tones in display space.
 */

#include "color.glsl"

// How much brighter or darker to make the picture, in photographic stops.
// Each stop doubles or halves the light. Colourists call this control gain.
uniform float uExposure; // @ui label="Exposure" group="Tone" min=-2 max=2 step=0.01 default=0

// Above 1 pushes tones apart for a punchier picture; below 1 flattens it.
uniform float uContrast; // @ui label="Contrast" group="Tone" min=0.5 max=1.5 step=0.01 default=1.06

// Raises the darkest tones toward grey, or below 0 crushes them to black.
// White stays where it is.
uniform float uLift; // @ui label="Lift" group="Tone" min=-0.2 max=0.2 step=0.005 default=0

// Brightens or darkens the midtones and leaves black and white in place.
uniform float uGamma; // @ui label="Gamma" group="Tone" min=0.5 max=2 step=0.01 default=1

// 0 is black and white, 1 leaves colour alone, 2 doubles it.
uniform float uSaturation; // @ui label="Saturation" group="Colour" min=0 max=2 step=0.01 default=0.95

// Saturation that acts mostly on dull colours and spares vivid ones, so
// skin and already-strong colours do not turn garish.
uniform float uVibrance; // @ui label="Vibrance" group="Colour" min=-1 max=1 step=0.01 default=0

// Positive warms the picture toward orange; negative cools it toward blue.
uniform float uTemperature; // @ui label="Temperature" group="Colour" min=-1 max=1 step=0.01 default=0.08

// Positive adds magenta; negative adds green.
uniform float uTint; // @ui label="Tint" group="Colour" min=-1 max=1 step=0.01 default=0

// The colour mixed into the dark parts of the picture.
uniform vec3 uShadowColor; // @ui label="Shadows" group="Split tone" default=#1d3a52

// The colour mixed into the bright parts of the picture.
uniform vec3 uHighlightColor; // @ui label="Highlights" group="Split tone" default=#ffd9a8

// How strongly those two colours are mixed in.
uniform float uSplitAmount; // @ui label="Amount" group="Split tone" min=0 max=1 step=0.01 default=0.15

// Mid grey as an amount of light. A card that reflects 18% of the light
// falling on it looks half-way between black and white, and photography
// measures exposure and contrast from it.
const float MID_GREY = 0.18;

// How far red and blue are scaled at the ends of the Temperature slider,
// and green at the ends of Tint.
const float BALANCE_RANGE = 0.5;

// The amount of light above which highlights start to be compressed, when
// the grade has made the picture brighter than a screen can show. Tones
// below it are never touched.
const float SHOULDER_START = 0.6;

// The camera-style part of the grade, on amounts of light. It is a function
// so that main() can also ask where pure white ends up.
vec3 exposeAndBalance(vec3 light) {
  // Exposure: multiply by 2 for each stop up, or halve for each stop down.
  light *= exp2(uExposure);

  // White balance: raise red and lower blue to warm, or the reverse to cool.
  // Lowering green adds magenta, and raising it adds green.
  vec3 balance = vec3(
    1.0 + uTemperature * BALANCE_RANGE,
    1.0 - uTint * BALANCE_RANGE,
    1.0 - uTemperature * BALANCE_RANGE
  );

  // Scale the three so a grey keeps its brightness and only its colour
  // shifts. Without this, warming the picture would also brighten it.
  light *= balance / luminance(balance);

  // Contrast: measure each value against mid grey as a ratio, and raise
  // that ratio to a power. Mid grey itself (a ratio of 1) does not move.
  // Brighter tones get brighter and darker ones darker, by the same number
  // of stops on each side.
  return MID_GREY * pow(light / MID_GREY, vec3(uContrast));
}

// Bend the top of the range so that `white`, the brightest value the grade
// can produce, lands exactly on 1. Below the start of the shoulder nothing
// changes. Above it the curve leaves at the same slope and flattens toward
// the top, like the shoulder of a film stock.
vec3 rollOff(vec3 light, float white) {
  // How steep a straight line from the shoulder's start to `white` would
  // have to be squeezed: the ratio of the range coming in to the room left.
  float squeeze = (white - SHOULDER_START) / (1.0 - SHOULDER_START);

  // How far each channel is along the stretch from the start to `white`.
  vec3 along = clamp((light - SHOULDER_START) / (white - SHOULDER_START), 0.0, 1.0);

  // A curve that is 0 at 0, 1 at 1, and starts out `squeeze` times steeper
  // than a straight line, which is what lets it join the untouched tones
  // below without a kink. When white is exactly 1 the squeeze is 1 and this
  // is the straight line, so the picture is left alone.
  vec3 curved = squeeze * along / (1.0 + (squeeze - 1.0) * along);

  // Place the curve between the shoulder's start and 1.
  vec3 bent = SHOULDER_START + (1.0 - SHOULDER_START) * curved;

  // Use the bent value only for channels above the start of the shoulder.
  return mix(light, bent, step(SHOULDER_START, light));
}

void main() {
  // The picture arriving from the layer before this one, as an amount of
  // light.
  vec3 light = toLinear(texture(uInput, vUv).rgb);

  // Exposure, white balance and contrast.
  light = exposeAndBalance(light);

  // The grey with the same brightness as this colour.
  float grey = luminance(light);

  // How colourful the pixel already is: 0 for a grey, 1 for a pure colour.
  // It is the gap between its strongest and weakest channel, as a share of
  // the strongest. The max() avoids dividing by zero on black.
  float strongest = max(light.r, max(light.g, light.b));
  float weakest = min(light.r, min(light.g, light.b));
  float colorfulness = (strongest - weakest) / max(strongest, 0.0001);

  // Saturation, with vibrance adding to it on dull pixels and fading out as
  // the pixel gets more colourful.
  float saturation = uSaturation * (1.0 + uVibrance * (1.0 - colorfulness));

  // Blend between the grey and the colour. Going past 1 pushes the colour
  // further from grey than it started.
  light = mix(vec3(grey), light, saturation);

  // Where pure white lands after the same exposure, balance and contrast.
  // If that is past 1, the highlights would clip to a flat patch.
  vec3 gradedWhite = exposeAndBalance(vec3(1.0));
  float white = max(max(gradedWhite.r, max(gradedWhite.g, gradedWhite.b)), 1.0);

  // Compress the highlights to fit. Saturation can push a channel below
  // zero, which is not a real amount of light, so clear that first.
  light = rollOff(max(light, 0.0), white);

  // From here on the work is on display values, where black, mid grey and
  // white are evenly spaced as the eye sees them.
  vec3 color = toDisplay(light);

  // Lift: add to each value in proportion to how far it is below white.
  // Black moves by the full amount, mid grey by half, and white not at all.
  color += uLift * (1.0 - color);

  // Gamma: raise each value to a power. 0 and 1 are unchanged by any
  // power, so only the tones between them move. Lift below zero can take a
  // value under 0, which pow() cannot handle, so clear that first.
  color = pow(max(color, 0.0), vec3(1.0 / uGamma));

  // Split toning: choose the shadow colour in dark areas and the highlight
  // colour in bright ones, with a smooth changeover through the midtones.
  vec3 tone = mix(uShadowColor, uHighlightColor, smoothstep(0.0, 1.0, luminance(color)));

  // Soft light blend of that tone over the picture. Mid grey in the tone
  // changes nothing, lighter colours lift and darker ones deepen, so the
  // picture is tinted without being flattened.
  vec3 toned = mix(
    2.0 * color * tone + color * color * (1.0 - 2.0 * tone),
    sqrt(color) * (2.0 * tone - 1.0) + 2.0 * color * (1.0 - tone),
    step(0.5, tone)
  );

  // Mix the toned version in by the chosen amount.
  color = mix(color, toned, uSplitAmount);

  // Keep the result in the displayable range and write it, fully opaque.
  fragColor = vec4(clamp(color, 0.0, 1.0), 1.0);
}
