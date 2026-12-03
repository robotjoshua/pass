export type Vec2 = readonly [number, number];
export type Vec3 = readonly [number, number, number];

/**
 * A value for one of an effect's own uniforms: the ones its author declared,
 * as opposed to the built-ins PASS fills in. The `type` is the GLSL type and
 * decides what shape `value` has.
 */
export type UniformBinding =
  | { readonly name: string; readonly type: 'float' | 'int'; readonly value: number }
  | { readonly name: string; readonly type: 'bool'; readonly value: boolean }
  | { readonly name: string; readonly type: 'vec2'; readonly value: Vec2 }
  | { readonly name: string; readonly type: 'vec3'; readonly value: Vec3 };

export type UniformType = UniformBinding['type'];

/**
 * A binding prepared for the render loop: its location in the current program
 * and its value flattened to plain numbers, so applying it each frame needs no
 * lookups and creates no objects.
 */
export interface BoundUniform {
  readonly type: UniformType;
  /** Null when the current shader does not use this uniform. */
  readonly location: WebGLUniformLocation | null;
  x: number;
  y: number;
  z: number;
}

/** Copy a binding's value into a bound uniform. */
export function storeValue(target: BoundUniform, binding: UniformBinding): void {
  switch (binding.type) {
    case 'float':
    case 'int':
      target.x = binding.value;
      break;
    case 'bool':
      target.x = binding.value ? 1 : 0;
      break;
    case 'vec2':
      [target.x, target.y] = binding.value;
      break;
    case 'vec3':
      [target.x, target.y, target.z] = binding.value;
      break;
  }
}

/** Send a bound uniform to the program that is currently in use. */
export function applyUniform(gl: WebGL2RenderingContext, uniform: BoundUniform): void {
  switch (uniform.type) {
    case 'float':
      gl.uniform1f(uniform.location, uniform.x);
      break;
    case 'int':
    case 'bool':
      // GLSL has no separate call for booleans; they are set as the integers 0 and 1.
      gl.uniform1i(uniform.location, uniform.x);
      break;
    case 'vec2':
      gl.uniform2f(uniform.location, uniform.x, uniform.y);
      break;
    case 'vec3':
      gl.uniform3f(uniform.location, uniform.x, uniform.y, uniform.z);
      break;
  }
}
