/** The documentation every effect carries in the comment at the top of its shader. */
export interface ShaderHeader {
  /** Display name. */
  readonly name: string;
  /** The visible result, in plain language. */
  readonly what: string;
  /** The technique, in the order the shader does it. */
  readonly how: string;
  /** One sentence that explains the effect out loud. */
  readonly interview: string;
}

/**
 * Read the `@name`, `@what`, `@how` and `@interview` tags from the first doc
 * comment in a shader. A missing tag yields an empty string, so a shader that
 * is still being written never breaks the interface.
 */
export function parseShaderHeader(source: string): ShaderHeader {
  const comment = /\/\*\*([\s\S]*?)\*\//.exec(source)?.[1] ?? '';
  const tags = new Map<string, string[]>();
  let current: string[] | null = null;

  for (const rawLine of comment.split('\n')) {
    // Drop the leading " * " that decorates each line of a doc comment.
    const line = rawLine.replace(/^\s*\*?\s?/, '').trim();
    const tag = /^@(\w+)\s*(.*)$/.exec(line);
    if (tag) {
      current = [tag[2] ?? ''];
      tags.set(tag[1] ?? '', current);
    } else if (current && line !== '') {
      current.push(line);
    }
  }

  const read = (tag: string): string => (tags.get(tag) ?? []).join(' ').trim();
  return {
    name: read('name') || 'Untitled',
    what: read('what'),
    how: read('how'),
    interview: read('interview'),
  };
}
