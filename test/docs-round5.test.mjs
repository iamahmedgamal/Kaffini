// Docs/evidence locks (round 5, lane G). Static checks that README counts
// and disclaimers cannot silently drift from the code/data they describe,
// that the privacy story in the README matches the source, and that the
// evidence/build scripts actually produce parseable, self-contained output.
// Nothing here is visual proof: no browser exists on this VM.
import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdtempSync, readFileSync, readdirSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import vm from 'node:vm';
import {CATALOG} from '../src/catalog-data.mjs';
import {catalogScope} from '../src/catalog-adapter.mjs';
import {demoInput, RECIPES} from '../src/fixtures.mjs';
import {solveMealBudget} from '../src/engine.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const read = rel => readFileSync(path.join(root, rel), 'utf8');
const readme = read('README.md');

test('catalog and fixture counts in README match the data', () => {
  const base = demoInput();
  const scope = catalogScope(CATALOG, [],
    {equipment: ['stove', 'fridge', 'oven', 'food_thermometer'],
     allergies: [], dislikes: []}, base.slots);
  assert.equal(CATALOG.recipes.length, 176);
  assert.equal(scope.mainCount, 167);
  assert.equal(scope.lightCount, 9);
  assert.equal(CATALOG.ingredients.length, 82);
  assert.equal(RECIPES.length, 7);
  assert.equal(base.stores.length, 2);
  for (const phrase of ['176 original bilingual recipe drafts', '167 main-meal candidates + 9 light',
                        '82 ingredients', '7 synthetic recipes, 2 fictional'])
    assert.ok(readme.includes(phrase), `README missing count: ${phrase}`);
});

test('default fictional arithmetic in README matches the solver', () => {
  const within = solveMealBudget(demoInput());
  const over = solveMealBudget(demoInput({budgetPiasters: 100}));
  assert.equal(within.budgetPiasters, 18000);
  assert.equal(within.best.totalPiasters, 15800);
  assert.equal(over.budgetGapPiasters, 15700);
  for (const phrase of ['180.00 EGP budget', '158.00 EGP fictional',
                        '157.00 EGP gap'])
    assert.ok(readme.includes(phrase), `README missing figure: ${phrase}`);
});

test('README keeps the fictional-data and no-health-claim disclaimers', () => {
  assert.match(readme, /TWO PRICE WORLDS — READ FIRST/);
  assert.match(readme, /أسعار البائعين لقطات من صفحاتهم بتاريخها/);
  assert.match(readme, /no\s*>?\s*allergy-safety claim/);
  assert.match(readme, /not medical advice/);
  assert.match(readme, /NOT A SCREENSHOT/);
  assert.match(readme, /device\/Ahmed screenshots/);
});

test('PWA icons gate is documented and the manifest invents no icon', () => {
  const manifest = JSON.parse(read('web/manifest.webmanifest'));
  assert.deepEqual(manifest.icons, [{"src": "./brand/launcher-192.png", "sizes": "192x192", "type": "image/png"}, {"src": "./brand/launcher-512.png", "sizes": "512x512", "type": "image/png"}, {"src": "./brand/launcher-maskable-512.png", "sizes": "512x512", "type": "image/png", "purpose": "maskable"}]);
  assert.match(readme, /approved exact launcher/);
  assert.match(readme, /192px and 512px icons/);
  assert.match(readme, /do\s+not claim "installable"/);
});

