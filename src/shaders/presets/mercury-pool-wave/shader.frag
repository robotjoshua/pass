/**
 * @name Mercury Pool Wave
 * @what Makes a pool of liquid chrome seen at a low angle, its surface
 *       folded into slow swirls and rolling waves, with hard white and black
 *       reflections and small warm glints along the edges.
 * @how  A height map is built from smooth layered noise bent by two more
 *       readings of noise (domain warping), plus a travelling wave. Its slope
 *       gives the surface's facing direction at each pixel, and the view ray
 *       is mirrored off it. The mirrored ray looks up an imaginary studio: a
 *       bright sky, a dark floor with faint grey bands, a sharp edge between
 *       them, and warm lamps near that edge, so slopes flip between white
 *       and black.
 * @interview Liquid metal is a domain-warped noise height field shaded as a
 *            perfect mirror: each pixel's reflected ray reads a high-contrast
 *            environment, so gentle changes in slope become hard black and
 *            white swirls.
 */

// Written with Claude from: "A MERCURY POOL WAVE"

#include "noise.glsl"
#include "color.glsl"

// How many swirls fit up the frame. Higher is finer.
uniform float uScale; // @ui label="Scale" group="Surface" min=0.5 max=8 step=0.1 default=1.6

// How far the noise is bent into curls. 0 leaves soft round blobs.
uniform float uSwirl; // @ui label="Swirl" group="Surface" min=0 max=2 step=0.01 default=1.0

// How steep the surface is. Higher gives more black folds.
uniform float uRelief; // @ui label="Relief" group="Surface" min=0 max=3 step=0.01 default=0.7

// How slowly the swirls drift and change shape. 0 holds them still.
uniform float uFlowSpeed; // @ui label="Drift" group="Surface" min=0 max=1 step=0.01 default=0.12

// How tall the rolling wave is against the swirls.
uniform float uWaveHeight; // @ui label="Height" group="Wave" min=0 max=1 step=0.01 default=0.3

// How fast the wave rolls toward the viewer.
uniform float uWaveSpeed; // @ui label="Speed" group="Wave" min=0 max=3 step=0.01 default=0.8

// How far the pool tips away from the viewer. 0 looks straight down.
uniform float uTilt; // @ui label="Tilt" group="View" min=0 max=0.85 step=0.01 default=0.6

// How soft the line between white and black reflections is.
uniform float uEdgeSoftness; // @ui label="Edge softness" group="Light" min=0.01 max=0.3 step=0.005 default=0.05

// The colour of the metal itself, a slightly warm silver.
uniform vec3 uMetalTint; // @ui label="Metal" group="Light" default=#e9e6e0

// The colour of the small lamps that glint along the folds.
uniform vec3 uLightColor; // @ui label="Glints" group="Light" default=#ffcf96

// How bright the glints are. 0 removes them.
uniform float uSparkleAmount; // @ui label="Glint amount" group="Light" min=0 max=2 step=0.01 default=0.8

// How much detail shows inside the dark folds: grey ribbons reflected from
// the floor. 0 leaves them flat black.
uniform float uShadowDetail; // @ui label="Shadow detail" group="Light" min=0 max=1 step=0.01 default=0.5

// How much of the incoming picture shows in the bright reflections.
uniform float uPictureReflection; // @ui label="Reflect picture" group="Light" min=0 max=1 step=0.01 default=0

// Offsets that send the two bending readings to unrelated parts of the noise.
const vec2 BEND_OFFSET_X = vec2(5.2, 1.3);
const vec2 BEND_OFFSET_Y = vec2(1.7, 9.2);

// The height of the edge between floor and sky in the imaginary studio, as
// the upward part of a ray. Flat metal reflects well above it, so it looks
// white; folds that tip away dip below it and go dark.
const float HORIZON = 0.22;

// How many lamps fit around the room and how many rows of them there are.
// Fewer rows make each lamp larger, like a soft out-of-focus bulb.
const float LAMP_COLUMNS = 8.0;
const float LAMP_ROWS = 14.0;

