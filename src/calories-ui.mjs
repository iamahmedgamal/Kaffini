// Pure adapter between the nutrition/photo engines and the calories
// screens (Ahmed, 2026-12-27: calories per meal and per day, search an
// item in Arabic or English, estimate a photographed plate). No DOM, no
// network, no invented kcal: this module only reshapes sourced values
// from src/nutrition.mjs and keeps every uncertainty visible —
// estimate ranges stay ranges, pending/unknown items stay unknown and
// make totals partial ("at least"), and the source label (USDA
// FoodData Central / Open Food Facts) travels with every number.
//
// Catalog ingredient ids map to nutrition entries only where the state
// matches exactly (cooked chickpeas -> chickpeas_cooked). Anything
// else (catalog "chicken" is not necessarily breast, plain yogurt is
// not necessarily whole-milk) stays missing rather than borrowing a
// near-enough number. The one conversion supplied here is oil ml->g,
// as an explicit labelled density estimate (below).
//
// Top-level helper names are cu-prefixed because
// scripts/build-demo.mjs concatenates modules into one scope.

import {
  NUTRITION_PROVIDERS,
  createNutritionBook,
  kcalRangePer100g,
  mealCalories,
} from './nutrition.mjs';

export const CALORIES_MEAL_KEYS = Object.freeze(['breakfast', 'lunch', 'dinner']);

// Catalog/fixture ingredient id -> nutrition ingredientId, only where
// the catalog state and the nutrition entry state are the same food in
// the same state. Identity mappings are implicit (rice -> rice).
const cuIngredientMap = Object.freeze({
  chickpeas: 'chickpeas_cooked',
});

// Recipes measure oil in ml; the nutrition entry is per 100 g and the
// engine refuses to assume a density. The screens supply this one
// explicit, labelled estimate instead of leaving every meal partial:
// common vegetable oils are about 0.91 g/ml. It is an approximation,
// not a sourced record, so any meal using it is flagged estimate and
// the basis text below travels with the number.
export const OIL_DENSITY_ESTIMATE = Object.freeze({
  gramsPerMl: 0.91,
  basisAr: 'الزيت محسوب تقديريًا: المللي بحوالي 0.91 جم.',
  basisEn: 'Oil converted by estimate: about 0.91 g per ml.',
});

const cuEntriesOf = (bookOrEntries) => (Array.isArray(bookOrEntries)
  ? createNutritionBook(bookOrEntries).entries
  : (bookOrEntries?.entries ?? []));

const cuRound = (v) => Math.round(v);

// Human source label for one nutrition entry. Sourced/estimate entries
// name the provider and record id; pending entries say plainly that no
// verified source is bundled yet and name where it will come from, so
// an unknown can never pose as a sourced zero.
export function nutritionSourceLabel(entry, lang = 'ar') {
  const ar = lang !== 'en';
  if (!entry || typeof entry !== 'object') {
    return ar ? 'صنف غير معروف' : 'Unknown item';
  }
  if (entry.status === 'pending_fetch' || !entry.source) {
    const wants = [];
    if (entry.fetchQuery?.usdaSearch) wants.push('USDA FoodData Central');
    if (entry.fetchQuery?.openFoodFactsSearch || entry.fetchQuery?.barcode) {
      wants.push('Open Food Facts');
    }
    const from = wants.length ? ` (${wants.join(' / ')})` : '';
    return ar
      ? `لسه مفيش مصدر موثق${from}`
      : `No verified source yet${from}`;
  }
  const provider = NUTRITION_PROVIDERS[entry.source.provider]?.[ar ? 'ar' : 'en']
    ?? entry.source.provider;
  const estimate = entry.isEstimate ? (ar ? ' · تقدير' : ' · estimate') : '';
  return `${provider} · ${entry.source.sourceId}${estimate}`;
}

// Index shape src/photo-calories.mjs consumes. A sourced entry passes
// its kcal/100 g; an estimate passes the midpoint of its labelled
// range (the photo estimate is already a portion range, and the
// source string keeps the word "estimate"); pending entries pass null
// so the photo path reports nutrition_unavailable, never a guess.
export function photoNutritionIndex(bookOrEntries) {
  return cuEntriesOf(bookOrEntries).map((entry) => {
    const range = kcalRangePer100g(entry);
    return {
      id: entry.ingredientId,
      nameAr: entry.ar,
      nameEn: entry.en,
      aliasesAr: [...entry.aliasesAr].slice(0, 10),
      aliasesEn: [...entry.aliasesEn].slice(0, 10),
      kcalPer100g: range ? (range.min + range.max) / 2 : null,
      source: nutritionSourceLabel(entry, 'en'),
    };
  });
}

// Canonical candidates for the in-app AI match task
// (src/ai-layer.mjs match_product). Names/aliases only — no kcal, no
// price, no allergy data ever leaves the device for matching.
export function aiNutritionCandidates(bookOrEntries) {
  return cuEntriesOf(bookOrEntries).map((entry) => ({
    id: entry.ingredientId,
    ar: entry.ar,
    en: entry.en,
    aliases: [...entry.aliasesAr, ...entry.aliasesEn].slice(0, 10),
  }));
}

