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
// v5: round 7 (9 lanes) precached-file changes + worker hardening.
// ROUND 7 (lane E): this file's store guards/offline fallback and the
// precached manifest formatting changed, so the integrator MUST bump
// VERSION v4 -> v5 at merge (done): Do not ship round 7 on v4 — the browser would
// install this worker into the same cache name and the atomic-update
// guarantee above would be lost. (The bump is the integrator's, once, so
// parallel lanes do not each invent their own version.)
//
// UPDATE FLOW: install precaches, then skipWaiting + clients.claim take
// over immediately; the next navigation gets the new shell. There is no
// in-page "update available" prompt (that listener would live in
// index.html/app.mjs, outside this lane). Immediate takeover is safe for
// an already-open page because the app has no lazy imports or runtime
// fetches: its modules are loaded once, so a new worker cannot mix new
// modules into the old page in memory.
//
// RUNTIME-CACHE RULE: only the exact precached shell paths below, with no
// query string, may ever be written to or served from the cache. Shared,
// exported, downloaded, API, or otherwise non-shell URLs are never
// intercepted and never cached; a shared link to index.html itself is
// served (network-first, precached shell offline) but its query string is
// never stored. src/share-list.mjs / src/share-plan.mjs are shell *code*
// modules the page imports, not shared content.
const VERSION = 'v5';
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

// Runtime-store guards (round 7). A stored copy replaces the precached
// shell entry, so a wrong or hostile 200 must never overwrite a known-good
// file: an SPA-style HTML fallback served for a missing .mjs/.css, a
// response reflected from a custom request header, or a quota-blowing
// body would otherwise poison the offline shell until the next version.
// Every guard fails safe: skipping a store only loses a revalidation
// refresh, it never breaks the response returned to the page.
const MAX_RUNTIME_SHELL_BYTES = 4 * 1024 * 1024; // largest shell file ~72 KB
const SHELL_CONTENT_TYPES = [
  [/\.html$/, ['text/html']],
  [/\.css$/, ['text/css']],
  [/\.mjs$/, ['text/javascript', 'application/javascript',
              'text/ecmascript', 'application/ecmascript']],
  [/\.webmanifest$/, ['application/manifest+json', 'application/json']],
];
// Only plain browser shell requests may refresh the cache. Any custom
// header (a fetch() with x-*, a reflected value, credentials material)
// means the response may be a variant the precache never was.
const SAFE_RUNTIME_REQUEST_HEADERS = new Set([
  'accept', 'accept-encoding', 'accept-language', 'cache-control',
  'if-match', 'if-modified-since', 'if-none-match', 'if-unmodified-since',
  'origin', 'pragma', 'priority', 'referer', 'sec-ch-ua',
  'sec-ch-ua-mobile', 'sec-ch-ua-platform', 'sec-fetch-dest',
  'sec-fetch-mode', 'sec-fetch-site', 'sec-fetch-user',
  'upgrade-insecure-requests', 'user-agent',
]);

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    // cache:'reload' bypasses the HTTP cache so a version bump cannot
    // precache a stale mix. addAll is all-or-nothing: if any shell file
    // fails, install fails, skipWaiting is never reached, and the previous
    // worker keeps serving its complete shell.
    await cache.addAll(PRECACHE.map(entry =>
      new Request(new URL(entry, self.location.href), {cache: 'reload'})));
    // A skipWaiting failure is not an install failure: the precached shell
    // is complete, this worker simply waits for old clients to close,
    // which is the normal update flow.
    try { await self.skipWaiting(); } catch { /* wait for old clients */ }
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
    // Likewise a claim failure must not fail activation after pruning:
    // uncontrolled open pages pick this worker up on their next navigation.
    try { await self.clients.claim(); } catch { /* next navigation */ }
  })());
});

