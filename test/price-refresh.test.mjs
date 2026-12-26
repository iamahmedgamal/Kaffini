import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DAY_MS, HOUR_MS, LIVE_CLAIM_ALLOWED, MANIFEST_MIN_INTERVAL_MS,
  SELLER_TTL_DAYS, DEFAULT_TTL_DAYS, ttlMsForSeller, freshnessOf, isDemoted,
  pickDisplayPrice, refreshLabel, diffManifest, planRefresh, validateRows,
  backoffMs, createPriceRefresher,
} from '../src/price-refresh.mjs';

const T0 = Date.parse('2026-12-27T12:00:00Z');
const row = (seller, observedAt, priceEgp = 50, extra = {}) => ({
  seller, ingredient: 'rice', priceEgp,
  sourceUrl: 'https://example.invalid/p', observedAt, ...extra,
});
const manifest = (sellers, version = 'm1') => ({
  version, generatedAt: '2026-12-27T00:00:00Z',
  sellers: Object.fromEntries(Object.entries(sellers)
    .map(([s, v]) => [s, { version: v, updatedAt: '2026-12-27', rowCount: 1 }])),
});

test('TTL is per seller: app/mart fast, supermarket mid, flyer slow, default mid', () => {
  assert.equal(SELLER_TTL_DAYS['Breadfast'], 2);
  assert.equal(SELLER_TTL_DAYS['Carrefour Egypt'], 5);
  assert.equal(SELLER_TTL_DAYS['BIM Egypt'], 7);
  assert.equal(ttlMsForSeller('Breadfast'), 2 * DAY_MS);
  assert.equal(ttlMsForSeller('Some New Seller'), DEFAULT_TTL_DAYS * DAY_MS);
  // every seller named in PRICE-EXTRACTION.md has an explicit TTL
  for (const s of ['Carrefour Egypt', 'Spinneys Egypt', 'Talabat Egypt', 'Breadfast',
    'Rabbit', 'Noon Egypt', 'Amazon.eg', 'Kheir Zaman', 'BIM Egypt', 'Kazyon',
    'Metro Market Egypt', 'Seoudi Market', 'InstaShop Egypt']) {
    assert.ok(s in SELLER_TTL_DAYS, s);
  }
});

test('freshness: fresh within TTL, stale in grace, expired beyond, per seller', () => {
  const at = (seller, ageDays) => freshnessOf(
    { seller, observedAt: new Date(T0 - ageDays * DAY_MS).toISOString() }, T0);
  assert.equal(at('Breadfast', 2), 'fresh'); // boundary: age == TTL
  assert.equal(at('Breadfast', 3), 'stale'); // past 2d TTL, demoted
  assert.equal(at('Breadfast', 6), 'stale'); // grace = 3x TTL
  assert.equal(at('Breadfast', 7), 'expired');
  assert.equal(at('Carrefour Egypt', 3), 'fresh'); // same age, longer TTL
  assert.equal(at('BIM Egypt', 7), 'fresh');
  assert.equal(at('BIM Egypt', 22), 'expired');
});

test('freshness: expired flyer, future date and garbage are never fresh', () => {
  assert.equal(freshnessOf(row('BIM Egypt', '2026-12-26', 50, { validTo: '2026-12-20' }), T0), 'expired');
  assert.equal(freshnessOf(row('Breadfast', '2027-01-05'), T0), 'unknown');
  assert.equal(freshnessOf(row('Breadfast', 'not-a-date'), T0), 'unknown');
  assert.equal(freshnessOf(null, T0), 'unknown');
  assert.equal(isDemoted(row('Breadfast', '2026-12-20'), T0), true);
  assert.equal(isDemoted(row('Breadfast', '2026-12-27'), T0), false);
});

test('demotion: stale cheaper price does not beat a fresh price', () => {
  const rows = [
    row('Breadfast', '2026-12-20', 30), // stale (7d > 2d TTL... expired), cheaper
    row('Carrefour Egypt', '2026-12-26', 45), // fresh
  ];
  const pick = pickDisplayPrice(rows, 'rice', T0);
  assert.equal(pick.row.seller, 'Carrefour Egypt');
  assert.equal(pick.demoted, false);
  assert.equal(pick.basis, 'fresh-observation');
});

test('last-known: no fresh row -> most recent demoted row, not cheapest', () => {
  const rows = [
    row('Breadfast', '2026-12-10', 30),
    row('Carrefour Egypt', '2026-12-15', 45),
  ];
  const pick = pickDisplayPrice(rows, 'rice', T0);
  assert.equal(pick.row.seller, 'Carrefour Egypt');
  assert.equal(pick.demoted, true);
  assert.equal(pick.basis, 'last-known');
  assert.deepEqual(pickDisplayPrice(rows, 'lentils', T0),
    { row: null, demoted: true, basis: 'none' });
  assert.equal(pickDisplayPrice(null, 'rice', T0).row, null);
});

