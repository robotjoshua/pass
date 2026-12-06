/**
 * @name Phase Transition
 * @what The picture as a magnet cooling through its critical point. Tiny
 *       magnetic spins, at first random, line up into two-tone domains
 *       that grow, merge and smooth out, and the picture's light and dark
 *       places steer which way they point, so the image condenses out of
 *       the noise and melts back as the temperature slowly rises and falls.
 * @how  The 2D Ising model: a lattice of spins, each up or down, where a
 *       spin prefers to agree with its four neighbours and with an outside
 *       field, here the picture's brightness. Spins are updated by the
 *       heat-bath rule on a checkerboard: on one step all the black squares
 *       of the board, on the next all the white ones, so no two neighbours
 *       change at once. Each spin turns up with the Boltzmann probability
 *       for its neighbours and field at the current temperature. What is
 *       shown is each spin averaged over a fraction of a second, as a
 *       magnetic microscope would see it.
 * @interview The Ising model is a lattice of up or down spins updated by a
 *            checkerboard heat bath, and near the critical temperature of
 *            about 2.27 the picture's brightness, used as an outside field,
 *            decides which way the growing domains settle.
 * @simulate 4 0.5
 * @outputs Image, Energy
 */

#include "noise.glsl"
#include "color.glsl"

// The temperature, in units of the coupling between neighbours. Below the
// critical temperature of about 2.27 the spins order into large domains;
// above it they stay a fizz of small clusters.
uniform float uPhaseTemperature; // @ui label="Temperature" group="Lattice" min=0.5 max=4 step=0.01 default=2

// How far the temperature swings above and below that value, slowly, so
// the magnet keeps melting and setting again. 0 holds it steady.
uniform float uPhaseCycle; // @ui label="Cycle" group="Lattice" min=0 max=1 step=0.01 default=0.35

// Seconds for one swing of the temperature, up and back.
uniform float uPhaseCyclePeriod; // @ui label="Cycle length" group="Lattice" min=10 max=120 step=1 default=40

// How hard the picture pulls the spins: places lighter than their
// surroundings up, darker ones down. 0 leaves the domains free of it.
uniform float uPhaseField; // @ui label="Field" group="Lattice" min=0 max=1.5 step=0.01 default=0.45

// How many times a second each spin is given the chance to flip. Lower
// slows the whole process down without changing where it ends up.
uniform float uPhaseSweeps; // @ui label="Sweeps" group="Lattice" min=2 max=120 step=1 default=40

// Picks a different random start.
uniform int uPhaseSeed; // @ui label="Seed" group="Lattice" min=0 max=999 default=5

// How many seconds the microscope averages each spin over. Short shows the
// fizz of single spins, long shows only the domains.
uniform float uPhaseExposure; // @ui label="Exposure" group="Picture" min=0.02 max=1 step=0.01 default=0.25

// How much of the picture's own colour the two kinds of domain take: 0
// uses only the two inks below, 1 the picture lightened and darkened.
uniform float uPhasePictureColor; // @ui label="Picture colour" group="Picture" min=0 max=1 step=0.01 default=0.7

// How dark the thin walls between domains are drawn.
uniform float uPhaseWalls; // @ui label="Walls" group="Picture" min=0 max=1 step=0.01 default=0.35

// The ink of domains that point up, and of those that point down.
uniform vec3 uPhaseUpColor; // @ui label="Up" group="Colour" default=#ece7dc
uniform vec3 uPhaseDownColor; // @ui label="Down" group="Colour" default=#23262b

// How hot the pointer makes the lattice under it, which melts the domains
// there. 0 ignores the pointer.
uniform float uPhasePointer; // @ui label="Pointer" group="Lattice" min=0 max=3 step=0.01 default=1.5

// The critical temperature of the square-lattice Ising model, found
// exactly by Lars Onsager in 1944: 2 / ln(1 + sqrt 2).
const float CRITICAL_TEMPERATURE = 2.269185;

// The coldest temperature the lattice is ever run at. Below about 0.1 the
// Boltzmann factor below overflows, and nothing changes there anyway.
const float COLDEST = 0.1;

// A random number 0-1 for one lattice site on this step, from whole-number
// scrambling so it never repeats in a pattern however long the run.
float siteRandom(ivec2 site, int salt) {
  // Fold the step, the salt and both coordinates into one number.
  uint mixed = scramble(uint(uStep) * 4u + uint(salt));
  mixed = scramble(uint(site.y) ^ mixed);
  mixed = scramble(uint(site.x) ^ mixed);
  // Scale it down to 0-1.
  return float(mixed) / 4294967295.0;
}

