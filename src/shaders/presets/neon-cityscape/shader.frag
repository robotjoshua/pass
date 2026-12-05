/**
 * @name Neon Cityscape
 * @what Draws a dense city at night across wet ground: layers of dark
 *       buildings with lit windows, neon signs glowing in the haze and
 *       their stretched reflections in the street, seen through an old
 *       camera and a worn tape, with colour fringes, scanlines and
 *       tracking noise.
 * @how  The first draw builds the city from five layers of buildings, far
 *       to near. Each layer is a row of cells, and random numbers fixed by
 *       the cell decide a building's width and height, which windows are
 *       lit and whether it carries a sign. Signs are drawn from the
 *       distance to simple shapes, a bright core with a glow that fades
 *       with distance. The second draw mirrors that picture below the
 *       street line and smears it downward for the wet ground. The third
 *       is the camera and the tape: it reads the picture several times
 *       along each line to separate the colours, smear them and shift the
 *       lines, then lays a screen's scanlines and phosphor stripes over it.
 * @interview The city is procedural layers of hashed cells with distance
 *            field signs, rendered once to a texture, so the wet ground
 *            and the tape can each be a cheap second draw that reads that
 *            texture many times instead of drawing the city again.
 * @iterate 2
 */

#include "noise.glsl"
#include "color.glsl"

// How closely the buildings are packed: higher gives more, narrower
// buildings and finer windows.
uniform float uNeonDensity; // @ui label="Density" group="Form" min=0.5 max=2 step=0.01 default=1

// How many buildings carry a sign. 0 leaves only the windows.
uniform float uNeonSigns; // @ui label="Signs" group="Form" min=0 max=1 step=0.01 default=0.55

// Picks one city: the seed rearranges every building, window and sign.
uniform int uNeonSeed; // @ui label="Seed" group="Form" min=0 max=999 default=31

// The three colours the signs are lit in.
uniform vec3 uNeonColorA; // @ui label="Sign A" group="Colour" default=#ff3558
uniform vec3 uNeonColorB; // @ui label="Sign B" group="Colour" default=#2ad4c6
uniform vec3 uNeonColorC; // @ui label="Sign C" group="Colour" default=#ffae52

// How thick the air is: more haze lifts the far buildings out of the dark
// and widens the glow around every sign.
uniform float uNeonHaze; // @ui label="Haze" group="Light" min=0 max=1 step=0.01 default=0.5

// How strongly the wet street mirrors the city. 0 is dry asphalt.
uniform float uNeonWetGround; // @ui label="Wet ground" group="Light" min=0 max=1 step=0.01 default=0.75

// How much rain falls through the light.
uniform float uNeonRain; // @ui label="Rain" group="Light" min=0 max=1 step=0.01 default=0.3

// How fast the camera drifts along the street. 0 holds it still.
uniform float uNeonDrift; // @ui label="Camera drift" group="Motion" min=0 max=2 step=0.01 default=0.5

// How far the pointer slides the camera sideways. 0 ignores it.
uniform float uNeonPointer; // @ui label="Pointer" group="Motion" min=0 max=1 step=0.01 default=0.4

// How far the red and blue parts of the picture are pulled apart, as a
// cheap lens does toward the edges of the frame.
uniform float uNeonSeparation; // @ui label="Separation" group="Style" min=0 max=1 step=0.01 default=0.3

// How much of an old screen is laid over the picture: scanlines, phosphor
// stripes, a slight bulge and darker corners.
uniform float uNeonScreen; // @ui label="Screen" group="Style" min=0 max=1 step=0.01 default=0.35

// How worn the tape is: smeared colour, jittering lines, tracking bars
// and noise.
uniform float uNeonTapeWear; // @ui label="Tape wear" group="Style" min=0 max=1 step=0.01 default=0.25

// How high up the frame the street meets the buildings.
const float STREET_LINE = 0.27;

// How many layers of buildings there are, far to near.
const int LAYER_COUNT = 5;

// How many readings the wet ground and the tape take. Each is a texture
// read, and fewer leave the smears slightly banded.
#if PASS_QUALITY == 1
const int REFLECTION_TAPS = 16; // high: a smooth downward smear
const int CHROMA_TAPS = 6; // high: a smooth colour smear along the line
#else
const int REFLECTION_TAPS = 7; // low: a coarser smear
const int CHROMA_TAPS = 3; // low: a coarser colour smear
#endif

