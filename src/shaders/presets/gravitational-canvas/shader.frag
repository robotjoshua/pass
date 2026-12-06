/**
 * @name Gravitational Canvas
 * @what The picture seen past a black hole and its companions. Light bends
 *       round each mass into arcs and Einstein rings, the companions swing
 *       through slow elliptical orbits and drag the rings into new shapes,
 *       and the heaviest mass follows the pointer.
 * @how  Each mass is a thin gravitational lens: a ray passing it at an
 *       impact vector b is bent toward it by the Einstein radius squared
 *       over |b|, the weak-field Schwarzschild deflection, and the bends of
 *       all masses add up. So each pixel reads the picture at its own
 *       position less the total bend, which keeps the picture's surface
 *       brightness as real lensing does; a control can also lift small
 *       bright points by the lens's magnification, as it brightens stars
 *       too small to see as discs. The companions move on Kepler
 *       ellipses round the primary, found by solving Kepler's equation
 *       with Newton's method, each orbit on its own with no pull between
 *       companions, and the primary wobbles round the shared centre of
 *       mass. The dark shadow and the thin photon ring are drawn at a size
 *       set by a control, not traced through the strong field near the
 *       horizon, where the thin-lens formula no longer holds.
 * @interview Gravitational lensing is the thin-lens equation: every pixel
 *            samples the picture at its position minus the sum of the
 *            masses' deflections, Einstein radius squared over distance,
 *            and Einstein rings and arcs fall out of it with nothing
 *            drawn by hand.
 */

#include "noise.glsl"
#include "color.glsl"

// The primary's Einstein radius, as a share of the frame's height: the
// radius of the ring a source straight behind it is spread into. It grows
// with the square root of the mass.
uniform float uLensMass; // @ui label="Mass" group="Lens" min=0 max=0.4 step=0.001 default=0.15

// How many smaller masses orbit the primary.
uniform int uLensCompanions; // @ui label="Companions" group="Lens" min=0 max=4 default=2

// Each companion's mass as a share of the primary's.
uniform float uLensCompanionMass; // @ui label="Companion mass" group="Lens" min=0 max=1 step=0.01 default=0.2

// How far the first companion orbits from the primary, in frame heights
// (the semi-major axis of its ellipse). Each further one orbits wider.
uniform float uLensOrbitSize; // @ui label="Orbit size" group="Orbits" min=0.1 max=0.8 step=0.005 default=0.32

// How stretched the orbits are: 0 is a circle, near 1 a long thin ellipse.
uniform float uLensEccentricity; // @ui label="Eccentricity" group="Orbits" min=0 max=0.85 step=0.01 default=0.3

// How fast the companions travel. 0 holds them still.
uniform float uLensOrbitSpeed; // @ui label="Orbit speed" group="Orbits" min=0 max=3 step=0.01 default=0.6

// How far the primary follows the pointer away from the middle. 0 keeps it there.
uniform float uLensPointer; // @ui label="Pointer" group="Orbits" min=0 max=1 step=0.01 default=1

// Picks the companions' orbits: their tilt in the frame and where on them they start.
uniform int uLensSeed; // @ui label="Seed" group="Orbits" min=0 max=999 default=4

// The radius of each mass's shadow as a share of its Einstein radius. 0
// leaves no shadow, as for a dark star rather than a black hole.
uniform float uLensShadow; // @ui label="Shadow" group="Horizon" min=0 max=0.7 step=0.01 default=0.24

// How bright the thin ring of light that skims the shadow's edge is.
uniform float uLensPhotonRing; // @ui label="Photon ring" group="Horizon" min=0 max=1 step=0.01 default=0.4

// How much the light of small bright points is multiplied where the lens
// magnifies, as it would be for stars too small to see as discs. 0 keeps
// the surface brightness of the picture, as for extended light.
uniform float uLensMagnification; // @ui label="Magnification" group="Horizon" min=0 max=1 step=0.01 default=0.15

// How much of the picture shows. Lower fades it to a dark slate ground,
// leaving the overlays to tell the story.
uniform float uLensPicture; // @ui label="Picture" group="Overlay" min=0 max=1 step=0.01 default=1

