// Kaffini offline shell (internal lab; all prices/inventory are fictional).
//
// Scope: this worker lives in web/, so it only controls pages under web/
// when the repo root is served over http(s). It never runs from file://
// (registration in index.html is protocol-guarded, and the standalone
// meal-budget-demo.html strips registration entirely at build time).
//
// VERSION RULE: bump VERSION on every change to a precached file. The new
// worker precaches into a fresh cache and activate deletes the old
// kaffini-shell-* caches, so a shell update lands atomically instead of
// mixing a new index.html with stale modules.
const VERSION = 'v2';
const CACHE = 'kaffini-shell-' + VERSION;
const CACHE_PREFIX = 'kaffini-shell-';

// Relative to this script (web/). The src/ modules are outside the worker's
// scope but same-origin, so they can be precached and served to the
// controlled page; keep this list in step with web/app.mjs imports and
// scripts/build-demo.mjs (test/pwa.test.mjs cross-checks both).
const PRECACHE = [
  './index.html',
  './style.css',
  './app.mjs',
  './manifest.webmanifest',
  '../src/engine.mjs',
  '../src/fixtures.mjs',
  '../src/catalog-data.mjs',
  '../src/catalog-adapter.mjs',
  '../src/share-list.mjs',
  '../src/share-plan.mjs',
  '../src/cost-breakdown.mjs',
  '../src/budget-scenarios.mjs',
];

self.addEventListener('install', event => {
  event.waitUntil(
    caches.open(CACHE)
      .then(cache => cache.addAll(PRECACHE))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys
        .filter(key => key.startsWith(CACHE_PREFIX) && key !== CACHE)
        .map(key => caches.delete(key))))
      .then(() => self.clients.claim())
  );
});

function cacheCopy(request, response) {
  if (response && response.ok && response.type === 'basic') {
    const copy = response.clone();
    caches.open(CACHE).then(cache => cache.put(request, copy)).catch(() => {});
  }
  return response;
}

self.addEventListener('fetch', event => {
  const {request} = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  if (request.mode === 'navigate') {
    // Network-first so a fresh index.html is picked up when online;
    // offline, fall back to the precached shell.
    event.respondWith(
      fetch(request)
        .then(response => cacheCopy(request, response))
        .catch(() => caches.match(request, {ignoreSearch: true})
          .then(hit => hit || caches.match('./index.html')))
    );
    return;
  }

  // Static shell assets: cache-first for speed/offline, revalidated in the
  // background so the next load is fresh even if VERSION was not bumped.
  const network = fetch(request).then(response => cacheCopy(request, response));
  event.waitUntil(network.catch(() => {}));
  event.respondWith(
    caches.match(request, {ignoreSearch: true})
      .then(hit => hit || network)
  );
});
