// PWA/SW/build round 8 lane H: install-time precache validation (an
// HTML fallback served with 200 must never become the offline shell),
// activate/fetch/Accept-Language guards, build-demo manifest+precache
// gates and widened external-load scan, dom-snapshot failure reporting.
// Mocked-lifecycle simulation + copied-tree mutations only: no browser
// exists on this VM, so nothing here proves a real install, update
// takeover, or offline reload. Identity is unchanged: manifest icons
// stay [] (no logo invented) and the precache list is the round-7 list;
// VERSION v5 -> v6 because the worker's caching rules changed.
import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {cpSync, mkdtempSync, readFileSync, rmSync, symlinkSync,
        writeFileSync, lstatSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import vm from 'node:vm';

const root = fileURLToPath(new URL('..', import.meta.url));
const read = rel => readFileSync(path.join(root, rel), 'utf8');
const sw = read('web/sw.js');
const manifest = JSON.parse(read('web/manifest.webmanifest'));

const ORIGIN = 'https://kaffini.invalid';
const INDEX = ORIGIN + '/web/index.html';
const APP = ORIGIN + '/web/app.mjs';


test('pins: VERSION v18 (app-shell navigation), approved icon files, identity unchanged', () => {
  assert.match(sw, /const VERSION = 'v18';/);

  assert.deepEqual(manifest.icons, [{"src": "./brand/launcher-192.png", "sizes": "192x192", "type": "image/png"}, {"src": "./brand/launcher-512.png", "sizes": "512x512", "type": "image/png"}, {"src": "./brand/launcher-maskable-512.png", "sizes": "512x512", "type": "image/png", "purpose": "maskable"}]);
  assert.equal(manifest.name, 'كفّيني · تجربة داخلية — أسعار خيالية');
  assert.equal(manifest.short_name, 'كفّيني');
  assert.equal(manifest.theme_color, '#324B32');
  assert.equal(manifest.background_color, '#F9F2E3');
  assert.equal(manifest.start_url, './index.html');
  assert.equal(manifest.scope, './');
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

function loadWorker({fetchImpl, seed = {}, failKeys = false} = {}) {
  const stores = new Map(Object.entries(seed).map(([name, entries]) =>
    [name, new Map(Object.entries(entries))]));
  const calls = {fetch: [], put: [], deleted: [], skipWaiting: 0, claim: 0};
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
    keys: async () => {
      if (failKeys) throw new Error('storage backend hiccup');
      return [...stores.keys()];
    },
    delete: async name => { calls.deleted.push(name); return stores.delete(name); },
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
  const rawFetchEvent = request => {
    const event = {request, waited: [], response: null,
      waitUntil(p) { this.waited.push(p); },
      respondWith(p) { this.response = p; }};
    handlers.fetch(event); // must not throw
    return event;
  };
  return {calls, stores, lifecycle, fetchEvent, rawFetchEvent};
}

const offline = async () => { throw new Error('offline'); };

test('install rejects a poisoned precache file and stores nothing', async () => {
  // One bad file among eleven good ones: validation of ALL files happens
  // before ANY put, so a failed install leaves no partial new shell and
  // never skips waiting (the old worker keeps serving its shell).
  const poisoned = [
    // SPA-style HTML fallback with 200 for a missing shell file.
    [APP, {headers: {'content-type': 'text/html; charset=utf-8'}}],
    [ORIGIN + '/web/style.css', {headers: {'content-type': 'text/html'}}],
    [ORIGIN + '/web/manifest.webmanifest',
     {headers: {'content-type': 'text/html'}}],
    [ORIGIN + '/src/engine.mjs', {headers: {'content-type': 'text/html'}}],
    // index.html itself served as something that is not HTML.
    [INDEX, {headers: {'content-type': 'application/json'}}],
    [APP, {status: 404}],
    [APP, {redirected: true}],
    [APP, {headers: {'cache-control': 'no-store'}}],
    [APP, {headers: {'cache-control': 'private'}}],
    [APP, {headers: {'set-cookie': 'session=secret'}}],
    [APP, {headers: {vary: 'Accept-Language'}}],
    [APP, {headers: {'content-disposition': 'attachment; filename="x"'}}],
    [APP, {headers: {'www-authenticate': 'Basic realm="kaffini"'}}],
    [APP, {headers: {'content-length': '999999999'}}],
    [APP, {headers: {'content-length': 'not-a-number'}}],
  ];
  for (const [target, variant] of poisoned) {
    const w = loadWorker({fetchImpl: async req =>
      req.url === target ? fakeResponse(req.url, variant)
                         : fakeResponse(req.url)});
    await assert.rejects(w.lifecycle('install'), /precache /,
      `install must fail: ${target} ${JSON.stringify(variant)}`);
    assert.deepEqual(w.calls.put, [],
      `nothing stored: ${target} ${JSON.stringify(variant)}`);
    assert.equal(w.calls.skipWaiting, 0);
  }
});

test('install tolerates generic/missing Content-Types from static hosts', async () => {
  // Only HTML poison fails install; a host assigning octet-stream to
  // .mjs/.webmanifest (or omitting the type) must not break the shell.
  const w = loadWorker({fetchImpl: async req => fakeResponse(req.url, {
    headers: {'content-type': req.url.endsWith('/index.html')
      ? 'text/html; charset=utf-8' : 'application/octet-stream'}})});
  await w.lifecycle('install');
  assert.equal(w.calls.put.length, 50, 'complete shell precached');
  assert.equal(w.calls.skipWaiting, 1);

  const bare = loadWorker({fetchImpl: async req => fakeResponse(req.url)});
  await bare.lifecycle('install');
  assert.equal(bare.calls.put.length, 50, 'missing Content-Type tolerated');
});

test('activate: caches.keys() failure still claims and resolves', async () => {
  const w = loadWorker({fetchImpl: offline, failKeys: true,
    seed: {'kaffini-shell-v5': {}, 'kaffini-shell-v6': {}, 'kaffini-shell-v7': {}, 'kaffini-shell-v10': {}}});
  await w.lifecycle('activate'); // must resolve, not reject
  assert.equal(w.calls.claim, 1, 'claim is not blocked by a prune failure');
  assert.deepEqual(w.calls.deleted, []);
});

test('fetch handler never throws on a request it cannot parse', async () => {
  const w = loadWorker({fetchImpl: offline, seed: {}});
  for (const request of [
    {method: 'GET', url: '::not a url::', headers: new Headers()},
    {method: 'GET', url: APP}, // no headers object at all
    {url: APP, headers: new Headers()}, // no method
    {},
  ]) {
    assert.equal(w.rawFetchEvent(request).response, null,
      `not intercepted: ${JSON.stringify(request.url ?? request)}`);
  }
  assert.deepEqual(w.calls.put, []);
});

test('offline language: malformed q-values score zero, valid ones lead', async () => {
  const cases = [
    ['en;q=abc,ar;q=0.5', 'ar'],
    ['en;q=1.5,ar;q=0.5', 'ar'],
    ['en;q=,ar;q=0.5', 'ar'],
    ['en;q=0.999,ar;q=0.5', 'en'],
    ['EN;Q=0.9,ar;q=0.1', 'en'],
    ['en;q=1.000,ar;q=0.5', 'en'],
    ['en;q=0,ar;q=0', 'ar'], // both refused: Arabic default still answers
  ];
  for (const [acceptLanguage, lang] of cases) {
    const w = loadWorker({fetchImpl: offline, seed: {}});
    const event = w.fetchEvent(INDEX, {mode: 'navigate',
      headers: new Headers({'accept-language': acceptLanguage})});
    const body = await (await event.response).text();
    assert.match(body, new RegExp(`<html lang="${lang}"`), acceptLanguage);
  }
});

test('runtime store rejects an auth-challenge shell variant', async () => {
  const w = loadWorker({
    fetchImpl: async req => fakeResponse(req.url, {headers: {
      'content-type': 'text/javascript',
      'www-authenticate': 'Basic realm="kaffini"'}}),
    seed: {}});
  const event = w.fetchEvent(APP);
  await event.response;
  await Promise.all(event.waited);
  assert.deepEqual(w.calls.put, [], 'auth-challenge variant never stored');
});

// --- build-demo / dom-snapshot mutation gates (copied tree) ---------------

function run(script, args, cwd = root) {
  const result = spawnSync(process.execPath, [script, ...args],
    {cwd, encoding: 'utf8', timeout: 60_000});
  return {status: result.status, stdout: result.stdout ?? '',
          stderr: result.stderr ?? ''};
}

function copyTree(t) {
  const dir = mkdtempSync(path.join(tmpdir(), 'kaffini-r8-'));
  t.after(() => rmSync(dir, {recursive: true, force: true}));
  cpSync(root, dir, {recursive: true,
    filter: src => !/(^|\/)(\.git|test|node_modules)(\/|$)/.test(
      path.relative(root, src))});
  return dir;
}
const inTree = (dir, rel) => path.join(dir, rel);
function mutate(dir, rel, fn) {
  const file = inTree(dir, rel);
  writeFileSync(file, fn(readFileSync(file, 'utf8')));
}

test('build-demo --out refuses a flag-looking value instead of writing it', t => {
  const dir = copyTree(t);
  for (const value of ['--check', '-x', '--help']) {
    const result = run(inTree(dir, 'scripts/build-demo.mjs'),
      ['--out', value], dir);
    assert.equal(result.status, 2, `--out ${value} is a usage error`);
    assert.match(result.stderr, /usage:/);
  }
  assert.throws(() => lstatSync(inTree(dir, '--check')),
    'no file literally named --check was written');
});

test('build-demo rejects srcset/formaction/poster/refresh/inline-url loads', t => {
  const snippets = [
    '<img srcset="./x.png 1x">',
    '<button formaction="https://example.invalid/submit">x</button>',
    '<video poster="./x.png"></video>',
    '<meta http-equiv="refresh" content="0;url=https://example.invalid/">',
    '<div style="background:url(./x.png)"></div>',
    '<input type="image" src="./x.png">',
  ];
  for (const snippet of snippets) {
    const dir = copyTree(t);
    mutate(dir, 'web/index.html',
      text => text.replace('</body>', snippet + '</body>'));
    const result = run(inTree(dir, 'scripts/build-demo.mjs'),
      ['--out', inTree(dir, 'out.html')], dir);
    assert.equal(result.status, 1, `must fail: ${snippet}`);
    assert.match(result.stderr, /resource-loading external reference/,
      snippet);
  }
});

test('build-demo gates the manifest: parse, icons, scope, colours, keys', t => {
  const cases = [
    ['{not json', /manifest\.webmanifest is not valid JSON/],
    [null, /icons must be the exact approved launcher set/,
      m => { m.icons = [{src: './icon.png', sizes: '192x192'}]; }],
    [null, /identity drifted/,
      m => { m.start_url = 'https://example.invalid/'; }],
    [null, /identity drifted/, m => { m.scope = '../'; }],
    [null, /colours drifted/, m => { m.theme_color = '#000000'; }],
    [null, /keys drifted/,
      m => { m.share_target = {action: './share'}; }],
    [null, /fictional-data labelling/,
      m => { m.name = 'كفّيني'; m.description = 'Internal lab.'; }],
  ];
  for (const [raw, pattern, edit] of cases) {
    const dir = copyTree(t);
    mutate(dir, 'web/manifest.webmanifest', text => {
      if (raw !== null) return raw;
      const parsed = JSON.parse(text);
      edit(parsed);
      return JSON.stringify(parsed, null, 2) + '\n';
    });
    // --check too: the gate runs before the drift comparison, so a
    // broken manifest cannot hide behind an in-sync demo.
    const result = run(inTree(dir, 'scripts/build-demo.mjs'),
      ['--check'], dir);
    assert.equal(result.status, 1, `must fail: ${pattern}`);
    assert.match(result.stderr, pattern);
  }
});

test('build-demo gates the SW precache against the bundle', t => {
  const cases = [
    [text => text.replace("  '../src/budget-scenarios.mjs',\n", ''),
     /PRECACHE does not cover.*budget-scenarios/],
    [text => text.replace("  './app.mjs',\n",
                           "  './app.mjs',\n  './app.mjs',\n"),
     /PRECACHE contains duplicate/],
    [text => text.replace("  './app.mjs',\n",
                           "  './app.mjs',\n  './sw.js',\n"),
     /not a shell file: \.\/sw\.js/],
    [text => text.replace("const VERSION = 'v18';",
                           "const VERSION = 'banana';"),
     /VERSION is not a 'v<number>'/],
  ];
  for (const [edit, pattern] of cases) {
    const dir = copyTree(t);
    mutate(dir, 'web/sw.js', edit);
    const result = run(inTree(dir, 'scripts/build-demo.mjs'),
      ['--check'], dir);
    assert.equal(result.status, 1, `must fail: ${pattern}`);
    assert.match(result.stderr, pattern);
  }
});

test('build-demo --out refuses a broken symlink inside the repo', t => {
  const dir = copyTree(t);
  symlinkSync('no-such-target.html', inTree(dir, 'link.html'));
  const result = run(inTree(dir, 'scripts/build-demo.mjs'),
    ['--out', inTree(dir, 'link.html')], dir);
  assert.equal(result.status, 1);
  assert.match(result.stderr, /refusing to overwrite existing repo file/);
  assert.ok(lstatSync(inTree(dir, 'link.html')).isSymbolicLink(),
    'the symlink itself was not replaced');
});

test('dom-snapshot reports a broken manifest as a check, not a stack', t => {
  const dir = copyTree(t);
  mutate(dir, 'web/manifest.webmanifest', () => '{not json');
  const result = run(inTree(dir, 'scripts/dom-snapshot.mjs'), [], dir);
  assert.equal(result.status, 1);
  assert.match(result.stdout, /manifest parses: false/);
  assert.match(result.stdout, /CHECKS FAILED \(\d+\):.*manifest parses as JSON/);
  assert.doesNotMatch(result.stderr, /node:internal|at Object\./,
    'no uncaught stack trace');
});

test('dom-snapshot refuses a broken-symlink output inside the repo', t => {
  const dir = copyTree(t);
  symlinkSync('no-such-target.txt', inTree(dir, 'link.txt'));
  const result = run(inTree(dir, 'scripts/dom-snapshot.mjs'),
    ['link.txt'], dir);
  assert.equal(result.status, 2);
  assert.match(result.stderr, /refusing to overwrite existing repo file/);
  assert.ok(lstatSync(inTree(dir, 'link.txt')).isSymbolicLink());
});

test('dom-snapshot PWA scan reports the round-8 gates on the real tree', () => {
  const result = run(inTree(root, 'scripts/dom-snapshot.mjs'), []);
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /sw VERSION=v18 precache \(50\):/);
  assert.match(result.stdout, /manifest parses: true/);
  assert.match(result.stdout, /theme=#324B32 background=#F9F2E3/);
  assert.match(result.stdout, /precache entries not shell-shaped: 0/);
  assert.match(result.stdout,
    /precached\/bundled files missing from hashed sources: 0/);
  assert.match(result.stdout, /updateViaCache none: true/);
});
