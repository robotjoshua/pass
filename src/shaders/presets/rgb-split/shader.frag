/**
 * @name RGB Split
 * @what Pulls the red and blue channels apart and tears random bands of the
 *       picture sideways, like a video signal breaking up.
 * @how  The frame is cut into horizontal bands. A hash function gives each
 *       band a new random number several times a second, and a band whose
 *       number is high enough is shifted sideways. The picture is then read
 *       three times: red a little to one side, green in place and blue a
 *       little to the other, which separates the colours at every edge.
 * @interview An RGB split samples the texture once per colour channel at
 *            slightly different positions, and the glitch comes from
 *            offsetting whole rows by a hash of the row and the time.
 */

// How far red and blue are pulled from green, as a fraction of the frame.
uniform float uSplitAmount; // @ui label="Amount" group="Split" min=0 max=0.05 step=0.001 default=0.006

// The direction the channels separate in. 1,0 is sideways and 0,1 is upright.
uniform vec2 uSplitDirection; // @ui label="Direction" group="Split" min=-1 max=1 step=0.01 default=1,0

// Turns the sideways tears on or off.
uniform bool uTearEnabled; // @ui label="Enabled" group="Tear" default=true

// How far a torn band jumps sideways, as a fraction of the frame width.
uniform float uTearAmount; // @ui label="Amount" group="Tear" min=0 max=0.2 step=0.001 default=0.03

// How many horizontal bands the frame is cut into.
uniform int uTearBands; // @ui label="Bands" group="Tear" min=2 max=64 default=14

// How many times a second the bands pick new random numbers.
uniform float uTearRate; // @ui label="Rate" group="Tear" min=1 max=30 step=1 default=8

// How many bands are torn at once: 0 is none and 1 is all of them.
uniform float uTearChance; // @ui label="Chance" group="Tear" min=0 max=1 step=0.01 default=0.15

// Turn two numbers into one that looks random, between 0 and 1. The sine of a
// large number changes wildly with tiny changes to its input, and fract()
// keeps only the digits after the decimal point, which hides the pattern.
float hash(vec2 seed) {
  return fract(sin(dot(seed, vec2(127.1, 311.7))) * 43758.5453);
}

void main() {
  // Which band this pixel is in, counting up from the bottom of the frame.
  float band = floor(vUv.y * float(uTearBands));

  // A counter that steps up uTearRate times a second. Using it as part of the
  // seed gives every band a new random number at each step.
  float tick = floor(uTime * uTearRate);

  // This band's random number for this tick.
  float chance = hash(vec2(band, tick));

  // 1 when the band is torn, 0 when it is left alone.
  float torn = step(1.0 - uTearChance, chance);

  // A second random number for the same band and tick, moved to run from -1
  // to 1, so a torn band can jump either left or right by any distance.
  float jump = hash(vec2(tick, band)) * 2.0 - 1.0;

  // With tearing switched off nothing is shifted.
  float tear = uTearEnabled ? torn * jump * uTearAmount : 0.0;

  // The position to read from: this pixel, moved sideways if its band is torn.
  vec2 uv = vUv + vec2(tear, 0.0);

  // How far red and blue sit from green.
  vec2 split = uSplitDirection * uSplitAmount;

  // Read each colour from its own position: red one way, blue the other.
  float red = texture(uInput, uv + split).r;
  float green = texture(uInput, uv).g;
  float blue = texture(uInput, uv - split).b;

  // Put the three channels back together and write them, fully opaque.
  fragColor = vec4(red, green, blue, 1.0);
}