// A random number 0-1 for one decision about one cell of one layer. The
// seed is folded in, so a new seed is a new city.
float decide(float cell, float layer, float which) {
  return hash(vec2(cell + which * 57.0, layer * 13.0 + float(uNeonSeed) + which));
}

// The distance from a point to a rectangle with rounded corners, centred
// on the origin. Negative inside.
float roundedBox(vec2 point, vec2 halfSize, float corner) {
  // How far the point is beyond the rectangle that the corners' centres
  // make.
  vec2 beyond = abs(point) - halfSize + corner;
  // Outside that, the distance to its nearest edge or corner; inside, the
  // depth under the nearest edge. Taking the corner radius off rounds it.
  return length(max(beyond, 0.0)) + min(max(beyond.x, beyond.y), 0.0) - corner;
}

// The distance from a point to the straight line between two points.
float strokeDistance(vec2 point, vec2 start, vec2 end) {
  // How far along the stroke the nearest point is, 0 to 1.
  vec2 along = end - start;
  float share = clamp(dot(point - start, along) / max(dot(along, along), 1e-6), 0.0, 1.0);
  return length(point - start - along * share);
}

// The distance from a point to an invented character: a few of six
// strokes on a small grid, chosen by the bits of `pattern`. The grid is
// `reach` wide and tall either side of the centre.
float glyphDistance(vec2 point, int pattern, float reach) {
  // Farther than anything until a stroke is found.
  float nearest = 1e5;
  // Three strokes across: the top, the middle and the bottom.
  for (int row = 0; row < 3; row++) {
    if (((pattern >> row) & 1) == 1) {
      float height = float(row - 1) * reach;
      nearest = min(nearest, strokeDistance(point, vec2(-reach, height), vec2(reach, height)));
    }
  }
  // Three strokes down: the left, the centre and the right.
  for (int column = 0; column < 3; column++) {
    if (((pattern >> (column + 3)) & 1) == 1) {
      float across = float(column - 1) * reach;
      nearest = min(nearest, strokeDistance(point, vec2(across, -reach), vec2(across, reach)));
    }
  }
  return nearest;
}

// The light of one sign at a point. `point` is measured from the sign's
// centre, `size` is its scale, `kind` 0-1 picks its shape and `variety`
// 0-1 its details. `pixel` is the size of one pixel.
vec3 signLight(vec2 point, float size, float kind, float variety, vec3 color, float pixel) {
  // The distance to the sign's glowing tubes, and how much flat light a
  // panel sign gives off across its face.
  float tubes;
  float panel = 0.0;

  if (kind < 0.34) {
    // A tall blade sign: a rounded outline with a column of four invented
    // characters inside.
    vec2 halfSize = vec2(0.3, 1.25) * size;
    float outline = roundedBox(point, halfSize, size * 0.12);
    tubes = abs(outline);
    // The characters are only worked out for pixels inside the outline.
    if (outline < 0.0) {
      // Each character has a cell 0.6 of the size tall; find which one
      // this point is in, and the point within it.
      float pitch = size * 0.58;
      float slot = clamp(floor(point.y / pitch + 2.0), 0.0, 3.0);
      vec2 inSlot = vec2(point.x, point.y - (slot - 1.5) * pitch);
      // Six random bits choose the strokes; adding bit 1 and bit 4 makes
      // sure no character is empty.
      int pattern = int(hash(vec2(slot + 3.0, variety * 91.0)) * 64.0) | 18;
      tubes = min(tubes, glyphDistance(inSlot, pattern, size * 0.15));
    }
  } else if (kind < 0.62) {
    // A wide frame sign: a rounded outline with two lines of dashes inside,
    // like lines of writing.
    vec2 halfSize = vec2(1.15, 0.46) * size;
    float outline = roundedBox(point, halfSize, size * 0.1);
    tubes = abs(outline);
    if (outline < 0.0) {
      // The upper line is longer than the lower by a random amount.
      float upperEnd = mix(0.1, 0.8, variety) * size;
      float lowerEnd = mix(0.8, -0.2, variety) * size;
      tubes = min(tubes, strokeDistance(point, vec2(-0.8, 0.16) * size, vec2(upperEnd, 0.16 * size)));
      tubes = min(tubes, strokeDistance(point, vec2(-0.8, -0.16) * size, vec2(lowerEnd, -0.16 * size)));
    }
  } else if (kind < 0.82) {
    // A ring sign: a circle with a bar or a smaller circle inside it.
    float fromCentre = length(point);
    tubes = abs(fromCentre - size * 0.62);
    if (variety < 0.5) {
      tubes = min(tubes, strokeDistance(point, vec2(-0.3, 0.0) * size, vec2(0.3, 0.0) * size));
    } else {
      tubes = min(tubes, abs(fromCentre - size * 0.3));
    }
  } else {
    // A panel sign: a lit board with a thin tube round its edge. Bands of
    // brightness cross its face slowly, as on an advertising screen.
    float outline = roundedBox(point, vec2(0.95, 0.6) * size, size * 0.05);
    tubes = abs(outline);
    // The bands are six across, and move one band every eight seconds.
    float bands = 0.55 + 0.45 * sin(point.x / size * 9.0 + variety * 20.0 + uTime * 0.8);
    panel = smoothstep(pixel, -pixel, outline) * bands * 0.5;
  }

  // The tube itself: a core as thin as about a pixel and a half, nearly
  // white, as a real tube is too bright for a camera to hold its colour.
  float halfWidth = max(size * 0.03, pixel * 0.9);
  float core = smoothstep(halfWidth + pixel, halfWidth - pixel * 0.3, tubes);
  // Its glow: a tight halo, and a wide one that the haze makes.
  float halo = 0.55 * exp(-tubes / (size * 0.16));
  float mist = (0.1 + 0.5 * uNeonHaze) * exp(-tubes / (size * 0.9));

  // Add the three together, with the panel's flat light.
  return mix(color, vec3(1.0), 0.6) * core * 3.0 + color * (halo + mist * 0.5 + panel);
}

