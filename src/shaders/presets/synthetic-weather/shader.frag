/**
 * @name Synthetic Weather
 * @what Weather seen from above, over the picture read as a landscape: its
 *       light places are high ground. Moist air blows across it, rises over
 *       the high ground and cools into clouds, which drift downwind, cast
 *       soft shadows and let fall rain, or snow where it is cold enough, and
 *       clear again as the air sinks beyond the hills.
 * @how  The air is a map of humidity and temperature carried along a wind
 *       by semi-Lagrangian advection (each cell takes what the wind brought
 *       from upwind). Temperature is kept as potential temperature, which
 *       does not change as air rises, and the real temperature is that less
 *       9.8 degrees a kilometre of the ground's height, so air climbing the
 *       picture's bright places cools. Water above the saturation amount
 *       (Tetens' formula) condenses into cloud and warms the air by its
 *       latent heat; cloud above a threshold turns into rain that falls
 *       out. The stored quantities are rounded to the half-float grid at
 *       random, so their slow changes add up. A simplification: the wind
 *       is not solved but prescribed, a steady drift plus slow swirls of
 *       curl noise, turned aside by the slopes; there is no vertical
 *       layering of the air.
 * @interview Air is advected over the picture as terrain, cooling 9.8
 *            degrees for every kilometre it is lifted, so water condenses
 *            into clouds over the bright high ground, releases latent heat
 *            and rains out, and the clouds clear on the lee side.
 * @simulate 2 0.25
 * @outputs Image, Temperature, Velocity
 */

#include "noise.glsl"
#include "color.glsl"
#include "half-float.glsl"

// Which way the wind blows, in turns from the left toward the right
// (0 blows across to the right, 0.25 upward).
uniform float uWeatherWindDirection; // @ui label="Direction" group="Wind" min=0 max=1 step=0.005 default=0.04

// How fast the wind carries the air, in frame heights a second.
uniform float uWeatherWindSpeed; // @ui label="Speed" group="Wind" min=0 max=0.2 step=0.001 default=0.035

// How strong the slow swirls in the wind are, against its drift.
uniform float uWeatherTurbulence; // @ui label="Swirl" group="Wind" min=0 max=1 step=0.01 default=0.4

// How tall the brightest ground stands, in kilometres. Higher ground
// lifts and cools the air more.
uniform float uWeatherRelief; // @ui label="Relief" group="Ground" min=0 max=4 step=0.01 default=1.6

// The air's temperature at sea level, in degrees Celsius.
uniform float uWeatherTemperature; // @ui label="Temperature" group="Air" min=-15 max=30 step=0.1 default=11

// How moist the arriving air is, as a share of what it could hold at sea
// level.
uniform float uWeatherHumidity; // @ui label="Humidity" group="Air" min=0.2 max=1 step=0.01 default=0.72

// How much cloud water it takes before rain forms, in grams a kilogram.
// Lower rains more readily.
uniform float uWeatherRainThreshold; // @ui label="Rain onset" group="Air" min=0.1 max=3 step=0.01 default=0.9

// Picks a different pattern of moist and dry air and of swirls.
uniform int uWeatherSeed; // @ui label="Seed" group="Air" min=0 max=999 default=8

// How dense the clouds look for their water.
uniform float uWeatherCloudDensity; // @ui label="Cloud density" group="Picture" min=0 max=3 step=0.01 default=1.2

// How dark the clouds' shadows are on the ground.
uniform float uWeatherShadow; // @ui label="Shadow" group="Picture" min=0 max=1 step=0.01 default=0.5

// How clearly rain and snow are drawn.
uniform float uWeatherPrecipitation; // @ui label="Rain and snow" group="Picture" min=0 max=1 step=0.01 default=0.5

// The colour of the lit tops of the clouds.
uniform vec3 uWeatherCloudColor; // @ui label="Cloud" group="Colour" default=#f4f3f0

// The colour of the clouds' shaded undersides.
uniform vec3 uWeatherCloudShade; // @ui label="Cloud shade" group="Colour" default=#8a8f98

// How hard the pointer blows moist air in where it is: a passing squall.
// 0 ignores the pointer.
uniform float uWeatherPointer; // @ui label="Pointer" group="Wind" min=0 max=1 step=0.01 default=0.5

