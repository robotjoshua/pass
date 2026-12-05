/**
 * @name Ferrofluid
 * @what A pool of black magnetic liquid under studio lamps. Where a magnet
 *       sits beneath it the surface rises into a tight cluster of glossy
 *       spikes, which swell, sink and move with the field and the pointer.
 * @how  The surface is a height map: a honeycomb of cones, each as tall as
 *       the magnetic field under its centre is strong, on a low mound. A
 *       ray from the camera is stepped down to that surface and its slope
 *       there gives the direction the liquid faces. The ray is mirrored off
 *       it into a dark studio with two soft lamps, and a short second march
 *       along the mirrored ray blacks out reflections that a neighbouring
 *       spike would block.
 * @interview Ferrofluid is a ray-marched height field of cones on a
 *            hexagonal grid, their heights set by a magnetic field's
 *            falloff, shaded as a black mirror whose only colour is the
 *            lamps it reflects.
 */

#include "noise.glsl"
#include "color.glsl"

// The shape of the magnetic field under the pool: one pole, a ring magnet,
// or two poles side by side.
uniform int uFerrofluidField; // @ui label="Magnet" group="Form" options="Pole,Ring,Twin poles" default=0

// How strong the field is, which is how tall the spikes stand.
uniform float uFerrofluidStrength; // @ui label="Strength" group="Form" min=0 max=1.5 step=0.01 default=0.8

// How far the field reaches across the pool before the surface lies flat.
uniform float uFerrofluidReach; // @ui label="Reach" group="Form" min=0.3 max=2 step=0.01 default=0.75

// The distance from one spike to the next.
uniform float uFerrofluidSpacing; // @ui label="Spacing" group="Form" min=0.08 max=0.4 step=0.005 default=0.2

// How pointed each spike is: low gives rounded mounds, high gives needles.
uniform float uFerrofluidSharpness; // @ui label="Sharpness" group="Form" min=1 max=4 step=0.05 default=2.2

// How rounded each spike's tip is: 0 is a needle point, 1 a blunt dome.
uniform float uFerrofluidTipRoundness; // @ui label="Tip" group="Form" min=0 max=1 step=0.01 default=0.3

// How far the spikes stray from a perfect honeycomb, in place and height.
uniform float uFerrofluidDisorder; // @ui label="Disorder" group="Form" min=0 max=1 step=0.01 default=0.3

// Picks a different arrangement of the strays.
uniform int uFerrofluidSeed; // @ui label="Seed" group="Form" min=0 max=999 default=7

// How fast the field pulses and the ripples run. 0 holds the surface still.
uniform float uFerrofluidSpeed; // @ui label="Speed" group="Motion" min=0 max=2 step=0.01 default=0.5

// How much the field swells and relaxes, sending a ripple out through the spikes.
uniform float uFerrofluidPulse; // @ui label="Pulse" group="Motion" min=0 max=1 step=0.01 default=0.35

// How far the cluster is twisted round the magnet, most at its middle.
uniform float uFerrofluidSwirl; // @ui label="Swirl" group="Motion" min=-3 max=3 step=0.01 default=0

// How deep the rings are that run outward across the pool from the cluster.
uniform float uFerrofluidRipple; // @ui label="Ripple" group="Motion" min=0 max=1 step=0.01 default=0.25

// How far the pointer pulls the magnet from the middle. 0 ignores it.
uniform float uFerrofluidPointer; // @ui label="Pointer" group="Motion" min=0 max=1 step=0.01 default=0.6

// How mirror-like the liquid is, from oil (low) to polished metal (high).
uniform float uFerrofluidGloss; // @ui label="Gloss" group="Light" min=0 max=1 step=0.01 default=0.3

// The colour of the liquid itself, seen where it reflects nothing.
uniform vec3 uFerrofluidTint; // @ui label="Liquid" group="Light" default=#05060a

// The colour of the studio lamps.
uniform vec3 uFerrofluidLightColor; // @ui label="Lamps" group="Light" default=#eef2ff

// How high the camera is above the pool: low looks across it, high looks down.
uniform float uFerrofluidElevation; // @ui label="Elevation" group="View" min=0.2 max=1.4 step=0.01 default=0.5

