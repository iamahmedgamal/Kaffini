// Lane F: extracted seller prices wired into the planner shopping list.
// The pure price-ui block is extracted from web/app.mjs and exercised for
// real (same pattern as planner-flows/csv-ui). The embedded tuples must
// match data/extracted-prices.json exactly -- that is the no-invented-
// prices gate -- and freshness must agree with src/price-extract.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {priceFreshness} from '../src/price-extract.mjs';
import {solveMealBudget} from '../src/engine.mjs';
import {demoInput} from '../src/fixtures.mjs';

const app = readFileSync(new URL('../web/app.mjs', import.meta.url), 'utf8');
const css = readFileSync(new URL('../web/style.css', import.meta.url), 'utf8');
const doc = JSON.parse(readFileSync(
  new URL('../data/extracted-prices.json', import.meta.url), 'utf8'));

const start = app.indexOf('// price-ui:start');
const end = app.indexOf('// price-ui:end');
assert.ok(start >= 0 && end > start, 'price-ui block markers exist');
const api = new Function(app.slice(start, end) +
  ';return {EXTRACTED_PRICE_ROWS,extractedRows,extractedFreshness,' +
  'parseExtractedPack,extractedLineOptions,extractedPriceBasket}')();
const {EXTRACTED_PRICE_ROWS, extractedRows, extractedFreshness,
  parseExtractedPack, extractedLineOptions, extractedPriceBasket} = api;

const BASKET_KEYS = ['fava beans', 'fava_beans', 'bread', 'tomato', 'oil',
  'cooking_oil', 'eggs', 'rice', 'lentils', 'onion', 'potato', 'cheese'];

