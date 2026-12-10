// PASS's service worker, which makes the built studio an app that installs
// and opens without a network.
//
// On install it copies every file of this version of PASS into a cache of
// its own, and from then on serves those copies first, so each launch shows
// one whole version. When a new version is published, the browser installs
// its worker in the background, and that version takes over the next time
// PASS is opened. A session that is running never mixes two versions.
//
// The build (`vite-app.ts`) fills in the placeholders and writes the result
// as `sw.js` beside `index.html`. The dev server has no worker.

/** A hash of every built file, which changes whenever any of them does. */
const VERSION = __PASS_VERSION__;
/** Every built file, relative to this worker, with './' for the page. */
const FILES = __PASS_FILES__;

/**
 * The cache this version fills. Other sites on the same origin, such as
 * other projects on one GitHub Pages account, share the browser's caches, so
 * PASS's carry a prefix and only those are ever removed.
 */
const PREFIX = 'pass-studio-';
const CACHE = PREFIX + VERSION;

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE).then((cache) =>
      // `reload` skips the browser's HTTP cache, which could still hold an
      // older index.html or sample beside the new version's files.
      cache.addAll(FILES.map((file) => new Request(file, { cache: 'reload' }))),
    ),
  );
});

self.addEventListener('activate', (event) => {
  // Remove the caches of the versions before this one.
  event.waitUntil(
    caches
      .keys()
      .then((names) =>
        Promise.all(
          names
            .filter((name) => name.startsWith(PREFIX) && name !== CACHE)
            .map((name) => caches.delete(name)),
        ),
      ),
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  // Only PASS's own files are served from the cache. Anything else, such as
  // a picture from another site, goes to the network as it would without a
  // worker.
  if (request.method !== 'GET' || new URL(request.url).origin !== self.location.origin) {
    return;
  }
  // Every page of the studio is index.html, including the gallery's
  // `?stack=` links, so a page is looked up by the studio's address alone.
  const key = request.mode === 'navigate' ? self.registration.scope : request;
  event.respondWith(
    caches
      .open(CACHE)
      // Scripts are asked for with an Origin header the copies were not, and
      // a server that answers `Vary: Origin` would make them miss. There is
      // one copy of each file, so the headers do not matter.
      .then((cache) => cache.match(key, { ignoreVary: true }))
      .then((copy) => copy ?? fetch(request)),
  );
});
