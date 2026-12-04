/**
 * @name CRT
 * @what Makes the picture look as if it is shown on an old glass television:
 *       a slightly bulging screen with rounded corners, glowing rows with
 *       dark gaps between them, a fine pattern of red, green and blue
 *       phosphor, and dim corners.
 * @how  The position each pixel reads from is pushed outward more the
 *       further it is from the centre, which curves the picture like glass.
 *       The picture is then rebuilt from rows. Each row is a beam of light
 *       that is brightest along its centre and fades above and below, and a
 *       pixel adds up the light reaching it from the three nearest rows.
 *       A thin beam is given more light at its centre, so the picture stays
 *       as bright as it was, and the rows merge where it is bright and stand
 *       apart where it is dim. A repeating mask then lets mostly red, green
 *       or blue through each pixel, as the phosphor of a tube does. All of
 *       it is worked out on amounts of light.
 * @interview A CRT effect is a barrel distortion of the UVs, then scanlines
 *            and a phosphor mask. I draw each scanline as a Gaussian beam in
 *            linear light and keep its total energy constant, so the lines
 *            fade out in the highlights the way they do on a real tube.
 */

// The beam and the mask follow the approach of Timothy Lottes' public domain
// CRT shader: sum Gaussian beams from the nearest rows in linear light, then
// multiply by a mask of light and dark phosphor. The code here is PASS's own.

#include "color.glsl"

// How much the screen bulges. 0 is flat.
uniform float uCurvature; // @ui label="Curvature" group="Screen" min=0 max=0.5 step=0.01 default=0.12

// How round the corners of the screen are, as a fraction of its height.
uniform float uCornerRadius; // @ui label="Corners" group="Screen" min=0 max=0.2 step=0.005 default=0.04

// How dark the corners of the screen get.
uniform float uVignette; // @ui label="Vignette" group="Screen" min=0 max=1 step=0.01 default=0.3

// How much the whole screen is brightened or dimmed.
uniform float uBrightness; // @ui label="Brightness" group="Screen" min=0.5 max=2 step=0.01 default=1.1

// How much the brightness wavers, like an unsteady power supply.
uniform float uFlicker; // @ui label="Flicker" group="Screen" min=0 max=0.2 step=0.005 default=0.015

// How many rows the screen has. Old televisions showed about 240.
uniform float uScanlineCount; // @ui label="Count" group="Scanlines" min=60 max=720 step=1 default=240

// How thin the beam that draws each row is. 0 is a fat beam whose rows
// merge; 1 is a thin one with dark gaps between the rows.
uniform float uScanlineStrength; // @ui label="Strength" group="Scanlines" min=0 max=1 step=0.01 default=0.5

// The pattern the phosphor is laid out in.
uniform int uMaskType; // @ui label="Pattern" group="Colour mask" options="Aperture grille,Slot mask,Shadow mask" default=0

// How strongly the red, green and blue phosphor shows.
uniform float uMaskStrength; // @ui label="Strength" group="Colour mask" min=0 max=1 step=0.01 default=0.3

// The width of one phosphor stripe or dot, in pixels.
uniform float uMaskSize; // @ui label="Size" group="Colour mask" min=1 max=4 step=1 default=1

// The beam's falloff is 2 to the power of minus (hardness x distance
// squared), with distance counted in rows. At this hardness the rows overlap
// so much that no gap shows.
const float SOFT_BEAM = 2.0;

// And at this hardness the gap between two rows gets about a sixteenth of
// the light the centre of a row does.
const float HARD_BEAM = 20.0;

// The area under that falloff curve is the square root of (this number
// divided by the hardness). It is pi divided by the natural logarithm of 2.
const float BEAM_AREA = 4.5324;

// Rows thinner than this many pixels cannot be drawn without the lines
// beating against the pixel grid (moire), so they are faded out by here.
const float FINEST_ROW = 2.0;

// Rows at least this many pixels tall are drawn at full strength.
const float CLEAR_ROW = 3.0;

// How much light a beam gives a pixel that is `rowsAway` from its centre:
// 1 at the centre, falling away on a bell curve (a Gaussian).
float beam(float rowsAway, float hardness) {
  return exp2(-hardness * rowsAway * rowsAway);
}

// The phosphor colour for one of three positions, 0, 1 or 2. The matching
// channel is lit and the other two are dimmed. The numbers are chosen so
// that, averaged over all three positions, each channel comes to exactly 1:
// the mask adds colour detail without making the picture darker.
vec3 phosphor(float position) {
  // 1 for the channel whose number matches the position, 0 for the others.
  vec3 lit = 1.0 - step(0.5, abs(position - vec3(0.0, 1.0, 2.0)));
  // Dim channels lose the strength, and the lit one gains twice that,
  // because it has to make up for two dim ones.
  return mix(vec3(1.0 - uMaskStrength), vec3(1.0 + 2.0 * uMaskStrength), lit);
}