// How far the camera is from the middle of the pool.
uniform float uFerrofluidDistance; // @ui label="Distance" group="View" min=1.5 max=7 step=0.05 default=2.6

// The most steps a ray takes to find the surface. More is cleaner on thin
// spikes and costs more.
uniform int uFerrofluidSteps; // @ui label="Ray steps" group="Quality" min=24 max=160 default=72

// How tall a spike stands, in pool units, at full Strength in a full field.
const float SPIKE_HEIGHT = 0.5;

// How tall the mound the spikes sit on is, as a share of a spike.
const float MOUND_SHARE = 0.16;

// A honeycomb is two brick patterns laid over each other, each with bricks
// one spacing wide and the square root of three spacings tall.
const vec2 HONEYCOMB_BRICK = vec2(1.0, 1.7320508);

// The field at which spikes first appear. Below it the surface only swells:
// real ferrofluid stays smooth until the field passes a threshold.
const float SPIKE_ONSET = 0.14;

// How much light each strip lamp gives. Both are far brighter than white,
// since the liquid reflects only a few percent of what it sees.
const float KEY_LIGHT = 16.0;
const float FILL_LIGHT = 5.0;

// Where the two lamps stand, as directions along the floor from the middle
// of the pool. The camera looks along +z, so both are behind it.
const vec2 KEY_TOWARD = vec2(-0.41, -0.912);
const vec2 FILL_TOWARD = vec2(0.6, -0.8);

// How bright the wall behind the pool is where it meets the surface.
const float WALL_LIGHT = 0.5;

#if PASS_QUALITY == 1
// High: check twelve points along the mirrored ray for a spike in the way.
const int REFLECTION_STEPS = 12;
// High: use every step the control allows.
const float STEP_SHARE = 1.0;
#else
// Low: six points, so the darkening between spikes is a little softer.
const int REFLECTION_STEPS = 6;
// Low: three fifths of the steps; thin tips may lose a pixel or two.
const float STEP_SHARE = 0.6;
#endif

// How tall the ripples on the pool are at a full Ripple, in pool units.
// Small, because a mirror shows the slightest slope.
const float RIPPLE_HEIGHT = 0.007;

// Where the magnet sits under the pool: in the middle, pulled toward the
// pointer.
vec2 magnetPlace() {
  // The pointer, measured from the middle of the frame, where it rests.
  // The scale reaches about the edge of the view at a full Pointer.
  return (uMouse - 0.5) * vec2(2.4, 2.0) * uFerrofluidPointer;
}

// How strong the field is at a point of the pool, 0 to about 1.
float fieldAt(vec2 point, float time) {
  // Measure from the magnet.
  vec2 offset = point - magnetPlace();
  // How far away it is.
  float away = length(offset);

  // The field's strength before the pulse.
  float field;
  if (uFerrofluidField == 1) {
    // A ring magnet: strongest on a circle four fifths of the reach across,
    // falling off either side of it like a bell curve.
    float fromRing = (away - uFerrofluidReach * 0.8) / (uFerrofluidReach * 0.3);
    field = exp(-fromRing * fromRing);
  } else if (uFerrofluidField == 2) {
    // Two poles, set apart along the frame's width. abs() folds the left
    // one onto the right, so one sum serves both.
    vec2 fromPole = vec2(abs(offset.x) - uFerrofluidReach * 0.62, offset.y);
    // Each pole is half as wide as the single one.
    float ratio = length(fromPole) / (uFerrofluidReach * 0.5);
    field = 1.0 / pow(1.0 + ratio * ratio, 1.5);
  } else {
    // One pole: full strength above it, falling away with distance the way
    // a small magnet's field does, about a third left at the reach.
    float ratio = away / uFerrofluidReach;
    field = 1.0 / pow(1.0 + ratio * ratio, 1.5);
  }

  // The pulse: a wave that starts under the magnet and travels outward, so
  // spikes rise and sink in rings. 2.6 is how fast it beats and 7 how
  // tightly the rings are packed.
  float wave = sin(time * 2.6 - away * 7.0);
  // It swells the field by up to a third either way.
  return field * (1.0 + 0.33 * uFerrofluidPulse * wave);
}

