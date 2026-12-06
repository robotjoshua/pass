/**
 * @name Digital Sediment
 * @what Time laid down as rock. The picture is cut into strata, and each
 *       stratum shows it from a moment further in the past than the one
 *       above it, so movement is sheared across the layers. Older layers
 *       are pressed thinner, weathered toward mineral tones and shifted a
 *       little, with fine grain and sharp bedding lines between them. The
 *       layers slowly sink as new ones are laid on top.
 * @how  A slit scan: each pixel finds which stratum it lies in from its
 *       depth, with each layer a set share thinner than the one above
 *       (compaction), folded by smooth noise and sinking at a steady rate.
 *       The layer's number sets how many frames back to read. The kept
 *       frames reach only about half a second, so layers deeper than that
 *       read a long exposure instead: a simulation keeps, at each place, a
 *       running average of the picture over a time as long as the layer is
 *       old, which is a blur of the past rather than one moment of it,
 *       rounded to the half-float grid at random so its slow changes add
 *       up. The present's fine detail is carried into every layer,
 *       because the kept frames are smaller than the picture.
 * @interview Digital sediment is a slit scan on a compacting stack of
 *            layers: depth picks a stratum, the stratum picks how far back
 *            to read, and below the reach of the kept frames a running
 *            average stands in for the deep past.
 * @simulate 1 0.5
 * @history 32
 */

#include "noise.glsl"
#include "color.glsl"
#include "history.glsl"
#include "half-float.glsl"

// Which way the strata run: rows that deepen downward, columns that deepen
// to the right, or rings that grow older toward the centre.
uniform int uSedimentDirection; // @ui label="Direction" group="Strata" options="Rows,Columns,Rings" default=0

// How many strata fill the frame.
uniform int uSedimentLayers; // @ui label="Layers" group="Strata" min=3 max=40 default=14

// How much thinner each layer is than the one above it. 0 keeps them all
// the same; high presses the old layers into thin bands.
uniform float uSedimentCompaction; // @ui label="Compaction" group="Strata" min=0 max=1 step=0.01 default=0.45

// How many frames older each layer is than the one above it.
uniform float uSedimentLayerFrames; // @ui label="Frames a layer" group="Time" min=0.5 max=12 step=0.5 default=3

// How many new layers are laid down a minute, which is how fast the strata
// sink. 0 holds them still.
uniform float uSedimentDeposition; // @ui label="Deposition" group="Time" min=0 max=12 step=0.1 default=3

// How much the strata are folded, as a share of the frame.
uniform float uSedimentFolding; // @ui label="Folding" group="Strata" min=0 max=0.2 step=0.001 default=0.035

// How far each layer has slid sideways against its neighbours, as a share of
// the frame.
uniform float uSedimentShift; // @ui label="Shift" group="Strata" min=0 max=0.05 step=0.0005 default=0.016

// How far old layers weather toward the mineral tone.
uniform float uSedimentWeathering; // @ui label="Weathering" group="Look" min=0 max=1 step=0.01 default=0.55

// The tone weathered layers take on.
uniform vec3 uSedimentMineralColor; // @ui label="Mineral" group="Look" default=#9a8a72

// How dark the bedding lines between strata are.
uniform float uSedimentBedding; // @ui label="Bedding" group="Look" min=0 max=1 step=0.01 default=0.3

// How strong the fine sand grain in each layer is.
uniform float uSedimentGrain; // @ui label="Grain" group="Look" min=0 max=1 step=0.01 default=0.35

// Picks other folds, shifts and grain.
uniform int uSedimentSeed; // @ui label="Seed" group="Strata" min=0 max=999 default=4

// The frame rate the delay is turned into seconds at for the long
// exposures: kept frames are counted in frames, and most screens draw 60.
const float ASSUMED_FRAME_RATE = 60.0;

// Where a pixel lies in the strata.
struct Stratum {
  float depth;    // how far down the pile, 0 the surface to 1 the bottom
  vec2 foldPoint; // where the folding noise is read: the position along the strata
  float layer;    // which layer from the top, 0 the newest, with its fraction
  float number;   // a number that stays with a layer as it sinks
  float framesAgo; // how many frames back the layer shows
};

