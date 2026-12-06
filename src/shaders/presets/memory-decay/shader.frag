/**
 * @name Memory Decay
 * @what The picture is remembered rather than seen. Where attention falls,
 *       at the pointer, where the picture changes and in brief recollections,
 *       the memory is vivid; everywhere else it fades the way a memory does:
 *       fine detail goes first, colours drift toward sepia and paper, and
 *       edges wander and dissolve into grain.
 * @how  A simulation keeps the remembered picture and how long ago each
 *       place was last looked at. Attention copies the present into it.
 *       Elsewhere each step blurs it a little (diffusion, which removes the
 *       finest detail first), carries it along a slow wandering flow so
 *       edges drift, and pulls its colour toward a sepia tone and then
 *       toward the paper, rounding the colour to the half-float grid at
 *       random so a fade far slower than the grid's spacing still adds up.
 *       It is a picture of forgetting, not a model of how the brain stores
 *       images.
 * @interview Memory decay is a diffusion simulation on a remembered copy of
 *            the picture: attention writes the present in, and everywhere
 *            else blur, drift and toning run unchecked, so detail is lost
 *            before shape and shape before colour.
 * @simulate 1 0.5
 * @history 8
 * @outputs Image, Age
 */

#include "noise.glsl"
#include "color.glsl"
#include "history.glsl"
#include "half-float.glsl"

// How large the spot of attention around the pointer is, as a share of the
// frame's height. The pointer rests at the centre, so by default the middle
// of the picture is the part remembered best. 0 switches it off.
uniform float uMemoryFocusSize; // @ui label="Focus size" group="Attention" min=0 max=0.5 step=0.005 default=0.16

// How strongly change in the picture catches attention: anything that moves
// is seen afresh.
uniform float uMemoryMotion; // @ui label="Motion" group="Attention" min=0 max=1 step=0.01 default=0.7

// How often a forgotten place is suddenly recalled for a moment.
uniform float uMemoryRecollection; // @ui label="Recollection" group="Attention" min=0 max=1 step=0.01 default=0.5

// How quickly attention brings the present back into memory, per second.
uniform float uMemoryRefresh; // @ui label="Refresh" group="Attention" min=0.5 max=20 step=0.1 default=5

// How long forgetting takes: the seconds for a colour to be half way to its
// faded tone. Every kind of decay below runs on this clock.
uniform float uMemoryHalfLife; // @ui label="Half-life" group="Decay" min=2 max=60 step=0.5 default=10

// How much detail is lost: how far the remembered picture has blurred, in
// hundredths of the frame's height, after one half-life.
uniform float uMemoryBlur; // @ui label="Blur" group="Decay" min=0 max=4 step=0.05 default=1.2

// How far edges wander in a half-life, in hundredths of the frame's height.
uniform float uMemoryDrift; // @ui label="Drift" group="Decay" min=0 max=3 step=0.05 default=0.8

// How strongly colours turn toward the tone as they are forgotten.
uniform float uMemoryToning; // @ui label="Toning" group="Decay" min=0 max=1 step=0.01 default=0.7

// How far a long-forgotten place fades toward the paper.
uniform float uMemoryFade; // @ui label="Fade" group="Decay" min=0 max=1 step=0.01 default=0.45

// The colour a fading memory turns toward.
uniform vec3 uMemoryToneColor; // @ui label="Tone" group="Colour" default=#9c8466

// The colour a forgotten place finally fades into.
uniform vec3 uMemoryPaperColor; // @ui label="Paper" group="Colour" default=#d8d0c2

// How much the forgotten parts break up into a fine mottled grain.
uniform float uMemoryGrain; // @ui label="Grain" group="Colour" min=0 max=1 step=0.01 default=0.35

// Picks other places and moments for the recollections and another flow.
uniform int uMemorySeed; // @ui label="Seed" group="Attention" min=0 max=999 default=3

// The oldest age the state keeps, in seconds. Beyond ten minutes a place is
// simply forgotten, and the cap keeps the number well inside a half float.
const float MAX_AGE = 600.0;

// How many frames back the picture is compared with to find change.
const float MOTION_FRAMES = 3.0;

// A natural logarithm of 2: a rate of ln 2 a half-life halves in a half-life.
const float LN2 = 0.6931;