test('embedded rows are verbatim extracted rows, none invented or dropped', () => {
  const source = doc.prices.filter(r => BASKET_KEYS.includes(r.ingredient));
  assert.equal(EXTRACTED_PRICE_ROWS.length, source.length);
  const key = r => JSON.stringify([r.ingredient, r.seller, r.priceEgp,
    r.pack, r.observedAt, r.validTo ?? null, r.productName]);
  assert.deepEqual(extractedRows.map(key).sort(), source.map(key).sort());
  // Every embedded row still has a source URL in the data file. The
  // only external origin the UI may name is Kaffini's own price API;
  // fetch itself lives in the client modules, never in the page.
  for (const r of source) assert.match(r.sourceUrl, /^https:\/\//);
  assert.deepEqual([...app.matchAll(/https?:\/\/[^'\s]+/g)].map(m => m[0]),
    ['https://kaffini-prices.ahmedgamalhq.workers.dev']);
  // Price rows are embedded, never fetched. The only fetches in the
  // app are the calories photo analyze/delete contract plans.
  for (const target of [...app.matchAll(/\bfetch\(([^,)]+)/g)].map(m => m[1]))
    assert.equal(target, 'KAFFINI_API_BASE+plan.endpoint');
});

test('UI freshness agrees with src/price-extract.mjs on every row', () => {
  for (const today of ['2026-12-26', '2026-12-27', '2027-02-01'])
    for (const r of doc.prices)
      assert.equal(extractedFreshness(r, today), priceFreshness(r, today),
        `${r.seller} ${r.ingredient} @ ${today}`);
  assert.equal(extractedFreshness({observedAt: '2026-12-27'}, '2026-12-26'),
    'unknown', 'future-observed rows are excluded, not shown');
});

test('pack parsing handles Arabic and English units, rejects the rest', () => {
  assert.deepEqual(parseExtractedPack('1 kg'), {amount: 1000, unit: 'g'});
  assert.deepEqual(parseExtractedPack('500 جم'), {amount: 500, unit: 'g'});
  assert.deepEqual(parseExtractedPack('1 كيلو'), {amount: 1000, unit: 'g'});
  assert.deepEqual(parseExtractedPack('700 مل'), {amount: 700, unit: 'ml'});
  assert.deepEqual(parseExtractedPack('2.2 لتر'), {amount: 2200, unit: 'ml'});
  assert.deepEqual(parseExtractedPack('30 pieces'), {amount: 30, unit: 'unit'});
  assert.deepEqual(parseExtractedPack('500g dry'), {amount: 500, unit: 'g'});
  assert.equal(parseExtractedPack('bag, count not shown'), null);
  assert.equal(parseExtractedPack('bag of 4 pieces'), null);
  assert.equal(parseExtractedPack(''), null);
});

test('default basket: cheapest extracted per item, split vs single seller', () => {
  const r = solveMealBudget(demoInput());
  const lines = r.best.carts.flatMap(c => c.lines);
  const b = extractedPriceBasket(lines, r.asOf);
  assert.equal(b.covered, lines.length);
  // Hand-checked from data/extracted-prices.json at 2026-12-26:
  // bread 4x2.25 Spinneys, fava 2x23.99, onion 17, potato 3x16.25,
  // tomato 2x14.25 (Carrefour Egypt unless named).
  assert.equal(b.splitPiasters, 15123);
  assert.deepEqual(b.single,
    {seller: 'Carrefour Egypt', covered: 5, totalPiasters: 16023});
  assert.ok(b.splitPiasters < b.single.totalPiasters);
  for (const x of b.perLine) {
    assert.ok(x.options.length >= 2, x.line.ingredient + ' alternatives');
    const costs = x.options.map(o => o.coverPiasters);
    assert.deepEqual(costs, [...costs].sort((a, c) => a - c),
      'alternatives sorted cheapest first');
    for (const o of x.options) {
      assert.ok(o.seller && o.observedAt <= r.asOf, 'seller + source date');
      assert.equal(o.coverPiasters,
        Math.round(o.packs * o.priceEgp * 100));
    }
  }
});

test('unit mismatch and aliases: bread pieces only, eggs/oil/fava mapped', () => {
  const bread = extractedLineOptions(
    {ingredient: 'bread', need: 4, unit: 'unit'}, '2026-12-26');
  assert.ok(bread.options.every(o => /piece|pcs/i.test(o.pack)),
    'toast-by-weight packs never price a baladi-bread line');
  for (const [ingredient, need, unit] of
    [['egg', 6, 'unit'], ['oil', 750, 'ml'], ['fava', 800, 'g'],
     ['rice', 1000, 'g'], ['cheese', 250, 'g'], ['lentils', 500, 'g']])
    assert.ok(extractedLineOptions({ingredient, need, unit}, '2026-12-26')
      .options.length, ingredient + ' has a fresh extracted option');
});

test('stale demotion and fictional fallback stay out of totals', () => {
  const later = extractedPriceBasket(
    [{ingredient: 'rice', need: 1000, unit: 'g', costPiasters: 3100}],
    '2027-06-01');
  assert.equal(later.splitPiasters, null);
  assert.equal(later.partialPiasters, 0);
  assert.equal(later.single, null);
  assert.ok(later.perLine[0].stale, 'stale row kept for the old-price label');
  assert.deepEqual(extractedLineOptions(
    {ingredient: 'spice_mix', need: 50, unit: 'g'}, '2026-12-26'),
    {options: [], stale: null}, 'no extracted row -> fictional label');
  const partial = extractedPriceBasket([
    {ingredient: 'rice', need: 1000, unit: 'g', costPiasters: 3100},
    {ingredient: 'spice_mix', need: 50, unit: 'g', costPiasters: 1200},
  ], '2026-12-26');
  assert.equal(partial.splitPiasters, null, 'partial is never a total');
  assert.equal(partial.covered, 1);
  assert.ok(partial.partialPiasters > 0);
  assert.equal(partial.single, null);
  assert.equal(partial.bestCoverage, 1);
});

test('shopping view wiring and AR/EN labels are in the shipped UI', () => {
  assert.match(app, /info\.append\(extractedPriceBlock\(l,r\.asOf\)\)/);
  assert.match(app,
    /extractedBasketPanel\(best\.carts\.flatMap\(c=>c\.lines\),r\.asOf,subt\)/);
  for (const label of [
    'أرخص سعر: ', 'Cheapest: ',
    'سعر قديم: ', 'Old price: ',
    'مفيش سعر مستخرج للمكوّن ده.', 'No extracted price for this ingredient.',
    'بدائل تانية', 'Other options',
    'الأرخص لكل بند', 'Cheapest per item',
    'بائع واحد: ', 'Single seller: ',
    'اتحسبت إزاي؟', 'How is this calculated?'])
    assert.ok(app.includes(label), 'missing label: ' + label);
  // Delivery/minimum honesty and not-live wording, both languages.
  assert.match(app, /من غير توصيل ولا حد أدنى/);
  assert.match(app, /excludes delivery and order minimums/);
  assert.match(app, /مش أسعار مباشرة/);
  assert.match(app, /not live prices/);
  assert.match(app, /أسعار البائعين وصلت دلوقتي/);
  assert.match(app, /Seller prices just arrived/);
});

test('price styles use only the olive/cream/tomato identity variables', () => {
  const section = css.slice(css.indexOf('/* Extracted seller prices'));
  assert.ok(section.length > 0);
  for (const cls of ['.extracted-price', '.extracted-price.stale',
    '.extracted-alternatives', '.extracted-ledger'])
    assert.ok(section.includes(cls), cls);
  assert.match(section, /border-inline-start:3px solid var\(--green\)/);
  assert.match(section, /var\(--accent\)/);
  assert.match(section, /var\(--soft\)/);
  assert.doesNotMatch(section, /gradient/);
  const hexes = [...section.matchAll(/#[0-9A-Fa-f]{6}/g)]
    .map(m => m[0].toUpperCase());
  assert.deepEqual(hexes, [], 'theme variables only, no new colour');
});
