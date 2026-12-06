/**
 * @name Spectral Anatomy
 * @what The picture taken apart into its wavelengths, as a prism or a
 *       simple lens would: edges grow fringes whose colours come from how
 *       the eye sees each wavelength, white areas stay white, and an
 *       analysis mode spreads one slit of the picture into a calibrated
 *       spectrogram.
 * @how  The picture's red, green and blue are spread into a smooth
 *       spectrum by three overlapping curves that add up to a flat white,
 *       a simple stand-in for a real spectrum, which a picture does not
 *       record. Each sampled wavelength is moved by how much more or less
 *       than yellow light the glass bends it, from the Cauchy equation with
 *       its constant set by the Abbe number, then weighed by the CIE 1931
 *       colour-matching functions (the fit of Wyman, Sloan and Shirley) and
 *       summed into XYZ and on to sRGB. A fixed calibration, measured from
 *       the same samples, brings an undispersed picture back exactly.
 * @interview Spectral dispersion resamples the picture once per wavelength,
 *            offset by the Cauchy equation and weighted by the CIE colour
 *            matching functions, so fringes get their real colours and
 *            white still adds up to white.
 */

#include "noise.glsl"
#include "color.glsl"

// What the glass does: a prism bends every wavelength one way, a lens bends
// them outward from its centre, and the spectrograph spreads a slit of the
// picture into its spectrum.
uniform int uSpectralMode; // @ui label="Mode" group="Glass" options="Prism,Lens,Spectrograph" default=0

// How far the glass bends light, in frame heights: the deviation of yellow
// light, which sets how wide the fringes are.
uniform float uSpectralDeviation; // @ui label="Deviation" group="Glass" min=0 max=4 step=0.01 default=0.8

// The glass's Abbe number: how little it separates the colours for the
// same bend. Flint glass is near 30, crown glass near 60, fluorite 95.
uniform float uSpectralAbbe; // @ui label="Abbe number" group="Glass" min=15 max=95 step=0.5 default=32

// Which way the prism bends the light, in degrees from the frame's right.
uniform float uSpectralAngle; // @ui label="Prism angle" group="Glass" min=0 max=360 step=1 default=20

// How far the lens centre and the slit follow the pointer. 0 keeps them
// where the controls put them.
uniform float uSpectralPointer; // @ui label="Pointer" group="Glass" min=0 max=1 step=0.01 default=1

// Where the spectrograph's slit cuts the picture, as a share of its width.
uniform float uSpectralSlit; // @ui label="Slit" group="Spectrograph" min=0.02 max=0.98 step=0.001 default=0.5

// How tall the spectrogram is, as a share of the frame.
uniform float uSpectralBand; // @ui label="Band height" group="Spectrograph" min=0.15 max=0.6 step=0.01 default=0.32

// How much of each wavelength's own colour the spectrogram shows. 0 draws
// it as a black and white plate, as a lab spectrograph records it.
uniform float uSpectralTrueColor; // @ui label="True colour" group="Spectrograph" min=0 max=1 step=0.01 default=0

// How many wavelengths each pixel samples. More smooths the fringes into a
// continuous spread, and costs more.
uniform int uSpectralSamples; // @ui label="Wavelengths" group="Quality" min=4 max=32 default=16

// Picks a different scatter of the sampled wavelengths between pixels.
uniform int uSpectralSeed; // @ui label="Seed" group="Quality" min=0 max=999 default=1

// The most wavelengths a quality level allows: 8 at Low, 12 at Medium, 20
// at High and 32 at Ultra. The loops run to this fixed count.
#if PASS_LEVEL == 0
const int LEVEL_SAMPLES = 8;
#elif PASS_LEVEL == 1
const int LEVEL_SAMPLES = 12;
#elif PASS_LEVEL == 2
const int LEVEL_SAMPLES = 20;
#else
const int LEVEL_SAMPLES = 32;
#endif

// The visible range sampled, in nanometres: deep violet to deep red. Past
// these ends the eye's response is all but nothing.
const float SHORTEST = 380.0;
const float LONGEST = 720.0;