// Find the stratum at a position on the frame.
Stratum stratumAt(vec2 uv, float aspect, float time) {
  Stratum stratum;
  // This position in frame heights, from the centre.
  vec2 centred = (uv - 0.5) * vec2(aspect, 1.0);
  if (uSedimentDirection == 1) {
    // Columns: older to the right.
    stratum.depth = uv.x;
    stratum.foldPoint = vec2(centred.y * 1.6, 0.0);
  } else if (uSedimentDirection == 2) {
    // Rings: the rim is the newest, the centre the oldest. The rim is the
    // far corner, so every pixel is inside the pile.
    float rim = length(vec2(aspect, 1.0) * 0.5);
    stratum.depth = 1.0 - length(centred) / rim;
    // Along a ring is round it: a point on a circle, so the folds meet
    // where the angle wraps.
    float angle = atan(centred.y, centred.x);
    stratum.foldPoint = vec2(cos(angle), sin(angle)) * 0.9;
  } else {
    // Rows: older further down.
    stratum.depth = 1.0 - uv.y;
    stratum.foldPoint = vec2(centred.x * 1.6, 0.0);
  }

  // Folding: the whole pile bends up and down along its length, by slow
  // smooth noise, so the strata run in gentle waves.
  float seed = float(uSedimentSeed) * 3.7;
  float fold = fbm(stratum.foldPoint + vec2(seed, seed * 0.5)) - 0.45;
  // A finer, smaller wiggle as well, so a bedding line is never a clean
  // curve but the ragged top of a bed of sand.
  float wiggle = valueNoise(stratum.foldPoint * 22.0 + seed) - 0.5;
  float depth = clamp(stratum.depth + fold * uSedimentFolding * 4.0 + wiggle * 0.006, 0.0, 1.0);

  // Compaction: each layer is a set share of the one above. The layer at a
  // depth is found by undoing that growing sum, a logarithm.
  float count = float(uSedimentLayers);
  float ratio = 1.0 - uSedimentCompaction * 0.25;
  float layer;
  if (ratio > 0.999) {
    // No compaction: equal layers.
    layer = depth * count;
  } else {
    // The sum of `count` layers shrinking by `ratio` fills the frame, so
    // the depth is that share of the full sum; solve for the layer.
    float total = 1.0 - pow(ratio, count);
    layer = log(max(1.0 - depth * total, 1e-6)) / log(ratio);
  }

  // Deposition: every layer sinks, a new one appearing at the surface. The
  // share of the way to the next layer is taken off the layer count, so a
  // boundary moves deeper as it grows.
  float laid = time * uSedimentDeposition / 60.0;
  float sinking = fract(laid);
  float local = layer - sinking;
  // The layer from the top, whole, and a number that stays with it: the
  // count of layers laid so far, less how far down this one is.
  float index = floor(local);
  stratum.layer = local + sinking;
  stratum.number = floor(laid) - index;
  // The layer's age: frames per layer, for how far it has sunk.
  stratum.framesAgo = max(index + sinking, 0.0) * uSedimentLayerFrames;
  return stratum;
}

