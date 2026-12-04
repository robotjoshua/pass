import { access, mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import type { IncomingMessage, ServerResponse } from 'node:http';
import path from 'node:path';
import { format, resolveConfig } from 'prettier';
import type { Plugin } from 'vite';
import { CATEGORIES, parseEffectMeta } from './src/presets/effect-meta';

/**
 * What the page sends to save an effect into the library. Everything in it
 * is checked here again, because it is about to become files in the
 * repository.
 */
interface SaveRequest {
  readonly id: string;
  readonly name: string;
  readonly source: string;
  /** The contents of `meta.json`. */
  readonly meta: unknown;
  /** The docs picture, a 960 by 540 WebP, as base64. */
  readonly picture: string;
  /** The `@what` and `@interview` text of the shader's header. */
  readonly what: string;
  readonly interview: string;
}

/** A folder name: lower-case words joined by hyphens, as every effect has. */
const EFFECT_ID = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const MAX_ID_LENGTH = 40;

/** The largest request accepted. A shader and a WebP picture are far smaller. */
const MAX_BODY_BYTES = 8 * 1024 * 1024;

/** A particle effect's header names its point count, and its shader is a vertex shader. */
const PARTICLES_TAG = /@particles\s+\d+/;

/** The width the docs and README are wrapped at, as they are written by hand. */
const WRAP = 78;

/**
 * A dev-server endpoint that writes an effect into the library: its folder,
 * its picture, its entry on the effects page and the counts in the README.
 * It only ever adds a new effect and never overwrites one. Like the Claude
 * proxy, it listens on a path made new each time the server starts.
 */
export function libraryWriter(route: string): Plugin {
  return {
    name: 'pass-library-writer',
    configureServer(server) {
      const root = server.config.root;
      server.middlewares.use(route, (request, response) => {
        if (request.method !== 'POST') {
          reply(response, 405, { error: 'Only POST saves an effect.' });
          return;
        }
        readJson(request)
          .then((body) => saveEffect(root, readRequest(body)))
          .then((notes) => {
            reply(response, 200, { notes });
          })
          .catch((error: unknown) => {
            reply(response, 400, {
              error: error instanceof Error ? error.message : 'The effect could not be saved.',
            });
          });
      });
    },
  };
}

/** Check the shape of a save request, and every field that becomes a path or a file. */
function readRequest(body: unknown): SaveRequest {
  if (typeof body !== 'object' || body === null) {
    throw new Error('The request is not an effect.');
  }
  const field = (name: string): string => {
    const value: unknown = Reflect.get(body, name);
    if (typeof value !== 'string' || value.trim() === '') {
      throw new Error(`The request has no ${name}.`);
    }
    return value;
  };
  const request: SaveRequest = {
    id: field('id'),
    name: field('name'),
    source: field('source'),
    meta: Reflect.get(body, 'meta'),
    picture: field('picture'),
    what: field('what'),
    interview: field('interview'),
  };
  if (!EFFECT_ID.test(request.id) || request.id.length > MAX_ID_LENGTH) {
    throw new Error(`"${request.id}" is not a valid folder name for an effect.`);
  }
  // The same check PASS makes on start: a meta.json it would refuse is never written.
  parseEffectMeta(request.id, request.meta);
  return request;
}

/**
 * Write the effect. The docs come first and the effect's folder last,
 * because the new folder is what makes Vite reload the page. Returns a line
 * for anything that was saved but could not be listed in the docs.
 */
async function saveEffect(root: string, request: SaveRequest): Promise<string[]> {
  const presets = path.join(root, 'src', 'shaders', 'presets');
  const folder = path.join(presets, request.id);
  // The id has been checked already; this makes certain the folder can only
  // ever be a new one directly inside the library.
  if (path.dirname(folder) !== presets) {
    throw new Error('The effect would be written outside the library.');
  }
  if (await exists(folder)) {
    throw new Error(`The library already has an effect called "${request.id}".`);
  }
  const category = parseEffectMeta(request.id, request.meta).category;
  const count = (await countEffects(presets)) + 1;
  const notes: string[] = [];

  const docs = path.join(root, 'docs', 'effects.md');
  const docsText = setCount(await readFile(docs, 'utf8'), count, notes, 'docs/effects.md');
  await writeFile(docs, await formatted(docs, addDocsEntry(docsText, category, request, notes)));

  const readme = path.join(root, 'README.md');
  const readmeText = setCount(await readFile(readme, 'utf8'), count, notes, 'README.md');
  await writeFile(
    readme,
    await formatted(readme, addToReadme(readmeText, category, request.name, notes)),
  );

  await writeFile(
    path.join(root, 'docs', 'screenshots', `${request.id}.webp`),
    Buffer.from(request.picture, 'base64'),
  );

  await mkdir(folder);
  const meta = path.join(folder, 'meta.json');
  await writeFile(meta, await formatted(meta, JSON.stringify(request.meta)));
  await writeFile(
    path.join(folder, shaderFile(request.source)),
    request.source.replace(/\s*$/, '\n'),
  );
  return notes;
}

/** The shader's file name: `shader.vert` for a particle effect, `shader.frag` for any other. */
function shaderFile(source: string): string {
  return PARTICLES_TAG.test(source) ? 'shader.vert' : 'shader.frag';
}

/** How many effects the library holds: its folders with a shader in them. */
async function countEffects(presets: string): Promise<number> {
  const entries = await readdir(presets, { withFileTypes: true });
  const folders = entries.filter((entry) => entry.isDirectory()).map((entry) => entry.name);
  const shaded = await Promise.all(
    folders.map(
      async (name) =>
        (await exists(path.join(presets, name, 'shader.frag'))) ||
        exists(path.join(presets, name, 'shader.vert')),
    ),
  );
  return shaded.filter(Boolean).length;
}

/** Put the new number in every "ships with N effects" and "**N effects**" of a page. */
function setCount(text: string, count: number, notes: string[], file: string): string {
  const pattern = /(ships with |\*\*)\d+( effects)/g;
  if (!pattern.test(text)) {
    notes.push(`${file} has no effect count to update.`);
    return text;
  }
  return text.replace(pattern, `$1${String(count)}$2`);
}

/**
 * Add the effect to the effects page, in its category, in alphabetical order
 * with the others: its name, picture, what it does, its interview line and
 * where its source is.
 */
function addDocsEntry(
  text: string,
  category: string,
  request: SaveRequest,
  notes: string[],
): string {
  const lines = text.split('\n');
  const start = lines.indexOf(`## ${category}`);
  if (start === -1) {
    notes.push(`docs/effects.md has no ${category} section, so the effect is not listed there.`);
    return text;
  }
  const next = lines.findIndex((line, index) => index > start && line.startsWith('## '));
  const end = next === -1 ? lines.length : next;
  const after = lines.findIndex(
    (line, index) =>
      index > start &&
      index < end &&
      line.startsWith('### ') &&
      line.slice(4).localeCompare(request.name) > 0,
  );
  const entry = [
    `### ${request.name}`,
    '',
    `![${request.name}](screenshots/${request.id}.webp)`,
    '',
    ...wrap(oneLine(request.what), WRAP),
    '',
    ...wrap(oneLine(request.interview), WRAP - 2).map((line) => `> ${line}`),
    '',
    `Source: [${request.id}/${shaderFile(request.source)}](../src/shaders/presets/${request.id}/${shaderFile(request.source)}).`,
    'Written with Claude.',
    '',
  ];
  lines.splice(after === -1 ? end : after, 0, ...entry);
  return lines.join('\n');
}

/**
 * Add the effect's name to its category's row of the README's table of
 * effects. Utility nodes have a table of their own, with a line on each,
 * which is left for the author to write.
 */
function addToReadme(text: string, category: string, name: string, notes: string[]): string {
  if (!CATEGORIES.some((known) => known === category) || category === 'Utility') {
    notes.push(`Add ${name} to the README's table of utility nodes by hand.`);
    return text;
  }
  const row = new RegExp(`^\\| ${category} +\\| (.*?) *\\|$`, 'm');
  const found = row.exec(text);
  if (!found) {
    notes.push(`The README's table of effects has no ${category} row.`);
    return text;
  }
  const names = [...(found[1] ?? '').split(', '), name].sort((a, b) => a.localeCompare(b));
  return text.replace(row, `| ${category} | ${names.join(', ')} |`);
}

/**
 * Lay a file out with Prettier and the repository's own settings, so what
 * is written passes the format check, and tables in the docs line up.
 */
async function formatted(file: string, text: string): Promise<string> {
  return format(text, { ...(await resolveConfig(file)), filepath: file });
}

/** Text from a header comment, which may run over several lines, as one line. */
function oneLine(text: string): string {
  return text.replace(/\s+/g, ' ').trim();
}

/** Break text into lines no longer than `width`, at spaces. */
function wrap(text: string, width: number): string[] {
  const lines: string[] = [];
  let line = '';
  for (const word of text.split(' ')) {
    if (line !== '' && line.length + 1 + word.length > width) {
      lines.push(line);
      line = word;
    } else {
      line = line === '' ? word : `${line} ${word}`;
    }
  }
  if (line !== '') {
    lines.push(line);
  }
  return lines;
}

/** Whether a file or folder exists. */
async function exists(target: string): Promise<boolean> {
  try {
    await access(target);
    return true;
  } catch {
    return false;
  }
}

/** Read a request's body as JSON, refusing one larger than `MAX_BODY_BYTES`. */
async function readJson(request: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of request) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk));
    size += buffer.length;
    if (size > MAX_BODY_BYTES) {
      throw new Error('The request is too large.');
    }
    chunks.push(buffer);
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8')) as unknown;
}

/** Answer with a status and a JSON body. */
function reply(response: ServerResponse, status: number, body: object): void {
  response.statusCode = status;
  response.setHeader('Content-Type', 'application/json');
  response.end(JSON.stringify(body));
}
