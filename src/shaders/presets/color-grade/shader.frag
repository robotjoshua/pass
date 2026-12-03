/**
 * @name Colour Grade
 * @what Adjusts exposure, contrast, saturation and white balance, and tints
 *       the shadows and highlights separately, to give footage a look.
 * @how  Each step is simple arithmetic on the colour. Exposure multiplies it,
 *       white balance scales red against blue, contrast pushes values away
 *       from mid grey, and saturation blends between the colour and its own
 *       grey. Split toning then mixes one colour into the dark areas and
 *       another into the bright areas, chosen by brightness.
 * @interview A colour grade is a chain of per-pixel maths with no texture
 *            lookups beyond the first: multiply for exposure, pivot around
 *            grey for contrast, lerp to luminance for saturation.
 */

// How much brighter or darker to make the picture, in photographic stops.
// Each stop doubles or halves the light.
uniform float uExposure; // @ui label="Exposure" group="Tone" min=-2 max=2 step=0.01 default=0

// Above 1 pushes tones apart for a punchier picture; below 1 flattens it.
uniform float uContrast; // @ui label="Contrast" group="Tone" min=0.5 max=1.5 step=0.01 default=1.06

// 0 is black and white, 1 leaves colour alone, 2 doubles it.
uniform float uSaturation; // @ui label="Saturation" group="Colour" min=0 max=2 step=0.01 default=0.95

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

// How much each channel adds to perceived brightness. Eyes are most
// sensitive to green and least to blue; these are the standard weights for
// screens.
const vec3 LUMA_WEIGHTS = vec3(0.2126, 0.7152, 0.0722);

void main() {
  // The picture arriving from the layer before this one.
  vec3 color = texture(uInput, vUv).rgb;

  // Exposure: multiply by 2 for each stop up, or halve for each stop down.
  color *= exp2(uExposure);

  // White balance: raise red and lower blue to warm, or the reverse to cool.
  color.r *= 1.0 + uTemperature * 0.2;
  color.b *= 1.0 - uTemperature * 0.2;

  // Tint: lowering green adds magenta, raising it adds green.
  color.g *= 1.0 - uTint * 0.2;

  // Contrast: measure each value's distance from mid grey and stretch it.
  color = (color - 0.5) * uContrast + 0.5;

  // Luminance: the perceived brightness of this pixel as a single number.
  float luminance = dot(color, LUMA_WEIGHTS);

  // Saturation: blend between the grey version and the colour. Going past 1
  // pushes the colour further from grey than it started.
  color = mix(vec3(luminance), color, uSaturation);

  // Split toning: choose the shadow colour in dark areas and the highlight
  // colour in bright ones, with a smooth changeover through the midtones.
  vec3 tone = mix(uShadowColor, uHighlightColor, smoothstep(0.0, 1.0, luminance));

  // Soft light blend of that tone over the picture. Mid grey in the tone
  // changes nothing, lighter colours lift and darker ones deepen, so the
  // picture is tinted without being flattened.
  vec3 toned = mix(
    2.0 * color * tone + color * color * (1.0 - 2.0 * tone),
    sqrt(max(color, 0.0)) * (2.0 * tone - 1.0) + 2.0 * color * (1.0 - tone),
    step(0.5, tone)
  );

  // Mix the toned version in by the chosen amount.
  color = mix(color, toned, uSplitAmount);

  // Keep the result in the displayable range and write it, fully opaque.
  fragColor = vec4(clamp(color, 0.0, 1.0), 1.0);
}
