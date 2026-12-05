import { isRecord } from './json-values';

/**
 * The library's categories, in the order the library lists them. The five
 * after Generative hold the procedural visuals, grouped by subject: each is
 * a whole picture made by one shader, where a Generative effect is a
 * texture or a surface to build on. The five after those hold the emergent
 * systems: simulations and phenomena that keep state, read the past or hand
 * fields on to the layers after them.
 */
export const CATEGORIES = [
  'Post',
  'Distort',
  'Generative',
  'Biological',
  'Mathematical',
  'Optical',
  'Fluid Systems',
  'Image & Environment',
  'Living Systems',
  'Optical Phenomena',
  'Time & Memory',
  'Mathematical Anomalies',
  'Physical Transformations',
  'Transition',
  'Particles',
  'Stylize',
  'Feedback',
  'Utility',
] as const;

export type Category = (typeof CATEGORIES)[number];

/**
 * How much an effect matters, most first: the library lists each category in
 * this order and marks every row with its tier's colour. Essential effects
 * are the ones most work starts from; specialist ones serve a narrow job,
 * often as a node wired to others in the graph.
 */
export const TIERS = ['essential', 'common', 'specialist'] as const;

export type Tier = (typeof TIERS)[number];

/** A named set of control values for one effect. */
export interface Preset {
  readonly name: string;
  /** Only the values that differ from the shader's defaults, by uniform name. */
  readonly values: Readonly<Record<string, unknown>>;
}

/** The part of an effect that is not GLSL: the contents of its `meta.json`. */
export interface EffectMeta {
  readonly category: Category;
  readonly tier: Tier;
  readonly presets: readonly Preset[];
}

/**
 * Check the contents of a `meta.json`. A file that is missing or malformed
 * stops PASS from starting, with a message that names the effect, because an
 * effect without a valid category and tier cannot be placed in the library.
 */
export function parseEffectMeta(effectId: string, data: unknown): EffectMeta {
  if (!isRecord(data)) {
    throw new Error(`Effect "${effectId}" has no valid meta.json.`);
  }
  const category = CATEGORIES.find((candidate) => candidate === data.category);
  if (!category) {
    throw new Error(`Effect "${effectId}" has an unknown category in meta.json.`);
  }
  const tier = TIERS.find((candidate) => candidate === data.tier);
  if (!tier) {
    throw new Error(`Effect "${effectId}" has an unknown tier in meta.json.`);
  }

  const presets: Preset[] = [];
  const listed: unknown = data.presets;
  for (const entry of Array.isArray(listed) ? (listed as unknown[]) : []) {
    if (isRecord(entry) && typeof entry.name === 'string' && isRecord(entry.values)) {
      presets.push({ name: entry.name, values: entry.values });
    }
  }
  return { category, tier, presets };
}
