/**
 * @name Magnetic Typography
 * @what Iron filings sprinkled over a dark card above a magnet shaped like
 *       input A: they turn to follow the field, crowd onto the edges of the
 *       letters and comb out along the field lines between them. The
 *       pointer is a second magnet that drags filings away; they settle
 *       back when it leaves. Made for a Text source.
 * @how  Input A's brightness is treated as the magnet: blurred, it is a
 *       magnetic potential, sampled by every filing on three rings around
 *       it, whose averages give the potential's slope and curvature. As
 *       "Pole faces" the field is the slope, as from a charged sheet; as
 *       "Bar magnets" the letters are magnetised one way and the field is
 *       the curvature along that way, which loops from one side of each
 *       stroke to the other. A filing turns toward the field line it sits
 *       on and slides, against the card's friction, up the gradient of the
 *       field's strength, as a soft iron grain does. The blur is a Gaussian
 *       stand-in for the true long-range kernel, and the pull uses the
 *       pole-face field in both modes; filings do not touch each other.
 * @interview Each filing is a particle that samples a blurred copy of the
 *            word as a magnetic potential, turns along its gradient and
 *            creeps toward a stronger field, so the letters' field lines
 *            appear the way they do on paper over a magnet.
 * @particles 393216
 * @simulate 1
 */

#include "noise.glsl"
#include "color.glsl"

// What shape the word's field takes: "Pole faces" sends field lines
// straight out of every edge, "Bar magnets" magnetises the strokes one way
// so the lines loop from one side of each stroke to the other.
uniform int uMagneticField; // @ui label="Magnet" group="Field" options="Pole faces,Bar magnets" default=0

// The way the bar magnets point, in degrees: 0 across the frame, 90 up it.
uniform float uMagneticDirection; // @ui label="Direction" group="Field" min=0 max=180 step=1 default=0

// How far the field reaches from the strokes, in frame heights.
uniform float uMagneticReach; // @ui label="Reach" group="Field" min=0.01 max=0.08 step=0.001 default=0.03

// How hard the field pulls filings toward the strokes.
uniform float uMagneticPull; // @ui label="Pull" group="Field" min=0 max=2 step=0.01 default=1

// How much the card holds a filing still: a weak pull is not enough to
// move it.
uniform float uMagneticFriction; // @ui label="Friction" group="Field" min=0 max=1 step=0.01 default=0.3

// How quickly a filing turns to lie along the field.
uniform float uMagneticAlignment; // @ui label="Alignment" group="Field" min=0 max=1 step=0.01 default=0.6

// How strong the card is tapped every few seconds, which shakes filings
// loose so they move on and settle again.
uniform float uMagneticTapping; // @ui label="Tapping" group="Field" min=0 max=1 step=0.01 default=0.25

// How strongly the pointer pulls. 0 ignores it.
uniform float uMagneticPointer; // @ui label="Pointer" group="Field" min=0 max=2 step=0.01 default=0.8

// How many of the filings are on the card, from a light dusting to all.
uniform float uMagneticAmount; // @ui label="Amount" group="Filings" min=0.1 max=1 step=0.01 default=1

// How long each filing is, against the usual.
uniform float uMagneticLength; // @ui label="Length" group="Filings" min=0.5 max=2.5 step=0.01 default=1

// How bright the filings are.
uniform float uMagneticBrightness; // @ui label="Brightness" group="Filings" min=0.1 max=3 step=0.01 default=1.4

// The colour of the filings.
uniform vec3 uMagneticColor; // @ui label="Colour" group="Filings" default=#c3c6ca

// Picks another sprinkle of filings.
uniform int uMagneticSeed; // @ui label="Seed" group="Filings" min=0 max=999 default=3

// Each filing is drawn as three dots in a row, so it reads as a short
// stroke that shows which way it lies. The three points of a filing run
// exactly the same sums from the same start, so they move as one.
const int DOTS_PER_FILING = 3;

// How many samples each of the three rings takes around a filing. More
// gives a smoother field; low quality takes fewer.
#if PASS_QUALITY == 1
const int RING_SAMPLES = 8;
#else
const int RING_SAMPLES = 5;
#endif

// The three rings, as shares of the Reach: near, at and beyond it. Their
// sum gives a field that falls away gradually, as a real magnet's does,
// instead of stopping at one blur radius.
const vec3 RING_SCALES = vec3(0.5, 1.0, 2.2);

// The length of a filing, in frame heights, at Length 1: about 7 pixels on
// a frame 1080 high.
const float FILING_LENGTH = 0.0065;

// The fastest a filing slides, in frame heights a second.
const float TOP_SPEED = 0.06;

// How often the card is tapped, in seconds, and how long each tap's shiver
// lasts.
const float TAP_EVERY = 4.0;
const float TAP_LENGTH = 0.35;

// Half a turn: a filing has no head or tail, so its angle repeats every pi.
const float PI = 3.14159265;

