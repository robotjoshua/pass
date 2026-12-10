import { readFileSync } from 'node:fs';
import { parseEnv } from 'node:util';
import { defineConfig } from 'vite';
import { installableApp } from './vite-app';
import { libraryWriter } from './vite-library';
import { scratchFile } from './vite-scratch';

/**
 * The settings in `.env.local`, which git ignores. They are read from the
 * file alone: Vite's own loader lets the shell's environment win, and an
 * `ANTHROPIC_API_KEY` set there for another tool, such as a local model
 * server, would quietly replace PASS's key.
 */
function readLocalEnv(): NodeJS.Dict<string> {
  try {
    return parseEnv(readFileSync('.env.local', 'utf8'));
  } catch {
    return {};
  }
}

export default defineConfig(({ command }) => {
  // Only the dev server reads the key, and it is never handed to the browser.
  const local = readLocalEnv();
  const apiKey = local.ANTHROPIC_API_KEY ?? '';
  // A key that belongs to a person rather than a workspace has to name the
  // workspace its requests are billed to.
  const workspace = local.ANTHROPIC_WORKSPACE_ID ?? '';
  // Claude is a tool for the author's own machine: it exists only under the
  // dev server, and only when a key has been set. A build leaves it out.
  const assist = command === 'serve' && apiKey !== '';
  // Where the page sends Claude requests, which the dev server passes on with
  // the key added. The path holds a secret made each time the server starts:
  // the proxy spends the author's key, and another website open in the same
  // browser cannot post to a path it cannot know, because the browser will
  // not let it read PASS's pages.
  const claudePath = `/claude-${crypto.randomUUID()}`;
  // Saving an effect writes files into the repository, so it is the dev
  // server's job too, on a secret path of its own for the same reason.
  const libraryPath = assist ? `/library-${crypto.randomUUID()}` : '';

  return {
    define: {
      __PASS_ASSIST__: JSON.stringify(assist),
      __PASS_ASSIST_PATH__: JSON.stringify(assist ? claudePath : ''),
      __PASS_LIBRARY_PATH__: JSON.stringify(libraryPath),
    },
    // The scratch's file needs no key: anything on the author's machine,
    // Claude Code included, can write the scratch through it. A build is an
    // app that installs and works offline.
    plugins: [scratchFile(), installableApp(), ...(assist ? [libraryWriter(libraryPath)] : [])],
    build: {
      target: 'es2022',
      sourcemap: true,
      rolldownOptions: {
        output: {
          codeSplitting: {
            groups: [
              // CodeMirror is more than half of the code and changes only when
              // it is upgraded, so it gets a file of its own that a browser can
              // keep cached across releases of PASS.
              {
                name: 'editor',
                test: /node_modules[\\/](@codemirror|@lezer|@marijn|crelt|style-mod|w3c-keyname)[\\/]/,
              },
            ],
          },
        },
      },
    },
    server: {
      port: 5173,
      proxy: assist
        ? {
            [claudePath]: {
              target: 'https://api.anthropic.com',
              changeOrigin: true,
              rewrite: (path) => path.slice(claudePath.length),
              // Replaces the placeholder key the page's client sends.
              headers: {
                'x-api-key': apiKey,
                ...(workspace === '' ? {} : { 'anthropic-workspace-id': workspace }),
              },
            },
          }
        : undefined,
    },
  };
});
