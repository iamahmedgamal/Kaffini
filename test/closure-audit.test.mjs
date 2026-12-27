// Closure audit (2026-12-27): counts reconciled against data files,
// doc drift gates, and regressions for the small defects fixed in this
// pass (photo CORS/malformed id/unbounded multipart/concurrency, AI
// timeout slot, price-client body cap, honest API wording, 48px target).
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync, statSync} from 'node:fs';
import {createPriceWorker} from '../worker/index.mjs';
import {createPriceApiClient} from '../src/price-api-client.mjs';
import {PHOTO_CONSENT_VERSION} from '../src/photo-calories.mjs';

const read = (rel) => readFileSync(new URL('../' + rel, import.meta.url), 'utf8');
const json = (rel) => JSON.parse(read(rel));
const logger = {log() {}, warn() {}};
const worker = () => createPriceWorker({
  bundledData: {generatedAt: '2026-12-27', method: 'fixture', prices: []},
  logger, sleep: async () => {}, random: () => 0.5,
});

test('counts: catalog, prices, taxonomy, nutrition, fixtures reconcile', () => {
  const catalog = json('data/recipes.json');
  assert.equal(catalog.recipes.length, 158);
  assert.equal(catalog.recipes.filter((r) => r.recipeRole === 'main').length, 150);
  assert.equal(catalog.recipes.filter((r) => r.recipeRole === 'light').length, 8);
  assert.equal(catalog.ingredients.length, 82);

  const prices = json('data/extracted-prices.json');
  assert.equal(prices.prices.length, 291);
  assert.equal(Object.values(prices.counts).reduce((a, b) => a + b, 0), 291);
  const alias = {cooking_oil: 'oil', eggs: 'egg', 'fava beans': 'fava',
    fava_beans: 'fava', 'minced meat': 'minced_meat'};
  const canon = new Set(prices.prices.map(
    (r) => alias[r.ingredient] ?? r.ingredient));
  const catalogIds = new Set(catalog.ingredients.map((i) => i.id));
  assert.equal([...canon].filter((id) => catalogIds.has(id)).length, 44,
    'price-label coverage is 44/82 catalog ingredients');
  assert.deepEqual([...catalogIds].filter((id) => !canon.has(id)).sort(),
    ['arugula', 'banana', 'beetroot', 'black_eyed_peas', 'broccoli', 'bulgur', 'cabbage', 'cinnamon', 'corn', 'cottage_cheese', 'couscous', 'curry_powder', 'dates', 'dill', 'freekeh', 'ginger_ground', 'hot_pepper', 'kidney_beans', 'lettuce', 'mint_fresh', 'molasses', 'mushrooms', 'oats', 'olives', 'orange', 'paprika', 'peanuts', 'pumpkin', 'radish', 'raisins', 'sardines', 'sesame_seeds', 'spring_onion', 'taro', 'tilapia', 'turmeric', 'turnip', 'vermicelli']);
  for (const row of prices.prices) {
    assert.ok(row.seller && row.observedAt && row.sourceUrl.startsWith('https://'),
      'every extracted row carries seller + date + https source');
  }

  assert.equal(json('data/ingredient-taxonomy.json').ingredients.length, 178);
  const nutrition = json('data/nutrition-sources.json').entries;
  assert.equal(nutrition.length, 27);
  assert.equal(nutrition.filter((e) => e.status === 'sourced').length, 24);
  assert.equal(nutrition.filter((e) => e.status === 'pending_fetch').length, 2);
  assert.equal(json('data/synthetic-fixtures.json').cases.length, 21);

  const app = read('web/app.mjs');
  const embedded = JSON.parse(app.match(
    /EXTRACTED_PRICE_ROWS=(\[.*?\]);\nconst EXTRACTED_ALIASES/s)[1]);
  assert.equal(embedded.length, 136, 'embedded offline price tuples');
});

