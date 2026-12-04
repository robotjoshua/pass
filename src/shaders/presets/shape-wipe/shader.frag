/**
 * @name Shape Wipe
 * @what The second picture fills a shape, such as a title, a logo or a
 *       model's silhouette, and then grows out of it across the frame as a
 *       widening outline of that shape, with a lit edge.
 * @how  The bright pixels of the mask are the shape. A seed draw and twelve
 *       jumps of a jump flood find, for every pixel, the nearest pixel
 *       inside the shape and the nearest outside it, which gives each pixel
 *       its distance from the shape's outline. Progress moves a threshold
 *       through those distances: pixels the threshold has passed show the
 *       second picture, and pixels close to it are lit with the edge colour.
 * @interview A shape wipe thresholds a distance field that a jump flood
 *            builds on the GPU in about log2 of the frame size passes, so
 *            the wipe's edge is always a contour of the shape.
 * @iterate 13
 */

#include "color.glsl"
#include "noise.glsl"
#include "jump-flood.glsl"

// The picture whose bright pixels make the shape: a title from the Text
// input, an SVG logo, a 3D model drawn on a dark background. It starts on
// the same picture as the Image input, so the second picture grows out of
// the bright parts of the first.
uniform sampler2D uMask; // @ui label="Mask"

// How bright a pixel of the mask has to be to count as part of the shape.
uniform float uMaskLevel; // @ui label="Level" group="Mask" min=0.01 max=0.99 step=0.01 default=0.5

// Makes the dark pixels the shape instead, for a dark title on a light card.
uniform bool uInvertMask; // @ui label="Invert" group="Mask" default=false

// Shape: the shape fills with the second picture first, then it grows
// outward. Outline: it starts as a thin line along the outline and thickens
// both ways at once.
uniform int uGrowFrom; // @ui label="Grow from" group="Wipe" options="Shape,Outline" default=0

// How soft the change from one picture to the other is, as a share of the
// frame's height.
uniform float uSoftness; // @ui label="Softness" group="Wipe" min=0.001 max=0.2 step=0.001 default=0.006

// How ragged the wipe's edge gets as it moves away from the shape. 0 keeps
// it a clean outline of the shape.
uniform float uRoughness; // @ui label="Roughness" group="Wipe" min=0 max=0.2 step=0.001 default=0

// How wide the lit line along the edge is, as a share of the frame's height.
uniform float uEdgeWidth; // @ui label="Width" group="Edge" min=0.001 max=0.05 step=0.001 default=0.004

// The colour of the light along the edge.
uniform vec3 uEdgeColor; // @ui label="Colour" group="Edge" default=#fff4e0

// How bright that light is. 0 hides it.
uniform float uEdgeGlow; // @ui label="Glow" group="Edge" min=0 max=3 step=0.01 default=0.6

// How far the glow's soft halo reaches, in edge widths.
const float HALO_WIDTHS = 4.0;

// How large the ragged pattern of the Roughness control is: about six
// lumps across the frame's height.
const float ROUGHNESS_SCALE = 6.0;

// How far from the shape, as a share of the frame's height, the roughness
// takes to reach its full strength: a tenth of the frame. Starting from 0
// keeps the shape's own outline clean.
const float ROUGHNESS_ONSET = 0.1;

// How far a point of the frame is from the shape for the wipe, as a share of
// the frame's height: 0 at the shape and growing away from it. `position` is
// in the frame's pixels, centres at .5, as gl_FragCoord gives them.
float growthDistance(vec2 position) {
  // How many field pixels make one frame pixel: 1 at high quality, where the
  // flood is drawn at the frame's size, and a half at low, where it is drawn
  // at half the size each way.
  vec2 frameToField = vec2(textureSize(uIterated, 0)) / uResolution;
  // The signed distance from the finished flood, measured in the field's
  // pixels and turned back into the frame's: positive outside the shape,
  // negative inside.
  float signedPixels =
    floodSignedDistance(uIterated, position * frameToField) / frameToField.y;
  // An empty mask has no shape to grow from, so the wipe grows from the
  // frame's centre instead, as a circle.
  if (signedPixels > NO_DISTANCE * 0.5) {
    signedPixels = distance(position, uResolution * 0.5);
  }
  // A mask that covers the whole frame has no outline inside it, so the
  // frame's own edge stands in for one.
  if (signedPixels < -NO_DISTANCE * 0.5) {
    vec2 toFarEdge = uResolution - position;
    signedPixels = -min(min(position.x, position.y), min(toFarEdge.x, toFarEdge.y));
  }
  // Dividing by the height makes every distance the same share of the
  // frame whatever its size in pixels, so the controls mean the same at any
  // render scale.
  float signedShare = signedPixels / uResolution.y;
  // Shape: everything inside is at 0 and goes first. Outline: inside counts
  // the same as outside, so the wipe spreads both ways from the outline.
  return uGrowFrom == 0 ? max(signedShare, 0.0) : abs(signedShare);
}

