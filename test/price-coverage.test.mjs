import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  extractStructuredPrices, matchStructuredPrice, parseStructuredPrice,
  statedPackSizes, createFetchPolicy, runPriceRefresh,
  BlockedError, BudgetExhaustedError,
} from '../src/price-refresh-core.mjs';
import {
  normalizePriceDataset, queryPrices, buildPriceManifest,
  canonicalPriceIngredient,
} from '../src/price-api-core.mjs';
import { priceFreshness, bestExtractedPrice } from '../src/price-extract.mjs';
import { buildPriceCoverage, coverageMarkdown } from '../src/price-coverage.mjs';

const TODAY = '2026-12-27';
const row = (over = {}) => ({
  seller: 'Seller A', ingredient: 'rice', productName: 'Al Doha Rice 1 kg',
  priceEgp: 30, pack: '1 kg', sourceUrl: 'https://shop-a.example/rice',
  sourceType: 'public_search_index', observedAt: '2026-12-20',
  validFrom: null, validTo: null, note: '', extractedAt: '2026-12-20', ...over,
});
const doc = (prices) => ({ generatedAt: '2026-12-20', method: 'test', counts: {}, prices });
const resp = (status, body = '', headers = {}) => ({
  status, body, text: async () => body,
  headers: { get: (k) => headers[k.toLowerCase()] ?? null },
});
function fakeFetch(routes, calls = []) {
  return async (url) => {
    calls.push(url);
    if (url.endsWith('/robots.txt') && !routes[url]) return resp(404);
    const r = routes[url];
    if (r instanceof Error) throw r;
    return r ?? resp(404);
  };
}
const policy = (fetchImpl, over = {}) => createFetchPolicy({
  fetchImpl, sleep: async () => {}, random: () => 0,
  delayMs: 0, timeoutMs: 1000, retries: 0, backoffBaseMs: 10, ...over,
});
const jsonLdOffer = (offer, name = 'Al Doha Rice 1 kg') =>
  `<script type="application/ld+json">${JSON.stringify({
    '@type': 'Product', name, offers: offer,
  })}</script>`;

test('canonical ingredient: recorded labels group under catalog ids, distinct products never merge', () => {
  assert.equal(canonicalPriceIngredient('fava beans'), 'fava');
  assert.equal(canonicalPriceIngredient('Fava-Beans'), 'fava');
  assert.equal(canonicalPriceIngredient('eggs'), 'egg');
  assert.equal(canonicalPriceIngredient('cooking_oil'), 'oil');
  assert.equal(canonicalPriceIngredient('minced meat'), 'minced_meat');
  assert.equal(canonicalPriceIngredient('sunflower_oil'), 'sunflower_oil');
  assert.equal(canonicalPriceIngredient('chicken_breast'), 'chicken_breast');

  const ds = normalizePriceDataset(doc([
    row({ ingredient: 'fava beans', sourceUrl: 'https://a.example/1' }),
    row({ ingredient: 'fava_beans', seller: 'Seller B', sourceUrl: 'https://b.example/1' }),
    row({ ingredient: 'eggs', sourceUrl: 'https://a.example/2' }),
    row({ ingredient: 'sunflower_oil', sourceUrl: 'https://a.example/3' }),
    row({ ingredient: 'oil', sourceUrl: 'https://a.example/4' }),
  ]));
  assert.equal(queryPrices(ds, { ingredient: 'fava', asOf: TODAY }).totalMatched, 2,
    'live bug was ?ingredient=fava -> 0 while fava_beans -> 3 of 10');
  assert.equal(queryPrices(ds, { ingredient: 'egg', asOf: TODAY }).totalMatched, 1);
  assert.equal(queryPrices(ds, { ingredient: 'oil', asOf: TODAY }).totalMatched, 1,
    'sunflower oil is not generic oil');
  const fava = queryPrices(ds, { ingredient: 'fava', asOf: TODAY }).prices[0];
  assert.equal(fava.canonicalIngredient, 'fava');
  assert.ok(['fava beans', 'fava_beans'].includes(fava.ingredient),
    'recorded label served verbatim');
  const manifest = buildPriceManifest(ds, { asOf: TODAY });
  const entry = manifest.ingredients.find((i) => i.name === 'fava');
  assert.equal(entry.rows, 2);
  assert.deepEqual(entry.rawLabels, ['fava beans', 'fava_beans']);
});

