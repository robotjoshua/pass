/**
 * @name Aberration Rings
 * @what Rings of rainbow colour fringing ripple outward from the pointer, as
 *       if the picture were seen through a pond of glass with waves on it.
 *       Between the rings the picture stays sharp.
 * @how  Each pixel measures its distance from the pointer, and a cosine of
 *       that distance, sliding outward with time, makes a band of rings that
 *       is sharpened and faded with distance. Inside a band the picture is
 *       read several times along the line pointing away from the pointer,
 *       and each reading is tinted toward red at the outer end and blue at
 *       the inner end. Adding the readings as light splits the colours apart
 *       in a smooth rainbow.
 * @interview Chromatic aberration is reading red, green and blue from
 *            slightly different places; here the amount of that split comes
 *            from a travelling cosine wave of distance from the pointer, so
 *            it forms rings that radiate outward.
 */
// Written with Claude from: "Concentric rings of chromatic aberration radiating from the pointer."

#include "color.glsl"
#include "noise.glsl"

// How far the colours split inside a ring, as a share of the frame height.
uniform float uRingStrength; // @ui label="Strength" group="Rings" min=0 max=0.05 step=0.0005 default=0.012

// How many rings fit into one frame height. Higher is tighter rings.
uniform float uRingFrequency; // @ui label="Rings" group="Rings" min=1 max=30 step=0.1 default=8

// How thin each ring is. 1 is a soft wave; higher leaves clear gaps between.
uniform float uRingSharpness; // @ui label="Sharpness" group="Rings" min=1 max=16 step=0.1 default=3

// How far from the pointer the rings fade out, in frame heights.
uniform float uRingReach; // @ui label="Reach" group="Rings" min=0.1 max=2 step=0.01 default=0.6

// How fast the rings travel outward, in frame heights a second. Below 0 they fall inward.
uniform float uRingSpeed; // @ui label="Speed" group="Motion" min=-0.5 max=0.5 step=0.005 default=0.08

// How many readings make up the colour spread. More gives a smoother rainbow;
// three is the classic red, green and blue split.
#if PASS_QUALITY == 1
const int SPREAD_TAPS = 9; // high: a smooth spectrum
#else
const int SPREAD_TAPS = 3; // low: a plain three-colour split
#endif

// A full turn in radians, so one unit of phase is one ring.
const float TAU = 6.28318530718;

void main() {
  // The frame's width over its height, used to keep the rings round.
  float aspect = uResolution.x / uResolution.y;

  // The arrow from the pointer to this pixel, in units of frame height, so a
  // circle on screen is a circle here.
  vec2 fromPointer = (vUv - uMouse) * vec2(aspect, 1.0);

  // How far this pixel is from the pointer.
  float distanceFromPointer = length(fromPointer);

  // The direction straight away from the pointer. The small floor stops a
  // divide by zero exactly under the pointer.
  vec2 outward = fromPointer / max(distanceFromPointer, 0.0001);

  // Where this pixel sits in the ring pattern: distance counted in rings,
  // minus how far the rings have travelled, so they move outward over time.
  float phase = (distanceFromPointer - uTime * uRingSpeed) * uRingFrequency;

  // The ring shape: a cosine turned into 0-1 bumps, then raised to a power
  // so higher sharpness narrows each bump and opens clear gaps between them.
  float ring = pow(0.5 + 0.5 * cos(phase * TAU), uRingSharpness);

  // Fade the rings out smoothly with distance, so they die away past the reach.
  float fade = exp(-distanceFromPointer / uRingReach);

  // Fade them in over the first sliver around the pointer, where the
  // outward direction swings wildly and would sparkle.
  float centreFade = smoothstep(0.0, 0.03, distanceFromPointer);

  // How far apart the colours are pulled at this pixel, in frame heights.
  float split = uRingStrength * ring * fade * centreFade;

  // The same split as a step in 0-1 picture coordinates, undoing the aspect
  // stretch so the step points truly outward on screen.
  vec2 splitStep = outward * split / vec2(aspect, 1.0);

  // Running totals of tinted light, and of how much tint each channel got.
  vec3 lightTotal = vec3(0.0);
  vec3 weightTotal = vec3(0.0);

  for (int tap = 0; tap < SPREAD_TAPS; tap++) {
    // Where this reading sits along the spread: -1 innermost, 1 outermost.
    float along = float(tap) / float(SPREAD_TAPS - 1) * 2.0 - 1.0;

    // The tint of this reading: red at the outer end, green in the middle,
    // blue at the inner end, blending as tents between them like a spectrum.
    vec3 tint = vec3(max(along, 0.0), 1.0 - abs(along), max(-along, 0.0));

    // Read the picture this far along the line and turn it into light, so
    // the readings add like real light.
    vec3 light = toLinear(texture(uInput, vUv + splitStep * along).rgb);

    // Add the reading through its tint, and remember how much tint was given.
    lightTotal += light * tint;
    weightTotal += tint;
  }

  // Divide by the tint each channel received, so the overall brightness is
  // unchanged and a flat area stays exactly its colour.
  vec3 light = lightTotal / weightTotal;

  // Back to display values, dithered to hide banding in the soft fringes,
  // written fully opaque.
  fragColor = vec4(dither(toDisplay(light), gl_FragCoord.xy), 1.0);
}