// How fast the air's temperature falls as it rises, in degrees a
// kilometre: the dry adiabatic lapse rate of the Earth's atmosphere.
const float LAPSE_RATE = 9.8;

// How much one gram of condensing water warms a kilogram of air, in
// degrees: latent heat of vaporisation (2.5 million joules a kilogram)
// over the heat capacity of air (1005 joules a kilogram and degree).
const float LATENT_WARMING = 2.49;

// The direction the sun shines from, across the map: the upper left.
const vec2 SUN = vec2(-0.6, 0.8);

// How much water air can hold before it condenses, in grams a kilogram,
// at a temperature in degrees Celsius: Tetens' formula for the saturation
// vapour pressure, at sea-level pressure.
float saturation(float celsius) {
  // Below -40 nothing much changes, and the formula's divisor stays far
  // from zero.
  float temperature = max(celsius, -40.0);
  return 3.8 * exp(17.27 * temperature / (temperature + 237.3));
}

// The picture's brightness at a place, softened over a small disc so hard
// edges in the picture become slopes.
float softBrightness(vec2 place, float aspect) {
  // The middle and four points about a sixtieth of the frame away.
  vec2 reach = vec2(0.016 / aspect, 0.016);
  float total = 2.0 * luminance(textureLod(uInput, place, 0.0).rgb);
  total += luminance(textureLod(uInput, place + vec2(reach.x, 0.0), 0.0).rgb);
  total += luminance(textureLod(uInput, place - vec2(reach.x, 0.0), 0.0).rgb);
  total += luminance(textureLod(uInput, place + vec2(0.0, reach.y), 0.0).rgb);
  total += luminance(textureLod(uInput, place - vec2(0.0, reach.y), 0.0).rgb);
  return total / 6.0;
}

// The ground's height at a place, 0-1: the picture's brightness against
// the average brightness of the land around it (a ring a sixth of the
// frame away), so a bright picture is not one high plateau and a dark one
// not a plain: the brighter places are the hills wherever they are.
float groundHeight(vec2 place, float aspect) {
  // The softened brightness here.
  float here = softBrightness(place, aspect);
  // The average brightness on a ring of eight points around it.
  float around = 0.0;
  for (int index = 0; index < 8; index++) {
    // Eight directions an eighth of a turn apart, round on screen.
    float angle = float(index) * 0.7853982;
    vec2 offset = vec2(cos(angle) / aspect, sin(angle)) * 0.16;
    around += luminance(textureLod(uInput, place + offset, 0.0).rgb);
  }
  around /= 8.0;
  // Mid height where the place matches its surroundings, up to the top
  // where it is much brighter; the overall level counts a little too.
  return clamp(0.35 + 1.4 * (here - around) + 0.3 * (here - 0.5), 0.0, 1.0);
}

// The wind at a place and time, in frame heights a second. `slope` is the
// ground's slope there in kilometres a frame height.
vec2 windAt(vec2 place, float time, float aspect, vec2 slope) {
  // The steady drift.
  float angle = uWeatherWindDirection * 6.2831853;
  vec2 drift = vec2(cos(angle), sin(angle)) * uWeatherWindSpeed;
  // Swirls: the curl of slowly drifting smooth noise, a stream function
  // whose contour lines the air follows, so the swirls never pile air up.
  vec2 point = vec2(place.x * aspect, place.y) * 2.2 - drift * time * 2.2 + float(uWeatherSeed) * 1.37;
  float gap = 0.05;
  float right = valueNoise(point + vec2(gap, 0.0) + time * 0.02);
  float left = valueNoise(point - vec2(gap, 0.0) + time * 0.02);
  float up = valueNoise(point + vec2(0.0, gap) + time * 0.02);
  float down = valueNoise(point - vec2(0.0, gap) + time * 0.02);
  vec2 swirl = vec2(up - down, left - right) / (2.0 * gap);
  vec2 wind = drift + swirl * uWeatherTurbulence * uWeatherWindSpeed * 0.6;
  // Steep ground turns the wind aside: the part of it blowing straight up
  // a slope is weakened, more on steeper slopes.
  float steepness = length(slope);
  if (steepness > 0.0001) {
    vec2 uphill = slope / steepness;
    float into = max(dot(wind, uphill), 0.0);
    wind -= uphill * into * clamp(steepness * 0.08, 0.0, 0.6);
  }
  return wind;
}