// The three Fraunhofer lines that define an Abbe number, in micrometres:
// blue hydrogen (F), yellow helium (d) and red hydrogen (C).
const float LINE_F = 0.4861;
const float LINE_D = 0.5876;
const float LINE_C = 0.6563;

// XYZ to linear sRGB, the standard matrix for a D65 white, written as its
// columns as GLSL expects.
const mat3 XYZ_TO_RGB = mat3(
  3.2406, -0.9689, 0.0557,
  -1.5372, 1.8758, -0.2040,
  -0.4986, 0.0415, 1.0570
);

// One lobe of the colour-matching fit: a bell curve that is wider on one
// side of its peak than the other.
float lobe(float wavelength, float peak, float widthBelow, float widthAbove) {
  // Measured in the width that applies on this side of the peak.
  float offset = (wavelength - peak) / (wavelength < peak ? widthBelow : widthAbove);
  return exp(-0.5 * offset * offset);
}

// The CIE 1931 standard observer: how strongly the eye's X, Y and Z
// responses see a wavelength in nanometres. The lobes are the multi-lobe
// fit of Wyman, Sloan and Shirley (JCGT 2013), within a few percent of the
// tabulated curves.
vec3 colorMatching(float wavelength) {
  // X has a red lobe, a smaller violet one and a small dip in the cyan.
  float x = 1.056 * lobe(wavelength, 599.8, 37.9, 31.0) + 0.362 * lobe(wavelength, 442.0, 16.0, 26.7) - 0.065 * lobe(wavelength, 501.1, 20.4, 26.2);
  // Y, which is also brightness, peaks in the green.
  float y = 0.821 * lobe(wavelength, 568.8, 46.9, 40.5) + 0.286 * lobe(wavelength, 530.9, 16.3, 31.1);
  // Z covers the blues.
  float z = 1.217 * lobe(wavelength, 437.0, 11.8, 36.0) + 0.681 * lobe(wavelength, 459.0, 26.0, 13.8);
  return vec3(x, y, z);
}

// How much the picture's red, green and blue each give to a wavelength. The
// three curves overlap smoothly and add to 1 everywhere, so white light
// becomes a flat spectrum.
vec3 spectralBasis(float wavelength) {
  // Blue covers the short end and fades out through the cyan.
  float blue = 1.0 - smoothstep(420.0, 560.0, wavelength);
  // Red rises through the orange and covers the long end.
  float red = smoothstep(540.0, 660.0, wavelength);
  // Green is what is left between them.
  return vec3(red, 1.0 - red - blue, blue);
}

// How far a wavelength is bent beyond yellow light, as a share of yellow's
// own bend. From the Cauchy equation n = A + B / wavelength^2: the share is
// B (1/wavelength^2 - 1/d^2) over (n_d - 1), and the Abbe number V fixes B
// as (n_d - 1) / (V (1/F^2 - 1/C^2)), so the glass's index cancels out.
float extraBend(float wavelength) {
  // Micrometres, as the Cauchy constants use.
  float micrometres = wavelength * 0.001;
  // Positive for blue, which bends more; negative for red.
  return (1.0 / (micrometres * micrometres) - 1.0 / (LINE_D * LINE_D)) / (uSpectralAbbe * (1.0 / (LINE_F * LINE_F) - 1.0 / (LINE_C * LINE_C)));
}

// A wavelength's own colour as a display swatch: its sRGB response with the
// parts outside what a screen can show cut away, at full brightness.
vec3 wavelengthColor(float wavelength) {
  // The response, without its negative parts.
  vec3 color = max(XYZ_TO_RGB * colorMatching(wavelength), 0.0);
  // Scaled so its strongest channel is 1, never dividing by 0.
  return color / max(max(color.r, max(color.g, color.b)), 1e-4);
}

// The picture at a position, as light. Past the frame's edge it reads the
// edge's colour, so a fringe there does not pull in black.
vec3 pictureLight(vec2 uv) {
  return toLinear(texture(uInput, clamp(uv, 0.0, 1.0)).rgb);
}

