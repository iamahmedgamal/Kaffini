import test from 'node:test';
import assert from 'node:assert/strict';
import { suggestMeal, rerollMealSuggestion, SUGGEST_MEAL_ERRORS } from '../src/suggest-meal.mjs';
import { INGREDIENTS, RECIPES } from '../src/fixtures.mjs';
import { CATALOG } from '../src/catalog-data.mjs';

// Generic priced candidates in catalog/engine shape. Prices are invented
// test piasters per batch of `servings`, as the module contract requires.
const cand = (id, over = {}) => ({
  id, ar: 'وجبة ' + id, en: 'Meal ' + id,
  meals: ['lunch', 'dinner'], equipment: ['stove'], servings: 2,
  totalPiasters: 4000, knownAllergens: [], unknownAllergenIngredientIds: [],
  items: [{ ingredient: 'rice', amount: 200, unit: 'g' }],
  ...over,
});
const base = (over = {}) => ({
  seed: 'test-seed', budgetPiasters: 10000, people: 2, equipment: ['stove'],
  candidates: [cand('meal_a'), cand('meal_b'), cand('meal_c')],
  ...over,
});
const throwsCode = (fn, code) => assert.throws(fn, (error) => {
  assert.equal(error.code, code);
  assert.equal(error.message, code);
  assert.ok(SUGGEST_MEAL_ERRORS.includes(code), code);
  return true;
});

test('suggests one meal within budget with fictional one-line AR/EN reason', () => {
  const r = suggestMeal(base());
  assert.equal(r.status, 'suggested');
  assert.equal(r.fictionalPrices, true);
  assert.equal(r.syntheticOnly, true);
  assert.equal(r.eligibleCount, 3);
  assert.deepEqual(r.excluded, []);
  assert.deepEqual(r.guidance, []);
  const s = r.suggestion;
  assert.ok(['meal_a', 'meal_b', 'meal_c'].includes(s.recipeId));
  assert.equal(s.totalPiasters, 4000);
  assert.equal(s.remainingPiasters, 6000);
  assert.equal(s.perPersonPiasters, 2000);
  assert.equal(s.perPersonExact, true);
  assert.equal(s.fictional, true);
  assert.equal(r.reason, s.reason);
  assert.ok(!r.reason.ar.includes('\n') && !r.reason.en.includes('\n'));
  assert.ok(r.reason.ar.includes(s.ar) && r.reason.ar.includes('خيالية'));
  assert.ok(r.reason.ar.includes('40.00') && r.reason.ar.includes('100.00'));
  assert.ok(r.reason.en.includes(s.en) && r.reason.en.includes('fictional'));
  assert.ok(r.disclaimer.ar.includes('خيالية') && r.disclaimer.en.includes('fictional'));
});

test('seeded pick is deterministic and independent of candidate order', () => {
  const first = suggestMeal(base());
  assert.deepEqual(suggestMeal(base()), first);
  const shuffled = base();
  shuffled.candidates = [cand('meal_c'), cand('meal_a'), cand('meal_b')];
  assert.equal(suggestMeal(shuffled).suggestion.recipeId, first.suggestion.recipeId);
  // Numeric and string seeds both work; variety actually spreads.
  const picks = new Set();
  for (let seed = 0; seed < 60; seed++) {
    picks.add(suggestMeal(base({ seed })).suggestion.recipeId);
    picks.add(suggestMeal(base({ seed: 'seed-' + seed })).suggestion.recipeId);
  }
  assert.deepEqual([...picks].sort(), ['meal_a', 'meal_b', 'meal_c']);
});

test('never over budget: exact budget fits, one piaster under does not', () => {
  const exact = suggestMeal(base({ budgetPiasters: 4000 }));
  assert.equal(exact.status, 'suggested');
  assert.equal(exact.suggestion.remainingPiasters, 0);
  const under = suggestMeal(base({ budgetPiasters: 3999 }));
  assert.equal(under.status, 'no_suggestion');
  assert.equal(under.suggestion, null);
  assert.ok(under.excluded.every((x) => x.reason === 'over_budget'));
  assert.ok(under.guidance.includes('increase_budget'));
});

test('people scale batches; omitted servings already covers the people', () => {
  // Batch of 2 at 40.00 EGP: 5 people need 3 batches = 120.00 EGP.
  const five = base({ people: 5, budgetPiasters: 11999 });
  assert.equal(suggestMeal(five).status, 'no_suggestion');
  const fits = suggestMeal(base({ people: 5, budgetPiasters: 12000 }));
  assert.equal(fits.suggestion.batches, 3);
  assert.equal(fits.suggestion.totalPiasters, 12000);
  assert.equal(fits.suggestion.perPersonExact, true);
  const scaled = cand('meal_a');
  delete scaled.servings;
  const r = suggestMeal(base({ people: 12, candidates: [scaled] }));
  assert.equal(r.suggestion.batches, 1);
  assert.equal(r.suggestion.servings, 12);
  assert.equal(r.suggestion.totalPiasters, 4000);
});

