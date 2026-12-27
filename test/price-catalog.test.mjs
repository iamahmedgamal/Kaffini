// Price catalog architecture tests. Real rows come from
// data/extracted-prices.json; synthetic rows use fixture sellers
// ("Seller A", example.test sources) and exist only to pin arithmetic —
// they are never shipped data and no price here is presented as real.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  INGREDIENT_ALIASES,
  buildPriceCatalog,
  canonicalIngredientId,
  catalogFreshness,
  compareBasket,
  normalizeAvailability,
  parsePackSize,
  rankedOffers,
  toEngineStores,
} from '../src/price-catalog.mjs';

const TODAY = '2026-12-27';
const doc = JSON.parse(readFileSync(new URL('../data/extracted-prices.json', import.meta.url)));
const recipes = JSON.parse(readFileSync(new URL('../data/recipes.json', import.meta.url)));
const ingredientUnits = Object.fromEntries(recipes.ingredients.map((i) => [i.id, i.unit]));
const catalogIngredientIds = recipes.ingredients.map((i) => i.id);
const realCatalog = () => buildPriceCatalog(doc, {
  today: TODAY, ingredientUnits, catalogIngredientIds,
});

const row = (overrides = {}) => ({
  seller: 'Seller A',
  ingredient: 'rice',
  productName: 'Fixture Rice',
  priceEgp: 30,
  pack: '1 kg',
  sourceUrl: 'https://example.test/fixture',
  sourceType: 'fixture',
  observedAt: '2026-12-26',
  validFrom: null,
  validTo: null,
  note: '',
  extractedAt: '2026-12-27',
  ...overrides,
});

// --- pack parsing ----------------------------------------------------------

test('parsePackSize normalizes kg/L/piece across English and Arabic packs', () => {
  const cases = [
    // [pack, dimension, baseAmount, baseUnit]
    ['1 kg', 'mass', 1000, 'g'],
    ['5 كيلو', 'mass', 5000, 'g'],
    ['5 ك', 'mass', 5000, 'g'],
    ['1كجم', 'mass', 1000, 'g'],
    ['300 جرام', 'mass', 300, 'g'],
    ['250 جم', 'mass', 250, 'g'],
    ['٥ كيلو', 'mass', 5000, 'g'], // Arabic-Indic digits
    ['1,5 kg', 'mass', 1500, 'g'], // decimal comma
    ['0.2kg', 'mass', 200, 'g'],
    ['1.6 لتر', 'volume', 1600, 'ml'],
    ['700 مل', 'volume', 700, 'ml'],
    ['4.5 L', 'volume', 4500, 'ml'],
    ['425 ml', 'volume', 425, 'ml'],
    ['30 pcs', 'count', 30, 'piece'],
    ['bag of 4 pieces', 'count', 4, 'piece'],
    ['100 tea bags', 'count', 100, 'piece'],
    ['30 بيضة', 'count', 30, 'piece'],
  ];
  for (const [pack, dimension, baseAmount, baseUnit] of cases) {
    const parsed = parsePackSize(pack);
    assert.ok(parsed, pack);
    assert.equal(parsed.dimension, dimension, pack);
    assert.equal(parsed.baseAmount, baseAmount, pack);
    assert.equal(parsed.baseUnit, baseUnit, pack);
    assert.equal(parsed.raw, pack);
  }
  assert.equal(parsePackSize('250 g').amount, 0.25);
  assert.equal(parsePackSize('250 g').unit, 'kg');
  assert.equal(parsePackSize('700 ml').amount, 0.7);
  assert.equal(parsePackSize('700 ml').unit, 'L');
});

test('parsePackSize handles multi-packs, breakdowns, ranges and dual dimensions', () => {
  const multi = parsePackSize('700g x3');
  assert.equal(multi.baseAmount, 2100);
  assert.equal(multi.packCount, 3);
  const lead = parsePackSize('4 x 250 g');
  assert.equal(lead.baseAmount, 1000);
  assert.equal(lead.packCount, 4);
  // Stated total + breakdown must not double-count.
  const breakdown = parsePackSize('1 kg (4 x 250 g)');
  assert.equal(breakdown.baseAmount, 1000);
  assert.equal(breakdown.packCount, 4);
  // Range: guaranteed minimum is the amount, top end preserved, flagged.
  const range = parsePackSize('1100-1200 g');
  assert.equal(range.baseAmount, 1100);
  assert.equal(range.baseAmountMax, 1200);
  assert.equal(range.isRange, true);
  assert.equal(range.approximate, true);
  // Eggs state count + weight: the ingredient dimension decides primary.
  const eggs = parsePackSize('30 pieces, 1000-1080g', { preferDimension: 'count' });
  assert.equal(eggs.dimension, 'count');
  assert.equal(eggs.baseAmount, 30);
  assert.equal(eggs.secondary.dimension, 'mass');
  assert.equal(eggs.secondary.baseAmount, 1000);
  assert.equal(eggs.secondary.baseAmountMax, 1080);
  const chicken = parsePackSize('20 pieces, 1 kg', { preferDimension: 'mass' });
  assert.equal(chicken.dimension, 'mass');
  assert.equal(chicken.baseAmount, 1000);
  assert.equal(chicken.secondary.baseAmount, 20);
  // Size-qualified packs are marked so they cannot win "cheapest" by being less.
  const small = parsePackSize('1 piece small');
  assert.equal(small.baseAmount, 1);
  assert.equal(small.sizeQualified, true);
  assert.equal(small.qualifier, 'small');
  assert.equal(parsePackSize('400 g can').qualifier, 'can');
  assert.equal(parsePackSize('500g dry').qualifier, 'dry');
});

