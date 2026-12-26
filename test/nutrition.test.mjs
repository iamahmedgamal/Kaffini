import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {
  NUTRITION_SCHEMA, normalizeNutritionQuery, normalizeNutritionEntry,
  createNutritionBook, kcalRangePer100g, nutritionLabel, searchNutrition,
  ingredientCalories, recipeCalories, mealCalories, dayCalories,
  buildUsdaFoodUrl, buildUsdaSearchUrl, buildOpenFoodFactsProductUrl,
  buildOpenFoodFactsSearchUrl, parseUsdaFood, parseOpenFoodFactsProduct,
  nutritionFetchPlan, nutritionCoverage, serializeNutritionBook,
  deserializeNutritionBook,
} from '../src/nutrition.mjs';

const data = JSON.parse(readFileSync(
  new URL('../data/nutrition-sources.json', import.meta.url), 'utf8'));
const book = createNutritionBook(data.entries);
const byId = (id) => book.entries.find((e) => e.ingredientId === id);

test('bundled data loads clean: 24 sourced, 1 estimate, 2 pending', () => {
  assert.deepEqual(book.rejected, []);
  const cov = nutritionCoverage(book);
  assert.equal(cov.total, 27);
  assert.equal(cov.sourced, 24);
  assert.equal(cov.estimate, 1);
  assert.equal(cov.pending_fetch, 2);
  assert.deepEqual(cov.pendingIds, ['bread', 'cheese']);
  assert.deepEqual(cov.estimateIds, ['oil']);
});

test('every precise kcal carries a USDA source id + url; pending is null', () => {
  for (const e of book.entries) {
    if (e.status === 'sourced') {
      assert.equal(e.source.provider, 'usda_fdc', e.ingredientId);
      assert.match(e.source.sourceId, /^\d+$/, e.ingredientId);
      assert.match(e.source.url, /^https:\/\/fdc\.nal\.usda\.gov\/food-details\/\d+\/nutrients$/);
      assert.ok(e.kcalPer100g > 0 && e.kcalPer100g <= 1000, e.ingredientId);
      assert.equal(e.isEstimate, false);
    }
    if (e.status === 'pending_fetch') {
      assert.equal(e.kcalPer100g, null, e.ingredientId);
      assert.equal(kcalRangePer100g(e), null, e.ingredientId);
      assert.ok(e.fetchQuery.usdaSearch || e.fetchQuery.openFoodFactsSearch);
    }
  }
  // spot-check the verified record values, dry vs cooked kept apart
  assert.equal(byId('rice').kcalPer100g, 365);
  assert.equal(byId('rice').source.sourceId, '169756');
  assert.equal(byId('rice_cooked').kcalPer100g, 130);
  assert.equal(byId('lentils').kcalPer100g, 352);
  assert.equal(byId('red_lentils').kcalPer100g, 358);
  assert.equal(byId('egg').kcalPer100g, 143);
  assert.equal(byId('fava').kcalPer100g, 110);
  assert.equal(byId('olive_oil').kcalPer100g, 884);
});

test('generic oil is a labelled estimate range, never a precise value', () => {
  const oil = byId('oil');
  assert.equal(oil.kcalPer100g, null);
  assert.deepEqual(oil.kcalRangePer100g, {min: 884, max: 884});
  assert.equal(oil.isEstimate, true);
  assert.match(nutritionLabel(oil, {lang: 'ar'}), /تقدير/);
  assert.match(nutritionLabel(oil, {lang: 'en'}), /estimate/);
  const line = ingredientCalories(book, {ingredientId: 'oil', grams: 10});
  assert.deepEqual(line.kcal, {min: 88.4, max: 88.4});
  assert.equal(line.isEstimate, true);
  assert.match(line.labels.ar, /تقدير/);
});

