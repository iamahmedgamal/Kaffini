// Lane J: price API / cache. All network and storage are injected
// fakes; the only real data read is the bundled extracted-prices.json,
// exactly as test/price-extract.test.mjs reads it. Synthetic rows below
// are test fixtures (seller "Fixture Mart", example.test URLs) — they
// never ship and are never presented as market prices.

import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {
  normalizePriceDataset,
  queryPrices,
  buildPriceManifest,
  priceRowFreshness,
} from '../src/price-api-core.mjs';
import {createPriceWorker, PRICE_KV_KEY} from '../worker/index.mjs';
import {
  createPriceApiClient,
  queryBundledPrices,
  PriceApiError,
} from '../src/price-api-client.mjs';

const bundled = JSON.parse(readFileSync(new URL('../data/extracted-prices.json', import.meta.url)));
const NOW = () => new Date('2026-12-27T12:00:00Z');

const row = (over = {}) => ({
  seller: 'Fixture Mart Egypt',
  ingredient: 'rice',
  productName: 'Fixture rice 1kg',
  priceEgp: 40,
  pack: '1 kg',
  sourceUrl: 'https://example.test/rice',
  sourceType: 'public_search_index',
  observedAt: '2026-12-20',
  validFrom: null,
  validTo: null,
  note: '',
  extractedAt: '2026-12-27',
  ...over,
});

const fixture = (prices) => ({generatedAt: '2026-12-27', method: 'fixture', prices});

// Fresh pricier vs stale cheaper: demotion must rank fresh first.
const demotionFixture = fixture([
  row({seller: 'Old Mart', priceEgp: 10, observedAt: '2026-01-01', sourceUrl: 'https://example.test/old'}),
  row({seller: 'Fresh Mart Egypt', priceEgp: 50, observedAt: '2026-12-26', sourceUrl: 'https://example.test/fresh'}),
  row({seller: 'Fresh Mart Egypt', ingredient: 'sugar', priceEgp: 30, observedAt: '2026-12-26', sourceUrl: 'https://example.test/sugar'}),
]);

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

// --- core -----------------------------------------------------------------

test('core: rows without seller/source/date/positive price are rejected, never invented', () => {
  const ds = normalizePriceDataset(fixture([
    row(),
    row({seller: ''}),
    row({sourceUrl: 'javascript:alert(1)'}),
    row({sourceUrl: null}),
    row({observedAt: '2026-02-30'}),
    row({priceEgp: 0}),
    row({priceEgp: -5}),
    row({observedAt: null}),
    'not-a-row',
  ]));
  assert.equal(ds.prices.length, 1);
  assert.equal(ds.rejected, 8);
  assert.equal(normalizePriceDataset(null).ok, false);
  assert.equal(normalizePriceDataset({nope: []}).prices.length, 0);
});

test('core: dedupe + datasetVersion is deterministic and changes with the data', () => {
  const a = normalizePriceDataset(fixture([row(), row()]));
  const b = normalizePriceDataset(fixture([row()]));
  assert.equal(a.prices.length, 1);
  assert.equal(a.datasetVersion, b.datasetVersion);
  const c = normalizePriceDataset(fixture([row({priceEgp: 41})]));
  assert.notEqual(c.datasetVersion, b.datasetVersion);
});

test('core: stale demotion — stale cheaper ranks below fresh, labelled, excludable', () => {
  const ds = normalizePriceDataset(demotionFixture);
  const all = queryPrices(ds, {ingredient: 'rice', asOf: '2026-12-27'});
  assert.deepEqual(all.prices.map((r) => r.seller), ['Fresh Mart Egypt', 'Old Mart']);
  assert.equal(all.prices[0].freshness, 'fresh');
  assert.equal(all.prices[1].freshness, 'stale');
  assert.equal(all.prices[1].demoted, true);
  assert.match(all.prices[1].sourceLabel.ar, /Old Mart · 2026-01-01 · سعر قديم/);
  assert.match(all.prices[1].sourceLabel.en, /old price/);
  for (const r of all.prices) assert.ok(r.sourceUrl && r.observedAt && r.seller);

  const freshOnly = queryPrices(ds, {ingredient: 'rice', asOf: '2026-12-27', includeStale: false});
  assert.deepEqual(freshOnly.prices.map((r) => r.seller), ['Fresh Mart Egypt']);

  // Expired flyer + future-dated rows are demoted too.
  assert.equal(priceRowFreshness(row({validTo: '2026-12-20'}), '2026-12-27').freshness, 'stale');
  assert.equal(priceRowFreshness(row({observedAt: '2027-01-01'}), '2026-12-27').freshness, 'unknown');
  assert.equal(priceRowFreshness(row({observedAt: '2026-11-27'}), '2026-12-27').freshness, 'fresh');
  assert.equal(priceRowFreshness(row({observedAt: '2026-11-26'}), '2026-12-27').freshness, 'stale');
});

