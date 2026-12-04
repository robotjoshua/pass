import { defineConfig, loadEnv } from 'vite';
import { libraryWriter } from './vite-library';

export default defineConfig(({ command, mode }) => {
  // The key lives in `.env.local`, which git ignores. Only the dev server
  // reads it, and it is never handed to the browser.
  const apiKey = loadEnv(mode, '.', 'ANTHROPIC_').ANTHROPIC_API_KEY ?? '';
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
    plugins: assist ? [libraryWriter(libraryPath)] : [],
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
              headers: { 'x-api-key': apiKey },
            },
          }
        : undefined,
    },
  };
});
