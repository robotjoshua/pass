import { formatHexColor, parseHexColor } from '../controls/hex-color';
import type { UniformSpec } from '../controls/uniform-spec';
import { AUDIO_BANDS } from '../media/audio-bands';
import type { Drive } from '../media/audio-drive';
import type { UniformBinding } from '../renderer/uniforms';

/**
 * A uniform value as it is written in a preset or a saved stack: a number for
 * `float` and `int`, true or false for `bool`, `"#rrggbb"` for a colour and
 * `[x, y]` for a `vec2`. The uniform's declaration says which is expected.
 */
export type JsonValue = number | boolean | string | readonly [number, number];

/** Write a value in its saved form. */
export function jsonFromBinding(binding: UniformBinding): JsonValue {
  switch (binding.type) {
    case 'float':
    case 'int':
    case 'bool':
    case 'vec2':
      return binding.value;
    case 'vec3':
      return formatHexColor(binding.value);
  }
}

/**
 * Read a saved value for a uniform. Saved data is not trusted: a value of the
 * wrong kind for the uniform's type gives null.
 */
export function bindingFromJson(spec: UniformSpec, value: unknown): UniformBinding | null {
  const { name } = spec;
  switch (spec.type) {
    case 'float':
      return isNumber(value) ? { name, type: 'float', value } : null;
    case 'int':
      return isNumber(value) ? { name, type: 'int', value: Math.round(value) } : null;
    case 'bool':
      return typeof value === 'boolean' ? { name, type: 'bool', value } : null;
    case 'vec2': {
      if (!Array.isArray(value) || value.length !== 2) {
        return null;
      }
      const pair: readonly unknown[] = value;
      const [x, y] = pair;
      return isNumber(x) && isNumber(y) ? { name, type: 'vec2', value: [x, y] } : null;
    }
    case 'vec3': {
      const color = typeof value === 'string' ? parseHexColor(value) : null;
      return color ? { name, type: 'vec3', value: color } : null;
    }
  }
}

/**
 * Turn saved values, keyed by uniform name, into bindings for the uniforms a
 * shader actually declares. Names the shader does not have, and values of the
 * wrong kind, are left out.
 */
export function bindingsFromJson(
  specs: readonly UniformSpec[],
  values: Readonly<Record<string, unknown>>,
): Map<string, UniformBinding> {
  const bindings = new Map<string, UniformBinding>();
  for (const spec of specs) {
    const binding = spec.name in values ? bindingFromJson(spec, values[spec.name]) : null;
    if (binding) {
      bindings.set(spec.name, binding);
    }
  }
  return bindings;
}

/** Narrow unknown data to an object with string keys. */
export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** A number from a file, held inside a range, or the fallback if it is not a number. */
export function readNumber(value: unknown, min: number, max: number, fallback: number): number {
  return isNumber(value) ? Math.min(max, Math.max(min, value)) : fallback;
}

/**
 * Read saved drives, keyed by what each one moves: a band the sound is
 * measured in and an amount from -1 to 1. A drive with an unknown band or no
 * amount is left out.
 */
export function readDrives(value: unknown): Map<string, Drive> {
  const drives = new Map<string, Drive>();
  for (const [name, saved] of Object.entries(isRecord(value) ? value : {})) {
    const band = isRecord(saved) && AUDIO_BANDS.find((each) => each.id === saved.band)?.id;
    const amount = isRecord(saved) ? saved.amount : null;
    if (band && isNumber(amount)) {
      drives.set(name, { band, amount: Math.min(1, Math.max(-1, amount)) });
    }
  }
  return drives;
}

function isNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}