// The height of the liquid's surface above the flat pool at a point.
float surfaceHeight(vec2 point, float time) {
  // Measure from the magnet, and how far away it is.
  vec2 magnet = magnetPlace();
  vec2 fromMagnet = point - magnet;
  float away = length(fromMagnet);

  // The swirl: turn the honeycomb round the magnet, by the full angle at
  // its middle and less and less with distance, so rows of spikes bend
  // into spiral arms.
  float turn = uFerrofluidSwirl * exp(-1.5 * away / uFerrofluidReach);
  vec2 twisted = magnet + mat2(cos(turn), sin(turn), -sin(turn), cos(turn)) * fromMagnet;

  // Work in units of one spike spacing.
  vec2 scaled = twisted / uFerrofluidSpacing;

  // The nearest brick centre in each of the two brick patterns.
  vec2 firstOffset = mod(scaled, HONEYCOMB_BRICK) - HONEYCOMB_BRICK * 0.5;
  vec2 secondOffset = mod(scaled - HONEYCOMB_BRICK * 0.5, HONEYCOMB_BRICK) - HONEYCOMB_BRICK * 0.5;
  // The nearer of the two is this point's honeycomb cell.
  vec2 fromCentre = dot(firstOffset, firstOffset) < dot(secondOffset, secondOffset) ? firstOffset : secondOffset;
  // The cell's centre, which names the spike. Rounded so the same spike
  // gives exactly the same number from every pixel inside it.
  vec2 cell = round((scaled - fromCentre) * 2.0);

  // Two random numbers for this spike, moved along by the seed.
  float chanceA = hash(cell + float(uFerrofluidSeed) * 13.0);
  float chanceB = hash(cell.yx - float(uFerrofluidSeed) * 29.0 + 71.0);

  // Shift the spike off its cell's centre, by up to a fifth of a spacing.
  vec2 stray = (vec2(chanceA, chanceB) - 0.5) * 0.4 * uFerrofluidDisorder;
  // How blunt the tip is, as a distance: the cone is rounded off within
  // about this far of its axis. Even a needle keeps a little, since a true
  // point is too fine to light.
  float blunt = mix(0.02, 0.2, uFerrofluidTipRoundness);
  // How far this point is from the spike's axis, never less than the blunt
  // distance, which is what rounds the tip.
  float fromTip = sqrt(dot(fromCentre - stray, fromCentre - stray) + blunt * blunt);

  // The spike's foot: half a spacing reaches the cell's edge, less the room
  // the stray needs, so a spike never crosses into its neighbour's cell.
  float foot = 0.5 - 0.2 * uFerrofluidDisorder;
  // 1 at the tip falling to 0 at the foot.
  float rise = clamp(1.0 - fromTip / foot, 0.0, 1.0);
  // Raising it to a power hollows the flanks: the liquid's surface tension
  // pulls each spike into a concave cone. Dividing by the most the rise
  // can be, on the axis, keeps a blunt spike as tall as a sharp one.
  float profile = pow(rise / (1.0 - blunt / foot), uFerrofluidSharpness);

  // The field under the spike's own centre, so the whole spike has one height.
  float fieldUnderSpike = fieldAt((cell * 0.5 + stray) * uFerrofluidSpacing, time);
  // Nothing below the onset, then growing quickly and levelling off, as the
  // real instability does.
  float growth = sqrt(max(fieldUnderSpike - SPIKE_ONSET, 0.0) / (1.0 - SPIKE_ONSET));
  // Each spike differs a little in height when there is disorder.
  float ownHeight = 1.0 - 0.35 * uFerrofluidDisorder * chanceB;

  // The mound: the liquid is drawn toward the magnet as a whole.
  float mound = fieldAt(point, time) * MOUND_SHARE;

  // Rings that run outward over the pool. 44 sets how close together they
  // are and 3 how fast they travel; they start at the magnet, are tallest
  // just beyond the cluster and die away with distance.
  float rings = sin(away * 44.0 - time * 3.0) * smoothstep(0.0, uFerrofluidReach, away) * exp(-away * 0.8);

  // The mound plus the spike standing on it, plus the rings.
  return uFerrofluidStrength * SPIKE_HEIGHT * (mound + growth * ownHeight * profile) +
    uFerrofluidRipple * RIPPLE_HEIGHT * (1.0 + rings);
}

