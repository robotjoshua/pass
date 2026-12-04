import type Anthropic from '@anthropic-ai/sdk';
import { isDefault } from '../controls/uniform-values';
import type { UniformSpec } from '../controls/uniform-spec';
import type { Category, Preset, Tier } from '../presets/effect-meta';
import { CATEGORIES, TIERS } from '../presets/effect-meta';
import type { JsonValue } from '../presets/json-values';
import { bindingFromJson, jsonFromBinding } from '../presets/json-values';
import {
  AssistError,
  FALLBACK_BETA,
  MODEL,
  SUBMIT_TOOL,
  client,
  describeFailure,
} from './assist-client';
import { systemPrompt } from './assist-prompt';

/** What makes a layer a library effect, besides its shader: its `meta.json` and folder name. */
export interface LibraryEntry {
  /** The folder name, which is the effect's id. */
  readonly id: string;
  readonly category: Category;
  readonly tier: Tier;
  readonly presets: readonly Preset[];
}

/**
 * Choosing a name, a category and a few presets for a finished shader is a
 * small judgement, so Claude spends little thought on it.
 */
const EFFORT = 'low';
const MAX_TOKENS = 8000;

/** The most presets an effect ships with, as the conventions ask. */
const MAX_PRESETS = 3;

/** A folder name: lower-case words joined by hyphens. */
const EFFECT_ID = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const MAX_ID_LENGTH = 40;

/**
 * The shape Claude answers in. Presets are a list of uniform and value pairs
 * rather than an object keyed by uniform name, because a strict schema has to
 * name every key an object may have.
 */
function entrySchema(specs: readonly UniformSpec[]): Record<string, unknown> {
  const value = {
    anyOf: [
      { type: 'number' },
      { type: 'boolean' },
      { type: 'string', description: 'A colour, as "#rrggbb".' },
      { type: 'array', items: { type: 'number' }, description: 'A vec2, as [x, y].' },
    ],
  };
  return {
    type: 'object',
    properties: {
      id: {
        type: 'string',
        description: 'The folder name: lower-case words joined by hyphens, such as "film-grain".',
      },
      category: { type: 'string', enum: [...CATEGORIES] },
      tier: { type: 'string', enum: [...TIERS] },
      presets: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            name: { type: 'string' },
            values: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  uniform: { type: 'string', enum: specs.map((spec) => spec.name) },
                  value,
                },
                required: ['uniform', 'value'],
                additionalProperties: false,
              },
            },
          },
          required: ['name', 'values'],
          additionalProperties: false,
        },
      },
    },
    required: ['id', 'category', 'tier', 'presets'],
    additionalProperties: false,
  };
}

/**
 * Ask Claude for what a shader needs to join the library: a folder name not
 * already taken, its category, its tier and two or three presets. Every part
 * of the answer is checked against the shader and the library before it is
 * used, and a folder name that cannot be used is made from the effect's name.
 */
export async function proposeEntry(
  effect: {
    readonly name: string;
    readonly source: string;
    readonly specs: readonly UniformSpec[];
  },
  taken: ReadonlySet<string>,
  signal: AbortSignal,
): Promise<LibraryEntry> {
  const controls =
    effect.specs.length === 0
      ? 'It has no controls, so give it no presets.'
      : 'Give it two or three presets that show what its controls can do, as the conventions say.';
  const request = [
    `The author is saving the effect "${effect.name}" into the PASS library. Choose what its meta.json holds and the name of its folder.`,
    `The folder name must not be one of these, which are taken: ${[...taken].sort().join(', ')}.`,
    controls,
    `The shader:\n\`\`\`\n${effect.source.trimEnd()}\n\`\`\``,
  ].join('\n\n');

  let message: Anthropic.Beta.BetaMessage;
  try {
    message = await client.beta.messages.create(
      {
        model: MODEL,
        max_tokens: MAX_TOKENS,
        output_config: {
          effort: EFFORT,
          format: { type: 'json_schema', schema: entrySchema(effect.specs) },
        },
        system: systemPrompt(),
        // The same tools and system prompt as when the shader was written,
        // so the cached prompt is read again rather than written anew. The
        // tool is switched off: this answer is the entry and nothing else.
        tools: [SUBMIT_TOOL],
        tool_choice: { type: 'none' },
        messages: [{ role: 'user', content: request }],
        betas: [FALLBACK_BETA],
        fallbacks: 'default',
      },
      { signal },
    );
  } catch (error) {
    throw describeFailure(error);
  }
  if (message.stop_reason === 'refusal' || message.stop_reason === 'max_tokens') {
    throw new AssistError('Claude did not finish the library entry.');
  }
  const text = message.content.flatMap((block) => (block.type === 'text' ? [block.text] : []));
  let answer: unknown;
  try {
    answer = JSON.parse(text.join(''));
  } catch {
    throw new AssistError('Claude’s library entry could not be read.');
  }
  return readEntry(answer, effect, taken);
}

