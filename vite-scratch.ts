import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { NormalizedHotChannelClient, Plugin, WebSocketClient } from 'vite';

/** The folder, at the top of the repository and ignored by git, that holds the scratch's files. */
const FOLDER = '.pass';
/** The scratch shader, which an editor or Claude Code can change while PASS shows it. */
const SHADER_FILE = 'scratch.frag';
/** What the scratch's last compile said, written by PASS for whoever edits the file. */
const ERRORS_FILE = 'scratch-errors.txt';

/** The longest text accepted from the page. A shader is far shorter. */
const MAX_TEXT_LENGTH = 1024 * 1024;

/**
 * A dev-server link between the scratch and a file, so the scratch can be
 * written from outside the browser: by hand in an editor, or by Claude Code.
 *
 * The page sends the scratch, and what its compile said, each time it
 * compiles, and they are written to `.pass/` and sent on to every other open
 * page. When the shader file is changed by anything else, its text is sent
 * to every open page. A page puts what it is sent in the scratch. Messages go over the dev server's own HMR connection,
 * so there is no new endpoint, and a build has none of it.
 */
export function scratchFile(): Plugin {
  return {
    name: 'pass-scratch-file',
    apply: 'serve',
    configureServer(server) {
      const folder = path.join(server.config.root, FOLDER);
      const shaderPath = path.join(folder, SHADER_FILE);
      const errorsPath = path.join(folder, ERRORS_FILE);
      /**
       * The shader as this server last read or wrote it. A change to the file
       * that leaves it as this is the server's own write coming back, and is
       * not sent to the pages.
       */
      let known: string | null = null;

      const readShader = async (): Promise<string | null> => {
        try {
          return await readFile(shaderPath, 'utf8');
        } catch {
          return null;
        }
      };
      const write = async (source: string, errors: string | null): Promise<void> => {
        // Known at once, before waiting on the disk, so a message that
        // arrives meanwhile is checked against the newest text.
        const changed = source !== known;
        known = source;
        await mkdir(folder, { recursive: true });
        if (changed) {
          await writeFile(shaderPath, source);
        }
        if (errors !== null) {
          await writeFile(errorsPath, errors);
        }
      };

      server.watcher.add(shaderPath);
      const onFileChange = (file: string): void => {
        if (path.resolve(file) !== shaderPath) {
          return;
        }
        void readShader().then((source) => {
          if (source !== null && source !== known) {
            known = source;
            server.ws.send('pass:scratch', { source });
          }
        });
      };
      server.watcher.on('add', onFileChange);
      server.watcher.on('change', onFileChange);

      // A page that opens says what its scratch holds. A file that exists is
      // newer, as the page writes it on every compile, so the page is sent
      // the file; with no file yet, the page's scratch becomes the file.
      server.ws.on('pass:scratch-hello', (data: unknown, client: NormalizedHotChannelClient) => {
        const source = readText(data, 'source');
        if (source === null) {
          return;
        }
        void readShader().then((saved) => {
          if (saved === null) {
            void write(source, null);
          } else {
            known = saved;
            client.send('pass:scratch', { source: saved });
          }
        });
      });
      server.ws.on('pass:scratch-write', (data: unknown, client: WebSocketClient) => {
        const source = readText(data, 'source');
        const errors = readText(data, 'errors');
        if (source === null || errors === null) {
          return;
        }
        if (readFlag(data, 'received')) {
          // The page compiled text it was sent. Only its errors are new, and
          // only while that text is still the scratch: an older echo is
          // dropped, or it would undo a newer change made in another window.
          if (source === known) {
            void writeFile(errorsPath, errors);
          }
          return;
        }
        if (source !== known) {
          // A change made in one PASS window reaches every other one.
          for (const other of server.ws.clients) {
            if (other !== client) {
              other.send('pass:scratch', { source });
            }
          }
        }
        void write(source, errors);
      });
    },
  };
}

/** One text field of a message from the page, or null if it is missing or too long. */
function readText(data: unknown, name: string): string | null {
  if (typeof data !== 'object' || data === null) {
    return null;
  }
  const value: unknown = Reflect.get(data, name);
  return typeof value === 'string' && value.length <= MAX_TEXT_LENGTH ? value : null;
}

/** One yes-or-no field of a message from the page: true only if it is there and true. */
function readFlag(data: unknown, name: string): boolean {
  return typeof data === 'object' && data !== null && Reflect.get(data, name) === true;
}