// The moisture the air arrives with at a place and time, in grams a
// kilogram: the humidity control of what sea-level air holds, in slowly
// passing moist and dry bands.
float arrivingMoisture(vec2 place, float time, float aspect) {
  float angle = uWeatherWindDirection * 6.2831853;
  vec2 drift = vec2(cos(angle), sin(angle)) * uWeatherWindSpeed;
  // Bands carried along with the wind, so they are fixed in the moving air.
  vec2 point = (vec2(place.x * aspect, place.y) - drift * time) * 1.6 + float(uWeatherSeed) * 3.1;
  float bands = 0.75 + 0.5 * fbm(point);
  return uWeatherHumidity * saturation(uWeatherTemperature) * bands;
}

// A random number from 0 to 1 for this cell of the state and this step, a
// different one for each salt, for rounding stored values at random.
float stepRandom(float salt) {
  // The cell's own random number, moved by the salt, mixed with the step's
  // number so it is new every step.
  return hash(vec2(hash(gl_FragCoord.xy + salt * 7.31), float(uStep)));
}

void main() {
  // State (RGBA16F, a quarter of the frame each way):
  //   r water vapour, grams a kilogram, 0..40
  //   g potential temperature, degrees Celsius, -60..60
  //   b cloud water, grams a kilogram, 0..10
  //   a rain falling, grams a kilogram, 0..10
  // State 2:
  //   r ground height 0..1   gb its slope, kilometres a frame height   a snow on the ground 0..1
  ivec2 size = textureSize(uState, 0);
  vec2 sizeCells = vec2(size);
  float aspect = sizeCells.x / sizeCells.y;

  // Step 0: clear air arriving everywhere, and the ground measured.
  if (uStep == 0) {
    vec2 place = gl_FragCoord.xy / sizeCells;
    // The ground's height and slope from a cell either side.
    vec2 cell = 1.0 / sizeCells;
    float height = groundHeight(place, aspect);
    vec2 slope = vec2(groundHeight(place + vec2(cell.x, 0.0), aspect) - groundHeight(place - vec2(cell.x, 0.0), aspect),
      groundHeight(place + vec2(0.0, cell.y), aspect) - groundHeight(place - vec2(0.0, cell.y), aspect)) * 0.5 * sizeCells.y * uWeatherRelief;
    // Air at the arriving moisture and temperature, no cloud, no rain.
    fragColor = vec4(arrivingMoisture(place, 0.0, aspect) * 0.9, uWeatherTemperature, 0.0, 0.0);
    fragState2 = vec4(height, slope, 0.0);
    return;
  }

  // Later steps: carry the air along, then let the water change phase.
  if (uStep > 0) {
    vec2 place = gl_FragCoord.xy / sizeCells;
    vec4 ground = texture(uState2, place);
    // Every sixteenth step the ground is measured again, so a moving
    // picture moves its hills.
    if (uStep % 16 == 0) {
      vec2 cell = 1.0 / sizeCells;
      ground.r = groundHeight(place, aspect);
      ground.gb = vec2(groundHeight(place + vec2(cell.x, 0.0), aspect) - groundHeight(place - vec2(cell.x, 0.0), aspect),
        groundHeight(place + vec2(0.0, cell.y), aspect) - groundHeight(place - vec2(0.0, cell.y), aspect)) * 0.5 * sizeCells.y * uWeatherRelief;
    }

    // The wind here, and where the air now here was one step ago, as a
    // place in the frame (the wind is in frame heights, so x is divided by
    // the aspect).
    vec2 wind = windAt(place, uTime, aspect, ground.gb);
    vec2 cameFrom = place - wind * uDelta * vec2(1.0 / aspect, 1.0);
    // The air brought from there. Beyond the frame's edge, fresh air
    // arrives: its moisture and the sea-level temperature, nothing else.
    vec4 air = texture(uState, cameFrom);
    bool outside = any(lessThan(cameFrom, vec2(0.0))) || any(greaterThan(cameFrom, vec2(1.0)));
    if (outside) {
      air = vec4(arrivingMoisture(cameFrom, uTime, aspect), uWeatherTemperature, 0.0, 0.0);
    }
    float vapour = air.r;
    float potential = air.g;
    float cloud = air.b;
    float rain = air.a;

    // The pointer blows moist air in around it: a passing squall. Ignored
    // at the centre, where it rests before it ever moves.
    vec2 fromCentre = uMouse - 0.5;
    if (uWeatherPointer > 0.0 && dot(fromCentre, fromCentre) > 0.000004) {
      vec2 toPointer = (place - uMouse) * vec2(aspect, 1.0);
      vapour += uWeatherPointer * 6.0 * exp(-dot(toPointer, toPointer) / 0.004) * uDelta;
    }

    // Slowly, the air everywhere tends back to the arriving air: the
    // ground and the sea give and take moisture and heat. About a
    // twentieth a second.
    float settle = 1.0 - exp(-uDelta * 0.05);
    vapour = mix(vapour, arrivingMoisture(place, uTime, aspect), settle);
    potential = mix(potential, uWeatherTemperature, settle);

    // The real temperature: potential temperature less the cooling from
    // the climb to the ground's height.
    float celsius = potential - LAPSE_RATE * ground.r * uWeatherRelief;
    float holds = saturation(celsius);

    // Condensation: vapour past saturation becomes cloud, quickly (a fifth
    // of the excess a tenth of a second), and warms the air. Cloud in
    // unsaturated air evaporates the same way and cools it.
    float rate = 1.0 - exp(-uDelta * 2.0);
    float excess = vapour - holds;
    float condensed = excess > 0.0 ? excess * rate : -min(cloud, -excess * rate);
    vapour -= condensed;
    cloud += condensed;
    potential += LATENT_WARMING * condensed;

    // Rain: cloud water past the onset turns into rain at a share a
    // second, and the rain falls out of the air at a share a second.
    float rainForms = max(cloud - uWeatherRainThreshold, 0.0) * (1.0 - exp(-uDelta * 0.6));
    cloud -= rainForms;
    rain += rainForms;
    rain *= exp(-uDelta * 0.8);

    // Snow lies where it falls on cold ground and thaws slowly elsewhere.
    float snowfall = rain * step(celsius, 0.5) * uDelta * 0.6;
    float thaw = step(1.5, celsius) * uDelta * 0.02;
    ground.a = clamp(ground.a + snowfall - thaw, 0.0, 1.0);

    // Keep every quantity in its range, then round it to the half-float
    // grid at random: settling, thawing and the fall of rain change it by
    // less than the grid's spacing in one step, so plain rounding would undo
    // every step and they would never happen. Each quantity has a random
    // number of its own, new for every cell and step.
    // Vapour, potential temperature and cloud water, each rounded with its own.
    vec3 storedAir = halfRound(vec3(clamp(vapour, 0.0, 40.0), clamp(potential, -60.0, 60.0), clamp(cloud, 0.0, 10.0)), vec3(stepRandom(1.0), stepRandom(2.0), stepRandom(3.0)));
    // Rain falling, rounded the same way.
    float storedRain = halfRound(clamp(rain, 0.0, 10.0), stepRandom(4.0));
    // Snow on the ground, rounded the same way. The ground's height and
    // slope are measured afresh, not added up, so they are kept as they are.
    ground.a = halfRound(ground.a, stepRandom(5.0));
    // Store them.
    fragColor = vec4(storedAir, storedRain);
    fragState2 = ground;
    return;
  }

  // The picture. The air and the ground here, smoothly read.
  vec4 air = texture(uState, vUv);
  vec4 ground = texture(uState2, vUv);
  float celsius = air.g - LAPSE_RATE * ground.r * uWeatherRelief;

  // Temperature output: on the field's scale, where 0 is a room at 20
  // degrees and 0.5 is boiling water at 100, so a degree is 1/160.
  if (uOutput == 1) {
    fragColor = vec4((celsius - 20.0) / 160.0, 0.0, 0.0, 1.0);
    return;
  }
  // Velocity output: the wind, in frame heights a second.
  if (uOutput == 2) {
    fragColor = vec4(windAt(vUv, uTime, aspect, ground.gb), 0.0, 1.0);
    return;
  }

  // The ground: the picture, with a faint hill shading from the slope so
  // the high ground reads as relief.
  vec3 light = toLinear(texture(uInput, vUv).rgb);
  float hillshade = clamp(dot(ground.gb, SUN) * 0.004, -0.12, 0.12);
  light *= 1.0 + hillshade;
  // Snow lies white on the cold high ground.
  light = mix(light, vec3(0.86, 0.88, 0.9), smoothstep(0.1, 0.8, ground.a) * 0.85);
  // Rain darkens the ground it wets.
  light *= 1.0 - 0.25 * smoothstep(0.0, 0.6, air.a);

  // The simulation gives the clouds' large shapes; their fine texture,
  // the heaped tufts of a cumulus seen from above, is drawn here from
  // fractal noise carried along with the drift, about eight tufts to a
  // frame height.
  float angle = uWeatherWindDirection * 6.2831853;
  vec2 drift = vec2(cos(angle), sin(angle)) * uWeatherWindSpeed;
  vec2 tuftPoint = (vec2(vUv.x * aspect, vUv.y) - drift * uTime) * 8.0 + float(uWeatherSeed) * 5.3;
  float tufts = fbm(tuftPoint);

  // The clouds' depth: how much light their water stops, broken into
  // tufts, thinner at the edges of a cloud than in its middle.
  float water = air.b * uWeatherCloudDensity;
  float depth = max(water * (0.35 + 1.3 * tufts) - 0.15, 0.0) * 1.6;
  float cover = 1.0 - exp(-depth);

  // Their shadow, cast on the ground away from the sun: the cloud a short
  // way toward the sun from here shades this place.
  vec2 towardSun = SUN * vec2(1.0 / aspect, 1.0) * 0.03;
  float shading = texture(uState, vUv + towardSun).b * uWeatherCloudDensity;
  light *= 1.0 - uWeatherShadow * (1.0 - exp(-shading));

  // Rain and snow, drawn as soft fine marks moving with the wind and
  // falling: streaks where it is above freezing, flakes below.
  float falling = smoothstep(0.02, 0.5, air.a) * uWeatherPrecipitation;
  if (falling > 0.0) {
    vec2 point = vec2(vUv.x * aspect, vUv.y) * uResolution.y;
    if (celsius > 0.5) {
      // Rain: the frame turned to the slant of falling drops, cut into
      // thin lanes, each with short dashes sliding along it.
      vec2 slant = normalize(vec2(0.35, -1.0));
      vec2 along = vec2(dot(point, slant), dot(point, vec2(-slant.y, slant.x)));
      float lane = floor(along.y / 5.0);
      float dash = fract((along.x + uTime * 350.0) / (60.0 + 40.0 * hash(vec2(lane, 2.0))) + hash(vec2(lane, 1.0)));
      float streak = smoothstep(0.9, 1.0, dash) * (1.0 - smoothstep(0.2, 0.5, abs(fract(along.y / 5.0) - 0.5)));
      light = mix(light, vec3(0.8, 0.83, 0.88), streak * falling * 0.22);
    } else {
      // Snow: flakes on a drifting grid, each nudged within its cell.
      vec2 drifted = point / 9.0 + vec2(uTime * 2.0, uTime * 5.0);
      vec2 flakeCell = floor(drifted);
      vec2 flakeAt = vec2(hash(flakeCell), hash(flakeCell + 7.0)) * 0.6 + 0.2;
      float flake = 1.0 - smoothstep(0.08, 0.16, length(fract(drifted) - flakeAt));
      flake *= step(0.5, hash(flakeCell + 3.0));
      light = mix(light, vec3(0.95), flake * falling * 0.7);
    }
  }

  // The clouds themselves: lit tops where thin or facing the sun, a
  // shaded grey where deep.
  float selfShade = exp(-shading * 0.5) * (0.75 + 0.5 * tufts);
  vec3 cloudLight = mix(toLinear(uWeatherCloudShade), toLinear(uWeatherCloudColor), clamp(0.25 + 0.75 * selfShade, 0.0, 1.0));
  light = mix(light, cloudLight, cover * 0.92);

  // Back to display values, dithered.
  fragColor = vec4(dither(toDisplay(light), gl_FragCoord.xy), 1.0);
}
