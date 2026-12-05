/**
 * @name Liquid Interference
 * @what Makes a soap film photographed against black: bands of colour that
 *       drain downward, fold into slow swirls and thin out to a true black
 *       at the top, lit by one soft lamp.
 * @how  Layered noise, bent twice by more noise, folds a top-to-bottom ramp
 *       into a map of how thick the film is at each pixel, in nanometres.
 *       Light bounces off the front and the back of the film, and the two
 *       bounces add or cancel depending on the thickness and the
 *       wavelength, so each thickness reflects its own colour. The shader
 *       works that out for a red, a green and a blue band of wavelengths
 *       and lights the result with a soft lamp.
 * @interview Thin-film colour is two reflections interfering: the path
 *            difference 2 n d cos(theta) sets a phase per wavelength, and
 *            averaging the fringe over each colour band gives Newton's
 *            series, from black film through silver to fading pinks and
 *            greens.
 */

#include "noise.glsl"
#include "color.glsl"

// How many swirls fit up the frame. Higher is finer.
uniform float uLiquidScale; // @ui label="Scale" group="Form" min=0.4 max=4 step=0.01 default=1.3

// How thick the film is at its thickest, in nanometres. Thicker film runs
// through more bands of colour before it washes out to pale pink and green.
uniform float uLiquidThickness; // @ui label="Thickness" group="Form" min=150 max=2400 step=10 default=950

// How far the film has drained. Higher leaves more black film at the top
// and packs the colour bands toward the bottom.
uniform float uLiquidDrainage; // @ui label="Drainage" group="Form" min=0 max=1 step=0.01 default=0.45

// How strongly the flow folds the bands. 0 leaves them level.
uniform float uLiquidTurbulence; // @ui label="Turbulence" group="Form" min=0 max=1.5 step=0.01 default=0.55

// How much fine sideways streaking the bands carry, like film being drawn
// out by the flow.
uniform float uLiquidStreaks; // @ui label="Streaks" group="Form" min=0 max=1 step=0.01 default=0.35

// Chooses a different arrangement of swirls.
uniform int uLiquidSeed; // @ui label="Seed" group="Form" min=0 max=999 default=7

// How fast the film flows. 0 holds it still.
uniform float uLiquidFlowSpeed; // @ui label="Flow" group="Motion" min=0 max=1 step=0.01 default=0.2

// How strongly the pointer stirs the film once it leaves the centre of the
// frame. 0 ignores the pointer.
uniform float uLiquidPointer; // @ui label="Pointer" group="Motion" min=0 max=1 step=0.01 default=0.5

// The film's refractive index: how much it slows light. Soapy water is
// 1.33, oil about 1.47. Higher shifts every band and brightens the film.
uniform float uLiquidIndex; // @ui label="Index" group="Light" min=1.05 max=2 step=0.01 default=1.33

// How far from straight-on the film is seen, in degrees. A steeper view
// shortens the light's path inside the film, sliding the colours upward.
uniform float uLiquidViewAngle; // @ui label="View angle" group="Light" min=0 max=75 step=1 default=25

// What is behind the film. Air: a free soap film, black where thinnest.
// Dense: a coating on glass or oil on a denser liquid, where the thinnest
// film is bright and the colours are the opposite ones.
uniform int uLiquidBacking; // @ui label="Backing" group="Light" options="Air,Dense" default=0

// How much of the frame the lamp's reflection covers. Low leaves a pool of
// colour in the dark.
uniform float uLiquidLightSpread; // @ui label="Lamp spread" group="Light" min=0 max=1 step=0.01 default=0.72

// How bright the reflection is.
uniform float uLiquidExposure; // @ui label="Exposure" group="Light" min=0.2 max=3 step=0.01 default=1

// The colour of the lamp.
uniform vec3 uLiquidLightColor; // @ui label="Lamp" group="Colour" default=#fff6ea

// The colour of the dark behind the film.
uniform vec3 uLiquidBackdrop; // @ui label="Backdrop" group="Colour" default=#020203

// A full turn in radians.
const float TAU = 6.28318530718;

// The middle of the red, green and blue bands of light, as waves per
// nanometre: 1/610, 1/545 and 1/455. Each band stands for the range of
// wavelengths one colour channel of a screen covers.
const vec3 BAND_CENTRE = vec3(1.0 / 610.0, 1.0 / 545.0, 1.0 / 455.0);

// How wide each band is, in the same unit: a spread of 29, 27 and 20
// nanometres divided by the centre wavelength squared. Wider bands make the
// colours wash out sooner as the film thickens.
const vec3 BAND_WIDTH = vec3(29.0 / (610.0 * 610.0), 27.0 / (545.0 * 545.0), 20.0 / (455.0 * 455.0));

