import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile, readFile, rm } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import {
  validateRow, isPublicHttpsUrl, parseRobots, robotsAllows,
  extractStructuredPrices, matchStructuredPrice, mergePrices,
  createFetchPolicy, loadExtractorModules, runPriceRefresh,
  computeExitCode, healthSignature, BlockedError, PolicySkipError,
} from '../scripts/price-refresh-runner.mjs';

const TODAY = '2026-12-27';
const row = (over = {}) => ({
  seller: 'Seller A', ingredient: 'rice', productName: 'Al Doha Rice 1 kg',
  priceEgp: 30, pack: '1 kg', sourceUrl: 'https://shop-a.example/rice',
  sourceType: 'public_search_index', observedAt: '2026-12-20',
  validFrom: null, validTo: null, note: '', extractedAt: '2026-12-20', ...over,
});
const doc = (prices) => ({ generatedAt: '2026-12-20', method: 'test', counts: {}, prices });
const jsonLd = (name, price, currency = 'EGP') =>
  `<html><head><script type="application/ld+json">${JSON.stringify({
    '@context': 'https://schema.org', '@type': 'Product', name,
    offers: { '@type': 'Offer', price, priceCurrency: currency },
  })}</script></head><body>x</body></html>`;
const resp = (status, body = '', headers = {}) => ({
  status, body, text: async () => body,
  headers: { get: (k) => headers[k.toLowerCase()] ?? null },
});
// Fake fetch: map url -> response | [responses...] | Error. robots.txt 404s.
function fakeFetch(routes, calls = []) {
  return async (url) => {
    calls.push(url);
    if (url.endsWith('/robots.txt') && !routes[url]) return resp(404);
    const r = routes[url];
    if (Array.isArray(r)) return r.length > 1 ? r.shift() : r[0];
    if (r instanceof Error) throw r;
    return r ?? resp(404);
  };
}
const policy = (fetchImpl, over = {}) => createFetchPolicy({
  fetchImpl, sleep: async () => {}, random: () => 0,
  delayMs: 0, timeoutMs: 1000, retries: 2, backoffBaseMs: 10, ...over,
});

test('validateRow: rejects invented/invalid rows, strips unknown fields', () => {
  assert.ok(validateRow(row(), { today: TODAY }));
  assert.equal(validateRow(row({ priceEgp: 0 }), { today: TODAY }), null);
  assert.equal(validateRow(row({ priceEgp: 'cheap' }), { today: TODAY }), null);
  assert.equal(validateRow(row({ sourceUrl: '' }), { today: TODAY }), null);
  assert.equal(validateRow(row({ sourceUrl: 'http://shop-a.example/rice' }), { today: TODAY }), null);
  assert.equal(validateRow(row({ observedAt: '2027-01-01' }), { today: TODAY }), null, 'future date');
  assert.equal(validateRow(row({ observedAt: '27-12-2026' }), { today: TODAY }), null);
  assert.equal(validateRow(row({ seller: 'Other' }), { today: TODAY, seller: 'Seller A' }), null);
  assert.equal(validateRow(null, { today: TODAY }), null);
  const clean = validateRow({ ...row(), evil: 'x', priceEgp: 31.006 }, { today: TODAY });
  assert.equal(clean.evil, undefined);
  assert.equal(clean.priceEgp, 31.01);
});

test('isPublicHttpsUrl: no localhost/private/credentialed URLs', () => {
  assert.ok(isPublicHttpsUrl('https://www.carrefouregypt.com/x'));
  for (const bad of ['https://localhost/x', 'https://127.0.0.1/x', 'https://192.168.1.5/x',
    'https://10.0.0.2/x', 'https://user:pass@shop.example/x', 'http://shop.example/x',
    'not a url']) {
    assert.equal(isPublicHttpsUrl(bad), false, bad);
  }
});