test('core: seller substring + ingredient spelling + limit', () => {
  const ds = normalizePriceDataset(fixture([
    row({ingredient: 'cooking_oil'}),
    row({seller: 'Talabat Egypt (talabat mart)', ingredient: 'cooking_oil', sourceUrl: 'https://example.test/t'}),
  ]));
  assert.equal(queryPrices(ds, {ingredient: 'Cooking Oil', asOf: '2026-12-27'}).totalMatched, 2);
  assert.equal(queryPrices(ds, {seller: 'talabat', asOf: '2026-12-27'}).totalMatched, 1);
  assert.equal(queryPrices(ds, {seller: 'no-such-seller', asOf: '2026-12-27'}).totalMatched, 0);
  const limited = queryPrices(ds, {asOf: '2026-12-27', limit: 1});
  assert.equal(limited.prices.length, 1);
  assert.equal(limited.totalMatched, 2);
});

test('core: manifest counts, sellers, ingredients — deterministic', () => {
  const ds = normalizePriceDataset(demotionFixture);
  const m1 = buildPriceManifest(ds, {asOf: '2026-12-27'});
  const m2 = buildPriceManifest(ds, {asOf: '2026-12-27'});
  assert.deepEqual(m1, m2);
  assert.deepEqual(m1.counts, {total: 3, fresh: 2, stale: 1, unknown: 0, rejected: 0});
  assert.equal(m1.generatedAt, '2026-12-27');
  assert.equal(m1.staleAfterDays, 30);
  assert.deepEqual(m1.sellers.map((s) => s.name), ['Fresh Mart Egypt', 'Old Mart']);
  assert.deepEqual(m1.ingredients.map((s) => s.name), ['rice', 'sugar']);
});

// --- worker ---------------------------------------------------------------

test('worker: health/prices/manifest over bundled fallback, cache headers + ETag/304 + HEAD', async () => {
  const worker = createPriceWorker({bundledData: demotionFixture, now: NOW});

  const health = await worker.fetch(req('/api/health'), {});
  assert.equal(health.status, 200);
  assert.equal(health.headers.get('cache-control'), 'no-store');
  const healthBody = await health.json();
  assert.equal(healthBody.ok, true);
  assert.equal(healthBody.dataSource, 'bundled');
  assert.equal(healthBody.counts.total, 3);

  const prices = await worker.fetch(req('/api/prices?ingredient=rice'), {});
  assert.equal(prices.status, 200);
  assert.match(prices.headers.get('cache-control'),
    /public, max-age=300, s-maxage=3600, stale-while-revalidate=86400, stale-if-error=86400/);
  assert.equal(prices.headers.get('x-kaffini-data-source'), 'bundled');
  assert.ok(prices.headers.get('etag'));
  assert.ok(prices.headers.get('last-modified'));
  const body = await prices.json();
  assert.equal(body.count, 2);
  assert.equal(body.prices[0].seller, 'Fresh Mart Egypt'); // demotion over HTTP too
  assert.ok(body.prices.every((r) => r.sourceUrl && r.observedAt && r.sourceLabel.ar));

  const etag = prices.headers.get('etag');
  const revalidated = await worker.fetch(
    req('/api/prices?ingredient=rice', {headers: {'If-None-Match': etag}}), {});
  assert.equal(revalidated.status, 304);
  assert.equal(await revalidated.text(), '');

  const head = await worker.fetch(req('/api/prices?ingredient=rice', {method: 'HEAD'}), {});
  assert.equal(head.status, 200);
  assert.equal(await head.text(), '');
  assert.ok(Number(head.headers.get('content-length')) > 0);

  const manifest = await worker.fetch(req('/api/prices/manifest'), {});
  assert.match(manifest.headers.get('cache-control'), /s-maxage=300/);
  const manifestBody = await manifest.json();
  assert.equal(manifestBody.datasetVersion, body.datasetVersion);
  assert.equal(manifestBody.counts.fresh, 2);
});

