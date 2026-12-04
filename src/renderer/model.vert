#version 300 es

// Internal pass: places one mesh of a 3D model on the screen. It runs once
// for every corner of the mesh. Two matrices do the work: the first puts the
// mesh where the scene wants it, and the second is the camera, which turns a
// place in the scene into a place in the frame.

// A corner of the mesh, in the mesh's own space.
layout(location = 0) in vec3 aPosition;

// The direction the surface faces at this corner, one unit long.
layout(location = 1) in vec3 aNormal;

// Where this corner sits on the material's picture.
layout(location = 2) in vec2 aUv;

// A colour stored on the corner itself. White when the mesh has none.
layout(location = 3) in vec4 aColor;

// Places the mesh in the scene: its move, turn and scale in one matrix.
uniform mat4 uModel;

// The camera: where it stands, where it looks and its lens, in one matrix.
uniform mat4 uViewProjection;

// Turns the normals to match uModel. It is not simply uModel, because a mesh
// that is stretched unevenly would otherwise tilt its normals off the surface.
uniform mat3 uNormalMatrix;

// Handed to the fragment shader, which receives each one blended smoothly
// across the triangle from its three corners.
out vec3 vPosition; // the point on the surface, in the scene
out vec3 vNormal; // the way the surface faces there
out vec2 vUv; // the place on the material's picture
out vec4 vColor; // the corner colour
out float vDistance; // how far in front of the camera the point is

void main() {
  // Move the corner from the mesh's own space into the scene.
  vec4 world = uModel * vec4(aPosition, 1.0);

  // Keep the scene position for the lighting, which needs to know where the
  // surface is in relation to the light and the camera.
  vPosition = world.xyz;

  // Turn the normal into the scene the same way.
  vNormal = uNormalMatrix * aNormal;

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
