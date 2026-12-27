import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {CATALOG} from '../src/catalog-data.mjs';
import {validateCatalog,catalogCandidates,RECIPE_PROVENANCE} from '../src/catalog-adapter.mjs';

// Recipe-expansion lane: 98 original bilingual drafts appended after the
// 60-recipe catalog (158 total, 150 mains + 8 light, 82 ingredients).
// Drafts are original and explicitly not kitchen-validated; no price or
// nutrition claim rides along, and every safety instruction the adapter
// requires (chicken 74°C, minced beef 71°C, oven temperature) plus the
// tilapia 63°C check is present in both languages.
const NEW = CATALOG.recipes.slice(60,158); // Historical 98; new household drafts have dedicated full-catalog tests.
const NEW_INGREDIENTS = CATALOG.ingredients.slice(46);
const ALL_EQUIPMENT = ['stove','oven','fridge','food_thermometer'];

test('expansion: 98 new drafts, 91 mains + 7 light, mirror exact, validates', () => {
  const source = JSON.parse(fs.readFileSync(
    new URL('../data/recipes.json', import.meta.url)));
  assert.deepEqual(CATALOG, source);
  assert.equal(NEW.length, 98);
  assert.equal(NEW.filter(r => r.recipeRole === 'main').length, 91);
  assert.equal(NEW.filter(r => r.recipeRole === 'light').length, 7);
  assert.equal(NEW_INGREDIENTS.length, 36);
  assert.equal(validateCatalog(CATALOG), true);
  for (const r of NEW) {
    assert.equal(r.provenance, RECIPE_PROVENANCE, r.id);
    assert.equal(r.price, null, r.id);
    assert.equal(r.priceStatus, 'not_provided', r.id);
    assert.equal(r.nutrition, null, r.id);
    assert.equal(r.nutritionStatus, 'unavailable', r.id);
    assert.equal(r.leftoverDays, 0, r.id);
    assert.equal(r.leftoverPolicy, 'manual_only_confirm_safe_storage', r.id);
    assert.equal(r.checkActualLabels, true, r.id);
    assert.equal(r.crossContactUnknown, true, r.id);
    assert.equal(r.steps.ar.length, 3, r.id);
    assert.equal(r.steps.en.length, 3, r.id);
    assert.ok(r.meals.includes('dinner'), r.id);
    assert.ok(r.servings >= 2 && r.servings <= 4, r.id);
    assert.ok(r.cookMinutesEstimate >= 8 && r.cookMinutesEstimate <= 70, r.id);
  }
});

test('expansion: every new ingredient is used at least twice, none orphaned', () => {
  const uses = new Map(CATALOG.ingredients.map(i => [i.id, 0]));
  for (const r of CATALOG.recipes)
    for (const item of r.items) uses.set(item.ingredient, uses.get(item.ingredient) + 1);
  for (const ingredient of NEW_INGREDIENTS)
    assert.ok(uses.get(ingredient.id) >= 2,
      `${ingredient.id} used ${uses.get(ingredient.id)} times`);
  // Unknown-allergen honesty: only the unspecified curry blend joins oil
  // as allergen-unknown, and it requires a label check.
  const unknown = CATALOG.ingredients.filter(i => i.allergens === null);
  assert.deepEqual(unknown.map(i => i.id), ['oil', 'curry_powder']);
  assert.ok(unknown.every(i => i.packageLabelRequired));
  // Peanut and sesame-seed allergens are declared, never hidden.
  assert.deepEqual(
    CATALOG.ingredients.find(i => i.id === 'peanuts').allergens, ['peanut']);
  assert.deepEqual(
    CATALOG.ingredients.find(i => i.id === 'sesame_seeds').allergens, ['sesame']);
  assert.deepEqual(
    CATALOG.ingredients.find(i => i.id === 'tilapia').allergens, ['fish']);
});

test('expansion: safety temperatures travel in both languages', () => {
  const temps = (r, lang) =>
    [...r.steps[lang].join(' ').matchAll(/(\d+(?:\.\d+)?)°C/g)].map(m => m[1]);
  for (const r of NEW) {
    const ids = new Set(r.items.map(i => i.ingredient));
    for (const lang of ['ar', 'en']) {
      if (ids.has('chicken')) assert.ok(temps(r, lang).includes('74'), `${r.id}:${lang}`);
      if (ids.has('minced_meat')) assert.ok(temps(r, lang).includes('71'), `${r.id}:${lang}`);
      if (ids.has('tilapia')) assert.ok(temps(r, lang).includes('63'), `${r.id}:${lang}`);
      if (r.equipment.includes('oven'))
        assert.ok(temps(r, lang).some(t => t !== '74'), `${r.id}:${lang} oven`);
      if (ids.has('chicken') || ids.has('minced_meat') || ids.has('tilapia'))
        assert.ok(r.equipment.includes('food_thermometer'), r.id);
    }
    // No invented price/nutrition/allergy-safe claim in the prose.
    assert.doesNotMatch(r.steps.ar.join(' ') + r.steps.en.join(' '),
      /ج\.م|EGP|kcal|calorie|allergy-safe|آمن للحساسية/i, r.id);
  }
});

test('expansion: per-serving quantities stay in a home-batch range', () => {
  for (const r of NEW) for (const item of r.items) {
    const perServing = item.amount / r.servings;
    assert.ok(perServing > 0 && perServing <= {g: 500, ml: 300, unit: 3}[item.unit],
      `${r.id}:${item.ingredient} ${perServing}${item.unit}/serving`);
  }
});

test('expansion: new mains are eligible with a full kitchen, lights are not', () => {
  const candidates = catalogCandidates(CATALOG,
    {equipment: ALL_EQUIPMENT, allergies: [], dislikes: []});
  const byId = new Map(candidates.map(c => [c.recipe.id, c]));
  for (const r of NEW) {
    if (r.recipeRole === 'main') assert.equal(byId.get(r.id).eligible, true, r.id);
    else assert.ok(byId.get(r.id).reasons.includes('light_not_full_meal'), r.id);
  }
  // A declared peanut allergy excludes the peanut drafts by name; the
  // curry drafts fall to unknown-allergen, never silently safe.
  const peanut = catalogCandidates(CATALOG,
    {equipment: ALL_EQUIPMENT, allergies: ['peanut'], dislikes: []});
  const peanutById = new Map(peanut.map(c => [c.recipe.id, c]));
  assert.ok(peanutById.get('peanut_pasta_cucumber_carrot')
    .reasons.includes('declared_allergen'));
  assert.ok(peanutById.get('cauliflower_curry_rice')
    .reasons.includes('unknown_allergen'));
});

test('expansion: Egyptian and global budget plates, no duplicate titles', () => {
  const ids = new Set(NEW.map(r => r.id));
  for (const id of ['cabbage_rice_rolls_herbs', 'taro_cilantro_garlic_rice',
    'black_eyed_peas_tomato_rice', 'freekeh_chicken_carrot',
    'molasses_tahini_cottage_bread', 'peanut_pasta_cucumber_carrot',
    'chickpea_peanut_curry_rice', 'couscous_chickpea_olive_mint',
    'pasta_kidney_bean_tomato', 'corn_egg_ginger_soup'])
    assert.ok(ids.has(id), id);
  assert.equal(new Set(CATALOG.recipes.map(r => r.ar)).size, CATALOG.recipes.length);
  assert.equal(new Set(CATALOG.recipes.map(r => r.en)).size, CATALOG.recipes.length);
});