test('freshness: future flyer window and impossible dates are unknown, never fresh', () => {
  assert.equal(priceFreshness(
    { observedAt: '2026-12-26', validFrom: '2027-01-01', validTo: '2027-01-07' }, TODAY),
  'unknown');
  assert.equal(priceFreshness({ observedAt: '2026-02-30' }, TODAY), 'unknown');
  assert.equal(priceFreshness({ observedAt: '2026-12-26', validTo: 'junk' }, TODAY), 'unknown');
  const prices = [row({ ingredient: 'fava beans', priceEgp: 44 })];
  assert.equal(bestExtractedPrice(prices, 'fava', TODAY).priceEgp, 44);
  assert.equal(bestExtractedPrice(prices, 'turmeric', TODAY), null,
    'missing ingredient keeps the fictional price');
});

test('structured prices: explicit EGP only, no AggregateOffer, no unavailable, strict amounts', () => {
  assert.deepEqual(extractStructuredPrices(
    jsonLdOffer({ '@type': 'Offer', price: 33 })), [],
  'missing currency is unknown money, not EGP by assumption');
  assert.deepEqual(extractStructuredPrices(jsonLdOffer(
    { '@type': 'AggregateOffer', lowPrice: 20, priceCurrency: 'EGP' })), [],
  'lowPrice is the cheapest variant, not this product');
  assert.deepEqual(extractStructuredPrices(jsonLdOffer({
    '@type': 'Offer', price: 33, priceCurrency: 'EGP',
    availability: 'https://schema.org/OutOfStock',
  })), []);
  assert.equal(extractStructuredPrices(jsonLdOffer(
    { '@type': 'Offer', price: '1,299.50', priceCurrency: 'EGP' }))[0].priceEgp, 1299.5);
  assert.equal(parseStructuredPrice('45 - 60'), null, 'range is not a price');
  assert.equal(parseStructuredPrice('-45'), null);
  assert.equal(parseStructuredPrice('45.50 EGP'), 45.5);
  assert.deepEqual(extractStructuredPrices(
    '<meta property="og:title" content="Rice 1 kg">'
    + '<meta property="product:price:amount" content="34">'), [],
  'meta price without currency rejected');
});

test('match: pack-size conflict and ambiguous ties refresh nothing', () => {
  assert.deepEqual(statedPackSizes('فول 500 جم'), [{ dimension: 'mass', base: 500 }]);
  assert.deepEqual(statedPackSizes('زيت 700 مل'), [{ dimension: 'volume', base: 700 }]);
  const candidates = [
    { name: 'Al Doha Rice 5 kg', priceEgp: 140 },
    { name: 'Al Doha Rice 1 kg', priceEgp: 32 },
  ];
  assert.equal(
    matchStructuredPrice(candidates, 'Al Doha Rice 1 kg', '1 kg').priceEgp, 32,
    'same words, wrong pack must not win');
  assert.equal(matchStructuredPrice(
    [{ name: 'Al Doha Rice 5 kg', priceEgp: 140 }], 'Al Doha Rice 1 kg', '1 kg'), null);
  assert.equal(matchStructuredPrice([
    { name: 'Al Doha Rice', priceEgp: 32 },
    { name: 'Al Doha Rice', priceEgp: 35 },
  ], 'Al Doha Rice', '1 kg'), null, 'equal match, different price: ambiguous');
});

test('fetch policy: block on robots.txt stops the host; budget stops cleanly, never retried', async () => {
  const calls = [];
  const blocked = policy(fakeFetch({
    'https://shop-a.example/robots.txt': resp(403),
    'https://shop-a.example/rice': resp(200, 'ok'),
  }, calls), { retries: 3 });
  await assert.rejects(blocked.fetchPage('https://shop-a.example/rice'), BlockedError);
  assert.deepEqual(calls, ['https://shop-a.example/robots.txt'],
    '403 on robots is a refusal, not permission to fetch pages');

  const budgetCalls = [];
  const budgeted = policy(fakeFetch({
    'https://shop-a.example/rice': resp(200, 'ok'),
    'https://shop-b.example/rice': resp(200, 'ok'),
  }, budgetCalls), { maxSubrequests: 3, retries: 3 });
  await budgeted.fetchPage('https://shop-a.example/rice'); // robots + page = 2
  await assert.rejects(
    budgeted.fetchPage('https://shop-b.example/rice'), BudgetExhaustedError);
  assert.equal(budgeted.stats().subrequestsUsed, 3, 'robots counts against the budget');
  assert.equal(budgeted.stats().budgetExhausted, true);
});