test('worker: CORS preflight, 404, 405, 400s; no write route exists', async () => {
  const worker = createPriceWorker({bundledData: demotionFixture, now: NOW});
  const preflight = await worker.fetch(req('/api/prices', {method: 'OPTIONS'}), {});
  assert.equal(preflight.status, 204);
  assert.equal(preflight.headers.get('access-control-allow-origin'), '*');

  assert.equal((await worker.fetch(req('/api/nope'), {})).status, 404);
  const post = await worker.fetch(req('/api/prices', {method: 'POST'}), {});
  assert.equal(post.status, 405);
  assert.equal(post.headers.get('allow'), 'GET, HEAD, OPTIONS');

  for (const bad of ['/api/prices?limit=0', '/api/prices?limit=abc', '/api/prices?limit=99999',
    '/api/prices?includeStale=maybe', '/api/prices?asOf=2026-02-30']) {
    const res = await worker.fetch(req(bad), {});
    assert.equal(res.status, 400, bad);
    assert.equal((await res.json()).error.code, 'bad_request');
  }
  // Honest empty: unknown ingredient is 200 count 0, not an error/invention.
  const empty = await (await worker.fetch(req('/api/prices?ingredient=unobtainium'), {})).json();
  assert.equal(empty.count, 0);
  assert.deepEqual(empty.prices, []);
});

test('worker: KV override wins; broken/missing KV falls back to bundled and says so', async () => {
  const kvData = fixture([row({seller: 'KV Mart', sourceUrl: 'https://example.test/kv'})]);
  const worker = createPriceWorker({bundledData: demotionFixture, now: NOW});

  const kvRes = await worker.fetch(req('/api/prices'),
    {PRICES_KV: fakeKv({[PRICE_KV_KEY]: kvData})});
  const kvBody = await kvRes.json();
  assert.equal(kvBody.dataSource, 'kv');
  assert.deepEqual(kvBody.prices.map((r) => r.seller), ['KV Mart']);

  const broken = createPriceWorker({bundledData: demotionFixture, now: NOW});
  const brokenBody = await (await broken.fetch(req('/api/prices'),
    {PRICES_KV: fakeKv({[PRICE_KV_KEY]: {prices: [{seller: 'x'}]}})})).json();
  assert.equal(brokenBody.dataSource, 'bundled');
  assert.equal(brokenBody.fallbackReason, 'kv_dataset_empty_or_invalid');
  assert.equal(brokenBody.count, 3);

  const missing = createPriceWorker({bundledData: demotionFixture, now: NOW});
  const missingBody = await (await missing.fetch(req('/api/health'),
    {PRICES_KV: fakeKv({})})).json();
  assert.equal(missingBody.dataSource, 'bundled');
  assert.equal(missingBody.fallbackReason, 'kv_key_missing');
});

test('worker: R2 override when KV absent', async () => {
  const r2Data = fixture([row({seller: 'R2 Mart', sourceUrl: 'https://example.test/r2'})]);
  const worker = createPriceWorker({bundledData: demotionFixture, now: NOW});
  const env = {
    PRICES_R2: {
      async get(key) {
        assert.equal(key, PRICE_KV_KEY);
        return {text: async () => JSON.stringify(r2Data)};
      },
    },
  };
  const body = await (await worker.fetch(req('/api/prices'), env)).json();
  assert.equal(body.dataSource, 'r2');
  assert.deepEqual(body.prices.map((r) => r.seller), ['R2 Mart']);
});

test('worker: edge cache put then match (injected caches.default shape)', async () => {
  const store = new Map();
  const cacheImpl = {
    async match(request) { return store.get(request.url)?.clone() ?? undefined; },
    async put(request, response) { store.set(request.url, response); },
  };
  const worker = createPriceWorker({bundledData: demotionFixture, now: NOW, cacheImpl});
  const first = await worker.fetch(req('/api/prices?seller=fresh&ingredient=rice'), {});
  assert.equal(first.status, 200);
  await first.json();
  assert.equal(store.size, 1);
  // Same params, different order: canonical key hits the same entry.
  const second = await worker.fetch(req('/api/prices?ingredient=rice&seller=fresh'), {});
  assert.equal(second.status, 200);
  assert.equal((await second.json()).count, 1);
  assert.equal(store.size, 1);
});

