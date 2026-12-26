import test from 'node:test';
import assert from 'node:assert/strict';
import {cheaperSwap, CHEAPER_SWAP_ERRORS} from '../src/cheaper-swap.mjs';

const recipe = {
  id: 'beef-rice', ar: 'رز باللحمة', en: 'Beef rice',
  meals: ['lunch', 'dinner'],
  ingredientIds: ['rice', 'beef', 'onion', 'oil'],
  allergens: [], equipment: ['stove'], costPiasters: 20000,
};
const cand = (over = {}) => ({
  id: 'chicken-rice', ar: 'رز بالفراخ', en: 'Chicken rice',
  meals: ['lunch'], ingredientIds: ['rice', 'chicken', 'onion', 'oil'],
  allergens: [], equipment: ['stove'], costPiasters: 12000, ...over,
});
const base = (over = {}) => ({
  recipe, candidates: [cand()], budgetPiasters: 15000,
  availableEquipment: ['stove'], ...over,
});

test('over budget: cheaper same-meal shared-ingredient swap found, diff labelled fictional AR/EN', () => {
  const r = cheaperSwap(base());
  assert.equal(r.status, 'swap_found');
  assert.equal(r.syntheticOnly, true);
  assert.equal(r.fictionalPrices, true);
  assert.equal(r.overByPiasters, 5000);
  assert.equal(r.best.id, 'chicken-rice');
  assert.equal(r.best.costPiasters, 12000);
  assert.equal(r.best.savingsPiasters, 8000);
  assert.equal(r.best.savingsBasisPoints, 4000);
  assert.equal(r.best.savingsBasisPointsExact, true);
  assert.equal(r.best.fitsBudget, true);
  assert.equal(r.best.differenceFromBudgetPiasters, 3000);
  assert.deepEqual(r.best.sharedMealTypes, ['lunch']);
  assert.deepEqual(r.best.sharedIngredientIds, ['oil', 'onion', 'rice']);
  assert.match(r.best.labels.ar, /افتراضية 120\.00/);
  assert.match(r.best.labels.ar, /توفير افتراضي 80\.00/);
  assert.match(r.best.labels.en, /fictional 120\.00 EGP/);
  assert.match(r.best.labels.en, /fictional saving of 80\.00 EGP \(40\.00%\)/);
  assert.match(r.labels.disclaimer.ar, /افتراضية/);
  assert.match(r.labels.disclaimer.en, /fictional/);
  assert.equal(r.labels.none, null);
});

test('within budget (incl. exact): no swap needed, candidates not judged', () => {
  for (const budgetPiasters of [20000, 25000]) {
    const r = cheaperSwap(base({budgetPiasters}));
    assert.equal(r.status, 'within_budget');
    assert.equal(r.overByPiasters, 0);
    assert.deepEqual(r.alternatives, []);
    assert.equal(r.best, null);
    assert.equal(r.counts.eligible, 0);
    assert.ok(Object.values(r.counts.excluded).every((n) => n === 0));
    assert.match(r.labels.summary.en, /within the fictional budget/);
    assert.match(r.labels.summary.ar, /داخلة الميزانية الافتراضية/);
  }
});

test('honest none: no candidates / none qualify, counts reconcile', () => {
  const empty = cheaperSwap(base({candidates: []}));
  assert.equal(empty.status, 'no_cheaper_alternative');
  assert.equal(empty.best, null);
  assert.match(empty.labels.none.en, /no cheaper same-family alternative/);
  assert.match(empty.labels.none.ar, /مفيش بديل أرخص/);

  const r = cheaperSwap(base({candidates: [
    cand({id: 'beef-rice'}),                                   // same_recipe
    cand({id: 'a', costPiasters: null}),                       // unknown_cost
    cand({id: 'b', costPiasters: 20000}),                      // not_cheaper (equal)
    cand({id: 'c', costPiasters: 21000}),                      // not_cheaper
    cand({id: 'd', meals: ['breakfast']}),                     // different_meal_type
    cand({id: 'e', meals: undefined, mealType: undefined}),    // different_meal_type
    cand({id: 'f', ingredientIds: ['pasta', 'cheese']}),       // insufficient_shared
    cand({id: 'g', ingredientIds: undefined}),                 // insufficient_shared
  ]}));
  assert.equal(r.status, 'no_cheaper_alternative');
  assert.deepEqual(r.counts.excluded, {
    same_recipe: 1, unknown_cost: 1, not_cheaper: 2, different_family: 0,
    different_meal_type: 2, insufficient_shared_ingredients: 2,
    allergen: 0, unknown_allergens: 0, equipment: 0,
  });
  const excludedTotal = Object.values(r.counts.excluded)
    .reduce((a, n) => a + n, 0);
  assert.equal(r.counts.eligible + excludedTotal, r.counts.candidates);
});