// The field around one point, measured on the card.
struct Field {
  vec2 slope;     // the potential's slope (dimensionless: change across the ring)
  vec3 curvature; // its curvature, xx, yy and xy (dimensionless the same way)
};

// The magnet's strength at a place: input A's brightness there.
float magnetAt(vec2 uv) {
  // Read the picture in a vertex shader, at its full size.
  return luminance(textureLod(uInput, uv, 0.0).rgb);
}

// Measure the potential's slope and curvature around `uv` from rings of
// samples. On a ring of radius r, a slope shows as the first wave of the
// samples around the ring, and a curvature as the second, so averaging the
// samples against cos and sin of the angle and of twice the angle recovers
// them. Each filing turns its rings by its own angle `turn`, so the small
// errors of a few samples differ from filing to filing but never flicker.
Field measure(vec2 uv, float turn) {
  // Width over height, to keep the rings round on the card.
  float aspect = uResolution.x / uResolution.y;
  // The brightness under the filing itself, for the curvature.
  float centre = magnetAt(uv);
  Field field;
  field.slope = vec2(0.0);
  field.curvature = vec3(0.0);
  for (int ring = 0; ring < 3; ring++) {
    // This ring's radius, in frame heights.
    float radius = uMagneticReach * RING_SCALES[ring];
    // The running sums: mean, first wave (x, y), second wave (cos, sin).
    float mean = 0.0;
    vec2 first = vec2(0.0);
    vec2 second = vec2(0.0);
    for (int index = 0; index < RING_SAMPLES; index++) {
      // The sample's angle around the ring.
      float angle = (float(index) + turn) * 2.0 * PI / float(RING_SAMPLES);
      // Its direction from the filing.
      vec2 direction = vec2(cos(angle), sin(angle));
      // The brightness there; the offset is made round on the card.
      float reading = magnetAt(uv + direction * radius / vec2(aspect, 1.0));
      // Add it to each sum.
      mean += reading;
      first += reading * direction;
      second += reading * vec2(cos(2.0 * angle), sin(2.0 * angle));
    }
    // Averages over the ring.
    mean /= float(RING_SAMPLES);
    first /= float(RING_SAMPLES);
    second /= float(RING_SAMPLES);
    // The slope times the radius: twice the first wave. Measured in units
    // of the ring, each ring weighs in equally.
    field.slope += 2.0 * first;
    // The curvature times the radius squared: the mean less the centre
    // gives a quarter of the sum of the two curvatures; the second wave
    // gives an eighth of their difference and a quarter of the cross term.
    float sum = 4.0 * (mean - centre);
    float difference = 8.0 * second.x;
    field.curvature += vec3(0.5 * (sum + difference), 0.5 * (sum - difference), 4.0 * second.y);
  }
  // Average the three rings.
  field.slope /= 3.0;
  field.curvature /= 3.0;
  return field;
}

// The magnetic field a filing feels from the word, as a direction and
// strength (strength about 0 to 1).
vec2 wordField(Field field) {
  if (uMagneticField == 1) {
    // Bar magnets: the field of a body magnetised along a direction is the
    // curvature of the potential along it.
    float angle = radians(uMagneticDirection);
    vec2 magnetisation = vec2(cos(angle), sin(angle));
    // The curvature as a 2 by 2 matrix, applied to that direction.
    return mat2(field.curvature.x, field.curvature.z, field.curvature.z, field.curvature.y) * magnetisation;
  }
  // Pole faces: the field is the slope of the potential.
  return field.slope;
}

// The pointer, in frame heights from the filing, or far away if it is
// resting at the centre, which is where it sits before it enters the
// preview: a pointer at rest must not pull.
vec2 pointerOffset(vec2 uv) {
  // Whether the pointer has moved off its resting place.
  float present = step(0.0001, distance(uMouse, vec2(0.5)));
  // From the filing to the pointer, made square on the card.
  vec2 offset = (uMouse - uv) * vec2(uResolution.x / uResolution.y, 1.0);
  // Far away when absent, so its pull is nothing.
  return mix(vec2(100.0), offset, present);
}