test('parsePackSize returns null instead of guessing', () => {
  for (const pack of [null, undefined, '', 'bag, count not shown', 'hello', '0 kg', '-5 kg']) {
    assert.equal(parsePackSize(pack), null, String(pack));
  }
});

test('every real extracted pack parses except the two that state no size', () => {
  const catalog = realCatalog();
  assert.equal(catalog.stats.unparsedPack, 2);
  const unparsed = catalog.products.filter((p) => !p.pack)
    .map((p) => `${p.seller}/${p.ingredient}`).sort();
  assert.deepEqual(unparsed, [
    'Seoudi Market/minced_meat',
    'Talabat Egypt (Ahl El Karm)/bread',
  ]);
});

// --- canonical ingredients -------------------------------------------------

test('canonicalIngredientId merges observed drift, keeps unknowns extensible', () => {
  assert.equal(canonicalIngredientId('cooking_oil'), 'oil');
  assert.equal(canonicalIngredientId('oil'), 'oil');
  assert.equal(canonicalIngredientId('eggs'), 'egg');
  assert.equal(canonicalIngredientId('fava beans'), 'fava');
  assert.equal(canonicalIngredientId('fava_beans'), 'fava');
  assert.equal(canonicalIngredientId('minced meat'), 'minced_meat');
  assert.equal(canonicalIngredientId('Quinoa'), 'quinoa'); // unknown kept, not dropped
  assert.equal(canonicalIngredientId('أرز', { 'أرز': 'rice' }), 'rice'); // caller alias
  assert.equal(canonicalIngredientId('أرز'), null); // no alias => unusable, not guessed
  assert.equal(canonicalIngredientId(''), null);
  assert.equal(canonicalIngredientId(null), null);
  assert.equal(INGREDIENT_ALIASES.cooking_oil, 'oil');
});

test('real catalog: canonical ingredients, counts, source/date preserved', () => {
  const catalog = realCatalog();
  assert.deepEqual({ ...catalog.stats }, {
    rowsIn: 291, products: 291, rejected: 0, duplicatesRemoved: 0, superseded: 0,
    fresh: 213, stale: 78, upcoming: 0, unknownFreshness: 0,
    unavailable: 0, unknownAvailability: 291, unparsedPack: 2,
    sellers: 23, ingredients: 45,
  });
  // Drift merged: oil+cooking_oil, eggs->egg, fava beans+fava_beans, minced meat.
  assert.equal(catalog.byIngredient.oil.productCount, 24);
  assert.equal(catalog.byIngredient.egg.productCount, 12);
  assert.equal(catalog.byIngredient.fava.productCount, 10);
  assert.equal(catalog.byIngredient.minced_meat.productCount, 11);
  assert.deepEqual(catalog.byIngredient.oil.rawIngredients, ['cooking_oil', 'oil']);
  // Ingredients outside the recipe catalog are flagged, never dropped.
  assert.equal(catalog.byIngredient.minced_meat.inCatalog, true); // lane C promoted it into the catalog
  assert.equal(catalog.byIngredient.tea.inCatalog, false);
  assert.equal(catalog.byIngredient.rice.inCatalog, true);
  // Every product keeps seller + source + observed date.
  for (const p of catalog.products) {
    assert.ok(p.seller && p.sourceUrl && p.observedAt, p.id);
    assert.ok(p.pricePiasters > 0);
  }
  // Availability was never stated in extraction rows: unknown, not invented.
  assert.ok(catalog.products.every((p) => p.availability === 'unknown'));
  assert.ok(catalog.products.every((p) => p.stockPacks === null));
});

