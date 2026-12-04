/**
 * @name Warp
 * @what Sweeps from the picture to the second input. Where the sweep passes,
 *       the first picture rushes toward the viewer and fades, and the second
 *       shrinks into place behind it.
 * @how  Each pixel works out how far along the sweep direction it sits. A
 *       soft band travels along that direction with progress, and gives each
 *       pixel an amount from 0, not yet reached, to 1, finished. The first
 *       picture is read from a position pulled toward the centre of the
 *       frame by that amount, which enlarges it, and the second from a
 *       position that starts at the centre and spreads back out, so it
 *       arrives at its true size. The two are mixed by the same amount.
 * @interview A warp transition is a wipe whose edge also drives a zoom: one
 *            number per pixel scales the UVs of both images in opposite
 *            directions and cross-fades them, so the cut reads as movement
 *            and not as a line.
 */

// After CrossWarp by Eke Péter and DirectionalWarp by pschroen, from
// gl-transitions (github.com/gl-transitions/gl-transitions), MIT licence.
// Rewritten for PASS; see THIRD-PARTY-NOTICES.md.

// The way the sweep travels: 1,0 moves left to right and 0,1 moves bottom
// to top.
uniform vec2 uWarpDirection; // @ui label="Direction" group="Warp" min=-1 max=1 step=0.01 default=1,0

// How wide the band of change is, as a fraction of the sweep. Low gives a
// narrow, fast-moving band; 1 has the whole frame changing at once.
uniform float uWarpSoftness; // @ui label="Softness" group="Warp" min=0.05 max=1 step=0.01 default=0.6

// How far the pictures zoom as the band passes. 0 is a plain soft wipe.
uniform float uWarpZoom; // @ui label="Zoom" group="Warp" min=0 max=1 step=0.01 default=1

void main() {
  // The sweep direction scaled so its longer side is 1. The max() avoids
  // dividing by zero when both sliders are at 0.
  vec2 direction =
    uWarpDirection / max(max(abs(uWarpDirection.x), abs(uWarpDirection.y)), 0.0001);

  // How far the direction reaches from the centre of the frame to its
  // furthest corner.
  float reach = abs(direction.x) + abs(direction.y);

  // This pixel's position along the sweep, from 0 where it starts to 1
  // where it ends, whatever angle it travels at.
  float along = dot(vUv - 0.5, direction) / reach + 0.5;

  // Where the front of the band is. It has to travel the whole sweep plus
  // its own width, so that the last pixel has finished when progress is 1.
  float front = uProgress * (1.0 + uWarpSoftness);

  // How far this pixel is through the change: 0 ahead of the band, 1 behind
  // it, rising across the band's width. smoothstep eases both ends.
  float amount = smoothstep(0.0, 1.0, (front - along) / uWarpSoftness);

  // How much of that amount goes into the zoom.
  float zoom = amount * uWarpZoom;

  // The first picture is read closer and closer to the centre of the frame,
  // which enlarges it until one point fills the view.
  vec2 uvFirst = 0.5 + (vUv - 0.5) * (1.0 - zoom);

  // The second starts enlarged in the same way and spreads back out, and is
  // read exactly in place once the band has passed.
  vec2 uvSecond = 0.5 + (vUv - 0.5) * (1.0 - uWarpZoom + zoom);

  // Read both pictures at their zoomed positions.
  vec3 first = texture(uInput, uvFirst).rgb;
  vec3 second = texture(uInputB, uvSecond).rgb;

  // Blend the two by the same amount and write the result, fully opaque.
  fragColor = vec4(mix(first, second, amount), 1.0);
}