// The spin of a neighbouring site, or 0 beyond the edge of the lattice,
// where there is no neighbour to agree with (a free boundary).
float spinAt(ivec2 site, ivec2 size) {
  // Outside the lattice: nothing.
  if (any(lessThan(site, ivec2(0))) || any(greaterThanEqual(site, size))) {
    return 0.0;
  }
  // Inside: the stored spin, -1 or 1.
  return texelFetch(uState, site, 0).r;
}

// How far around a site the picture's brightness is averaged to judge
// whether the site is light or dark for its neighbourhood, in frame heights.
const float SURROUND_RADIUS = 0.1;

// The picture's lightness at a place: the cube root of its luminance,
// which is close to how bright it looks (0 black, 1 white). Read at the
// picture's own size (textureLod), which a read inside a loop needs.
float lightnessAt(vec2 place) {
  // Luminance is 0 or more, so the cube root is safe.
  return pow(max(luminance(textureLod(uInput, place, 0.0).rgb), 0.0), 1.0 / 3.0);
}

// The outside field the picture applies at a place, -1 to 1 before the
// Field control: how much lighter the place is than its surroundings, plus
// a little of how light it is overall, so the image reads as two tones
// whatever its overall exposure.
float pictureField(vec2 place, float aspect) {
  // The lightness here.
  float here = lightnessAt(place);
  // The average lightness on a ring of eight points around it.
  float around = 0.0;
  for (int index = 0; index < 8; index++) {
    // Eight directions an eighth of a turn apart.
    float angle = float(index) * 0.7853982;
    // A point on the ring, round on screen.
    vec2 offset = vec2(cos(angle) / aspect, sin(angle)) * SURROUND_RADIUS;
    around += lightnessAt(place + offset);
  }
  around /= 8.0;
  // Local contrast counts most; the overall level a little. Four times
  // the contrast lets a modest edge pull a spin as hard as black against
  // white.
  return clamp(4.0 * (here - around) + 0.3 * (here - 0.5), -1.0, 1.0);
}

// The temperature at a place and time: the set value, the slow swing, and
// the pointer's heat.
float temperatureAt(vec2 place, float aspect) {
  // The slow swing: a sine wave of the set length and size.
  float temperature = uPhaseTemperature + uPhaseCycle * sin(6.2831853 * uTime / uPhaseCyclePeriod);
  // The pointer warms a round patch a tenth of the frame high, once it has
  // left the exact centre where it rests before it ever moves.
  vec2 fromCentre = uMouse - 0.5;
  if (uPhasePointer > 0.0 && dot(fromCentre, fromCentre) > 0.000004) {
    // Distance to the pointer in frame heights, so the patch is round.
    vec2 toPointer = (place - uMouse) * vec2(aspect, 1.0);
    // A soft bell of heat, strongest at the pointer.
    temperature += uPhasePointer * exp(-dot(toPointer, toPointer) / 0.006);
  }
  // Never colder than the floor.
  return max(temperature, COLDEST);
}