test('real catalog: cheapest is fresh unit price, stale Amazon demoted', () => {
  const catalog = realCatalog();
  const rice = catalog.byIngredient.rice;
  const cheapest = rice.cheapestByDimension.mass;
  assert.equal(cheapest.seller, 'Kheir Zaman');
  assert.equal(cheapest.unitPrice.egp, 24.99);
  assert.equal(cheapest.unitPrice.per, 'kg');
  assert.equal(cheapest.packRaw, '5 كيلو');
  assert.equal(cheapest.observedAt, '2026-12-27');
  assert.ok(cheapest.sourceUrl);
  assert.equal(rice.mostExpensiveByDimension.mass.unitPrice.egp, 43);
  assert.equal(rice.spreadByDimension.mass.ratio, 1.72);
  // Amazon.eg rows are old crawl: present, stale, never cheapest.
  const amazon = catalog.bySeller['Amazon.eg'];
  assert.equal(amazon.freshCount, 0);
  assert.equal(amazon.staleCount, 9);
  assert.deepEqual(amazon.freshIngredientIds, []);
  assert.ok(amazon.missingIngredientIds.includes('rice'));
  const ranked = rankedOffers(catalog, 'rice');
  assert.ok(!ranked.some((r) => r.product.seller === 'Amazon.eg'));
  assert.equal(ranked[0].product.id, cheapest.id);
  assert.equal(ranked[0].pctAboveCheapest, 0);
  assert.ok(ranked.at(-1).pctAboveCheapest > 70);
  // With allowStale they trail every fresh offer, flagged — demotion, not deletion.
  const withStale = rankedOffers(catalog, 'rice', { allowStale: true });
  const firstStale = withStale.findIndex((r) => r.stale);
  assert.ok(firstStale > 0);
  assert.ok(withStale.slice(firstStale).every((r) => r.stale));
  assert.ok(withStale.some((r) => r.product.seller === 'Amazon.eg' && r.stale));
});

test('real catalog: dimensions never mix (tea bags vs grams, bread pieces vs weight)', () => {
  const catalog = realCatalog();
  assert.deepEqual(catalog.byIngredient.tea.dimensions, ['count', 'mass']);
  assert.equal(catalog.byIngredient.tea.cheapestByDimension.count.unitPrice.per, 'piece');
  assert.equal(catalog.byIngredient.tea.cheapestByDimension.mass.unitPrice.per, 'kg');
  assert.deepEqual(catalog.byIngredient.bread.dimensions, ['count', 'mass']);
  // The "1 piece small" loaf must not win cheapest bread by being smaller.
  const breadCount = rankedOffers(catalog, 'bread', { dimension: 'count' });
  assert.ok(!breadCount.some((r) => r.product.packRaw === '1 piece small'));
  assert.equal(breadCount[0].product.seller, 'Carrefour Egypt');
  const withSmall = rankedOffers(catalog, 'bread', { dimension: 'count', allowSizeQualified: true });
  assert.equal(withSmall[0].product.packRaw, '1 piece small');
});

// --- freshness / TTL --------------------------------------------------------

test('catalogFreshness: TTL boundary, validity windows, future dates', () => {
  assert.equal(catalogFreshness({ observedAt: '2026-11-27' }, TODAY).freshness, 'fresh'); // age 30
  const stale = catalogFreshness({ observedAt: '2026-11-26' }, TODAY); // age 31
  assert.equal(stale.freshness, 'stale');
  assert.deepEqual(stale.demotionReasons, ['stale_ttl']);
  assert.equal(stale.ageDays, 31);
  assert.equal(catalogFreshness({ observedAt: '2026-12-26', validTo: TODAY }, TODAY).freshness, 'fresh');
  const expired = catalogFreshness({ observedAt: '2026-12-26', validTo: '2026-12-20' }, TODAY);
  assert.equal(expired.freshness, 'stale');
  assert.deepEqual(expired.demotionReasons, ['expired_validity']);
  const upcoming = catalogFreshness(
    { observedAt: '2026-12-26', validFrom: '2026-12-28', validTo: '2027-01-05' }, TODAY);
  assert.equal(upcoming.freshness, 'upcoming');
  assert.equal(upcoming.demoted, true);
  assert.equal(catalogFreshness({ observedAt: '2027-01-01' }, TODAY).freshness, 'unknown');
  assert.equal(catalogFreshness({ observedAt: 'not-a-date' }, TODAY).freshness, 'unknown');
  // An unreadable validity window cannot prove the price is still valid.
  const unknownValidity = catalogFreshness(
    { observedAt: '2026-12-26', validTo: 'end of month' }, TODAY);
  assert.equal(unknownValidity.freshness, 'unknown');
  assert.deepEqual(unknownValidity.demotionReasons, ['unknown_validity']);
  // Configurable TTL.
  assert.equal(catalogFreshness({ observedAt: '2026-12-19' }, TODAY, 7).freshness, 'stale');
  assert.equal(catalogFreshness({ observedAt: '2026-12-20' }, TODAY, 7).freshness, 'fresh');
});

