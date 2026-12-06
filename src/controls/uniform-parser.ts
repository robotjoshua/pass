import type { Vec2, Vec3 } from '../renderer/uniforms';
import { parseHexColor } from './hex-color';
import type { UniformSpec } from './uniform-spec';

/**
 * A uniform declaration on one line, with an optional trailing comment:
 * `uniform float uAmount; // @ui min=0 max=1`. Captures the type, the name
 * and the comment text.
 */
const UNIFORM_LINE =
  /^\s*uniform\s+(?:(?:lowp|mediump|highp)\s+)?(float|int|bool|vec2|vec3)\s+([A-Za-z_]\w*)\s*;\s*(?:\/\/(.*))?$/;

/** Everything after the `@ui` marker in a comment. */
const ANNOTATION = /@ui\b(.*)$/;

/** One part of an annotation: `key=value`, `key="two words"` or a bare `flag`. */
const ANNOTATION_PART = /([A-Za-z]+)(?:=(?:"([^"]*)"|(\S+)))?/g;

const BLOCK_COMMENT = /\/\*[\s\S]*?\*\//g;

/** The span of a range when the annotation gives no `max`. */
const FLOAT_SPAN = 1;
const INT_SPAN = 10;

/** A slider without a `step` gets roughly this many stops across its range. */
const DEFAULT_STOPS = 100;

/** The smallest automatic step: finer than this prints in exponent form. */
const SMALLEST_STEP_EXPONENT = -6;

/** The colour of a swatch whose annotation gives no valid default. */
const MID_GREY: Vec3 = [0.5, 0.5, 0.5];

/**
 * Find the uniforms a shader declares for itself and describe a control for
 * each. The source is only read, never changed.
 *
 * Anything the annotation leaves out is filled in (a label from the name, a
 * 0–1 range, a default in the middle), so a half-typed line in the live editor
 * still gives a working control.
 */
export function parseUniforms(source: string): UniformSpec[] {
  const specs: UniformSpec[] = [];
  // A declaration inside a block comment is not a real uniform. Lines may
  // end in CR LF, as a shader pasted from a Windows editor does, and the
  // pattern's `$` would not match before the CR.
  for (const line of source.replace(BLOCK_COMMENT, '').split(/\r?\n/)) {
    const [, type, name, comment = ''] = UNIFORM_LINE.exec(line) ?? [];
    if (type === undefined || name === undefined) {
      continue;
    }
    const spec = describeUniform(type, name, readAnnotation(comment));
    if (spec) {
      specs.push(spec);
    }
  }
  return specs;
}

type Annotation = ReadonlyMap<string, string>;

function readAnnotation(comment: string): Annotation {
  const parts = new Map<string, string>();
  const body = ANNOTATION.exec(comment)?.[1] ?? '';
  for (const [, key, quoted, bare] of body.matchAll(ANNOTATION_PART)) {
    if (key !== undefined) {
      // A bare flag such as `hidden` is stored with an empty value.
      parts.set(key, quoted ?? bare ?? '');
    }
  }
  return parts;
}

function describeUniform(type: string, name: string, annotation: Annotation): UniformSpec | null {
  const base = {
    name,
    label: annotation.get('label') ?? labelFromName(name),
    group: annotation.get('group') ?? '',
    hidden: annotation.has('hidden'),
  };
  const fallback = annotation.get('default');

  switch (type) {
    case 'float': {
      const { min, max } = readRange(annotation, FLOAT_SPAN);
      return {
        ...base,
        type,
        min,
        max,
        step: readStep(annotation, max - min),
        defaultValue: clamp(readNumber(fallback, (min + max) / 2), min, max),
      };
    }
    case 'int': {
      // `options="Mix,Add,Multiply"` names the values 0, 1, 2 and turns the
      // control into a menu. One name is not a choice, so it is ignored.
      const options = (annotation.get('options') ?? '')
        .split(',')
        .map((option) => option.trim())
        .filter((option) => option !== '');
      if (options.length > 1) {
        const max = options.length - 1;
        const defaultValue = clamp(Math.round(readNumber(fallback, 0)), 0, max);
        return { ...base, type, min: 0, max, options, defaultValue };
      }
      const range = readRange(annotation, INT_SPAN);
      const min = Math.round(range.min);
      // Rounding can close the range, so keep at least one step between the ends.
      const max = Math.max(min + 1, Math.round(range.max));
      return {
        ...base,
        type,
        min,
        max,
        options: [],
        defaultValue: clamp(Math.round(readNumber(fallback, (min + max) / 2)), min, max),
      };
    }
    case 'bool':
      return { ...base, type, defaultValue: fallback === 'true' };
    case 'vec2': {
      const { min, max } = readRange(annotation, FLOAT_SPAN);
      const middle = (min + max) / 2;
      const [x, y] = (fallback ?? '').split(',');
      const defaultValue: Vec2 = [
        clamp(readNumber(x, middle), min, max),
        clamp(readNumber(y, middle), min, max),
      ];
      return { ...base, type, min, max, step: readStep(annotation, max - min), defaultValue };
    }
    case 'vec3':
      return { ...base, type, defaultValue: parseHexColor(fallback ?? '') ?? MID_GREY };
    default:
      return null;
  }
}

/** `uGrainAmount` becomes "Grain amount". */
function labelFromName(name: string): string {
  const words = name
    .replace(/^u(?=[A-Z])/, '')
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .toLowerCase();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

function readNumber(text: string | undefined, fallback: number): number {
  const value = text === undefined || text.trim() === '' ? Number.NaN : Number(text);
  return Number.isFinite(value) ? value : fallback;
}

/** Read `min` and `max`, repairing a range that is missing, reversed or empty. */
function readRange(annotation: Annotation, span: number): { min: number; max: number } {
  const first = readNumber(annotation.get('min'), 0);
  const second = readNumber(annotation.get('max'), first + span);
  if (first === second) {
    return { min: first, max: first + span };
  }
  return { min: Math.min(first, second), max: Math.max(first, second) };
}

/** Read `step`, or choose a power of ten that gives a usable number of stops. */
function readStep(annotation: Annotation, range: number): number {
  const step = readNumber(annotation.get('step'), 0);
  if (step > 0) {
    return step;
  }
  const exponent = Math.floor(Math.log10(range / DEFAULT_STOPS));
  return 10 ** Math.max(SMALLEST_STEP_EXPONENT, exponent);
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}