// Film thinner than this many nanometres collapses into "black film", a
// layer only a few molecules thick, as real soap film does. The jump is
// what gives the black region its sharp silver edge.
const float BLACK_FILM_BELOW = 46.0;

// How thick black film is, in nanometres: too thin to reflect anything.
const float BLACK_FILM_THICKNESS = 5.0;

// How much of straight-on light a soap film reflects from one face, about
// 2 percent. Brightness is measured against it, so soapy water seen
// straight-on has a strength of 1.
const float SOAP_REFLECTANCE = 0.02;

// Offsets that send each reading of noise to an unrelated part of it.
const vec2 BEND_OFFSET_A = vec2(5.2, 1.3);
const vec2 BEND_OFFSET_B = vec2(1.7, 9.2);
const vec2 BEND_OFFSET_C = vec2(8.3, 2.8);
const vec2 BEND_OFFSET_D = vec2(3.1, 6.7);

// The middle of what fbm() returns, taken off to centre it on zero.
const float NOISE_MIDDLE = 0.475;

// A turn of about 37 degrees (a 3-4-5 triangle) so noise layers do not align.
const mat2 FLOW_TURN = mat2(0.8, 0.6, -0.6, 0.8);

// Smooth layered noise with three layers, each well under half as strong as
// the last. Liquid moves in broad sheets, and fbm's fine layers would
// crinkle every band's edge, so the flow is built from this instead.
// Returns about 0 to 1, centred near 0.5.
float flowNoise(vec2 point) {
  // The broad sheets.
  float total = valueNoise(point) * 0.66;
  // A layer twice as fine, turned and shifted so its grid does not show.
  total += valueNoise(FLOW_TURN * point * 2.0 + 17.0) * 0.25;
  // A faint finer layer that keeps the folds from looking blobby.
  total += valueNoise(FLOW_TURN * FLOW_TURN * point * 4.0 + 31.0) * 0.09;
  return total;
}

// The share of light the two reflections send back, for a red, a green and
// a blue band, given how much farther the second one travelled (the path
// difference, in nanometres).
vec3 fringe(float pathDifference) {
  // How many whole waves of each band fit in the extra path, as an angle.
  vec3 phase = TAU * pathDifference * BAND_CENTRE;

  // A band is many wavelengths, and their fringes drift apart as the path
  // grows, so the band's fringe fades toward an even half. Averaging a
  // cosine over a bell-shaped band gives exactly this bell-shaped fade.
  vec3 spread = TAU * pathDifference * BAND_WIDTH;
  vec3 contrast = exp(-0.5 * spread * spread);

  // The fringe itself: where the waves line up the cosine is 1.
  vec3 wave = cos(phase) * contrast;

  // In air, only the front reflection is flipped upside down (a half-wave
  // shift), so a path difference of zero cancels: no film, no light. On a
  // dense backing both reflections flip and zero path adds up instead.
  return uLiquidBacking == 0 ? 0.5 - 0.5 * wave : 0.5 + 0.5 * wave;
}