// How far a cell of a layer is from the middle of the avenue the camera
// looks down, in frame heights. Each layer was slid sideways by its own
// offset so the layers do not line up; this takes that offset off again.
float fromAvenue(float cell, float layerNumber, float cellWidth) {
  return abs((cell + 0.5) * cellWidth - layerNumber * 7.31);
}

// How high a cell's building rises above the street, in frame heights.
float roofHeight(float cell, float layerNumber, float nearness, float cellWidth) {
  // Far layers reach higher up the frame, so the skyline builds toward
  // the back; the nearest are lower and bulkier.
  float tallest = mix(0.62, 0.46, nearness);
  // The skyline dips toward the avenue, as the buildings along a street
  // seem to when looking down it.
  float dip = mix(0.55, 1.0, smoothstep(0.05, 0.6, fromAvenue(cell, layerNumber, cellWidth)));
  return mix(0.1, tallest, decide(cell, layerNumber, 2.0)) * dip;
}

// Whether a cell has no building. A few lots are empty in every layer,
// and the nearer layers leave the avenue itself open: the nearest stands
// back 0.45 frame heights to each side of its middle.
bool isEmpty(float cell, float layerNumber, float nearness, float cellWidth) {
  bool lot = decide(cell, layerNumber, 3.0) < mix(0.05, 0.3, nearness);
  bool avenue = fromAvenue(cell, layerNumber, cellWidth) < 0.45 * nearness * nearness;
  return lot || avenue;
}

// The colour of the air: what the haze glows with. It is a dim mix of the
// three sign colours on a blue-black night.
vec3 airColor() {
  // The signs' average, as light.
  vec3 signs = (toLinear(uNeonColorA) + toLinear(uNeonColorB) + toLinear(uNeonColorC)) / 3.0;
  return vec3(0.0035, 0.006, 0.016) + signs * 0.02;
}