test('declared allergies exclude known, unknown and undeclared allergen data', () => {
  const candidates = [
    cand('milky', { knownAllergens: ['milk'] }),
    cand('unknown_ids', { unknownAllergenIngredientIds: ['oil'] }),
    cand('null_ingredient', {
      knownAllergens: undefined,
      items: [{ ingredient: 'oil', amount: 15, unit: 'ml' }],
    }),
    cand('undeclared', { knownAllergens: undefined, unknownAllergenIngredientIds: undefined, items: undefined }),
    cand('fava_plate', { containsFava: true }),
    cand('safe'),
  ];
  const ingredients = [
    { id: 'rice', allergens: [] },
    { id: 'oil', allergens: null },
  ];
  const r = suggestMeal(base({
    candidates, ingredients, allergies: [' Milk ', 'FAVA'],
  }));
  assert.equal(r.suggestion.recipeId, 'safe');
  const reasonOf = (id) => r.excluded.find((x) => x.recipeId === id).reason;
  assert.equal(reasonOf('milky'), 'allergen');
  assert.equal(reasonOf('fava_plate'), 'allergen');
  assert.equal(reasonOf('unknown_ids'), 'unknown_allergen');
  assert.equal(reasonOf('null_ingredient'), 'unknown_allergen');
  assert.equal(reasonOf('undeclared'), 'unknown_allergen');
  assert.ok(r.reason.ar.includes('حسب البيانات المتاحة'));
  // Without a declared allergy, unknown data does not block a suggestion.
  const noAllergy = suggestMeal(base({ candidates, ingredients }));
  assert.equal(noAllergy.status, 'suggested');
  assert.equal(noAllergy.eligibleCount, candidates.length);
});

test('dislikes and excluded ingredients match by token; unknown ingredients fail closed', () => {
  const candidates = [
    cand('oily', { items: [{ ingredient: 'olive-oil', amount: 10, unit: 'ml' }] }),
    cand('mystery', { items: undefined, ingredientIds: undefined }),
    cand('plain'),
  ];
  const r = suggestMeal(base({ candidates, dislikes: ['olive oil'] }));
  assert.equal(r.suggestion.recipeId, 'plain');
  assert.equal(r.excluded.find((x) => x.recipeId === 'oily').reason, 'disliked_ingredient');
  assert.equal(r.excluded.find((x) => x.recipeId === 'mystery').reason, 'unknown_ingredients');
  const alias = suggestMeal(base({ candidates, excludedIngredientIds: ['OLIVE_OIL'] }));
  assert.equal(alias.suggestion.recipeId, 'plain');
});

test('equipment, meal, light role and unpriced candidates are excluded honestly', () => {
  const candidates = [
    cand('oven_only', { equipment: ['oven'] }),
    cand('breakfast_only', { meals: ['breakfast'] }),
    cand('meal_less', { meals: undefined }),
    cand('light_one', { recipeRole: 'light' }),
    cand('unpriced_one', { totalPiasters: undefined }),
    cand('null_priced', { totalPiasters: null, price: null, priceStatus: 'not_provided' }),
    cand('winner'),
  ];
  const r = suggestMeal(base({ candidates, meal: 'lunch' }));
  assert.equal(r.suggestion.recipeId, 'winner');
  const reasonOf = (id) => r.excluded.find((x) => x.recipeId === id).reason;
  assert.equal(reasonOf('oven_only'), 'missing_equipment');
  assert.deepEqual(r.excluded.find((x) => x.recipeId === 'oven_only').missingEquipment, ['oven']);
  assert.equal(reasonOf('breakfast_only'), 'meal_mismatch');
  assert.equal(reasonOf('meal_less'), 'meal_unknown');
  assert.equal(reasonOf('light_one'), 'light_not_full_meal');
  assert.equal(reasonOf('unpriced_one'), 'unpriced');
  assert.equal(reasonOf('null_priced'), 'unpriced');
});

test('honest empty: no candidates, and guidance names the real blockers', () => {
  const none = suggestMeal(base({ candidates: [] }));
  assert.equal(none.status, 'no_suggestion');
  assert.equal(none.suggestion, null);
  assert.deepEqual(none.guidance, ['no_candidates']);
  assert.ok(none.reason.ar.length > 0 && none.reason.en.length > 0);
  assert.ok(none.disclaimer.en.includes('fictional'));

  const allergic = suggestMeal(base({
    candidates: [cand('milky', { knownAllergens: ['milk'] })],
    allergies: ['milk'],
  }));
  assert.equal(allergic.status, 'no_suggestion');
  assert.ok(allergic.guidance.includes('never_relax_allergy'));
  assert.ok(!allergic.guidance.includes('increase_budget'));
});