// A tall strip lamp standing on the floor in the direction `toward`,
// `halfWidth` wide: 1 where a ray meets it, 0 elsewhere. Seen in a cone, a
// tall lamp becomes a bright line from foot to tip, which is the glint
// that draws each spike.
float stripLamp(vec3 ray, vec2 toward, float halfWidth) {
  // The direction the ray heads in along the floor. The tiny offset keeps
  // a ray that points straight up from having no direction at all.
  vec2 heading = normalize(ray.xz + vec2(0.00001));
  // How far to the side of the lamp that is, and whether it is the lamp's
  // side of the room or the opposite one.
  float aside = abs(heading.x * toward.y - heading.y * toward.x);
  float sameSide = step(0.0, dot(heading, toward));
  // Soft at both edges across its width.
  float across = smoothstep(halfWidth, halfWidth * 0.4, aside);
  // It stands from just above the floor to most of the way up the wall.
  float along = smoothstep(0.03, 0.12, ray.y) * smoothstep(0.95, 0.6, ray.y);
  return across * along * sameSide;
}

// The light a ray finds in the studio around the pool: a softly lit wall
// all round it, and two strip lamps behind the camera.
vec3 studioLight(vec3 ray) {
  // The key lamp, behind the camera and to its left. A flank that faces
  // the camera mirrors what is behind the camera, so that is where a lamp
  // has to stand to show on it.
  float key = stripLamp(ray, KEY_TOWARD, 0.2);
  // The fill lamp, narrower and to the right, for a second, fainter line.
  float fill = stripLamp(ray, FILL_TOWARD, 0.08);

  // The wall: a wash of light that is brightest where it meets the pool and
  // fades upward into the dark. 3 sets how quickly. The far side of the
  // pool mirrors it, which is what separates the spikes from the ground.
  float wall = WALL_LIGHT * exp(-max(ray.y, 0.0) * 3.0);

  // A dim glow from the whole ceiling, so a flank that sees no lamp still
  // shows its shape.
  float dome = 0.07 * max(ray.y, 0.0);

  // Add them together, in the lamps' colour.
  return toLinear(uFerrofluidLightColor) * (key * KEY_LIGHT + fill * FILL_LIGHT + wall + dome);
}

