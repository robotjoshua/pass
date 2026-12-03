import { parseShaderHeader } from './shader-header';
import starterSource from './starter.frag?raw';

/** An effect that can be added to the stack. */
export interface Effect {
  /** The effect's folder name, which is its stable identifier. */
  readonly id: string;
  /** The display name, from the `@name` tag in the shader's header. */
  readonly name: string;
  readonly source: string;
}

// Every effect folder holds a `shader.frag`. Vite finds them at build time and
// inlines each file's text, so adding an effect is adding a folder.
const sources = import.meta.glob<string>('./presets/*/shader.frag', {
  query: '?raw',
  import: 'default',
  eager: true,
});

function describeEffect(id: string, source: string): Effect {
  return { id, name: parseShaderHeader(source).name, source };
}

/** The shader a new stack starts with. */
export const STARTER: Effect = describeEffect('starter', starterSource);

/** Every effect PASS ships with, in the order menus list them. */
export const EFFECTS: readonly Effect[] = [
  STARTER,
  ...Object.entries(sources)
    .map(([path, source]) => describeEffect(path.split('/').at(-2) ?? path, source))
    .sort((a, b) => a.name.localeCompare(b.name)),
];