test('re-roll excludes the previous meal, cycles distinctly, then empties honestly', () => {
  const input = base();
  const first = suggestMeal(input);
  const second = rerollMealSuggestion(input, first);
  assert.equal(second.status, 'suggested');
  assert.notEqual(second.suggestion.recipeId, first.suggestion.recipeId);
  assert.equal(second.roll, first.roll + 1);
  const third = rerollMealSuggestion(input, second);
  assert.equal(third.status, 'suggested');
  assert.deepEqual(
    new Set([first, second, third].map((r) => r.suggestion.recipeId)).size, 3);
  const fourth = rerollMealSuggestion(input, third);
  assert.equal(fourth.status, 'no_suggestion');
  assert.equal(fourth.suggestion, null);
  assert.ok(fourth.guidance.includes('no_other_option'));
  // Bare id and prior-empty forms are accepted; determinism holds per chain.
  assert.equal(rerollMealSuggestion(input, first.suggestion.recipeId).roll, 1);
  assert.deepEqual(rerollMealSuggestion(input, first), second);
  const again = rerollMealSuggestion(input, fourth);
  assert.equal(again.status, 'no_suggestion');
});

test('excludeRecipeIds and previousRecipeId are honoured without re-roll', () => {
  const r = suggestMeal(base({ excludeRecipeIds: ['meal_a', 'meal_b'], previousRecipeId: 'meal_c' }));
  assert.equal(r.status, 'no_suggestion');
  assert.ok(r.guidance.includes('no_other_option'));
  assert.ok(r.excluded.every((x) => x.reason === 'excluded_recipe'));
});

test('invalid input throws stable codes, never silently drops a constraint', () => {
  throwsCode(() => suggestMeal(base({ allergy: ['milk'] })), 'invalid_suggest_input');
  throwsCode(() => suggestMeal(base({ budgetPiasters: -1 })), 'invalid_budget');
  throwsCode(() => suggestMeal(base({ budgetPiasters: 100.5 })), 'invalid_budget');
  throwsCode(() => suggestMeal(base({ people: 0 })), 'invalid_people');
  throwsCode(() => suggestMeal(base({ people: 13 })), 'invalid_people');
  throwsCode(() => suggestMeal(base({ seed: '' })), 'invalid_seed');
  throwsCode(() => suggestMeal(base({ roll: -1 })), 'invalid_roll');
  throwsCode(() => suggestMeal(base({ meal: 'brunch' })), 'invalid_meal');
  throwsCode(() => suggestMeal(base({ allergies: ['milk/egg'] })), 'invalid_allergies');
  throwsCode(() => suggestMeal(base({ candidates: [cand('meal_a'), cand('meal_a')] })),
    'duplicate_candidate_id');
  throwsCode(() => suggestMeal(base({ candidates: [cand('meal_a', { totalPiasters: 1.5 })] })),
    'invalid_candidate_total');
  throwsCode(() => suggestMeal(base({ candidates: [cand('meal_a', { totalPiasters: -5 })] })),
    'invalid_candidate_total');
  throwsCode(() => suggestMeal(base({ candidates: [cand('meal_a', { typo: 1 })] })),
    'invalid_candidate');
  const sparse = base();
  sparse.candidates = [cand('meal_a'), , cand('meal_b')]; // eslint-disable-line no-sparse-arrays
  throwsCode(() => suggestMeal(sparse), 'invalid_candidates');
  const getter = base();
  Object.defineProperty(getter, 'allergies', { enumerable: true, get: () => [] });
  throwsCode(() => suggestMeal(getter), 'invalid_suggest_input');
  throwsCode(() => suggestMeal(base({
    ingredients: [{ id: 'rice' }],
  })), 'invalid_ingredient_allergens');
  throwsCode(() => suggestMeal(base({
    ingredients: [{ id: 'rice', allergens: [] }, { id: 'rice', allergens: [] }],
  })), 'duplicate_ingredient_id');
  throwsCode(() => rerollMealSuggestion(base(), 42), 'invalid_previous_suggestion');
  throwsCode(() => rerollMealSuggestion(base(), { suggestion: { recipeId: 'Bad Id' } }),
    'invalid_previous_suggestion');
});

test('input is not mutated and results own their nested objects', () => {
  const input = base({ allergies: ['milk'] });
  const before = structuredClone(input);
  const r = suggestMeal(input);
  assert.deepEqual(input, before);
  r.suggestion.equipment.push('oven');
  r.excluded.push({ recipeId: 'meal_x', reason: 'over_budget', reasons: [], missingEquipment: [] });
  assert.deepEqual(suggestMeal(input), suggestMeal(base({ allergies: ['milk'] })));
});