test('robots: disallow, allow override, agent-specific group', () => {
  const groups = parseRobots([
    'User-agent: *', 'Disallow: /private/', 'Allow: /private/public.html', '',
    'User-agent: KaffiniPriceRefresh', 'Disallow: /slow/',
  ].join('\n'));
  assert.equal(robotsAllows(groups, '/products/rice'), true);
  assert.equal(robotsAllows(groups, '/private/x'), true, 'specific group overrides *');
  assert.equal(robotsAllows(groups, '/slow/x'), false);
  const star = parseRobots('User-agent: *\nDisallow: /private/\nAllow: /private/public.html\n');
  assert.equal(robotsAllows(star, '/private/x'), false);
  assert.equal(robotsAllows(star, '/private/public.html'), true, 'longest match wins');
  assert.equal(robotsAllows([], '/anything'), true);
  const wild = parseRobots('User-agent: *\nDisallow: /*/account$\nDisallow: /api/\n');
  assert.equal(robotsAllows(wild, '/en/brands/zamzam'), true, 'wildcard is not a blanket ban');
  assert.equal(robotsAllows(wild, '/en/account'), false);
  assert.equal(robotsAllows(wild, '/en/account/orders'), true, '$ anchors the match');
  assert.equal(robotsAllows(wild, '/api/products'), false);
});

test('structured prices: JSON-LD/meta only, currency + name must match', () => {
  const candidates = extractStructuredPrices(jsonLd('Al Doha Rice 1 kg', 33.5));
  assert.deepEqual(candidates, [{ name: 'Al Doha Rice 1 kg', priceEgp: 33.5 }]);
  assert.equal(matchStructuredPrice(candidates, 'Al Doha Rice 1 kg').priceEgp, 33.5);
  assert.equal(matchStructuredPrice(candidates, 'Completely Different Pasta'), null);
  assert.deepEqual(extractStructuredPrices(jsonLd('Al Doha Rice', 9, 'USD')), [],
    'non-EGP structured price is not a price for Kaffini');
  assert.deepEqual(extractStructuredPrices('<html><body>Rice only 12 EGP today!</body></html>'), [],
    'loose text numbers are never extracted');
  const meta = extractStructuredPrices(
    '<meta property="og:title" content="Al Doha Rice 1 kg">'
    + '<meta property="product:price:amount" content="34">'
    + '<meta property="product:price:currency" content="EGP">');
  assert.equal(meta[0].priceEgp, 34);
});

test('mergePrices: replace same row, keep unrefreshed, no churn when unchanged', () => {
  const base = doc([row(), row({ seller: 'Seller B', sourceUrl: 'https://shop-b.example/rice' })]);
  const changed = mergePrices(base, [row({ priceEgp: 32, observedAt: TODAY })], { today: TODAY });
  assert.equal(changed.changed, true);
  assert.equal(changed.doc.generatedAt, TODAY);
  assert.equal(changed.doc.prices[0].priceEgp, 32);
  assert.equal(changed.doc.prices[1].observedAt, '2026-12-20', 'unrefreshed row untouched');
  assert.deepEqual(changed.doc.counts, { 'Seller A': 1, 'Seller B': 1 });

  const same = mergePrices(base, [row({ observedAt: '2026-12-22' })], { today: TODAY });
  assert.equal(same.changed, false, 'same price confirmed within a week: no rewrite');
  assert.equal(same.doc, base);

  const reconfirmed = mergePrices(base, [row({ observedAt: TODAY })], { today: TODAY });
  assert.equal(reconfirmed.changed, true, 'weekly re-confirmation bumps freshness');
  assert.equal(reconfirmed.doc.prices[0].observedAt, TODAY);

  const regressed = mergePrices(base, [row({ priceEgp: 99, observedAt: '2026-12-01' })], { today: TODAY });
  assert.equal(regressed.changed, false, 'older observation never overwrites newer');

  const added = mergePrices(base, [row({ ingredient: 'pasta', productName: 'Pasta 1 kg',
    sourceUrl: 'https://shop-a.example/pasta', observedAt: TODAY })], { today: TODAY });
  assert.equal(added.doc.prices.length, 3);
});