// Offline fallback language: the worker cannot read the app's stored
// language choice (localStorage is page-side), so the navigation's
// Accept-Language is the only honest signal. Arabic (the app default)
// wins ties and every no-signal case; English leads only when the
// browser actually prefers it. Both languages are always present.
function preferredOfflineLang(request) {
  const header = (request && request.headers &&
    request.headers.get('accept-language')) || '';
  const scores = {ar: 0, en: 0};
  for (const entry of header.split(',')) {
    const [tag, ...params] = entry.split(';');
    const primary = tag.trim().toLowerCase().split('-')[0];
    if (primary !== 'ar' && primary !== 'en') continue;
    let quality = 1;
    for (const param of params) {
      const match = param.trim().match(/^q=([0-9]*\.?[0-9]+)$/);
      if (match) quality = Math.min(1, Math.max(0, Number(match[1])));
    }
    scores[primary] = Math.max(scores[primary], quality);
  }
  return scores.en > scores.ar ? 'en' : 'ar';
}

// Existing identity only (web/style.css / index.html theme colours):
// cream/ink/green in light, the app's dark bg/ink/green in dark, and
// system colours under forced-colors. No new palette, no invented mark.
const OFFLINE_STYLE =
  '<style>body{font-family:system-ui,sans-serif;background:#F9F2E3;' +
  'color:#20251D;margin:0;padding:24px;line-height:1.55}' +
  'main{max-width:34rem;margin:auto}h1{font-size:1.5rem;line-height:1.25}' +
  'button{font:inherit;font-weight:700;min-height:48px;padding:12px 20px;' +
  'border:2px solid #324B32;border-radius:8px;background:transparent;' +
  'color:#324B32;cursor:pointer}' +
  'button:focus-visible{outline:3px solid #324B32;outline-offset:3px}' +
  '@media (prefers-color-scheme:dark){body{background:#141A14;' +
  'color:#F5EDDE}button{border-color:#AFC6A0;color:#AFC6A0}' +
  'button:focus-visible{outline-color:#AFC6A0}}' +
  '@media (forced-colors:active){button{border-color:ButtonText;' +
  'color:ButtonText}}</style>';

function offlineResponse(request) {
  // A real document, not bare text: lang/dir/title for assistive tech in
  // the leading language, the other language tagged as itself. The retry
  // button reloads the exact URL (a shared link's query survives); no
  // request data is ever interpolated into this document.
  const headers = {'Content-Type': 'text/html; charset=utf-8',
                   'Cache-Control': 'no-store',
                   'X-Content-Type-Options': 'nosniff'};
  if (preferredOfflineLang(request) === 'en') {
    return new Response(
      '<!doctype html><html lang="en" dir="ltr"><head><meta charset="utf-8">' +
      '<meta name="viewport" content="width=device-width,initial-scale=1">' +
      '<meta name="color-scheme" content="light dark">' +
      '<meta name="theme-color" media="(prefers-color-scheme: light)" content="#F9F2E3">' +
      '<meta name="theme-color" media="(prefers-color-scheme: dark)" content="#141A14">' +
      '<title>Kaffini · Offline</title>' + OFFLINE_STYLE + '</head>' +
      '<body><main><h1>Kaffini is offline and no saved shell is available yet</h1>' +
      '<p>Try again when the connection returns.</p>' +
      '<p lang="ar" dir="rtl">كفّيني مش متاح من غير اتصال دلوقتي، والنسخة ' +
      'المحفوظة مش موجودة على الجهاز ده لسه. جرّب تاني لما الاتصال يرجع.</p>' +
      '<p><button type="button" onclick="location.reload()">Try again · ' +
      '<span lang="ar" dir="rtl">حاول تاني</span></button></p>' +
      '</main></body></html>\n',
      {status: 503, headers});
  }
  return new Response(
    '<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8">' +
    '<meta name="viewport" content="width=device-width,initial-scale=1">' +
    '<meta name="color-scheme" content="light dark">' +
    '<meta name="theme-color" media="(prefers-color-scheme: light)" content="#F9F2E3">' +
    '<meta name="theme-color" media="(prefers-color-scheme: dark)" content="#141A14">' +
    '<title>كفّيني · مش متاح من غير اتصال</title>' + OFFLINE_STYLE + '</head>' +
    '<body><main><h1>كفّيني مش متاح من غير اتصال دلوقتي</h1>' +
    '<p>النسخة المحفوظة مش موجودة على الجهاز ده لسه. جرّب تاني لما الاتصال يرجع.</p>' +
    '<p lang="en" dir="ltr">Kaffini is offline and no saved shell is available yet. ' +
    'Try again when the connection returns.</p>' +
    '<p><button type="button" onclick="location.reload()">حاول تاني · ' +
    '<span lang="en" dir="ltr">Try again</span></button></p>' +
    '</main></body></html>\n',
    {status: 503, headers});
}