test('no fake live claim: labels carry seller + date, never live/now wording', () => {
  assert.equal(LIVE_CLAIM_ALLOWED, false);
  const fresh = refreshLabel(row('Breadfast', '2026-12-27'), T0);
  const stale = refreshLabel(row('Breadfast', '2026-12-20'), T0);
  const staleEn = refreshLabel(row('Breadfast', '2026-12-20'), T0, 'en');
  for (const label of [fresh, stale, staleEn]) {
    assert.match(label, /Breadfast/);
    assert.match(label, /2026-12-/);
    assert.doesNotMatch(label, /live|مباشر|الآن|دلوقتي/i);
  }
  assert.match(stale, /آخر سعر معروف/);
  assert.match(staleEn, /last known/);
  assert.equal(refreshLabel(null, T0), 'سعر افتراضي');
  assert.equal(refreshLabel(null, T0, 'en'), 'Fictional price');
});

test('manifest diff: changed / unchanged / removed / version', () => {
  const diff = diffManifest(
    manifest({ 'Breadfast': 'v1', 'Rabbit': 'v1', 'Kazyon': 'v1' }, 'm1'),
    manifest({ 'Breadfast': 'v2', 'Rabbit': 'v1', 'BIM Egypt': 'v1' }, 'm2'),
  );
  assert.deepEqual(diff.changed, ['BIM Egypt', 'Breadfast']);
  assert.deepEqual(diff.unchanged, ['Rabbit']);
  assert.deepEqual(diff.removed, ['Kazyon']);
  assert.equal(diff.versionChanged, true);
  assert.equal(diffManifest(null, manifest({})).versionChanged, true);
  assert.deepEqual(diffManifest(manifest({}), manifest({})).changed, []);
});

test('plan: fresh+same version fetches nothing; stale or changed fetches', () => {
  const cache = {
    'Breadfast': { version: 'v1', fetchedAt: T0 - DAY_MS, rows: [row('Breadfast', '2026-12-26')] },
    'Rabbit': { version: 'v1', fetchedAt: T0 - 4 * DAY_MS, rows: [row('Rabbit', '2026-12-23')] },
    'Carrefour Egypt': { version: 'v1', fetchedAt: T0 - DAY_MS, rows: [row('Carrefour Egypt', '2026-12-26')] },
  };
  const plan = planRefresh({
    cache, nowMs: T0,
    manifest: manifest({ 'Breadfast': 'v1', 'Rabbit': 'v1', 'Carrefour Egypt': 'v2', 'BIM Egypt': 'v1' }),
  });
  assert.deepEqual(plan.fetchSellers, ['BIM Egypt', 'Carrefour Egypt', 'Rabbit']);
  assert.deepEqual(plan.fresh, ['Breadfast', 'Carrefour Egypt']);
  assert.deepEqual(plan.serveStale, ['Rabbit']); // served while revalidating
});

test('plan: offline defers fetches but still serves stale; backoff respected', () => {
  const cache = {
    'Rabbit': {
      version: 'v1', fetchedAt: T0 - 4 * DAY_MS,
      rows: [row('Rabbit', '2026-12-23')], nextRetryAt: T0 + HOUR_MS,
    },
  };
  const off = planRefresh({ cache, manifest: manifest({ 'Rabbit': 'v1' }), nowMs: T0, online: false });
  assert.deepEqual(off.fetchSellers, []);
  assert.deepEqual(off.serveStale, ['Rabbit']);
  const on = planRefresh({ cache, manifest: manifest({ 'Rabbit': 'v1' }), nowMs: T0 });
  assert.deepEqual(on.fetchSellers, []);
  assert.deepEqual(on.backedOff, ['Rabbit']);
  // a manifest version change overrides backoff: new data, one try
  const changed = planRefresh({ cache, manifest: manifest({ 'Rabbit': 'v2' }), nowMs: T0 });
  assert.deepEqual(changed.fetchSellers, ['Rabbit']);
});

test('validateRows rejects wrong seller, bad price, no source, future date', () => {
  const { accepted, rejected } = validateRows([
    row('Breadfast', '2026-12-27'),
    row('Rabbit', '2026-12-27'),
    row('Breadfast', '2026-12-27', 0),
    row('Breadfast', '2026-12-27', 50, { sourceUrl: '' }),
    row('Breadfast', '2027-02-01'),
    null,
  ], 'Breadfast', T0);
  assert.equal(accepted.length, 1);
  assert.equal(rejected.length, 5);
  assert.deepEqual(validateRows(undefined, 'Breadfast', T0), { accepted: [], rejected: [] });
});