// Add a small time to an age kept in a half float. A half float above 32 is
// spaced more coarsely than one step's length, so a plain sum would stop
// growing. Below that spacing the step is added as a whole space at random,
// as often as its share of one, which is right on average.
float addAge(float age, float seconds, vec2 noisePoint) {
  // The spacing of half floats near this age: 2 to the power of its
  // exponent, less the ten bits after the point.
  float spacing = exp2(floor(log2(max(age, 1.0))) - 10.0);
  // A step at least that large adds as it is.
  if (seconds >= spacing) {
    return age + seconds;
  }
  // A smaller one adds one spacing, as often as its share of a spacing.
  return age + spacing * step(hash(noisePoint), seconds / spacing);
}

// How strongly attention falls here at this moment, 0 to 1: the pointer's
// spot, change in the picture and a passing recollection.
float attentionAt(vec2 uv, float aspect, float time) {
  // This place in frame heights, so the spots are round.
  vec2 point = vec2(uv.x * aspect, uv.y);

  // Attention has no hard edge: distances are stretched and shrunk by
  // smooth noise, so a spot is an irregular soft blot rather than a disc.
  float ragged = 1.0 + 0.6 * (valueNoise(point * 5.0 + float(uMemorySeed) * 2.9) - 0.5);

  // The pointer's spot: a bell-shaped falloff of the focus size.
  vec2 pointer = vec2(uMouse.x * aspect, uMouse.y);
  float focusDistance = distance(point, pointer) * ragged / max(uMemoryFocusSize, 0.001);
  float focus = step(0.001, uMemoryFocusSize) * exp(-2.0 * focusDistance * focusDistance);

  // Change: the present against a few frames ago, in display brightness and
  // colour. A difference of a tenth is a clear movement.
  vec3 now = texture(uInput, uv).rgb;
  vec3 before = pastFrame(uv, MOTION_FRAMES).rgb;
  float change = length(now - before);
  float motion = smoothstep(0.03, 0.15, change) * uMemoryMotion;

  // A recollection: every few seconds a place is suddenly recalled, then
  // let go. Higher Recollection recalls more often and wider.
  float interval = mix(9.0, 2.5, uMemoryRecollection);
  float count = time / interval;
  float number = floor(count);
  float phase = fract(count) * interval;
  // Where it is: anywhere in the frame, a new place each time and each seed.
  vec2 seedPoint = vec2(number, float(uMemorySeed) * 3.1);
  vec2 recalled = vec2(mix(0.1, 0.9, hash(seedPoint)) * aspect, mix(0.15, 0.85, hash(seedPoint + 9.7)));
  // It rises over half a second and lets go over a second and a half.
  float envelope = smoothstep(0.0, 0.5, phase) * (1.0 - smoothstep(0.5, 2.0, phase));
  // A soft disc of about a fifth of the frame, larger as recollection rises.
  float radius = mix(0.1, 0.22, uMemoryRecollection);
  float recalledDistance = distance(point, recalled) * ragged / radius;
  float recollection = envelope * exp(-2.5 * recalledDistance * recalledDistance);
  recollection *= step(0.001, uMemoryRecollection);

  // The strongest of the three is where attention is.
  return clamp(max(focus, max(motion, recollection)), 0.0, 1.0);
}

