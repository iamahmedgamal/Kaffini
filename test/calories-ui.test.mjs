// Lane B calories screens: pure adapter behaviour plus static wiring
// assertions over web/ (app.mjs needs a DOM, so it is read as text,
// same style as the other UI tests). No network, no key, no invented
// kcal anywhere in this file: expected numbers are arithmetic on the
// bundled sourced entries.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

import {NUTRITION_ENTRIES} from '../src/nutrition-data.mjs';
import {
  createNutritionBook, searchNutrition, ingredientCalories,
} from '../src/nutrition.mjs';
import {
  nutritionSourceLabel, photoNutritionIndex, aiNutritionCandidates,
  planMealCalories, planCaloriesByDay, dayLogTotals, formatKcalRange,
  OIL_DENSITY_ESTIMATE,
} from '../src/calories-ui.mjs';
import {
  PHOTO_PRIVACY_COPY, initialPhotoFlow, transitionPhotoFlow,
  buildAnalyzeRequestPlan, parseVisionResponse, estimatePhotoCalories,
  applyManualCorrection, totalPhotoEstimate,
} from '../src/photo-calories.mjs';
import {createAiLayer} from '../src/ai-layer.mjs';
import {RECIPES} from '../src/fixtures.mjs';
import {CATALOG} from '../src/catalog-data.mjs';

const book = createNutritionBook(NUTRITION_ENTRIES);
const entry = id => book.entries.find(e => e.ingredientId === id);
const app = readFileSync(new URL('../web/app.mjs', import.meta.url), 'utf8');
const html = readFileSync(new URL('../web/index.html', import.meta.url), 'utf8');
const css = readFileSync(new URL('../web/style.css', import.meta.url), 'utf8');

test('nutrition-data mirror is exact and every entry validates', () => {
  const data = JSON.parse(readFileSync(
    new URL('../data/nutrition-sources.json', import.meta.url), 'utf8'));
  assert.deepEqual(NUTRITION_ENTRIES, data.entries);
  assert.deepEqual(book.rejected, []);
  assert.equal(book.entries.length, 27);
});

test('search works in Arabic and English, dry vs cooked stay distinct', () => {
  assert.equal(searchNutrition(book, 'رز مطبوخ')[0].entry.ingredientId,
    'rice_cooked');
  assert.equal(searchNutrition(book, 'cooked rice')[0].entry.ingredientId,
    'rice_cooked');
  assert.equal(searchNutrition(book, 'بيضه')[0].entry.ingredientId, 'egg');
  assert.equal(searchNutrition(book, 'eggs')[0].entry.ingredientId, 'egg');
  assert.equal(searchNutrition(book, 'عدس أصفر')[0].entry.ingredientId,
    'red_lentils');
  assert.equal(searchNutrition(book, 'banana')[0].entry.ingredientId, 'banana');
});

test('source labels: USDA id, estimate word, pending names both sources', () => {
  assert.equal(nutritionSourceLabel(entry('rice_cooked'), 'ar'),
    'USDA FoodData Central · 168878');
  assert.match(nutritionSourceLabel(entry('oil'), 'ar'), /تقدير/);
  assert.match(nutritionSourceLabel(entry('oil'), 'en'), /estimate/);
  for (const id of ['bread', 'cheese']) {
    assert.match(nutritionSourceLabel(entry(id), 'ar'),
      /لسه مفيش مصدر موثق \(USDA FoodData Central \/ Open Food Facts\)/);
    assert.match(nutritionSourceLabel(entry(id), 'en'),
      /No verified source yet \(USDA FoodData Central \/ Open Food Facts\)/);
    assert.equal(entry(id).kcalPer100g, null);
  }
  // An Open Food Facts sourced entry labels provider + barcode.
  const off = createNutritionBook([{
    ingredientId: 'packaged_cheese', ar: 'جبنة معبأة', en: 'Packaged cheese',
    state: 'ready_to_eat', status: 'sourced', kcalPer100g: 250,
    source: {provider: 'open_food_facts', sourceId: '6224001234567',
      sourceName: 'Brand — Packaged cheese', dataset: 'Open Food Facts product',
      url: 'https://world.openfoodfacts.org/product/6224001234567',
      retrievedAt: '2026-12-27'},
  }]).entries[0];
  assert.equal(nutritionSourceLabel(off, 'en'),
    'Open Food Facts · 6224001234567');
});