test('run: oldest pages first under the cap; expired flyer rows are never resurrected', async () => {
  const base = doc([
    row({ sourceUrl: 'https://shop-a.example/new', observedAt: '2026-12-26' }),
    row({ sourceUrl: 'https://shop-a.example/old', observedAt: '2026-11-01' }),
    row({
      seller: 'Seller B', sourceUrl: 'https://shop-b.example/flyer',
      observedAt: '2026-12-20', validFrom: '2026-12-18', validTo: '2026-12-24',
    }),
  ]);
  const calls = [];
  const page = jsonLdOffer({ '@type': 'Offer', price: 31, priceCurrency: 'EGP' });
  const { doc: next, health } = await runPriceRefresh({
    doc: base, today: TODAY, maxPagesPerSeller: 1,
    policy: policy(fakeFetch({
      'https://shop-a.example/old': resp(200, page),
      'https://shop-a.example/new': resp(200, page),
      'https://shop-b.example/flyer': resp(200, page),
    }, calls)),
  });
  assert.ok(calls.includes('https://shop-a.example/old'));
  assert.ok(!calls.includes('https://shop-a.example/new'),
    'cap spends on the stalest page, not dataset order');
  assert.ok(!calls.includes('https://shop-b.example/flyer'),
    'expired flyer page is not fetched to resurrect its price');
  assert.equal(next.prices[2].observedAt, '2026-12-20', 'expired row keeps its date');
  assert.equal(health.totals.pagesCapped, 1);
  assert.equal(health.totals.rowsSkippedWindow, 1);
  assert.equal(health.totals.subrequestsUsed, 2);
});

test('run: budget exhaustion defers remaining sellers as skipped, health says so', async () => {
  const base = doc([
    row({ observedAt: '2026-11-01' }),
    row({ seller: 'Seller B', sourceUrl: 'https://shop-b.example/rice', observedAt: '2026-11-02' }),
    row({ seller: 'Seller C', sourceUrl: 'https://shop-c.example/rice', observedAt: '2026-11-03' }),
  ]);
  const page = jsonLdOffer({ '@type': 'Offer', price: 31, priceCurrency: 'EGP' });
  const { health } = await runPriceRefresh({
    doc: base, today: TODAY,
    policy: policy(fakeFetch({
      'https://shop-a.example/rice': resp(200, page),
      'https://shop-b.example/rice': resp(200, page),
      'https://shop-c.example/rice': resp(200, page),
    }), { maxSubrequests: 3 }),
  });
  assert.equal(health.totals.budgetExhausted, true);
  assert.equal(health.totals.subrequestsUsed, 3);
  assert.ok(health.sellers.some((s) => s.status === 'skipped' && s.budgetExhausted));
  assert.equal(health.degraded, true);
});

