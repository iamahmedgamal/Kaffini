// Recipe -> shopping list (round 8, lane K): chosen recipe(s) + people ->
// merged requirements, expiry-aware pantry deduction, whole-pack rounding
// and a fictional-labelled total. All prices below are invented fixtures.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildRecipeShoppingList, RECIPE_SHOPPING_ERRORS,
} from '../src/recipe-shopping.mjs';
import {CATALOG} from '../src/catalog-data.mjs';
import {solveMealBudget} from '../src/engine.mjs';

const INGREDIENTS = [
  {id: 'rice', ar: 'أرز', en: 'Rice', unit: 'g', allergens: []},
  {id: 'tomato', ar: 'طماطم', en: 'Tomatoes', unit: 'g', allergens: []},
  {id: 'bread', ar: 'عيش بلدي', en: 'Baladi bread', unit: 'unit',
    allergens: ['wheat', 'gluten']},
  {id: 'cheese', ar: 'جبنة بيضا', en: 'White cheese', unit: 'g',
    allergens: ['milk']},
  {id: 'oil', ar: 'زيت', en: 'Oil', unit: 'ml', allergens: null},
];
const RECIPE_A = {
  id: 'rice_plate', ar: 'طبق أرز', en: 'Rice plate', servings: 2,
  meals: ['lunch'], equipment: ['stove'],
  items: [
    {ingredient: 'rice', amount: 400, unit: 'g'},
    {ingredient: 'tomato', amount: 100, unit: 'g'},
    {ingredient: 'bread', amount: 2, unit: 'unit'},
  ],
};
const RECIPE_B = {
  id: 'cheese_plate', ar: 'طبق جبنة', en: 'Cheese plate', servings: 2,
  meals: ['dinner'], equipment: [],
  items: [
    {ingredient: 'rice', amount: 200, unit: 'g'},
    {ingredient: 'tomato', amount: 50, unit: 'g'},
    {ingredient: 'cheese', amount: 100, unit: 'g'},
  ],
};
const offer = (ingredient, packAmount, unit, pricePiasters, extra = {}) => ({
  ingredient, packAmount, unit, pricePiasters, stockPacks: 8,
  observedOn: '2026-12-26', validThrough: '2026-12-29', ...extra,
});
const OFFERS = [
  offer('rice', 1000, 'g', 3000),
  offer('tomato', 500, 'g', 400),
  offer('bread', 5, 'unit', 500),
  offer('cheese', 250, 'g', 1000),
];
const base = (extra = {}) => ({
  asOf: '2026-12-26', people: 3,
  ingredients: INGREDIENTS, recipes: [RECIPE_A, RECIPE_B],
  pantry: [], offers: OFFERS, ...extra,
});
const codeOf = (fn) => {
  try { fn(); } catch (error) {
    assert.ok(error instanceof TypeError);
    assert.equal(error.code, error.message);
    assert.ok(RECIPE_SHOPPING_ERRORS.includes(error.code), error.code);
    return error.code;
  }
  assert.fail('expected a coded TypeError');
};

