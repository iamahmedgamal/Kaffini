// PWA/offline invariants (round 4 lane E; round 5 lane F hardening).
// Static checks plus a mocked-lifecycle simulation only: no browser exists
// on this VM, so nothing here proves install prompts, a real offline
// reload, or the browser's install/activate/update timing — it proves the
// manifest/worker/registration are coherent, precache exactly the shell the
// page loads, cannot leak into the standalone single-file demo, and that
// the worker's own logic (run against fake CacheStorage/fetch) versions,
// prunes, falls back, and never caches shared/export content.
import test from 'node:test';
import assert from 'node:assert/strict';
import {existsSync, readFileSync} from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import vm from 'node:vm';

const root = fileURLToPath(new URL('..', import.meta.url));
const read = rel => readFileSync(path.join(root, rel), 'utf8');
const html = read('web/index.html');
const sw = read('web/sw.js');
const buildDemo = read('scripts/build-demo.mjs');
const manifest = JSON.parse(read('web/manifest.webmanifest'));

// Parse the PRECACHE list itself, not every relative string in the file.
const precacheBlock = sw.match(/const PRECACHE = \[([\s\S]*?)\];/)[1];
const precache = [...precacheBlock.matchAll(/'([^']+)'/g)].map(m => m[1]);

test('manifest keeps the internal/fictional labelling and brand colours', () => {
  assert.match(manifest.name, /كفّيني/);
  assert.match(manifest.name + manifest.description, /خيالي/);
  assert.match(manifest.description, /fictional/i);
  assert.equal(manifest.lang, 'ar');
  assert.equal(manifest.dir, 'rtl');
  assert.equal(manifest.display, 'standalone');
  assert.equal(manifest.start_url, './index.html');
  assert.equal(manifest.scope, './');
  // Colours come from the existing identity in web/style.css, not new ones.
  const css = read('web/style.css');
  assert.equal(manifest.theme_color, css.match(/--green:(#[0-9A-Fa-f]{6})/)[1]);
  assert.equal(manifest.background_color, css.match(/--cream:(#[0-9A-Fa-f]{6})/)[1]);
});

test('exact approved launcher icons are declared without external loads', () => {
  // Chrome installability wants 192px+512px icons; Kaffini has no logo yet
  // and this lane must not invent one, so install prompts are NOT expected
  // until Ahmed supplies/approves an icon. Offline shell still works.
  assert.deepEqual(manifest.icons, [{"src": "./brand/launcher-192.png", "sizes": "192x192", "type": "image/png"}, {"src": "./brand/launcher-512.png", "sizes": "512x512", "type": "image/png"}, {"src": "./brand/launcher-maskable-512.png", "sizes": "512x512", "type": "image/png", "purpose": "maskable"}]);
  assert.doesNotMatch(JSON.stringify(manifest), /https?:\/\//);
});

test('manifest declares no share/export/file surface and stays in scope', () => {
  // Exact key allowlist: a future share_target/shortcuts/file_handlers/
  // protocol_handlers addition must be a deliberate, reviewed change, not
  // a silent new way for shared/exported content to enter the PWA.
  assert.deepEqual(Object.keys(manifest).sort(), [
    'background_color', 'description', 'dir', 'display', 'icons', 'id',
    'lang', 'name', 'scope', 'short_name', 'start_url', 'theme_color',
  ]);
  const base = 'https://kaffini.invalid/web/manifest.webmanifest';
  const scope = new URL(manifest.scope, base).pathname;
  for (const field of ['id', 'start_url']) {
    assert.ok(new URL(manifest[field], base).pathname.startsWith(scope),
      `${field} inside scope`);
    assert.doesNotMatch(manifest[field], /[?#]/,
      `${field} carries no shared/export parameters`);
  }
});

test('index.html links the manifest and registers the worker only over http(s)', () => {
  assert.ok(html.includes('<link rel="manifest" href="./manifest.webmanifest">'));
  assert.ok(html.includes('<meta name="theme-color" media="(prefers-color-scheme: light)" content="#F9F2E3">'));assert.ok(html.includes('<meta name="theme-color" media="(prefers-color-scheme: dark)" content="#141A14">'));
  const registration = html.match(/<script id="kaffini-sw-register">([\s\S]*?)<\/script>/);
  assert.ok(registration, 'registration script present');
  new vm.Script(registration[1]); // syntax only, never executed
  assert.match(registration[1], /'serviceWorker' in navigator/);
  assert.match(registration[1], /\/\^https\?:\$\/\.test\(location\.protocol\)/,
    'file:// must never register');
  assert.match(registration[1], /register\('\.\/sw\.js'/);
  assert.match(registration[1], /updateViaCache:'none'/,
    'worker script itself must not be served stale from HTTP cache');
  assert.match(registration[1], /\.catch\(/,
    'a failed registration must not break the page');
});

test('service worker is syntactically valid and version-caches the shell', () => {
  new vm.Script(sw); // syntax only here; behaviour is simulated below
  // v3 (round 5): purges anything v2 runtime-cached outside the allowlist.
  // v4 (round 6 lane A): CSV download buttons changed precached web/app.mjs.
  // v6 (round 8 lane H): install-time precache validation + worker guards;
  // precache list/manifest unchanged, caching rules changed, so bumped.
  assert.match(sw, /const VERSION = 'v25';/);
  assert.match(sw, /'kaffini-shell-' \+ VERSION/);
  assert.match(sw, /Promise\.all\(PRECACHE\.map\(/,
    'install fetches and validates every shell file before storing any');
  assert.match(sw, /cache: 'reload'/,
    'precache bypasses HTTP cache so versions cannot mix stale files');
  // Activate prunes only our own old caches, never another app's on the origin.
  assert.match(sw, /key\.startsWith\(CACHE_PREFIX\) && key !== CACHE/);
  assert.match(sw, /Promise\.allSettled\(/,
    'one stuck cache deletion must not block activation');
  assert.match(sw, /request\.method !== 'GET'/);
  assert.match(sw, /url\.origin !== self\.location\.origin/);
  assert.match(sw, /request\.mode === 'navigate'/);
  assert.doesNotMatch(sw, /https?:\/\//, 'no external/network dependency');
});

test('worker lifecycle ordering: precache before skipWaiting, prune before claim', () => {
  const at = needle => {
    const i = sw.indexOf(needle);
    assert.ok(i >= 0, `present: ${needle}`);
    return i;
  };
  assert.ok(at('cache.put(shellKey(pathname), response)') < at('self.skipWaiting()'),
    'a failed precache must never activate a partial shell');
  assert.ok(at('caches.delete(key)') < at('self.clients.claim()'),
    'old caches are pruned before the new worker takes control');
});

test('runtime caching is allowlist-only: no shared/export/query entries', () => {
  const code = sw.replace(/^\s*\/\/.*$/gm, ''); // parse code, not comments
  assert.doesNotMatch(code, /caches\.match\(/,
    'global match could serve a stale/other cache; match current CACHE only');
  assert.doesNotMatch(code, /ignoreSearch/,
    'query variants must never be served a stale shell entry');
  assert.doesNotMatch(code, /cache\.put\(request/,
    'cache keys are canonical origin+pathname, never the raw request');
  assert.match(sw, /SHELL_PATHS\.has\(/);
  assert.match(sw, /url\.search/, 'query-string requests are not cached');
  assert.match(sw, /response\.status !== 200/);
  assert.match(sw, /response\.redirected/);
  assert.match(sw, /no-store\|no-cache\|private/);
  assert.match(sw, /set-cookie/);
  assert.match(sw, /content-disposition/);
  assert.match(sw, /request\.headers\.get\('range'\)/);
  assert.match(sw, /request\.cache === 'no-store'/);
  assert.match(sw, /status: 503/, 'explicit offline fallback, never undefined');
});

test('precache covers every module the page and the demo bundle load', () => {
  assert.equal(new Set(precache).size, precache.length, 'no duplicates');
  assert.ok(precache.length >= 11);
  for (const entry of precache) {
    // Shell code/assets only: no query/fragment, no data/export files, and
    // not the worker script itself. (share-list/share-plan are imported
    // code modules, not shared content.)
    assert.match(entry,
      /^(\.\/(index\.html|style\.css|app\.mjs|manifest\.webmanifest|brand\/(?:mark-inverse-192|launcher-192|launcher-512|launcher-maskable-512)\.png|photos\/[a-z0-9-]+\.webp|illustrations\/(?:budget|kitchen|pantry)\.webp)|\.\.\/src\/[a-z-]+\.mjs)$/,
      `shell-only precache entry: ${entry}`);
    const onDisk = path.normalize(path.join(root, 'web', entry));
    assert.ok(existsSync(onDisk), `precached file exists: ${entry}`);
  }
  for (const shell of ['./index.html', './style.css', './app.mjs', './manifest.webmanifest']) {
    assert.ok(precache.includes(shell), `precache includes ${shell}`);
  }
  // Every import in web/app.mjs (../src/*.mjs) must be precached, or the
  // offline page would load its HTML and then fail on a missing module.
  const imports = [...read('web/app.mjs').matchAll(/from '(\.\.\/src\/[^']+)'/g)].map(m => m[1]);
  assert.ok(imports.length >= 7);
  for (const imported of imports) {
    assert.ok(precache.includes(imported), `precache includes imported ${imported}`);
  }
  // And the standalone bundle's module list must not drift from precache.
  const bundled = [...buildDemo.matchAll(/'(src\/[^']+|web\/app\.mjs)'/g)].map(m => m[1]);
  assert.ok(bundled.length >= 8);
  for (const mod of bundled) {
    const asPrecache = mod.startsWith('src/') ? '../' + mod : './app.mjs';
    assert.ok(precache.includes(asPrecache), `precache includes bundled ${mod}`);
  }
});

test('standalone demo build strips manifest and registration', () => {
  assert.ok(buildDemo.includes(
    ".replace('<link rel=\"manifest\" href=\"./manifest.webmanifest\">','')"));
  assert.match(buildDemo, /kaffini-sw-register/);
  assert.match(buildDemo, /standalone\.includes\('manifest\.webmanifest'\)/);
  assert.match(buildDemo, /standalone\.includes\('serviceWorker\.register'\)/);
});

// --- Mocked lifecycle simulation -------------------------------------------
// Executes web/sw.js in a vm against fake CacheStorage/fetch. This proves
// the worker's logic branches; it does NOT prove browser install/activate
// timing, storage eviction, or a real offline reload.

const ORIGIN = 'https://kaffini.invalid';
const INDEX = ORIGIN + '/web/index.html';

function fakeResponse(url, {status = 200, headers = {}, ...rest} = {}) {
  return {
    url, status, ok: status >= 200 && status < 300,
    type: 'basic', redirected: false,
    headers: new Headers(headers), body: 'body:' + url, ...rest,
    clone() { return fakeResponse(url, {status, headers, ...rest}); },
  };
}

function loadWorker({fetchImpl, seed = {}, failDelete = null} = {}) {
  const stores = new Map(Object.entries(seed).map(([name, entries]) =>
    [name, new Map(Object.entries(entries))]));
  const calls = {fetch: [], put: [], deleted: [],
                 skipWaiting: 0, claim: 0, globalMatch: 0};
  const cacheFor = name => {
    if (!stores.has(name)) stores.set(name, new Map());
    const store = stores.get(name);
    return {
      async put(key, response) { calls.put.push(key); store.set(key, response); },
      async match(key) { return store.get(key); },
    };
  };
  const caches = {
    open: async name => cacheFor(name),
    keys: async () => [...stores.keys()],
    delete: async name => {
      calls.deleted.push(name);
      if (name === failDelete) throw new Error('delete stuck');
      return stores.delete(name);
    },
    match: async () => { calls.globalMatch++; return fakeResponse('poison'); },
  };
  const handlers = {};
  const self = {
    location: {origin: ORIGIN, href: ORIGIN + '/web/sw.js'},
    addEventListener: (type, fn) => { handlers[type] = fn; },
    skipWaiting: async () => { calls.skipWaiting++; },
    clients: {claim: async () => { calls.claim++; }},
  };
  const fetchMock = async request => {
    calls.fetch.push(request.url ?? request);
    return fetchImpl(request);
  };
  vm.runInNewContext(sw, {self, caches, fetch: fetchMock,
                          Request, Response, Headers, URL, console});
  const lifecycle = type => {
    const event = {waitUntil(p) { this.promise = p; }};
    handlers[type](event);
    return event.promise;
  };
  const fetchEvent = (url, opts = {}) => {
    const request = {method: 'GET', mode: 'cors', cache: 'default',
                     headers: new Headers(), ...opts, url};
    const event = {request, waited: [], response: null,
      waitUntil(p) { this.waited.push(p); },
      respondWith(p) { this.response = p; }};
    handlers.fetch(event);
    return event;
  };
  return {calls, stores, lifecycle, fetchEvent};
}

const shellSeed = () => ({
  'kaffini-shell-v25': {[INDEX]: fakeResponse(INDEX),
                       [ORIGIN + '/web/app.mjs']:
                         fakeResponse(ORIGIN + '/web/app.mjs')},
});

test('simulated install precaches the shell cache-bypassing, then skips waiting', async () => {
  const fetched = [];
  const w = loadWorker({fetchImpl: async req => {
    fetched.push(req);
    return fakeResponse(req.url);
  }});
  await w.lifecycle('install');
  assert.deepEqual(fetched.map(r => new URL(r.url).pathname).sort(),
    precache.map(e => new URL(e, ORIGIN + '/web/sw.js').pathname).sort());
  assert.ok(fetched.every(r => r.cache === 'reload'),
    'precache bypasses HTTP cache so versions cannot mix stale files');
  assert.deepEqual([...w.calls.put].sort(),
    precache.map(e => new URL(e, ORIGIN + '/web/sw.js').href).sort(),
    'every validated shell file stored under its canonical key');
  assert.equal(w.calls.skipWaiting, 1);
});

test('simulated install failure never skips waiting (old shell stays)', async () => {
  const w = loadWorker({
    fetchImpl: async () => { throw new Error('precache failed'); }});
  await assert.rejects(w.lifecycle('install'), /precache failed/);
  assert.deepEqual(w.calls.put, [], 'nothing stored when a fetch fails');
  assert.equal(w.calls.skipWaiting, 0);
});

test('simulated activate prunes only old kaffini caches, then claims', async () => {
  const w = loadWorker({
    fetchImpl: async () => { throw new Error('unused'); },
    seed: {'kaffini-shell-v1': {}, 'kaffini-shell-v2': {},
           'kaffini-shell-v3': {}, 'kaffini-shell-v4': {}, 'kaffini-shell-v5': {},
           'kaffini-shell-v6': {}, 'kaffini-shell-v7': {}, 'kaffini-shell-v8': {},

           'kaffini-shell-v9': {}, 'kaffini-shell-v10': {}, 'kaffini-shell-v11': {}, 'kaffini-shell-v12': {}, 'kaffini-shell-v13': {}, 'kaffini-shell-v14': {}, 'kaffini-shell-v15': {}, 'kaffini-shell-v16': {}, 'kaffini-shell-v17': {}, 'kaffini-shell-v18': {}, 'kaffini-shell-v19': {}, 'kaffini-shell-v20': {}, 'kaffini-shell-v21': {}, 'kaffini-shell-v22': {}, 'kaffini-shell-v23': {}, 'kaffini-shell-v24': {}, 'kaffini-shell-v25': {}, 'other-app-cache': {}},

    failDelete: 'kaffini-shell-v1',
  });
  await w.lifecycle('activate'); // stuck v1 deletion must not block claim
  assert.deepEqual(w.calls.deleted.sort(),
    ['kaffini-shell-v1', 'kaffini-shell-v10', 'kaffini-shell-v11', 'kaffini-shell-v12', 'kaffini-shell-v13', 'kaffini-shell-v14', 'kaffini-shell-v15', 'kaffini-shell-v16', 'kaffini-shell-v17', 'kaffini-shell-v18', 'kaffini-shell-v19', 'kaffini-shell-v2', 'kaffini-shell-v20', 'kaffini-shell-v21', 'kaffini-shell-v22', 'kaffini-shell-v23', 'kaffini-shell-v24',
     'kaffini-shell-v3', 'kaffini-shell-v4', 'kaffini-shell-v5',
     'kaffini-shell-v6', 'kaffini-shell-v7', 'kaffini-shell-v8',
     'kaffini-shell-v9']);
  assert.ok(w.stores.has('kaffini-shell-v25'), 'current cache kept');

  assert.ok(w.stores.has('other-app-cache'), "another app's cache kept");
  assert.equal(w.calls.claim, 1);
});

test('simulated navigation: shared query served, never cached; offline shell fallback', async () => {
  const online = loadWorker({
    fetchImpl: async req => fakeResponse(req.url), seed: shellSeed()});
  const shared = online.fetchEvent(INDEX + '?shared=secret-plan',
                                   {mode: 'navigate'});
  assert.equal((await shared.response).url, INDEX + '?shared=secret-plan');
  assert.deepEqual(online.calls.put, [], 'shared query never stored');

  const fresh = online.fetchEvent(INDEX, {mode: 'navigate'});
  await fresh.response;
  assert.deepEqual(online.calls.put, [INDEX],
    'plain shell navigation refreshes the canonical entry only');

  const offline = loadWorker({
    fetchImpl: async () => { throw new Error('offline'); },
    seed: {...shellSeed(),
           'kaffini-shell-v3': {[INDEX]: fakeResponse('stale-v3')}}});
  const nav = offline.fetchEvent(INDEX + '?shared=secret-plan',
                                 {mode: 'navigate'});
  assert.equal((await nav.response).url, INDEX,
    'offline shared link gets the current precached shell');
  assert.equal(offline.calls.globalMatch, 0,
    'stale v3/global cache is never consulted');

  const evicted = loadWorker({
    fetchImpl: async () => { throw new Error('offline'); }, seed: {}});
  const gone = evicted.fetchEvent(INDEX, {mode: 'navigate'});
  const fallback = await gone.response;
  assert.equal(fallback.status, 503);
  assert.equal(fallback.headers.get('cache-control'), 'no-store');
  assert.match(await fallback.text(), /مش متاح من غير اتصال/);
});

test('simulated navigation: online error is returned as-is, not masked or cached', async () => {
  const w = loadWorker({
    fetchImpl: async req => fakeResponse(req.url, {status: 500}),
    seed: shellSeed()});
  const nav = w.fetchEvent(INDEX, {mode: 'navigate'});
  assert.equal((await nav.response).status, 500);
  assert.deepEqual(w.calls.put, []);
});

test('simulated fetch: shared/export/non-shell requests are never intercepted', async () => {
  const w = loadWorker({
    fetchImpl: async req => fakeResponse(req.url), seed: shellSeed()});
  const untouched = [
    [ORIGIN + '/web/export?plan=secret', {mode: 'navigate'}],
    [ORIGIN + '/web/shared/abc123', {mode: 'navigate'}],
    [ORIGIN + '/web/app.mjs?shared=secret', {}],
    [ORIGIN + '/web/plan.txt', {}],
    [ORIGIN + '/api/plan', {}],
    ['https://elsewhere.invalid/web/app.mjs', {}],
    [ORIGIN + '/web/app.mjs', {method: 'POST'}],
    [ORIGIN + '/web/app.mjs', {headers: new Headers({range: 'bytes=0-9'})}],
    [ORIGIN + '/web/app.mjs', {cache: 'no-store'}],
  ];
  for (const [url, opts] of untouched) {
    assert.equal(w.fetchEvent(url, opts).response, null, `untouched: ${url}`);
  }
  assert.deepEqual(w.calls.fetch, [], 'worker fetched none of them');
  assert.deepEqual(w.calls.put, [], 'worker cached none of them');
});

test('simulated static shell: cache-first with background revalidation', async () => {
  const w = loadWorker({
    fetchImpl: async req => fakeResponse(req.url), seed: shellSeed()});
  const event = w.fetchEvent(ORIGIN + '/web/app.mjs');
  assert.equal((await event.response).url, ORIGIN + '/web/app.mjs');
  await Promise.all(event.waited);
  assert.deepEqual(w.calls.put, [ORIGIN + '/web/app.mjs'],
    'revalidation stores under the canonical key');

  const offlineMiss = loadWorker({
    fetchImpl: async () => { throw new Error('offline'); }, seed: {}});
  const miss = offlineMiss.fetchEvent(ORIGIN + '/web/style.css');
  assert.equal((await miss.response).status, 503,
    'uncached shell asset offline is an explicit 503, not a hang');
});

test('simulated static shell: private/download/redirect/partial responses not stored', async () => {
  const variants = [
    {headers: {'cache-control': 'no-store'}},
    {headers: {'cache-control': 'private, max-age=60'}},
    {headers: {'set-cookie': 'session=secret'}},
    {headers: {'content-disposition': 'attachment; filename="plan.txt"'}},
    {headers: {vary: 'Accept-Language'}},
    {redirected: true},
    {status: 206},
  ];
  for (const variant of variants) {
    const w = loadWorker({
      fetchImpl: async req => fakeResponse(req.url, variant), seed: {}});
    const event = w.fetchEvent(ORIGIN + '/web/app.mjs');
    await event.response;
    await Promise.all(event.waited);
    assert.deepEqual(w.calls.put, [],
      `not stored: ${JSON.stringify(variant)}`);
  }
});
