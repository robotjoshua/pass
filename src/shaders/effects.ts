import type { Category, Preset, Tier } from '../presets/effect-meta';
import { parseEffectMeta } from '../presets/effect-meta';
import { parseShaderHeader } from './shader-header';

/** An effect that can be added to the stack. */
export interface Effect {
  /** The effect's folder name, which is its stable identifier. */
  readonly id: string;
  /** The display name, from the `@name` tag in the shader's header. */
  readonly name: string;
  /** Where the library lists it. */
  readonly category: Category;
  /** How much it matters, which orders it within its category. */
  readonly tier: Tier;
  readonly source: string;
  /** Named sets of control values that ship with the effect. */
  readonly presets: readonly Preset[];
  /** The address of a still of the effect, or null if it has none yet. */
  readonly picture: string | null;
}

// Every effect folder holds one shader and a `meta.json`. The shader is a
// `shader.frag` for an ordinary effect or a `shader.vert` for a particle
// effect. Vite finds them at build time and inlines their contents, so adding
// an effect is adding a folder.
const sources = import.meta.glob<string>('./presets/*/shader.{frag,vert}', {
  query: '?raw',
  import: 'default',
  eager: true,
});
const metas = import.meta.glob<unknown>('./presets/*/meta.json', {
  import: 'default',
  eager: true,
});

// The stills the library shows are the pictures in `docs/effects.md`: one
// WebP per effect, named after its folder and drawn by PASS's own renderer.
// Using the same files keeps the library and the docs from showing two
// different pictures of one effect. The interface screenshots beside them
// are left out.
const PICTURE_FOLDER = '../../docs/screenshots';
const pictures = import.meta.glob<string>(
  ['../../docs/screenshots/*.webp', '!../../docs/screenshots/interface*.webp'],
  { query: '?url', import: 'default', eager: true },
);

/** Every effect PASS ships with, by name. */
export const EFFECTS: readonly Effect[] = Object.entries(sources)
  .map(([path, source]): Effect => {
    const folder = path.slice(0, path.lastIndexOf('/'));
    const id = folder.slice(folder.lastIndexOf('/') + 1);
    return {
      id,
      name: parseShaderHeader(source).name,
      source,
      picture: pictures[`${PICTURE_FOLDER}/${id}.webp`] ?? null,
      ...parseEffectMeta(id, metas[`${folder}/meta.json`]),
    };
  })
  .sort((a, b) => a.name.localeCompare(b.name));

/** Look an effect up by its id. A saved stack may name one that no longer ships. */
export function findEffect(id: string | null): Effect | undefined {
  return EFFECTS.find((effect) => effect.id === id);
}

/** The id of the effect a new stack starts with. */
export const FIRST_EFFECT_ID = 'ripple';