test('merges recipes, cooks whole batches, deducts pantry, rounds packs', () => {
  // people 3 / servings 2 -> 2 batches of each recipe.
  // Gross: rice (400+200)*2=1200, tomato (100+50)*2=300, bread 4, cheese 200.
  const r = buildRecipeShoppingList(base({
    pantry: [
      {ingredient: 'rice', amount: 500, unit: 'g', expiresOn: '2027-01-10'},
      // Expired before asOf: reported, never deducted.
      {ingredient: 'tomato', amount: 100, unit: 'g', expiresOn: '2026-12-25'},
      {ingredient: 'cheese', amount: 250, unit: 'g', expiresOn: '2026-12-26'},
    ],
  }));
  assert.equal(r.status, 'priced');
  assert.equal(r.syntheticOnly, true);
  assert.equal(r.fictionalPrices, true);
  assert.deepEqual(r.chosenRecipes.map((x) => [x.recipe, x.batches,
    x.madeServings, x.surplusServings]),
  [['cheese_plate', 2, 4, 1], ['rice_plate', 2, 4, 1]]);
  assert.deepEqual(r.requirements.map((x) => [x.ingredient, x.amount, x.unit]),
    [['bread', 4, 'unit'], ['cheese', 200, 'g'], ['rice', 1200, 'g'],
      ['tomato', 300, 'g']]);
  assert.deepEqual(r.pantryUsed.map((x) => [x.ingredient, x.amount]),
    [['cheese', 200], ['rice', 500]]);
  assert.deepEqual(r.diagnostics.expiredPantry.map((x) => [x.ingredient,
    x.amount]), [['tomato', 100]]);
  assert.deepEqual(r.diagnostics.expiryUnchecked, []);
  // Missing: rice 700, tomato 300, bread 4 (cheese fully covered).
  assert.deepEqual(r.shoppingNeeds.map((x) => [x.ingredient, x.amount]),
    [['bread', 4], ['rice', 700], ['tomato', 300]]);
  const byId = Object.fromEntries(r.lines.map((l) => [l.ingredient, l]));
  assert.deepEqual(
    [byId.rice.packs, byId.rice.bought, byId.rice.unused,
      byId.rice.costPiasters], [1, 1000, 300, 3000]);
  assert.deepEqual(
    [byId.tomato.packs, byId.tomato.bought, byId.tomato.unused,
      byId.tomato.costPiasters], [1, 500, 200, 400]);
  assert.deepEqual(
    [byId.bread.packs, byId.bread.bought, byId.bread.unused,
      byId.bread.costPiasters], [1, 5, 1, 500]);
  assert.equal(byId.rice.ar, 'أرز');
  assert.equal(byId.rice.en, 'Rice');
  assert.equal(r.totalPiasters, 3900);
  assert.equal(r.pricedSubtotalPiasters, 3900);
  assert.deepEqual(r.counts, {
    chosenRecipes: 2, distinctRecipes: 2, requiredIngredients: 4,
    missingIngredients: 3, packs: 3,
  });
  assert.match(r.labels.total.ar, /إجمالي الشراء الافتراضي: 39\.00 ج\.م/);
  assert.match(r.labels.total.en,
    /Fictional shopping total: 39\.00 EGP \(delivery not included\)/);
  assert.match(r.labels.disclaimer.ar, /افتراضية/);
  assert.match(r.labels.disclaimer.en, /fictional/);
  assert.match(r.labels.summary.en, /3 people · 2 chosen recipes · 3 missing ingredients/);
});

test('exact pack division leaves no surplus; more packs round up', () => {
  const r = buildRecipeShoppingList(base({
    people: 2, recipes: [RECIPE_A],
    offers: [offer('rice', 200, 'g', 700), offer('tomato', 500, 'g', 400),
      offer('bread', 5, 'unit', 500)],
  }));
  const byId = Object.fromEntries(r.lines.map((l) => [l.ingredient, l]));
  // 1 batch: rice 400 = 2 packs exactly; tomato 100 -> 1 pack, 400 surplus.
  assert.deepEqual([byId.rice.packs, byId.rice.unused, byId.rice.costPiasters],
    [2, 0, 1400]);
  assert.deepEqual([byId.tomato.packs, byId.tomato.unused], [1, 400]);
  assert.equal(r.totalPiasters, 1400 + 400 + 500);
});

test('same recipe chosen twice cooks twice; duplicate items merge', () => {
  const dup = {
    ...RECIPE_A,
    items: [...RECIPE_A.items, {ingredient: 'rice', amount: 100, unit: 'g'}],
  };
  const r = buildRecipeShoppingList(base({
    people: 2, recipes: [dup, dup], offers: OFFERS,
  }));
  assert.equal(r.chosenRecipes.length, 1);
  assert.equal(r.chosenRecipes[0].occurrences, 2);
  assert.equal(r.chosenRecipes[0].batches, 2);
  // Per batch rice 400+100=500, twice = 1000; tomato 200; bread 4.
  assert.deepEqual(r.requirements.map((x) => [x.ingredient, x.amount]),
    [['bread', 4], ['rice', 1000], ['tomato', 200]]);
  assert.equal(r.counts.chosenRecipes, 2);
  assert.equal(r.counts.distinctRecipes, 1);
});