test('per-meal calories: complete meal, partial meal, oil estimate labelled', () => {
  const byId = Object.fromEntries(RECIPES.map(r => [r.id, r]));
  const riceLentils = planMealCalories(book, byId.rice_lentils);
  assert.equal(riceLentils.complete, true);
  assert.deepEqual(riceLentils.missing, []);
  assert.equal(riceLentils.usedOilDensityEstimate, true);
  assert.equal(riceLentils.isEstimate, true);
  // (200g rice 365 + 200g lentils 352 + 120g onion 40
  //  + 20ml oil x0.91 x884/100) / 4 servings
  const expected = (730 + 704 + 48 + 20 * OIL_DENSITY_ESTIMATE.gramsPerMl * 8.84) / 4;
  assert.ok(Math.abs(riceLentils.kcal.min - expected) < 0.2);
  assert.match(OIL_DENSITY_ESTIMATE.basisAr, /تقديريًا/);
  assert.match(OIL_DENSITY_ESTIMATE.basisEn, /estimate/);

  const fava = planMealCalories(book, byId.fava_plate);
  assert.equal(fava.complete, false);
  assert.deepEqual(fava.missing, ['bread']);
  assert.equal(fava.kcal.max, null);
  assert.match(formatKcalRange(fava.kcal, 'ar'), /^على الأقل \d+ سعرة \(تقدير\)$/);
  assert.match(formatKcalRange(fava.kcal, 'en'), /^at least \d+ kcal \(estimate\)$/);

  const cheese = planMealCalories(book, byId.cheese_bread);
  assert.deepEqual(cheese.missing, ['cheese', 'bread']);
});

test('catalog chickpeas map to cooked entry; unmapped stays missing', () => {
  const koshari = CATALOG.recipes.find(r => r.id === 'koshari_home');
  const meal = planMealCalories(book, koshari);
  assert.ok(!meal.missing.includes('chickpeas'));
  assert.ok(meal.missing.includes('garlic'));
  assert.equal(meal.complete, false);
  const chicken = CATALOG.recipes.find(r =>
    r.items.some(i => i.ingredient === 'chicken'));
  // Catalog chicken is not necessarily breast: never borrow that record.
  assert.ok(planMealCalories(book, chicken).missing.includes('chicken'));
});

test('per-day plan totals sum per-person meals and stay partial honestly', () => {
  const byId = Object.fromEntries(RECIPES.map(r => [r.id, r]));
  const plan = [
    {date: '2026-12-27', meal: 'breakfast', recipe: 'eggs_plate'},
    {date: '2026-12-27', meal: 'lunch', recipe: 'rice_lentils'},
    {date: '2026-12-28', meal: 'lunch', recipe: 'potato_pan'},
  ];
  const {slots, days} = planCaloriesByDay(book, plan, id => byId[id]);
  assert.equal(slots.length, 3);
  assert.equal(days.length, 2);
  assert.equal(days[0].complete, false); // bread pending in eggs_plate
  assert.equal(days[0].kcal.max, null);
  assert.deepEqual(days[0].missing, ['bread']);
  assert.ok(Math.abs(days[0].kcal.min
    - (slots[0].kcal.min + slots[1].kcal.min)) < 0.2);
  assert.equal(days[1].complete, true);
  assert.equal(days[1].kcal.min, days[1].kcal.max);
});

