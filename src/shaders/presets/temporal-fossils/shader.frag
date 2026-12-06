/**
 * @name Temporal Fossils
 * @what Motion turns to stone. Wherever the picture changes, the moving
 *       shapes are pressed into a slab of pale limestone and stay there as
 *       trace fossils, slowly weathering away, with the present laid
 *       faintly over the stone. A still picture is pressed in slowly by its
 *       outlines, like an engraving.
 * @how  A simulation keeps how deep the stone is pressed at each place and
 *       the colour of what pressed it. Each step adds depth where the
 *       picture differs from a few frames ago (and, far more slowly, along
 *       its outlines), saturating so it never runs away. Weathering takes
 *       depth back unevenly, by a fixed pattern of softer and harder stone,
 *       and erosion softens the walls. The picture lights the depth as a
 *       height map from one low lamp. The depth is rounded to the
 *       half-float grid at random, so slow weathering adds up instead of
 *       being lost. It is an accumulation of change, not a model of how
 *       real fossils mineralise.
 * @interview Temporal fossils integrate the difference between now and a
 *            few frames ago into a height map that weathers slowly, then
 *            light that height map as carved stone, so every movement
 *            leaves a trackway.
 * @simulate 1 0.5
 * @history 8
 * @outputs Image, Memory
 */

#include "noise.glsl"
#include "color.glsl"
#include "history.glsl"
#include "half-float.glsl"

// How hard movement presses into the stone: how quickly a moving shape
// leaves a deep print.
uniform float uFossilPressure; // @ui label="Pressure" group="Fossil" min=0 max=2 step=0.01 default=1

// How strongly the outlines of a still picture press in, slowly, so a
// picture that never moves still becomes an engraving.
uniform float uFossilEngraving; // @ui label="Engraving" group="Fossil" min=0 max=1 step=0.01 default=0.35

// How many frames back the picture is compared with to find movement. More
// frames catch slower movement and leave wider prints.
uniform float uFossilLag; // @ui label="Lag" group="Fossil" min=1 max=7 step=0.5 default=3

// The seconds a print takes to weather to half its depth.
uniform float uFossilWeathering; // @ui label="Weathering" group="Stone" min=5 max=240 step=1 default=45

// How much the walls of a print crumble and soften as it weathers.
uniform float uFossilErosion; // @ui label="Erosion" group="Stone" min=0 max=1 step=0.01 default=0.35

// How strongly the stone's relief is lit: low is a flat print, high a deep
// carving.
uniform float uFossilRelief; // @ui label="Relief" group="Stone" min=0 max=3 step=0.01 default=1.5

// How much the slab is split into separate plates by fine seams.
uniform float uFossilPlates; // @ui label="Plates" group="Stone" min=0 max=1 step=0.01 default=0.2

// The colour of the stone.
uniform vec3 uFossilStoneColor; // @ui label="Stone" group="Colour" default=#d3cbbb

// The colour of the mineral that fills a deep print.
uniform vec3 uFossilMineralColor; // @ui label="Mineral" group="Colour" default=#7d6e5a

// How much of the colour of what made a print stains the stone.
uniform float uFossilStain; // @ui label="Stain" group="Colour" min=0 max=1 step=0.01 default=0.2

// How strongly the present picture shows over the stone.
uniform float uFossilPresent; // @ui label="Present" group="Colour" min=0 max=1 step=0.01 default=0.12

// Picks another grain in the stone, another weathering pattern and other
// plates.
uniform int uFossilSeed; // @ui label="Seed" group="Stone" min=0 max=999 default=5

// The deepest a print can be, in the state's units. Depth saturates toward
// it, so pressure can never push it past.
const float MAX_DEPTH = 1.5;

// The direction the lamp comes from: up and to the left, low over the slab,
// so carving casts a clear shade. Already of length 1.
const vec3 LAMP = vec3(-0.5, 0.6, 0.6245);

// The pattern of harder and softer stone, 0.5 to 1.5: soft stone weathers
// faster, so prints wear away unevenly, in pits and patches.
float softness(vec2 point) {
  // Two octaves of smooth noise, fixed in place.
  return 0.5 + fbm(point * 9.0 + float(uFossilSeed) * 4.1) * 1.4;
}