void main() {
  // The time the field runs on, scaled by the Speed control.
  float time = uTime * uFerrofluidSpeed;

  // Width divided by height, so the view is not stretched.
  float aspect = uResolution.x / uResolution.y;
  // This pixel's place on the camera's film: 0 at the centre, 1 at the top.
  // A frame taller than it is wide is measured by its width instead, so
  // the cluster of spikes still fits.
  vec2 film = (vUv - 0.5) * 2.0 * vec2(aspect, 1.0) / min(aspect, 1.0);

  // The camera stands back from the middle of the pool and above it.
  vec3 camera = vec3(0.0, sin(uFerrofluidElevation), -cos(uFerrofluidElevation)) * uFerrofluidDistance;
  // It looks at a point just above the middle of the surface.
  vec3 forward = normalize(vec3(0.0, 0.08, 0.0) - camera);
  // Sideways and upward across the film, at right angles to that.
  vec3 right = normalize(cross(vec3(0.0, 1.0, 0.0), forward));
  vec3 up = cross(forward, right);
  // The ray through this pixel. 2.4 is the lens: higher is more telephoto.
  vec3 ray = normalize(forward * 2.4 + right * film.x + up * film.y);

  // The tallest the surface can be, with a little room to spare, so the
  // march can start there and skip the empty air above.
  float ceilingHeight = uFerrofluidStrength * SPIKE_HEIGHT * (1.4 + MOUND_SHARE * 1.4) + 2.0 * RIPPLE_HEIGHT + 0.01;

  // Start with the wall behind the pool, for rays that never come down to it.
  vec3 light = studioLight(ray);

  // Only rays that point downward can meet the pool.
  if (ray.y < -0.001) {
    // How far along the ray the top of the spikes is, and the flat pool.
    float start = max((camera.y - ceilingHeight) / -ray.y, 0.0);
    float end = camera.y / -ray.y;

    // The steps this march may take.
    int limit = int(float(uFerrofluidSteps) * STEP_SHARE);
    // The shortest step: the whole span shared out over the steps, so the
    // march always arrives at the pool.
    float shortest = (end - start) / float(limit);

    // March. `travelled` is how far along the ray the march has reached,
    // and `before` where it was one step earlier.
    float travelled = start;
    float before = start;
    for (int stepIndex = 0; stepIndex < limit; stepIndex++) {
      // Where the march is now.
      vec3 place = camera + ray * travelled;
      // How far above the surface that is.
      float above = place.y - surfaceHeight(place.xz, time);
      // Under the surface: the crossing is between the last two places.
      if (above < 0.0) {
        break;
      }
      // Remember this place, then step on. Less than half the height above
      // is safe on steep flanks; never less than the shortest step, and
      // never more than six of them, which could jump a thin spike.
      before = travelled;
      travelled += clamp(above * 0.45, shortest, shortest * 6.0);
    }
    // Never past the flat pool.
    travelled = min(travelled, end);

    // Close in on the crossing by halving the gap five times, which places
    // the surface thirty-two times more finely than the last step did.
    for (int halving = 0; halving < 5; halving++) {
      // The middle of the gap.
      float middle = 0.5 * (before + travelled);
      vec3 place = camera + ray * middle;
      // Keep the half that still holds the crossing.
      if (place.y - surfaceHeight(place.xz, time) < 0.0) {
        travelled = middle;
      } else {
        before = middle;
      }
    }

    // The point of the surface this pixel shows.
    vec3 hit = camera + ray * travelled;
    float heightHere = surfaceHeight(hit.xz, time);

    // The surface's slope, from the height a short way along each axis.
    // The distance grows with how far away the point is, about a pixel.
    float reachAcross = 0.0012 * travelled;
    float slopeX = surfaceHeight(hit.xz + vec2(reachAcross, 0.0), time) - heightHere;
    float slopeZ = surfaceHeight(hit.xz + vec2(0.0, reachAcross), time) - heightHere;
    // The direction the surface faces: straight up, tipped against the slope.
    vec3 facing = normalize(vec3(-slopeX, reachAcross, -slopeZ));

    // Mirror the view ray off the surface.
    vec3 mirrored = reflect(ray, facing);

    // How squarely the camera sees this bit of surface: 1 face on, 0 edge on.
    float squareOn = clamp(dot(-ray, facing), 0.0, 1.0);
    // How much it reflects face on, from 3% for oil to most of the light
    // for polished metal.
    float faceOn = mix(0.03, 0.75, uFerrofluidGloss * uFerrofluidGloss);
    // Fresnel: every smooth surface reflects more as it turns edge on, up
    // to everything. The fifth power is Schlick's approximation of it.
    float mirror = faceOn + (1.0 - faceOn) * pow(1.0 - squareOn, 5.0);

    // March a short way along the mirrored ray to see whether another spike
    // is in the way. Start just off the surface so it does not find itself.
    float open = 1.0;
    vec3 probe = hit + facing * 0.004;
    // Each step is a quarter of a spike spacing.
    vec3 probeStep = mirrored * uFerrofluidSpacing * 0.25;
    for (int probeIndex = 0; probeIndex < REFLECTION_STEPS; probeIndex++) {
      // Move along the mirrored ray.
      probe += probeStep;
      // How far under the surface the probe is, if at all. The reflection
      // closes off gradually over a third of a spacing, so what shows
      // between the spikes is a soft shadow and not a hard cut-out.
      float under = surfaceHeight(probe.xz, time) - probe.y;
      open = min(open, 1.0 - smoothstep(0.0, uFerrofluidSpacing * 0.3, under));
    }

    // What the surface shows: the lamps where the mirrored ray is open, and
    // the liquid's own dark colour, lit a little from above, everywhere.
    // A blocked ray sees the blocking spike, which is itself a dim mirror of
    // the room, so a little of the light is kept there instead of none.
    vec3 reflected = studioLight(mirrored) * mix(0.07, 1.0, open);
    vec3 body = toLinear(uFerrofluidTint) * (0.25 + 0.75 * facing.y);
    light = mix(body, reflected, mirror);
  }

  // The lamps are brighter than white. This curve lets them roll off
  // softly toward white instead of clipping flat.
  light = 1.0 - exp(-light * 1.6);

  // Convert the amount of light to a display colour and break up banding
  // in the dark gradients.
  fragColor = vec4(dither(toDisplay(light), gl_FragCoord.xy), 1.0);
}