test('backoff doubles hourly and caps at a day', () => {
  assert.equal(backoffMs(1), HOUR_MS);
  assert.equal(backoffMs(2), 2 * HOUR_MS);
  assert.equal(backoffMs(5), 16 * HOUR_MS);
  assert.equal(backoffMs(9), DAY_MS);
});

// ---- refresher with injected fetch/clock ---------------------------------

function harness({ online = true, manifestImpl, sellerImpl, store } = {}) {
  let now = T0;
  const calls = { manifest: 0, sellers: [] };
  const refresher = createPriceRefresher({
    clock: () => now,
    online: () => online,
    store,
    fetchManifest: async () => { calls.manifest += 1; return manifestImpl(); },
    fetchSeller: async (s) => { calls.sellers.push(s); return sellerImpl(s); },
  });
  return { refresher, calls, advance: (ms) => { now += ms; } };
}

test('open: manifest checked once, only changed/stale sellers fetched', async () => {
  const { refresher, calls } = harness({
    manifestImpl: () => manifest({ 'Breadfast': 'v1', 'Rabbit': 'v1' }),
    sellerImpl: (s) => ({ version: 'v1', rows: [row(s, '2026-12-27')] }),
  });
  const first = await refresher.refresh('open');
  assert.equal(first.checkedManifest, true);
  assert.deepEqual(first.updated.sort(), ['Breadfast', 'Rabbit']);
  assert.equal(first.served.rows.length, 2);
  assert.equal(first.served.liveClaimAllowed, false);

  // second open inside min interval: no manifest hit, nothing stale
  const second = await refresher.refresh('open');
  assert.equal(second.checkedManifest, false);
  assert.equal(calls.manifest, 1);
  assert.deepEqual(second.updated, []);
});

test('manifest-only-on-open: timer/background triggers are refused, no fetch', async () => {
  const { refresher, calls } = harness({
    manifestImpl: () => manifest({ 'Breadfast': 'v1' }),
    sellerImpl: (s) => ({ version: 'v1', rows: [row(s, '2026-12-27')] }),
  });
  for (const trigger of ['timer', 'interval', 'background', 'push']) {
    const r = await refresher.refresh(trigger);
    assert.equal(r.refused, 'manifest-only-on-open', trigger);
  }
  assert.equal(calls.manifest, 0);
  assert.deepEqual(calls.sellers, []);
  // manual is the explicit user escape hatch and bypasses the throttle
  await refresher.refresh('open');
  const manual = await refresher.refresh('manual');
  assert.equal(manual.checkedManifest, true);
  assert.equal(calls.manifest, 2);
});

test('stale-while-revalidate: stale served synchronously, then refreshed', async () => {
  let version = 'v1';
  const { refresher, advance } = harness({
    manifestImpl: () => manifest({ 'Breadfast': version }, version),
    sellerImpl: (s) => ({ version, rows: [row(s, '2026-12-27', version === 'v1' ? 50 : 55)] }),
  });
  await refresher.refresh('open');
  advance(3 * DAY_MS); // Breadfast TTL is 2d -> stale, still served
  const served = refresher.serve();
  assert.equal(served.rows[0].priceEgp, 50);
  assert.equal(served.bySeller['Breadfast'].freshness, 'stale');
  assert.equal(served.bySeller['Breadfast'].fetchedDate, '2026-12-27');

  version = 'v2';
  const r = await refresher.refresh('open');
  assert.deepEqual(r.revalidating, ['Breadfast']);
  assert.deepEqual(r.updated, ['Breadfast']);
  assert.equal(r.served.rows[0].priceEgp, 55);
  assert.equal(r.served.bySeller['Breadfast'].freshness, 'fresh');
});

test('offline: last-known served with date, zero network attempts', async () => {
  const store = {
    data: {
      manifest: manifest({ 'Breadfast': 'v1' }), manifestCheckedAt: T0 - DAY_MS,
      cache: { 'Breadfast': { version: 'v1', fetchedAt: T0 - 10 * DAY_MS, rows: [row('Breadfast', '2026-12-17')], failureCount: 0, nextRetryAt: null } },
    },
    load() { return this.data; }, save(s) { this.data = s; },
  };
  const { refresher, calls } = harness({
    online: false, store,
    manifestImpl: () => { throw new Error('must not be called'); },
    sellerImpl: () => { throw new Error('must not be called'); },
  });
  const r = await refresher.refresh('open');
  assert.equal(r.offline, true);
  assert.equal(calls.manifest, 0);
  assert.equal(r.served.basis, 'cache-offline');
  assert.equal(r.served.rows.length, 1);
  assert.equal(r.served.bySeller['Breadfast'].freshness, 'expired'); // demoted
  assert.match(refreshLabel(r.served.rows[0], T0), /آخر سعر معروف 2026-12-17/);
});