void main() {
  // Draw 0 plants the seeds of the flood from the mask.
  if (uIteration == 0) {
    // How bright the mask is here: luminance, perceived brightness.
    float brightness = luminance(texture(uMask, vUv).rgb);
    // Part of the shape when bright enough, or when dark enough if the mask
    // is inverted: comparing two booleans with != flips the answer.
    bool insideShape = (brightness > uMaskLevel) != uInvertMask;
    // Write this pixel as a seed of the right kind.
    fragColor = jumpFloodSeed(insideShape);
    return;
  }

  // Draws 1 to 12 each make one jump, from 2048 pixels of the field down
  // to 1. At low quality the field is half the frame's size each way, so
  // each of these draws shades a quarter of the pixels.
  if (uIteration < uIterations) {
    fragColor = jumpFloodStep();
    return;
  }

  // The result draw, once the flood is complete.

  // Read both pictures.
  vec3 first = texture(uInput, vUv).rgb;
  vec3 second = texture(uInputB, vUv).rgb;

  // This pixel's distance from the shape.
  float distanceHere = growthDistance(gl_FragCoord.xy);

  // How far the wipe has to travel to cover the frame: the largest distance
  // among nine points spread over it, its corners, the middles of its edges
  // and its centre. The farthest pixel from a shape is almost always one of
  // these, so the wipe uses all of progress whether the shape is in the
  // middle or off to one side.
  float reach = 0.0;
  for (int row = 0; row <= 2; row++) {
    for (int column = 0; column <= 2; column++) {
      // The first pixel's centre, the middle or the last pixel's centre,
      // along each axis.
      vec2 point = 0.5 + (uResolution - 1.0) * vec2(column, row) * 0.5;
      reach = max(reach, growthDistance(point));
    }
  }

  // Width divided by height, so the ragged pattern is not stretched.
  float aspect = uResolution.x / uResolution.y;
  // Fractal noise mostly lands between 0.2 and 0.75; taking off its middle,
  // 0.475, centres it on 0, and doubling it gives about -0.5 to 0.5.
  float lumps = (fbm(vUv * vec2(aspect, 1.0) * ROUGHNESS_SCALE) - 0.475) * 2.0;
  // Push the distance up or down by the noise, more strongly away from the
  // shape. Held between 0 and the reach, so that every pixel is still
  // passed between progress 0 and 1.
  float onset = clamp(distanceHere / ROUGHNESS_ONSET, 0.0, 1.0);
  float ragged = clamp(distanceHere + uRoughness * lumps * onset, 0.0, reach);

  // The margin the threshold starts before 0 and ends after the reach: wide
  // enough for the soft change and the edge's halo, so that at progress 0
  // no pixel shows any of the second picture or the edge, and at 1 none
  // shows any of the first.
  float margin = uSoftness + uEdgeWidth * HALO_WIDTHS;
  // Where the wipe's edge is now, as a distance from the shape.
  float front = mix(-margin, reach + margin, uProgress);

  // 1 where the edge has passed this pixel, 0 where it has not, blending
  // smoothly across the softness.
  float showSecond = 1.0 - smoothstep(front - uSoftness, front + uSoftness, ragged);
  // Choose between the two pictures.
  vec3 color = mix(first, second, showSecond);

  // How far this pixel is from the edge.
  float fromEdge = abs(ragged - front);
  // A sharp line the edge width across, and a wider halo that fades out.
  float line = 1.0 - smoothstep(0.0, uEdgeWidth, fromEdge);
  float halo = 1.0 - smoothstep(0.0, uEdgeWidth * HALO_WIDTHS, fromEdge);
  // The line at full strength and the halo at half, squared so it fades
  // fast, scaled by the Glow control.
  float glow = uEdgeGlow * max(line, halo * halo * 0.5);

  // Light adds in linear: convert to amounts of light, add the edge's, and
  // convert back. Pixels with no glow skip the round trip, so they keep the
  // pictures' values exactly.
  if (glow > 0.0) {
    color = toDisplay(toLinear(color) + toLinear(uEdgeColor) * glow);
  }

  // Write the result, fully opaque.
  fragColor = vec4(color, 1.0);
}