test('worker: scheduled with refresh disabled validates, bookkeeps to KV, warms cache, writes no prices', async () => {
  const kv = fakeKv({[PRICE_KV_KEY]: demotionFixture});
  const warmed = [];
  const worker = createPriceWorker({
    bundledData: demotionFixture,
    now: NOW,
    logger: {log() {}, warn() {}},
    fetchImpl: async (url) => { warmed.push(url); return {ok: true}; },
  });
  const summary = await worker.scheduled(
    {cron: '17 4,10,16,22 * * 1,4'},
    {PRICES_KV: kv, SELF_URL: 'https://kaffini-prices.test/', PRICE_REFRESH_ENABLED: '0'},
    {},
  );
  assert.equal(summary.refresh.enabled, false);
  assert.equal(summary.refresh.ran, false);
  assert.equal(summary.kvDatasetWritten, false);
  assert.equal(summary.ok, true);
  assert.equal(summary.dataSource, 'kv');
  assert.equal(summary.counts.total, 3);
  assert.equal(summary.kvBookkeeping, true);
  assert.equal(summary.cacheWarmed, true);
  assert.deepEqual(warmed, ['https://kaffini-prices.test/api/prices/manifest']);
  assert.ok(kv.store['manifest.json']);
  const storedCron = JSON.parse(kv.store['last-cron.json']);
  assert.equal(storedCron.kvBookkeeping, true);
  assert.equal(storedCron.cacheWarmed, true);
  // The prices key is exactly what the coordinator put there: untouched.
  assert.equal(kv.store[PRICE_KV_KEY], demotionFixture);
});

test('worker: scheduled with no bindings still validates bundled data', async () => {
  const worker = createPriceWorker({
    bundledData: demotionFixture, now: NOW, logger: {log() {}, warn() {}},
  });
  const summary = await worker.scheduled({}, {PRICE_REFRESH_ENABLED: '0'}, {});
  assert.equal(summary.ok, true);
  assert.equal(summary.dataSource, 'bundled');
  assert.equal(summary.kvBookkeeping, false);
  assert.equal(summary.cacheWarmed, false);
});

// --- client ---------------------------------------------------------------

const apiPricesBody = () => queryBundledPrices(demotionFixture, {ingredient: 'rice'}, {now: NOW});
const jsonFetch = (body, {status = 200, etag = '"abc"'} = {}) => async () => new Response(
  JSON.stringify(body),
  {status, headers: {'Content-Type': 'application/json', ETag: etag}},
);

test('client: API answer is validated and labelled source=api', async () => {
  const client = createPriceApiClient({
    baseUrl: 'https://kaffini-prices.test/', bundledData: demotionFixture,
    fetchImpl: jsonFetch(apiPricesBody()), now: NOW,
  });
  const res = await client.getPrices({ingredient: 'rice'});
  assert.equal(res.source, 'api');
  assert.equal(res.count, 2);
  assert.ok(res.prices.every((r) => r.sourceUrl && r.observedAt));
});

test('client: deterministic bundled fallback on network/http/invalid/schema failure', async () => {
  const failures = [
    ['network_error', async () => { throw new Error('offline'); }],
    ['http_503', jsonFetch({nope: true}, {status: 503})],
    ['invalid_json', async () => new Response('<html>nope</html>', {status: 200})],
    ['schema_mismatch', jsonFetch({schema: 'other', ok: true, prices: []})],
    // Rows present but every one lacks provenance: broken, not empty.
    ['schema_mismatch', jsonFetch({
      schema: 'kaffini-price-api-1', ok: true,
      prices: [{seller: 'x', ingredient: 'rice', priceEgp: 1}],
    })],
  ];
  for (const [reason, fetchImpl] of failures) {
    const client = createPriceApiClient({
      baseUrl: 'https://kaffini-prices.test', bundledData: demotionFixture,
      fetchImpl, now: NOW,
    });
    const res = await client.getPrices({ingredient: 'rice'});
    assert.equal(res.source, 'bundled-fallback', reason);
    assert.equal(res.fallbackReason, reason);
    assert.deepEqual(res.prices.map((r) => r.seller), ['Fresh Mart Egypt', 'Old Mart']);
    // Deterministic: a second identical call is byte-identical.
    const again = await client.getPrices({ingredient: 'rice'});
    assert.equal(JSON.stringify(again), JSON.stringify(res));
  }
});

test('client: honest empty API result is not masked by bundled fallback', async () => {
  const empty = {...apiPricesBody(), prices: [], count: 0, totalMatched: 0};
  const client = createPriceApiClient({
    baseUrl: 'https://kaffini-prices.test', bundledData: demotionFixture,
    fetchImpl: jsonFetch(empty), now: NOW,
  });
  const res = await client.getPrices({ingredient: 'unobtainium'});
  assert.equal(res.source, 'api');
  assert.equal(res.count, 0);
});