test('fixture recipes: priced fictionally, allergy and unknown data respected', () => {
  const prices = {
    fava_plate: 5000, eggs_plate: 6000, rice_lentils: 5500, potato_pan: 4500,
    cheese_bread: 4000, oven_potato: 4200, seasoned_rice: 4800,
  };
  const candidates = RECIPES.map((r) => ({ ...structuredClone(r), totalPiasters: prices[r.id] }));
  const r = suggestMeal({
    seed: 'fixtures', budgetPiasters: 20000, people: 2,
    equipment: ['stove', 'oven'], allergies: ['egg'],
    ingredients: structuredClone(INGREDIENTS), candidates,
  });
  assert.equal(r.status, 'suggested');
  assert.ok(r.suggestion.totalPiasters <= 20000);
  const reasonOf = (id) => r.excluded.find((x) => x.recipeId === id)?.reason;
  assert.equal(reasonOf('eggs_plate'), 'allergen');
  // Fixture oil/spice_mix allergens are unknown (null): fail closed.
  assert.equal(reasonOf('seasoned_rice'), 'unknown_allergen');
  assert.equal(reasonOf('fava_plate'), 'unknown_allergen');
  assert.equal(r.suggestion.recipeId, 'cheese_bread');
});

test('real catalog is unpriced: no invented price, honest empty', () => {
  const r = suggestMeal({
    seed: 'catalog', budgetPiasters: 100000, people: 2,
    equipment: ['stove', 'oven', 'fridge', 'food_thermometer'],
    ingredients: structuredClone(CATALOG.ingredients),
    candidates: structuredClone(CATALOG.recipes),
  });
  assert.equal(r.status, 'no_suggestion');
  assert.equal(r.candidateCount, CATALOG.recipes.length);
  assert.ok(r.guidance.includes('unpriced_candidates'));
  assert.ok(r.excluded.every((x) => x.reasons.includes('unpriced')));
  // The same catalog with an explicit fictional batch price suggests a
  // main meal within budget, still respecting declared allergies.
  const priced = CATALOG.recipes.map((recipe) => ({ ...structuredClone(recipe), totalPiasters: 3000 }));
  const ok = suggestMeal({
    seed: 'catalog', budgetPiasters: 100000, people: 2,
    equipment: ['stove', 'oven', 'fridge', 'food_thermometer'],
    allergies: ['milk', 'egg', 'fava'],
    ingredients: structuredClone(CATALOG.ingredients), candidates: priced,
  });
  assert.equal(ok.status, 'suggested');
  assert.ok(ok.suggestion.totalPiasters <= 100000);
  const chosen = CATALOG.recipes.find((x) => x.id === ok.suggestion.recipeId);
  assert.equal(chosen.recipeRole, 'main');
  assert.ok(!chosen.knownAllergens.some((a) => ['milk', 'egg', 'fava'].includes(a)));
  assert.equal(chosen.unknownAllergenIngredientIds.length, 0);
});

test('sweep: a suggestion is never over budget or an excluded recipe', () => {
  const candidates = [
    cand('meal_a', { totalPiasters: 2500 }),
    cand('meal_b', { totalPiasters: 7000, servings: 4, knownAllergens: ['sesame'] }),
    cand('meal_c', { totalPiasters: 9000, equipment: ['oven'] }),
    cand('meal_d', { totalPiasters: 1000, meals: ['breakfast'] }),
    cand('meal_e', { totalPiasters: undefined }),
  ];
  for (let seed = 0; seed < 200; seed++) {
    const budgetPiasters = (seed * 137) % 15000;
    const people = 1 + (seed % 12);
    const r = suggestMeal({
      seed, roll: seed % 5, budgetPiasters, people,
      equipment: seed % 2 ? ['stove', 'oven'] : ['stove'],
      allergies: seed % 3 ? ['sesame'] : [],
      meal: seed % 4 ? 'lunch' : null,
      candidates,
    });
    if (r.status === 'suggested') {
      assert.ok(r.suggestion.totalPiasters <= budgetPiasters, 'seed ' + seed);
      assert.notEqual(r.suggestion.recipeId, 'meal_e');
      if (seed % 3) assert.notEqual(r.suggestion.recipeId, 'meal_b');
      if (seed % 4) assert.notEqual(r.suggestion.recipeId, 'meal_d');
      assert.equal(r.suggestion.remainingPiasters, budgetPiasters - r.suggestion.totalPiasters);
    } else {
      assert.equal(r.suggestion, null);
      assert.equal(r.eligibleCount, 0);
      assert.ok(r.reason.ar && r.reason.en);
    }
  }
});