// The slab's plates: returns the distance to the nearest seam between two
// plates (in frame heights) in x and a number for the plate in y.
vec2 plateAt(vec2 point) {
  // Plates are the cells of a jittered grid about a third of the frame
  // across, each owning the points nearest its centre (a Voronoi diagram).
  vec2 scaled = point * 2.2;
  vec2 cell = floor(scaled);
  // The nearest and second nearest centres, and the nearest one's number.
  float nearest = 10.0;
  float second = 10.0;
  float number = 0.0;
  for (int row = -1; row <= 1; row++) {
    for (int column = -1; column <= 1; column++) {
      // A neighbouring cell and its centre, placed at random inside it.
      vec2 neighbour = cell + vec2(float(column), float(row));
      vec2 jitter = vec2(hash(neighbour + float(uFossilSeed)), hash(neighbour.yx + 7.0 + float(uFossilSeed)));
      float distanceToCentre = length(neighbour + 0.15 + 0.7 * jitter - scaled);
      // Keep the two smallest distances.
      if (distanceToCentre < nearest) {
        second = nearest;
        nearest = distanceToCentre;
        number = hash(neighbour * 1.7 + 3.0);
      } else if (distanceToCentre < second) {
        second = distanceToCentre;
      }
    }
  }
  // Half the gap between the two distances is about the distance to the
  // seam between them; back to frame heights.
  return vec2((second - nearest) * 0.5 / 2.2, number);
}