// --- availability -----------------------------------------------------------

test('normalizeAvailability only reports what the row states', () => {
  assert.deepEqual({ ...normalizeAvailability({}) },
    { availability: 'unknown', stockPacks: null, conflict: false });
  assert.equal(normalizeAvailability({ available: true }).availability, 'available');
  assert.equal(normalizeAvailability({ availability: 'out_of_stock' }).availability, 'unavailable');
  assert.equal(normalizeAvailability({ availability: 'متاح' }).availability, 'available');
  assert.deepEqual({ ...normalizeAvailability({ stockPacks: 0 }) },
    { availability: 'unavailable', stockPacks: 0, conflict: false });
  assert.deepEqual({ ...normalizeAvailability({ stockPacks: 5 }) },
    { availability: 'available', stockPacks: 5, conflict: false });
  const conflict = normalizeAvailability({ stockPacks: 5, available: false });
  assert.equal(conflict.availability, 'unavailable');
  assert.equal(conflict.conflict, true);
});

test('unavailable and unknown-availability policies change who may compete', () => {
  const catalog = buildPriceCatalog([
    row({ seller: 'Seller Cheap But Out', priceEgp: 10, availability: 'out_of_stock' }),
    row({ seller: 'Seller Unknown', priceEgp: 20 }),
    row({ seller: 'Seller Known', priceEgp: 30, available: true }),
  ], { today: TODAY });
  // Out-of-stock stays in the catalog but never wins.
  assert.equal(catalog.byIngredient.rice.productCount, 3);
  assert.equal(catalog.byIngredient.rice.unavailableCount, 1);
  assert.equal(catalog.byIngredient.rice.cheapestByDimension.mass.seller, 'Seller Unknown');
  const knownOnly = rankedOffers(catalog, 'rice', { availabilityPolicy: 'known-only' });
  assert.deepEqual(knownOnly.map((r) => r.product.seller), ['Seller Known']);
  assert.throws(
    () => rankedOffers(catalog, 'rice', { availabilityPolicy: 'whatever' }),
    (e) => e.code === 'invalid_availability_policy');
});

// --- build hygiene ----------------------------------------------------------

test('rejected rows carry reasons; exact duplicates are counted, not doubled', () => {
  const good = row();
  const catalog = buildPriceCatalog([
    good,
    { ...good }, // exact duplicate
    row({ seller: 'Seller B', sourceUrl: '' }),
    row({ seller: 'Seller C', priceEgp: 0 }),
    row({ seller: 'Seller D', observedAt: 'yesterday' }),
    row({ seller: '' }),
    row({ seller: 'Seller E', ingredient: 'أرز' }),
    'not a row',
  ], { today: TODAY });
  assert.equal(catalog.stats.rowsIn, 8);
  assert.equal(catalog.stats.products, 1);
  assert.equal(catalog.stats.duplicatesRemoved, 1);
  assert.equal(catalog.stats.rejected, 6);
  const reasons = catalog.rejected.flatMap((r) => r.reasons);
  for (const reason of ['missing_source', 'invalid_price', 'missing_observed_date',
    'missing_seller', 'missing_ingredient', 'not_a_row']) {
    assert.ok(reasons.includes(reason), reason);
  }
  assert.throws(() => buildPriceCatalog('nope', { today: TODAY }),
    (e) => e.code === 'invalid_price_rows');
  assert.throws(() => buildPriceCatalog([], { today: '27-12-2026' }),
    (e) => e.code === 'invalid_today');
});

test('a newer observation supersedes the older snapshot of the same product', () => {
  const catalog = buildPriceCatalog([
    row({ priceEgp: 30, observedAt: '2026-12-20', extractedAt: '2026-12-20' }),
    row({ priceEgp: 32, observedAt: '2026-12-26', extractedAt: '2026-12-27' }),
    row({ seller: 'Seller B', priceEgp: 31 }),
  ], { today: TODAY });
  assert.equal(catalog.stats.products, 3);
  assert.equal(catalog.stats.superseded, 1);
  const st = catalog.stats;
  assert.equal(
    st.fresh + st.stale + st.upcoming + st.unknownFreshness + st.superseded,
    st.products);
  const old = catalog.products.find((p) => p.priceEgp === 30);
  const current = catalog.products.find((p) => p.priceEgp === 32);
  assert.equal(old.supersededBy, current.id);
  assert.ok(old.demotionReasons.includes('superseded'));
  // Cheapest competing price is Seller B at 31; the superseded 30 never wins.
  assert.equal(catalog.byIngredient.rice.cheapestByDimension.mass.priceEgp, 31);
  assert.ok(!rankedOffers(catalog, 'rice', { allowStale: true })
    .some((r) => r.product.id === old.id));
});