// The first draw: the city above the street line, as light. `place` is
// across the frame from the centre and up from the bottom, in frame
// heights; `pixel` is one pixel in the same units.
vec3 city(vec2 place, float pixel) {
  // How far the camera has moved sideways: a slow sway, 0.5 frame heights
  // each way, plus the pointer. A sine keeps it in range for ever.
  float camera = sin(uTime * uNeonDrift * 0.05) * 0.5 + (uMouse.x - 0.5) * uNeonPointer * 0.5;

  // How high above the street this pixel is.
  float above = place.y - STREET_LINE;

  // The air's own glow.
  vec3 air = airColor();
  // The sky: nearly black overhead, lifting toward the street where the
  // city's light is caught by the haze.
  vec3 color = vec3(0.001, 0.0015, 0.004) + air * (0.3 + 1.4 * uNeonHaze) * exp(-above * 3.2);
  // Low cloud, lit faintly from below by the city, so the sky is not a
  // flat gradient. The noise is read stretched sideways into long banks.
  float cloud = fbm(vec2(place.x * 1.3 + camera * 0.05, place.y * 4.5) + float(uNeonSeed));
  color += air * uNeonHaze * 1.2 * smoothstep(0.35, 0.75, cloud) * exp(-above * 1.6);

  for (int layer = 0; layer < LAYER_COUNT; layer++) {
    float layerNumber = float(layer);
    // 0 for the farthest layer, 1 for the nearest.
    float nearness = layerNumber / float(LAYER_COUNT - 1);

    // The width of one building's cell: narrow far away, wide close up.
    float cellWidth = mix(0.05, 0.24, nearness * nearness) / uNeonDensity;
    // Nearer layers slide faster as the camera moves, which is what gives
    // the picture depth. Each layer also starts at a different place.
    float across = place.x + camera * mix(0.12, 1.0, nearness) + layerNumber * 7.31;
    // Which cell this pixel is in, and where inside it, 0 to 1.
    float cell = floor(across / cellWidth);
    float inCell = fract(across / cellWidth);

    // The building: half its width as a share of the cell, and its height.
    float halfWidth = mix(0.3, 0.49, decide(cell, layerNumber, 1.0));
    float roof = roofHeight(cell, layerNumber, nearness, cellWidth);
    // Some cells are empty lots, which opens gaps to see the layers behind.
    bool empty = isEmpty(cell, layerNumber, nearness, cellWidth);

    // The distance to the building's outline, negative inside: a tower
    // with, on some, a narrower block set back on its roof.
    float side = (abs(inCell - 0.5) - halfWidth) * cellWidth;
    float outline = max(side, above - roof);
    if (decide(cell, layerNumber, 4.0) > 0.5) {
      float upperSide = (abs(inCell - 0.5) - halfWidth * 0.55) * cellWidth;
      outline = min(outline, max(upperSide, above - roof * 1.18));
    }
    // 1 inside the building, with one soft pixel at its edge.
    float building = empty ? 0.0 : smoothstep(pixel, -pixel, outline);

    // The wall: nearly black close up; far away the haze between here and
    // there lifts it toward the colour of the air.
    vec3 wall = mix(air * (0.25 + 1.3 * uNeonHaze), vec3(0.0012, 0.0014, 0.002), nearness * 0.75 + 0.25);
    // Walls catch a little of the street's light low down.
    wall += air * 0.5 * exp(-above * 9.0);

    // Each wall is a slightly different dark from the next.
    wall *= 0.6 + 0.8 * decide(cell, layerNumber, 15.0);

    // The windows: a grid across the wall.
    float pitch = mix(0.0055, 0.015, nearness) / sqrt(uNeonDensity);
    // A whole number of windows fits across the wall.
    float wallWidth = 2.0 * halfWidth * cellWidth;
    float columns = max(floor(wallWidth / pitch), 1.0);
    // Offices have long bands of glass on each floor; flats have separate
    // upright windows. Each building is one or the other.
    bool office = decide(cell, layerNumber, 14.0) < 0.35;
    vec2 windowSize = vec2(wallWidth / columns, pitch * (office ? 1.1 : 1.5));
    // Where this pixel is on the wall, from its bottom left corner.
    vec2 onWall = vec2((inCell - 0.5 + halfWidth) * cellWidth, above);
    vec2 window = floor(onWall / windowSize);
    vec2 inWindow = fract(onWall / windowSize);
    // Each building keeps a different share of its windows lit, most of
    // them few. Now and then a whole floor is lit, as an office is.
    float share = decide(cell, layerNumber, 5.0);
    float litShare = 0.04 + 0.5 * share * share;
    if (hash(vec2(window.y, cell + layerNumber * 31.0)) < 0.09) {
      litShare = 0.85;
    }
    // Three random numbers for this one window: whether it is lit, how
    // bright, and how warm.
    // In an office three windows side by side share one switch.
    vec2 switched = office ? vec2(floor(window.x / 3.0), window.y) : window;
    vec2 windowKey = switched + vec2(cell * 17.0, layerNumber * 29.0 + float(uNeonSeed));
    float lit = step(hash(windowKey), litShare);
    float brightness = hash(windowKey + 41.0);
    float warmth = hash(windowKey + 83.0);
    // The glass covers the middle of the window's cell; one pixel of
    // softness at each edge.
    vec2 soft = pixel / windowSize;
    // An office's glass runs nearly the full width of its cell, so the
    // windows join into bands; a flat's is narrower and taller.
    vec2 margin = office ? vec2(0.04, 0.3) : vec2(0.27, 0.2);
    vec2 glass = smoothstep(margin - soft, margin + soft, inWindow) *
      smoothstep(1.0 - margin + soft, 1.0 - margin - soft, inWindow);
    float pane = glass.x * glass.y * lit;
    // Windows smaller than about two pixels would flicker as the camera
    // moves, so far walls take their windows' average glow instead.
    float detail = clamp(windowSize.x / pixel * 0.5 - 0.75, 0.0, 1.0);
    pane = mix(litShare * 0.3, pane, detail);
    // Warm lamps in flats, cold tubes in offices, with a few the other way
    // round; all dimmer in the far layers. Windows stay well below the
    // signs in brightness, so the signs carry the picture.
    vec3 lamp = (warmth < 0.15) != office ? vec3(0.6, 0.78, 1.0) : vec3(1.0, 0.66, 0.36);
    wall += lamp * pane * (0.06 + 0.5 * brightness * brightness) * mix(0.2, 0.5, nearness);

    // Lay this layer's buildings over what is behind them.
    color = mix(color, wall, building);

    // The signs hang in front of their own layer's walls. The three
    // nearest layers carry them. A sign's glow spills into the cells
    // beside its own, so each pixel looks at three cells.
    if (layer >= 2) {
      for (int offset = -1; offset <= 1; offset++) {
        float signCell = cell + float(offset);
        // Whether this cell's building has a sign at all.
        bool present = decide(signCell, layerNumber, 6.0) < uNeonSigns &&
          !isEmpty(signCell, layerNumber, nearness, cellWidth);
        if (present) {
          // The sign's size, and its place: somewhere across the wall and
          // between a third and two thirds of the way up it.
          float size = cellWidth * mix(0.13, 0.22, decide(signCell, layerNumber, 7.0));
          float signRoof = roofHeight(signCell, layerNumber, nearness, cellWidth);
          vec2 centre = vec2(
            (signCell + 0.5 + (decide(signCell, layerNumber, 8.0) - 0.5) * 0.5) * cellWidth,
            STREET_LINE + signRoof * mix(0.3, 0.72, decide(signCell, layerNumber, 9.0))
          );
          // One of the three colours.
          float pick = decide(signCell, layerNumber, 10.0);
          vec3 signColor = toLinear(pick < 0.4 ? uNeonColorA : pick < 0.75 ? uNeonColorB : uNeonColorC);
          // A few signs have a failing tube: they dip about twelve times
          // a second, at random.
          float flicker = 1.0;
          if (decide(signCell, layerNumber, 11.0) < 0.12) {
            flicker = 0.55 + 0.45 * step(0.35, hash(vec2(floor(uTime * 12.0), signCell)));
          }
          color += signLight(
            vec2(across, place.y) - centre,
            size,
            decide(signCell, layerNumber, 12.0),
            decide(signCell, layerNumber, 13.0),
            signColor,
            pixel
          ) * flicker * mix(0.45, 1.0, nearness);
        }
      }
    }

    // The air between this layer and the next adds a little of its glow.
    color += air * uNeonHaze * 0.18 * exp(-above * 4.0);
  }

  // Street lamps along the far kerb: a row of small sodium lights just
  // above the street line, one every 0.13 frame heights, each with a
  // soft glow. They move with the middle layer.
  float lampAlong = place.x + camera * 0.55;
  vec2 fromStreetLamp = vec2((fract(lampAlong / 0.13) - 0.5) * 0.13, above - 0.022);
  float streetLamp = exp(-dot(fromStreetLamp, fromStreetLamp) * 60000.0) * 2.5 +
    exp(-dot(fromStreetLamp, fromStreetLamp) * 2500.0) * (0.06 + 0.12 * uNeonHaze);
  // One lamp in four is out, and the rest differ a little in brightness,
  // so the row does not read as a ruled line of dots.
  float lampNumber = floor(lampAlong / 0.13);
  float lampPower = step(0.25, hash(vec2(lampNumber, float(uNeonSeed) + 71.0))) *
    (0.5 + 0.5 * hash(vec2(lampNumber, float(uNeonSeed) + 77.0)));
  color += vec3(1.0, 0.6, 0.26) * streetLamp * lampPower;

  // A passing light: every eleven seconds a vehicle crosses the far side
  // of the street, its lamps low over the ground.
  float crossing = fract(uTime / 11.0 + float(uNeonSeed) * 0.37);
  // It crosses in the first half of each cycle, from well outside one edge
  // of the frame to well outside the other.
  float lampAcross = mix(-1.6, 1.6, crossing * 2.0);
  vec2 fromLamp = vec2(place.x - lampAcross, (above - 0.012) * 2.5);
  // A small warm white lamp with a soft glow round it, gone in the second
  // half.
  float lampGlow = exp(-dot(fromLamp, fromLamp) * 4000.0) * 2.5 + exp(-dot(fromLamp, fromLamp) * 220.0) * 0.08;
  color += vec3(1.0, 0.86, 0.66) * lampGlow * step(crossing, 0.5);

  // Rain: thin slanted streaks that catch the city's glow. Two sheets of
  // it, one finer and fainter for depth.
  for (int sheet = 0; sheet < 2; sheet++) {
    // How fine this sheet is: 150 streaks across a frame height, or 260.
    float fineness = sheet == 0 ? 150.0 : 260.0;
    // Lean the columns a little, as wind does.
    float column = floor((place.x + place.y * 0.12) * fineness);
    // Only some columns hold a drop at any moment.
    float holds = step(0.72, hash(vec2(column, float(sheet) + 5.0)));
    // The drop falls: its place repeats up the frame and moves down with
    // time, each column at its own speed.
    float fall = fract(place.y * 2.2 + uTime * (1.7 + hash(vec2(column, 9.0))) + hash(vec2(column, 3.0)));
    // A short streak with a soft head and tail.
    float streak = smoothstep(0.0, 0.03, fall) * smoothstep(0.1, 0.03, fall);
    color += (air * 3.0 + 0.003) * streak * holds * uNeonRain * (sheet == 0 ? 0.5 : 0.25);
  }

  return color;
}