test('pantry-covered is a labelled fictional zero, not an empty price', () => {
  const r = buildRecipeShoppingList(base({
    people: 2, recipes: [RECIPE_A], offers: [],
    pantry: [
      {ingredient: 'rice', amount: 1, unit: 'kg', expiresOn: '2027-02-01'},
      {ingredient: 'tomato', amount: 100, unit: 'g', expiresOn: '2026-12-26'},
      {ingredient: 'bread', amount: 2, unit: 'unit', expiresOn: '2026-12-27'},
    ],
  }));
  assert.equal(r.status, 'pantry_covered');
  assert.equal(r.totalPiasters, 0);
  assert.deepEqual(r.lines, []);
  assert.deepEqual(r.shoppingNeeds, []);
  assert.match(r.labels.total.ar, /إجمالي الشراء الافتراضي: 0\.00/);
  assert.match(r.labels.total.en, /Fictional shopping total: 0\.00 EGP/);
  assert.match(r.labels.summary.en, /no missing ingredients/);
});

test('unpriced reasons are stable and the total is null, never partial', () => {
  const cases = [
    ['no_offer', []],
    ['out_of_stock', [offer('rice', 1000, 'g', 3000, {stockPacks: 0})]],
    ['insufficient_stock',
      [offer('rice', 100, 'g', 300, {stockPacks: 2})]], // need 400 -> 4 packs
    ['future_price', [offer('rice', 1000, 'g', 3000,
      {observedOn: '2026-12-27', validThrough: '2026-12-30'})]],
    ['expired_price', [offer('rice', 1000, 'g', 3000,
      {observedOn: '2026-12-20', validThrough: '2026-12-25'})]],
    ['stale_price', [offer('rice', 1000, 'g', 3000,
      {observedOn: '2026-12-22', validThrough: '2026-12-29'})]],
  ];
  for (const [reason, riceOffer] of cases) {
    const r = buildRecipeShoppingList(base({
      people: 2, recipes: [RECIPE_A],
      offers: [...riceOffer, offer('tomato', 500, 'g', 400),
        offer('bread', 5, 'unit', 500)],
    }));
    assert.equal(r.status, 'unpriced', reason);
    assert.equal(r.totalPiasters, null, reason);
    assert.deepEqual(r.unpriced, [{ingredient: 'rice', reason}]);
    const rice = r.lines.find((l) => l.ingredient === 'rice');
    assert.equal(rice.priceStatus, reason);
    assert.equal(rice.costPiasters, null);
    assert.equal(rice.need, 400); // the need itself is never hidden
    // Priced lines still sum, but only as an explicitly partial subtotal.
    assert.equal(r.pricedSubtotalPiasters, 900, reason);
    assert.match(r.labels.total.ar, /إجمالي الشراء الافتراضي غير متاح/);
    assert.match(r.labels.total.en, /Fictional shopping total unavailable/);
    assert.equal(r.counts.packs, null);
  }
});

test('price-date boundaries: exactly max age / valid-through today prices', () => {
  const r = buildRecipeShoppingList(base({
    people: 2, recipes: [RECIPE_A],
    offers: [
      offer('rice', 1000, 'g', 3000,
        {observedOn: '2026-12-23', validThrough: '2026-12-26'}),
      offer('tomato', 500, 'g', 400), offer('bread', 5, 'unit', 500),
    ],
  }));
  assert.equal(r.status, 'priced');
  assert.deepEqual(r.diagnostics.priceDateUnchecked, []);
  // Undated offers price but are flagged as date-unchecked.
  const undated = buildRecipeShoppingList(base({
    people: 2, recipes: [RECIPE_A],
    offers: [{ingredient: 'rice', packAmount: 1000, unit: 'g',
      pricePiasters: 3000},
    offer('tomato', 500, 'g', 400), offer('bread', 5, 'unit', 500)],
  }));
  assert.equal(undated.status, 'priced');
  assert.deepEqual(undated.diagnostics.priceDateUnchecked, ['rice']);
  assert.equal(undated.lines.find((l) => l.ingredient === 'rice').stockPacks,
    null);
});

