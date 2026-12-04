#version 300 es
precision highp float;

// Internal pass: lights one mesh of a 3D model. It runs once for every pixel
// the mesh covers. The surface is described the way glTF describes it: a
// base colour, how metallic it is and how rough it is. From those it works
// out the light that bounces off toward the camera, from one main light and
// from a soft sky above and ground below. All of the sums are done on
// amounts of light, and the result is converted to screen values at the end.

// The material's picture. A plain white pixel when the material has none.
uniform sampler2D uBaseTexture;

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

in vec3 vPosition; // the point on the surface, in the scene
in vec3 vNormal; // the way the surface faces there
in vec2 vUv; // the place on the material's picture
in vec4 vColor; // the corner colour

// The colour this pass writes.
out vec4 fragColor;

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

  // The back of a two-sided surface faces the other way.
  if (!gl_FrontFacing) {
    normal = -normal;
  }

  // The direction from the surface to the camera.
  vec3 view = normalize(uEye - vPosition);

  // A perfectly smooth surface would reflect the light as a single point too
  // small to see, so roughness is kept a little above zero.
  float roughness = clamp(uRoughness, 0.05, 1.0);

  // Squaring it makes the control feel even: halfway looks half as rough.
  float spread = roughness * roughness;

  // A metal has no colour of its own under the surface: all of its colour is
  // in its reflection. So the matt part fades out as the metal comes in.
  vec3 mattColor = base.rgb * (1.0 - uMetallic);

  // How much is reflected when looked at straight on. Everything that is not
  // metal reflects about 4%, without colour; a metal reflects its own colour.
  vec3 reflectance = mix(vec3(0.04), base.rgb, uMetallic);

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

  // Matt light from all around: sky colour on faces that look up, ground
  // colour on faces that look down, and a blend between.
  light += mattColor * mix(GROUND_COLOR, SKY_COLOR, normal.y * 0.5 + 0.5);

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
  light += surroundings * sheen;

  // Add the light the surface gives off by itself.
  light += uEmissive;

  // Convert to screen values and write the pixel.
  fragColor = vec4(toScreen(light), alpha);
}
