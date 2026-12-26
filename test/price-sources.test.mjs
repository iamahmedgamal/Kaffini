import test from 'node:test';
import assert from 'node:assert/strict';
import {
  SELLERS, getSeller, fetchEnabled, hostAllowed, sellerDue, dueSellers,
  blockedUntil, classifyHttpOutcome, planRequests, validateRow, mergePrices,
  rowFreshness, parseStructuredPrices, getAdapter,
} from '../src/price-sources.mjs';
import { runExtraction, parseArgs } from '../scripts/extract-prices.mjs';

const NOW = '2026-12-27T03:00:00.000Z';
const EXPECTED_IDS = [
  'amazon-eg', 'noon', 'carrefour', 'kheir-zaman', 'bim', 'breadfast',
  'talabat', 'rabbit', 'instashop', 'spinneys', 'seoudi', 'metro', 'kazyon',
];

const row = (over = {}) => ({
  seller: 'Carrefour Egypt', ingredient: 'rice', productName: 'Rice 1 kg',
  priceEgp: 40, pack: '1 kg',
  sourceUrl: 'https://www.carrefouregypt.com/rice-1kg',
  sourceType: 'public_seller_page', observedAt: '2026-12-26',
  validFrom: null, validTo: null, note: '', extractedAt: '2026-12-26',
  ...over,
});

test('registry: exactly the 13 sellers, public-only, sane cadence/TTL/rate', () => {
  assert.deepEqual(SELLERS.map((s) => s.id), EXPECTED_IDS);
  for (const s of SELLERS) {
    assert.equal(s.publicOnly, true, s.id);
    assert.equal(s.requiresLogin, false, s.id);
    assert.deepEqual([...s.stopOnStatus], [401, 403, 429], s.id);
    assert.ok(s.cadenceHours >= 24 && s.cadenceHours <= 168, s.id);
    assert.ok(s.ttlDays >= 7 && s.ttlDays <= 14, s.id);
    assert.equal(s.rateLimit.concurrency, 1, s.id);
    assert.ok(s.rateLimit.minIntervalMs >= 3000, s.id);
    assert.ok(s.rateLimit.maxRequestsPerRun <= 30, s.id);
  }
});

test('fetch stays off where no public host is verified (fail-closed)', () => {
  for (const id of ['kheir-zaman', 'bim', 'metro', 'instashop']) {
    assert.equal(fetchEnabled(getSeller(id)), false, id);
  }
  for (const id of ['amazon-eg', 'noon', 'carrefour', 'talabat', 'spinneys', 'seoudi', 'kazyon', 'breadfast', 'rabbit']) {
    assert.equal(fetchEnabled(getSeller(id)), true, id);
  }
  // Breadfast/Rabbit are app-only: indirect comparison host only, no direct host.
  assert.deepEqual([...getSeller('breadfast').directHosts], []);
  assert.deepEqual([...getSeller('rabbit').directHosts], []);
});

test('aliases resolve, including Talabat grocer variants', () => {
  assert.equal(getSeller('Amazon.eg').id, 'amazon-eg');
  assert.equal(getSeller('Noon Minutes Egypt').id, 'noon');
  assert.equal(getSeller('Talabat Egypt (talabat mart)').id, 'talabat');
  assert.equal(getSeller('Metro Market Egypt').id, 'metro');
  assert.equal(getSeller('no-such-seller'), null);
});

test('host allowlist: https + listed host/subdomain only', () => {
  const noon = getSeller('noon');
  assert.ok(hostAllowed(noon, 'https://minutes.noon.com/item'));
  assert.ok(hostAllowed(noon, 'https://www.noon.com/item'));
  assert.ok(!hostAllowed(noon, 'http://www.noon.com/item'));
  assert.ok(!hostAllowed(noon, 'https://noon.com.evil.example/item'));
  assert.ok(!hostAllowed(noon, 'https://user:pass@www.noon.com/item'));
  assert.ok(!hostAllowed(getSeller('bim'), 'https://example.com/flyer'));
});

