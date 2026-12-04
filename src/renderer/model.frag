#version 300 es
precision highp float;

// Internal pass: lights one mesh of a 3D model. It runs once for every pixel
// the mesh covers. The surface is described the way glTF describes it: a
// base colour, how metallic it is and how rough it is. From those it works
// out the light that bounces off toward the camera, from one main light and
// from a soft sky above and ground below. All of the sums are done on
// amounts of light, and the result is converted to screen values at the end.

// The material's picture. A plain white pixel when the material has none,
// as are the next three.
uniform sampler2D uBaseTexture;

// A picture of how the surface varies: its green holds roughness and its
// blue holds how metallic it is. Each is multiplied into the number below.
uniform sampler2D uSurfaceTexture;

// A normal map: a picture whose colours are directions. It tilts the way
// the surface faces from pixel to pixel, which draws fine relief, such as
// scratches or weave, on a mesh that is really flat there.
uniform sampler2D uNormalTexture;

// True when the material has a normal map.
uniform bool uNormalMapped;

// How strongly the normal map tilts the surface. 1 is as the file was made.
uniform float uNormalScale;

// A picture of how much of the surrounding light reaches each point: its red
// is dark in creases and corners, where light from the sky cannot get in.
uniform sampler2D uOcclusionTexture;

// How much of that darkening is applied, 0 to 1.
uniform float uOcclusionStrength;

// A picture of the light the surface gives off, multiplied into uEmissive.
uniform sampler2D uEmissiveTexture;

// The material's colour, multiplied into the picture, with its alpha.
uniform vec4 uBaseColor;

// 0 for paint, plastic or stone; 1 for bare metal.
uniform float uMetallic;

// 0 for a mirror finish; 1 for chalk.
uniform float uRoughness;

// Light the surface gives off by itself, such as a screen or a lamp.
uniform vec3 uEmissive;

// How alpha is used: 0 ignores it, 1 cuts holes below uAlphaCutoff, 2 blends.
uniform int uAlphaMode;

// With mode 1, the alpha below which the pixel is not drawn at all.
uniform float uAlphaCutoff;

// Where the camera is in the scene.
uniform vec3 uEye;

// The direction the main light comes from, one unit long.
uniform vec3 uLight;

// The nearest and the farthest distance from the camera that the model
// reaches. The depth map runs from black at the first to white at the second.
uniform vec2 uRange;

in vec3 vPosition; // the point on the surface, in the scene
in vec3 vNormal; // the way the surface faces there
in vec2 vUv; // the place on the material's picture
in vec4 vColor; // the corner colour
in float vDistance; // how far in front of the camera this point is

// The colour this pass writes.
layout(location = 0) out vec4 fragColor;

// The second picture this pass writes at the same time: how far away the
// surface is, as a grey. It becomes the depth map that effects read.
layout(location = 1) out vec4 fragDistance;

// Half a turn in radians. Light spread evenly over a half-sphere is divided
// by it, which keeps a surface from giving back more light than it receives.
const float PI = 3.14159265;

// How bright the main light is. At 2.4 a white surface facing it comes out a
// little below full white, leaving room for the sky's light on top.
const float KEY_STRENGTH = 2.4;

// The soft light from above, a slightly cool grey like an overcast sky, and
// the dim warm light that comes back up from the ground.
const vec3 SKY_COLOR = vec3(0.30, 0.33, 0.38);
const vec3 GROUND_COLOR = vec3(0.07, 0.065, 0.06);

// Convert an amount of light to the value a screen expects. Screens are not
// linear: this is the standard sRGB curve, a short straight piece near black
// and a 1/2.4 power curve above it.
vec3 toScreen(vec3 light) {
  // Keep the amount in the range a screen can show.
  light = clamp(light, 0.0, 1.0);
  // The straight piece, used for the darkest values.
  vec3 low = light * 12.92;
  // The curve, used for everything else.
  vec3 high = 1.055 * pow(light, vec3(1.0 / 2.4)) - 0.055;
  // Choose per channel which piece applies.
  return mix(low, high, step(vec3(0.0031308), light));
}