test('fetch policy: retries transient 5xx with backoff, then succeeds', async () => {
  const sleeps = [];
  const calls = [];
  const p = policy(fakeFetch({
    'https://shop-a.example/rice': [resp(503, '', { 'retry-after': '2' }), resp(500), resp(200, 'ok')],
  }, calls), { sleep: async (ms) => sleeps.push(ms), retries: 3 });
  const page = await p.fetchPage('https://shop-a.example/rice');
  assert.equal(page.status, 200);
  assert.equal(calls.filter((u) => u.endsWith('/rice')).length, 3);
  assert.deepEqual(sleeps, [2000, 20], 'Retry-After honoured, then exponential backoff');
});

test('fetch policy: 403/429/captcha stop immediately, no retry, host stays blocked', async () => {
  for (const blocked of [resp(403), resp(429), resp(200, '<title>Just a moment...</title>')]) {
    const calls = [];
    const p = policy(fakeFetch({ 'https://shop-a.example/rice': blocked }, calls), { retries: 5 });
    await assert.rejects(p.fetchPage('https://shop-a.example/rice'), BlockedError);
    assert.equal(calls.filter((u) => u.endsWith('/rice')).length, 1, 'never retried around a block');
    await assert.rejects(p.fetchPage('https://shop-a.example/other'), BlockedError);
    assert.equal(calls.filter((u) => u.endsWith('/other')).length, 0, 'blocked host not touched again');
  }
});

test('fetch policy: robots disallow and social hosts are never fetched', async () => {
  const calls = [];
  const p = policy(fakeFetch({
    'https://shop-a.example/robots.txt': resp(200, 'User-agent: *\nDisallow: /\n'),
  }, calls));
  await assert.rejects(p.fetchPage('https://shop-a.example/rice'), PolicySkipError);
  assert.deepEqual(calls, ['https://shop-a.example/robots.txt']);
  await assert.rejects(p.fetchPage('https://www.facebook.com/somepage'), PolicySkipError);
});

test('run: per-seller isolation — blocked seller stops, others still refresh', async () => {
  const base = doc([
    row(),
    row({ seller: 'Seller B', sourceUrl: 'https://shop-b.example/rice' }),
    row({ seller: 'Seller B', ingredient: 'pasta', productName: 'Pasta 1 kg',
      sourceUrl: 'https://shop-b.example/pasta' }),
  ]);
  const calls = [];
  const p = policy(fakeFetch({
    'https://shop-a.example/rice': resp(200, jsonLd('Al Doha Rice 1 kg', 32)),
    'https://shop-b.example/rice': resp(403),
    'https://shop-b.example/pasta': resp(200, jsonLd('Pasta 1 kg', 20)),
  }, calls));
  const { doc: next, changed, health } = await runPriceRefresh({
    doc: base, today: TODAY, policy: p,
  });
  assert.equal(changed, true);
  assert.equal(next.prices[0].priceEgp, 32);
  assert.equal(next.prices[0].observedAt, TODAY);
  assert.equal(next.prices[0].sourceType, 'public_page_structured_data');
  assert.equal(next.prices[1].priceEgp, 30, 'blocked seller row kept as recorded');
  const b = health.sellers.find((s) => s.seller === 'Seller B');
  assert.equal(b.status, 'blocked');
  assert.equal(next.prices[2].priceEgp, 20, 'pasta (URL order) refreshed before the block');
  assert.equal(calls.filter((u) => u.includes('shop-b')).length, 3,
    'robots + pasta + blocking rice only: stop-on-block fetches no further pages');
  assert.equal(health.degraded, true);
  assert.equal(computeExitCode(health), 0, 'partial failure degrades, does not crash');
  assert.match(healthSignature(health), /Seller A:ok/);
});

test('run: no structured price / suspect jump => old row kept, nothing invented', async () => {
  const base = doc([row(), row({ seller: 'Seller B', sourceUrl: 'https://shop-b.example/rice' })]);
  const p = policy(fakeFetch({
    'https://shop-a.example/rice': resp(200, '<html><body>rice 5 EGP!!</body></html>'),
    'https://shop-b.example/rice': resp(200, jsonLd('Al Doha Rice 1 kg', 900)),
  }));
  const { doc: next, changed, health } = await runPriceRefresh({ doc: base, today: TODAY, policy: p });
  assert.equal(changed, false);
  assert.equal(next, base);
  assert.equal(health.totals.rowsRefreshed, 0);
  assert.equal(health.totals.rowsRejected, 2);
  assert.equal(health.degraded, true, 'zero refreshed rows is degraded, visibly');
});