test('scheduling: cadence gate, never-run due, blocked cooldown wins', () => {
  const carrefour = getSeller('carrefour'); // 48h cadence
  assert.equal(sellerDue(carrefour, undefined, NOW).due, true);
  assert.equal(sellerDue(carrefour, { lastRunAt: '2026-12-26T03:00:00Z' }, NOW).due, false);
  assert.equal(sellerDue(carrefour, { lastRunAt: '2026-12-25T03:00:00Z' }, NOW).due, true);
  const blocked = sellerDue(carrefour, {
    lastRunAt: '2026-12-20T03:00:00Z', blockedUntil: '2026-12-28T03:00:00Z',
  }, NOW);
  assert.deepEqual([blocked.due, blocked.reason], [false, 'blocked-cooldown']);
  assert.equal(sellerDue(getSeller('instashop'), undefined, NOW).due, false);
  assert.equal(dueSellers({ sellers: {} }, NOW).length, 13);
});

test('block cooldown: at least a day/cadence, escalates, Retry-After only lengthens', () => {
  const noon = getSeller('noon'); // 24h cadence
  assert.equal(blockedUntil(noon, NOW, 1), '2026-12-28T03:00:00.000Z');
  assert.equal(blockedUntil(noon, NOW, 2), '2026-12-29T03:00:00.000Z');
  assert.equal(blockedUntil(noon, NOW, 1, 3600000), '2026-12-28T03:00:00.000Z');
  assert.equal(blockedUntil(getSeller('kazyon'), NOW, 1), '2027-01-03T03:00:00.000Z'); // weekly cadence
});

test('stop-on-block classification: 401/403/429/captcha stop, 404 skips, 5xx defers', () => {
  for (const status of [401, 403, 429, 503]) {
    assert.equal(classifyHttpOutcome(status).action, 'stop-seller', String(status));
  }
  assert.equal(classifyHttpOutcome(404).action, 'skip-target');
  assert.equal(classifyHttpOutcome(200, { bodyText: '<html>rice 40 EGP</html>' }).action, 'ok');
  assert.equal(
    classifyHttpOutcome(200, { bodyText: 'Please complete the captcha' }).action,
    'stop-seller',
  );
  assert.equal(classifyHttpOutcome(429, { headers: { 'retry-after': '120' } }).retryAfterMs, 120000);
});

test('request plan: sequential spacing and per-run cap with deferral', () => {
  const seller = getSeller('carrefour');
  const targets = Array.from({ length: 30 }, (_, i) => ({ url: `https://x/${i}` }));
  const { planned, deferred } = planRequests(seller, targets);
  assert.equal(planned.length, seller.rateLimit.maxRequestsPerRun);
  assert.equal(deferred.length, 30 - planned.length);
  assert.equal(planned[1].offsetMs, seller.rateLimit.minIntervalMs);
  assert.equal(planned[2].offsetMs, 2 * seller.rateLimit.minIntervalMs);
});

test('validation is fail-closed: no source/date/EGP price, no row', () => {
  assert.ok(validateRow(row(), { nowIso: NOW }).ok);
  const bad = [
    row({ seller: 'Invented Mart' }),
    row({ priceEgp: 0 }),
    row({ priceEgp: Number.NaN }),
    row({ currency: 'USD' }),
    row({ sourceUrl: '' }),
    row({ sourceUrl: 'http://www.carrefouregypt.com/rice' }),
    row({ observedAt: 'not-a-date' }),
    row({ observedAt: '2027-06-01' }),
    row({ pack: '' }),
    row({ sourceType: 'private_app_api' }),
  ];
  for (const r of bad) assert.equal(validateRow(r, { nowIso: NOW }).ok, false, JSON.stringify(r));
});