// How strongly a square grid behind the lens is drawn: it shows how space
// is bent even where the picture is flat.
uniform float uLensGraticule; // @ui label="Graticule" group="Overlay" min=0 max=1 step=0.01 default=0

// How strongly the critical curves are drawn: the lines where the lens
// magnifies without limit, which the Einstein rings lie on.
uniform float uLensCriticalCurves; // @ui label="Critical curves" group="Overlay" min=0 max=1 step=0.01 default=0

// The colour of the grid and the curves.
uniform vec3 uLensLineColor; // @ui label="Lines" group="Overlay" default=#e9e5dc

// How many samples a pixel takes along each side. More smooths the fine
// arcs packed close to each mass, and costs more.
uniform int uLensSamples; // @ui label="Samples" group="Quality" min=1 max=4 default=3

// The most masses there can be: the primary and four companions.
const int MAX_MASSES = 5;

// The most samples along each side a quality level allows: one at Low,
// two at Medium, three at High and four at Ultra.
const int LEVEL_SAMPLES = PASS_LEVEL + 1;

// The seconds the first companion takes to go once round at Orbit speed 1.
const float BASE_PERIOD = 30.0;

// Each further companion's orbit is this much wider than the one inside it.
const float ORBIT_SPACING = 0.45;

// Newton's method steps for Kepler's equation. Six is exact to a hair even
// for the most stretched orbit the Eccentricity control allows.
const int KEPLER_STEPS = 6;

// Where each mass is, in frame heights, and its Einstein radius squared.
vec2 massPlace[MAX_MASSES];
float massStrength[MAX_MASSES];

// How many masses there are this frame.
int massCount;

// Solve Kepler's equation, E - e sin E = M, for the eccentric anomaly E: the
// angle that says where on its ellipse a body is when a share M of its
// period (as an angle) has passed since it was nearest the primary.
float eccentricAnomaly(float meanAnomaly, float eccentricity) {
  // A good first guess, close for any eccentricity below 1.
  float anomaly = meanAnomaly + eccentricity * sin(meanAnomaly);
  for (int step = 0; step < KEPLER_STEPS; step++) {
    // How far the guess misses the equation, divided by the equation's
    // slope there (never below 0.15, as eccentricity stays below 0.85),
    // is Newton's correction.
    float miss = anomaly - eccentricity * sin(anomaly) - meanAnomaly;
    anomaly -= miss / (1.0 - eccentricity * cos(anomaly));
  }
  return anomaly;
}

// Place every mass for this moment.
void placeMasses(vec2 centre, float time) {
  // The primary comes first. Its strength is its Einstein radius squared.
  float primary = uLensMass * uLensMass;
  // Where the shared centre of mass sits relative to the primary, summed
  // up as the companions are placed, and their total mass.
  vec2 pull = vec2(0.0);
  float companionTotal = 0.0;
  massCount = 1 + clamp(uLensCompanions, 0, MAX_MASSES - 1);

  for (int index = 1; index < MAX_MASSES; index++) {
    // Random numbers for this companion and this seed.
    float tilt = hash(vec2(float(index), float(uLensSeed) + 0.5)) * 6.2831853;
    float startAngle = hash(vec2(float(index) + 9.0, float(uLensSeed))) * 6.2831853;
    float spread = hash(vec2(float(index) + 3.0, float(uLensSeed) + 17.0));

    // The orbit's size and stretch. Orbits widen outward, and their
    // stretch varies a little so they do not all match.
    float semiMajor = uLensOrbitSize * (1.0 + ORBIT_SPACING * float(index - 1));
    float eccentricity = uLensEccentricity * mix(0.6, 1.0, spread);

    // Kepler's third law: the period grows as the orbit's size to the
    // power 1.5, so outer companions move more slowly, as planets do.
    float period = BASE_PERIOD * pow(semiMajor / max(uLensOrbitSize, 0.01), 1.5);
    // How much of the orbit has passed, as an angle (the mean anomaly).
    float meanAnomaly = startAngle + 6.2831853 * time * uLensOrbitSpeed / period;
    // Where on the ellipse that puts the companion.
    float anomaly = eccentricAnomaly(meanAnomaly, eccentricity);

    // Its position with the primary at one focus of the ellipse: across
    // the long axis and up the short one.
    vec2 orbital = semiMajor * vec2(cos(anomaly) - eccentricity, sqrt(1.0 - eccentricity * eccentricity) * sin(anomaly));
    // Turned by the orbit's tilt in the frame.
    vec2 offset = mat2(cos(tilt), sin(tilt), -sin(tilt), cos(tilt)) * orbital;

    // Only the companions asked for count; the rest weigh nothing.
    float weight = index < massCount ? uLensCompanionMass : 0.0;
    massPlace[index] = offset;
    // A companion's Einstein radius squared is the primary's times its
    // share of the mass, as the Einstein radius grows with its square root.
    massStrength[index] = primary * weight;
    // Add it to the centre of mass sums.
    pull += offset * weight;
    companionTotal += weight;
  }

  // The primary and its companions all circle the shared centre of mass,
  // which is what the pointer holds. Moving every body by the same amount
  // puts that centre there.
  vec2 barycentre = pull / (1.0 + companionTotal);
  massPlace[0] = centre - barycentre;
  massStrength[0] = primary;
  for (int index = 1; index < MAX_MASSES; index++) {
    massPlace[index] += centre - barycentre;
  }
}