test('validation refuses dressed-up values', () => {
  const base = {ingredientId: 'x', ar: 'س', en: 'X', state: 'raw'};
  // precise kcal without source
  assert.ok(normalizeNutritionEntry({...base, status: 'sourced', kcalPer100g: 100})
    .errors.includes('sourced_source_missing'));
  // estimate wearing a precise number
  assert.ok(normalizeNutritionEntry({...base, status: 'estimate', kcalPer100g: 100,
    kcalRangePer100g: {min: 90, max: 110}, estimateBasisAr: 'أ', estimateBasisEn: 'a',
    source: {provider: 'usda_fdc', sourceId: '1', sourceName: 'X',
      url: 'https://fdc.nal.usda.gov/food-details/1/nutrients'}})
    .errors.includes('estimate_precise_kcal_forbidden'));
  // pending wearing a number
  assert.ok(normalizeNutritionEntry({...base, status: 'pending_fetch', kcalPer100g: 100,
    fetchQuery: {usdaSearch: 'x'}}).errors.includes('pending_kcal_forbidden'));
  // absurd kcal and unsafe url
  assert.ok(normalizeNutritionEntry({...base, status: 'sourced', kcalPer100g: 5000,
    source: {provider: 'usda_fdc', sourceId: '1', sourceName: 'X',
      url: 'javascript:alert(1)'}}).errors.length >= 2);
  // duplicate ids rejected, good rows survive
  const dup = createNutritionBook([data.entries[0], data.entries[0]]);
  assert.equal(dup.entries.length, 1);
  assert.equal(dup.rejected[0].errors[0], 'duplicate_ingredient_id');
});

test('search an item: Arabic aliases, folding, English, pending labelled', () => {
  const rice = searchNutrition(book, 'رز');
  assert.equal(rice[0].entry.ingredientId, 'rice');
  assert.equal(rice[0].kcalPer100g, 365);
  assert.match(rice[0].labels.ar, /365 سعرة لكل 100 جم/);
  assert.match(rice[0].labels.ar, /169756/);
  assert.equal(searchNutrition(book, 'عدس أصفر')[0].entry.ingredientId, 'red_lentils');
  assert.equal(searchNutrition(book, 'بيضه')[0].entry.ingredientId, 'egg'); // ة/ه fold
  assert.equal(searchNutrition(book, 'زيت زيتون')[0].entry.ingredientId, 'olive_oil');
  assert.equal(searchNutrition(book, 'chicken breast')[0].entry.ingredientId, 'chicken_breast');
  assert.equal(searchNutrition(book, 'Eggs')[0].entry.ingredientId, 'egg');
  // baladi bread surfaces as honestly unknown, not a borrowed number
  const bread = searchNutrition(book, 'عيش بلدي');
  assert.equal(bread[0].entry.ingredientId, 'bread');
  assert.equal(bread[0].known, false);
  assert.equal(bread[0].kcalPer100g, null);
  assert.match(bread[0].labels.ar, /غير معروفة/);
  assert.match(bread[0].labels.en, /not known yet/);
  assert.deepEqual(searchNutrition(book, '   '), []);
  assert.deepEqual(searchNutrition(book, 'سوشي ياباني فاخر'), []);
  assert.equal(normalizeNutritionQuery('بَيضـة'), 'بيضه');
});

test('search ranking is deterministic regardless of entry order', () => {
  const reversed = createNutritionBook([...data.entries].reverse());
  const a = searchNutrition(book, 'عدس').map((r) => r.entry.ingredientId);
  const b = searchNutrition(reversed, 'عدس').map((r) => r.entry.ingredientId);
  assert.deepEqual(a, b);
  assert.ok(a.includes('lentils') && a.includes('red_lentils'));
});

