import { createHash } from 'node:crypto';
import { readFile, readdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { Plugin } from 'vite';

/** The service worker's source, filled in and written beside the built page. */
const WORKER_SOURCE = 'src/service-worker.js';
const WORKER_FILE = 'sw.js';
const MANIFEST_FILE = 'manifest.webmanifest';
/** Where the interface's background colour is defined, the colour the app's window opens in. */
const TOKENS_FILE = 'src/styles/tokens.css';

/** The icons in `public/`, drawn from `favicon.svg`. */
const ICONS = [
  { src: 'icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
  { src: 'icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
  { src: 'icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
] as const;
/** The full-bleed icon iOS uses for a page added to the Home Screen. */
const APPLE_ICON = 'apple-touch-icon.png';

/**
 * Make a build of the studio an app that installs and opens without a
 * network. After the build it writes `manifest.webmanifest`, which names the
 * app, its icons and its colours, and `sw.js`, the service worker from
 * `src/service-worker.js` with the list of every built file and a hash of
 * them filled in. It adds the manifest, the icon for iOS, the theme colour
 * (from the tokens, so it has one source) and the worker's registration to
 * the built page. The dev server is left as it is: a worker
 * there would serve stale files while the code is being changed.
 */
export function installableApp(): Plugin {
  let outDir = '';
  let base = '/';
  let description = '';
  let background = '';

  return {
    name: 'pass-installable-app',
    apply: 'build',
    configResolved(config) {
      outDir = path.resolve(config.root, config.build.outDir);
      base = config.base;
    },
    async transformIndexHtml(html) {
      // The page's own description is the app's, so the two cannot disagree.
      const match = /<meta\s+name="description"\s+content="([^"]*)"/.exec(html);
      if (!match?.[1]) {
        throw new Error('index.html has no description for the app manifest.');
      }
      description = match[1];
      background = await readBackground();
      return [
        { tag: 'meta', attrs: { name: 'theme-color', content: background } },
        { tag: 'link', attrs: { rel: 'manifest', href: `${base}${MANIFEST_FILE}` } },
        { tag: 'link', attrs: { rel: 'apple-touch-icon', href: `${base}${APPLE_ICON}` } },
        {
          tag: 'script',
          // PASS works the same without the worker, only not offline, so a
          // browser that refuses it is left to carry on.
          children: `if ('serviceWorker' in navigator) navigator.serviceWorker.register('${base}${WORKER_FILE}').catch(() => {});`,
          injectTo: 'body',
        },
      ];
    },
    async closeBundle() {
      const manifest = {
        name: 'PASS',
        short_name: 'PASS',
        description,
        id: './',
        start_url: './',
        scope: './',
        display: 'standalone',
        background_color: background,
        theme_color: background,
        icons: ICONS,
      };
      await writeFile(path.join(outDir, MANIFEST_FILE), `${JSON.stringify(manifest, null, 2)}\n`);

      // Every file the app is made of, after the manifest so it is one of
      // them. Source maps are for debugging and are left to the network.
      const files = (await listFiles(outDir)).filter(
        (file) => !file.endsWith('.map') && file !== WORKER_FILE,
      );
      // The version covers the worker's own code too, so a change to how
      // files are served also starts a fresh cache.
      const source = await readFile(WORKER_SOURCE, 'utf8');
      const hash = createHash('sha256').update(source);
      for (const file of files) {
        hash.update(file);
        hash.update(await readFile(path.join(outDir, file)));
      }
      const version = hash.digest('hex').slice(0, 16);
      // The page is cached under the studio's address, which is how every
      // visit asks for it.
      const urls = files.map((file) => (file === 'index.html' ? './' : file));

      await writeFile(
        path.join(outDir, WORKER_FILE),
        source
          .replace('__PASS_VERSION__', JSON.stringify(version))
          .replace('__PASS_FILES__', JSON.stringify(urls)),
      );
    },
  };
}

/** Read the interface's background colour from the design tokens. */
async function readBackground(): Promise<string> {
  const tokens = await readFile(TOKENS_FILE, 'utf8');
  const match = /--color-bg:\s*(#[0-9a-fA-F]{3,8})\s*;/.exec(tokens);
  if (!match?.[1]) {
    throw new Error(`${TOKENS_FILE} has no --color-bg for the app's window.`);
  }
  return match[1];
}

/** Every file under a folder, as paths relative to it with forward slashes, sorted. */
async function listFiles(folder: string): Promise<string[]> {
  const entries = await readdir(folder, { recursive: true, withFileTypes: true });
  return entries
    .filter((entry) => entry.isFile())
    .map((entry) => path.relative(folder, path.join(entry.parentPath, entry.name)))
    .map((file) => file.split(path.sep).join('/'))
    .sort();
}