test('catalog is a frozen snapshot and input order cannot change the answer', () => {
  const a = realCatalog();
  const b = buildPriceCatalog([...doc.prices].reverse(), {
    today: TODAY, ingredientUnits, catalogIngredientIds,
  });
  assert.deepEqual({ ...a.stats }, { ...b.stats });
  for (const id of Object.keys(a.byIngredient)) {
    for (const dimension of a.byIngredient[id].dimensions) {
      assert.equal(
        a.byIngredient[id].cheapestByDimension[dimension]?.id,
        b.byIngredient[id].cheapestByDimension[dimension]?.id,
        `${id}/${dimension}`);
    }
  }
  assert.ok(Object.isFrozen(a));
  assert.ok(Object.isFrozen(a.products));
  assert.ok(Object.isFrozen(a.products[0]));
  assert.throws(() => a.products.push(a.products[0]), TypeError);
});

test('hostile ingredient ids cannot pollute prototypes', () => {
  const catalog = buildPriceCatalog([
    row({ ingredient: '__proto__' }),
    row({ seller: 'Seller B', ingredient: 'constructor' }),
  ], { today: TODAY });
  assert.equal({}.polluted, undefined);
  assert.ok(catalog.byIngredient.proto);
  assert.equal(catalog.byIngredient.constructor.ingredient, 'constructor');
});

// --- ranking ----------------------------------------------------------------

test('unit price ranking: bigger pack can be cheaper per kg, spread is explicit', () => {
  const catalog = buildPriceCatalog([
    row({ seller: 'Seller A', priceEgp: 30, pack: '1 kg' }),
    row({ seller: 'Seller B', productName: 'Fixture Rice 5kg', priceEgp: 125, pack: '5 kg' }),
  ], { today: TODAY });
  const ranked = rankedOffers(catalog, 'rice');
  assert.equal(ranked[0].product.seller, 'Seller B');
  assert.equal(ranked[0].unitPriceEgp, 25);
  assert.equal(ranked[1].unitPriceEgp, 30);
  assert.equal(ranked[1].pctAboveCheapest, 20);
  assert.equal(catalog.byIngredient.rice.spreadByDimension.mass.ratio, 1.2);
  assert.deepEqual(rankedOffers(catalog, 'no-such-ingredient'), []);
});

// --- basket comparison ------------------------------------------------------

const basketCatalog = () => buildPriceCatalog([
  row({ seller: 'Seller A', priceEgp: 30 }),
  row({ seller: 'Seller A', ingredient: 'eggs', productName: 'Fixture Eggs 10', priceEgp: 50, pack: '10 pieces' }),
  row({ seller: 'Seller A', ingredient: 'milk', productName: 'Fixture Milk', priceEgp: 40, pack: '1 L' }),
  row({ seller: 'Seller B', productName: 'Fixture Rice 5kg', priceEgp: 125, pack: '5 kg' }),
  row({ seller: 'Seller B', ingredient: 'eggs', productName: 'Fixture Eggs 30', priceEgp: 135, pack: '30 pieces' }),
  // Seller B has no milk: availability differs per seller.
  row({ seller: 'Seller C', priceEgp: 28 }),
  row({ seller: 'Seller C', ingredient: 'eggs', productName: 'Fixture Eggs 10', priceEgp: 55, pack: '10 pieces' }),
  row({ seller: 'Seller C', ingredient: 'milk', productName: 'Fixture Milk', priceEgp: 38, pack: '1 L' }),
], { today: TODAY, ingredientUnits });
const basketNeeds = [
  { ingredient: 'rice', amount: 2, unit: 'kg' },
  { ingredient: 'egg', amount: 20, unit: 'piece' },
  { ingredient: 'milk', amount: 2, unit: 'L' },
];