// The thin-lens equation: where on the picture behind the lens a ray seen
// at this point came from, in frame heights.
vec2 lensSource(vec2 point) {
  // Start from the point itself, as if there were no masses.
  vec2 source = point;
  for (int index = 0; index < MAX_MASSES; index++) {
    // The impact vector: from the mass to where the ray passes it.
    vec2 impact = point - massPlace[index];
    // Bent by the Einstein radius squared over the distance, along the
    // impact vector. The tiny addition keeps the very centre finite.
    source -= massStrength[index] * impact / (dot(impact, impact) + 1e-7);
  }
  return source;
}

// The determinant of the lens's Jacobian: how much a small patch of the
// picture behind is stretched in area on its way to the screen, inverted.
// It is 0 on the critical curves, where magnification has no limit, and
// negative inside them, where images are seen mirrored.
float lensDeterminant(vec2 point) {
  // The Jacobian starts as the identity and loses a share for each mass.
  mat2 jacobian = mat2(1.0);
  for (int index = 0; index < MAX_MASSES; index++) {
    // The impact vector and its length squared, never quite 0.
    vec2 impact = point - massPlace[index];
    float lengthSquared = dot(impact, impact) + 1e-7;
    // The derivative of strength times b over |b|^2: a stretch along b and
    // an equal squeeze across it.
    mat2 shear = (mat2(lengthSquared) - 2.0 * outerProduct(impact, impact)) / (lengthSquared * lengthSquared);
    jacobian -= massStrength[index] * shear;
  }
  return determinant(jacobian);
}

// The picture at a source position in frame heights, as light. Positions
// outside the frame read the picture mirrored across its edge, so the
// distant light bent into view never smears into streaks.
vec3 pictureLight(vec2 source, float aspect) {
  // Into 0-1 across the frame.
  vec2 uv = vec2(source.x / aspect, source.y);
  // Fold every position into 0-1 as a mirror would: 1.2 reads 0.8.
  uv = 1.0 - abs(1.0 - mod(uv, 2.0));
  return toLinear(texture(uInput, uv).rgb);
}

