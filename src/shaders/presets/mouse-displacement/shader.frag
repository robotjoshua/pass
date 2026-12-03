/**
 * @name Mouse Displacement
 * @what Bends the picture around the pointer like a lens held over it: the
 *       area under the pointer swells, pinches or twists, with a slight
 *       colour fringe where the bend is strongest.
 * @how  Each pixel measures its distance to the pointer and turns that into
 *       an influence that is 1 under the pointer and fades to 0 at a chosen
 *       radius. Inside that area the position the pixel reads from is pulled
 *       toward the pointer, which magnifies, and rotated around it, which
 *       twists. Red and blue are read slightly more and less displaced than
 *       green to give the fringe.
 * @interview Mouse displacement is a UV offset with a falloff: I move where
 *            each pixel samples toward the pointer, scaled by a smooth
 *            function of its distance, so the effect stays local.
 */

// How far the bend reaches from the pointer, as a fraction of the frame height.
uniform float uRadius; // @ui label="Radius" group="Lens" min=0.05 max=0.8 step=0.01 default=0.3

// Positive swells the picture under the pointer; negative pinches it.
uniform float uBulge; // @ui label="Bulge" group="Lens" min=-1 max=1 step=0.01 default=0.35

// How far the picture is rotated around the pointer, in radians at the centre.
uniform float uTwist; // @ui label="Twist" group="Lens" min=-3 max=3 step=0.01 default=0

// How much red and blue separate inside the bend. 0 is none.
uniform float uFringe; // @ui label="Fringe" group="Lens" min=0 max=0.5 step=0.01 default=0.12

void main() {
  // Width divided by height. Multiplying x by this makes one unit the same
  // length on both axes, so the lens is round on a wide frame.
  float aspect = uResolution.x / uResolution.y;

  // The arrow from the pointer to this pixel, in those square units.
  vec2 fromPointer = (vUv - uMouse) * vec2(aspect, 1.0);

  // 1 under the pointer, falling smoothly to 0 at the radius.
  float influence = 1.0 - smoothstep(0.0, uRadius, length(fromPointer));

  // Squaring it makes the fade start gently, so the lens has no visible rim.
  influence *= influence;

  // Twist: how far to turn this pixel's arrow around the pointer. It is
  // strongest at the centre and nothing at the radius.
  float angle = uTwist * influence;

  // Turn the arrow by that angle. This is the standard 2D rotation.
  vec2 bent = vec2(
    fromPointer.x * cos(angle) - fromPointer.y * sin(angle),
    fromPointer.x * sin(angle) + fromPointer.y * cos(angle)
  );

  // Bulge: shorten the arrow so the pixel reads from nearer the pointer. A
  // small area of picture then fills a larger area of screen, which magnifies.
  bent *= 1.0 - uBulge * influence;

  // How far the reading position moved, back in 0-1 units. The division
  // undoes the aspect correction.
  vec2 offset = (bent - fromPointer) / vec2(aspect, 1.0);

  // Read red a little more displaced than green and blue a little less, so
  // the colours separate only where the picture is bent.
  float red = texture(uInput, vUv + offset * (1.0 + uFringe)).r;
  float green = texture(uInput, vUv + offset).g;
  float blue = texture(uInput, vUv + offset * (1.0 - uFringe)).b;

  // Write the result, fully opaque.
  fragColor = vec4(red, green, blue, 1.0);
}
