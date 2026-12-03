import type { UniformBinding } from '../renderer/uniforms';
import type { UniformSpec } from './uniform-spec';

/** The binding that gives a uniform its default value. */
export function defaultBinding(spec: UniformSpec): UniformBinding {
  switch (spec.type) {
    case 'float':
    case 'int':
      return { name: spec.name, type: spec.type, value: spec.defaultValue };
    case 'bool':
      return { name: spec.name, type: spec.type, value: spec.defaultValue };
    case 'vec2':
      return { name: spec.name, type: spec.type, value: spec.defaultValue };
    case 'vec3':
      return { name: spec.name, type: spec.type, value: spec.defaultValue };
  }
}

/** Whether a binding holds exactly the default value of its uniform. */
export function isDefault(spec: UniformSpec, binding: UniformBinding): boolean {
  const expected = defaultBinding(spec).value;
  const actual = binding.value;
  if (typeof expected === 'object' && typeof actual === 'object') {
    return (
      expected.length === actual.length &&
      expected.every((component, index) => component === actual[index])
    );
  }
  return expected === actual;
}

/**
 * Work out the value of every uniform after the shader has changed. A value
 * the user set is kept, as long as the uniform still exists with the same
 * type, and is pulled back inside the range if the range moved. Every other
 * uniform takes its default, so editing `default=` in the code is seen at once.
 */
export function resolveBindings(
  specs: readonly UniformSpec[],
  userValues: ReadonlyMap<string, UniformBinding>,
): UniformBinding[] {
  return specs.map((spec) => {
    const userValue = userValues.get(spec.name);
    return (userValue && fitToSpec(spec, userValue)) ?? defaultBinding(spec);
  });
}

/** Fit a value to a spec's range, or return null if it is of another type. */
function fitToSpec(spec: UniformSpec, binding: UniformBinding): UniformBinding | null {
  const { name } = spec;
  switch (spec.type) {
    case 'float':
      return binding.type === 'float'
        ? { name, type: 'float', value: clamp(binding.value, spec.min, spec.max) }
        : null;
    case 'int':
      return binding.type === 'int'
        ? { name, type: 'int', value: clamp(binding.value, spec.min, spec.max) }
        : null;
    case 'bool':
      return binding.type === 'bool' ? binding : null;
    case 'vec2': {
      if (binding.type !== 'vec2') {
        return null;
      }
      const [x, y] = binding.value;
      return {
        name,
        type: 'vec2',
        value: [clamp(x, spec.min, spec.max), clamp(y, spec.min, spec.max)],
      };
    }
    case 'vec3':
      return binding.type === 'vec3' ? binding : null;
  }
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}