// The second draw: the city as stored, with the wet street below it.
vec3 street() {
  // Above the street line the picture is the city, unchanged.
  if (vUv.y >= STREET_LINE) {
    return texture(uIterated, vUv).rgb;
  }

  // How far below the street line this pixel is, 0 at the line and 1 at
  // the bottom of the frame: the nearer to the bottom, the nearer the
  // ground is to the camera.
  float below = (STREET_LINE - vUv.y) / STREET_LINE;
  // The ground as seen from above: its distance from the camera grows
  // without end toward the street line, and its width with it.
  float distanceAway = 1.0 / max(below, 0.02);
  vec2 ground = vec2((vUv.x - 0.5) * distanceAway * 2.0, distanceAway);

  // Puddles: patches where the water lies flat and mirrors cleanly.
  // Elsewhere the asphalt is only damp and its reflection is dull.
  float puddle = smoothstep(0.42, 0.6, fbm(ground * vec2(0.9, 0.35) + float(uNeonSeed)));
  // The asphalt's grain pushes the reflection sideways a little.
  float grain = valueNoise(ground * vec2(9.0, 2.0)) - 0.5;
  float sideways = grain * 0.004 * (1.0 - 0.7 * puddle);

  // The mirror image: the city read the same height above the street line
  // as this pixel is below it, smeared downward. Rough wet ground
  // stretches every light into a streak toward the camera, so the
  // readings spread over a height that grows with distance below the line.
  vec3 mirrored = vec3(0.0);
  float weightSum = 0.0;
  // A random start for each pixel hides the steps between readings.
  float jitter = hash(gl_FragCoord.xy) - 0.5;
  for (int tap = 0; tap < REFLECTION_TAPS; tap++) {
    // 0 to 1 across the readings.
    float along = (float(tap) + 0.5 + jitter) / float(REFLECTION_TAPS);
    // On damp asphalt the readings run from 0.5 to 1.2 times this
    // pixel's depth, so a light at one height is drawn out to twice that
    // depth below the line. A puddle keeps close to a true mirror.
    float stretch = 1.0 + mix(-0.5, 0.2, along) * (1.0 - 0.75 * puddle);
    vec2 source = vec2(vUv.x + sideways, STREET_LINE + (STREET_LINE - vUv.y) * stretch);
    // Readings near the middle of the smear count most.
    float weight = 1.0 - abs(along - 0.5) * 1.6;
    mirrored += texture(uIterated, clamp(source, vec2(0.0, STREET_LINE), vec2(1.0))).rgb * weight;
    weightSum += weight;
  }
  mirrored /= weightSum;

  // Water mirrors more strongly at a glancing angle, which is the far
  // ground near the street line, and less underfoot.
  float glancing = mix(0.3, 0.95, pow(1.0 - below, 2.0));
  float mirror = uNeonWetGround * glancing * mix(0.35, 1.0, puddle);

  // The asphalt itself: nearly black, lit a little by the air above it.
  vec3 asphalt = vec3(0.0015, 0.0017, 0.002) + airColor() * 0.12 * (1.0 - below);
  // Its grain shows faintly where it is not under water.
  asphalt *= 0.7 + 0.6 * valueNoise(ground * vec2(60.0, 12.0)) * (1.0 - puddle);

  return asphalt + mirrored * mirror;
}