test('merge: dedupe, newer wins, older never downgrades, source/date preserved', () => {
  const existing = [row()];
  const same = mergePrices(existing, [row()], { nowIso: NOW });
  assert.equal(same.prices.length, 1);
  assert.equal(same.report.duplicates, 1);

  const newer = mergePrices(existing, [row({ priceEgp: 42, observedAt: '2026-12-27' })], { nowIso: NOW });
  assert.equal(newer.prices.length, 1);
  assert.equal(newer.prices[0].priceEgp, 42);
  assert.equal(newer.prices[0].observedAt, '2026-12-27');
  assert.equal(newer.prices[0].sourceUrl, 'https://www.carrefouregypt.com/rice-1kg');
  assert.equal(newer.report.updated, 1);

  const older = mergePrices(existing, [row({ priceEgp: 35, observedAt: '2026-12-20' })], { nowIso: NOW });
  assert.equal(older.prices[0].priceEgp, 40);
  assert.equal(older.prices[0].observedAt, '2026-12-26');
  assert.equal(older.report.staleIgnored, 1);

  const added = mergePrices(existing, [row({
    seller: 'Spinneys Egypt', sourceUrl: 'https://spinneys-egypt.com/rice', priceEgp: 44,
  })], { nowIso: NOW });
  assert.equal(added.prices.length, 2);
  assert.equal(added.report.added, 1);
});

test('merge: same-day price conflict is kept visible, invalid rows rejected', () => {
  const conflict = mergePrices([row()], [row({ priceEgp: 41 })], { nowIso: NOW });
  assert.equal(conflict.prices.length, 2);
  assert.equal(conflict.report.conflicts.length, 1);
  assert.deepEqual(conflict.report.conflicts[0].prices.sort(), [40, 41]);

  const rejected = mergePrices([row()], [row({ priceEgp: -1 }), row({ seller: 'Nope' })], { nowIso: NOW });
  assert.equal(rejected.prices.length, 1);
  assert.equal(rejected.report.rejected.length, 2);
});

test('per-seller TTL freshness; expired flyer and unknown seller never fresh', () => {
  assert.equal(rowFreshness(row({ observedAt: '2026-12-20' }), NOW), 'fresh'); // carrefour ttl 14d
  assert.equal(rowFreshness(row({
    seller: 'Noon Egypt', sourceUrl: 'https://www.noon.com/rice', observedAt: '2026-12-18',
  }), NOW), 'stale'); // noon ttl 7d
  assert.equal(rowFreshness(row({ validTo: '2026-12-26' }), NOW), 'stale');
  assert.equal(rowFreshness(row({ seller: 'Unknown' }), NOW), 'unknown');
});

const ldHtml = (price, currency) => `<html><head>
<script type="application/ld+json">${JSON.stringify({
    '@type': 'Product', name: 'Rice 1 kg',
    offers: { '@type': 'Offer', price, priceCurrency: currency },
  })}</script></head></html>`;

test('structured-data adapter: EGP JSON-LD only, ingredient/pack from target', () => {
  const ctx = {
    sellerId: 'carrefour', ingredient: 'rice', pack: '1 kg',
    sourceUrl: 'https://www.carrefouregypt.com/rice-1kg',
    observedAt: '2026-12-27', nowIso: NOW,
  };
  const rows = parseStructuredPrices(ldHtml('42.50', 'EGP'), ctx);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].priceEgp, 42.5);
  assert.equal(rows[0].seller, 'Carrefour Egypt');
  assert.equal(rows[0].observedAt, '2026-12-27');
  assert.deepEqual(parseStructuredPrices(ldHtml('42.50', 'USD'), ctx), []);
  assert.deepEqual(parseStructuredPrices(ldHtml('42.50', undefined), ctx), []);
  assert.deepEqual(parseStructuredPrices('<html>no structured price</html>', ctx), []);
  assert.deepEqual(parseStructuredPrices(ldHtml('42.50', 'EGP'), { ...ctx, pack: null }), []);
});

test('flyer adapter refuses rows without a validity window', () => {
  const adapter = getAdapter(getSeller('kazyon'));
  const ctx = {
    sellerId: 'kazyon', ingredient: 'rice', pack: '1 kg',
    sourceUrl: 'https://kazyon.com/flyer/rice', observedAt: '2026-12-27', nowIso: NOW,
  };
  assert.deepEqual(adapter.parse(ldHtml(38, 'EGP'), ctx), []);
  const rows = adapter.parse(ldHtml(38, 'EGP'), { ...ctx, validFrom: '2026-12-25', validTo: '2026-12-31' });
  assert.equal(rows.length, 1);
  assert.equal(rows[0].sourceType, 'public_flyer_page');
  assert.equal(rows[0].validTo, '2026-12-31');
});

// ---- extractor core with injected fetch/sleep (no network) ----------------