test('day log totals: per meal and day, unknown keeps partial', () => {
  const totals = dayLogTotals([
    {meal: 'breakfast', kcal: {low: 100, likely: 120, high: 140}},
    {meal: 'breakfast', kcal: null},
    {meal: 'lunch', kcal: {low: 400, likely: 450, high: 500}},
  ]);
  assert.deepEqual(totals.meals.breakfast.kcal,
    {low: 100, likely: 120, high: 140});
  assert.equal(totals.meals.breakfast.partial, true);
  assert.equal(totals.meals.breakfast.unknown, 1);
  assert.deepEqual(totals.day.kcal, {low: 500, likely: 570, high: 640});
  assert.equal(totals.day.partial, true);
  assert.equal(totals.meals.dinner.kcal, null);
  assert.match(formatKcalRange(totals.day.kcal, 'ar'),
    /حوالي 570 سعرة \(\u2066500–640\u2069\)/);
  assert.match(formatKcalRange(null, 'en'), /not known yet/);
});

test('manual amount: sourced point, estimate range, pending unknown', () => {
  const rice = ingredientCalories(book,
    {ingredientId: 'rice_cooked', grams: 200});
  assert.deepEqual(rice.kcal, {min: 260, max: 260});
  const oil = ingredientCalories(book, {ingredientId: 'oil', grams: 10});
  assert.equal(oil.isEstimate, true);
  const bread = ingredientCalories(book, {ingredientId: 'bread', grams: 100});
  assert.equal(bread.known, false);
  assert.equal(bread.kcal, null);
});

test('photo index: pending null, estimate labelled, aliases capped', () => {
  const index = photoNutritionIndex(book);
  assert.equal(index.find(e => e.id === 'bread').kcalPer100g, null);
  assert.match(index.find(e => e.id === 'oil').source, /estimate/);
  assert.equal(index.find(e => e.id === 'rice_cooked').kcalPer100g, 130);
  assert.ok(index.every(e => e.aliasesAr.length <= 10
    && e.aliasesEn.length <= 10));
});

test('photo plate: breakdown ranges, uncertainty, correction, total', () => {
  const index = photoNutritionIndex(book);
  const parsed = parseVisionResponse({
    photoDeleted: true,
    items: [
      {labelAr: 'أرز أبيض مطبوخ', labelEn: 'Cooked white rice',
        portionGrams: {low: 150, likely: 200, high: 250}, confidence: 0.9},
      {labelAr: 'عيش بلدي', labelEn: 'Baladi bread',
        portionGrams: 60, confidence: 0.6},
      {labelAr: 'حاجة غريبة', labelEn: 'Mystery item',
        portionGrams: 50, confidence: 0.3, kcal: 9999},
    ],
  });
  assert.equal(parsed.ignoredProviderCalories, true);
  assert.equal(parsed.photoId, null);
  // Deletion-unconfirmed responses carry photoId for the DELETE call;
  // the parser must accept and surface it, not reject the response.
  const pending = parseVisionResponse(
    {photoDeleted: false, photoId: 'ph_123-abc', items: []});
  assert.equal(pending.photoId, 'ph_123-abc');
  assert.equal(pending.photoDeleted, false);
  assert.throws(() => parseVisionResponse(
    {photoDeleted: false, photoId: '../etc', items: []}),
    /invalid_photo_id/);
  const estimate = estimatePhotoCalories(parsed, index);
  const [rice, bread, mystery] = estimate.estimates;
  assert.equal(rice.status, 'estimated');
  assert.ok(rice.kcal.low < rice.kcal.likely
    && rice.kcal.likely < rice.kcal.high);
  assert.equal(bread.status, 'nutrition_unavailable');
  assert.equal(bread.kcal, null);
  assert.equal(mystery.status, 'unmatched');
  assert.equal(mystery.needsReview, true);
  const total = totalPhotoEstimate(estimate.estimates);
  assert.equal(total.partial, true);
  assert.equal(total.excludedItems, 2);

  // Manual correction: weighed portion narrows but stays a range;
  // rename re-maps; remove drops the item from the total.
  const weighed = applyManualCorrection(rice,
    {action: 'set_portion', portionGrams: 180, weighed: true}, index);
  assert.ok(weighed.portionGrams.low < 180
    && weighed.portionGrams.high > 180);
  assert.equal(weighed.correctedByUser, true);
  const renamed = applyManualCorrection(mystery,
    {action: 'rename', labelAr: 'بيض', labelEn: null}, index);
  assert.equal(renamed.status, 'estimated');
  assert.equal(renamed.nutritionEntryId, 'egg');
  const removed = applyManualCorrection(bread, {action: 'remove'}, index);
  assert.equal(totalPhotoEstimate([rice, removed]).partial, false);
});