void main() {
  // Width divided by height.
  float aspect = uResolution.x / uResolution.y;

  // State (RGBA16F, half the frame each way):
  //   rgb the long exposure: a running average of the picture over a time
  //       as long as the layer here is old, display values 0..1
  //   a   unused
  if (uStep == 0) {
    // The long exposure starts as the picture itself.
    fragColor = vec4(texture(uInput, vUv).rgb, 1.0);
    return;
  }
  if (uStep > 0) {
    // The layer here, and how long ago in seconds it was laid.
    Stratum stratum = stratumAt(vUv, aspect, uTime);
    float seconds = max(stratum.framesAgo / ASSUMED_FRAME_RATE, 0.05);
    // A running average over that many seconds: each step moves a share
    // toward the present, the share for the step's length.
    vec3 held = texture(uState, vUv).rgb;
    vec3 now = texture(uInput, vUv).rgb;
    vec3 average = mix(held, now, 1.0 - exp(-uDelta / seconds));
    // The average in range, rounded to the half-float grid at random: a
    // long exposure moves by less than the grid's spacing in one step, so
    // plain rounding would undo every step and a deep layer would never
    // catch up with the picture. Each channel has a random number of its
    // own, new for every cell and step: the cell's own, mixed with the
    // step's number.
    vec3 random = vec3(hash(vec2(hash(gl_FragCoord.xy + 17.1), float(uStep))), hash(vec2(hash(gl_FragCoord.xy + 41.3), float(uStep))), hash(vec2(hash(gl_FragCoord.xy + 73.9), float(uStep))));
    // Each channel rounded with its own number.
    vec3 storedAverage = halfRound(clamp(average, 0.0, 1.0), random);
    // Store it.
    fragColor = vec4(storedAverage, 1.0);
    return;
  }

  // The picture. Find this pixel's stratum.
  Stratum stratum = stratumAt(vUv, aspect, uTime);

  // A random number for this layer, fixed for as long as it exists.
  float layerHash = hash(vec2(stratum.number, float(uSedimentSeed) + 0.5));
  float layerHashB = hash(vec2(stratum.number + 0.37, float(uSedimentSeed) + 7.0));

  // The layer has slid sideways a little against the others: along the
  // strata, which for rows is across the frame.
  float slide = (layerHash - 0.5) * 2.0 * uSedimentShift;
  vec2 shift = uSedimentDirection == 1 ? vec2(0.0, slide) : vec2(slide, 0.0);
  // For rings, the slide is a small turn about the centre.
  vec2 uv = vUv + shift;
  if (uSedimentDirection == 2) {
    vec2 centred = (vUv - 0.5) * vec2(aspect, 1.0);
    float turn = slide * 4.0;
    centred = mat2(cos(turn), sin(turn), -sin(turn), cos(turn)) * centred;
    uv = centred / vec2(aspect, 1.0) + 0.5;
  }

  // The picture from the layer's moment. The kept frames are smaller than
  // the picture, so the present's own fine detail (the present less its
  // kept copy) is added back, which keeps a still picture sharp.
  float framesAgo = stratum.framesAgo;
  vec3 present = texture(uInput, uv).rgb;
  vec3 keptNow = pastFrame(uv, 0.0).rgb;
  vec3 detail = present - keptNow;
  vec3 past = pastFrame(uv, framesAgo).rgb;

  // Deeper than the kept frames reach, the long exposure takes over,
  // blending in from about four fifths of the ring to twice its length.
  float ring = float(historyLength());
  float deep = smoothstep(ring * 0.8, ring * 2.0, framesAgo);
  vec3 exposure = texture(uState, uv).rgb;
  past = mix(past, exposure, deep);
  // The present's detail belongs only where the layer's moment looks like
  // the present; where the picture has moved since, it would be a ghost.
  float moved = smoothstep(0.04, 0.2, length(past - keptNow));
  vec3 picture = past + detail * (1.0 - moved);

  // As light, for the weathering and shading.
  vec3 light = toLinear(clamp(picture, 0.0, 1.0));

  // Weathering: older layers lose colour and lean toward the mineral tone,
  // keeping their brightness. The share grows with the layer's depth.
  float age = clamp(stratum.layer / max(float(uSedimentLayers) - 1.0, 1.0), 0.0, 1.0);
  float weather = uSedimentWeathering * smoothstep(0.0, 1.0, age);
  vec3 mineral = toLinear(uSedimentMineralColor);
  vec3 toned = mineral * luminance(light) / max(luminance(mineral), 0.001);
  light = mix(light, toned, weather * 0.85);
  // And they lose contrast, settling toward the mineral's own brightness.
  light = mix(light, mineral * 0.6, weather * 0.25);

  // Each layer is a little lighter or darker than its neighbours, the way
  // beds of different sand differ.
  light *= 1.0 + (layerHashB - 0.5) * 0.4 * (0.3 + uSedimentWeathering);

  // Grain: fine sand, coarser in some layers than others.
  float grainSize = mix(0.6, 1.6, layerHashB);
  float sand = hash(floor(gl_FragCoord.xy / grainSize) + stratum.number * 13.0) - 0.5;
  sand += 0.6 * (valueNoise(gl_FragCoord.xy * 0.35 / grainSize + stratum.number * 7.0) - 0.5);
  light *= 1.0 + sand * uSedimentGrain * 0.22;

  // Bedding lines: where one layer meets the next. The distance to the
  // nearest boundary is measured in layers, and fwidth turns a pixel's step
  // into layers, so the line is about a pixel and a half wide anywhere.
  float edge = abs(fract(stratum.layer - fract(uTime * uSedimentDeposition / 60.0) + 0.5) - 0.5);
  float pixelInLayers = max(fwidth(stratum.layer), 1e-5);
  float line = 1.0 - smoothstep(0.6, 1.6, edge / pixelInLayers);
  // A thin lighter lip just under each line, where the next bed starts.
  float lip = smoothstep(1.6, 2.4, edge / pixelInLayers) * (1.0 - smoothstep(2.4, 3.6, edge / pixelInLayers));
  light *= 1.0 - uSedimentBedding * (0.7 * line - 0.12 * lip);

  // Back to a display colour, dithered.
  fragColor = vec4(dither(toDisplay(light), gl_FragCoord.xy), 1.0);
}