test('compareBasket: cheapest split vs best single seller, exact piasters', () => {
  const result = compareBasket(basketCatalog(), basketNeeds);
  assert.equal(result.complete, true);
  assert.deepEqual(result.uncovered, []);
  // Split by line cost: rice Seller C 2x28 (Seller B's 5kg pack is cheaper
  // per kg but costs 125 at the till for a 2kg need), eggs Seller A 2x50,
  // milk Seller C 2x38.
  const splitByIngredient = Object.fromEntries(
    result.split.lines.map((l) => [l.ingredient, l]));
  assert.equal(splitByIngredient.rice.seller, 'Seller C');
  assert.equal(splitByIngredient.rice.packs, 2);
  assert.equal(splitByIngredient.rice.lineCostPiasters, 5600);
  assert.equal(splitByIngredient.egg.seller, 'Seller A');
  assert.equal(splitByIngredient.milk.seller, 'Seller C');
  assert.equal(result.split.totalPiasters, 23200);
  assert.equal(result.split.totalEgp, 232);
  assert.equal(result.split.sellerCount, 2);
  for (const line of result.split.lines) {
    assert.ok(line.sourceUrl && line.observedAt && line.productName, line.ingredient);
    assert.equal(line.stale, false);
  }
  // Single seller: A 240 < C 242; B cannot cover milk and says so.
  assert.equal(result.singleSeller.best.seller, 'Seller A');
  assert.equal(result.singleSeller.best.totalPiasters, 24000);
  assert.deepEqual(result.singleSeller.ranked.map((s) => s.seller), ['Seller A', 'Seller C']);
  assert.equal(result.singleSeller.incomplete.length, 1);
  assert.equal(result.singleSeller.incomplete[0].seller, 'Seller B');
  assert.deepEqual(result.singleSeller.incomplete[0].missingIngredientIds, ['milk']);
  assert.equal(result.comparison.cheaper, 'split');
  assert.equal(result.comparison.savingsPiasters, 800);
  assert.equal(result.comparison.savingsEgp, 8);
  assert.equal(result.comparison.savingsPct, 3.33);
  assert.equal(result.comparison.goodsOnly, true);
});

test('compareBasket: delivery fees can erase split savings; minimums are flagged', () => {
  const fees = {
    'Seller A': { deliveryEgp: 20 },
    'Seller B': { deliveryEgp: 20 },
    'Seller C': { deliveryEgp: 20 },
  };
  const withFees = compareBasket(basketCatalog(), basketNeeds, { sellerFees: fees });
  assert.equal(withFees.split.totalPiasters, 27200); // 232 goods + 2 deliveries
  assert.equal(withFees.singleSeller.best.totalPiasters, 26000); // 240 + 1 delivery
  assert.equal(withFees.comparison.cheaper, 'single');
  assert.equal(withFees.comparison.savingsPiasters, -1200);
  assert.equal(withFees.comparison.goodsOnly, false);

  const withMinimum = compareBasket(basketCatalog(), basketNeeds, {
    sellerFees: { 'Seller A': { minimumEgp: 250 } },
  });
  const sellerA = withMinimum.singleSeller.ranked.find((s) => s.seller === 'Seller A');
  assert.equal(sellerA.meetsAllMinimums, false);
  assert.equal(withMinimum.singleSeller.best.seller, 'Seller C');
});

test('compareBasket: uncovered needs are named, never padded with invented prices', () => {
  const catalog = basketCatalog();
  const missing = compareBasket(catalog, [
    { ingredient: 'rice', amount: 1, unit: 'kg' },
    { ingredient: 'quinoa', amount: 1, unit: 'kg' },
  ]);
  assert.equal(missing.complete, false);
  assert.equal(missing.uncovered.length, 1);
  assert.equal(missing.uncovered[0].ingredient, 'quinoa');
  assert.equal(missing.uncovered[0].reason, 'no_products');
  assert.equal(missing.comparison, null);
  assert.equal(missing.split.complete, false);
  assert.equal(missing.split.lines.length, 1); // covered part still priced honestly

  // Dimension mismatch: tea by the bag cannot fill a need in grams.
  const teaCatalog = buildPriceCatalog([
    row({ ingredient: 'tea', productName: 'Fixture Tea Bags', priceEgp: 120, pack: '100 tea bags' }),
  ], { today: TODAY });
  const mismatch = compareBasket(teaCatalog, [{ ingredient: 'tea', amount: 250, unit: 'g' }]);
  assert.equal(mismatch.complete, false);
  assert.equal(mismatch.uncovered[0].reason, 'dimension_mismatch');

  // Duplicate needs merge; conflicting dimensions are a caller error.
  const merged = compareBasket(catalog, [
    { ingredient: 'rice', amount: 500, unit: 'g' },
    { ingredient: 'rice', amount: 0.5, unit: 'kg' },
  ]);
  assert.equal(merged.split.lines.length, 1);
  assert.equal(merged.split.lines[0].need.baseAmount, 1000);
  assert.throws(() => compareBasket(catalog, [
    { ingredient: 'rice', amount: 1, unit: 'kg' },
    { ingredient: 'rice', amount: 2, unit: 'piece' },
  ]), (e) => e.code === 'conflicting_need_dimension');
  assert.throws(() => compareBasket(catalog, []), (e) => e.code === 'invalid_needs');
  assert.throws(() => compareBasket(catalog, [{ ingredient: 'rice', amount: 1, unit: 'stone' }]),
    (e) => e.code === 'invalid_need_unit');
});

