// PWA/offline invariants (round 4, lane E). Static checks only: no browser
// exists on this VM, so nothing here proves install prompts or a real
// offline reload — it proves the manifest/worker/registration are coherent,
// precache exactly the shell the page loads, and cannot leak into the
// standalone single-file demo.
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

test('no icon is invented: icons stay empty pending an Ahmed-approved mark', () => {
  // Chrome installability wants 192px+512px icons; Kaffini has no logo yet
  // and this lane must not invent one, so install prompts are NOT expected
  // until Ahmed supplies/approves an icon. Offline shell still works.
  assert.deepEqual(manifest.icons, []);
  assert.doesNotMatch(JSON.stringify(manifest), /https?:\/\//);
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
  assert.match(registration[1], /\.catch\(/,
    'a failed registration must not break the page');
});

test('service worker is syntactically valid and version-caches the shell', () => {
  new vm.Script(sw); // syntax only, never executed
  assert.match(sw, /const VERSION = 'v\d+';/);
  assert.match(sw, /'kaffini-shell-' \+ VERSION/);
  assert.match(sw, /cache\.addAll\(PRECACHE\)/);
  // Activate prunes only our own old caches, never another app's on the origin.
  assert.match(sw, /key\.startsWith\(CACHE_PREFIX\) && key !== CACHE/);
  assert.match(sw, /request\.method !== 'GET'/);
  assert.match(sw, /url\.origin !== self\.location\.origin/);
  assert.match(sw, /request\.mode === 'navigate'/);
  assert.match(sw, /caches\.match\('\.\/index\.html'\)/, 'offline navigation fallback');
  assert.doesNotMatch(sw, /https?:\/\//, 'no external/network dependency');
});

test('precache covers every module the page and the demo bundle load', () => {
  const precache = [...sw.matchAll(/'(\.{1,2}\/[^']+)'/g)].map(m => m[1]);
  assert.ok(precache.length >= 11);
  for (const entry of precache) {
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
