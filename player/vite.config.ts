import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';
import { passRuntime } from './vite-runtime';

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