function offlineAssetResponse() {
  // A missing shell asset offline is not a document: returning the HTML
  // fallback for a script/style request only adds a MIME error on top of
  // the real failure. Plain bilingual text, explicit 503, never stored.
  return new Response(
    'كفّيني: الملف ده مش محفوظ على الجهاز ومفيش اتصال دلوقتي.\n' +
    'Kaffini: this shell file is not saved on this device and the ' +
    'connection is offline.\n',
    {status: 503,
     headers: {'Content-Type': 'text/plain; charset=utf-8',
               'Cache-Control': 'no-store',
               'X-Content-Type-Options': 'nosniff'}});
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
  // Custom-header requests can produce reflected/personalised variants;
  // only a plain browser shell request may refresh the precached entry.
  if (typeof request.headers.keys !== 'function') return Promise.resolve();
  for (const name of request.headers.keys()) {
    if (!SAFE_RUNTIME_REQUEST_HEADERS.has(name.toLowerCase())) {
      return Promise.resolve();
    }
  }
  const cacheControl = (response.headers.get('cache-control') || '')
    .toLowerCase();
  if (/(^|,)\s*(no-store|no-cache|private)\b/.test(cacheControl) ||
      response.headers.get('set-cookie') ||
      response.headers.get('vary') ||
      /attachment/i.test(response.headers.get('content-disposition') || '')) {
    return Promise.resolve();
  }
  // A present Content-Type must be the type this shell file actually is:
  // an HTML error/fallback page served with 200 for app.mjs or style.css
  // must not overwrite the precached module/stylesheet. A missing type is
  // tolerated (some static hosts omit it; the browser's own MIME checks
  // still govern whether the page can use the response at all).
  const contentType = (response.headers.get('content-type') || '')
    .split(';')[0].trim().toLowerCase();
  if (contentType) {
    const allowed = SHELL_CONTENT_TYPES.find(([pattern]) =>
      pattern.test(keyPath));
    if (!allowed || !allowed[1].includes(contentType)) {
      return Promise.resolve();
    }
  }
  // A declared body far larger than any shell file is not this shell;
  // storing it could evict the real shell under storage quota pressure.
  // Chunked responses declare no length and are left to the guards above.
  const contentLength = response.headers.get('content-length');
  if (contentLength !== null &&
      (!/^\d+$/.test(contentLength.trim()) ||
       Number(contentLength) > MAX_RUNTIME_SHELL_BYTES)) {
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
    // an explicit 503 document if the shell was evicted — never undefined.
    event.respondWith((async () => {
      try {
        const response = await fetch(request);
        await storeShellCopy(request, url, response);
        return response;
      } catch {
        return (await matchShell(INDEX_PATH)) || offlineResponse(request);
      }
    })());
    return;
  }

  // Non-shell subresources and any query-string variant (shared/export/
  // versioned URLs) are never intercepted: no ignoreSearch stale serving,
  // no runtime caching outside the allowlist.
  if (url.search || !SHELL_PATHS.has(url.pathname)) return;

  if (request.cache === 'only-if-cached' ||
      request.cache === 'force-cache') {
    // only-if-cached must never touch the network: a miss is an explicit
    // 503. force-cache takes the cached copy as-is (no revalidation
    // fetch the caller explicitly opted out of); only a miss may use the
    // network, and its copy is stored under the same guards as usual.
    event.respondWith((async () => {
      const hit = await matchShell(url.pathname);
      if (hit) return hit;
      if (request.cache === 'only-if-cached') return offlineAssetResponse();
      try {
        const response = await fetch(request);
        await storeShellCopy(request, url, response);
        return response;
      } catch {
        return offlineAssetResponse();
      }
    })());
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
      (await matchShell(url.pathname)) || offlineAssetResponse()));
    return;
  }
  event.respondWith((async () =>
    (await matchShell(url.pathname)) ||
    network.catch(() => offlineAssetResponse()))());
});