test('client: no baseUrl = bundled mode; no bundled + failure = typed throw', async () => {
  const offline = createPriceApiClient({bundledData: demotionFixture, now: NOW});
  const res = await offline.getPrices({ingredient: 'rice'});
  assert.equal(res.source, 'bundled');
  assert.equal(res.count, 2);
  assert.equal((await offline.getManifest()).counts.total, 3);
  assert.equal((await offline.getHealth()).ok, false);

  const bare = createPriceApiClient({
    baseUrl: 'https://kaffini-prices.test',
    fetchImpl: async () => { throw new Error('offline'); }, now: NOW,
  });
  await assert.rejects(() => bare.getPrices({}), PriceApiError);
  assert.equal((await bare.getHealth()).ok, false);
});

test('client: in-memory TTL cache + ETag revalidation (304 reuses body)', async () => {
  let calls = 0;
  let clock = new Date('2026-12-27T12:00:00Z');
  const fetchImpl = async (url, init) => {
    calls += 1;
    if (init.headers['If-None-Match'] === '"abc"') {
      return new Response(null, {status: 304, headers: {ETag: '"abc"'}});
    }
    return new Response(JSON.stringify(apiPricesBody()),
      {status: 200, headers: {'Content-Type': 'application/json', ETag: '"abc"'}});
  };
  const client = createPriceApiClient({
    baseUrl: 'https://kaffini-prices.test', bundledData: demotionFixture,
    fetchImpl, now: () => clock, cacheTtlMs: 60_000,
  });
  await client.getPrices({ingredient: 'rice'});
  const cached = await client.getPrices({ingredient: 'rice'});
  assert.equal(calls, 1);
  assert.equal(cached.fromCache, true);
  clock = new Date(clock.getTime() + 61_000); // past TTL: revalidate
  const revalidated = await client.getPrices({ingredient: 'rice'});
  assert.equal(calls, 2);
  assert.equal(revalidated.fromCache, true);
  assert.equal(revalidated.count, 2);
});

test('client: timeout aborts and falls back with reason=timeout', async () => {
  const fetchImpl = (url, init) => new Promise((resolve, reject) => {
    init.signal.addEventListener('abort', () => {
      const err = new Error('aborted');
      err.name = 'AbortError';
      reject(err);
    });
  });
  const client = createPriceApiClient({
    baseUrl: 'https://kaffini-prices.test', bundledData: demotionFixture,
    fetchImpl, now: NOW, timeoutMs: 10,
  });
  const res = await client.getPrices({ingredient: 'rice'});
  assert.equal(res.source, 'bundled-fallback');
  assert.equal(res.fallbackReason, 'timeout');
});

// --- real bundled dataset ---------------------------------------------------

test('real dataset: worker serves all 291 extracted rows with source+date, stale demoted', async () => {
  const worker = createPriceWorker({bundledData: bundled, now: NOW});
  const manifest = await (await worker.fetch(req('/api/prices/manifest'), {})).json();
  assert.equal(manifest.counts.total, bundled.prices.length);
  assert.equal(manifest.counts.rejected, 0);
  assert.ok(manifest.counts.fresh > 100 && manifest.counts.stale > 0,
    JSON.stringify(manifest.counts));
  assert.ok(manifest.sellers.length >= 13);

  const rice = await (await worker.fetch(req('/api/prices?ingredient=rice'), {})).json();
  assert.ok(rice.count > 0);
  for (const r of rice.prices) {
    assert.ok(r.seller && r.sourceUrl && r.observedAt && r.priceEgp > 0, JSON.stringify(r));
    assert.match(r.sourceLabel.ar, /· 20\d\d-\d\d-\d\d/);
  }
  // Demotion invariant over real data: no stale row before a fresh row.
  const tiers = rice.prices.map((r) => (r.freshness === 'fresh' ? 0 : 1));
  assert.deepEqual(tiers, [...tiers].sort());
  // Amazon.eg rows are old crawl (docs/PRICE-EXTRACTION.md): all stale.
  const amazon = await (await worker.fetch(req('/api/prices?seller=amazon'), {})).json();
  assert.ok(amazon.count > 0 && amazon.prices.every((r) => r.freshness === 'stale'));

  // Bundled fallback through the client equals the Worker's answer rows.
  const client = createPriceApiClient({bundledData: bundled, now: NOW});
  const offlineRice = await client.getPrices({ingredient: 'rice'});
  assert.deepEqual(offlineRice.prices, rice.prices);
  assert.equal(offlineRice.datasetVersion, rice.datasetVersion);
});
