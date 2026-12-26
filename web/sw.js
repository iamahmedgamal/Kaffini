// Kaffini offline shell (internal lab; all prices/inventory are fictional).
//
// Scope: this worker lives in web/, so it only controls pages under web/
// when the repo root is served over http(s). It never runs from file://
// (registration in index.html is protocol-guarded, and the standalone
// meal-budget-demo.html strips registration entirely at build time).
//
// VERSION RULE: bump VERSION on every change to a precached file or to this
// worker's caching rules. The new worker precaches into a fresh cache and
// activate deletes the old kaffini-shell-* caches, so a shell update lands
// atomically instead of mixing a new index.html with stale modules.
// v3 also purges anything v2 runtime-cached outside the shell allowlist.
// v4: CSV download buttons wired into web/app.mjs (round 6 lane A).
//
// RUNTIME-CACHE RULE: only the exact precached shell paths below, with no
// query string, may ever be written to or served from the cache. Shared,
// exported, downloaded, API, or otherwise non-shell URLs are never
// intercepted and never cached; a shared link to index.html itself is
// served (network-first, precached shell offline) but its query string is
// never stored. src/share-list.mjs / src/share-plan.mjs are shell *code*
// modules the page imports, not shared content.
const VERSION = 'v4';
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

const INDEX_PATH = new URL('./index.html', self.location.href).pathname;
const SCOPE_PATH = new URL('./', self.location.href).pathname;
const SHELL_PATHS = new Set(
  PRECACHE.map(entry => new URL(entry, self.location.href).pathname));

// Cache keys are canonical origin+pathname: no query, no fragment, so a
// shared/export parameter can never become part of a stored entry.
const shellKey = pathname => self.location.origin + pathname;

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    // cache:'reload' bypasses the HTTP cache so a version bump cannot
    // precache a stale mix. addAll is all-or-nothing: if any shell file
    // fails, install fails, skipWaiting is never reached, and the previous
    // worker keeps serving its complete shell.
    await cache.addAll(PRECACHE.map(entry =>
      new Request(new URL(entry, self.location.href), {cache: 'reload'})));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    // Prune only our own old caches, never another app's on this origin.
    // allSettled: one stuck deletion must not block activation forever;
    // a leftover old cache is inert because fetch only ever matches
    // inside the current CACHE, never a global cache match.
    await Promise.allSettled(keys
      .filter(key => key.startsWith(CACHE_PREFIX) && key !== CACHE)
      .map(key => caches.delete(key)));
    await self.clients.claim();
  })());
});

function offlineResponse() {
  // A real document, not bare text: Arabic-first lang/dir/title for
  // assistive tech, with the English line tagged as English LTR.
  // (VERSION bump is the integrator's, with the precached-file changes.)
  return new Response(
    '<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8">' +
    '<meta name="viewport" content="width=device-width,initial-scale=1">' +
    '<meta name="color-scheme" content="light dark">' +
    '<title>كفّيني · مش متاح من غير اتصال</title></head>' +
    '<body style="font-family:system-ui,sans-serif;background:#F9F2E3;color:#20251D;padding:24px">' +
    '<h1>كفّيني مش متاح من غير اتصال دلوقتي</h1>' +
    '<p>النسخة المحفوظة مش موجودة على الجهاز ده لسه. جرّب تاني لما الاتصال يرجع.</p>' +
    '<p lang="en" dir="ltr">Kaffini is offline and no saved shell is available yet. ' +
    'Try again when the connection returns.</p></body></html>\n',
    {status: 503,
     headers: {'Content-Type': 'text/html; charset=utf-8',
               'Cache-Control': 'no-store'}});
}

async function matchShell(pathname) {
  try {
    const cache = await caches.open(CACHE);
    return await cache.match(shellKey(pathname));
  } catch {
    return undefined;
  }
}

// Store a runtime copy only for an allowlisted shell path fetched without
// a query string, and only for a plain same-origin 200 that the server did
// not mark private/no-store/no-cache, attach as a download, vary, or set
// cookies on. Anything else (shared/export/API/redirect/error) is returned
// to the page untouched and never written to the cache.
function storeShellCopy(request, url, response) {
  const keyPath = url.pathname === SCOPE_PATH ? INDEX_PATH : url.pathname;
  if (url.search || !SHELL_PATHS.has(keyPath)) return Promise.resolve();
  if (!response || !response.ok || response.status !== 200 ||
      response.type !== 'basic' || response.redirected) {
    return Promise.resolve();
  }
  let finalPath;
  try {
    const finalUrl = new URL(response.url);
    if (finalUrl.origin !== self.location.origin || finalUrl.search) {
      return Promise.resolve();
    }
    finalPath = finalUrl.pathname === SCOPE_PATH
      ? INDEX_PATH : finalUrl.pathname;
  } catch {
    return Promise.resolve();
  }
  if (finalPath !== keyPath) return Promise.resolve();
  if (request.headers.get('authorization')) return Promise.resolve();
  const cacheControl = (response.headers.get('cache-control') || '')
    .toLowerCase();
  if (/(^|,)\s*(no-store|no-cache|private)\b/.test(cacheControl) ||
      response.headers.get('set-cookie') ||
      response.headers.get('vary') ||
      /attachment/i.test(response.headers.get('content-disposition') || '')) {
    return Promise.resolve();
  }
  const copy = response.clone();
  return caches.open(CACHE)
    .then(cache => cache.put(shellKey(keyPath), copy))
    .catch(() => {});
}

self.addEventListener('fetch', event => {
  const {request} = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  // Range and explicit no-store requests (media, exports, one-off fetches)
  // go straight to the network; the worker neither serves nor stores them.
  if (request.headers.get('range') || request.cache === 'no-store') return;

  if (request.mode === 'navigate') {
    // Only the shell page itself is handled. Navigations to any other
    // path (shared/export/other pages) are left completely untouched, so
    // the offline shell can never mask them.
    if (url.pathname !== INDEX_PATH && url.pathname !== SCOPE_PATH) return;
    // Network-first so a fresh index.html is picked up when online; an
    // online error status is returned as-is (not masked, not cached).
    // Offline, fall back to the precached shell in the current cache, or
    // an explicit 503 if the shell was evicted — never undefined.
    event.respondWith((async () => {
      try {
        const response = await fetch(request);
        await storeShellCopy(request, url, response);
        return response;
      } catch {
        return (await matchShell(INDEX_PATH)) || offlineResponse();
      }
    })());
    return;
  }

  // Non-shell subresources and any query-string variant (shared/export/
  // versioned URLs) are never intercepted: no ignoreSearch stale serving,
  // no runtime caching outside the allowlist.
  if (url.search || !SHELL_PATHS.has(url.pathname)) return;

  if (request.cache === 'only-if-cached') {
    event.respondWith(matchShell(url.pathname)
      .then(hit => hit || offlineResponse()));
    return;
  }

  // Static shell assets: cache-first for speed/offline, revalidated in the
  // background so the next load is fresh even if VERSION was not bumped.
  // An explicit reload/no-cache request goes network-first instead.
  const network = fetch(request).then(async response => {
    await storeShellCopy(request, url, response);
    return response;
  });
  event.waitUntil(network.catch(() => {}));
  if (request.cache === 'reload' || request.cache === 'no-cache') {
    event.respondWith(network.catch(async () =>
      (await matchShell(url.pathname)) || offlineResponse()));
    return;
  }
  event.respondWith((async () =>
    (await matchShell(url.pathname)) ||
    network.catch(() => offlineResponse()))());
});
