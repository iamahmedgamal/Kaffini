// App shell (Ahmed 2026-12-27: the HTML demo shape is not an
// application). The live Worker root serves the real app — bottom
// navigation screens home/plan/shopping/calories/recipes — from KV
// 'app/<path>' assets uploaded at deploy time from the pushed SHA.
// API routes, cron and AI are untouched; a missing asset is an
// honest 404, never a fabricated page.

import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createPriceWorker} from '../worker/index.mjs';

const read = rel => readFileSync(new URL('../' + rel, import.meta.url), 'utf8');
const bundled = JSON.parse(read('data/extracted-prices.json'));
const req = (path, init) => new Request(`https://kaffini-prices.test${path}`, init);
const fakeKv = (store = {}) => ({
  store,
  async get(key, type) {
    const v = store[key];
    if (v == null) return null;
    return type === 'json' && typeof v === 'string' ? JSON.parse(v) : v;
  },
  async put(key, value) { store[key] = value; },
});
const worker = () => createPriceWorker({
  bundledData: bundled,
  now: () => new Date('2026-12-27T12:00:00Z'),
});
const appKv = () => fakeKv({
  'app/index.html': read('web/index.html'),
  'app/style.css': read('web/style.css'),
  'app/app.mjs': read('web/app.mjs'),
  'app/manifest.webmanifest': read('web/manifest.webmanifest'),
  'app/sw.js': read('web/sw.js'),
  'app/src/engine.mjs': read('src/engine.mjs'),
});

test('worker: root serves the app shell from KV, assets typed', async () => {
  const env = {PRICES_KV: appKv()};
  const root = await worker().fetch(req('/'), env);
  assert.equal(root.status, 200);
  assert.match(root.headers.get('content-type'), /text\/html/);
  assert.equal(root.headers.get('cache-control'), 'no-cache');
  const html = await root.text();
  assert.match(html, /id="app-nav"/);
  assert.match(html, /data-screen="home"/);

  for (const [path, type] of [
    ['/index.html', /text\/html/],
    ['/style.css', /text\/css/],
    ['/app.mjs', /text\/javascript/],
    ['/src/engine.mjs', /text\/javascript/],
    ['/manifest.webmanifest', /application\/manifest\+json/],
    ['/sw.js', /text\/javascript/],
  ]) {
    const res = await worker().fetch(req(path), env);
    assert.equal(res.status, 200, path);
    assert.match(res.headers.get('content-type'), type, path);
  }
  const head = await worker().fetch(req('/', {method: 'HEAD'}), env);
  assert.equal(head.status, 200);
  assert.equal(await head.text(), '');
});

test('worker: unpublished or unknown assets stay honest 404/405', async () => {
  // No KV app assets yet: root is a JSON 404, not a fake page.
  const bare = await worker().fetch(req('/'), {PRICES_KV: fakeKv()});
  assert.equal(bare.status, 404);
  const env = {PRICES_KV: appKv()};
  for (const path of ['/nope', '/src/../worker/index.mjs',
    '/app/index.html', '/extracted-prices.json', '/src/Engine.mjs']) {
    assert.equal((await worker().fetch(req(path), env)).status, 404, path);
  }
  assert.equal((await worker().fetch(
    req('/', {method: 'POST'}), env)).status, 405);
  // API still wins over the asset allowlist.
  const health = await worker().fetch(req('/api/health'), env);
  assert.equal(health.status, 200);
  assert.equal((await health.json()).ok, true);
});

test('shell markup: five nav screens, home hero, honest labels', () => {
  const html = read('web/index.html');
  for (const screen of ['home', 'plan', 'shopping', 'calories', 'recipes'])
    assert.match(html, new RegExp(`data-screen-btn="${screen}"`), screen);
  for (const id of ['screen-home', 'screen-recipes',
    'screen-shopping-empty', 'recipes-host', 'home-budget-value',
    'home-recipes-value', 'home-prices-note'])
    assert.match(html, new RegExp(`id="${id}"`), id);
  const app = read('web/app.mjs');
  for (const key of ['navHome', 'navPlan', 'navShopping', 'navCalories',
    'navRecipes', 'homeTitle', 'shoppingEmptyNote'])
    assert.match(app, new RegExp(key + ":\\['"), key);
  // Catalog moves into the recipes screen; its events still reach the
  // planner input handler through #recipes-host.
  assert.match(app, /\$\('recipes-host'\)\.append\(catalogSection\)/);
  assert.match(app, /\$\('recipes-host'\)\?\.addEventListener\('input',plannerInput\)/);
  assert.match(app, /function showScreen\(name,focus=true\)/);
  const css = read('web/style.css');
  assert.match(css, /#app-nav\{position:fixed/);
  assert.match(css, /@media\(min-width:1024px\)/);
  assert.match(css, /body\[data-screen="home"\] #screen-home\{display:block\}/);
});