test('privacy story matches source: storage keys, own-API calls only', () => {
  const app = read('web/app.mjs');
  const keys = [...new Set([...app.matchAll(/(?:localStorage\.(?:get|set)Item\('|themeStorage=')(kaffini-[a-z-]+)'/g)].map(m => m[1]))].sort();
  assert.deepEqual(keys, ['kaffini-appearance', 'kaffini-lang']); // planner key is a const, checked below
  assert.match(app, /const plannerStorage='kaffini-planner'/);
  for (const key of keys) assert.ok(readme.includes(key), `README missing ${key}`);
  const sources = ['web/app.mjs', 'web/index.html', 'web/style.css',
    ...readdirSync(path.join(root, 'src')).map(f => 'src/' + f)];
  // Network exceptions, all own-API/server only, never a provider or
  // third party from the client: price-api-client (app -> own price
  // API), price-refresh-core (Worker cron / Node runner -> recorded
  // public seller sourceUrls; never in the browser), ai-layer (fetch
  // to Kaffini's own /api/ai only, endpoint-validated, no client key),
  // and web/app.mjs itself for the consented photo analyze/delete
  // calls, whose endpoints come from the photo contract plans.
  const networkModules = new Set(['src/price-api-client.mjs',
    'src/price-refresh-core.mjs', 'src/ai-layer.mjs', 'web/app.mjs']);
  for (const rel of sources.filter(r=>!networkModules.has(r))) {
    const code = read(rel);
    assert.doesNotMatch(code, /\bfetch\s*\(|XMLHttpRequest|sendBeacon|WebSocket/,
      `${rel} must not make network calls`);
  }
  // Reference URLs inside catalog data are citations, never fetched.
  // The page may name exactly one external origin: Kaffini's own API.
  assert.doesNotMatch(app, /XMLHttpRequest|sendBeacon|WebSocket/);
  // Every fetch in the web app targets a contract plan endpoint
  // (same-origin /api/...), never a literal or external URL.
  const fetches = [...app.matchAll(/\bfetch\(([^,)]+)/g)].map(m => m[1]);
  assert.ok(fetches.length >= 2, 'photo analyze/delete fetches present');
  for (const target of fetches)
    assert.equal(target, 'KAFFINI_API_BASE+plan.endpoint', `fetch target must be a plan endpoint on the own API base, got ${target}`);
  assert.match(app, /createAiLayer\(\{endpoint:KAFFINI_API_BASE\+'\/api\/ai'\}\)/);
  // Reference URLs inside catalog data are citations, never fetched; the
  // page shell itself must reference nothing external.
  assert.deepEqual(
    [...read('web/app.mjs').matchAll(/https?:\/\/[^'\s]+/g)].map(m => m[0]),
    ['https://kaffini-prices.ahmedgamalhq.workers.dev']);
  assert.match(read('web/index.html'), /noindex,nofollow/);
  assert.match(readme, /only after the consent screen is/);
});

test('README layout names every shipped module and web file', () => {
  for (const dir of ['src', 'web'])
    for (const file of readdirSync(path.join(root, dir)))
      assert.ok(readme.includes(file), `README layout missing ${dir}/${file}`);
});

test('README test count is self-consistent and not the stale round-3 count', () => {
  const match = readme.match(/\*\*(\d+)\/(\d+) pass\*\*/);
  assert.ok(match, 'README must state the npm test count');
  // Integrator 2026-12-27: both known-red tests closed (Cloudflare
  // cron asserted as the one scheduler; real KV id asserted), so the
  // suite is fully green and README must say so.
  assert.equal(Number(match[2]) - Number(match[1]), 0);
  assert.ok(Number(match[1]) >= 144, 'count must not regress below round 4');
  assert.doesNotMatch(readme, /77 deterministic tests/);
});

test('build-demo --out is deterministic, self-contained and parses', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'kaffini-docs-'));
  const build = name => {
    const out = path.join(dir, name);
    execFileSync(process.execPath,
      [path.join(root, 'scripts/build-demo.mjs'), '--out', out],
      {encoding: 'utf8'});
    return readFileSync(out, 'utf8');
  };
  const first = build('a.html');
  assert.equal(build('b.html'), first, 'two builds must be byte-identical');
  for (const ref of ['./style.css', './app.mjs', 'manifest.webmanifest',
                     'serviceWorker.register'])
    assert.ok(!first.includes(ref), `standalone still references ${ref}`);
  const bundle = first.match(/<script type="module">([\s\S]*)<\/script>/)[1];
  new vm.Script(bundle); // throws if the bundle does not parse
  // Execute the scoped src modules (everything before the DOM app) and
  // prove they still compose: private name reuse must not break the demo.
  const prefix = bundle.split('// ---- web/app.mjs ----')[0];
  const sandbox = {structuredClone};
  vm.runInNewContext(prefix
    + ';globalThis.__total = solveMealBudget(demoInput(Object.create(null))).best.totalPiasters;',
    sandbox);
  assert.equal(sandbox.__total, 15800);
});

test('dom-snapshot evidence passes its own checks and stays labelled', () => {
  const out = execFileSync(process.execPath,
    [path.join(root, 'scripts/dom-snapshot.mjs')],
    {encoding: 'utf8', maxBuffer: 4 * 1024 * 1024});
  assert.match(out, /NOT A SCREENSHOT/);
  assert.match(out, /CHECKS PASSED/);
  assert.match(out, /approved exact icon assets present/);
  assert.match(out, /state within_budget\/default: status=within_budget/);
  assert.match(out, /determinism: two default solves byte-identical=true/);
});