test('cheaper but still over budget is labelled as such, never as fitting', () => {
  const r = cheaperSwap(base({candidates: [cand({costPiasters: 18000})]}));
  assert.equal(r.status, 'cheaper_but_still_over_budget');
  assert.equal(r.best.fitsBudget, false);
  assert.equal(r.best.differenceFromBudgetPiasters, -3000);
  assert.equal(r.best.savingsPiasters, 2000);
  assert.match(r.best.labels.en, /still a fictional 30\.00 EGP over budget/);
  assert.match(r.best.labels.ar, /لسه أعلى من الميزانية افتراضيًا بـ30\.00/);
});

test('allergy: declared allergen excluded; undeclared allergens fail closed only when allergies declared', () => {
  const milky = cand({id: 'milky', allergens: ['Milk '], costPiasters: 9000});
  const silent = cand({id: 'silent', allergens: undefined, costPiasters: 8000});
  const safe = cand({id: 'safe', allergens: [], costPiasters: 11000});
  const r = cheaperSwap(base({
    candidates: [milky, silent, safe], allergies: ['milk'],
  }));
  assert.equal(r.best.id, 'safe');
  assert.equal(r.counts.excluded.allergen, 1);
  assert.equal(r.counts.excluded.unknown_allergens, 1);
  assert.deepEqual(r.allergies, ['milk']);
  // No allergies declared: undeclared allergens do not block, and the
  // result reports allergens as null (unknown), not invented [].
  const open = cheaperSwap(base({candidates: [silent]}));
  assert.equal(open.status, 'swap_found');
  assert.equal(open.best.allergens, null);
  // knownAllergens alias (catalog shape) is honoured.
  const alias = cheaperSwap(base({
    candidates: [cand({allergens: undefined, knownAllergens: ['egg']})],
    allergies: ['egg'],
  }));
  assert.equal(alias.counts.excluded.allergen, 1);
});

test('equipment: needs must be available; omitted availability means none; alias merges', () => {
  const oven = cand({id: 'oven', equipment: ['oven'], costPiasters: 9000});
  const none = cand({id: 'none', equipment: undefined, costPiasters: 11000});
  const r = cheaperSwap(base({candidates: [oven, none]}));
  assert.equal(r.best.id, 'none');
  assert.equal(r.counts.excluded.equipment, 1);
  // Stove candidate with no availability supplied: excluded, not assumed.
  const bare = cheaperSwap({recipe, candidates: [cand()], budgetPiasters: 15000});
  assert.equal(bare.status, 'no_cheaper_alternative');
  assert.equal(bare.counts.excluded.equipment, 1);
  assert.deepEqual(bare.availableEquipment, []);
  // equipment alias + availableEquipment merge.
  const merged = cheaperSwap(base({
    candidates: [cand({equipment: ['stove', 'oven']})],
    availableEquipment: ['stove'], equipment: ['oven'],
  }));
  assert.equal(merged.status, 'swap_found');
  assert.deepEqual(merged.availableEquipment, ['oven', 'stove']);
  assert.deepEqual(merged.best.equipmentNeeded, ['oven', 'stove']);
  // equipmentNeeded alias on the candidate.
  const alias = cheaperSwap(base({
    candidates: [cand({equipment: undefined, equipmentNeeded: ['blender']})],
  }));
  assert.equal(alias.counts.excluded.equipment, 1);
});

test('family: explicit different family excluded; same family matches; absent family uses meal+shared proxy', () => {
  const famRecipe = {...recipe, family: 'Rice dishes'};
  const other = cand({id: 'other', family: 'soups', costPiasters: 9000});
  const same = cand({id: 'same', family: 'rice dishes', costPiasters: 11000});
  const unlabelled = cand({id: 'unlabelled', costPiasters: 10000});
  const r = cheaperSwap(base({
    recipe: famRecipe, candidates: [other, same, unlabelled],
  }));
  assert.equal(r.counts.excluded.different_family, 1);
  assert.deepEqual(r.alternatives.map((a) => a.id).sort(), ['same', 'unlabelled']);
  assert.equal(r.alternatives.find((a) => a.id === 'same').familyMatch, true);
  assert.equal(r.alternatives.find((a) => a.id === 'unlabelled').familyMatch, null);
});

test('ranking: fits-budget first, then shared ratio, then saving, then id; maxAlternatives caps', () => {
  const close = cand({id: 'close', costPiasters: 14000,
    ingredientIds: ['rice', 'beef', 'onion', 'oil']});       // ratio 100%
  const farCheap = cand({id: 'far', costPiasters: 5000,
    ingredientIds: ['rice', 'lentils', 'carrot', 'cumin']}); // ratio 1/7
  const stillOver = cand({id: 'over', costPiasters: 19000,
    ingredientIds: ['rice', 'beef', 'onion', 'oil']});
  const r = cheaperSwap(base({candidates: [farCheap, stillOver, close]}));
  assert.deepEqual(r.alternatives.map((a) => a.id), ['close', 'far', 'over']);
  assert.equal(r.counts.eligible, 3);
  const capped = cheaperSwap(base({
    candidates: [farCheap, stillOver, close], maxAlternatives: 2,
  }));
  assert.deepEqual(capped.alternatives.map((a) => a.id), ['close', 'far']);
  assert.equal(capped.counts.returned, 2);
  assert.equal(capped.counts.eligible, 3);
  // Equal everything: id order, regardless of input order.
  const tie = cheaperSwap(base({candidates: [
    cand({id: 'zeta'}), cand({id: 'alpha'}),
  ]}));
  assert.deepEqual(tie.alternatives.map((a) => a.id), ['alpha', 'zeta']);
});