// One reading of the tape at a place in the frame: the picture with its
// brightness slightly softened and its colour smeared along the line, as
// a tape does because it records colour with far less detail than
// brightness.
vec3 tapeRead(vec2 place) {
  // One pixel of the frame, as a share of it.
  vec2 pixel = 1.0 / uResolution;
  // The sharp picture here.
  vec3 sharp = texture(uIterated, clamp(place, 0.0, 1.0)).rgb;
  if (uNeonTapeWear <= 0.0) {
    return sharp;
  }

  // Brightness: softened with a reading a pixel and a half to each side.
  float reach = 1.5 * uNeonTapeWear * uResolution.y / 1080.0;
  vec3 softened = sharp * 0.5 +
    texture(uIterated, clamp(place - vec2(reach * pixel.x, 0.0), 0.0, 1.0)).rgb * 0.25 +
    texture(uIterated, clamp(place + vec2(reach * pixel.x, 0.0), 0.0, 1.0)).rgb * 0.25;

  // Colour: the average of readings trailing off to the left, up to 2
  // percent of the frame's width away, so colour lags behind brightness.
  vec3 smeared = vec3(0.0);
  for (int tap = 0; tap < CHROMA_TAPS; tap++) {
    float behind = (float(tap) + 0.5) / float(CHROMA_TAPS) * 0.02 * uNeonTapeWear;
    smeared += texture(uIterated, clamp(place - vec2(behind, 0.0), 0.0, 1.0)).rgb;
  }
  smeared /= float(CHROMA_TAPS);

  // Keep the softened picture's brightness and take the smeared one's
  // colour: the smeared colour is scaled until it is as bright. The
  // smallest brightness allowed keeps the division safe in the dark.
  float wanted = luminance(softened);
  vec3 recoloured = smeared * (wanted / max(luminance(smeared), 0.0005));
  // In the dark there is no colour to scale, so the softened picture is
  // used as it is.
  return mix(softened, recoloured, smoothstep(0.0005, 0.004, luminance(smeared)));
}

