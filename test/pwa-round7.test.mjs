// PWA/offline round 7 lane E: runtime-store poisoning guards, force-cache,
// Accept-Language offline fallback (AR/EN), plain-text asset 503, and
// install/activate failure resilience. Mocked-lifecycle simulation only:
// no browser exists on this VM, so nothing here proves a real install,
// update takeover, storage eviction, or offline reload in a browser —
// it proves the worker's own logic branches against fake CacheStorage.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';

const read = rel => readFileSync(new URL('../' + rel, import.meta.url), 'utf8');
const sw = read('web/sw.js');
const manifestRaw = read('web/manifest.webmanifest');
const manifest = JSON.parse(manifestRaw);

const ORIGIN = 'https://kaffini.invalid';
const INDEX = ORIGIN + '/web/index.html';
const APP = ORIGIN + '/web/app.mjs';

test('manifest is reviewable pretty JSON with unchanged identity values', () => {
  assert.ok(manifestRaw.endsWith('}\n'), 'trailing newline');
  assert.match(manifestRaw, /^\{\n {2}"background_color": "#F9F2E3",/);
  assert.deepEqual(Object.keys(manifest).sort(), [
    'background_color', 'description', 'dir', 'display', 'icons', 'id',
    'lang', 'name', 'scope', 'short_name', 'start_url', 'theme_color',
  ]);
  // No logo/icon invented in round 7 either: install prompt stays gated
  // on Ahmed-approved 192px + 512px artwork.
  assert.deepEqual(manifest.icons, [{"src": "./brand/launcher-192.png", "sizes": "192x192", "type": "image/png"}, {"src": "./brand/launcher-512.png", "sizes": "512x512", "type": "image/png"}, {"src": "./brand/launcher-maskable-512.png", "sizes": "512x512", "type": "image/png", "purpose": "maskable"}]);
  assert.equal(manifest.theme_color, '#324B32');
  assert.equal(manifest.background_color, '#F9F2E3');
  assert.doesNotMatch(manifestRaw, /https?:\/\//, 'no external surface');
});

test('VERSION is a versioned cache and the round-7 bump duty is explicit', () => {
  const version = sw.match(/const VERSION = 'v(\d+)';/);
  assert.ok(version, 'VERSION present');
  assert.ok(Number(version[1]) >= 4, 'never goes backwards');
  assert.match(sw, /'kaffini-shell-' \+ VERSION/);
  // This lane changed sw.js + a precached file, so shipping without the
  // integrator's one-time bump would break atomic updates. The duty is
  // written in the file the integrator merges, not only in a report.
  assert.match(sw, /integrator MUST bump/);
  assert.match(sw, /Do not ship round 7 on v4/);
});

// --- Mocked lifecycle simulation (focused; see test/pwa.test.mjs) ---------

function fakeResponse(url, {status = 200, headers = {}, ...rest} = {}) {
  return {
    url, status, ok: status >= 200 && status < 300,
    type: 'basic', redirected: false,
    headers: new Headers(headers), body: 'body:' + url, ...rest,
    clone() { return fakeResponse(url, {status, headers, ...rest}); },
  };
}

function loadWorker({fetchImpl, seed = {}, failSkipWaiting = false,
                     failClaim = false} = {}) {
  const stores = new Map(Object.entries(seed).map(([name, entries]) =>
    [name, new Map(Object.entries(entries))]));
  const calls = {fetch: [], put: [], deleted: [], skipWaiting: 0, claim: 0};
  const cacheFor = name => {
    if (!stores.has(name)) stores.set(name, new Map());
    const store = stores.get(name);
    return {
      async addAll(requests) {
        for (const r of requests) store.set(r.url, fakeResponse(r.url));
      },
      async put(key, response) { calls.put.push(key); store.set(key, response); },
      async match(key) { return store.get(key); },
    };
  };
  const caches = {
    open: async name => cacheFor(name),
    keys: async () => [...stores.keys()],
    delete: async name => { calls.deleted.push(name); return stores.delete(name); },
  };
  const handlers = {};
  const self = {
    location: {origin: ORIGIN, href: ORIGIN + '/web/sw.js'},
    addEventListener: (type, fn) => { handlers[type] = fn; },
    skipWaiting: async () => {
      calls.skipWaiting++;
      if (failSkipWaiting) throw new Error('skipWaiting refused');
    },
    clients: {claim: async () => {
      calls.claim++;
      if (failClaim) throw new Error('claim refused');
    }},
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

const currentCache = () =>
  'kaffini-shell-' + sw.match(/const VERSION = '(v\d+)';/)[1];
const shellSeed = () => ({
  [currentCache()]: {[INDEX]: fakeResponse(INDEX),
                     [APP]: fakeResponse(APP)},
});
const offline = async () => { throw new Error('offline'); };

test('offline navigation defaults to Arabic-led bilingual', async () => {
  for (const acceptLanguage of [undefined, 'ar-EG,ar;q=0.9,en;q=0.8',
                                'fr-FR,fr;q=0.9', 'en;q=0,ar;q=0.5',
                                'en;q=0.8,ar;q=0.8']) {
    const w = loadWorker({fetchImpl: offline, seed: {}});
    const headers = new Headers(acceptLanguage
      ? {'accept-language': acceptLanguage} : {});
    const event = w.fetchEvent(INDEX, {mode: 'navigate', headers});
    const response = await event.response;
    const body = await response.text();
    assert.equal(response.status, 503, acceptLanguage);
    assert.equal(response.headers.get('cache-control'), 'no-store');
    assert.equal(response.headers.get('x-content-type-options'), 'nosniff');
    assert.match(body, /<html lang="ar" dir="rtl">/, acceptLanguage);
    assert.match(body, /<title>[^<]*[\u0600-\u06ff][^<]*<\/title>/);
    assert.match(body, /كفّيني مش متاح من غير اتصال/);
    assert.match(body, /Kaffini is offline/, 'English follows Arabic');
    assert.match(body, /<main>/);
    // Retry reloads the exact URL, so a shared link's query survives.
    assert.match(body, /<button type="button" onclick="location\.reload\(\)">/);
    assert.match(body, /prefers-color-scheme:dark/);
    assert.match(body, /forced-colors:active/);
    assert.match(body, /min-height:48px/, 'retry is a real touch target');
  }
});

test('offline navigation leads with English only when the browser prefers it', async () => {
  const w = loadWorker({fetchImpl: offline, seed: {}});
  const headers = new Headers(
    {'accept-language': 'en-US,en;q=0.9,ar;q=0.8'});
  const event = w.fetchEvent(INDEX + '?shared=secret-plan',
                             {mode: 'navigate', headers});
  const response = await event.response;
  const body = await response.text();
  assert.equal(response.status, 503);
  assert.match(body, /<html lang="en" dir="ltr">/);
  assert.match(body, /<title>Kaffini · Offline<\/title>/);
  assert.match(body, /Kaffini is offline and no saved shell/);
  assert.match(body, /[\u0600-\u06ff]/, 'Arabic follows English');
  assert.doesNotMatch(body, /secret-plan/,
    'shared query is never echoed into the fallback document');
  assert.deepEqual(w.calls.put, [], 'fallback/shared query never stored');
});

test('offline shell-asset miss is plain one-line text, not an HTML document', async () => {
  const w = loadWorker({fetchImpl: offline, seed: {}});
  const event = w.fetchEvent(ORIGIN + '/web/style.css');
  const response = await event.response;
  assert.equal(response.status, 503);
  assert.match(response.headers.get('content-type'), /^text\/plain/);
  assert.equal(response.headers.get('cache-control'), 'no-store');
  const body = await response.text();
  assert.match(body, /[\u0600-\u06ff]/, 'Arabic line present');
  assert.equal(body.trim().split('\n').length, 1, 'one line');
  assert.doesNotMatch(body, /<html/);
});

test('only-if-cached never touches the network; force-cache hit does not either', async () => {
  const w = loadWorker({
    fetchImpl: async req => fakeResponse(req.url), seed: shellSeed()});
  const hit = w.fetchEvent(APP, {cache: 'only-if-cached'});
  assert.equal((await hit.response).url, APP);
  const miss = w.fetchEvent(ORIGIN + '/web/style.css',
                            {cache: 'only-if-cached'});
  assert.equal((await miss.response).status, 503);
  const forced = w.fetchEvent(APP, {cache: 'force-cache'});
  assert.equal((await forced.response).url, APP);
  assert.deepEqual(w.calls.fetch, [],
    'no network for only-if-cached or a force-cache hit');
  assert.deepEqual(w.calls.put, []);
});

test('force-cache miss may use the network and stores under the guards', async () => {
  const w = loadWorker({
    fetchImpl: async req => fakeResponse(req.url,
      {headers: {'content-type': 'text/css; charset=utf-8'}}),
    seed: {}});
  const event = w.fetchEvent(ORIGIN + '/web/style.css',
                             {cache: 'force-cache'});
  assert.equal((await event.response).status, 200);
  assert.deepEqual(w.calls.put, [ORIGIN + '/web/style.css']);

  const down = loadWorker({fetchImpl: offline, seed: {}});
  const gone = down.fetchEvent(ORIGIN + '/web/style.css',
                               {cache: 'force-cache'});
  assert.equal((await gone.response).status, 503,
    'force-cache miss offline is explicit, not a hang');
});

test('runtime store rejects a wrong Content-Type shell overwrite', async () => {
  // The classic poison: a host SPA-fallback serves index.html with 200
  // for a missing module/stylesheet/manifest, and revalidation would
  // overwrite the precached file with HTML.
  const poisoned = [
    [APP, 'text/html; charset=utf-8'],
    [ORIGIN + '/web/style.css', 'text/html'],
    [ORIGIN + '/src/engine.mjs', 'text/html'],
    [ORIGIN + '/web/manifest.webmanifest', 'text/html'],
    [INDEX, 'application/json'],
    [APP, 'image/png'],
  ];
  for (const [url, contentType] of poisoned) {
    const w = loadWorker({
      fetchImpl: async req => fakeResponse(req.url,
        {headers: {'content-type': contentType}}),
      seed: shellSeed()});
    const event = w.fetchEvent(url,
      url === INDEX ? {mode: 'navigate'} : {});
    await event.response;
    await Promise.all(event.waited);
    assert.deepEqual(w.calls.put, [], `not stored: ${url} as ${contentType}`);
  }
});

test('runtime store accepts the real shell Content-Types (and a missing one)', async () => {
  const good = [
    [APP, 'text/javascript; charset=utf-8'],
    [ORIGIN + '/src/engine.mjs', 'application/javascript'],
    [ORIGIN + '/web/style.css', 'text/css'],
    [ORIGIN + '/web/manifest.webmanifest', 'application/manifest+json'],
    [ORIGIN + '/web/manifest.webmanifest', 'application/json'],
    [APP, undefined], // some static hosts omit it; tolerated, see sw.js
  ];
  for (const [url, contentType] of good) {
    const w = loadWorker({
      fetchImpl: async req => fakeResponse(req.url,
        {headers: contentType ? {'content-type': contentType} : {}}),
      seed: {}});
    const event = w.fetchEvent(url);
    await event.response;
    await Promise.all(event.waited);
    assert.deepEqual(w.calls.put, [url], `stored: ${url} as ${contentType}`);
  }
});

test('runtime store rejects custom-header and credentialed variants', async () => {
  for (const headers of [{'x-reflect': 'poison'},
                         {'x-custom': '1', accept: '*/*'},
                         {authorization: 'Bearer secret'}]) {
    const w = loadWorker({
      fetchImpl: async req => fakeResponse(req.url,
        {headers: {'content-type': 'text/javascript'}}),
      seed: {}});
    const event = w.fetchEvent(APP, {headers: new Headers(headers)});
    await event.response;
    await Promise.all(event.waited);
    assert.deepEqual(w.calls.put, [],
      `not stored with headers ${JSON.stringify(headers)}`);
  }
  const plain = loadWorker({
    fetchImpl: async req => fakeResponse(req.url,
      {headers: {'content-type': 'text/javascript'}}),
    seed: {}});
  const event = plain.fetchEvent(APP, {headers: new Headers({
    accept: '*/*', 'accept-language': 'ar-EG', 'sec-fetch-dest': 'script',
    'sec-fetch-mode': 'cors', 'sec-fetch-site': 'same-origin'})});
  await event.response;
  await Promise.all(event.waited);
  assert.deepEqual(plain.calls.put, [APP],
    'a plain browser shell request still refreshes the cache');
});

test('runtime store rejects an oversized or malformed declared body', async () => {
  for (const contentLength of ['999999999', 'not-a-number', '-5']) {
    const w = loadWorker({
      fetchImpl: async req => fakeResponse(req.url, {headers: {
        'content-type': 'text/javascript',
        'content-length': contentLength}}),
      seed: {}});
    const event = w.fetchEvent(APP);
    await event.response;
    await Promise.all(event.waited);
    assert.deepEqual(w.calls.put, [],
      `not stored with content-length ${contentLength}`);
  }
  const normal = loadWorker({
    fetchImpl: async req => fakeResponse(req.url, {headers: {
      'content-type': 'text/javascript', 'content-length': '71700'}}),
    seed: {}});
  const event = normal.fetchEvent(APP);
  await event.response;
  await Promise.all(event.waited);
  assert.deepEqual(normal.calls.put, [APP]);
});

test('skipWaiting refusal does not fail install; claim refusal does not fail activate', async () => {
  // Round 8: install fetches+validates the precache itself (no addAll),
  // so the install leg needs a working fetch; activation stays offline.
  const installing = loadWorker({
    fetchImpl: async req => fakeResponse(req.url), failSkipWaiting: true});
  await installing.lifecycle('install'); // must resolve, not reject
  assert.equal(installing.calls.skipWaiting, 1);
  const precached = installing.stores.get(currentCache());
  assert.ok(precached && precached.has(INDEX),
    'complete shell precached even though takeover must wait');

  const activating = loadWorker({
    fetchImpl: offline, failClaim: true,
    seed: {'kaffini-shell-v1': {}, [currentCache()]: {},
           'other-app-cache': {}}});
  await activating.lifecycle('activate'); // must resolve, not reject
  assert.deepEqual(activating.calls.deleted, ['kaffini-shell-v1'],
    'old caches still pruned before the refused claim');
  assert.equal(activating.calls.claim, 1);
  assert.ok(activating.stores.has('other-app-cache'));
});
