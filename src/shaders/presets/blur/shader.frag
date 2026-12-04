/**
 * @name Blur
 * @what Softens the whole picture, from a slight loss of focus to a wash of
 *       colour with no detail left, like a view through frosted glass.
 * @how  PASS draws this shader several times a frame. Going down, each draw
 *       shrinks the picture to half the size of the one before, and a
 *       picture shrunk and enlarged again comes back blurred. Coming back
 *       up, each level is enlarged and handed to the level above. The amount
 *       decides how far down the pyramid the final picture comes from: a
 *       little uses the first, half-size level, and the most uses the
 *       smallest. In between, two neighbouring levels are mixed, so the
 *       slider moves smoothly.
 * @interview A wide blur is cheap if you shrink the picture first. I halve
 *            it six times, then enlarge it again, and choose the blur's
 *            strength by picking which level of that pyramid to show.
 * @pyramid 6
 */

#include "color.glsl"
#include "noise.glsl"
#include "pyramid.glsl"

// How strong the blur is. 0 leaves the picture sharp and 1 shows the
// smallest level of the pyramid, where almost no detail is left.
uniform float uBlurAmount; // @ui label="Amount" group="Blur" min=0 max=1 step=0.01 default=0.3

// How many levels the pyramid has. This must match the number after
// `@pyramid` in the header, which is what tells PASS to draw them.
const float LEVELS = 6.0;

// The start of the pyramid: a blur keeps every part of the picture, as an
// amount of light. `pyramid.glsl` calls this for every position it reads at
// the first level.
vec3 firstLevelLight(vec3 picture) {
  return toLinear(picture);
}

// How much of the more blurred picture to use at a level. The amount is
// stretched over the levels, so at 0.5 of 6 levels the blur comes from level
// 3. A level above that takes all of the blurrier picture beneath it, a
// level below it takes none, and the one it falls on takes a share.
float shareOfWider(float level) {
  return clamp(uBlurAmount * LEVELS - level, 0.0, 1.0);
}

void main() {
  if (uStage == 1) {
    // Going down: shrink the picture to half the size of the draw before.
    fragColor = storeLight(shrink(vUv));
    return;
  }

  if (uStage == 2) {
    // Coming back up: the blurrier picture from the smaller level beneath,
    // and the sharper one this level held on the way down.
    vec3 wider = enlarge(vUv);
    vec3 sharper = readHeld(vUv);
    // Pass on whichever the amount calls for, or a mix of the two.
    fragColor = storeLight(mix(sharper, wider, shareOfWider(float(uLevel))));
    return;
  }

  // The full-size draw: the picture as it arrived, as an amount of light,
  // and the blurred one from the top of the pyramid.
  vec3 sharp = toLinear(texture(uInput, vUv).rgb);
  vec3 blurred = enlarge(vUv);

  // Level 0 is the picture itself, so the same rule decides the last mix.
  vec3 light = mix(sharp, blurred, shareOfWider(0.0));

  // Back to display values, with a dither so smooth areas do not show bands.
  fragColor = vec4(dither(toDisplay(light), gl_FragCoord.xy), 1.0);
}