// A turn of about 37 degrees (a 3-4-5 triangle) so noise layers do not align.
const mat2 SMOOTH_TURN = mat2(0.8, 0.6, -0.6, 0.8);

// Smooth layered noise with only three layers, each a third as strong as
// the last. Liquid metal has big rounded forms and almost no fine grit, so
// this keeps the slopes gentle where fbm's fine layers would crinkle them.
float smoothNoise(vec2 point) {
  // The big shapes.
  float total = valueNoise(point) * 0.7;
  // A layer twice as fine, turned and shifted so its grid does not show.
  total += valueNoise(SMOOTH_TURN * point * 2.0 + 17.0) * 0.23;
  // A faint finer layer, just enough to keep the outlines from looking blobby.
  total += valueNoise(SMOOTH_TURN * point * 4.0 + 31.0) * 0.07;
  // Runs about 0 to 1.
  return total;
}

// The height of the surface at a point on the pool, in noise units.
float surfaceHeight(vec2 point, float flowTime, float waveTime) {
  // Two readings of noise, one per direction, centred on zero, that push
  // the final reading sideways; they drift in opposite directions over time.
  vec2 bend = vec2(
    smoothNoise(point * 0.7 + BEND_OFFSET_X + flowTime),
    smoothNoise(point * 0.7 + BEND_OFFSET_Y - flowTime)
  ) - 0.5;

  // The swirling body of the surface: noise read at the bent position.
  float swirl = smoothNoise(point + bend * uSwirl * 3.0 + vec2(0.0, flowTime * 0.5));

  // A long wave rolling down the frame, set slightly diagonal so it does not
  // look ruled; the bend wobbles its crest so it follows the swirls.
  float wave = sin(point.y * 1.4 + point.x * 0.4 + bend.x * 3.0 + waveTime);

  // Add the wave to the swirls at the chosen height (0.3 keeps a full wave
  // about as tall as the swirls).
  return swirl + wave * uWaveHeight * 0.3;
}

// What a reflected ray sees: a studio with a bright sky, a dark banded floor
// and warm lamps around the edge between them. Returns light.
vec3 environment(vec3 ray, vec3 picture) {
  // 0 looking at the floor, 1 looking at the sky, with a short soft edge.
  float sky = smoothstep(HORIZON - uEdgeSoftness, HORIZON + uEdgeSoftness, ray.z);

  // The sky is brightest high up and greyer near the edge, which gives the
  // white areas some shading before they tip into black.
  float skyBrightness = mix(0.35, 1.05, smoothstep(HORIZON, 0.8, ray.z));

  // A faint darker band across the sky, like a gap between softboxes, which
  // shows as thin grey ribbons inside the white.
  skyBrightness *= 1.0 - 0.35 * exp(-pow((ray.z - 0.5) / 0.04, 2.0));

  // The sky light, optionally replaced in part by the incoming picture.
  vec3 skyLight = mix(vec3(skyBrightness), toLinear(picture) * 1.1, uPictureReflection);

  // Floor bands: a few soft grey stripes by how far down the ray looks, so a
  // dark fold shows nested curved lines that follow its shape, like the
  // ripples inside the black of real mercury. 18 sets how many stripes.
  float floorBands = pow(0.5 + 0.5 * cos(ray.z * 18.0), 6.0);

  // The floor itself: near black, warm brown, a little lighter just under
  // the edge where it catches the room's light.
  float floorGlow = smoothstep(-0.3, HORIZON, ray.z) * 0.04;

  // Put the floor together; the stripes reach about a dark grey at most.
  vec3 floorLight = vec3(0.006, 0.005, 0.004) + vec3(1.0, 0.9, 0.8) * (floorGlow + floorBands * 0.06) * uShadowDetail;

  // Which way round the room the ray points, as an angle.
  float azimuth = atan(ray.x, ray.y);

  // Lay a grid over the room by angle and height; each cell may hold a lamp.
  vec2 lampGrid = vec2(azimuth * LAMP_COLUMNS, ray.z * LAMP_ROWS);

  // Which cell this ray is in, and where inside it (centred on 0).
  vec2 lampCell = floor(lampGrid);
  vec2 insideCell = fract(lampGrid) - 0.5;

  // Nudge each lamp off the cell centre so they do not line up in rows.
  insideCell -= (vec2(hash(lampCell + 3.1), hash(lampCell + 7.7)) - 0.5) * 0.4;

  // About half the cells have a lamp.
  float lampPresent = step(0.5, hash(lampCell));

  // A round spot with a soft rim, like an out-of-focus bulb.
  float lampSpot = smoothstep(0.3, 0.18, length(insideCell));

  // Lamps sit in a band around the floor's edge, so they appear as glints
  // right where white turns to black.
  float lampBand = smoothstep(-0.05, 0.08, ray.z) * smoothstep(0.42, 0.26, ray.z);

  // The lamps' light; 3 makes them brighter than the sky so they stand out.
  vec3 lamps = toLinear(uLightColor) * lampSpot * lampPresent * lampBand * uSparkleAmount * 3.0;

  // Floor or sky, with the lamps on top.
  return mix(floorLight, skyLight, sky) + lamps;
}

