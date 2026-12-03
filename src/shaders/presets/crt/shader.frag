/**
 * @name CRT
 * @what Makes the picture look as if it is shown on an old glass television:
 *       a slightly bulging screen, dark lines between the rows, fine red,
 *       green and blue stripes, and dim corners.
 * @how  The position each pixel reads from is pushed outward more the
 *       further it is from the centre, which curves the picture like glass,
 *       and anything past the edge of the tube is black. A sine wave down
 *       the screen darkens the gaps between rows to make scanlines. Every
 *       third column of pixels then keeps mostly red, green or blue, which
 *       imitates the phosphor stripes of the tube.
 * @interview A CRT effect is a barrel distortion of the UVs, then a sine for
 *            scanlines and a three-pixel repeating colour mask, all
 *            multiplied over the image.
 */

// How much the screen bulges. 0 is flat.
uniform float uCurvature; // @ui label="Curvature" group="Screen" min=0 max=0.5 step=0.01 default=0.12

// How dark the corners of the screen get.
uniform float uVignette; // @ui label="Vignette" group="Screen" min=0 max=1 step=0.01 default=0.3

// How much the whole screen is brightened, to make up for the light the
// lines and stripes take away.
uniform float uBrightness; // @ui label="Brightness" group="Screen" min=0.5 max=2 step=0.01 default=1.25

// How much the brightness wavers, like an unsteady power supply.
uniform float uFlicker; // @ui label="Flicker" group="Screen" min=0 max=0.2 step=0.005 default=0.015

// How many rows the screen has. Old televisions showed about 240.
uniform float uScanlineCount; // @ui label="Count" group="Scanlines" min=60 max=720 step=1 default=240

// How dark the gaps between rows are. 0 hides the lines.
uniform float uScanlineStrength; // @ui label="Strength" group="Scanlines" min=0 max=1 step=0.01 default=0.4

// How strongly the red, green and blue stripes show.
uniform float uMaskStrength; // @ui label="Strength" group="Colour mask" min=0 max=1 step=0.01 default=0.25

// The width of one stripe, in pixels.
uniform float uMaskSize; // @ui label="Stripe width" group="Colour mask" min=1 max=4 step=1 default=1

// Half a turn in radians. sin() of a whole number times this is zero.
const float PI = 3.14159265;

void main() {
  // The pixel's position measured from the centre of the screen, running
  // from -1 to 1 on both axes.
  vec2 centered = vUv * 2.0 - 1.0;

  // Barrel distortion: stretch each axis by an amount that grows with the
  // square of the distance along the other axis. The middle of the picture
  // stays put and the edges bow outward, as on curved glass.
  centered *= 1.0 + uCurvature * centered.yx * centered.yx;

  // Back to 0-1 coordinates for reading the picture.
  vec2 uv = centered * 0.5 + 0.5;

  // Read the picture at the curved position.
  vec3 color = texture(uInput, uv).rgb;

  // A wave that completes one cycle per row. Squaring the sine keeps it
  // between 0 and 1: 0 in the gaps between rows and 1 on the rows.
  float row = sin(uv.y * uScanlineCount * PI);
  float scanline = row * row;

  // Darken the gaps by the chosen strength.
  color *= 1.0 - uScanlineStrength * (1.0 - scanline);

  // Which stripe this pixel's column falls in: 0, 1 or 2, repeating. It uses
  // real pixel positions so the stripes stay sharp.
  float stripe = mod(floor(gl_FragCoord.x / uMaskSize), 3.0);

  // A colour that is full in one channel and reduced in the other two,
  // depending on the stripe. step() gives 1 only for the matching stripe.
  vec3 mask = vec3(
    1.0 - step(0.5, stripe),
    step(0.5, stripe) - step(1.5, stripe),
    step(1.5, stripe)
  );

  // Blend between no mask and the full mask, then tint the picture with it.
  color *= mix(vec3(1.0), mask, uMaskStrength);

  // Darken toward the corners. Multiplying the four distances to the edges
  // gives a value that is highest in the middle and 0 on every edge.
  float edgeDistance = uv.x * (1.0 - uv.x) * uv.y * (1.0 - uv.y);

  // That value peaks at 1/16 in the centre, so multiply by 16 to make it 1
  // there. The power controls how quickly it falls away.
  color *= mix(1.0, pow(clamp(edgeDistance * 16.0, 0.0, 1.0), 0.4), uVignette);

  // A slow wobble in brightness. 110 radians a second is fast enough to
  // read as flicker and not as a pulse.
  color *= uBrightness * (1.0 - uFlicker * (0.5 + 0.5 * sin(uTime * 110.0)));

  // Black outside the tube. Each step() is 1 inside the 0-1 range on its
  // side and 0 beyond it, so the product is 1 only on the screen itself.
  vec2 inside = step(vec2(0.0), uv) * step(uv, vec2(1.0));
  color *= inside.x * inside.y;

  // Write the result, fully opaque.
  fragColor = vec4(color, 1.0);
}