test('generic shapes: mealType string, ingredients as records, extra catalog fields ignored', () => {
  const r = cheaperSwap({
    recipe: {id: 'r1', mealType: 'Lunch', costPiasters: 10000,
      ingredients: [{ingredient: 'rice'}, {id: 'beef'}],
      steps: ['…'], price: null, provenance: 'draft'},
    candidates: [{id: 'c1', mealType: 'lunch', costPiasters: 6000,
      ingredients: ['rice', 'lentils'], allergens: [], equipment: [],
      nutrition: null}],
    budgetPiasters: 8000,
  });
  assert.equal(r.status, 'swap_found');
  assert.deepEqual(r.best.sharedIngredientIds, ['rice']);
  assert.equal(r.best.ar, null);
  assert.match(r.best.labels.en, /swap: c1 at a fictional/);
  assert.match(r.best.labels.ar, /بديل أرخص من نفس العيلة: c1/);
});

test('minSharedIngredients raises the family bar', () => {
  const one = cand({ingredientIds: ['rice', 'lentils']});
  assert.equal(cheaperSwap(base({candidates: [one]})).status, 'swap_found');
  const strict = cheaperSwap(base({
    candidates: [one], minSharedIngredients: 2,
  }));
  assert.equal(strict.status, 'no_cheaper_alternative');
  assert.equal(strict.counts.excluded.insufficient_shared_ingredients, 1);
  assert.equal(strict.minSharedIngredients, 2);
});

test('zero-cost swap and one-piaster edges stay exact', () => {
  const free = cheaperSwap(base({candidates: [cand({costPiasters: 0})]}));
  assert.equal(free.best.savingsPiasters, 20000);
  assert.equal(free.best.savingsBasisPoints, 10000);
  assert.match(free.best.labels.en, /fictional 0\.00 EGP/);
  const penny = cheaperSwap(base({
    budgetPiasters: 19999, candidates: [cand({costPiasters: 19999})],
  }));
  assert.equal(penny.overByPiasters, 1);
  assert.equal(penny.best.savingsPiasters, 1);
  assert.equal(penny.best.savingsBasisPointsExact, false);
  assert.match(penny.best.labels.en, /approx\. 0\.01%/);
  assert.match(penny.best.labels.ar, /تقريبًا 0\.01٪/);
});

test('inputs are not mutated and returned arrays are copies', () => {
  const input = base({allergies: ['milk']});
  const frozen = JSON.stringify(input);
  const r = cheaperSwap(input);
  assert.equal(JSON.stringify(input), frozen);
  r.best.sharedIngredientIds.push('hacked');
  r.allergies.push('hacked');
  assert.equal(JSON.stringify(input), frozen);
});

test('invalid structure throws stable codes', () => {
  const throws = (input, code) => assert.throws(
    () => cheaperSwap(input),
    (e) => e instanceof TypeError && e.message === code && e.code === code);
  throws(null, 'invalid_cheaper_swap_input');
  throws([], 'invalid_cheaper_swap_input');
  throws(base({recipe: null}), 'invalid_recipe');
  throws(base({recipe: {...recipe, id: ' '}}), 'invalid_recipe');
  throws(base({recipe: {...recipe, meals: []}}), 'invalid_recipe');
  throws(base({recipe: {...recipe, ingredientIds: []}}), 'invalid_recipe');
  throws(base({recipe: {...recipe, costPiasters: null}}), 'invalid_recipe_cost');
  throws(base({recipe: {...recipe, costPiasters: -1}}), 'invalid_recipe_cost');
  throws(base({recipe: {...recipe, costPiasters: 1.5}}), 'invalid_recipe_cost');
  throws(base({budgetPiasters: undefined}), 'invalid_budget');
  throws(base({budgetPiasters: -100}), 'invalid_budget');
  throws(base({candidates: 'x'}), 'invalid_candidate');
  throws(base({candidates: [null]}), 'invalid_candidate');
  throws(base({candidates: [cand(), cand()]}), 'duplicate_candidate');
  throws(base({allergies: 'milk'}), 'invalid_allergies');
  throws(base({allergies: [42]}), 'invalid_allergies');
  throws(base({allergies: null}), 'invalid_allergies');
  throws(base({availableEquipment: 'stove'}), 'invalid_equipment');
  throws(base({maxAlternatives: 0}), 'invalid_max_alternatives');
  throws(base({maxAlternatives: 11}), 'invalid_max_alternatives');
  throws(base({minSharedIngredients: 0}), 'invalid_min_shared_ingredients');
  assert.ok(Object.isFrozen(CHEAPER_SWAP_ERRORS));
  assert.equal(new Set(CHEAPER_SWAP_ERRORS).size, CHEAPER_SWAP_ERRORS.length);
});