/** Check Claude's answer and keep only what is right for this shader and library. */
function readEntry(
  answer: unknown,
  effect: { readonly name: string; readonly specs: readonly UniformSpec[] },
  taken: ReadonlySet<string>,
): LibraryEntry {
  const field = (name: string): unknown =>
    typeof answer === 'object' && answer !== null ? Reflect.get(answer, name) : undefined;
  const proposed = field('id');
  const category = CATEGORIES.find((each) => each === field('category'));
  if (!category) {
    throw new AssistError('Claude chose a category PASS does not have.');
  }
  const tier = TIERS.find((each) => each === field('tier')) ?? 'common';
  const listed = field('presets');
  return {
    id: freeId(typeof proposed === 'string' ? proposed : '', effect.name, taken),
    category,
    tier,
    presets: (Array.isArray(listed) ? (listed as unknown[]) : [])
      .flatMap((preset) => readPreset(preset, effect.specs))
      .slice(0, MAX_PRESETS),
  };
}

/**
 * A preset with only the values that fit the shader's controls and differ
 * from their defaults, in the form `meta.json` writes them. The first preset
 * may have no values: it names the default look.
 */
function readPreset(preset: unknown, specs: readonly UniformSpec[]): Preset[] {
  if (typeof preset !== 'object' || preset === null) {
    return [];
  }
  const name: unknown = Reflect.get(preset, 'name');
  const pairs: unknown = Reflect.get(preset, 'values');
  if (typeof name !== 'string' || name.trim() === '' || !Array.isArray(pairs)) {
    return [];
  }
  const values: Record<string, JsonValue> = {};
  for (const pair of pairs as unknown[]) {
    if (typeof pair !== 'object' || pair === null) {
      continue;
    }
    const spec = specs.find((each) => each.name === Reflect.get(pair, 'uniform'));
    const binding = spec ? bindingFromJson(spec, Reflect.get(pair, 'value')) : null;
    if (spec && binding && !isDefault(spec, binding)) {
      values[spec.name] = jsonFromBinding(binding);
    }
  }
  return [{ name: name.trim(), values }];
}

/**
 * A folder name that is valid and not taken: Claude's, or one made from the
 * effect's name, with a number added if that is taken too.
 */
function freeId(proposed: string, name: string, taken: ReadonlySet<string>): string {
  if (EFFECT_ID.test(proposed) && proposed.length <= MAX_ID_LENGTH && !taken.has(proposed)) {
    return proposed;
  }
  const base =
    name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, MAX_ID_LENGTH - 3)
      .replace(/-+$/, '') || 'effect';
  let id = base;
  for (let number = 2; taken.has(id); number += 1) {
    id = `${base}-${String(number)}`;
  }
  return id;
}

/** Everything the dev server needs to add an effect to the library. */
export interface LibrarySave {
  readonly entry: LibraryEntry;
  readonly source: string;
  /** The `@name`, `@what` and `@interview` of the shader's header, for the docs. */
  readonly name: string;
  readonly what: string;
  readonly interview: string;
  /** The docs picture, as base64 WebP. */
  readonly picture: string;
}

/**
 * Hand the effect to the dev server, which writes its folder, its picture
 * and its place in the docs (see `vite-library.ts`). Resolves with a line
 * for anything in the docs left for the author to do by hand.
 */
export async function writeToLibrary(save: LibrarySave): Promise<string[]> {
  const { entry } = save;
  const response = await fetch(__PASS_LIBRARY_PATH__, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      id: entry.id,
      name: save.name,
      source: save.source,
      meta: { category: entry.category, tier: entry.tier, presets: entry.presets },
      picture: save.picture,
      what: save.what,
      interview: save.interview,
    }),
  });
  const reply: unknown = await response.json().catch(() => null);
  const field = (name: string): unknown =>
    typeof reply === 'object' && reply !== null ? Reflect.get(reply, name) : undefined;
  if (!response.ok) {
    const error = field('error');
    throw new AssistError(typeof error === 'string' ? error : 'The dev server did not save it.');
  }
  const notes = field('notes');
  return Array.isArray(notes)
    ? (notes as unknown[]).filter((note): note is string => typeof note === 'string')
    : [];
}