// The spectrogram: the slit's picture spread out by wavelength across the
// band, with the shortest at the left.
vec3 spectrogram(vec2 uv, float slit, float bandTop) {
  // Width over height, and the size of a pixel in frame heights.
  float aspect = uResolution.x / uResolution.y;
  float pixel = 1.0 / uResolution.y;
  // A margin either side of the spectrum, in frame heights.
  float margin = 0.06;
  // The wavelength this column shows.
  float across = (uv.x * aspect - margin) / (aspect - 2.0 * margin);
  float wavelength = mix(SHORTEST, LONGEST, across);
  // The ruler along the bottom of the band takes its lowest sixth.
  float ruler = bandTop / 6.0;
  // Each row of the band above the ruler shows one row of the slit, the
  // band's height covering the whole picture's.
  float row = clamp((uv.y - ruler) / (bandTop - ruler), 0.0, 1.0);

  // The slit is three pixels wide: average across it.
  vec3 slitLight = vec3(0.0);
  for (int tap = -1; tap <= 1; tap++) {
    slitLight += pictureLight(vec2(slit + float(tap) / uResolution.x, row));
  }
  slitLight /= 3.0;

  // How much light this wavelength carries in the slit's spectrum.
  float strength = dot(slitLight, spectralBasis(wavelength));
  // Drawn as a plate's grey, or tinted toward the wavelength's colour.
  vec3 plate = strength * mix(vec3(1.0), toLinear(wavelengthColor(wavelength)), uSpectralTrueColor);
  // Outside the measured range the band is plain dark slate.
  vec3 slate = toLinear(vec3(0.07, 0.075, 0.085));
  float inRange = step(0.0, across) * step(across, 1.0);
  vec3 light = mix(slate, plate, inRange * step(ruler, uv.y));

  // The ruler: a tick every 10 nanometres, taller every 50 and tallest
  // every 100, in bone white on the slate.
  float nanometresPerPixel = (LONGEST - SHORTEST) / ((aspect - 2.0 * margin) * uResolution.y);
  // Distance to the nearest tick of each kind, in pixels.
  float toTen = abs(mod(wavelength + 5.0, 10.0) - 5.0) / nanometresPerPixel;
  float toFifty = abs(mod(wavelength + 25.0, 50.0) - 25.0) / nanometresPerPixel;
  float toHundred = abs(mod(wavelength + 50.0, 100.0) - 50.0) / nanometresPerPixel;
  // Height up the ruler, 0 at its foot and 1 at its top.
  float up = uv.y / ruler;
  // Each tick is a pixel wide and reaches its own height.
  float tick = (1.0 - smoothstep(0.5, 1.2, toTen)) * step(up, 0.3);
  tick = max(tick, (1.0 - smoothstep(0.5, 1.2, toFifty)) * step(up, 0.55));
  tick = max(tick, (1.0 - smoothstep(0.5, 1.4, toHundred)) * step(up, 0.85));
  // The three Fraunhofer lines the Abbe number is defined by, marked as
  // thin full-height rules through the spectrum itself.
  float toLines = min(abs(wavelength - LINE_F * 1000.0), min(abs(wavelength - LINE_D * 1000.0), abs(wavelength - LINE_C * 1000.0))) / nanometresPerPixel;
  float fraunhofer = (1.0 - smoothstep(0.3, 1.0, toLines)) * step(ruler, uv.y) * 0.35;
  // Ticks and lines only within the measured range.
  vec3 bone = toLinear(vec3(0.91, 0.89, 0.85));
  light = mix(light, bone, max(tick, fraunhofer) * inRange);
  // A one-pixel rule along the top of the band separates it from the picture.
  light = mix(light, bone * 0.5, 1.0 - smoothstep(0.0, 1.0, abs(uv.y - bandTop) / pixel));
  return light;
}