test('ingredient amount: grams, kg, piece with typical weight, ml gate', () => {
  assert.deepEqual(
    ingredientCalories(book, {ingredientId: 'rice', grams: 200}).kcal,
    {min: 730, max: 730});
  assert.deepEqual(
    ingredientCalories(book, {ingredientId: 'rice', amount: 0.5, unit: 'kg'}).kcal,
    {min: 1825, max: 1825});
  const egg = ingredientCalories(book, {ingredientId: 'egg', amount: 2, unit: 'unit'});
  assert.equal(egg.grams, 100); // 2 x typical 50 g, flagged
  assert.deepEqual(egg.kcal, {min: 143, max: 143});
  assert.equal(egg.typicalUnitUsed, true);
  assert.equal(egg.isEstimate, true);
  assert.match(egg.labels.ar, /بيضة كبيرة تقريبًا: 50 جم/);
  const weighed = ingredientCalories(book,
    {ingredientId: 'egg', amount: 2, unit: 'unit', gramsPerUnit: 60});
  assert.equal(weighed.typicalUnitUsed, false);
  assert.deepEqual(weighed.kcal, {min: 171.6, max: 171.6});
  // ml without density is refused, never assumed 1 ml = 1 g
  const milk = ingredientCalories(book, {ingredientId: 'milk', amount: 250, unit: 'ml'});
  assert.equal(milk.known, false);
  assert.equal(milk.error, 'density_missing_for_ml');
  const milk2 = ingredientCalories(book,
    {ingredientId: 'milk', amount: 250, unit: 'ml', densityGPerMl: 1.03});
  assert.equal(milk2.known, true);
  assert.equal(ingredientCalories(book, {ingredientId: 'nope', grams: 10}).error,
    'ingredient_unknown');
  assert.equal(ingredientCalories(book, {ingredientId: 'bread', grams: 100}).error,
    'kcal_pending_fetch');
});

test('recipe calories: total, per serving, scaled servings, per meal', () => {
  // ful plate for 4: 400 g cooked fava + 40 g oil + 200 g tomato
  const recipe = {id: 'ful', servings: 4, ingredients: [
    {ingredientId: 'fava', grams: 400},
    {ingredientId: 'oil', grams: 40},
    {ingredientId: 'tomato', grams: 200},
  ]};
  const r = recipeCalories(book, recipe);
  // 440 + 353.6 + 36 = 829.6 total; /4 = 207.4 per serving
  assert.deepEqual(r.total.kcal, {min: 829.6, max: 829.6});
  assert.deepEqual(r.perServing.kcal, {min: 207.4, max: 207.4});
  assert.deepEqual(r.perMeal.kcal, {min: 207.4, max: 207.4});
  assert.equal(r.total.complete, true);
  assert.equal(r.total.isEstimate, true); // generic oil inside
  assert.match(r.labels.ar.perMeal, /للوجبة: 207 سعرة/);
  assert.match(r.labels.en.perServing, /Per serving: 207 kcal/);
  // cook the same recipe for 6: lines scale 1.5, per serving unchanged
  const r6 = recipeCalories(book, recipe, {servings: 6});
  assert.equal(r6.scale, 1.5);
  assert.deepEqual(r6.total.kcal, {min: 1244.4, max: 1244.4});
  assert.deepEqual(r6.perServing.kcal, {min: 207.4, max: 207.4});
  // two servings on one plate doubles the per-meal figure only
  const plate = recipeCalories(book, recipe, {servingsPerMeal: 2});
  assert.deepEqual(plate.perMeal.kcal, {min: 414.8, max: 414.8});
  assert.deepEqual(plate.perServing.kcal, {min: 207.4, max: 207.4});
});

test('unknown line keeps total incomplete: at-least, never silently zero', () => {
  const r = recipeCalories(book, {id: 'ful_bread', servings: 1, ingredients: [
    {ingredientId: 'fava', grams: 200},
    {ingredientId: 'bread', grams: 120},
  ]});
  assert.equal(r.total.complete, false);
  assert.deepEqual(r.total.kcal, {min: 220, max: null});
  assert.deepEqual(r.total.missing, ['bread']);
  assert.match(r.labels.ar.total, /على الأقل 220 سعرة/);
  assert.match(r.labels.ar.total, /ناقص: bread/);
  assert.match(r.labels.en.total, /at least 220 kcal/);
});