test('compareBasket: stale is a flagged fallback, fresh always beats a stale bargain', () => {
  const staleCheap = row({
    seller: 'Seller Old', priceEgp: 15, observedAt: '2026-10-01', extractedAt: '2026-10-01',
  });
  const fresh = row({ seller: 'Seller Fresh', priceEgp: 30 });
  const need = [{ ingredient: 'rice', amount: 1, unit: 'kg' }];

  const both = buildPriceCatalog([staleCheap, fresh], { today: TODAY });
  assert.equal(compareBasket(both, need).split.lines[0].seller, 'Seller Fresh');
  assert.equal(
    compareBasket(both, need, { allowStale: true }).split.lines[0].seller, 'Seller Fresh');

  const onlyStale = buildPriceCatalog([staleCheap], { today: TODAY });
  const refused = compareBasket(onlyStale, need);
  assert.equal(refused.complete, false);
  assert.equal(refused.uncovered[0].reason, 'stale');
  const fallback = compareBasket(onlyStale, need, { allowStale: true });
  assert.equal(fallback.complete, true);
  assert.equal(fallback.split.lines[0].stale, true);
  assert.equal(fallback.split.lines[0].observedAt, '2026-10-01');
  // The demoted fallback is also visible on the ingredient entry.
  assert.equal(onlyStale.byIngredient.rice.cheapestByDimension.mass, null);
  assert.equal(onlyStale.byIngredient.rice.cheapestStaleByDimension.mass.seller, 'Seller Old');
});

test('compareBasket: known stock caps packs; unknown stock is flagged on the line', () => {
  const catalog = buildPriceCatalog([
    row({
      seller: 'Seller Low Stock', ingredient: 'eggs', productName: 'Fixture Eggs 30',
      priceEgp: 90, pack: '30 pieces', stockPacks: 1,
    }),
    row({
      seller: 'Seller Plenty', ingredient: 'eggs', productName: 'Fixture Eggs 30',
      priceEgp: 150, pack: '30 pieces',
    }),
  ], { today: TODAY, ingredientUnits });
  const need = [{ ingredient: 'egg', amount: 60, unit: 'piece' }];
  const result = compareBasket(catalog, need);
  // 2 packs needed, only 1 in stock at the cheap seller: it cannot fill.
  assert.equal(result.split.lines[0].seller, 'Seller Plenty');
  assert.equal(result.split.lines[0].packs, 2);
  assert.equal(result.split.lines[0].availability, 'unknown');
  assert.equal(result.split.lines[0].stockPacks, null);
  const knownOnly = compareBasket(catalog, need, { availabilityPolicy: 'known-only' });
  assert.equal(knownOnly.complete, false);
  assert.ok(knownOnly.uncovered[0].rejectionReasons.includes('insufficient_stock'));
  assert.ok(knownOnly.uncovered[0].rejectionReasons.includes('unknown_availability'));
});

test('compareBasket on real extracted prices: split never loses goods-only', () => {
  const catalog = realCatalog();
  const result = compareBasket(catalog, [
    { ingredient: 'rice', amount: 5, unit: 'kg' },
    { ingredient: 'egg', amount: 30, unit: 'piece' },
    { ingredient: 'oil', amount: 1, unit: 'L' },
    { ingredient: 'milk', amount: 1, unit: 'L' },
    { ingredient: 'sugar', amount: 1, unit: 'kg' },
  ]);
  assert.equal(result.complete, true);
  assert.ok(result.comparison);
  assert.ok(result.split.totalPiasters <= result.singleSeller.best.totalPiasters);
  assert.equal(
    result.comparison.savingsPiasters,
    result.singleSeller.best.totalPiasters - result.split.totalPiasters);
  for (const line of result.split.lines) {
    assert.equal(line.freshness, 'fresh');
    assert.ok(line.sourceUrl.startsWith('http'));
    assert.ok(line.observedAt >= '2026-11-27'); // inside the 30-day TTL
  }
  // Amazon.eg (all stale) is listed as unable to cover, with what it misses.
  const amazon = result.singleSeller.incomplete.find((s) => s.seller === 'Amazon.eg');
  assert.ok(amazon);
  assert.equal(amazon.coveredCount, 0);
  assert.equal(amazon.missingIngredientIds.length, 5);
});

// --- engine adapter ---------------------------------------------------------