void main() {
  // The first draw makes the city.
  if (uIteration == 0) {
    // Across from the centre and up from the bottom, in frame heights.
    vec2 place = vec2((vUv.x - 0.5) * uResolution.x / uResolution.y, vUv.y);
    fragColor = vec4(city(place, 1.0 / uResolution.y), 1.0);
    return;
  }

  // The second lays the wet street under it.
  if (uIteration < uIterations) {
    fragColor = vec4(street(), 1.0);
    return;
  }

  // The third is the camera, the tape and the screen.

  // The screen's bulge: push each point away from the centre by an amount
  // that grows toward the corners, as a curved tube shows a picture.
  vec2 fromCentre = vUv * 2.0 - 1.0;
  fromCentre *= 1.0 + uNeonScreen * 0.045 * dot(fromCentre.yx, fromCentre.yx);
  vec2 place = fromCentre * 0.5 + 0.5;

  // Where the bulged picture ends: 1 inside it, falling to 0 over the last
  // hundredth of the frame, measured before the tape shifts any line.
  vec2 edge = smoothstep(vec2(1.0), vec2(1.0) - 0.01, abs(place * 2.0 - 1.0));

  // The tape's lines. A tape holds about 240 lines a field; every effect
  // below works a line at a time.
  float line = floor(place.y * 240.0);
  // The moment, counted in the tape's thirty frames a second, so the
  // noise changes at the tape's rate and not the screen's.
  float tick = floor(uTime * 30.0);

  // Jitter: each line sits a hair to the left or right of where it should.
  float shift = (hash(vec2(line, tick)) - 0.5) * 0.0025 * uNeonTapeWear;
  // The tracking bar: a band that rolls slowly up the frame, inside which
  // the lines tear sideways.
  float barCentre = fract(uTime * 0.045 + float(uNeonSeed) * 0.13);
  float inBar = smoothstep(0.05, 0.0, abs(place.y - barCentre)) * uNeonTapeWear;
  shift += inBar * (hash(vec2(line, tick + 7.0)) - 0.3) * 0.03;
  // Head switching: the lowest lines of the frame are bent to one side,
  // where the tape's two heads hand over.
  float switching = smoothstep(0.045, 0.0, place.y) * uNeonTapeWear;
  shift += switching * (0.02 + 0.02 * hash(vec2(line, tick + 13.0)));
  place.x += shift;

  // Colour separation: red is read a little outward from the centre and
  // blue a little inward, more toward the corners, plus a small fixed
  // offset sideways.
  vec2 apart = (fromCentre * dot(fromCentre, fromCentre) * 0.006 + vec2(0.0025, 0.0)) * uNeonSeparation;
  vec3 light = vec3(
    tapeRead(place + apart).r,
    tapeRead(place).g,
    tapeRead(place - apart).b
  );

  // Dropouts: where the tape's coating has worn away, a line shows a
  // short white streak that fades to its right. A line has at most one, at
  // a random place and of a random length up to 6 percent of the frame;
  // they are rare outside the tracking bar.
  float worn = step(1.0 - 0.006 * uNeonTapeWear - 0.3 * inBar, hash(vec2(line, tick + 21.0)));
  float streakStart = hash(vec2(line, tick + 29.0));
  float streakLength = 0.01 + 0.05 * hash(vec2(line, tick + 37.0));
  float alongStreak = (place.x - streakStart) / streakLength;
  float dropout = worn * step(0.0, alongStreak) * smoothstep(1.0, 0.0, alongStreak);
  light += dropout * 0.6;

  // Exposure: a night photograph keeps its blacks and lets the lights
  // roll off smoothly instead of clipping. 1 - exp(-x) never reaches 1.
  light = 1.0 - exp(-light * 2.2);

  // The screen's scanlines: each of 360 lines up the frame is bright
  // along its middle and darker between. A line is never thinner than
  // three pixels, so a small frame shows fewer lines instead of the
  // rippling pattern that lines finer than the pixels would make.
  float scanCount = min(360.0, uResolution.y / 3.0);
  float scan = 0.5 + 0.5 * cos(place.y * scanCount * 6.2831853);
  light *= mix(1.0, 0.62 + 0.38 * scan, uNeonScreen);
  // The phosphor stripes: every pixel column shows mostly red, green or
  // blue in turn. A stripe is at least one pixel wide and widens with
  // the frame.
  float stripeWidth = max(1.0, floor(uResolution.y / 1080.0 + 0.5));
  int stripe = int(mod(floor(gl_FragCoord.x / stripeWidth), 3.0));
  vec3 phosphor = vec3(stripe == 0 ? 1.0 : 0.0, stripe == 1 ? 1.0 : 0.0, stripe == 2 ? 1.0 : 0.0);
  // Each stripe keeps 70 percent of the other two colours, so the picture
  // stays a picture; 1.2 makes up the light the stripes take away.
  light *= mix(vec3(1.0), (0.7 + 0.3 * phosphor) * 1.2, uNeonScreen);

  // The corners darken, and outside the bulged picture is the tube's
  // black edge.
  float corner = dot(fromCentre * 0.5, fromCentre * 0.5);
  light *= 1.0 - (0.25 + 0.5 * uNeonScreen) * corner * corner * 2.0;
  light *= mix(1.0, edge.x * edge.y, step(0.001, uNeonScreen));

  // To display values, with the tape's grain: fine noise that changes
  // every tape frame.
  vec3 color = toDisplay(light);
  color += (hash(gl_FragCoord.xy + tick * 3.7) - 0.5) * 0.07 * uNeonTapeWear;

  // Break up banding in the sky's gradient, and write the result.
  fragColor = vec4(dither(color, gl_FragCoord.xy), 1.0);
}