test('daily total sums per-meal plates and stays honest when partial', () => {
  const day = dayCalories(book, {meals: [
    {id: 'breakfast', ingredients: [
      {ingredientId: 'egg', amount: 2, unit: 'unit'},
      {ingredientId: 'tomato', grams: 100}]},
    {id: 'lunch', recipe: {id: 'rice_chicken', servings: 2, ingredients: [
      {ingredientId: 'rice', grams: 300},
      {ingredientId: 'chicken_breast', grams: 400}]}},
    {id: 'dinner', ingredients: [{ingredientId: 'yogurt', grams: 170}]},
  ]});
  // breakfast 143+18=161; lunch (1095+480)/2=787.5; dinner 103.7
  assert.deepEqual(day.meals.map((m) => m.kcal.min), [161, 787.5, 103.7]);
  assert.deepEqual(day.kcal, {min: 1052.2, max: 1052.2});
  assert.equal(day.complete, true);
  assert.match(day.labels.ar, /إجمالي اليوم: 1052 سعرة/);
  assert.match(day.labels.en, /Daily total: 1052 kcal/);

  const partial = dayCalories(book, [
    {id: 'breakfast', ingredients: [{ingredientId: 'fava', grams: 200},
      {ingredientId: 'bread', grams: 100}]},
    {id: 'dinner', ingredients: [{ingredientId: 'yogurt', grams: 100}]},
  ]);
  assert.equal(partial.complete, false);
  assert.deepEqual(partial.kcal, {min: 281, max: null}); // 220 known + 61
  assert.deepEqual(partial.missing, ['breakfast']);
  assert.match(partial.labels.ar, /على الأقل 281 سعرة/);
});

test('mealCalories accepts a bare ingredient list', () => {
  const m = mealCalories(book, {id: 'snack',
    ingredients: [{ingredientId: 'banana', amount: 1, unit: 'unit'}]});
  assert.deepEqual(m.kcal, {min: 105, max: 105}); // 118 g typical x 89/100
  assert.equal(m.isEstimate, true);
});

test('automation URL builders: endpoints, encoding, no key by default', () => {
  assert.equal(buildUsdaFoodUrl(169756),
    'https://api.nal.usda.gov/fdc/v1/food/169756?format=abridged&api_key=YOUR_API_KEY');
  assert.match(buildUsdaFoodUrl(169756, {apiKey: 'k e y'}), /api_key=k%20e%20y/);
  assert.equal(buildUsdaFoodUrl(-1), null);
  const search = buildUsdaSearchUrl('baladi bread');
  assert.match(search, /foods\/search\?query=baladi%20bread/);
  assert.match(search, /dataType=Foundation%2CSR%20Legacy/);
  assert.doesNotMatch(search, /DEMO_KEY/);
  assert.match(buildOpenFoodFactsProductUrl('3017620422003'),
    /api\/v2\/product\/3017620422003\?fields=.*nutriments/);
  assert.equal(buildOpenFoodFactsProductUrl('abc'), null);
  assert.match(buildOpenFoodFactsSearchUrl('white cheese'),
    /search_terms=white%20cheese/);
});

test('USDA parser: nutrient 1008 kcal, abridged shape, kJ conversion flag', () => {
  const full = parseUsdaFood({
    fdcId: 169756, description: 'Rice, white, long-grain, regular, raw, unenriched',
    dataType: 'SR Legacy',
    foodNutrients: [
      {nutrient: {id: 1003, name: 'Protein', unitName: 'G'}, amount: 7.13},
      {nutrient: {id: 1008, name: 'Energy', unitName: 'KCAL'}, amount: 365},
      {nutrient: {id: 1062, name: 'Energy', unitName: 'KJ'}, amount: 1527},
    ],
  }, {ingredientId: 'rice', ar: 'أرز أبيض جاف', state: 'dry_raw',
    retrievedAt: '2026-12-27'});
  assert.equal(full.ok, true, JSON.stringify(full.errors));
  assert.equal(full.entry.kcalPer100g, 365);
  assert.equal(full.entry.source.energySource, 'declared_kcal');

  const abridged = parseUsdaFood({
    fdcId: 171287, description: 'Egg, whole, raw, fresh', dataType: 'SR Legacy',
    foodNutrients: [{nutrientId: 1008, nutrientName: 'Energy',
      unitName: 'KCAL', value: 143}],
  }, {ingredientId: 'egg', ar: 'بيض', state: 'raw_edible'});
  assert.equal(abridged.entry.kcalPer100g, 143);

  const kjOnly = parseUsdaFood({
    fdcId: 999, description: 'Mystery', dataType: 'Foundation',
    foodNutrients: [{nutrient: {id: 1062, name: 'Energy', unitName: 'KJ'},
      amount: 418.4}],
  }, {ingredientId: 'mystery', ar: 'س', state: 'raw'});
  assert.equal(kjOnly.entry.kcalPer100g, 100);
  assert.equal(kjOnly.entry.source.energySource, 'kj_converted');

  assert.equal(parseUsdaFood({fdcId: 1, description: 'X', foodNutrients: []},
    {ingredientId: 'x', ar: 'س'}).ok, false);
  assert.equal(parseUsdaFood(null, {}).ok, false);
});