test('coverage: real dataset — 44/82 catalog, 38 missing, slice plan fits the week', () => {
  const data = JSON.parse(readFileSync(
    new URL('../data/extracted-prices.json', import.meta.url), 'utf8'));
  const taxonomy = JSON.parse(readFileSync(
    new URL('../data/ingredient-taxonomy.json', import.meta.url), 'utf8'));
  const coverage = buildPriceCoverage({
    prices: data.prices, taxonomy, today: TODAY, maxSubrequestsPerSlice: 40,
  });
  assert.equal(coverage.totals.rows, 291);
  assert.equal(coverage.totals.fresh, 213);
  assert.equal(coverage.totals.stale, 78);
  assert.equal(coverage.totals.catalogWithRows, 44);
  assert.deepEqual(coverage.missingCatalog.sort(), ['arugula', 'banana', 'beetroot', 'black_eyed_peas', 'broccoli', 'bulgur', 'cabbage', 'cinnamon', 'corn', 'cottage_cheese', 'couscous', 'curry_powder', 'dates', 'dill', 'freekeh', 'ginger_ground', 'hot_pepper', 'kidney_beans', 'lettuce', 'mint_fresh', 'molasses', 'mushrooms', 'oats', 'olives', 'orange', 'paprika', 'peanuts', 'pumpkin', 'radish', 'raisins', 'sardines', 'sesame_seeds', 'spring_onion', 'taro', 'tilapia', 'turmeric', 'turnip', 'vermicelli']);
  assert.ok(coverage.thinCatalog.length >= 20, 'single-seller long tail is visible');
  const banana = coverage.expansionStaples.find((s) => s.id === 'butter');
  assert.equal(banana.rows, 0, 'no invented expansion price');
  assert.ok(banana.sellerSearch.ar.length > 0);
  assert.equal(coverage.expansionStaples.find((s) => s.id === 'tea').rows, 12);
  assert.ok(coverage.refreshPlan.socialUrlsNeverFetched > 0);
  assert.ok(coverage.refreshPlan.estimatedSubrequests > 50,
    'one unbudgeted run cannot fit Workers Free — slicing is required');
  assert.equal(coverage.refreshPlan.fullPassWithinWeek, true);
  assert.match(coverageMarkdown(coverage), /turmeric/);
});

test('automatic refresh requires explicit exact equivalent pack size, not token match', () => {
  const match = (recorded, candidate, recordedName='Al Doha Rice') =>
    matchStructuredPrice([{name:candidate,priceEgp:40}],recordedName,recorded);
  for (const [recorded, candidate] of [
    ['1 kg','Al Doha Rice'], ['1 kg','Al Doha Rice 1 L'],
    ['1 kg','Al Doha Rice 990 g'], ['1 kg','Al Doha Rice 1 kg + 500 g'],
    ['400 g','Al Doha Rice 400 g x 3'], ['400 g','Al Doha Rice 400gx3'], ['400 g','Al Doha Rice 3 × 400 g'],
    ['1 kg','Al Doha Rice 1-2 kg'], ['1 kg','Al Doha Rice 1,000 g'],
    ['1 kg','Al Doha Rice -1 kg'], ['1 kg','Al Doha Rice −1 kg'], ['2 kg','Al Doha Rice 1 to 2 kg'], ['1 kg','Al Doha Rice 1 kg / 0.2 kg'],
    ['1 kg','Al Doha Rice 1 kg 30 pieces'], ['', 'Al Doha Rice 1 kg'],
    ['1 kg','Al Doha Rice 0.99 kg'],
  ]) assert.equal(match(recorded,candidate),null,recorded+' vs '+candidate);
  assert.equal(match('1 kg','Al Doha Rice 1000 g').priceEgp,40);
  assert.equal(match('1.5 kg','Al Doha Rice 1,5 kg').priceEgp,40);
  assert.equal(match('1 kg','Al Doha Rice ١٠٠٠ جم').priceEgp,40);
  assert.equal(match('1 kg','Al Doha Rice ۱۰۰۰ جم').priceEgp,40);
  assert.equal(match('0.2 kg','Al Doha Rice ٢٠٠ جم').priceEgp,40);
  assert.equal(match('1 kg','Al Doha Rice 1 kg','Al Doha Rice 5 kg'),null);
});

test('mismatched source pack preserves original stale observation and price', async () => {
  const original=row({observedAt:'2026-10-01',extractedAt:'2026-10-01'});
  const base=doc([original]);
  const out=await runPriceRefresh({doc:base,today:TODAY,
    policy:policy(fakeFetch({[original.sourceUrl]:resp(200,jsonLdOffer(
      {'@type':'Offer',price:40,priceCurrency:'EGP'}, 'Al Doha Rice 1 L'))}))});
  assert.equal(out.doc.prices[0].observedAt,original.observedAt);
  assert.equal(out.doc.prices[0].priceEgp,original.priceEgp);
  assert.equal(out.doc.prices[0].extractedAt,original.extractedAt);
});