test('run: drop-in extractor modules are isolated and validated', async () => {
  const dir = await mkdtemp(path.join(path.dirname(fileURLToPath(import.meta.url)), '.tmp-extractors-'));
  try {
  await writeFile(path.join(dir, 'good.mjs'), `
    export const seller = 'Module Seller';
    export async function extract({ today }) {
      return [
        { seller, ingredient: 'sugar', productName: 'Sugar 1 kg', priceEgp: 28,
          pack: '1 kg', sourceUrl: 'https://shop-c.example/sugar', observedAt: today },
        { seller, ingredient: 'sugar', productName: 'Fake', priceEgp: -1,
          sourceUrl: 'https://shop-c.example/fake', observedAt: today },
        { seller: 'Someone Else', ingredient: 'tea', productName: 'Tea', priceEgp: 50,
          sourceUrl: 'https://shop-c.example/tea', observedAt: today },
      ];
    }`);
  await writeFile(path.join(dir, 'broken.mjs'), `
    export const seller = 'Broken Seller';
    export async function extract() { throw new Error('layout changed'); }`);
  await writeFile(path.join(dir, 'shapeless.mjs'), 'export const nope = 1;');
  const modules = await loadExtractorModules(dir);
  const { doc: next, health } = await runPriceRefresh({
    doc: doc([]), today: TODAY, builtin: false, extractorModules: modules,
    policy: policy(fakeFetch({})),
  });
  assert.equal(next.prices.length, 1, 'only the valid row lands');
  assert.equal(next.prices[0].seller, 'Module Seller');
  const bySeller = Object.fromEntries(health.sellers.map((s) => [s.seller, s]));
  assert.equal(bySeller['Module Seller'].status, 'ok');
  assert.equal(bySeller['Module Seller'].rowsRejected, 2);
  assert.equal(bySeller['Broken Seller'].status, 'error');
  assert.equal(bySeller['shapeless.mjs'].status, 'error');
  assert.equal(computeExitCode(health), 0);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('run: extractor timeout is isolated; all-failed run exits 1', async () => {
  const modules = [{ seller: 'Slow Seller', extract: () => new Promise(() => {}) }];
  const { health } = await runPriceRefresh({
    doc: doc([]), today: TODAY, builtin: false, extractorModules: modules,
    sellerTimeoutMs: 30, policy: policy(fakeFetch({})),
  });
  assert.equal(health.sellers[0].status, 'error');
  assert.match(health.sellers[0].errors[0].message, /timed out/);
  assert.equal(computeExitCode(health), 1);
  assert.equal(computeExitCode({ sellers: [] }), 1);
});

test('scheduler: Cloudflare cron is the one scheduler (no GitHub workflow)', async () => {
  // Decision (integrator, 2026-12-27): the GitHub price-refresh workflow
  // could not be written by the integration (403, three attempts) and
  // running two schedulers would double the seller fetch rate for no
  // benefit. The Cloudflare cron trigger is the scheduler; this test
  // asserts that path instead of staying permanently red on a missing
  // .github/workflows/price-refresh.yml.
  const toml = await readFile(new URL('../worker/wrangler.toml', import.meta.url), 'utf8');
  assert.match(toml, /\[triggers\]\s*\ncrons = \["17 4,10,16,22 \* \* 1,4"\]/,
    'Mon+Thu four budgeted slices/day, one Cloudflare trigger');
  assert.match(toml, /PRICE_REFRESH_ENABLED = "1"/, 'kill switch on');
  assert.doesNotMatch(toml, /ghp_|github_pat_|sk-[A-Za-z0-9]/, 'no secrets in repo');
  const worker = await readFile(new URL('../worker/index.mjs', import.meta.url), 'utf8');
  assert.match(worker, /scheduled/, 'worker handles the cron event');
  const docs = await readFile(new URL('../docs/AUTOMATION.md', import.meta.url), 'utf8');
  assert.match(docs, /Cloudflare/, 'automation docs name the scheduler');
  assert.match(docs, /dry/i);
});