test('expiry-unchecked pantry deducts but is reported; checked lots first', () => {
  // No asOf at all: deduction happens, flagged unchecked.
  const noDate = buildRecipeShoppingList({
    people: 2, ingredients: INGREDIENTS, recipes: [RECIPE_A], offers: OFFERS,
    pantry: [{ingredient: 'rice', amount: 400, unit: 'g',
      expiresOn: '2020-01-01'}],
  });
  assert.equal(noDate.asOf, null);
  assert.deepEqual(noDate.diagnostics.expiryUnchecked.map(
    (x) => [x.ingredient, x.amount]), [['rice', 400]]);
  assert.deepEqual(noDate.diagnostics.expiredPantry, []);
  assert.ok(!noDate.shoppingNeeds.some((x) => x.ingredient === 'rice'));

  // Checked lot (100) is spent before the unchecked lot (100): of the 150
  // used, only 50 is unchecked, whichever order the lots arrive in.
  const pantry = [
    {ingredient: 'rice', amount: 100, unit: 'g'}, // no expiresOn
    {ingredient: 'rice', amount: 100, unit: 'g', expiresOn: '2026-12-27'},
  ];
  const mk = (lots) => buildRecipeShoppingList(base({
    people: 2,
    recipes: [{...RECIPE_A, items: [{ingredient: 'rice', amount: 150,
      unit: 'g'}]}],
    pantry: lots, offers: OFFERS,
  }));
  for (const lots of [pantry, [...pantry].reverse()]) {
    const r = mk(lots);
    assert.deepEqual(r.diagnostics.expiryUnchecked.map((x) => x.amount), [50]);
    assert.equal(r.status, 'pantry_covered');
  }
});

test('kg/l quantities canonicalize like the engine', () => {
  const r = buildRecipeShoppingList(base({
    people: 2,
    recipes: [{id: 'soup', servings: 2, items: [
      {ingredient: 'rice', amount: 0.4, unit: 'kg'},
      {ingredient: 'oil', amount: 0.01, unit: 'l'},
    ]}],
    pantry: [{ingredient: 'rice', amount: 200, unit: 'g',
      expiresOn: '2027-01-01'}],
    offers: [offer('rice', 1, 'kg', 3000), offer('oil', 500, 'ml', 2500)],
  }));
  assert.deepEqual(r.requirements.map((x) => [x.ingredient, x.amount, x.unit]),
    [['oil', 10, 'ml'], ['rice', 400, 'g']]);
  assert.deepEqual(r.shoppingNeeds.map((x) => [x.ingredient, x.amount]),
    [['oil', 10], ['rice', 200]]);
  assert.equal(r.totalPiasters, 5500);
});

test('real catalog recipe passes through unchanged', () => {
  const recipe = CATALOG.recipes.find((x) => x.id === 'fava_lemon_plate');
  const r = buildRecipeShoppingList({
    asOf: '2026-12-26', people: 2,
    ingredients: CATALOG.ingredients, recipes: [recipe], offers: [],
  });
  assert.equal(r.chosenRecipes[0].batches, 1); // servings 2, people 2
  assert.deepEqual(
    Object.fromEntries(r.shoppingNeeds.map((x) => [x.ingredient, x.amount])),
    Object.fromEntries(recipe.items.map((x) => [x.ingredient, x.amount])));
  assert.ok(r.unpriced.every((x) => x.reason === 'no_offer'));
  assert.equal(r.totalPiasters, null);
  assert.ok(r.lines.every((l) => l.ar && l.en));
  const doubled = buildRecipeShoppingList({
    people: 4, ingredients: CATALOG.ingredients, recipes: [recipe],
  });
  assert.equal(doubled.chosenRecipes[0].batches, 2);
  assert.equal(
    doubled.requirements.find((x) => x.ingredient === 'fava').amount, 800);
});

test('matches a one-slot engine plan on needs and basket total', () => {
  const input = base({
    pantry: [{ingredient: 'rice', amount: 500, unit: 'g',
      expiresOn: '2027-01-10'}],
  });
  const ours = buildRecipeShoppingList(input);
  const engine = solveMealBudget({
    asOf: '2026-12-26', people: 3, budgetPiasters: 100_000,
    equipment: ['stove'], allergies: [], dislikes: [],
    ingredients: INGREDIENTS, recipes: [{...RECIPE_A, meals: ['lunch']}],
    slots: [{date: '2026-12-26', meal: 'lunch'}],
    pantry: input.pantry,
    stores: [{id: 'fixture_a', minimumPiasters: 0, deliveryPiasters: 0,
      offers: OFFERS}],
  });
  assert.equal(engine.status, 'within_budget');
  // Same chosen recipe A alone, for comparison with the engine plan.
  const single = buildRecipeShoppingList(base({
    recipes: [RECIPE_A], pantry: input.pantry,
  }));
  assert.deepEqual(
    single.shoppingNeeds.map(({ingredient, amount, unit}) =>
      ({ingredient, amount, unit})),
    engine.best.shoppingNeeds);
  assert.deepEqual(
    single.pantryUsed.map(({ingredient, amount, unit}) =>
      ({ingredient, amount, unit})),
    engine.best.pantryUsed);
  assert.equal(single.totalPiasters, engine.best.carts[0].subtotalPiasters);
  assert.ok(ours.totalPiasters > single.totalPiasters);
});

