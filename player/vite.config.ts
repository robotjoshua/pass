import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { Plugin } from 'vite';
import { defineConfig } from 'vite';

/** The module the package imports the runtime from. */
const RUNTIME_ID = 'virtual:pass-runtime';

/**
 * The runtime PASS's exports carry, which the package plays with too, so the
 * two cannot drift apart. The files are scripts written to be inlined into
 * an exported page, so they are joined into one module here and given the
 * exports the package uses.
 */
const RUNTIME_FILES = [
  'runtime-audio.js',
  'runtime-timeline.js',
  'runtime-player.js',
  'runtime-values.js',
].map((name) => fileURLToPath(new URL(`../src/export/${name}`, import.meta.url)));

function passRuntime(): Plugin {
  const resolved = `\0${RUNTIME_ID}`;
  return {
    name: 'pass-runtime',
    resolveId: (id) => (id === RUNTIME_ID ? resolved : null),
    load(id) {
      if (id !== resolved) {
        return null;
      }
      const parts = RUNTIME_FILES.map((path) => {
        this.addWatchFile(path);
        return readFileSync(path, 'utf8');
      });
      return [...parts, 'export { createPassPlayer, parseValue };'].join('\n');
    },
  };
}

export default defineConfig({
  root: fileURLToPath(new URL('.', import.meta.url)),
  publicDir: false,
  plugins: [passRuntime()],
  build: {
    target: 'es2022',
    outDir: 'dist',
    emptyOutDir: true,
    sourcemap: true,
    // Left readable: a site that uses the package minifies it with the rest
    // of its code, and anyone can read what it sends to the GPU.
    minify: false,
    lib: {
      entry: 'src/pass-player.ts',
      formats: ['es'],
      fileName: 'pass-player',
    },
  },
});
