#version 300 es

// Internal pass: places one mesh of a 3D model on the screen. It runs once
// for every corner of the mesh. Two matrices do the work: the first puts the
// mesh where the scene wants it, and the second is the camera, which turns a
// place in the scene into a place in the frame. Before that, a mesh with
// morph targets is reshaped, and a mesh with a skin is bent by its joints.

// The most morph targets that can be mixed into a mesh at once. A file can
// hold any number; the strongest of them at each moment are sent here.
const int MORPH_LIMIT = 32;

// A corner of the mesh, in the mesh's own space.
layout(location = 0) in vec3 aPosition;

// The direction the surface faces at this corner, one unit long.
layout(location = 1) in vec3 aNormal;

// Where this corner sits on the material's picture.
layout(location = 2) in vec2 aUv;

// A colour stored on the corner itself. White when the mesh has none.
layout(location = 3) in vec4 aColor;

// The four joints of the skin that move this corner, as numbers in the
// skin's list of joints.
layout(location = 4) in vec4 aJoints;

// How much each of those four joints counts. The four add up to 1.
layout(location = 5) in vec4 aJointWeights;

// Places the mesh in the scene: its move, turn and scale in one matrix.
uniform mat4 uModel;

// The camera: where it stands, where it looks and its lens, in one matrix.
uniform mat4 uViewProjection;

// Turns the normals to match uModel. It is not simply uModel, because a mesh
// that is stretched unevenly would otherwise tilt its normals off the surface.
uniform mat3 uNormalMatrix;

// True when the mesh is bent by a skin.
uniform bool uSkinned;

// The skin's joints, as a picture of numbers: each row holds one joint's
// matrix, a column of it in each of four pixels. A picture is used because
// it can hold any number of joints, where a list of uniforms could not.
uniform highp sampler2D uJointTexture;

// How many morph targets are mixed in for this draw.
uniform int uMorphCount;

// Which targets those are, and how much of each.
uniform int uMorphTargets[MORPH_LIMIT];
uniform float uMorphWeights[MORPH_LIMIT];

// Every target of the mesh, as a picture of numbers. Each pixel is how far
// one target moves one corner. The targets follow one another, a pixel for
// each corner, and after them come the same again for the normals.
uniform highp sampler2D uMorphTexture;

// How many corners the mesh has, which is how many pixels one target takes.
uniform int uMorphCorners;

// How many targets the mesh has in all, which is where the normals start.
uniform int uMorphTotal;

// True when the targets turn the normals as well as moving the corners.
uniform bool uMorphNormals;

// Handed to the fragment shader, which receives each one blended smoothly
// across the triangle from its three corners.
out vec3 vPosition; // the point on the surface, in the scene
out vec3 vNormal; // the way the surface faces there
out vec2 vUv; // the place on the material's picture
out vec4 vColor; // the corner colour
out float vDistance; // how far in front of the camera the point is

// Read what one run of the morph picture holds for this corner. A run is
// one target's offsets for every corner, and gl_VertexID is this corner's
// number in the mesh.
vec3 morphOffset(int run) {
  // Count pixels from the start of the picture to this corner's in the run.
  int pixel = run * uMorphCorners + gl_VertexID;
  // The picture is a grid, so turn that count into a column and a row.
  int width = textureSize(uMorphTexture, 0).x;
  // texelFetch reads exactly one pixel, with no blending between neighbours.
  return texelFetch(uMorphTexture, ivec2(pixel % width, pixel / width), 0).xyz;
}

// Read one joint's matrix out of the joint picture.
mat4 jointMatrix(float joint) {
  // The joint's number is its row. It arrives as a float and is a whole number.
  int row = int(joint);
  // Four pixels across the row are the four columns of the matrix.
  return mat4(
    texelFetch(uJointTexture, ivec2(0, row), 0),
    texelFetch(uJointTexture, ivec2(1, row), 0),
    texelFetch(uJointTexture, ivec2(2, row), 0),
    texelFetch(uJointTexture, ivec2(3, row), 0)
  );
}

void main() {
  // Start from the corner and its normal as the mesh was modelled.
  vec3 position = aPosition;
  vec3 normal = aNormal;

  // --- Morph targets ---

  // Add each target's offset for this corner, scaled by how much of that
  // target is mixed in. With every weight at 0 the mesh keeps its own shape.
  for (int each = 0; each < uMorphCount; each += 1) {
    // Move the corner toward the target's shape.
    position += uMorphWeights[each] * morphOffset(uMorphTargets[each]);
    // Turn the normal with it, so the new shape is lit as itself. The
    // normals' runs come after all of the positions' runs.
    if (uMorphNormals) {
      normal += uMorphWeights[each] * morphOffset(uMorphTotal + uMorphTargets[each]);
    }
  }

  // --- The skin ---

  // A mesh with no skin is placed by its own matrix.
  mat4 place = uModel;
  mat3 turn = uNormalMatrix;

  if (uSkinned) {
    // Each of the corner's four joints would move it somewhere. Blending
    // their matrices by weight puts it between those places, which is what
    // makes an elbow bend smoothly and not fold along a line.
    place =
      aJointWeights.x * jointMatrix(aJoints.x)
      + aJointWeights.y * jointMatrix(aJoints.y)
      + aJointWeights.z * jointMatrix(aJoints.z)
      + aJointWeights.w * jointMatrix(aJoints.w);
    // The turning part of that matrix turns the normal. This is exact for
    // joints that move and turn, and close for ones that also stretch.
    turn = mat3(place);
  }

  // Move the corner from the mesh's own space into the scene.
  vec4 world = place * vec4(position, 1.0);

  // Keep the scene position for the lighting, which needs to know where the
  // surface is in relation to the light and the camera.
  vPosition = world.xyz;

  // Turn the normal into the scene the same way.
  vNormal = turn * normal;

  // The picture coordinate and the corner colour pass through unchanged.
  vUv = aUv;
  vColor = aColor;

  // Run the scene position through the camera. The result has four parts,
  // and WebGL divides the first three by the fourth, w, which the lens set to
  // the distance from the camera. That division is what makes far things small.
  gl_Position = uViewProjection * world;

  // That same w is the distance in front of the camera, in the scene's own
  // units. The fragment shader writes it out as the model's depth map.
  vDistance = gl_Position.w;
}