test('order-independent, input untouched, frozen input works', () => {
  const input = base({
    pantry: [
      {ingredient: 'rice', amount: 100, unit: 'g', expiresOn: '2027-01-02'},
      {ingredient: 'rice', amount: 100, unit: 'g', expiresOn: '2027-01-01'},
      {ingredient: 'tomato', amount: 50, unit: 'g', expiresOn: '2027-01-01'},
    ],
  });
  const snapshot = structuredClone(input);
  const a = buildRecipeShoppingList(input);
  assert.deepEqual(input, snapshot);
  const shuffled = {
    ...input,
    ingredients: [...input.ingredients].reverse(),
    recipes: [...input.recipes].reverse(),
    pantry: [...input.pantry].reverse(),
    offers: [...input.offers].reverse(),
  };
  assert.deepEqual(buildRecipeShoppingList(shuffled), a);
  const frozen = structuredClone(input);
  const freeze = (v) => {
    if (v && typeof v === 'object') {
      Object.values(v).forEach(freeze); Object.freeze(v);
    }
  };
  freeze(frozen);
  assert.deepEqual(buildRecipeShoppingList(frozen), a);
  // Mutating a result cannot poison the next call.
  a.lines[0].costPiasters = 1;
  a.labels.total.en = 'x';
  assert.notEqual(buildRecipeShoppingList(input).lines[0].costPiasters, 1);
});

test('overflow never prints an inexact total', () => {
  const r = buildRecipeShoppingList(base({
    people: 12,
    recipes: [{id: 'huge', servings: 1, items: [
      {ingredient: 'rice', amount: 1_000_000_000, unit: 'g'}]}],
    // No stockPacks: stock cannot mask the overflow path.
    offers: [{ingredient: 'rice', packAmount: 1, unit: 'g',
      pricePiasters: 100_000_000}],
  }));
  assert.equal(r.status, 'unpriced');
  assert.equal(r.totalPiasters, null);
  assert.deepEqual(r.unpriced, [{ingredient: 'rice', reason: 'amount_too_large'}]);
  assert.equal(r.lines[0].costPiasters, null);
});

test('summary counts read correctly in both languages', () => {
  const r = buildRecipeShoppingList(base({
    people: 1, recipes: [RECIPE_A], offers: OFFERS,
    pantry: [
      {ingredient: 'tomato', amount: 200, unit: 'g', expiresOn: '2027-01-01'},
      {ingredient: 'bread', amount: 4, unit: 'unit', expiresOn: '2027-01-01'},
    ],
  }));
  assert.equal(r.labels.summary.en,
    '1 person · 1 chosen recipe · 1 missing ingredient');
  assert.match(r.labels.summary.ar, /شخص واحد/);
  assert.match(r.labels.summary.ar, /وصفة مختارة واحدة/);
  assert.match(r.labels.summary.ar, /مكوّن ناقص واحد/);
});