test('consent gate: no upload plan before grant, decline lands in search', () => {
  let flow = transitionPhotoFlow(initialPhotoFlow(), {
    type: 'select_photo',
    photo: {mimeType: 'image/jpeg', byteLength: 1000, width: 800,
      height: 600, exifStripped: true},
  });
  assert.equal(flow.status, 'consent_required');
  assert.throws(() => buildAnalyzeRequestPlan({flow, locale: 'ar'}),
    /consent_required/);
  const declined = transitionPhotoFlow(flow, {type: 'decline_consent'});
  assert.equal(declined.status, 'manual_search');
  assert.equal(declined.photo, null);
  flow = transitionPhotoFlow(flow,
    {type: 'grant_consent', consentVersion: 'photo-calories-consent-1'});
  const plan = buildAnalyzeRequestPlan({flow, locale: 'ar'});
  assert.equal(plan.endpoint, '/api/photo-calories/analyze');
  assert.equal(plan.containsClientKey, false);
  assert.equal(plan.fields.retention, 'none');
  assert.match(PHOTO_PRIVACY_COPY.ar.consentBody, /مش هتتخزن/);
  assert.match(PHOTO_PRIVACY_COPY.en.consentBody, /not stored/);
});

test('AI match inside fallback: rules answer offline, never invents', async () => {
  const candidates = aiNutritionCandidates(book);
  assert.ok(candidates.every(c => !('kcalPer100g' in c)));
  const offline = createAiLayer({endpoint: null});
  const ruled = await offline.matchProduct(
    {productName: 'قوطة', canonicalIngredients: candidates});
  assert.equal(ruled.ingredientId, 'tomato');
  assert.equal(ruled.source, 'fallback');
  const none = await offline.matchProduct(
    {productName: 'حاجة مش أكل خالص', canonicalIngredients: candidates});
  assert.equal(none.ingredientId, null);
});

test('web wiring: screens, consent/delete, correction, fallback, no key', () => {
  for (const id of ['calories-toggle', 'calories', 'cal-day', 'cal-search',
    'cal-results', 'cal-selected', 'cal-photo', 'cal-photo-stage',
    'cal-log']) {
    assert.ok(html.includes(`id="${id}"`), id);
  }
  assert.match(html, /accept="image\/jpeg,image\/png,image\/webp"/);
  assert.match(app, /const calAi=aiLayer/); // endpoint base unified on KAFFINI_API_BASE
  assert.match(app, /buildAnalyzeRequestPlan/);
  assert.match(app, /buildDeletionRequestPlan/);
  assert.match(app, /transitionPhotoFlow\(photoFlow,\{type:'decline_consent'\}\)/);
  assert.match(app, /exifStripped:true/);
  assert.match(app, /applyManualCorrection/);
  assert.match(app, /needs_manual_choice/);
  assert.match(app, /planCaloriesByDay\(calBook,best\.plan/);
  assert.match(app, /سعرات اليوم للفرد/);
  assert.match(app, /searchNutrition\(calBook,q/);
  // No provider key or direct provider call can hide in the client.
  assert.doesNotMatch(app, /api[_-]?key|Authorization|PHOTO_VISION/);
  assert.deepEqual([...app.matchAll(/https?:\/\/[^'\s]+/g)].map(m=>m[0]),['https://kaffini-prices.ahmedgamalhq.workers.dev']);
});

test('calories CSS rides the identity and 48px targets', () => {
  assert.match(css, /main\[data-state="calories"\]\{display:block;max-width:760px\}/);
  assert.match(css, /\.cal-result\{[^}]*width:100%/);
  assert.match(css, /\.cal-preview-img\{[^}]*border-radius:12px/);
  assert.doesNotMatch(css.slice(css.indexOf('/* Calories screens')),
    /#[0-9A-Fa-f]{6}/);
});
