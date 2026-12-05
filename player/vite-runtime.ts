import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { Plugin } from 'vite';

/** The module the package and the gallery import the runtime from. */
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

/**
 * Serve the runtime as `virtual:pass-runtime`, for the package's build and
 * for the gallery, which plays its pieces with the package's source.
 */
export function passRuntime(): Plugin {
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