void main() {
  // Width divided by height, so distances are the same both ways.
  float aspect = uResolution.x / uResolution.y;

  // State (RGBA16F, half the frame each way):
  //   rgb the remembered picture, display values 0..1
  //   a   seconds since this place was last looked at, 0..MAX_AGE
  if (uStep == 0) {
    // The memory starts as a clear copy of what is in front of it.
    fragColor = vec4(texture(uInput, vUv).rgb, 0.0);
    return;
  }

  if (uStep > 0) {
    // The state's size in texels, and one texel as a share of the frame.
    vec2 stateSize = vec2(textureSize(uState, 0));
    vec2 texel = 1.0 / stateSize;

    // The half-life, kept clear of zero, and the rate that halves in it.
    float halfLife = max(uMemoryHalfLife, 0.5);
    float rate = LN2 / halfLife;

    // Drift: the remembered picture is carried along a slow flow that
    // wanders with time. The flow is the turned slope of smooth noise, so it
    // has no sources or sinks and does not bunch the picture up.
    vec2 flowPoint = vec2(vUv.x * aspect, vUv.y) * 3.0 + float(uMemorySeed) * 1.37;
    float flowTime = uTime * 0.05;
    float reach = 0.02;
    float rightSide = valueNoise(flowPoint + vec2(reach, flowTime));
    float leftSide = valueNoise(flowPoint - vec2(reach, -flowTime));
    float upSide = valueNoise(flowPoint + vec2(0.0, reach + flowTime));
    float downSide = valueNoise(flowPoint - vec2(0.0, reach - flowTime));
    vec2 flow = vec2(upSide - downSide, leftSide - rightSide) / (2.0 * reach);
    // The noise's slope is about 1 at its steepest, so this moves edges
    // about the Drift distance in a half-life, in frame heights a second.
    vec2 velocity = flow * uMemoryDrift * 0.01 / halfLife;
    // Where the memory now here was a step ago, as a share of the frame.
    vec2 cameFrom = vUv - velocity * uDelta * vec2(1.0 / aspect, 1.0);

    // What was remembered there, and its age.
    vec4 held = texture(uState, cameFrom);

    // Diffusion: blend toward the average of four neighbours a texel and a
    // half away. Blur grows as the square root of time; the Blur control is
    // the spread after one half-life, so the spread's square grows by
    // spread² / half-life each second. Four taps that distance away add
    // half their distance squared, times the blend, to it each step.
    float spread = uMemoryBlur * 0.01 * stateSize.y;
    float growth = spread * spread / halfLife * uDelta;
    float blend = clamp(growth * 2.0 / (1.5 * 1.5), 0.0, 1.0);
    vec2 tap = 1.5 * texel;
    vec4 around = texture(uState, cameFrom + vec2(tap.x, 0.0));
    around += texture(uState, cameFrom - vec2(tap.x, 0.0));
    around += texture(uState, cameFrom + vec2(0.0, tap.y));
    around += texture(uState, cameFrom - vec2(0.0, tap.y));
    vec3 memory = mix(held.rgb, around.rgb * 0.25, blend);
    // The age blurs too, a little, so the edge of a looked-at place is soft.
    float age = mix(held.a, around.a * 0.25, blend);

    // Toning: the colour drifts toward the tone, keeping its brightness, at
    // the decay's rate scaled by Toning. The tone is scaled to the colour's
    // own brightness so a dark place stays dark and a light one light.
    vec3 tone = toLinear(uMemoryToneColor);
    float brightness = luminance(toLinear(memory));
    vec3 toned = toDisplay(tone * brightness / max(luminance(tone), 0.001));
    memory = mix(memory, toned, 1.0 - exp(-rate * uMemoryToning * uDelta));

    // Fading: a slower pull toward the paper, a quarter of the toning's
    // speed, so shape lasts longer than colour.
    memory = mix(memory, uMemoryPaperColor, 1.0 - exp(-rate * 0.25 * uMemoryFade * uDelta));

    // A place in the state and this step, for the random numbers below.
    vec2 noisePoint = vUv * stateSize + fract(uTime * 7.31) * 113.0;

    // The memory grows older by the step's length.
    age = addAge(age, uDelta, noisePoint);

    // Attention: the present is written back in, and the age reset, as
    // strongly as attention falls here.
    float attention = attentionAt(vUv, aspect, uTime);
    float refresh = 1.0 - exp(-uMemoryRefresh * attention * uDelta);
    memory = mix(memory, texture(uInput, vUv).rgb, refresh);
    age = mix(age, 0.0, refresh);

    // Keep everything finite and in range. The colour is rounded to the
    // half-float grid at random: a step of toning or fading moves it by less
    // than the grid's spacing, so plain rounding would undo every step and a
    // still picture would never fade.
    vec3 random = vec3(hash(noisePoint + 17.1), hash(noisePoint + 41.3), hash(noisePoint + 73.9));
    memory = halfRound(clamp(memory, 0.0, 1.0), random);
    fragColor = vec4(memory, clamp(age, 0.0, MAX_AGE));
    return;
  }

  // The picture: the latest state, read at this pixel.
  vec4 state = texture(uState, vUv);

  // Output 1 is the Age field: seconds since this place was looked at.
  if (uOutput == 1) {
    fragColor = vec4(state.a, 0.0, 0.0, 1.0);
    return;
  }

  // How forgotten this place is, 0 freshly seen to 1 after a few
  // half-lives, for the grain.
  float forgotten = 1.0 - exp(-state.a / max(uMemoryHalfLife * 2.0, 1.0));

  // The grain: fine mottling where the memory has gaps, a cluster of a few
  // pixels lighter or darker, stronger the longer the place is forgotten.
  // It is fixed in place, not animated, so it reads as the surface of an old
  // print rather than noise.
  float mottle = valueNoise(gl_FragCoord.xy * 0.45 + float(uMemorySeed) * 17.0) - 0.5;
  mottle += 0.5 * (hash(gl_FragCoord.xy) - 0.5);
  vec3 light = toLinear(state.rgb);
  light *= 1.0 + mottle * uMemoryGrain * forgotten * 0.5;

  // Back to a display colour, dithered so the soft memory does not band.
  fragColor = vec4(dither(toDisplay(light), gl_FragCoord.xy), 1.0);
}