void main() {
  // Width over height, so distances are the same both ways.
  float aspect = uResolution.x / uResolution.y;
  // This pixel's place in frame heights.
  vec2 point = vec2(vUv.x * aspect, vUv.y);
  // Where the pointer is: it rests at the middle, which is also where the
  // lens centre and the slit sit by default.
  vec2 pointer = vec2(uMouse.x * aspect, uMouse.y);
  vec2 centre = mix(vec2(0.5 * aspect, 0.5), pointer, uSpectralPointer);

  // The spectrograph draws its band at the bottom and the plain picture
  // above it, with the slit marked.
  if (uSpectralMode == 2) {
    // The slit's place across the picture, 0 to 1.
    float slit = mix(uSpectralSlit, uMouse.x + uSpectralSlit - 0.5, uSpectralPointer);
    slit = clamp(slit, 0.01, 0.99);
    float bandTop = uSpectralBand;
    vec3 light;
    if (vUv.y < bandTop) {
      light = spectrogram(vUv, slit, bandTop);
    } else {
      // The picture, dimmed a little so the slit stands out.
      light = pictureLight(vUv) * 0.8;
      // The slit: two thin jaws either side of a bright line, the way it
      // looks lit from behind.
      float fromSlit = abs(vUv.x - slit) * uResolution.x;
      light = mix(light, pictureLight(vUv) * 1.15, 1.0 - smoothstep(1.0, 2.0, fromSlit));
      light *= 1.0 - 0.6 * (smoothstep(1.5, 2.5, fromSlit) - smoothstep(3.0, 4.0, fromSlit));
    }
    fragColor = vec4(dither(toDisplay(light), gl_FragCoord.xy), 1.0);
    return;
  }

  // Which way and how far yellow light is bent at this pixel, in frame
  // heights: one way for the prism, outward from the centre for the lens
  // (more the further out, as lateral colour in a lens grows).
  float angle = radians(uSpectralAngle);
  vec2 prismBend = vec2(cos(angle), sin(angle));
  vec2 bend = uSpectralMode == 0 ? prismBend : (point - centre) * 0.5;
  bend *= uSpectralDeviation;

  // How many wavelengths to sample, held to what the quality level allows.
  int samples = clamp(uSpectralSamples, 4, LEVEL_SAMPLES);
  // Each pixel starts its evenly spaced wavelengths at its own random
  // offset, so the gaps between samples turn into fine grain rather than
  // separate coloured copies.
  float jitter = hash(gl_FragCoord.xy + float(uSpectralSeed) * 13.0);

  // The sum of every wavelength's contribution as sRGB light, and the
  // calibration: what an undispersed picture would add up to, as a matrix.
  vec3 total = vec3(0.0);
  mat3 calibration = mat3(0.0);
  for (int index = 0; index < LEVEL_SAMPLES; index++) {
    // Skip samples beyond the chosen count.
    if (index >= samples) {
      continue;
    }
    // This sample's wavelength.
    float wavelength = mix(SHORTEST, LONGEST, (float(index) + jitter) / float(samples));
    // Its response in linear sRGB, through XYZ.
    vec3 response = XYZ_TO_RGB * colorMatching(wavelength);
    // How the picture's channels make up this wavelength.
    vec3 basis = spectralBasis(wavelength);
    // Where this wavelength's light at this pixel came from: moved back
    // along the bend by its extra share of it.
    vec2 from = point - bend * extraBend(wavelength);
    vec3 picture = pictureLight(vec2(from.x / aspect, from.y));
    // Its spectral strength there, seen through the colour matching.
    total += response * dot(picture, basis);
    // The same wavelength with no bend adds to the calibration.
    calibration += outerProduct(response, basis);
  }

  // Undo the calibration, so that with no bend the picture comes back
  // exactly and white stays white.
  vec3 light = inverse(calibration) * total;
  // The colour-matching response is negative in places a screen cannot
  // show, so a vivid fringe can dip below 0; light cannot.
  light = max(light, 0.0);

  fragColor = vec4(dither(toDisplay(light), gl_FragCoord.xy), 1.0);
}