test('docs: current claims match SW version and demo size, no stale banner', () => {
  const sw = read('web/sw.js');
  const version = sw.match(/const VERSION = '(v\d+)'/)[1];
  assert.equal(version, 'v17');
  assert.equal((sw.match(/'(\.\/|\.\.\/src\/)[^']+'/g) ?? []).length >= 25, true);
  const demoBytes = statSync(
    new URL('../meal-budget-demo.html', import.meta.url)).size;
  const demoLabel = demoBytes.toLocaleString('en-US');
  for (const doc of ['README.md', 'HANDOFF.md']) {
    const text = read(doc);
    assert.ok(text.includes(`SW ${version}`), `${doc} names current SW`);
    assert.ok(text.includes(demoLabel), `${doc} names current demo size`);
  }
  const readme = read('README.md');
  assert.doesNotMatch(readme,
    /There is no retailer connection, scraping, ordering, account, payment,\n> deployment or launch/);
  assert.doesNotMatch(readme, /regenerated from source at round 7 \(571,012 bytes/);
  const manifest = json('web/manifest.webmanifest');
  assert.doesNotMatch(manifest.description, /no real stores/);
  assert.deepEqual(manifest.icons, [{"src": "./brand/launcher-192.png", "sizes": "192x192", "type": "image/png"}, {"src": "./brand/launcher-512.png", "sizes": "512x512", "type": "image/png"}, {"src": "./brand/launcher-maskable-512.png", "sizes": "512x512", "type": "image/png", "purpose": "maskable"}]);
});

test('honest wording + 48px alternatives target', () => {
  const app = read('web/app.mjs');
  assert.match(app, /Seller prices from sources/);
  assert.doesNotMatch(app, /Seller prices up to date/);
  assert.match(read('web/style.css'),
    /\.extracted-alternatives summary\{min-height:48px;/);
});

test('photo routes honour a specific ALLOWED_ORIGIN like every route', async () => {
  const w = worker();
  const env = {ALLOWED_ORIGIN: 'https://app.example'};
  const good = await w.fetch(new Request(
    'https://x.invalid/api/photo-calories/analyze/abc',
    {method: 'DELETE', headers: {origin: 'https://app.example'}}), env);
  assert.equal(good.headers.get('access-control-allow-origin'),
    'https://app.example');
  const bad = await w.fetch(new Request(
    'https://x.invalid/api/photo-calories/analyze/abc',
    {method: 'DELETE', headers: {origin: 'https://evil.example'}}), env);
  assert.equal(bad.headers.get('access-control-allow-origin'), null);
});

test('malformed percent-encoded photoId is 400, never an uncaught throw', async () => {
  const w = worker();
  const res = await w.fetch(new Request(
    'https://x.invalid/api/photo-calories/analyze/%E0%A4%A',
    {method: 'DELETE'}), {});
  assert.equal(res.status, 400);
  assert.equal((await res.json()).error.code, 'invalid_photo_id');
});

const JPEG = (() => {
  const seg = (marker, payload) => Uint8Array.from(
    [0xff, marker, (payload.length + 2) >> 8, (payload.length + 2) & 0xff,
     ...payload]);
  const parts = [Uint8Array.from([0xff, 0xd8]),
    seg(0xe0, [...new TextEncoder().encode('JFIF\0')]),
    seg(0xda, [1, 1, 0, 0, 63, 0]),
    Uint8Array.from([0x12, 0xff, 0xd9])];
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let offset = 0;
  for (const part of parts) { out.set(part, offset); offset += part.length; }
  return out;
})();
function photoReq(ip, mutate) {
  const form = new FormData();
  form.append('photo', new Blob([JPEG], {type: 'image/jpeg'}), 'plate.jpg');
  form.append('locale', 'ar');
  form.append('consentVersion', PHOTO_CONSENT_VERSION);
  form.append('retention', 'none');
  form.append('task', 'identify_food_and_portion_only');
  if (mutate) mutate(form);
  return new Request('https://x.invalid/api/photo-calories/analyze', {
    method: 'POST', body: form, headers: {'cf-connecting-ip': ip},
  });
}
const visionOk = {run: async () => ({response: JSON.stringify({items: []})})};

test('photo: duplicate multipart field is rejected', async () => {
  const w = worker();
  const res = await w.fetch(
    photoReq('203.0.113.1', (form) => form.append('locale', 'en')),
    {AI: visionOk});
  assert.equal(res.status, 400);
  assert.match((await res.json()).error.message, /Duplicate field: locale/);
});

test('photo: oversized chunked body is capped while streaming (413)', async () => {
  const w = worker();
  const chunk = new Uint8Array(1024 * 1024).fill(0x61);
  let sent = 0;
  const stream = new ReadableStream({
    pull(controller) {
      if (sent >= 10) { controller.close(); return; }
      sent += 1;
      controller.enqueue(chunk);
    },
  });
  const req = new Request('https://x.invalid/api/photo-calories/analyze', {
    method: 'POST', body: stream, duplex: 'half',
    headers: {'content-type': 'multipart/form-data; boundary=x',
      'cf-connecting-ip': '203.0.113.2'},
  });
  const res = await w.fetch(req, {AI: visionOk});
  assert.equal(res.status, 413);
  assert.equal((await res.json()).photoDeleted, true);
});

test('photo: concurrency cap answers vision_busy, model not called', async () => {
  let release;
  const gate = new Promise((r) => { release = r; });
  let calls = 0;
  const env = {PHOTO_MAX_CONCURRENT: '1', AI: {run: async () => {
    calls += 1; await gate;
    return {response: JSON.stringify({items: []})};
  }}};
  const w = worker();
  const first = w.fetch(photoReq('203.0.113.3'), env);
  // Let the first request reach the model before sending the second.
  await new Promise((r) => setTimeout(r, 25));
  const second = await w.fetch(photoReq('203.0.113.4'), env);
  assert.equal(second.status, 503);
  assert.equal((await second.json()).error.code, 'vision_busy');
  release();
  assert.equal((await first).status, 200);
  assert.equal(calls, 1);
});

test('ai: timeout does not free the concurrency slot early', async () => {
  let release;
  const gate = new Promise((r) => { release = r; });
  const ok = {response: JSON.stringify(
    {normalized: 'عدس اصفر', tokens: ['عدس', 'اصفر'], changed: true})};
  const env = {AI_MAX_CONCURRENT: '1', AI_RATE_LIMIT_PER_MINUTE: '0',
    AI_TIMEOUT_MS: '100',
    AI: {run: async () => { await gate; return ok; }}};
  const w = worker();
  const req = () => new Request('https://x.invalid/api/ai', {
    method: 'POST', headers: {'content-type': 'application/json'},
    body: JSON.stringify({schemaVersion: 'kaffini-ai-0.1',
      task: 'normalize_arabic', payload: {text: 'عدس أصفر'}}),
  });
  const first = await (await w.fetch(req(), env)).json();
  assert.equal(first.fallbackReason, 'ai_timeout');
  const second = await (await w.fetch(req(), env)).json();
  assert.equal(second.fallbackReason, 'ai_busy',
    'timed-out model call still holds its slot until it settles');
  release();
  await new Promise((r) => setTimeout(r, 25));
  const third = await (await w.fetch(req(), env)).json();
  assert.equal(third.source, 'ai');
});

test('price client: oversized API body falls back, never buffered whole', async () => {
  const client = createPriceApiClient({
    baseUrl: 'https://x.invalid',
    bundledData: {generatedAt: '2026-12-27', method: 'fixture', prices: []},
    fetchImpl: async () => new Response(
      '{"x":"' + 'a'.repeat(2_200_000) + '"}',
      {headers: {'content-type': 'application/json'}}),
    now: () => new Date('2026-12-27T12:00:00Z'),
  });
  const res = await client.getPrices();
  assert.equal(res.source, 'bundled-fallback');
  assert.equal(res.fallbackReason, 'payload_too_large');
});