test('hostile inputs fail with stable codes, getters never run', () => {
  assert.equal(codeOf(() => buildRecipeShoppingList(null)),
    'invalid_recipe_shopping_input');
  assert.equal(codeOf(() => buildRecipeShoppingList(base({people: 0}))),
    'invalid_people');
  assert.equal(codeOf(() => buildRecipeShoppingList(base({people: 13}))),
    'invalid_people');
  assert.equal(codeOf(() => buildRecipeShoppingList(base({people: 2.5}))),
    'invalid_people');
  assert.equal(codeOf(() => buildRecipeShoppingList(base({people: '3'}))),
    'invalid_people');
  assert.equal(codeOf(() => buildRecipeShoppingList(base({bogus: 1}))),
    'invalid_recipe_shopping_input');
  assert.equal(codeOf(() => buildRecipeShoppingList(base({pantry: null}))),
    'invalid_pantry');
  assert.equal(codeOf(() => buildRecipeShoppingList(base({recipes: []}))),
    'invalid_recipes');
  assert.equal(codeOf(() => buildRecipeShoppingList(
    base({asOf: '2026-02-31'}))), 'invalid_date');
  // Sparse arrays and accessors are malformed, never "empty".
  const sparse = base(); sparse.pantry = [,];
  assert.equal(codeOf(() => buildRecipeShoppingList(sparse)), 'invalid_pantry');
  let getterRan = false;
  const trapped = base();
  Object.defineProperty(trapped, 'people', {
    enumerable: true, get() { getterRan = true; return 3; },
  });
  assert.equal(codeOf(() => buildRecipeShoppingList(trapped)),
    'invalid_recipe_shopping_input');
  assert.equal(getterRan, false);
  // Inherited fields never supply a value; throwing proxies collapse.
  const inherited = Object.create({people: 3});
  Object.assign(inherited, base()); delete inherited.people;
  assert.equal(codeOf(() => buildRecipeShoppingList(inherited)),
    'invalid_recipe_shopping_input');
  const proxy = new Proxy(base(), {ownKeys() { throw new Error('boom'); }});
  assert.equal(codeOf(() => buildRecipeShoppingList(proxy)),
    'invalid_recipe_shopping_input');
  // Duplicate/conflicting definitions and unknown references.
  assert.equal(codeOf(() => buildRecipeShoppingList(base({
    ingredients: [...INGREDIENTS, INGREDIENTS[0]],
  }))), 'duplicate_ingredient_id');
  assert.equal(codeOf(() => buildRecipeShoppingList(base({
    recipes: [RECIPE_A, {...RECIPE_A, servings: 4}],
  }))), 'duplicate_recipe_id');
  assert.equal(codeOf(() => buildRecipeShoppingList(base({
    offers: [...OFFERS, OFFERS[0]],
  }))), 'duplicate_offer');
  assert.equal(codeOf(() => buildRecipeShoppingList(base({
    recipes: [{id: 'x', servings: 1, items: [
      {ingredient: 'nope', amount: 1, unit: 'g'}]}],
  }))), 'unknown_recipe_ingredient');
  assert.equal(codeOf(() => buildRecipeShoppingList(base({
    pantry: [{ingredient: 'nope', amount: 1, unit: 'g'}],
  }))), 'unknown_pantry_ingredient');
  assert.equal(codeOf(() => buildRecipeShoppingList(base({
    offers: [offer('nope', 1, 'g', 100)],
  }))), 'unknown_offer_ingredient');
  // Unit and quantity discipline matches the engine.
  assert.equal(codeOf(() => buildRecipeShoppingList(base({
    recipes: [{id: 'x', servings: 1, items: [
      {ingredient: 'rice', amount: 1, unit: 'ml'}]}],
  }))), 'unit_mismatch');
  assert.equal(codeOf(() => buildRecipeShoppingList(base({
    recipes: [{id: 'x', servings: 1, items: [
      {ingredient: 'rice', amount: 1.5, unit: 'g'}]}],
  }))), 'fractional_canonical_quantity');
  assert.equal(codeOf(() => buildRecipeShoppingList(base({
    recipes: [{id: 'x', servings: 1, items: [
      {ingredient: 'rice', amount: 0, unit: 'g'}]}],
  }))), 'invalid_quantity');
  // Bidi/control characters in a display name are rejected, not copied.
  assert.equal(codeOf(() => buildRecipeShoppingList(base({
    ingredients: INGREDIENTS.map((i) => i.id === 'rice'
      ? {...i, en: 'Rice\u202Eevil'} : i),
  }))), 'invalid_display_name');
  // '__proto__' is not a valid id; 'constructor' is a safe Map key.
  assert.equal(codeOf(() => buildRecipeShoppingList(base({
    ingredients: [{id: '__proto__', unit: 'g'}],
  }))), 'invalid_id');
  const ctor = buildRecipeShoppingList({
    people: 1,
    ingredients: [{id: 'constructor', unit: 'g'}],
    recipes: [{id: 'x', servings: 1, items: [
      {ingredient: 'constructor', amount: 10, unit: 'g'}]}],
    offers: [{ingredient: 'constructor', packAmount: 10, unit: 'g',
      pricePiasters: 100}],
  });
  assert.equal(ctor.totalPiasters, 100);
  assert.equal(ctor.lines[0].en, 'constructor'); // name falls back to id
});