const fakeRes = (status, body = '', headers = {}) => ({
  status,
  headers: { forEach: (fn) => Object.entries(headers).forEach(([k, v]) => fn(v, k)) },
  text: async () => body,
});
const target = (over = {}) => ({
  sellerId: 'carrefour', ingredient: 'rice', pack: '1 kg',
  url: 'https://www.carrefouregypt.com/rice-1kg', ...over,
});

test('extractor: successful public fetch merges with source + observed date', async () => {
  const sleeps = [];
  const { doc, report, changed, exitCode } = await runExtraction({
    targets: [target(), target({ ingredient: 'pasta', url: 'https://www.carrefouregypt.com/pasta' })],
    existingDoc: { prices: [row()] }, state: { sellers: {} }, nowIso: NOW,
    fetchImpl: async () => fakeRes(200, ldHtml(42, 'EGP')),
    sleep: async (ms) => { sleeps.push(ms); },
  });
  assert.equal(changed, true);
  assert.equal(exitCode, 0);
  assert.equal(report.fetched, 2);
  assert.deepEqual(sleeps, [getSeller('carrefour').rateLimit.minIntervalMs]);
  const rice = doc.prices.find((r) => r.ingredient === 'rice');
  assert.equal(rice.priceEgp, 42);
  assert.equal(rice.observedAt, '2026-12-27');
  assert.equal(rice.sourceUrl, 'https://www.carrefouregypt.com/rice-1kg');
  assert.equal(doc.counts['Carrefour Egypt'], 2);
});

test('extractor: 403 stops the seller at once and sets cooldown', async () => {
  let calls = 0;
  const { doc, state, report, changed, exitCode } = await runExtraction({
    targets: [target(), target({ url: 'https://www.carrefouregypt.com/pasta', ingredient: 'pasta' })],
    existingDoc: { prices: [row()] }, state: { sellers: {} }, nowIso: NOW,
    fetchImpl: async () => { calls += 1; return fakeRes(403, 'Forbidden'); },
    sleep: async () => {},
  });
  assert.equal(calls, 1); // second target never attempted
  assert.equal(changed, false);
  assert.equal(exitCode, 3);
  assert.equal(doc.prices.length, 1); // existing book preserved
  assert.equal(report.sellers.carrefour.outcome, 'blocked:http-403');
  assert.ok(Date.parse(state.sellers.carrefour.blockedUntil) > Date.parse(NOW));
  assert.equal(state.sellers.carrefour.consecutiveBlocks, 1);
});

test('extractor: non-allowlisted host and disabled seller are never fetched', async () => {
  let calls = 0;
  const { report } = await runExtraction({
    targets: [
      target({ url: 'https://evil.example/rice' }),
      { sellerId: 'bim', ingredient: 'rice', pack: '1 kg', url: 'https://example.com/flyer' },
    ],
    existingDoc: { prices: [] }, state: { sellers: {} }, nowIso: NOW,
    fetchImpl: async () => { calls += 1; return fakeRes(200, ldHtml(1, 'EGP')); },
    sleep: async () => {},
  });
  assert.equal(calls, 0);
  assert.equal(report.sellers.carrefour.stops[0].reason, 'host-not-allowlisted');
  assert.match(report.sellers.bim.outcome, /fetch-disabled/);
});

test('extractor: zero valid rows preserves the existing doc untouched', async () => {
  const existingDoc = { generatedAt: '2026-12-27', prices: [row()] };
  const { doc, changed, exitCode } = await runExtraction({
    targets: [target()],
    existingDoc, state: { sellers: {} }, nowIso: NOW,
    fetchImpl: async () => fakeRes(200, '<html>no price here</html>'),
    sleep: async () => {},
  });
  assert.equal(changed, false);
  assert.equal(exitCode, 3);
  assert.equal(doc, existingDoc);
});

test('CLI defaults: dry-run, no fetch/write without explicit flags', () => {
  const args = parseArgs([]);
  assert.deepEqual([args.fetch, args.write, args.force], [false, false, false]);
  assert.equal(parseArgs(['--seller', 'noon,carrefour']).sellers.length, 2);
  assert.throws(() => parseArgs(['--crawl-everything']), /unknown argument/);
});
