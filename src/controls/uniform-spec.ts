import type { Vec2, Vec3 } from '../renderer/uniforms';

interface SpecBase {
  /** The uniform's name in the shader, such as `uGrainAmount`. */
  readonly name: string;
  /** The text shown beside the control. */
  readonly label: string;
  /** The heading the control sits under, or an empty string for none. */
  readonly group: string;
  /** A hidden uniform is still given its default value, but has no control. */
  readonly hidden: boolean;
}

/** A `float` uniform, shown as a slider. */
export interface FloatSpec extends SpecBase {
  readonly type: 'float';
  readonly min: number;
  readonly max: number;
  readonly step: number;
  readonly defaultValue: number;
}

/**
 * An `int` uniform, shown as a stepper, or as a menu when its annotation
 * names the choices with `options=`.
 */
export interface IntSpec extends SpecBase {
  readonly type: 'int';
  readonly min: number;
  readonly max: number;
  readonly defaultValue: number;
  /**
   * The name of each value, counted from 0, when the uniform is a choice
   * between a few named things. Empty for a plain number.
   */
  readonly options: readonly string[];
}

/** A `bool` uniform, shown as a switch. */
export interface BoolSpec extends SpecBase {
  readonly type: 'bool';
  readonly defaultValue: boolean;
}

/** A `vec2` uniform, shown as an X slider and a Y slider. */
export interface Vec2Spec extends SpecBase {
  readonly type: 'vec2';
  readonly min: number;
  readonly max: number;
  readonly step: number;
  readonly defaultValue: Vec2;
}

/** A `vec3` uniform, shown as a colour swatch. Channels run 0–1. */
export interface ColorSpec extends SpecBase {
  readonly type: 'vec3';
  readonly defaultValue: Vec3;
}

/**
 * Everything PASS knows about one of an effect's own uniforms, read from its
 * declaration and `@ui` annotation. It describes the control; the current
 * value is kept separately.
 */
export type UniformSpec = FloatSpec | IntSpec | BoolSpec | Vec2Spec | ColorSpec;
