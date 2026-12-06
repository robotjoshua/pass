/**
 * @name Recursive Observer
 * @what A camera filming its own monitor. The picture holds a screen that
 *       shows the picture a moment ago, which holds a smaller screen
 *       showing it a moment before that, and so on down a tunnel in time,
 *       each copy a little softer, greyer and darker than the one around it.
 * @how  Real video feedback loops the camera's output back to its input.
 *       Here the loop is unrolled instead: for each pixel the shader steps
 *       inward through the nested monitors, undoing the camera's framing
 *       (scale, turn and position) once per screen it passes into, and
 *       counts how many it went through. That count picks how far back in
 *       the kept frames to read, and how much optical loss to apply: blur,
 *       lost contrast, a tint and a darkening. Because each level is read
 *       from the kept past rather than fed back, it can never run away.
 * @interview A camera filming its own monitor is unrolled per pixel: walk
 *            inward through the nested screens by the inverse camera
 *            transform, and the number of screens crossed is both the depth
 *            of the tunnel and how many frames back in the history to read.
 * @history 32
 */

#include "noise.glsl"
#include "color.glsl"
#include "history.glsl"

// How large the monitor appears in the camera's view, as a share of the
// frame. Small gives a long, narrow tunnel; large a shallow one.
uniform float uObserverScale; // @ui label="Screen size" group="Camera" min=0.3 max=0.9 step=0.01 default=0.64

// How far the camera is turned against the monitor, in degrees. Each screen
// inside is turned again by the same amount, so the tunnel twists.
uniform float uObserverTurn; // @ui label="Turn" group="Camera" min=-30 max=30 step=0.1 default=3

// Where the monitor sits in the camera's view while the pointer rests, in
// frame heights from the centre.
uniform vec2 uObserverOffset; // @ui label="Offset" group="Camera" min=-0.3 max=0.3 step=0.005 default=0,0

// How far the pointer moves the monitor around the view. 0 ignores it.
uniform float uObserverPointer; // @ui label="Pointer" group="Camera" min=0 max=1 step=0.01 default=1

// How much the hand-held camera sways. Each screen in the tunnel shows the
// sway as it was when that picture was taken, so the tunnel curls.
uniform float uObserverSway; // @ui label="Sway" group="Camera" min=0 max=1 step=0.01 default=0.25

// Picks a different sway.
uniform int uObserverSeed; // @ui label="Seed" group="Camera" min=0 max=999 default=7

// How many screens deep the tunnel goes before it ends.
uniform int uObserverGenerations; // @ui label="Generations" group="Time" min=1 max=12 default=8

// How many frames pass on the way round the loop: each screen shows the
// picture this many frames before the screen around it.
uniform float uObserverDelay; // @ui label="Delay" group="Time" min=0 max=8 step=0.5 default=3

// How much picture is lost on each trip through the camera and the screen:
// softness, contrast and light.
uniform float uObserverLoss; // @ui label="Loss" group="Optics" min=0 max=1 step=0.01 default=0.35

// How much of the room in front reflects in each screen's glass: a faint
// copy of the present laid over every screen, so what the monitor hides is
// still there as a ghost.
uniform float uObserverReflection; // @ui label="Reflection" group="Optics" min=0 max=0.5 step=0.01 default=0.1

// The colour the screen pushes the picture toward with each generation.
uniform vec3 uObserverTint; // @ui label="Screen tint" group="Optics" default=#c9d0cf

// How visible the screen's lines are.
uniform float uObserverScanlines; // @ui label="Scan lines" group="Optics" min=0 max=1 step=0.01 default=0.2

// How wide the monitor's casing is, as a share of the screen's height.
uniform float uObserverBezel; // @ui label="Casing" group="Monitor" min=0 max=0.12 step=0.001 default=0.035

// The colour of the monitor's casing.
uniform vec3 uObserverCasingColor; // @ui label="Casing colour" group="Monitor" default=#1c1d1f

// The most screens the tunnel can go through, which bounds the loop below.
const int MAX_GENERATIONS = 12;

// The frame rate the delay is turned into seconds at, for the camera's sway.
// The kept frames are counted in frames, and most screens draw 60 a second.
const float ASSUMED_FRAME_RATE = 60.0;

// Soft taps for the blur of a deep screen: five on the good path, one on the
// low one, where the softening comes from the smaller kept frames instead.
#if PASS_QUALITY == 1
const int BLUR_TAPS = 5;
#else
const int BLUR_TAPS = 1;
#endif