test('Open Food Facts parser: barcode label, kJ trap, not-found', () => {
  const off = parseOpenFoodFactsProduct({
    status: 1, code: '3017620422003',
    product: {code: '3017620422003', product_name: 'Hazelnut spread',
      brands: 'Example', nutriments: {'energy-kcal_100g': 539,
        'energy-kj_100g': 2252, 'energy_100g': 2252}},
  }, {ingredientId: 'hazelnut_spread', ar: 'شوكولاتة دهن', retrievedAt: '2026-12-27'});
  assert.equal(off.ok, true, JSON.stringify(off.errors));
  assert.equal(off.entry.kcalPer100g, 539); // kcal field, not the kJ 2252
  assert.equal(off.entry.source.provider, 'open_food_facts');
  assert.equal(off.entry.source.sourceId, '3017620422003');

  const kjTrap = parseOpenFoodFactsProduct({
    status: 1, product: {code: '12345678', product_name: 'X',
      nutriments: {'energy_100g': 418.4}},
  }, {ingredientId: 'x', ar: 'س'});
  assert.equal(kjTrap.entry.kcalPer100g, 100); // 418.4 kJ converted, flagged
  assert.equal(kjTrap.entry.source.energySource, 'kj_converted');

  assert.equal(parseOpenFoodFactsProduct({status: 0}, {}).ok, false);
  assert.equal(parseOpenFoodFactsProduct(
    {status: 1, product: {code: '12345678', nutriments: {}}},
    {ingredientId: 'x', ar: 'س'}).errors[0], 'off_energy_missing');
});

test('fetch plan orders refresh/search and names the honesty gates', () => {
  const ricePlan = nutritionFetchPlan(byId('rice'));
  assert.equal(ricePlan.steps[0].action, 'refresh_by_id');
  assert.match(ricePlan.steps[0].url, /food\/169756/);
  assert.ok(ricePlan.gates.includes('failure_leaves_pending_never_ai_filled'));
  const breadPlan = nutritionFetchPlan(byId('bread'));
  assert.deepEqual(breadPlan.steps.map((s) => s.action),
    ['search_generic', 'search_packaged']);
  assert.match(breadPlan.steps[1].headers['User-Agent'], /^Kaffini\//);
  assert.equal(nutritionFetchPlan(null), null);
});

test('serialize/deserialize round-trips bundled data deterministically', () => {
  const json = serializeNutritionBook(book);
  const back = deserializeNutritionBook(json);
  assert.equal(back.ok, true);
  assert.equal(back.book.entries.length, 27);
  assert.equal(serializeNutritionBook(back.book), json);
  assert.equal(JSON.parse(json).schema, NUTRITION_SCHEMA);
  // the bundled sources file itself deserializes too
  assert.equal(deserializeNutritionBook(JSON.stringify(data)).ok, true);
  assert.equal(deserializeNutritionBook('not json').ok, false);
  assert.equal(deserializeNutritionBook('{"schema":"x","entries":[]}').ok, false);
});

test('module is pure: no network surface, no AI fill', () => {
  const src = readFileSync(new URL('../src/nutrition.mjs', import.meta.url), 'utf8');
  assert.doesNotMatch(src, /\bfetch\s*\(|XMLHttpRequest|node:http|node:https|WebSocket/);
});