void main() {
  // State (RGBA16F, half the frame each way):
  //   r spin -1 or 1
  //   g the spin averaged over the exposure, -1..1
  //   b how much this site disagrees with its neighbours, averaged, 0..1
  //   a the picture's field here, -1..1, refreshed every eighth step
  ivec2 size = textureSize(uState, 0);
  ivec2 site = ivec2(gl_FragCoord.xy);
  float aspect = float(size.x) / float(size.y);

  // Step 0: a hot start, every spin a coin toss, and the averages at 0 so
  // the first picture is an even, muted version of the picture.
  if (uStep == 0) {
    // A coin per site, moved elsewhere by the seed.
    float coin = hash(vec2(site) + vec2(float(uPhaseSeed) * 17.31, float(uPhaseSeed) * 3.77));
    // The picture's field, measured once now and refreshed as it runs.
    vec2 place = (vec2(site) + 0.5) / vec2(size);
    fragColor = vec4(coin < 0.5 ? -1.0 : 1.0, 0.0, 0.0, pictureField(place, aspect));
    return;
  }

  // Later steps: half of the board may flip, then the averages follow.
  if (uStep > 0) {
    // This site's spin and averages as the last step left them.
    vec4 here = texelFetch(uState, site, 0);
    float spin = here.r;

    // The sum of the four neighbours' spins: -4 to 4.
    float neighbours = spinAt(site + ivec2(1, 0), size) + spinAt(site - ivec2(1, 0), size)
      + spinAt(site + ivec2(0, 1), size) + spinAt(site - ivec2(0, 1), size);

    // The site's centre as a place across the frame, 0-1.
    vec2 place = (vec2(site) + 0.5) / vec2(size);
    // The picture's field, measured afresh every eighth step (nine reads of
    // the picture) and kept in between, which follows a moving picture
    // closely enough at an eighth of the cost.
    float measured = uStep % 8 == 0 ? pictureField(place, aspect) : here.a;
    // Times the Field control: light places favour up, dark places down.
    float field = uPhaseField * measured;

    // Checkerboard: on even steps the sites whose row plus column is even
    // may flip, on odd steps the others.
    bool turn = ((site.x + site.y + uStep) % 2) == 0;
    // Only some of those, so the Sweeps control sets the rate: each step
    // offers a flip to half the board, and there are 240 steps a second.
    bool offered = siteRandom(site, 0) < uPhaseSweeps / 120.0;
    if (turn && offered) {
      // The heat-bath rule: the energy of pointing up rather than down is
      // 2 times (neighbours plus field), and the chance of pointing up is
      // the Boltzmann weight of up over the sum of both weights.
      float temperature = temperatureAt(place, aspect);
      float pull = 2.0 * (neighbours + field) / temperature;
      // The logistic form of that chance; clamping the exponent keeps it
      // finite however cold or strongly pulled the site is.
      float chanceUp = 1.0 / (1.0 + exp(clamp(-pull, -30.0, 30.0)));
      spin = siteRandom(site, 1) < chanceUp ? 1.0 : -1.0;
    }

    // How much of the way the averages move toward the present each step:
    // one step's length over the exposure time.
    float follow = clamp(uDelta / uPhaseExposure, 0.0, 1.0);
    // The averaged spin, which the picture shows.
    float averaged = mix(here.g, spin, follow);
    // Disagreement with the neighbours: 0 inside a domain, 1 when every
    // neighbour points the other way. Edge sites count only the neighbours
    // they have.
    float disagreement = clamp(0.5 - 0.125 * spin * neighbours, 0.0, 1.0);
    float activity = mix(here.b, disagreement, follow);

    // Keep everything inside its range.
    fragColor = vec4(spin, clamp(averaged, -1.0, 1.0), clamp(activity, 0.0, 1.0), measured);
    return;
  }

  // The picture. The averaged state, smoothly read between sites.
  vec4 state = texture(uState, vUv);

  // Energy output: how excited the lattice is here, 0 deep inside a quiet
  // domain to 1 where every neighbour disagrees. Domain walls light up.
  if (uOutput == 1) {
    fragColor = vec4(state.b, 0.0, 0.0, 1.0);
    return;
  }

  // The picture's colour in OKLab, where lightness is separate from hue.
  vec3 picture = displayToOklab(texture(uInput, vUv).rgb);
  // The up domain: the picture lifted toward a pale paper lightness, and
  // the down domain: the picture sunk toward a deep ink. Their chroma is
  // eased off a little so the two-tone reads as one material.
  vec3 pictureUp = vec3(mix(picture.x, 0.93, 0.5), picture.yz * 0.8);
  vec3 pictureDown = vec3(mix(picture.x, 0.22, 0.65), picture.yz * 0.9);
  // Blend those with the two inks by the Picture colour control.
  vec3 upColor = mix(displayToOklab(uPhaseUpColor), pictureUp, uPhasePictureColor);
  vec3 downColor = mix(displayToOklab(uPhaseDownColor), pictureDown, uPhasePictureColor);

  // Map the averaged spin to a tone with an S curve, so most of a domain
  // is flat colour and the change happens at its wall.
  float tone = smoothstep(-0.7, 0.7, state.g);
  vec3 color = mix(downColor, upColor, tone);

  // Draw the walls as a fine darker line: where the average is near 0 and
  // the sites disagree. Lightness only, so the hue is kept.
  float wall = (1.0 - smoothstep(0.0, 0.5, abs(state.g))) * smoothstep(0.15, 0.6, state.b);
  color.x *= 1.0 - 0.45 * uPhaseWalls * wall;

  // Back to a display colour, dithered so the soft transitions do not band.
  fragColor = vec4(dither(oklabToDisplay(color), gl_FragCoord.xy), 1.0);
}
