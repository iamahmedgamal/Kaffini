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
// v7: round 8 integrated (precache +6 modules, catalog 40, web changes).
// v11: app-shell bottom navigation (home/plan/shopping/calories/
// recipes screens) in precached index/app/style; VERSION bumps.
// v10: closure-audit web fixes (honest API wording, live-row bounds,
// 48px alternatives target, manifest/index wording).
// v9: integrator union (live API + calories/photo + lane I/D/H/J
// precached-file changes; precache is the union below).
// v8: live API wiring (precache + price-api-core/client + ai-layer;
// cross-origin API calls are never intercepted, see fetch handler).
// v8: calories search/photo screens (precache +5 modules: nutrition,
// nutrition-data, photo-calories, ai-layer, calories-ui).
// v8: lane I product completeness (opt-in planner persistence, print
// scope, offline wording, onboarding/empty/error states in precached
// web files), so VERSION bumps per the rule above.
// v6: round 8 lane H. The precache list and manifest are unchanged, but
// the worker's caching rules changed (install-time precache validation,
// activate/fetch/language guards below), so VERSION bumps per the rule
// above: a v5 cache must never be reused by v6 rules. Pins updated in
// test/pwa.test.mjs (VERSION literal, seeded kaffini-shell-v5 cache).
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
// v10: browser-proof lane — api-status pill radius fix in web/style.css
// (precached file changed, VERSION bumps per the rule above).
// v8: audit lane H — allergy checkboxes completed in web/app.mjs and
// actual-body size guard below; precached files changed, so VERSION bumps.
// v12: approved identity restoration; index/app/style precache changed.
// v13: approved exact logo asset files and manifest.
// v14: 19 exact local photo thumbnails and module.
// v16: studio equipment illustrations and compact guided settings shell.
const VERSION = 'v26';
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
  './brand/mark-inverse-192.png',
  './illustrations/budget.webp',
  './illustrations/kitchen.webp',
  './illustrations/pantry.webp',
  './brand/launcher-192.png',
  './brand/launcher-512.png',
  './brand/launcher-maskable-512.png',
  './photos/meal-koshari.webp',
  './photos/meal-macarona-bechamel.webp',
  './photos/meal-molokhia.webp',
  './photos/meal-lentil-soup.webp',
  './photos/meal-ful.webp',
  './photos/meal-taameya.webp',
  './photos/ingredient-eggs.webp',
  './photos/ingredient-tomato.webp',
  './photos/ingredient-potato.webp',
  './photos/ingredient-rice-dry.webp',
  './photos/ingredient-red-lentils.webp',
  './photos/device-air-fryer.webp',
  './photos/device-pan.webp',
  './photos/device-stove.webp',
  './photos/device-fridge.webp',
  './photos/device-food-thermometer.webp',
  './photos/device-oven.webp',
  './photos/ingredient-bread.webp',
  './photos/ingredient-onion.webp',
  './photos/ingredient-white-cabbage.webp',
  './photos/ingredient-milk.webp',
  './photos/ingredient-bell-pepper.webp',
  './photos/ingredient-black-pepper.webp',
  './photos/meal-hawawshi.webp',
  './photos/ingredient-raw-chicken.webp',
  './photos/meal-lentil-rice.webp',
  './photos/meal-mesaqaa.webp',
  './photos/meal-stuffed-pepper.webp',
  './photos/ingredient-zucchini.webp',
  './photos/meal-cabbage-mahshi.webp',
  './photos/meal-shakshuka.webp',
  './photos/meal-hummus-cucumber.webp',
  './photos/ingredient-pasta-dry.webp',
  './photos/meal-tomato-pasta.webp',
  './photos/ingredient-ground-cumin.webp',
  './photos/ingredient-carrots.webp',
  './photos/ingredient-cucumber.webp',
  './photos/ingredient-lemon.webp',
  './photos/meal-rice-pudding.webp',
  './photos/meal-chicken-molokhia.webp',
  './photos/ingredient-garlic.webp',
  './photos/ingredient-parsley.webp',
  './photos/ingredient-salt.webp',
  '../src/engine.mjs',
  '../src/fixtures.mjs',
  '../src/catalog-data.mjs',
  '../src/cookwala-browse-data.mjs',
  '../src/catalog-adapter.mjs',
  '../src/share-list.mjs',
  '../src/share-plan.mjs',
  '../src/cost-breakdown.mjs',
  '../src/budget-scenarios.mjs',
  '../src/suggest-meal.mjs',
  '../src/recipe-shopping.mjs',
  '../src/recipe-filters.mjs',
  '../src/cheaper-swap.mjs',
  '../src/core-flow.mjs',
  '../src/price-book.mjs',
  '../src/receipt-price-import.mjs',
  '../src/source-average.mjs',
  '../src/price-api-core.mjs',
  '../src/price-api-client.mjs',
  '../src/ai-layer.mjs',
  '../src/nutrition.mjs',
  '../src/nutrition-data.mjs',
  '../src/photo-calories.mjs',
  '../src/calories-ui.mjs',
  '../src/photo-assets.mjs',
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
const MAX_RUNTIME_SHELL_BYTES = 4 * 1024 * 1024; // largest shell file ~143 KB
const SHELL_CONTENT_TYPES = [
  [/\.html$/, ['text/html']],
  [/\.css$/, ['text/css']],
  [/\.mjs$/, ['text/javascript', 'application/javascript',
              'text/ecmascript', 'application/ecmascript']],
  [/\.png$/, ['image/png']],
  [/\.webp$/, ['image/webp']],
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

// Shared response guard for install precaching and runtime refresh: a
// stored copy replaces (runtime) or becomes (install) the offline shell,
// so only a plain same-origin 200 for exactly this shell path, not marked
// private/no-store/no-cache, not a download, not varied, not setting
// cookies or issuing an auth challenge, and not implausibly large may be
// stored. Returns a problem string, or null when storable. Content-Type
// strictness differs by caller (see below), so it is checked there.
function shellResponseProblem(keyPath, response) {
  if (!response || !response.ok || response.status !== 200 ||
      response.type !== 'basic' || response.redirected) {
    return 'not a plain same-origin 200';
  }
  let finalPath;
  try {
    const finalUrl = new URL(response.url);
    if (finalUrl.origin !== self.location.origin || finalUrl.search) {
      return 'final URL is cross-origin or carries a query string';
    }
    finalPath = finalUrl.pathname === SCOPE_PATH
      ? INDEX_PATH : finalUrl.pathname;
  } catch {
    return 'final URL is unparseable';
  }
  if (finalPath !== keyPath) return 'final URL is a different path';
  const cacheControl = (response.headers.get('cache-control') || '')
    .toLowerCase();
  if (/(^|,)\s*(no-store|no-cache|private)\b/.test(cacheControl) ||
      response.headers.get('set-cookie') ||
      response.headers.get('vary') ||
      response.headers.get('www-authenticate') ||
      /attachment/i.test(response.headers.get('content-disposition') || '')) {
    return 'response is private, varied, a download, or sets state';
  }
  // A declared body far larger than any shell file is not this shell;
  // storing it could evict the real shell under storage quota pressure.
  // Chunked responses declare no length and are left to the guards above.
  const contentLength = response.headers.get('content-length');
  if (contentLength !== null &&
      (!/^\d+$/.test(contentLength.trim()) ||
       Number(contentLength) > MAX_RUNTIME_SHELL_BYTES)) {
    return 'declared body size is malformed or implausibly large';
  }
  return null;
}

const responseContentType = response =>
  (response.headers.get('content-type') || '')
    .split(';')[0].trim().toLowerCase();

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    // cache:'reload' bypasses the HTTP cache so a version bump cannot
    // precache a stale mix. Every shell file is fetched and validated
    // BEFORE anything is stored (round 8): cache.addAll alone would
    // happily precache an SPA-style HTML fallback served with 200 for a
    // missing .mjs/.css/.webmanifest, installing a shell that can never
    // boot offline. Any failure rejects install, skipWaiting is never
    // reached, and the previous worker keeps serving its complete shell.
    // Install Content-Type strictness is deliberately narrower than the
    // runtime allowlist: a missing type, or a generic type a static host
    // assigns to .mjs/.webmanifest (e.g. application/octet-stream), is
    // tolerated; only the actual poison -- HTML for a non-HTML shell
    // file, or non-HTML for index.html -- fails the install.
    const fetched = await Promise.all(PRECACHE.map(async entry => {
      const url = new URL(entry, self.location.href);
      const response = await fetch(new Request(url, {cache: 'reload'}));
      const problem = shellResponseProblem(url.pathname, response);
      if (problem) throw new Error(`precache ${entry}: ${problem}`);
      const contentType = responseContentType(response);
      if (contentType && ((/\.html$/.test(url.pathname) &&
            contentType !== 'text/html') ||
          (!/\.html$/.test(url.pathname) && contentType === 'text/html'))) {
        throw new Error(`precache ${entry}: served as ${contentType}`);
      }
      // Actual size, not just declared: a chunked oversized body must
      // fail install (old worker keeps serving) rather than fill quota.
      const copy = response.clone();
      if (typeof copy.arrayBuffer === 'function') {
        const buffer = await copy.arrayBuffer();
        if (buffer.byteLength > MAX_RUNTIME_SHELL_BYTES) {
          throw new Error(`precache ${entry}: implausibly large body`);
        }
        return [url.pathname, new Response(buffer,
          {status: 200, headers: response.headers})];
      }
      return [url.pathname, response];
    }));
    const cache = await caches.open(CACHE);
    // Sequential puts under canonical keys. A put failure mid-way leaves
    // a partial NEW cache and rejects install; it is inert because the
    // still-active old worker only ever matches inside its own CACHE,
    // and the next install attempt overwrites these entries.
    for (const [pathname, response] of fetched) {
      await cache.put(shellKey(pathname), response);
    }
    // A skipWaiting failure is not an install failure: the precached shell
    // is complete, this worker simply waits for old clients to close,
    // which is the normal update flow.
    try { await self.skipWaiting(); } catch { /* wait for old clients */ }
  })());
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    // A caches.keys() failure (storage backend hiccup) must not block
    // activation or the claim below: unpruned old caches are inert for
    // the same reason a stuck deletion is (fetch matches only CACHE).
    let keys = [];
    try { keys = await caches.keys(); } catch { /* prune next update */ }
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
// browser actually prefers it. One language, one line.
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
      // Strict weight grammar (0, 0.xxx, 1, 1.000): a present but
      // malformed q (q=abc, q=1.5, q=) is not a preference signal, so
      // it scores 0 instead of silently defaulting to full weight.
      const trimmed = param.trim();
      if (!/^q=/i.test(trimmed)) continue;
      const match = trimmed.match(/^q=(0(?:\.\d{0,3})?|1(?:\.0{0,3})?)$/i);
      quality = match ? Number(match[1]) : 0;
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
      '<p>Try again when the connection returns. Choices you saved on ' +
      'this device, if you turned saving on, are still here and are ' +
      'never sent anywhere.</p>' +
      '<p lang="ar" dir="rtl">كفّيني مش متاح من غير اتصال دلوقتي، والنسخة ' +
      'المحفوظة مش موجودة على الجهاز ده لسه. جرّب تاني لما الاتصال يرجع. ' +
      'اختياراتك المحفوظة على الجهاز، لو كنت فعّلت الحفظ، لسه موجودة ومش بتتبعت لأي مكان.</p>' +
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
    'Try again when the connection returns. Choices saved on this ' +
    'device, if you turned saving on, are still here and are never ' +
    'sent anywhere.</p>' +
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
    'كفّيني مش متاح من غير اتصال دلوقتي.\n',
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
  if (shellResponseProblem(keyPath, response)) return Promise.resolve();
  if (request.headers.get('authorization')) return Promise.resolve();
  // Custom-header requests can produce reflected/personalised variants;
  // only a plain browser shell request may refresh the precached entry.
  if (typeof request.headers.keys !== 'function') return Promise.resolve();
  for (const name of request.headers.keys()) {
    if (!SAFE_RUNTIME_REQUEST_HEADERS.has(name.toLowerCase())) {
      return Promise.resolve();
    }
  }
  // A present Content-Type must be the type this shell file actually is:
  // an HTML error/fallback page served with 200 for app.mjs or style.css
  // must not overwrite the precached module/stylesheet. A missing type is
  // tolerated (some static hosts omit it; the browser's own MIME checks
  // still govern whether the page can use the response at all).
  const contentType = responseContentType(response);
  if (contentType) {
    const allowed = SHELL_CONTENT_TYPES.find(([pattern]) =>
      pattern.test(keyPath));
    if (!allowed || !allowed[1].includes(contentType)) {
      return Promise.resolve();
    }
  }
  // Declared-length guard above cannot see a chunked body: verify the
  // ACTUAL size before storing, so a huge/hostile 200 cannot evict the
  // real shell under quota pressure (audit lane H).
  const copy = response.clone();
  if (typeof copy.arrayBuffer !== 'function') {
    return caches.open(CACHE)
      .then(cache => cache.put(shellKey(keyPath), copy)).catch(() => {});
  }
  return copy.arrayBuffer()
    .then(buffer => {
      if (buffer.byteLength > MAX_RUNTIME_SHELL_BYTES) return undefined;
      return caches.open(CACHE).then(cache => cache.put(
        shellKey(keyPath),
        new Response(buffer, {status: 200, headers: response.headers})));
    })
    .catch(() => {});
}

self.addEventListener('fetch', event => {
  const {request} = event;
  let url;
  try {
    if (request.method !== 'GET') return;
    url = new URL(request.url);
    if (url.origin !== self.location.origin) return;
    // Range and explicit no-store requests (media, exports, one-off
    // fetches) go straight to the network; the worker neither serves
    // nor stores them.
    if (request.headers.get('range') || request.cache === 'no-store') return;
  } catch {
    // A request the worker cannot even parse is not intercepted: the
    // browser's default network handling decides, never a thrown
    // handler turning a loadable request into a network error.
    return;
  }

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