void main() {
  // Width divided by height, so swirls stay round on any frame.
  float aspect = uResolution.x / uResolution.y;

  // The pointer only stirs once it has left the centre of the frame, where
  // it rests in a still picture or an export.
  float pointerAway = smoothstep(0.0, 0.2, length(uMouse - 0.5));

  // This pixel's offset from the pointer, in units of the frame's height.
  vec2 fromPointer = (vUv - uMouse) * vec2(aspect, 1.0);

  // How far the film is turned around the pointer: up to about 100 degrees
  // at the pointer itself, fading to nothing a fifth of the frame away.
  float stir = uLiquidPointer * pointerAway * 1.8 * exp(-dot(fromPointer, fromPointer) / 0.04);

  // Turn the offset by that angle, which winds the film into a small whirl.
  vec2 stirred = mat2(cos(stir), sin(stir), -sin(stir), cos(stir)) * fromPointer;

  // Where on the film this pixel now reads from: 0-1 up the frame, and
  // across it in units of its height.
  vec2 film = uMouse * vec2(aspect, 1.0) + stirred;

  // The position in the noise: centred, scaled, and moved a long way by the
  // seed so each seed shows an unrelated arrangement.
  vec2 point = (film - vec2(0.5 * aspect, 0.5)) * uLiquidScale;
  point += vec2(float(uLiquidSeed) * 13.7, float(uLiquidSeed) * 7.3);

  // How far the flow has moved. The noise is read at slowly shifting
  // offsets, so the swirls drift and change shape.
  float flowTime = uTime * uLiquidFlowSpeed * 0.25;

  // First bend: two readings of noise, one per direction, centred on zero.
  // They drift opposite ways so the pattern churns instead of sliding.
  vec2 firstBend = vec2(
    flowNoise(point + BEND_OFFSET_A + vec2(0.0, flowTime)),
    flowNoise(point + BEND_OFFSET_B - vec2(flowTime, 0.0))
  ) - 0.5;

  // Second bend: noise read at positions the first bend has pushed around.
  // Bending the bend is what turns blobs into folded, curling filaments.
  vec2 secondBend = vec2(
    flowNoise(point * 1.6 + firstBend * 3.5 + BEND_OFFSET_C - vec2(0.0, flowTime * 0.7)),
    flowNoise(point * 1.6 + firstBend * 3.5 + BEND_OFFSET_D + vec2(flowTime * 0.7, 0.0))
  ) - 0.5;

  // The body of the flow: noise read at the twice-bent position.
  float swirl = flowNoise(point * 0.9 + secondBend * 3.0) - 0.5;

  // Fine streaks: noise squeezed 12 times finer up the frame than across
  // it, and carried along by the bend, like film being drawn into threads.
  float streaks = fbm(vec2(point.x * 1.5, point.y * 18.0) + secondBend * 6.0) - NOISE_MIDDLE;

  // How full of liquid this point is: gravity leaves the film thin at the
  // top (0) and thick at the bottom (1), and the flow folds that ramp.
  float fill = 1.0 - film.y;
  fill += uLiquidTurbulence * (swirl * 1.3 + secondBend.y * 0.5);
  fill += uLiquidStreaks * streaks * 0.12;

  // Draining lowers the level everywhere: the top runs dry first. The
  // remaining range is stretched back to 0-1 and held from going negative.
  float drained = max((fill - uLiquidDrainage * 0.6) / (1.0 - uLiquidDrainage * 0.6), 0.0);

  // A drained film is a wedge that thickens faster toward the bottom, so
  // the power rises with drainage. Thickness is in nanometres.
  float thickness = uLiquidThickness * pow(drained, 1.0 + uLiquidDrainage * 1.5);

  // Collapse the thinnest film into black film. fwidth() is how much the
  // thickness changes across one pixel, so the edge is one pixel soft.
  float edge = max(fwidth(thickness), 0.001);
  float ordinary = smoothstep(BLACK_FILM_BELOW - edge, BLACK_FILM_BELOW + edge, thickness);
  thickness = mix(BLACK_FILM_THICKNESS, thickness, ordinary);

  // The viewing angle, in radians. It leans a little more toward the top of
  // the frame, as a film seen from below eye level would.
  float viewAngle = radians(uLiquidViewAngle) + (vUv.y - 0.5) * 0.25;

  // Light bends toward the straight-through direction as it enters the
  // film (Snell's law). This is the cosine of its angle inside.
  float sineInside = sin(viewAngle) / uLiquidIndex;
  float cosineInside = sqrt(1.0 - sineInside * sineInside);

  // The extra distance the light reflected from the back travels: twice
  // through the film, slowed by the index, shortened by the slant.
  float pathDifference = 2.0 * uLiquidIndex * thickness * cosineInside;

  // The share of light each band reflects at this thickness.
  vec3 reflected = fringe(pathDifference);

  // How strongly one face of the film reflects straight-on light: the more
  // the index differs from air's, the more.
  float faceReflectance = pow((uLiquidIndex - 1.0) / (uLiquidIndex + 1.0), 2.0);

  // A face reflects more at a glancing angle (Schlick's approximation of
  // Fresnel's law: the fifth power of how far the view is from straight-on).
  float glancing = pow(1.0 - cos(viewAngle), 5.0);
  float strength = (faceReflectance + (1.0 - faceReflectance) * glancing) / SOAP_REFLECTANCE;

  // The lamp is a large soft light reflected in the film: a rounded shape
  // centred a little below the middle. The spread control sets its size,
  // from a quarter of the frame's height to well past the corners.
  float lampRadius = mix(0.25, 1.6, uLiquidLightSpread);
  vec2 lampOffset = (vUv - vec2(0.5, 0.45)) * vec2(aspect, 1.0);

  // The film is not flat, so the reflection's edge wobbles with the flow.
  lampOffset += secondBend * 0.12;

  // Full brightness in the middle, fading to nothing at the lamp's edge.
  // The fade is wide (from 35 percent of the radius) so it reads as a soft
  // box and not a spotlight.
  float lamp = 1.0 - smoothstep(lampRadius * 0.35, lampRadius, length(lampOffset));

  // The light that reaches the camera: the lamp's colour, as an amount of
  // light, scaled by the fringe, the face's strength and the exposure. Held
  // to 4 so a glancing view of a dense film cannot blow out.
  vec3 light = toLinear(uLiquidLightColor) * reflected * min(strength, 4.0) * lamp * uLiquidExposure;

  // The dark behind the film shows wherever the film reflects little.
  light += toLinear(uLiquidBackdrop);

  // Back to display values, with a little noise against banding in the
  // dark gradients, fully opaque.
  fragColor = vec4(dither(toDisplay(light), gl_FragCoord.xy), 1.0);
}
