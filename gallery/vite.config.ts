import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';
import { passRuntime } from '../player/vite-runtime';

/**
 * The gallery: pieces made in PASS, played by the PASS Player. It is built
 * into `site/`, the folder GitHub Pages serves, with the studio beside it in
 * `site/studio/` (see `build:site` in package.json).
 */
export default defineConfig({
  root: fileURLToPath(new URL('.', import.meta.url)),
  plugins: [passRuntime()],
  build: {
    target: 'es2022',
    outDir: '../site',
    emptyOutDir: true,
    sourcemap: true,
  },
  server: {
    port: 5174,
  },
});
