import type Anthropic from '@anthropic-ai/sdk';
import shaderConventions from '../../.claude/skills/pass-glsl/SKILL.md?raw';
import { findEffect } from '../shaders/effects';

/** The library effects Claude is shown as examples of finished work: a filter and a generator. */
const EXAMPLE_EFFECTS: readonly string[] = ['film-grain', 'noise-texture'];

/** How many shaders Claude may hand in for one request before PASS stops it. */
export const MAX_ATTEMPTS = 6;

// The shared GLSL a shader may `#include`, by file name, so Claude can call
// the helpers it is told about and see exactly what they do.
const commonFiles = Object.entries(
  import.meta.glob<string>('../shaders/common/*.glsl', {
    query: '?raw',
    import: 'default',
    eager: true,
  }),
).map(([path, text]) => ({ name: path.slice(path.lastIndexOf('/') + 1), text }));

/** What Claude is asked for and how it should work, before the conventions. */
const BRIEF = `You write effects for PASS, a real-time WebGL2 tool for designing and stacking post-processing effects, generative textures and transitions. Its author describes an effect, sometimes with a reference image, and you write it as one complete PASS shader.

Hand every version of the shader to PASS with the submit_effect tool. PASS compiles it at both quality levels and, if it compiles, draws it at its default control values over the author's own input pictures and sends you two pictures of the result, one second apart. Read them critically against the description: fix any error, and revise anything that clearly does not look as described, then submit again. You may submit at most ${MAX_ATTEMPTS} times, but most effects are right in two or three: stop as soon as the effect does what was asked, because the author will tune it with its controls and can ask for changes. When the last version you submitted compiles and looks right, stop calling the tool and reply with at most two sentences saying what you made and which controls matter most. PASS shows that reply as plain text in a narrow panel, so write no Markdown, no lists and no code.

Write to the conventions below exactly: the header with @name, @what, @how and @interview, full @ui annotations, a plain-English comment on every statement. The shader is added to the author's stack as a layer, so write only the shader: no meta.json and no presets. Write an ordinary fragment shader unless the description needs particles, a pyramid, iterations, feedback or several outputs.

The PASS shader conventions follow, then the shared GLSL files, then two finished effects from the library to match in style and quality.`;

/**
 * The system prompt for every request: the brief, PASS's own shader
 * conventions (the `pass-glsl` skill, the same file Claude Code follows in
 * this repository), the shared GLSL and two example effects. It never
 * changes while PASS runs, so it is cached after the first request.
 */
export function systemPrompt(): Anthropic.Beta.BetaTextBlockParam[] {
  const conventions = shaderConventions.replace(/^---[\s\S]*?---\s*/, '');
  const common = commonFiles.map(({ name, text }) => fenced(`src/shaders/common/${name}`, text));
  const examples = EXAMPLE_EFFECTS.map((id) => {
    const effect = findEffect(id);
    if (!effect) {
      throw new Error(`The example effect "${id}" is missing from the library.`);
    }
    return fenced(`src/shaders/presets/${id}/shader.frag`, effect.source);
  });
  return [
    {
      type: 'text',
      text: [BRIEF, conventions, ...common, ...examples].join('\n\n'),
      cache_control: { type: 'ephemeral' },
    },
  ];
}

/** What the author asked for, as PASS passes it on. */
export interface AssistRequest {
  /** The author's description of the effect or the change. */
  readonly description: string;
  /** A reference picture, as base64 with its type, or null for none. */
  readonly image: { readonly mediaType: ImageMediaType; readonly data: string } | null;
  /** The shader to change, or null to write a new effect. */
  readonly current: { readonly name: string; readonly source: string } | null;
}

/** The picture types the API accepts. */
export type ImageMediaType = 'image/jpeg' | 'image/png' | 'image/gif' | 'image/webp';

/**
 * The first message of a request: the description, the reference picture
 * if there is one, and for a change, the shader as it stands. The credit
 * line keeps the record of what Claude wrote in the shader itself, so it
 * travels into every export.
 */
export function firstMessage(request: AssistRequest): Anthropic.Beta.BetaMessageParam {
  const quoted = request.description.replace(/\s+/g, ' ').trim();
  const text = request.current
    ? [
        `Change the effect "${request.current.name}": ${request.description}`,
        `Keep what the change does not touch, and keep the header true to the new code. Directly under the header block, keep any existing credit lines and add this one:\n// Changed with Claude: "${quoted}"`,
        fenced('The shader as it stands', request.current.source),
      ].join('\n\n')
    : [
        `Write a new effect: ${request.description}`,
        `Directly under the header block, put this credit line:\n// Written with Claude from: "${quoted}"`,
      ].join('\n\n');

  const content: Anthropic.Beta.BetaContentBlockParam[] = [];
  if (request.image) {
    content.push(
      {
        type: 'image',
        source: { type: 'base64', media_type: request.image.mediaType, data: request.image.data },
      },
      { type: 'text', text: 'The picture above is a reference for the look.' },
    );
  }
  content.push({ type: 'text', text });
  return { role: 'user', content };
}

/** A block of text under a title, fenced so its lines are read as written. */
function fenced(title: string, text: string): string {
  return `${title}:\n\`\`\`\n${text.trimEnd()}\n\`\`\``;
}