// Where the camera points at a given moment: x and y are the monitor's centre
// in frame heights from the middle, z is the turn in radians.
vec3 cameraAt(float time, vec2 rest) {
  // A number of the seed's own, so each seed sways differently.
  float seed = float(uObserverSeed) * 1.618;
  // Two slow sways side to side and up and down, at unrelated rates so the
  // path never repeats exactly; a breath every eight seconds or so.
  vec2 sway = vec2(sin(time * 0.71 + seed), sin(time * 0.53 + seed * 2.3)) * 0.03;
  // A slower roll of the camera around its own axis, a degree or two.
  float roll = sin(time * 0.37 + seed * 3.1) * 0.03;
  // The sway is scaled by its control and added to where the monitor rests.
  return vec3(rest + sway * uObserverSway, radians(uObserverTurn) + roll * uObserverSway);
}

void main() {
  // Width divided by height, so the screens keep the frame's shape.
  float aspect = uResolution.x / uResolution.y;
  // Half the frame's size in frame heights: the screen's edges, as seen
  // inside its own picture.
  vec2 halfFrame = vec2(aspect, 1.0) * 0.5;

  // This pixel in frame heights, measured from the centre of the frame.
  vec2 point = (vUv - 0.5) * vec2(aspect, 1.0);

  // Where the monitor rests: the offset, moved by the pointer. The pointer
  // rests at the centre, so by default the tunnel is centred.
  vec2 rest = uObserverOffset + (uMouse - 0.5) * vec2(aspect, 1.0) * uObserverPointer;

  // The casing's width in the monitor's own units, and a screen size kept
  // clear of zero so the division below is safe.
  float scale = max(uObserverScale, 0.05);
  float casing = uObserverBezel;

  // Walk inward through the screens. `generation` counts the screens this
  // pixel lies inside; `insideCasing` notes a pixel that lands on a casing.
  float generation = 0.0;
  float insideCasing = 0.0;
  // How far into the casing's width the pixel is, 0 at the glass to 1 at the
  // outer edge, for its bevel.
  float casingAcross = 0.0;
  // The position inside the deepest screen reached, in that screen's
  // picture's frame heights from its centre.
  vec2 inner = point;
  // How wide one real pixel is in the units of the screen being looked
  // into: it grows as the screens shrink, and softens their edges by one
  // pixel so they do not stair-step.
  float pixelWidth = 1.0 / (uResolution.y * scale);
  // How much of the pixel a casing edge covers where it passes through it,
  // and at which depth that casing is.
  float edgeCover = 0.0;
  float edgeGeneration = 0.0;
  // Whether the walk has found what this pixel shows: 0 while it is still
  // on the glass of a screen, 1 once it lands on a casing or beyond one.
  float found = 0.0;
  for (int level = 0; level < MAX_GENERATIONS; level++) {
    // Stop at the chosen depth, or once the pixel's picture is found.
    if (level >= uObserverGenerations || found > 0.5) {
      break;
    }
    // The camera as it was when the picture at this depth was taken: one
    // more trip round the loop ago for each screen deeper.
    float takenAgo = generation * uObserverDelay / ASSUMED_FRAME_RATE;
    vec3 camera = cameraAt(uTime - takenAgo, rest);
    // Undo the camera's framing: move to the monitor's centre, turn back,
    // and enlarge by the screen's size, which lands in the screen's own
    // picture.
    vec2 offset = inner - camera.xy;
    float cosine = cos(-camera.z);
    float sine = sin(-camera.z);
    vec2 unframed = mat2(cosine, sine, -sine, cosine) * offset / scale;
    // How far outside the glass this is on its furthest side, in frame
    // heights of the screen's picture (negative while on the glass).
    vec2 beyond = abs(unframed) - halfFrame;
    float outside = max(beyond.x, beyond.y);
    // Off the glass: the walk ends here.
    found = step(0.0, outside);
    // On the casing, which hides what is behind it, rather than past it.
    insideCasing = found * step(outside, casing);
    // How far across the casing, 0 at the glass to 1 at its outer edge.
    casingAcross = clamp(outside / max(casing, 0.0001), 0.0, 1.0);
    // How much of the pixel a casing edge covers: just past the casing's
    // outer edge, or just inside the glass's edge. A pixel-wide ramp each.
    float pastCasing = 1.0 - smoothstep(casing, casing + pixelWidth, outside);
    float nearGlass = smoothstep(-pixelWidth, 0.0, outside);
    edgeCover = casing > 0.0 ? mix(nearGlass, pastCasing, found) : 0.0;
    edgeGeneration = generation;
    // Still on the glass: step into the screen and count it. A pixel is
    // wider again in the units of the screen inside.
    inner = mix(unframed, inner, found);
    generation += 1.0 - found;
    pixelWidth /= mix(scale, 1.0, found);
  }

  // Back from frame heights to a position on the kept frame, 0 to 1.
  vec2 innerUv = inner / vec2(aspect, 1.0) + 0.5;

  // How much optical loss has built up over the trips taken, 0 to nearly 1.
  float loss = 1.0 - pow(1.0 - 0.6 * uObserverLoss, generation);

  // Read the picture as it was, one delay further back for each screen. A
  // deep screen is blurred: five taps spread by the loss, a share of a
  // frame height, which is the softening of a lens and a screen together.
  float framesAgo = generation * uObserverDelay;
  vec2 spread = vec2(1.0 / aspect, 1.0) * loss * 0.006;
  vec3 light = vec3(0.0);
  for (int tap = 0; tap < BLUR_TAPS; tap++) {
    // The taps sit at the centre and at four points of a small cross, turned
    // a little each time so the blur is round rather than square.
    float angle = float(tap) * 1.2566 + 0.4;
    vec2 shift = tap == 0 ? vec2(0.0) : vec2(cos(angle), sin(angle)) * spread;
    // Light adds in linear, so each tap is turned into light before summing.
    light += toLinear(pastFrame(innerUv + shift, framesAgo).rgb);
  }
  light /= float(BLUR_TAPS);
  // Outside every screen the camera sees the room itself, now: read the
  // Image input at full size rather than the smaller kept copy of it.
  if (generation < 0.5) {
    light = toLinear(texture(uInput, vUv).rgb);
  }

  // Each trip through a screen loses contrast toward the screen's mean
  // grey, and pulls the colour toward the screen's tint.
  vec3 tint = toLinear(uObserverTint);
  float grey = luminance(light);
  light = mix(light, mix(vec3(grey), tint * grey * 1.4, 0.5), loss * 0.7);
  // And a screen is darker than the scene it films: a share of the light is
  // lost per trip, so the tunnel recedes into shadow.
  light *= pow(1.0 - 0.25 * uObserverLoss, generation);

  // A screen also darkens toward its own edges, the falloff of a lens.
  // Measured inside the deepest screen, only when there is one.
  vec2 fromCentre = inner / halfFrame;
  float falloff = 1.0 - 0.18 * dot(fromCentre, fromCentre) * min(generation, 1.0);
  light *= falloff;

  // Scan lines on the glass: rows of the screen's picture, a thousandth of
  // its height apart at the outer screen, so they shrink with each screen.
  // Their spacing in real pixels is that scaled by the screens' sizes, and
  // they fade once it is under three pixels, before they could shimmer.
  float rowSpacingPixels = uResolution.y * pow(scale, generation) / 180.0;
  float lineFade = smoothstep(2.0, 4.0, rowSpacingPixels) * min(generation, 1.0);
  float rows = 0.5 + 0.5 * cos(inner.y * 180.0 * 6.2832);
  light *= 1.0 - uObserverScanlines * 0.5 * rows * lineFade;

  // The glass reflects the room in front of it, which is the present picture
  // seen from where the camera stands: added as light on every screen, a
  // little stronger toward the top of the glass where the room is brighter.
  vec3 present = toLinear(texture(uInput, vUv).rgb);
  float glassHeight = clamp(inner.y + 0.5, 0.0, 1.0);
  light += present * uObserverReflection * (0.6 + 0.4 * glassHeight) * min(generation, 1.0);

  // The monitor's casing: its colour, lit a little more along the inner rim
  // where the bevel faces the room.
  vec3 casingLight = toLinear(uObserverCasingColor) * (1.0 + 0.6 * smoothstep(0.35, 0.0, casingAcross));
  // The casing lies at the depth it was found at, so it loses light too.
  casingLight *= pow(1.0 - 0.25 * uObserverLoss, generation);
  light = mix(light, casingLight, insideCasing);
  // A casing edge passing through the pixel covers its share of it, in the
  // light of the depth that casing sits at.
  vec3 edgeLight = toLinear(uObserverCasingColor) * pow(1.0 - 0.25 * uObserverLoss, edgeGeneration);
  light = mix(light, edgeLight, edgeCover * (1.0 - insideCasing));

  // Back to a display colour, dithered so the dark tunnel does not band.
  fragColor = vec4(dither(toDisplay(light), gl_FragCoord.xy), 1.0);
}
