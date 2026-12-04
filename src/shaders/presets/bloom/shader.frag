/**
 * @name Bloom
 * @what Makes the brightest parts of the picture glow, spilling soft light
 *       into their surroundings, as a real lens does with strong highlights.
 * @how  PASS draws this shader several times a frame. Going down, the first
 *       draw keeps only the light above a brightness threshold, and each
 *       draw after it shrinks that to half the size, which blurs it a little
 *       more each time. Coming back up, each small, very blurred picture is
 *       enlarged and mixed with the sharper one above it, so the result
 *       holds a tight glow and a wide one together. The last draw adds that
 *       over the original picture. All of it is worked out on amounts of
 *       light, not on display values, so bright areas spread as they do
 *       through a lens.
 * @interview Bloom is a bright-pass filter and a blur, added back over the
 *            image. I do the blur as a pyramid: shrink the highlights by half
 *            six times, then enlarge and combine the levels, which gives a
 *            very wide glow for a few cheap, small passes.
 * @pyramid 6
 */

#include "color.glsl"
#include "noise.glsl"
#include "pyramid.glsl"

// How bright a pixel must be before it glows. Lower makes more of the
// picture bloom.
uniform float uThreshold; // @ui label="Threshold" group="Bloom" min=0 max=1 step=0.01 default=0.8

// How gradually pixels near the threshold join in, which avoids hard cut-offs.
uniform float uKnee; // @ui label="Softness" group="Bloom" min=0.01 max=0.5 step=0.01 default=0.2

// How strong the glow is when it is added back.
uniform float uIntensity; // @ui label="Intensity" group="Bloom" min=0 max=4 step=0.01 default=1

// How much of the glow comes from the small, wide levels of the pyramid.
// Low keeps it tight around each highlight; high lets it fill the frame.
uniform float uSpread; // @ui label="Spread" group="Bloom" min=0 max=1 step=0.01 default=0.65

// A colour the glow is multiplied by. White keeps the highlight's own colour.
uniform vec3 uGlowTint; // @ui label="Tint" group="Bloom" default=#ffffff

// The start of the pyramid: turn a tap of the picture into the light that
// will glow. `pyramid.glsl` calls this for every position it reads at the
// first level.
vec3 firstLevelLight(vec3 picture) {
  // 0 below the threshold, easing up to 1 across the knee above it. The
  // threshold is compared with the picture's display brightness, so the
  // slider matches what the eye sees.
  float amount = smoothstep(uThreshold, uThreshold + uKnee, luminance(picture));
  // Keep that share of the colour, as an amount of light.
  return toLinear(picture) * amount;
}

void main() {
  if (uStage == 1) {
    // Going down: shrink the highlights to half the size of the draw before.
    fragColor = storeLight(shrink(vUv));
    return;
  }

  if (uStage == 2) {
    // Coming back up: the wider glow from the smaller level beneath, and the
    // tighter glow this level held on the way down.
    vec3 wide = enlarge(vUv);
    vec3 tight = readHeld(vUv);
    // Mix the two. Every level does the same, so the top of the pyramid
    // ends up holding a share of each: the tightest most, the widest least.
    fragColor = storeLight(mix(tight, wide, uSpread));
    return;
  }

  // The full-size draw. The picture arriving from the layer before this
  // one, as an amount of light.
  vec3 light = toLinear(texture(uInput, vUv).rgb);

  // The finished glow from the top of the pyramid, tinted and scaled.
  vec3 glow = enlarge(vUv) * uGlowTint * uIntensity;

  // Add the glow the way light adds on a screen held in front of another:
  // each channel moves toward white by the glow's share of what is left.
  // Unlike a plain sum, this can never go past white, so bright areas keep
  // their detail instead of clipping flat.
  light = 1.0 - (1.0 - light) * (1.0 - min(glow, 1.0));

  // Back to display values, with a dither so the wide, gentle glow does not
  // break into bands.
  fragColor = vec4(dither(toDisplay(light), gl_FragCoord.xy), 1.0);
}
