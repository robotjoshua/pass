/**
 * @name Parallax
 * @what Turns a flat picture into a shallow 3D scene. As the viewpoint
 *       moves, near things slide further than far ones and pass in front of
 *       them.
 * @how  A depth map says how far away each pixel is. Moving the viewpoint
 *       shifts every point of the picture by an amount that depends on its
 *       depth, so for each pixel the shader has to find which point lands
 *       on it. It tries a series of depths from the nearest to the farthest,
 *       works out where a point at that depth would have come from, and
 *       stops at the first place the depth map agrees. It then narrows the
 *       answer down by halving the last step a few times. Starting from the
 *       nearest is what lets a near object cover the things behind it.
 * @interview This is parallax occlusion mapping. I treat the depth map as a
 *            height field, march the view ray through it in layers until it
 *            passes below the surface, then binary-search the last step so
 *            the hit is exact and edges do not break into stripes.
 * @outputs Image, Depth
 */

// The Depth output is the depth map moved the same way as the picture. PASS
// wires the depth effects placed after this one to it, and not to the depth
// input, or their fog and focus would follow where things used to be.

// How far the nearest point moves against the farthest, as a fraction of
// the frame's height, with the viewpoint all the way to one side.
uniform float uParallaxStrength; // @ui label="Strength" group="Parallax" min=0 max=0.2 step=0.005 default=0.05

// The depth that stays still while everything else moves around it. 0 pins
// the nearest point and 1 the farthest.
uniform float uParallaxPivot; // @ui label="Still point" group="Parallax" min=0 max=1 step=0.01 default=0.5

// How far the picture is enlarged, which hides the edges that the movement
// would otherwise pull into view.
uniform float uParallaxZoom; // @ui label="Zoom" group="Parallax" min=0 max=0.3 step=0.01 default=0.06

// When on, the viewpoint follows the pointer.
uniform bool uParallaxPointer; // @ui label="Follow pointer" group="Motion" default=true

// How far the viewpoint drifts by itself. 0 holds it still.
uniform float uParallaxSway; // @ui label="Sway" group="Motion" min=0 max=1 step=0.01 default=0.5

// How fast it drifts.
uniform float uParallaxSpeed; // @ui label="Speed" group="Motion" min=0 max=2 step=0.01 default=0.5

#if PASS_QUALITY == 1
// High: enough layers that a thin object is not stepped over, and enough
// halvings to place the hit to within a few thousandths of the depth range.
const int LAYERS = 32;
const int HALVINGS = 5;
#else
// Low: fewer depth-map reads. Very thin objects can be missed.
const int LAYERS = 12;
const int HALVINGS = 4;
#endif

// How many pixels beside the edge of a near object to take the background
// from, when filling the gap the object leaves as it moves. The edge itself
// is a blend of the object and the background, and stretching that across
// the gap would leave a dark smear.
const float EDGE_PIXELS = 3.0;

// How much the depth has to fall across those few pixels before the place
// is treated as the side of an object, and the fall at which it fully is.
// A sloping surface changes far less than this over a few pixels.
const float SMOOTH_DROP = 0.01;
const float SIDE_DROP = 0.04;

// How much less the viewpoint drifts up and down than side to side.
const float SWAY_HEIGHT = 0.5;

// How much slower the up-and-down drift is than the sideways one. A ratio
// that is not a whole number keeps the path from repeating quickly.
const float SWAY_RATIO = 0.7;

// If the point showing at pixel `uv` were at `depth`, how much farther away
// the depth map says its place in the picture really is. Above 0 means that
// depth is still in front of the scene; 0 or below means it has reached it.
float gapAt(float depth, vec2 uv, vec2 shift) {
  // Where a point at this depth would have come from: back along the shift,
  // by how far in front of the still point the depth is.
  vec2 from = uv - shift * (uParallaxPivot - depth);
  return texture(uDepth, from).r - depth;
}

void main() {
  // Where the viewpoint is, from -1 to 1 on each axis, 0 being straight on.
  vec2 view = vec2(0.0);

  // The pointer runs 0-1 across the frame, so centre it and double it.
  if (uParallaxPointer) {
    view += (uMouse - 0.5) * 2.0;
  }

  // A slow drift: a sine one way and a slower cosine the other, which
  // traces a loose loop.
  float swing = uTime * uParallaxSpeed;
  view += uParallaxSway * vec2(sin(swing), SWAY_HEIGHT * cos(swing * SWAY_RATIO));

  // Width divided by height, so the shift is the same size both ways.
  float aspect = uResolution.x / uResolution.y;

  // How far a point one whole unit of depth in front of the still point is
  // moved, in 0-1 coordinates. Moving the viewpoint right slides near
  // things left, which is why the sign is flipped.
  vec2 shift = -view * uParallaxStrength / vec2(aspect, 1.0);

  // Enlarge the picture a little around its centre.
  vec2 uv = (vUv - 0.5) * (1.0 - uParallaxZoom) + 0.5;

  // The search keeps two depths: the last one tried that was still in front
  // of the scene, and the first that had reached it. The answer lies
  // between them.
  float inFront = 0.0;
  float reached = 1.0;

  // Step from 0, the nearest depth, toward 1, the farthest, and stop at the
  // first layer that has reached the scene. The farthest layer always has,
  // because nothing in a depth map is farther than 1.
  for (int layer = 0; layer <= LAYERS; layer += 1) {
    float layerDepth = float(layer) / float(LAYERS);
    if (gapAt(layerDepth, uv, shift) <= 0.0) {
      reached = layerDepth;
      break;
    }
    inFront = layerDepth;
  }

  // Halve the stretch between the two, keeping the half the surface is in,
  // a few times over. Each halving doubles how exactly the hit is placed.
  for (int halving = 0; halving < HALVINGS; halving += 1) {
    float middle = (inFront + reached) * 0.5;
    if (gapAt(middle, uv, shift) > 0.0) {
      inFront = middle;
    } else {
      reached = middle;
    }
  }

  // On a smooth surface the two are now almost the same, and either is the
  // answer.
  float found = inFront;

  // How far the place being read moves, in pixels, for each unit of depth,
  // and so how much depth moves it a few pixels. The max() avoids dividing
  // by zero when the viewpoint is dead centre.
  float pixelsPerDepth = length(shift * uResolution);
  float stepBack = EDGE_PIXELS / max(pixelsPerDepth, 0.0001);

  // The depth map a few pixels before the hit, along the ray. The hit itself
  // is on the surface, where the depth map equals the depth found. On a
  // smooth surface the two are nearly equal. Where the ray has run into the
  // side of a near object, the place before the hit is still background,
  // far behind the depth found.
  float depthBefore = texture(uDepth, uv - shift * (uParallaxPivot - found + stepBack)).r;
  float side = smoothstep(SMOOTH_DROP, SIDE_DROP, depthBefore - found);

  // The part of the scene the object used to cover is not in the picture at
  // all, so the gap it leaves has to be filled with something, and the
  // background beside the object is the best guess. At an object's side,
  // step back those few pixels to read the background and not the edge.
  found -= stepBack * side;

  // The place in the picture the point at that depth came from.
  vec2 source = uv - shift * (uParallaxPivot - found);

  // The second output is the depth map read at that same place, as a grey.
  // The first is the picture. Both are written fully opaque.
  vec3 result = uOutput == 1 ? vec3(texture(uDepth, source).r) : texture(uInput, source).rgb;
  fragColor = vec4(result, 1.0);
}