test('manifest failure: cache served, no seller fetch storm', async () => {
  const { refresher, calls } = harness({
    manifestImpl: () => { throw new Error('network down'); },
    sellerImpl: (s) => ({ version: 'v1', rows: [row(s, '2026-12-27')] }),
  });
  const r = await refresher.refresh('open');
  assert.equal(r.manifestError, 'network down');
  assert.deepEqual(calls.sellers, []);
  assert.equal(r.served.basis, 'empty');
});

test('seller failure keeps last-known, sets backoff, next open skips it', async () => {
  let fail = false;
  const { refresher, advance, calls } = harness({
    manifestImpl: () => manifest({ 'Breadfast': 'v1' }),
    sellerImpl: (s) => {
      if (fail) throw new Error('403');
      return { version: 'v1', rows: [row(s, '2026-12-27', 50)] };
    },
  });
  await refresher.refresh('open');
  advance(3 * DAY_MS);
  fail = true;
  const r = await refresher.refresh('manual');
  assert.deepEqual(r.failed, [{ seller: 'Breadfast', error: '403' }]);
  assert.equal(r.served.rows[0].priceEgp, 50); // last-known untouched
  const entry = refresher.getState().cache['Breadfast'];
  assert.equal(entry.failureCount, 1);
  assert.ok(entry.nextRetryAt > T0 + 3 * DAY_MS);

  const before = calls.sellers.length;
  const again = await refresher.refresh('manual');
  assert.deepEqual(again.skippedBackoff, ['Breadfast']);
  assert.equal(calls.sellers.length, before); // not hammered
});

test('empty/invalid pack never wipes the cache', async () => {
  let pack = (s) => ({ version: 'v1', rows: [row(s, '2026-12-27', 50)] });
  const { refresher, advance } = harness({
    manifestImpl: () => manifest({ 'Breadfast': 'v2' }),
    sellerImpl: (s) => pack(s),
  });
  await refresher.refresh('open');
  advance(3 * DAY_MS);
  pack = () => ({ version: 'v2', rows: [] });
  const r = await refresher.refresh('manual');
  assert.equal(r.failed[0].error, 'empty-or-invalid-pack');
  assert.equal(r.served.rows.length, 1);
  assert.equal(r.served.rows[0].priceEgp, 50);
});

test('concurrent opens coalesce into one manifest check', async () => {
  const { refresher, calls } = harness({
    manifestImpl: () => manifest({ 'Breadfast': 'v1' }),
    sellerImpl: (s) => ({ version: 'v1', rows: [row(s, '2026-12-27')] }),
  });
  const [a, b] = await Promise.all([refresher.refresh('open'), refresher.refresh('open')]);
  assert.equal(calls.manifest, 1);
  assert.equal(a, b);
});

test('store persistence: state saved and reloaded by a new refresher', async () => {
  const store = {
    data: null,
    load() { return this.data; }, save(s) { this.data = s; },
  };
  const deps = {
    manifestImpl: () => manifest({ 'Breadfast': 'v1' }),
    sellerImpl: (s) => ({ version: 'v1', rows: [row(s, '2026-12-27')] }),
    store,
  };
  await harness(deps).refresher.refresh('open');
  assert.ok(store.data.cache['Breadfast']);
  const reloaded = harness(deps).refresher;
  assert.equal(reloaded.serve().rows.length, 1);
  assert.equal(reloaded.serve().bySeller['Breadfast'].freshness, 'fresh');
});

test('removed seller is reported; its cache stays as dated last-known', async () => {
  let sellers = { 'Breadfast': 'v1', 'Kazyon': 'v1' };
  const { refresher, advance } = harness({
    manifestImpl: () => manifest(sellers),
    sellerImpl: (s) => ({ version: 'v1', rows: [row(s, '2026-12-27')] }),
  });
  await refresher.refresh('open');
  sellers = { 'Breadfast': 'v1' };
  advance(MANIFEST_MIN_INTERVAL_MS + 1);
  const r = await refresher.refresh('open');
  assert.deepEqual(r.removed, ['Kazyon']);
  assert.equal(r.served.rows.length, 2); // not silently deleted
});