void main() {
  // The frame's width against its height, so the swirls stay round.
  float aspect = uResolution.x / uResolution.y;

  // How far away the pool is at this height of the frame: 1 at the bottom,
  // growing toward the top as the pool tips away.
  float depth = 1.0 / (1.0 - uTilt * vUv.y);

  // The point on the pool this pixel looks at. Further away, more of the
  // pool fits into each pixel, so the swirls shrink toward the top.
  vec2 point = vec2((vUv.x - 0.5) * aspect * depth, vUv.y * depth) * uScale;

  // Time for the slow drift of the swirls and for the rolling wave.
  float flowTime = uTime * uFlowSpeed;
  float waveTime = uTime * uWaveSpeed;

  // The step used to measure slope. It grows with distance, which softens
  // far detail like a camera's shallow focus and avoids shimmer there.
  float slopeStep = 0.02 * depth;

  // The height here and a short step right and up.
  float heightHere = surfaceHeight(point, flowTime, waveTime);
  float heightRight = surfaceHeight(point + vec2(slopeStep, 0.0), flowTime, waveTime);
  float heightUp = surfaceHeight(point + vec2(0.0, slopeStep), flowTime, waveTime);

  // The slope in each direction: rise over run.
  vec2 slope = vec2(heightRight - heightHere, heightUp - heightHere) / slopeStep;

  // The way the surface faces: straight up, tipped against the slope.
  vec3 normal = normalize(vec3(-slope * uRelief, 1.0));

  // The ray from the eye: forward up the frame and downward, steeply at the
  // bottom of the frame and at a glancing angle at the top.
  vec3 viewRay = normalize(vec3((vUv.x - 0.5) * aspect * 0.8, 1.0, -mix(1.2, 0.35, vUv.y)));

  // Mirror the ray off the surface: what a perfect mirror shows here.
  vec3 reflected = reflect(viewRay, normal);

  // The picture under this pixel, pushed by the surface's tilt like a
  // reflection, for the optional picture reflection.
  vec3 picture = texture(uInput, clamp(vUv + normal.xy * 0.15, 0.0, 1.0)).rgb;

  // Light from the studio, coloured by the metal.
  vec3 light = environment(reflected, picture) * toLinear(uMetalTint);

  // Darken the bottoms of the troughs slightly, as folds shade each other.
  light *= mix(0.8, 1.0, smoothstep(0.1, 0.5, heightHere));

  // Back to display values, dithered to keep the soft greys from banding.
  fragColor = vec4(dither(toDisplay(light), gl_FragCoord.xy), 1.0);
}
