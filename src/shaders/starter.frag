/**
 * @name Starter
 * @what Shows the incoming picture with a soft ripple around the pointer, and
 *       wipes across to the second input as progress rises.
 * @how  The distance from each pixel to the pointer drives a sine wave that
 *       travels outward over time and fades with distance. That wave nudges
 *       the position each pixel reads from, which bends the picture. Both
 *       inputs are read at the bent position and a soft vertical edge, placed
 *       by progress, chooses between them.
 * @interview A ripple is a UV displacement: I offset where each pixel samples
 *            the texture by a sine of its distance from a point, animated
 *            with time.
 */

// How tightly packed the ripple rings are. Higher means more, thinner rings.
const float RING_DENSITY = 40.0;

// How fast the rings travel outward, in radians of the wave per second.
const float RING_SPEED = 4.0;

// How quickly the ripple dies away from the pointer. Higher keeps it local.
const float FALLOFF = 6.0;

// The largest distance a pixel is pushed, as a fraction of the frame height.
const float STRENGTH = 0.01;

// Half the width of the soft edge of the wipe, as a fraction of the frame.
const float EDGE_SOFTNESS = 0.02;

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
  float wave = sin(distanceToPointer * RING_DENSITY - uTime * RING_SPEED);

  // Fade the wave smoothly to nothing as the distance grows.
  float falloff = exp(-distanceToPointer * FALLOFF);

  // The direction pointing straight away from the pointer, length one. The
  // max() avoids dividing by zero for the pixel exactly under the pointer.
  vec2 direction = fromPointer / max(distanceToPointer, 0.0001);

  // Push the reading position along that direction by the faded wave. The
  // division undoes the aspect correction so the push is back in 0-1 units.
  vec2 uv = vUv + direction * wave * falloff * STRENGTH / vec2(aspect, 1.0);

  // Read both pictures at the displaced position.
  vec3 first = texture(uInput, uv).rgb;
  vec3 second = texture(uInputB, uv).rgb;

  // Where the wipe edge sits. It starts just off the left side and ends just
  // off the right, so progress 0 shows only the first picture and 1 only the
  // second.
  float edge = mix(-EDGE_SOFTNESS, 1.0 + EDGE_SOFTNESS, uProgress);

  // 1 to the left of the edge, 0 to the right, blending smoothly across it.
  float showSecond = 1.0 - smoothstep(edge - EDGE_SOFTNESS, edge + EDGE_SOFTNESS, vUv.x);

  // Choose between the two pictures and write the result, fully opaque.
  fragColor = vec4(mix(first, second, showSecond), 1.0);
}