// The colour mask at a pixel, for the chosen pattern.
vec3 colorMask(vec2 pixel) {
  // Which mask cell this pixel is in. A cell is `uMaskSize` pixels wide.
  vec2 cell = floor(pixel / uMaskSize);

  if (uMaskType == 0) {
    // Aperture grille: unbroken vertical stripes of red, green and blue,
    // as on a Trinitron tube.
    return phosphor(mod(cell.x, 3.0));
  }

  if (uMaskType == 1) {
    // Slot mask: the same stripes, cut into short bars by a dark gap every
    // fourth row. Every other group of three stripes has its gaps two rows
    // lower, which gives the brickwork look of a television tube.
    float group = floor(cell.x / 3.0);
    float gapRow = mod(cell.y + 2.0 * mod(group, 2.0), 4.0);
    // 1 on a gap row, 0 on the three rows between gaps.
    float gap = 1.0 - step(0.5, gapRow);
    // A gap takes away the mask strength. A quarter of the rows are gaps,
    // so dividing by (1 - strength / 4) keeps the average at 1.
    float bars = (1.0 - uMaskStrength * gap) / (1.0 - uMaskStrength * 0.25);
    return phosphor(mod(cell.x, 3.0)) * bars;
  }

  // Shadow mask: dots two cells wide and two tall. Every other pair of rows
  // is shifted across by half a set of three dots, so the dots sit in a
  // staggered pattern like those of a computer monitor.
  float shift = 3.0 * mod(floor(cell.y / 2.0), 2.0);
  // A set of three dots is six cells wide, so halve the place within it to
  // get 0, 1 or 2.
  return phosphor(floor(mod(cell.x + shift, 6.0) / 2.0));
}

void main() {
  // The pixel's position measured from the centre of the screen, running
  // from -1 to 1 on both axes.
  vec2 centered = vUv * 2.0 - 1.0;

  // Barrel distortion: stretch each axis by an amount that grows with the
  // square of the distance along the other axis. The middle of the picture
  // stays put and the edges bow outward, as on curved glass.
  centered *= 1.0 + uCurvature * centered.yx * centered.yx;

  // Back to 0-1 coordinates for reading the picture.
  vec2 uv = centered * 0.5 + 0.5;

  // How many pixels tall one row is on this screen.
  float rowHeight = uResolution.y / uScanlineCount;

  // The beam's hardness, from the Strength control. Rows too fine for the
  // pixel grid are eased back to the soft beam, which shows no lines.
  float hardness = mix(SOFT_BEAM, HARD_BEAM, uScanlineStrength);
  hardness = mix(SOFT_BEAM, hardness, smoothstep(FINEST_ROW, CLEAR_ROW, rowHeight));

  // A thinner beam covers less of the screen, so it is made brighter to
  // deliver the same total light. Dividing by the area under the beam's
  // curve does exactly that.
  float beamBoost = 1.0 / sqrt(BEAM_AREA / hardness);

  // This pixel's height on the screen counted in rows, the row it falls in,
  // and how far it is from the centre of that row (-0.5 to 0.5).
  float rowPosition = uv.y * uScanlineCount;
  float row = floor(rowPosition);
  float offset = rowPosition - row - 0.5;

  // How much light the row above, this row and the row below each give
  // this pixel.
  float weightAbove = beam(offset - 1.0, hardness);
  float weightHere = beam(offset, hardness);
  float weightBelow = beam(offset + 1.0, hardness);

  // The height of the centre of this row, where its colour is read. Every
  // pixel of a row reads the same height, which is what makes it a row.
  float rowCenter = (row + 0.5) / uScanlineCount;

#if PASS_QUALITY == 1
  // High: read the colour of each of the three rows, as amounts of light,
  // and add them up by how much of each beam reaches this pixel.
  float rowStep = 1.0 / uScanlineCount;
  vec3 light =
    toLinear(texture(uInput, vec2(uv.x, rowCenter + rowStep)).rgb) * weightAbove +
    toLinear(texture(uInput, vec2(uv.x, rowCenter)).rgb) * weightHere +
    toLinear(texture(uInput, vec2(uv.x, rowCenter - rowStep)).rgb) * weightBelow;
#else
  // Low: read this row only and treat its neighbours as the same colour.
  // One texture read in place of three, and the same lines.
  vec3 light =
    toLinear(texture(uInput, vec2(uv.x, rowCenter)).rgb) *
    (weightAbove + weightHere + weightBelow);
#endif

  // Brighten to make up for the beam's width, as worked out above.
  light *= beamBoost;

  // Let the phosphor pattern through. It uses real pixel positions, so the
  // pattern stays sharp whatever the curvature.
  light *= colorMask(gl_FragCoord.xy);

  // Darken toward the corners. Multiplying the four distances to the edges
  // gives a value that is highest in the middle and 0 on every edge.
  float edgeDistance = uv.x * (1.0 - uv.x) * uv.y * (1.0 - uv.y);

  // That value peaks at 1/16 in the centre, so multiply by 16 to make it 1
  // there. The power controls how quickly it falls away.
  light *= mix(1.0, pow(clamp(edgeDistance * 16.0, 0.0, 1.0), 0.4), uVignette);

  // A slow wobble in brightness. 110 radians a second is fast enough to
  // read as flicker and not as a pulse.
  light *= uBrightness * (1.0 - uFlicker * (0.5 + 0.5 * sin(uTime * 110.0)));

  // The shape of the screen: a rectangle with rounded corners. Work in
  // units of the screen's height so the corners are round, not oval.
  float aspect = uResolution.x / uResolution.y;
  vec2 halfSize = vec2(aspect, 1.0);

  // How far this pixel is past the inner rectangle the corners are drawn
  // around. Inside it both numbers are negative.
  vec2 pastCorner = abs(centered) * halfSize - (halfSize - uCornerRadius);

  // The distance to the edge of the screen: negative inside, positive
  // outside. This is the standard distance formula for a rounded rectangle.
  float outside =
    length(max(pastCorner, 0.0)) + min(max(pastCorner.x, pastCorner.y), 0.0) - uCornerRadius;

  // Fade to black across the last two pixels before the edge, so the edge
  // of the tube is smooth and not stepped.
  float edgeWidth = 4.0 / uResolution.y;
  light *= 1.0 - smoothstep(-edgeWidth, 0.0, outside);

  // Back to display values, and write the result, fully opaque.
  fragColor = vec4(toDisplay(light), 1.0);
}