void main() {
  // The surface colour here: the material's colour, times the corner colour,
  // times the picture. The picture was stored as screen values and WebGL has
  // already turned it into amounts of light, because of how it was uploaded.
  vec4 base = uBaseColor * vColor * texture(uBaseTexture, vUv);

  // A cut-out material draws nothing where its alpha is below the cutoff.
  if (uAlphaMode == 1 && base.a < uAlphaCutoff) {
    discard;
  }

  // Only a blended material is see-through; the others are solid.
  float alpha = uAlphaMode == 2 ? base.a : 1.0;

  // The way the surface faces. Blending across a triangle shortens the
  // normal, so it is brought back to one unit long.
  vec3 normal = normalize(vNormal);

  // --- The normal map ---

  // A normal map stores each direction relative to the picture: red leans
  // along the picture's width, green up its height, and blue points straight
  // out of the surface. To use one, those three axes have to be found in the
  // scene at this pixel. They are found from how the position and the picture
  // coordinate each change from this pixel to its neighbour to the right
  // (dFdx) and the one above (dFdy).
  vec3 positionAcross = dFdx(vPosition);
  vec3 positionUp = dFdy(vPosition);
  vec2 uvAcross = dFdx(vUv);
  vec2 uvUp = dFdy(vUv);

  // Two neighbours give two equations in two unknowns: the direction in the
  // scene in which u grows and the one in which v grows. This is the bottom
  // of the fraction that solves them. It is zero where the picture
  // coordinate does not change, and there the map cannot be placed.
  float area = uvAcross.x * uvUp.y - uvUp.x * uvAcross.y;

  if (uNormalMapped && area != 0.0) {
    // The direction in which u grows: the picture's width, as it lies on
    // the surface. Only its direction matters, so dividing by the area is
    // replaced by its sign.
    vec3 alongWidth = (positionAcross * uvUp.y - positionUp * uvAcross.y) * sign(area);

    // The direction in which v falls. glTF counts v down the picture, and
    // green in a normal map means up, so this is the picture's height.
    vec3 alongHeight = (positionAcross * uvUp.x - positionUp * uvAcross.x) * sign(area);

    // Make both lie flat in the surface and one unit long.
    vec3 tangent = normalize(alongWidth - normal * dot(normal, alongWidth));
    vec3 bitangent = normalize(alongHeight - normal * dot(normal, alongHeight));

    // Read the stored direction. A picture holds 0 to 1, a direction needs
    // -1 to 1.
    vec3 tilt = texture(uNormalTexture, vUv).xyz * 2.0 - 1.0;

    // Strengthen or weaken the lean, leaving the straight-out part alone.
    tilt.xy *= uNormalScale;

    // Rebuild the direction from the three axes found above.
    normal = normalize(tangent * tilt.x + bitangent * tilt.y + normal * tilt.z);
  }

  // The back of a two-sided surface faces exactly the other way.
  if (!gl_FrontFacing) {
    normal = -normal;
  }

  // The direction from the surface to the camera.
  vec3 view = normalize(uEye - vPosition);

  // How rough and how metallic the surface is at this pixel.
  vec4 surface = texture(uSurfaceTexture, vUv);
  float metallic = uMetallic * surface.b;

  // A perfectly smooth surface would reflect the light as a single point too
  // small to see, so roughness is kept a little above zero.
  float roughness = clamp(uRoughness * surface.g, 0.05, 1.0);

  // Squaring it makes the control feel even: halfway looks half as rough.
  float spread = roughness * roughness;

  // A metal has no colour of its own under the surface: all of its colour is
  // in its reflection. So the matt part fades out as the metal comes in.
  vec3 mattColor = base.rgb * (1.0 - metallic);

  // How much is reflected when looked at straight on. Everything that is not
  // metal reflects about 4%, without colour; a metal reflects its own colour.
  vec3 reflectance = mix(vec3(0.04), base.rgb, metallic);

  // --- The main light ---

  // The direction halfway between the light and the camera. A tiny facet of
  // the surface that faces this way mirrors the light into the lens.
  vec3 halfway = normalize(uLight + view);

  // How squarely the surface faces the light, the camera and the halfway
  // direction: 1 is face on, 0 is edge on.
  float towardLight = max(dot(normal, uLight), 0.0);
  float towardView = max(dot(normal, view), 0.0001);
  float towardHalf = max(dot(normal, halfway), 0.0);

  // The share of facets that face the halfway direction (the GGX
  // distribution). A smooth surface has nearly all of them in one direction,
  // which gives a small bright highlight; a rough one spreads them out.
  float falloff = towardHalf * towardHalf * (spread * spread - 1.0) + 1.0;
  float facets = spread * spread / (PI * falloff * falloff);

  // The share of those facets not hidden behind their neighbours, as seen
  // from the light and from the camera. Rough surfaces shadow themselves more.
  float cover = (roughness + 1.0) * (roughness + 1.0) / 8.0;
  float visible = (towardLight / (towardLight * (1.0 - cover) + cover))
    * (towardView / (towardView * (1.0 - cover) + cover));

  // Every surface reflects more at a glancing angle (the Fresnel effect).
  // The fifth power is the usual short cut for it.
  float glance = pow(1.0 - max(dot(view, halfway), 0.0), 5.0);
  vec3 mirrored = reflectance + (1.0 - reflectance) * glance;

  // The highlight: facets, times those visible, times how much they reflect.
  vec3 highlight = facets * visible * mirrored / (4.0 * towardLight * towardView + 0.0001);

  // The light from the main lamp: the matt part spread evenly, plus the
  // highlight, both fading as the surface turns away from the light.
  vec3 light = (mattColor / PI + highlight) * towardLight * KEY_STRENGTH;

  // --- The sky and the ground ---

  // How much of the light from all around reaches this point: 1 in the
  // open, less in a crease. The main light is not dimmed by it, because a
  // lamp shines into a crease that the wide sky cannot fill.
  float open = 1.0 + uOcclusionStrength * (texture(uOcclusionTexture, vUv).r - 1.0);

  // Matt light from all around: sky colour on faces that look up, ground
  // colour on faces that look down, and a blend between.
  light += mattColor * mix(GROUND_COLOR, SKY_COLOR, normal.y * 0.5 + 0.5) * open;

  // What a mirror at this point would show: the view direction bounced off
  // the surface.
  vec3 bounce = reflect(-view, normal);

  // The reflection of the sky and ground. A smooth surface shows a tighter
  // horizon between them and a rough one blurs it right across. Even the
  // smoothest keeps a soft edge (0.2), as under a large studio light: a hard
  // line through every polished surface would draw the eye.
  float horizon = mix(0.2, 1.0, sqrt(roughness));
  vec3 surroundings = mix(GROUND_COLOR, SKY_COLOR, smoothstep(-horizon, horizon, bounce.y));

  // The glancing-angle boost again, held back on rough surfaces, which
  // scatter that extra reflection.
  vec3 sheen = reflectance
    + (max(vec3(1.0 - roughness), reflectance) - reflectance) * pow(1.0 - towardView, 5.0);

  // Add the reflected surroundings. Without them a metal, which has no matt
  // part, would be black wherever the main light misses it.
  light += surroundings * sheen * open;

  // Add the light the surface gives off by itself.
  light += uEmissive * texture(uEmissiveTexture, vUv).rgb;

  // Convert to screen values and write the pixel.
  fragColor = vec4(toScreen(light), alpha);

  // Write the distance as a grey: 0 at the nearest point the model reaches
  // and 1 at the farthest. It is kept as a plain amount, with no screen
  // curve, because effects read it as a number and not as a colour.
  float depth = clamp((vDistance - uRange.x) / (uRange.y - uRange.x), 0.0, 1.0);
  fragDistance = vec4(vec3(depth), 1.0);
}