void main() {
  // Width divided by height, so distances are the same both ways.
  float aspect = uResolution.x / uResolution.y;

  // State (RGBA16F, half the frame each way):
  //   r   depth of the print, 0..MAX_DEPTH
  //   gba the colour of what pressed it, display values 0..1
  if (uStep >= 0) {
    // The state's size, and one texel as a share of the frame.
    vec2 stateSize = vec2(textureSize(uState, 0));
    vec2 texel = 1.0 / stateSize;

    // The outlines of the present picture: how fast its brightness changes,
    // measured a texel and a half either side (a central difference).
    vec2 reach = 1.5 * texel;
    float right = luminance(texture(uInput, vUv + vec2(reach.x, 0.0)).rgb);
    float left = luminance(texture(uInput, vUv - vec2(reach.x, 0.0)).rgb);
    float up = luminance(texture(uInput, vUv + vec2(0.0, reach.y)).rgb);
    float down = luminance(texture(uInput, vUv - vec2(0.0, reach.y)).rgb);
    // A difference of a fifth between the two sides is a clear edge.
    float outline = smoothstep(0.03, 0.2, length(vec2(right - left, up - down)));

    // The present colour here.
    vec3 now = texture(uInput, vUv).rgb;

    if (uStep == 0) {
      // The slab starts with the faintest trace of the picture's outlines,
      // so the first frame already shows where the engraving will come.
      fragColor = vec4(outline * uFossilEngraving * 0.25, now);
      return;
    }

    // Movement: the present against the kept frame some frames back. A
    // difference of a fifth is a clear movement.
    vec3 before = pastFrame(vUv, uFossilLag).rgb;
    float movement = smoothstep(0.02, 0.2, length(now - before));

    // The print as it was, and its four neighbours, for the erosion.
    vec4 held = texture(uState, vUv);
    vec4 around = texture(uState, vUv + vec2(texel.x, 0.0)) + texture(uState, vUv - vec2(texel.x, 0.0));
    around += texture(uState, vUv + vec2(0.0, texel.y)) + texture(uState, vUv - vec2(0.0, texel.y));

    // Erosion: the walls slump toward their neighbours, a share each second.
    float slump = 1.0 - exp(-uFossilErosion * 2.0 * uDelta);
    float depth = mix(held.r, around.r * 0.25, slump);

    // Weathering: depth halves in the Weathering time, faster in soft stone.
    vec2 point = vec2(vUv.x * aspect, vUv.y);
    float weatherRate = 0.6931 / max(uFossilWeathering, 1.0) * softness(point);
    depth *= exp(-weatherRate * uDelta);

    // Pressing: movement presses fast, outlines slowly (a fifteenth as
    // fast), and both ease off as the print nears its deepest, so it
    // saturates.
    float press = movement * uFossilPressure * 4.5 + outline * uFossilEngraving * 0.3;
    float added = press * uDelta * (1.0 - depth / MAX_DEPTH);
    depth += added;

    // The print keeps the colour of what pressed it, mixed in by how much of
    // the depth is new.
    vec3 remembered = mix(held.gba, now, clamp(added / max(depth, 0.01) * 2.0, 0.0, 1.0));

    // Keep it finite and in range. The depth is then rounded to the
    // half-float grid at random: a step of weathering takes away less than
    // the grid's spacing, so plain rounding would undo it and a print would
    // never wear away. The random number is new for each cell and step:
    // the cell's own, mixed with the step's number.
    float random = hash(vec2(hash(gl_FragCoord.xy + 11.3), float(uStep)));
    // The depth in range, rounded with it.
    float storedDepth = halfRound(clamp(depth, 0.0, MAX_DEPTH), random);
    // Store the depth and the colour.
    fragColor = vec4(storedDepth, clamp(remembered, 0.0, 1.0));
    return;
  }

  // The picture. The state at this pixel, and one texel of it.
  vec2 stateSize = vec2(textureSize(uState, 0));
  vec2 texel = 1.0 / stateSize;
  vec4 state = texture(uState, vUv);

  // How strongly this place is remembered, 0 to 1: a print half as deep as
  // it can be is vivid.
  float strength = clamp(state.r / (MAX_DEPTH * 0.5), 0.0, 1.0);

  // Output 1 is the Memory field: the colour of what made the print, and
  // how strongly the stone remembers it.
  if (uOutput == 1) {
    fragColor = vec4(state.gba, strength);
    return;
  }

  // The slope of the slab: depth either side, a texel apart. The surface is
  // the depth taken away, so a print is a hollow.
  float right = texture(uState, vUv + vec2(texel.x, 0.0)).r;
  float left = texture(uState, vUv - vec2(texel.x, 0.0)).r;
  float up = texture(uState, vUv + vec2(0.0, texel.y)).r;
  float down = texture(uState, vUv - vec2(0.0, texel.y)).r;
  // The height falls by the depth; its slope per frame height is the
  // difference over two texels' width in frame heights. Relief scales it,
  // and the hundredth keeps a full print a gentle hollow, not a cliff.
  vec2 slope = -vec2(right - left, up - down) / (2.0 * texel.y) * uFossilRelief * 0.01;

  // The plate this pixel is on, and how near a seam.
  vec2 point = vec2(vUv.x * aspect, vUv.y);
  vec2 plate = plateAt(point);
  // Each plate is tilted very slightly its own way, so neighbouring plates
  // catch the lamp a little differently.
  float plateAngle = plate.y * 6.2832;
  slope += vec2(cos(plateAngle), sin(plateAngle)) * 0.06 * uFossilPlates;

  // The stone's grain: a fine roughness added to the slope, so the surface
  // is not perfectly smooth.
  vec2 grainPoint = point * 160.0 + float(uFossilSeed) * 13.0;
  slope += (vec2(valueNoise(grainPoint), valueNoise(grainPoint + 31.0)) - 0.5) * 0.25;

  // The surface's facing direction from its slope, and how squarely it
  // faces the lamp. Some light always comes from the room around.
  vec3 facing = normalize(vec3(-slope, 1.0));
  float lit = 0.25 + 0.95 * max(dot(facing, LAMP), 0.0);

  // The bottom of a hollow gets less of the room's light: compare the depth
  // here with the average a few texels around.
  float wider = texture(uState, vUv + vec2(4.0, 3.0) * texel).r + texture(uState, vUv - vec2(4.0, 3.0) * texel).r;
  wider += texture(uState, vUv + vec2(-3.0, 4.0) * texel).r + texture(uState, vUv - vec2(-3.0, 4.0) * texel).r;
  float cavity = clamp((state.r - wider * 0.25) * 0.8, 0.0, 0.5);
  lit *= 1.0 - cavity;

  // The stone's own colour, mottled by slow variations in the rock and a
  // few faint bedding lines running across the slab.
  vec3 stone = toLinear(uFossilStoneColor);
  float mottle = fbm(point * 4.0 + float(uFossilSeed) * 2.3);
  float bedding = 0.5 + 0.5 * sin((point.y + 0.04 * fbm(point * 2.0)) * 70.0);
  stone *= 0.86 + 0.28 * mottle - 0.04 * bedding;

  // A print is filled with darker mineral the deeper it goes, stained by
  // the colour of what pressed it, kept to a quiet earthy share.
  vec3 stain = toLinear(state.gba);
  vec3 mineral = mix(toLinear(uFossilMineralColor), stain * 0.8 + toLinear(uFossilMineralColor) * 0.2, uFossilStain);
  vec3 surface = mix(stone, mineral, smoothstep(0.05, 1.2, state.r) * 0.75);

  // The lamp lights the surface.
  vec3 light = surface * lit;

  // The seams between plates: a thin dark line with a lighter lip beside it.
  float seamWidth = 0.0016;
  float seam = 1.0 - smoothstep(seamWidth * 0.5, seamWidth * 1.5, plate.x);
  float lip = smoothstep(seamWidth, seamWidth * 2.5, plate.x) * (1.0 - smoothstep(seamWidth * 2.5, seamWidth * 4.0, plate.x));
  light *= 1.0 - uFossilPlates * (0.6 * seam - 0.08 * lip);

  // The present, faintly, laid over the stone like a reflection on it.
  vec3 present = toLinear(texture(uInput, vUv).rgb);
  light = mix(light, present, uFossilPresent);

  // Back to a display colour, dithered so the smooth stone does not band.
  fragColor = vec4(dither(toDisplay(light), gl_FragCoord.xy), 1.0);
}
