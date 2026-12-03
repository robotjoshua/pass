/**
 * @name Starter
 * @what Shows the incoming picture with a soft ripple around the pointer, and
 *       wipes across to the second input as progress rises.
 * @how  The distance from each pixel to the pointer drives a sine wave that
 *       travels outward over time and fades with distance. That wave nudges
 *       the position each pixel reads from, which bends the picture. Both
 *       inputs are read at the bent position, and a soft edge that sweeps
 *       across the frame in a chosen direction picks between them.
 * @interview A ripple is a UV displacement: I offset where each pixel samples
 *            the texture by a sine of its distance from a point, animated
 *            with time.
 */

// Turns the ripple on or off without touching its other settings.
uniform bool uRippleEnabled; // @ui label="Enabled" group="Ripple" default=true

// The largest distance a pixel is pushed, as a fraction of the frame height.
uniform float uRippleStrength; // @ui label="Strength" group="Ripple" min=0 max=0.05 step=0.001 default=0.01

// How tightly packed the rings are. Higher means more, thinner rings.
uniform float uRingDensity; // @ui label="Ring density" group="Ripple" min=5 max=80 step=1 default=40

// How fast the rings travel outward, in radians of the wave per second.
uniform float uRingSpeed; // @ui label="Ring speed" group="Ripple" min=0 max=10 step=0.1 default=4

// How quickly the ripple dies away from the pointer. Higher keeps it local.
uniform float uRippleFalloff; // @ui label="Falloff" group="Ripple" min=1 max=12 step=0.1 default=6

// The way the wipe travels: 1,0 moves left to right and 0,1 moves bottom to top.
uniform vec2 uWipeDirection; // @ui label="Direction" group="Wipe" min=-1 max=1 step=0.01 default=1,0

// How many stripes the wipe is split into. One is a plain wipe, more gives blinds.
uniform int uWipeBands; // @ui label="Bands" group="Wipe" min=1 max=12 default=1

// Half the width of the soft edge of the wipe, as a fraction of one band.
uniform float uEdgeSoftness; // @ui label="Edge softness" group="Wipe" min=0.001 max=0.2 step=0.001 default=0.02

// The colour of the line drawn along the moving edge.
uniform vec3 uEdgeColor; // @ui label="Edge colour" group="Wipe" default=#ffffff

// How strongly that line shows: 0 hides it and 1 makes it solid.
uniform float uEdgeAmount; // @ui label="Edge amount" group="Wipe" min=0 max=1 step=0.01 default=0.5

void main() {
  // Width divided by height. Multiplying x by this makes one unit the same
  // length on both axes, so circles stay round on a wide frame.
  float aspect = uResolution.x / uResolution.y;

  // The arrow from the pointer to this pixel, in those square units.
  vec2 fromPointer = (vUv - uMouse) * vec2(aspect, 1.0);

  // How far this pixel is from the pointer.
  float distanceToPointer = length(fromPointer);

  // A wave that depends on distance, so it forms rings, and on time, so the
  // rings move. Subtracting time makes them travel away from the pointer.
  float wave = sin(distanceToPointer * uRingDensity - uTime * uRingSpeed);

  // Fade the wave smoothly to nothing as the distance grows.
  float falloff = exp(-distanceToPointer * uRippleFalloff);

  // The direction pointing straight away from the pointer, length one. The
  // max() avoids dividing by zero for the pixel exactly under the pointer.
  vec2 direction = fromPointer / max(distanceToPointer, 0.0001);

  // With the ripple switched off the push is zero, so the picture is read
  // from where it already is.
  float strength = uRippleEnabled ? uRippleStrength : 0.0;

  // Push the reading position along that direction by the faded wave. The
  // division undoes the aspect correction so the push is back in 0-1 units.
  vec2 uv = vUv + direction * wave * falloff * strength / vec2(aspect, 1.0);

  // Read both pictures at the displaced position.
  vec3 first = texture(uInput, uv).rgb;
  vec3 second = texture(uInputB, uv).rgb;

  // How far the wipe direction reaches from the centre of the frame to its
  // furthest corner. The max() avoids dividing by zero when both are 0.
  float reach = max(abs(uWipeDirection.x) + abs(uWipeDirection.y), 0.0001);

  // This pixel's position along the wipe direction, from 0 where the wipe
  // starts to 1 where it ends, whatever angle it travels at.
  float along = dot(vUv - 0.5, uWipeDirection) / reach + 0.5;

  // Split that journey into bands, each running 0 to 1 again. fract() keeps
  // only the part after the decimal point, which is what makes it repeat.
  along = fract(along * float(uWipeBands));

  // Where the wipe edge sits. It starts just before 0 and ends just after 1,
  // so progress 0 shows only the first picture and 1 only the second.
  float edge = mix(-uEdgeSoftness, 1.0 + uEdgeSoftness, uProgress);

  // 1 behind the edge, 0 ahead of it, blending smoothly across it.
  float showSecond = 1.0 - smoothstep(edge - uEdgeSoftness, edge + uEdgeSoftness, along);

  // Choose between the two pictures.
  vec3 color = mix(first, second, showSecond);

  // A value that is 0 where either picture shows alone and rises to 1 in the
  // middle of the blend, which traces a line along the moving edge.
  float edgeLine = 4.0 * showSecond * (1.0 - showSecond);

  // Tint the picture toward the edge colour along that line.
  color = mix(color, uEdgeColor, edgeLine * uEdgeAmount);

  // Write the result, fully opaque.
  fragColor = vec4(color, 1.0);
}
