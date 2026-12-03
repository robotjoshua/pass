/**
 * @name Ripple
 * @what Sends soft rings out across the picture from the pointer or from a
 *       fixed point, bending it like the surface of water.
 * @how  The distance from each pixel to the centre drives a sine wave that
 *       travels outward over time and fades with distance. That wave nudges
 *       the position each pixel reads from, which bends the picture. The same
 *       wave lightens the crests slightly, so the rings catch the light.
 * @interview A ripple is a UV displacement: I offset where each pixel samples
 *            the texture by a sine of its distance from a point, animated
 *            with time.
 */

// When on, the rings spread from the pointer. When off, from the centre below.
uniform bool uFollowPointer; // @ui label="Follow pointer" group="Source" default=true

// Where the rings start when they are not following the pointer.
uniform vec2 uCenter; // @ui label="Centre" group="Source" min=0 max=1 step=0.01 default=0.5,0.5

// The largest distance a pixel is pushed, as a fraction of the frame height.
uniform float uRippleStrength; // @ui label="Strength" group="Rings" min=0 max=0.05 step=0.001 default=0.01

// How tightly packed the rings are. Higher means more, thinner rings.
uniform float uRingDensity; // @ui label="Density" group="Rings" min=5 max=80 step=1 default=40

// How fast the rings travel outward, in radians of the wave per second.
uniform float uRingSpeed; // @ui label="Speed" group="Rings" min=0 max=10 step=0.1 default=4

// How quickly the ripple dies away from its centre. Higher keeps it local.
uniform float uRippleFalloff; // @ui label="Falloff" group="Rings" min=0 max=12 step=0.1 default=5

// How much the crests of the rings are lightened. 0 bends without shading.
uniform float uHighlight; // @ui label="Highlight" group="Rings" min=0 max=0.5 step=0.01 default=0.08

void main() {
  // Width divided by height. Multiplying x by this makes one unit the same
  // length on both axes, so the rings stay round on a wide frame.
  float aspect = uResolution.x / uResolution.y;

  // The point the rings spread from.
  vec2 center = uFollowPointer ? uMouse : uCenter;

  // The arrow from that point to this pixel, in those square units.
  vec2 fromCenter = (vUv - center) * vec2(aspect, 1.0);

  // How far this pixel is from the centre of the rings.
  float distanceFromCenter = length(fromCenter);

  // A wave that depends on distance, so it forms rings, and on time, so the
  // rings move. Subtracting time makes them travel outward.
  float wave = sin(distanceFromCenter * uRingDensity - uTime * uRingSpeed);

  // Fade the wave smoothly to nothing as the distance grows.
  float falloff = exp(-distanceFromCenter * uRippleFalloff);

  // The direction pointing straight away from the centre, length one. The
  // max() avoids dividing by zero for the pixel exactly at the centre.
  vec2 direction = fromCenter / max(distanceFromCenter, 0.0001);

  // Push the reading position along that direction by the faded wave. The
  // division undoes the aspect correction so the push is back in 0-1 units.
  vec2 uv = vUv + direction * wave * falloff * uRippleStrength / vec2(aspect, 1.0);

  // Read the picture at the displaced position.
  vec3 color = texture(uInput, uv).rgb;

  // Lighten the crests and darken the troughs a little, fading with distance
  // like the bending does.
  color += wave * falloff * uHighlight;

  // Write the result, fully opaque.
  fragColor = vec4(color, 1.0);
}