test('toEngineStores emits exact engine offer fields, slugs and honest stock', () => {
  const catalog = realCatalog();
  const { stores, sellerIds, skipped, derived, warnings } = toEngineStores(catalog);
  assert.equal(stores.length, 23);
  assert.ok(warnings.includes('engine_store_cap_exceeded')); // engine caps at 5
  const ids = Object.values(sellerIds);
  assert.equal(new Set(ids).size, ids.length);
  for (const id of ids) assert.match(id, /^[a-z][a-z0-9_-]{0,39}$/);
  const offerFields = ['ingredient', 'packAmount', 'unit', 'pricePiasters',
    'stockPacks', 'observedOn', 'validThrough'];
  for (const store of stores) {
    assert.deepEqual(Object.keys(store).sort(),
      ['deliveryPiasters', 'id', 'minimumPiasters', 'offers']);
    for (const offer of store.offers) {
      assert.deepEqual(Object.keys(offer).sort(), [...offerFields].sort());
      assert.ok(['g', 'ml', 'unit'].includes(offer.unit));
      assert.ok(Number.isSafeInteger(offer.packAmount) && offer.packAmount > 0);
      // Stock was never observed: null passes through, never invented.
      assert.equal(offer.stockPacks, null);
      assert.ok(offer.validThrough >= offer.observedOn);
    }
  }
  // Egg offers are counted in units; derived validThrough is labelled.
  const eggOffer = stores.flatMap((s) => s.offers).find((o) => o.ingredient === 'egg');
  assert.equal(eggOffer.unit, 'unit');
  assert.ok(derived.length > 0);
  assert.ok(derived.every((d) => d.field === 'validThrough' && d.from === 'observedAt+ttlDays'));
  // Tea has no canonical dimension in the recipe catalog: each seller's
  // single-dimension offer passes through, so units differ across sellers
  // (bags vs grams) until ingredientUnits pins tea to one dimension.
  const teaUnits = new Set(stores.flatMap((s) => s.offers)
    .filter((o) => o.ingredient === 'tea').map((o) => o.unit));
  assert.deepEqual([...teaUnits].sort(), ['g', 'unit']);
  assert.ok(skipped.every((s) => s.reason === 'no_eligible_product'));

  // Assuming stock is the caller's explicit decision, visible in the call.
  const assumed = toEngineStores(catalog, { assumeStockPacks: 10 });
  assert.ok(assumed.stores.flatMap((s) => s.offers).every((o) => o.stockPacks === 10));
  assert.throws(() => toEngineStores(catalog, { assumeStockPacks: -1 }),
    (e) => e.code === 'invalid_assume_stock_packs');
});

test('toEngineStores: ingredientUnits resolves ambiguous dimensions', () => {
  const rows = [
    row({ ingredient: 'cheese', productName: 'Fixture Cheese Triangles', priceEgp: 31, pack: '8 pieces' }),
    row({ ingredient: 'cheese', productName: 'Fixture Cheese Block', priceEgp: 50, pack: '250 g' }),
  ];
  const noUnits = toEngineStores(buildPriceCatalog(rows, { today: TODAY }));
  assert.equal(noUnits.stores[0].offers.length, 0);
  assert.equal(noUnits.skipped[0].reason, 'ambiguous_dimension');
  const withUnits = toEngineStores(buildPriceCatalog(rows, {
    today: TODAY, ingredientUnits: { cheese: 'g' },
  }));
  assert.equal(withUnits.stores[0].offers.length, 1);
  assert.equal(withUnits.stores[0].offers[0].packAmount, 250);
  assert.equal(withUnits.stores[0].offers[0].unit, 'g');
  assert.equal(withUnits.stores[0].offers[0].validThrough, '2027-01-25'); // observed + 30d TTL
});

// --- scale ------------------------------------------------------------------

test('scale smoke: 1200 products / 60 ingredients build and compare', () => {
  const rows = [];
  for (let s = 0; s < 20; s++) {
    for (let i = 0; i < 60; i++) {
      rows.push(row({
        seller: `Fixture Seller ${s}`,
        ingredient: `ingredient_${i}`,
        productName: `Fixture Product ${i}`,
        priceEgp: 10 + ((s * 7 + i * 13) % 90),
        pack: i % 3 === 0 ? '1 kg' : i % 3 === 1 ? '1 L' : '10 pieces',
        sourceUrl: `https://example.test/${s}/${i}`,
      }));
    }
  }
  const catalog = buildPriceCatalog(rows, { today: TODAY });
  assert.equal(catalog.stats.products, 1200);
  assert.equal(catalog.stats.ingredients, 60);
  assert.equal(catalog.stats.sellers, 20);
  const needs = Array.from({ length: 20 }, (_, i) => ({
    ingredient: `ingredient_${i}`,
    amount: 2,
    unit: i % 3 === 0 ? 'kg' : i % 3 === 1 ? 'L' : 'piece',
  }));
  const result = compareBasket(catalog, needs);
  assert.equal(result.complete, true);
  assert.ok(result.comparison.savingsPiasters >= 0);
  // Repeated baskets over the same snapshot stay consistent (cached index).
  assert.equal(compareBasket(catalog, needs).split.totalPiasters, result.split.totalPiasters);
});