void main() {
  // State: xy the filing's place on the card (0-1); z the way it lies, an
  // angle 0 to pi; w how strong the field is where it lies (0-1), kept for
  // the drawing.
  int filing = gl_VertexID / DOTS_PER_FILING;
  // Which of the filing's three dots this point is: -1, 0 or 1.
  float dotPlace = float(gl_VertexID - filing * DOTS_PER_FILING - 1);
  // The filing's name for random draws, moved by the seed.
  vec2 name = vec2(float(filing), float(uMagneticSeed) * 7.0 + 0.5);
  // The filing's own turn for its rings, 0 to 1 of a sample's spacing.
  float turn = hash(name + vec2(0.0, 3.0));
  // Width over height of the card.
  float aspect = uResolution.x / uResolution.y;

  if (uStep >= 0) {
    // Where it was, or at the start, a random sprinkle over the card.
    vec2 place = uStep == 0 ? vec2(hash(name), hash(name + vec2(0.0, 1.0))) : aState.xy;
    // The way it lay, or at the start, a random way.
    float lying = uStep == 0 ? hash(name + vec2(0.0, 2.0)) * PI : aState.z;

    // The field here, from the word and from the pointer.
    Field field = measure(place, turn);
    vec2 magnet = wordField(field);
    // The pointer's own field: outward from it, falling with the square
    // of distance like a small pole, so it only rules near the pointer.
    vec2 toPointer = pointerOffset(place);
    float pointerDistance = length(toPointer);
    vec2 pointerField = -toPointer / (pointerDistance + 0.0001) * 0.003 * uMagneticPointer / ((pointerDistance + 0.04) * (pointerDistance + 0.04));
    vec2 total = magnet + pointerField;
    // The field's strength, gently saturated to 0-1.
    float strength = length(total);
    float shown = strength / (strength + 0.15);

    // Turn toward the field line. A filing has no head, so it takes the
    // shorter way to either end of the line.
    float target = atan(total.y, total.x + 0.000001);
    // The difference folded into -pi/2..pi/2.
    float difference = mod(target - lying + 0.5 * PI, PI) - 0.5 * PI;
    // A strong field turns it fast; a field of nothing leaves it as it
    // lies. The start lays every filing straight onto its line.
    float turnShare = uStep == 0 ? shown : clamp(uDelta * 10.0 * uMagneticAlignment * shown, 0.0, 1.0);
    lying = mod(lying + difference * turnShare, PI);

    // The pull: a soft iron grain moves toward a stronger field, up the
    // gradient of the field's strength squared, which for the pole-face
    // field is twice the curvature times the slope.
    vec2 pull = 2.0 * mat2(field.curvature.x, field.curvature.z, field.curvature.z, field.curvature.y) * field.slope;
    // Into a speed per frame height of reach.
    pull *= uMagneticPull / uMagneticReach * 0.02;
    // The pointer's pull: toward it, strongest close by.
    pull += toPointer / (pointerDistance + 0.0001) * 0.4 * uMagneticPointer / ((pointerDistance + 0.04) * (pointerDistance + 0.04)) * 0.004;

    // A tap: every few seconds the card shivers for a moment, which takes
    // the friction away and gives each filing a small random kick.
    float tapPhase = mod(uTime, TAP_EVERY);
    float tapping = uMagneticTapping * step(tapPhase, TAP_LENGTH) * (1.0 - tapPhase / TAP_LENGTH);
    vec2 kick = (vec2(hash(name + vec2(float(uStep % 4096), 5.0)), hash(name + vec2(float(uStep % 4096), 9.0))) - 0.5) * tapping * 0.6;

    // The card's friction holds the filing until the pull beats it; then
    // it slides with what is left, never faster than the top speed.
    float holding = uMagneticFriction * 0.6 * (1.0 - tapping);
    float pullStrength = length(pull);
    vec2 moving = pull * max(pullStrength - holding, 0.0) / (pullStrength + 0.0001) + kick;
    // Saturate gently toward the top speed.
    vec2 velocity = moving / (1.0 + length(moving)) * TOP_SPEED;
    // Move, in frame heights, made into the card's 0-1 units; the start
    // does not move.
    place += uStep == 0 ? vec2(0.0) : velocity * uDelta / vec2(aspect, 1.0);
    // Filings stay on the card.
    place = clamp(place, 0.0, 1.0);

    vState = vec4(place, lying, shown);
    return;
  }

  // Draw. Some filings are left off the card at lower amounts.
  if (hash(name + vec2(0.0, 4.0)) > uMagneticAmount) {
    // Outside the frame and of no size.
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    gl_PointSize = 0.0;
    vColor = vec4(0.0);
    return;
  }
  // The filing's own length, a little different for each.
  float filingLength = FILING_LENGTH * uMagneticLength * mix(0.6, 1.4, hash(name + vec2(0.0, 6.0)));
  // This dot's place along the filing.
  vec2 along = vec2(cos(aState.z), sin(aState.z)) * filingLength * 0.5 * dotPlace;
  // On the card, made into the card's 0-1 units.
  vec2 drawnAt = aState.xy + along / vec2(aspect, 1.0);
  // Into the frame, -1 to 1.
  gl_Position = vec4(drawnAt * 2.0 - 1.0, 0.0, 1.0);

  // Dot width in real pixels, never under one.
  float width = max(1.0, 1.4 * uResolution.y / 1080.0);
  gl_PointSize = width;

  // Share the light so the card looks the same at any frame size: the
  // frame's pixels over all dots' area, at full amount.
  float share = uResolution.x * uResolution.y / (float(uParticleCount) * width * width);
  // Filings in a strong field stand out against loose ones.
  float standing = 0.3 + 0.7 * aState.w;
  // 0.35 sets the level: single filings readable, crowds bright.
  vColor = vec4(uMagneticColor, 0.35 * uMagneticBrightness * share * standing);
}
