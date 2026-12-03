/**
 * @name Bloom
 * @what Makes the brightest parts of the picture glow, spilling soft light
 *       into their surroundings, as a real lens does with strong highlights.
 * @how  For each pixel the shader looks at a ring of nearby positions laid
 *       out on a spiral. At each one it keeps only the light above a
 *       brightness threshold, and adds those up with nearer positions
 *       counting for more. That sum is a blurred copy of just the highlights,
 *       which is added back on top of the original picture.
 * @interview Bloom is a bright-pass filter followed by a blur, added back
 *            over the image. Here both happen in one pass by sampling a
 *            spiral of taps and thresholding each one.
 */

// How bright a pixel must be before it glows. Lower makes more of the
// picture bloom.
uniform float uThreshold; // @ui label="Threshold" group="Bloom" min=0 max=1 step=0.01 default=0.8

// How gradually pixels near the threshold join in, which avoids hard cut-offs.
uniform float uKnee; // @ui label="Softness" group="Bloom" min=0.01 max=0.5 step=0.01 default=0.2

// How strong the glow is when it is added back.
uniform float uIntensity; // @ui label="Intensity" group="Bloom" min=0 max=3 step=0.01 default=0.7

// How far the glow spreads, as a fraction of the frame height.
uniform float uRadius; // @ui label="Radius" group="Bloom" min=0.005 max=0.15 step=0.001 default=0.04

// A colour the glow is multiplied by. White keeps the highlight's own colour.
uniform vec3 uGlowTint; // @ui label="Tint" group="Bloom" default=#ffffff

// How many positions are read around each pixel. Every one is a texture
// read, which is the main cost of this effect, so low quality halves it and
// the glow gets a little grainier.
#if PASS_QUALITY == 1
const int TAPS = 32;
#else
const int TAPS = 16;
#endif

// The golden angle in radians. Turning by this much between taps spreads
// them evenly over a disc with no visible rows or spokes, the way seeds sit
// in a sunflower.
const float GOLDEN_ANGLE = 2.39996;

// How much each channel adds to perceived brightness.
const vec3 LUMA_WEIGHTS = vec3(0.2126, 0.7152, 0.0722);

// Keep only the part of a colour that is brighter than the threshold.
vec3 brightPass(vec3 color) {
  // Luminance: the perceived brightness as a single number.
  float luminance = dot(color, LUMA_WEIGHTS);
  // 0 below the threshold, easing up to 1 across the knee above it.
  float amount = smoothstep(uThreshold, uThreshold + uKnee, luminance);
  return color * amount;
}

void main() {
  // The picture arriving from the layer before this one.
  vec3 color = texture(uInput, vUv).rgb;

  // The glow radius in 0-1 units on each axis. Dividing x by the aspect
  // ratio keeps the glow round on a wide frame.
  vec2 radius = uRadius * vec2(uResolution.y / uResolution.x, 1.0);

  // The running total of light, and of the weights used, so the result can
  // be averaged at the end.
  vec3 glow = vec3(0.0);
  float totalWeight = 0.0;

  for (int tap = 0; tap < TAPS; tap++) {
    // How far along the spiral this tap is, from just above 0 to 1.
    float progress = (float(tap) + 0.5) / float(TAPS);

    // The square root spaces taps evenly by area, so they do not crowd the
    // centre.
    float distanceOut = sqrt(progress);

    // Each tap is turned one golden angle further round than the last.
    float angle = float(tap) * GOLDEN_ANGLE;

    // The position of this tap relative to the pixel.
    vec2 offset = vec2(cos(angle), sin(angle)) * distanceOut * radius;

    // Nearer taps count for more, giving a glow that fades with distance.
    float weight = 1.0 - distanceOut * 0.8;

    // Read the picture there, keep only its highlights, and add them in.
    glow += brightPass(texture(uInput, vUv + offset).rgb) * weight;
    totalWeight += weight;
  }

  // Average the taps to get the blurred highlights.
  glow /= totalWeight;

  // Add the tinted glow on top of the original picture.
  color += glow * uGlowTint * uIntensity;

  // Write the result, fully opaque.
  fragColor = vec4(color, 1.0);
}
