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
  'extractedLineReferences,extractedReferenceCoverage}')();
const {EXTRACTED_PRICE_ROWS, extractedRows, extractedFreshness,
  extractedLineReferences,extractedReferenceCoverage} = api;

const BASKET_KEYS = ['fava beans', 'fava_beans', 'bread', 'tomato', 'oil',
  'cooking_oil', 'eggs', 'rice', 'lentils', 'onion', 'potato', 'cheese'];

test('embedded rows are verbatim extracted rows, none invented or dropped', () => {
  const source = doc.prices.filter(r => BASKET_KEYS.includes(r.ingredient));
  assert.equal(EXTRACTED_PRICE_ROWS.length, source.length);
  const key = r => JSON.stringify([r.ingredient, r.seller, r.priceEgp,
    r.pack, r.observedAt, r.validTo ?? null, r.productName, r.validFrom ?? null]);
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

test('seller records carry original pack price only, never simulated coverage', () => {
  const r = solveMealBudget(demoInput());
  const lines = r.best.carts.flatMap(c => c.lines);
  for (const line of lines) {
    const refs = extractedLineReferences(line, r.asOf);
    for (const ref of refs) {
      assert.equal(ref.packPiasters, Math.round(ref.priceEgp*100));
      assert.ok(ref.productName && ref.pack && ref.seller && ref.observedAt);
      assert.equal(Object.hasOwn(ref,'coverPiasters'),false);
      assert.equal(Object.hasOwn(ref,'packs'),false);
    }
  }
  const fava=extractedLineReferences({ingredient:'fava',need:2400,unit:'g'},'2026-12-27');
  assert.ok(fava.some(x=>x.pack==='500g dry'));
  const bread=extractedLineReferences({ingredient:'bread',need:14,unit:'unit'},'2026-12-27');
  assert.ok(bread.some(x=>x.pack==='1 piece small'));
  // Both remain navigation-related references; no cost or quantity conversion.
  assert.ok([...fava,...bread].every(x=>!('coverPiasters' in x)));
  assert.deepEqual(extractedLineReferences({ingredient:'spice_mix'},'2026-12-27'),[]);
});
test('stale or expired rows remain explicitly old; future and invalid excluded',()=>{
  const refs=extractedLineReferences({ingredient:'rice'},'2027-06-01');
  assert.ok(refs.length&&refs.every(x=>x.referenceState==='stale'));
  assert.equal(extractedFreshness({observedAt:'2026-12-20',validFrom:'2026-12-28'},'2026-12-27'),'unknown');
  assert.equal(extractedFreshness({observedAt:'2026-12-20',validTo:'2026-12-26'},'2026-12-27'),'stale');
});
test('hero budget status, total and gap share the solver basis only',()=>{
  const hero=app.slice(app.indexOf("const hero=el('section'"),app.indexOf('const ledgerActions='));
  assert.match(hero,/money\(shownTrial\)/);
  assert.match(hero,/money\(r\.budgetPiasters-r\.minimumFeasiblePiasters\)/);
  assert.doesNotMatch(hero,/sellerHero|extractedPriceBasket|coverPiasters/);
});
test('shopping view wiring and AR/EN labels are in the shipped UI', () => {
  assert.match(app, /info\.append\(extractedPriceBlock\(l,referenceAsOf\)\)/);
  assert.match(app,
    /extractedBasketPanel\(best\.carts\.flatMap\(c=>c\.lines\),referenceAsOf,subt\)/);
  for (const label of [
    'أسعار منتجات مرتبطة (مرجع فقط)','Related product prices (reference only)',
    'سعر قديم','Old price','للعبوة المرصودة','per observed pack',
    'أسعار استرشادية','Price references','ليه مفيش إجمالي من الأسعار دي؟','Why no seller total?'])
    assert.ok(app.includes(label), 'missing label: ' + label);
  assert.doesNotMatch(app,/sellerHeroPiasters|extractedPriceBasket|coverPiasters/);
  assert.match(app,/مش داخلين في تكلفة الخطة/);
  assert.match(app,/excluded from plan cost/);
  assert.match(app,/not live prices/);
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

test('reference family aliases never imply pack equivalence or checkout quantity',()=>{
 const q=extractedLineReferences({ingredient:'fava',need:1,unit:'g'},'2026-12-27');
 const r=extractedLineReferences({ingredient:'fava',need:999999,unit:'ml'},'2026-12-27');
 assert.deepEqual(q,r,'reference list independent of recipe quantity');
 assert.ok(q.length);
});

test('each line contributes to exactly one recent, stale-only or missing bucket',()=>{
 const lines=['rice','fava','spice_mix'].map(ingredient=>({ingredient}));
 assert.deepEqual(extractedReferenceCoverage(lines,'2026-12-27'),{total:3,recent:2,staleOnly:0,missing:1});
 assert.deepEqual(extractedReferenceCoverage(lines,'2027-06-01'),{total:3,recent:0,staleOnly:2,missing:1});
 assert.deepEqual(extractedReferenceCoverage(lines,'2025-12-27'),{total:3,recent:0,staleOnly:0,missing:3});
 assert.deepEqual(extractedReferenceCoverage([],'2026-12-27'),{total:0,recent:0,staleOnly:0,missing:0});
});
test('shopping reference labels use view date, not frozen plan calculation day',()=>{
 assert.match(app,/const referenceAsOf=isoDay\(new Date\(\)\)/);
 assert.match(app,/Items with recent observations \(last 30 days\)/);
 assert.match(app,/Items with old references only/);
 assert.match(app,/Items without available dated references/);
 assert.match(app,/References assessed on:/);
 assert.match(app,/Old price references only/);
});