// One plan recipe -> calories for one person's plate (one serving).
// recipe: {id, servings, items:[{ingredient, amount, unit}]} as in
// fixtures/catalog. Returns the mealCalories result plus the missing
// ingredient ids in recipe order (unknown, pending, or unconvertible
// such as milk in ml, which has no density estimate here).
export function planMealCalories(bookOrEntries, recipe) {
  let usedOilDensityEstimate = false;
  const specs = (Array.isArray(recipe?.items) ? recipe.items : []).map((item) => {
    const ingredientId = cuIngredientMap[item.ingredient] ?? item.ingredient;
    if (ingredientId === 'oil' && item.unit === 'ml'
        && typeof item.amount === 'number') {
      usedOilDensityEstimate = true;
      return {
        ingredientId,
        catalogIngredientId: item.ingredient,
        amount: item.amount * OIL_DENSITY_ESTIMATE.gramsPerMl,
        unit: 'g',
      };
    }
    return {
      ingredientId,
      catalogIngredientId: item.ingredient,
      amount: item.amount,
      unit: item.unit,
    };
  });
  const result = mealCalories(bookOrEntries, {
    id: recipe?.id ?? null,
    servings: recipe?.servings ?? 1,
    ingredients: specs.map(({ingredientId, amount, unit}) => (
      {ingredientId, amount, unit})),
    servingsPerMeal: 1,
  });
  const missing = [];
  result.lines.forEach((line, i) => {
    if (!line.known && !missing.includes(specs[i].catalogIngredientId)) {
      missing.push(specs[i].catalogIngredientId);
    }
  });
  return {
    recipeId: recipe?.id ?? null,
    kcal: result.kcal,
    complete: result.complete,
    isEstimate: result.isEstimate || usedOilDensityEstimate,
    usedOilDensityEstimate,
    missing,
    lines: result.lines,
  };
}

// Whole plan -> per-slot (per person) and per-day (per person) totals.
// plan: [{date, meal, recipe, ...}]; recipeOf(id) -> recipe object.
// A day with any incomplete meal is partial: min is the honest
// "at least" sum, max is null.
export function planCaloriesByDay(bookOrEntries, plan, recipeOf) {
  const slots = (Array.isArray(plan) ? plan : []).map((slot) => ({
    date: slot.date,
    meal: slot.meal,
    recipeId: slot.recipe,
    ...planMealCalories(bookOrEntries, recipeOf(slot.recipe)),
  }));
  const days = [];
  for (const slot of slots) {
    let day = days.find((d) => d.date === slot.date);
    if (!day) {
      day = {date: slot.date, slots: [], kcal: {min: 0, max: 0},
        complete: true, isEstimate: false, missing: []};
      days.push(day);
    }
    day.slots.push(slot);
    day.kcal.min += slot.kcal.min;
    if (slot.complete && slot.kcal.max !== null) day.kcal.max += slot.kcal.max;
    else day.complete = false;
    if (slot.isEstimate) day.isEstimate = true;
    for (const id of slot.missing) {
      if (!day.missing.includes(id)) day.missing.push(id);
    }
  }
  for (const day of days) {
    day.kcal = {
      min: Math.round(day.kcal.min * 10) / 10,
      max: day.complete ? Math.round(day.kcal.max * 10) / 10 : null,
    };
  }
  return {slots, days};
}

// Day-log totals for items the user added by search or photo.
// items: [{meal, kcal:{low, likely, high} | null}]. Unknown-kcal items
// are counted and keep their meal/day partial; they never add 0 and
// pose as counted.
export function dayLogTotals(items) {
  const blank = () => ({kcal: null, counted: 0, unknown: 0, partial: false});
  const add = (bucket, item) => {
    if (item.kcal) {
      bucket.kcal = bucket.kcal ?? {low: 0, likely: 0, high: 0};
      bucket.kcal.low += item.kcal.low;
      bucket.kcal.likely += item.kcal.likely;
      bucket.kcal.high += item.kcal.high;
      bucket.counted += 1;
    } else {
      bucket.unknown += 1;
    }
    bucket.partial = bucket.unknown > 0;
  };
  const meals = Object.fromEntries(CALORIES_MEAL_KEYS.map((m) => [m, blank()]));
  const day = blank();
  for (const item of Array.isArray(items) ? items : []) {
    if (meals[item.meal]) add(meals[item.meal], item);
    add(day, item);
  }
  return {meals, day};
}

// Display text for a kcal range in either shape ({min,max} from the
// nutrition engine, {low,likely,high} from the photo engine). Always
// an estimate marker, always the range when there is one, "at least"
// when partial. Numbers are Western digits in both languages, matching
// the rest of the app.
export function formatKcalRange(range, lang = 'ar') {
  const ar = lang !== 'en';
  const unit = ar ? 'سعرة' : 'kcal';
  if (!range) return ar ? 'السعرات غير معروفة لسه' : 'calories not known yet';
  const low = cuRound(range.low ?? range.min);
  const high = range.high ?? range.max;
  const likely = range.likely != null ? cuRound(range.likely) : null;
  if (high === null || high === undefined) {
    return ar ? `على الأقل ${low} ${unit} (تقدير)` : `at least ${low} ${unit} (estimate)`;
  }
  const hi = cuRound(high);
  if (likely !== null && (low !== hi)) {
    // Bidi isolates keep the range reading low-to-high inside Arabic.
    return ar
      ? `حوالي ${likely} ${unit} (\u2066${low}–${hi}\u2069)`
      : `about ${likely} ${unit} (${low}–${hi})`;
  }
  if (low === hi) return ar ? `حوالي ${low} ${unit}` : `about ${low} ${unit}`;
  return ar
    ? `\u2066${low}–${hi}\u2069 ${unit} (تقدير)`
    : `${low}–${hi} ${unit} (estimate)`;
}