void main() {
  // Width over height, so distances are the same both ways.
  float aspect = uResolution.x / uResolution.y;
  // This pixel's place in frame heights.
  vec2 point = vec2(vUv.x * aspect, vUv.y);

  // The pointer rests at the centre, so the centre is also where the
  // primary sits until the pointer moves it.
  vec2 middle = vec2(0.5 * aspect, 0.5);
  vec2 pointer = vec2(uMouse.x * aspect, uMouse.y);
  placeMasses(mix(middle, pointer, uLensPointer), uTime);

  // How many samples along each side: the control, held to what the
  // quality level allows.
  int samples = clamp(uLensSamples, 1, LEVEL_SAMPLES);
  // The size of a pixel in frame heights.
  float pixel = 1.0 / uResolution.y;

  // Add up the bent picture over a small grid of points inside the pixel.
  // Next to a mass the picture is squeezed into fine arcs, and one sample
  // would catch them at random, which shimmers as the masses move.
  vec3 light = vec3(0.0);
  for (int row = 0; row < LEVEL_SAMPLES; row++) {
    for (int column = 0; column < LEVEL_SAMPLES; column++) {
      // Skip the grid points beyond the chosen count.
      if (row >= samples || column >= samples) {
        continue;
      }
      // The sample's place inside the pixel: evenly spread, centred.
      vec2 inside = (vec2(float(column), float(row)) + 0.5) / float(samples) - 0.5;
      vec2 samplePoint = point + inside * pixel;
      // Where its ray came from, and the picture's light there.
      light += pictureLight(lensSource(samplePoint), aspect);
    }
  }
  // The average of the samples.
  light /= float(samples * samples);

  // The magnification is 1 over the determinant's size. Small bright
  // points, unlike broad areas, look brighter where it is high, so the
  // brightest part of the light is lifted by it, held below 6 times.
  float determinantHere = lensDeterminant(point);
  float magnification = min(1.0 / max(abs(determinantHere), 1e-3), 6.0);
  // Only light above a mid tone counts as a bright point.
  vec3 points = max(light - 0.35, 0.0);
  light += points * (magnification - 1.0) * uLensMagnification;

  // Fade the picture toward a dark slate ground by the Picture control.
  vec3 ground = toLinear(vec3(0.075, 0.08, 0.09));
  light = mix(ground, light, uLensPicture);

  // The graticule: lines every tenth of a frame height in the plane behind
  // the lens, drawn where they land after bending.
  vec2 source = lensSource(point);
  // How far the source moves across one pixel, so each line is about a
  // pixel wide however much the lens has squeezed or stretched it.
  vec2 sourceStep = max(fwidth(source), vec2(1e-5));
  // The distance to the nearest grid line in each direction, in pixels.
  vec2 toLine = abs(fract(source * 10.0 + 0.5) - 0.5) / (sourceStep * 10.0);
  float gridLine = 1.0 - smoothstep(0.0, 1.0, min(toLine.x, toLine.y));
  // Where the bend squeezes lines closer than a few pixels apart, they
  // fade out rather than turn into grey noise.
  gridLine *= 1.0 - smoothstep(0.02, 0.06, max(sourceStep.x, sourceStep.y));
  // Lay the lines on as a thin ink.
  vec3 lineLight = toLinear(uLensLineColor);
  light = mix(light, lineLight, gridLine * uLensGraticule * 0.8);

  // The critical curves: where the determinant crosses 0, drawn about a
  // pixel and a half wide by measuring how fast it changes across a pixel.
  float curveWidth = max(fwidth(determinantHere), 1e-5) * 1.5;
  float curve = 1.0 - smoothstep(0.0, curveWidth, abs(determinantHere));
  light = mix(light, lineLight, curve * uLensCriticalCurves);

  // The shadows and photon rings, for every mass.
  for (int index = 0; index < MAX_MASSES; index++) {
    // This mass's shadow radius, from its Einstein radius.
    float shadowRadius = uLensShadow * sqrt(massStrength[index]);
    // A massless companion has no shadow at all.
    if (shadowRadius <= 0.0) {
      continue;
    }
    // How far this pixel is from the mass, in pixels past the shadow's edge.
    float distanceOut = (distance(point, massPlace[index]) - shadowRadius) / pixel;
    // The photon ring: light that has circled the hole close to its edge,
    // a thin band just outside it, a few pixels wide on any frame. It is
    // the colour of the light around it, a little lifted.
    float ringWidth = max(1.5, shadowRadius * 0.08 / pixel);
    float ring = exp(-pow(max(distanceOut, 0.0) / ringWidth, 2.0));
    light += ring * uLensPhotonRing * (light + 0.08);
    // Inside the edge no light escapes. The edge is a pixel soft.
    light *= smoothstep(-0.5, 0.5, distanceOut);
  }

  // Back to display values, dithered so the slate ground does not band.
  fragColor = vec4(dither(toDisplay(light), gl_FragCoord.xy), 1.0);
}
