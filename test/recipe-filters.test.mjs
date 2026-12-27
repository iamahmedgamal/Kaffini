import test from 'node:test';
import assert from 'node:assert/strict';
import {CATALOG} from '../src/catalog-data.mjs';
import {
  EQUIPMENT_LABELS, FILTER_DISCLAIMERS, GOAL_CHIPS, QUICK_MAX_MINUTES,
  filterRecipes, goalChipAvailability, ramadanSeasonality,
  recipeQuantityPerServing,
} from '../src/recipe-filters.mjs';

// Exact historical order/count fixtures remain scoped to original 158; the new test exercises the full 176.
const recipes = CATALOG.recipes.slice(0,158);
const byId = (id) => recipes.find((recipe) => recipe.id === id);
const throwsCode = (fn, code) => assert.throws(fn,
  (error) => error instanceof TypeError && error.code === code
    && error.message === code);

// --- Catalog ground truth the filters are tied to -----------------------

test('catalog carries time and equipment, but no price or nutrition', () => {
  assert.equal(recipes.length, 158);
  for (const recipe of recipes) {
    assert.ok(Number.isFinite(recipe.cookMinutesEstimate)
      && recipe.cookMinutesEstimate > 0, recipe.id);
    assert.ok(Array.isArray(recipe.equipment), recipe.id);
    assert.equal(recipe.price, null, recipe.id);
    assert.equal(recipe.nutrition, null, recipe.id);
  }
  const result = filterRecipes(recipes);
  assert.deepEqual(result.timeData,
    {withTime: 158, withoutTime: 0, maxTimeFilterAvailable: true});
  assert.equal(result.matchedCount, 158);
  assert.deepEqual(result.excluded, []);
});

test('goal chips are exactly the five goals, AR and EN, basis stated', () => {
  assert.deepEqual(GOAL_CHIPS.map((chip) => [chip.id, chip.ar, chip.en]), [
    ['economical', 'اقتصادي (أسعار افتراضية)', 'Economical (fictional prices)'],
    ['quick', 'سريع', 'Quick'],
    ['no_oven', 'من غير فرن', 'No oven'],
    ['filling', 'يشبّع', 'Filling'],
    ['light', 'خفيف', 'Light'],
  ]);
  for (const chip of GOAL_CHIPS) {
    assert.ok(chip.basisAr.length > 10 && chip.basisEn.length > 10, chip.id);
  }
  // Fictional prices are named wherever price is mentioned; quantity
  // chips disclaim calories instead of claiming them.
  assert.match(GOAL_CHIPS[0].basisAr, /افتراضية/);
  assert.match(GOAL_CHIPS[0].basisEn, /fictional/);
  assert.match(GOAL_CHIPS[3].basisEn, /not calories/);
  assert.match(GOAL_CHIPS[4].basisEn, /not a low-calorie claim/);
  assert.match(FILTER_DISCLAIMERS.ar, /افتراضية/);
  assert.match(FILTER_DISCLAIMERS.en, /fictional prices/);
  assert.ok(Object.isFrozen(GOAL_CHIPS));
});

test('equipment labels cover every catalog token in AR and EN', () => {
  const tokens = new Set(recipes.flatMap((recipe) => recipe.equipment));
  assert.deepEqual([...tokens].sort(),
    ['food_thermometer', 'fridge', 'oven', 'stove']);
  for (const token of tokens) {
    assert.ok(EQUIPMENT_LABELS[token].ar.length > 0, token);
    assert.ok(EQUIPMENT_LABELS[token].en.length > 0, token);
  }
  assert.equal(EQUIPMENT_LABELS.oven.ar, 'فرن');
});

// --- Max time ------------------------------------------------------------

test('maxMinutes filters on the catalog estimate, boundary inclusive', () => {
  const at15 = filterRecipes(recipes, {maxMinutes: 15});
  assert.deepEqual(at15.ids, [
    'fava_lemon_plate', 'fava_tahini', 'boiled_eggs_salad',
    'cheese_cucumber', 'chickpea_tahini_bread', 'tuna_lemon_salad_bread',
    'white_bean_lemon_salad_bread', 'cottage_tomato_mint_bread',
    'egg_spring_onion_pepper', 'oats_milk_dates_banana',
    'cheese_olive_arugula_plate', 'sardine_lemon_onion_bread',
    'tuna_corn_lettuce_bread', 'egg_corn_spring_onion',
    'fava_cottage_herbs_bread', 'molasses_tahini_cottage_bread',
    'dates_milk_cottage_bread', 'peanut_banana_molasses_bread',
    'black_eyed_pea_arugula_salad', 'kidney_bean_corn_pepper_salad',
    'lettuce_chickpea_tahini_radish', 'banana_molasses_oat_milk']);
  assert.equal(at15.activeFilters.maxMinutes, 15);
  const shakshuka = at15.excluded.find((entry) => entry.id === 'shakshuka_pan');
  assert.deepEqual(shakshuka.reasons, ['over_max_minutes']); // 20 > 15
  assert.ok(filterRecipes(recipes, {maxMinutes: 20}).ids
    .includes('shakshuka_pan'));
  assert.equal(filterRecipes(recipes, {maxMinutes: 7}).matchedCount, 0);
});

test('a recipe without time data is excluded as unknown, never guessed in', () => {
  const noTime = {...byId('cheese_cucumber')};
  delete noTime.cookMinutesEstimate;
  const badTime = {...byId('fava_tahini'), cookMinutesEstimate: 'fast'};
  const result = filterRecipes([noTime, badTime, byId('fava_lemon_plate')],
    {maxMinutes: 60});
  assert.deepEqual(result.ids, ['fava_lemon_plate']);
  assert.deepEqual(result.excluded, [
    {id: 'cheese_cucumber', reasons: ['time_unknown']},
    {id: 'fava_tahini', reasons: ['time_unknown']},
  ]);
  assert.deepEqual(result.timeData,
    {withTime: 1, withoutTime: 2, maxTimeFilterAvailable: true});
  // With no time data at all the control itself reports unavailable.
  const none = filterRecipes([noTime], {goals: ['quick']});
  assert.equal(none.timeData.maxTimeFilterAvailable, false);
  assert.equal(none.chips.find((chip) => chip.id === 'quick').available, false);
  assert.equal(none.chips.find((chip) => chip.id === 'quick')
    .unavailableReason, 'time_unknown');
});

// --- Equipment available -------------------------------------------------

test('equipmentAvailable keeps only recipes whose needs are all available', () => {
  assert.deepEqual(filterRecipes(recipes, {equipmentAvailable: []}).ids, [
    'cheese_cucumber', 'chickpea_tahini_bread', 'tuna_lemon_salad_bread',
    'white_bean_lemon_salad_bread', 'cottage_tomato_mint_bread',
    'cheese_olive_arugula_plate', 'sardine_lemon_onion_bread',
    'tuna_corn_lettuce_bread', 'molasses_tahini_cottage_bread',
    'dates_milk_cottage_bread', 'peanut_banana_molasses_bread',
    'black_eyed_pea_arugula_salad', 'kidney_bean_corn_pepper_salad',
    'lettuce_chickpea_tahini_radish']);
  assert.equal(filterRecipes(recipes, {equipmentAvailable: ['stove']})
    .matchedCount, 120); // stove-only + needing nothing
  assert.equal(filterRecipes(recipes,
    {equipmentAvailable: ['stove', 'food_thermometer']}).matchedCount, 138);
  assert.equal(filterRecipes(recipes,
    {equipmentAvailable: ['stove', 'oven', 'food_thermometer']})
    .matchedCount, 155); // fridge drafts excluded
  const ovenOnly = filterRecipes(recipes, {equipmentAvailable: ['oven']});
  assert.deepEqual(ovenOnly.ids, [
    'cheese_cucumber', 'oven_potato_peppers', 'chickpea_tahini_bread',
    'tuna_lemon_salad_bread', 'white_bean_lemon_salad_bread',
    'oven_zucchini_eggplant_peppers', 'sweet_potato_milk_bake',
    'cottage_tomato_mint_bread', 'cheese_olive_arugula_plate',
    'sardine_lemon_onion_bread', 'tuna_corn_lettuce_bread',
    'oven_potato_cottage_cheese', 'molasses_tahini_cottage_bread',
    'dates_milk_cottage_bread', 'peanut_banana_molasses_bread',
    'black_eyed_pea_arugula_salad', 'kidney_bean_corn_pepper_salad',
    'lettuce_chickpea_tahini_radish', 'oven_sweet_potato_chickpea_paprika',
    'oven_cauliflower_tahini_lemon', 'oven_pumpkin_potato_turnip',
    'oven_eggplant_chickpea_tomato', 'orange_date_oat_bake']);
  const tray = ovenOnly.excluded
    .find((entry) => entry.id === 'chicken_potato_tray');
  assert.deepEqual(tray.reasons, ['equipment_unavailable']); // thermometer
});

test('omitted equipment is no constraint; empty list is a real constraint', () => {
  assert.equal(filterRecipes(recipes, {}).matchedCount, 158);
  assert.equal(filterRecipes(recipes, {}).activeFilters.equipmentAvailable,
    null);
  assert.deepEqual(
    filterRecipes(recipes, {equipmentAvailable: []})
      .activeFilters.equipmentAvailable, []);
});

test('equipment tokens normalize case and separators, unknown field excluded', () => {
  const result = filterRecipes(recipes,
    {equipmentAvailable: ['Stove', 'Food Thermometer']});
  assert.equal(result.matchedCount, 138);
  const unknown = {...byId('cheese_cucumber')};
  delete unknown.equipment;
  const filtered = filterRecipes([unknown], {equipmentAvailable: ['stove']});
  assert.deepEqual(filtered.excluded,
    [{id: 'cheese_cucumber', reasons: ['equipment_unknown']}]);
  // No constraint stated: the same recipe is not punished for the gap.
  assert.equal(filterRecipes([unknown], {}).matchedCount, 1);
});

// --- Goal chips ----------------------------------------------------------

test('quick chip is the catalog estimate at or under the stated cap', () => {
  assert.equal(QUICK_MAX_MINUTES, 20);
  const result = filterRecipes(recipes, {goals: ['quick']});
  assert.deepEqual(result.ids, [
    'fava_lemon_plate', 'fava_tahini', 'shakshuka_pan', 'boiled_eggs_salad',
    'cheese_cucumber', 'chickpea_tahini_bread', 'eggah_parsley_tomato',
    'tuna_lemon_salad_bread', 'white_bean_lemon_salad_bread',
    'cheese_egg_tomato_skillet', 'fava_alexandrian', 'fava_egg_spring_onion',
    'cottage_tomato_mint_bread', 'egg_spring_onion_pepper',
    'oats_milk_dates_banana', 'banana_oat_egg_pancakes',
    'cheese_olive_arugula_plate', 'sardine_lemon_onion_bread',
    'tuna_corn_lettuce_bread', 'egg_corn_spring_onion',
    'fava_cottage_herbs_bread', 'chickpea_egg_tomato_pan',
    'white_bean_egg_paprika', 'molasses_tahini_cottage_bread',
    'dates_milk_cottage_bread', 'peanut_banana_molasses_bread',
    'fava_ginger_tomato_cilantro', 'mushroom_egg_spring_onion',
    'black_eyed_pea_arugula_salad', 'kidney_bean_corn_pepper_salad',
    'lettuce_chickpea_tahini_radish', 'banana_molasses_oat_milk']);
  for (const recipe of result.recipes) {
    assert.ok(recipe.cookMinutesEstimate <= QUICK_MAX_MINUTES, recipe.id);
  }
});

test('no-oven chip excludes exactly the oven recipes', () => {
  const result = filterRecipes(recipes, {goals: ['no_oven']});
  assert.equal(result.matchedCount, 141);
  assert.deepEqual(result.excluded, [
    {id: 'oven_potato_peppers', reasons: ['needs_oven']},
    {id: 'chicken_potato_tray', reasons: ['needs_oven']},
    {id: 'oven_chicken_pasta_tomato', reasons: ['needs_oven']},
    {id: 'oven_zucchini_eggplant_peppers', reasons: ['needs_oven']},
    {id: 'sweet_potato_milk_bake', reasons: ['needs_oven']},
    {id: 'kofta_potato_tomato_tray', reasons: ['needs_oven']},
    {id: 'hawawshi_home', reasons: ['needs_oven']},
    {id: 'macarona_bechamel_minced', reasons: ['needs_oven']},
    {id: 'oven_potato_cottage_cheese', reasons: ['needs_oven']},
    {id: 'oven_tilapia_potato_lemon', reasons: ['needs_oven']},
    {id: 'oven_chicken_beetroot_potato', reasons: ['needs_oven']},
    {id: 'kofta_tahini_potato_tray', reasons: ['needs_oven']},
    {id: 'oven_sweet_potato_chickpea_paprika', reasons: ['needs_oven']},
    {id: 'oven_cauliflower_tahini_lemon', reasons: ['needs_oven']},
    {id: 'oven_pumpkin_potato_turnip', reasons: ['needs_oven']},
    {id: 'oven_eggplant_chickpea_tomato', reasons: ['needs_oven']},
    {id: 'orange_date_oat_bake', reasons: ['needs_oven']},
  ]);
});

test('filling chip is a planned-quantity heuristic over real fields', () => {
  const result = filterRecipes(recipes, {goals: ['filling']});
  assert.equal(result.matchedCount, 104);
  // Dry staples count apart: lentil rice is filling by dry grams even
  // though its fresh-weight total per serving is small.
  assert.ok(result.ids.includes('lentil_rice_onions'));
  assert.ok(result.ids.includes('koshari_home'));
  assert.ok(!result.ids.includes('cheese_cucumber'));
  assert.ok(!result.ids.includes('milk_rice_pudding')); // role light
  for (const recipe of result.recipes) {
    assert.equal(recipe.recipeRole, 'main', recipe.id);
    const quantity = recipeQuantityPerServing(recipe);
    assert.ok(quantity.gramsMlPerServing >= 340
      || quantity.dryStapleGramsPerServing >= 100, recipe.id);
  }
});

test('light chip is catalog role or small planned quantity, never calories', () => {
  const result = filterRecipes(recipes, {goals: ['light']});
  assert.deepEqual(result.ids, [
    'fava_tahini', 'shakshuka_pan', 'boiled_eggs_salad', 'cheese_cucumber',
    'potato_eggs', 'milk_rice_pudding', 'eggah_parsley_tomato',
    'egg_spring_onion_pepper', 'oats_milk_dates_banana',
    'oats_yogurt_orange_raisins', 'sardine_lemon_onion_bread',
    'egg_corn_spring_onion', 'cabbage_carrot_eggah',
    'molasses_tahini_cottage_bread', 'peanut_banana_molasses_bread',
    'mushroom_egg_spring_onion', 'corn_egg_ginger_soup',
    'pumpkin_milk_cinnamon_molasses', 'orange_date_oat_bake',
    'banana_molasses_oat_milk', 'beetroot_orange_mint_salad']);
  // Red lentil soup looks small by fresh weight but carries 65 g of dry
  // staples per serving, so the heuristic does not call it light.
  assert.ok(!result.ids.includes('red_lentil_soup'));
  assert.ok(!result.ids.includes('molokhia_rice'));
});

test('filling and light never overlap on the catalog', () => {
  const filling = new Set(filterRecipes(recipes, {goals: ['filling']}).ids);
  for (const id of filterRecipes(recipes, {goals: ['light']}).ids) {
    assert.ok(!filling.has(id), id);
  }
});

test('quantity per serving counts g/ml and dry staples, units unconverted', () => {
  assert.deepEqual(recipeQuantityPerServing(byId('fava_lemon_plate')), {
    servings: 2, gramsMlPerServing: 289.5,
    dryStapleGramsPerServing: 0, unitItemsPerServing: 1,
  });
  const lentil = recipeQuantityPerServing(byId('lentil_rice_onions'));
  assert.equal(lentil.dryStapleGramsPerServing, 120);
  assert.equal(recipeQuantityPerServing({id: 'x'}), null);
  assert.equal(recipeQuantityPerServing(
    {id: 'x', servings: 0, items: []}), null);
  assert.equal(recipeQuantityPerServing({id: 'x', servings: 2,
    items: [{ingredient: 'rice', amount: -5, unit: 'g'}]}), null);
});

test('economical without fictional costs is unavailable and matches nothing', () => {
  const result = filterRecipes(recipes, {goals: ['economical']});
  assert.equal(result.matchedCount, 0);
  assert.equal(result.excluded.length, 158);
  for (const entry of result.excluded) {
    assert.deepEqual(entry.reasons, ['fictional_price_unavailable']);
  }
  const chip = result.chips.find((entry) => entry.id === 'economical');
  assert.equal(chip.available, false);
  assert.equal(chip.unavailableReason, 'fictional_price_unavailable');
  assert.equal(chip.count, 0);
  assert.equal(result.activeFilters.fictionalPrices, false);
  assert.equal(result.activeFilters.economicalMaxPiastersPerServing, null);
});

test('economical ranks only supplied fictional costs, at/below the median', () => {
  const costs = {
    cheese_cucumber: 1000, fava_lemon_plate: 2000, shakshuka_pan: 3000,
    koshari_home: 4000, chicken_potato_tray: 9000,
  };
  const subset = Object.keys(costs).map(byId);
  const result = filterRecipes(subset, {
    goals: ['economical'],
    fictionalCostPiastersPerServingById: costs,
  });
  // Lower median of [1000,2000,3000,4000,9000] is 3000.
  assert.equal(result.activeFilters.economicalMaxPiastersPerServing, 3000);
  assert.equal(result.activeFilters.fictionalPrices, true);
  assert.deepEqual(result.ids,
    ['cheese_cucumber', 'fava_lemon_plate', 'shakshuka_pan']);
  assert.deepEqual(result.excluded, [
    {id: 'koshari_home', reasons: ['above_economical_threshold']},
    {id: 'chicken_potato_tray', reasons: ['above_economical_threshold']},
  ]);
  const chip = result.chips.find((entry) => entry.id === 'economical');
  assert.equal(chip.available, true);
  assert.equal(chip.count, 3);
});

test('economical honours an explicit fictional cap and Map costs', () => {
  const result = filterRecipes(recipes, {
    goals: ['economical'],
    economicalMaxPiastersPerServing: 1500,
    fictionalCostPiastersPerServingById: new Map([
      ['cheese_cucumber', 1500], ['fava_tahini', 1501],
    ]),
  });
  assert.deepEqual(result.ids, ['cheese_cucumber']);
  // Recipes with no supplied fictional cost stay out with that reason,
  // they are not treated as free.
  const fava = result.excluded.find((entry) => entry.id === 'fava_lemon_plate');
  assert.deepEqual(fava.reasons, ['fictional_price_unavailable']);
});

test('goals combine with AND and reasons keep a fixed order', () => {
  const result = filterRecipes(recipes, {
    maxMinutes: 15, equipmentAvailable: [], goals: ['quick', 'light'],
  });
  assert.deepEqual(result.ids, ['cheese_cucumber', 'sardine_lemon_onion_bread',
    'molasses_tahini_cottage_bread', 'peanut_banana_molasses_bread']);
  const tray = filterRecipes(recipes, {
    maxMinutes: 15, equipmentAvailable: ['stove'],
    goals: ['no_oven', 'quick'],
  }).excluded.find((entry) => entry.id === 'chicken_potato_tray');
  assert.deepEqual(tray.reasons,
    ['over_max_minutes', 'equipment_unavailable', 'not_quick', 'needs_oven']);
  // Goal order in the request does not change reason order.
  const reversed = filterRecipes(recipes, {goals: ['light', 'quick']});
  const forward = filterRecipes(recipes, {goals: ['quick', 'light']});
  assert.deepEqual(reversed.ids, forward.ids);
  assert.deepEqual(reversed.excluded, forward.excluded);
});

test('chip availability counts are standalone and honest about unknowns', () => {
  const chips = goalChipAvailability(recipes);
  assert.deepEqual(chips.map((chip) => [chip.id, chip.available, chip.count]),
    [['economical', false, 0], ['quick', true, 32], ['no_oven', true, 141],
      ['filling', true, 104], ['light', true, 21]]);
  assert.deepEqual(goalChipAvailability([]).map((chip) => chip.count),
    [0, 0, 0, 0, 0]);
});

test('filtering preserves order, returns caller objects, mutates nothing', () => {
  const before = JSON.stringify(recipes);
  const result = filterRecipes(recipes, {goals: ['quick']});
  assert.equal(result.recipes[0], byId('fava_lemon_plate'));
  assert.equal(JSON.stringify(recipes), before);
  const again = filterRecipes(recipes, {goals: ['quick']});
  assert.deepEqual(again.ids, result.ids);
  assert.deepEqual(again.excluded, result.excluded);
});

// --- Seasonality ---------------------------------------------------------

const window = {startsOn: '2027-02-18', endsOn: '2027-03-19'};

test('ramadan surface shows inside the caller window, hides before/after', () => {
  const during = ramadanSeasonality({date: '2027-02-18', window});
  assert.equal(during.visible, true);
  assert.equal(during.active, true);
  assert.equal(during.phase, 'during');
  assert.equal(during.source, 'window');
  assert.equal(during.hidesAfter, '2027-03-19');
  assert.equal(ramadanSeasonality({date: '2027-03-19', window}).visible, true);
  const before = ramadanSeasonality({date: '2027-02-17', window});
  assert.deepEqual([before.visible, before.phase], [false, 'before']);
  const after = ramadanSeasonality({date: '2027-03-20', window});
  assert.deepEqual([after.visible, after.phase], [false, 'after']);
  assert.equal(after.labels.ar, 'رمضان');
  assert.match(after.labels.basisEn, /never guesses religious dates/);
});

test('manual override wins over the window in both directions', () => {
  assert.equal(ramadanSeasonality(
    {date: '2027-06-01', window, override: true}).visible, true);
  assert.equal(ramadanSeasonality(
    {date: '2027-06-01', window, override: 'on'}).source, 'override');
  assert.equal(ramadanSeasonality(
    {date: '2027-03-01', window, override: false}).visible, false);
  assert.equal(ramadanSeasonality(
    {date: '2027-03-01', window, override: 'off'}).visible, false);
  // Override alone, with no date or window, still decides.
  assert.equal(ramadanSeasonality({override: true}).visible, true);
  assert.equal(ramadanSeasonality({override: false}).visible, false);
});

test('no window or no date means hidden and unknown, never a guessed date', () => {
  for (const input of [{}, {date: '2027-03-01'}, {window},
    {date: '2027-03-01', window: null}, {override: null}]) {
    const result = ramadanSeasonality(input);
    assert.equal(result.visible, false, JSON.stringify(input));
    assert.equal(result.phase, 'unknown', JSON.stringify(input));
    assert.equal(result.source, 'none', JSON.stringify(input));
  }
  assert.equal(ramadanSeasonality({date: '2027-03-01'}).hidesAfter, null);
});

test('seasonality in filter options is reported, recipes are not tagged', () => {
  const result = filterRecipes(recipes, {
    goals: ['quick'],
    seasonality: {date: '2027-03-01', window},
  });
  assert.equal(result.seasonality.visible, true);
  assert.equal(result.matchedCount, 32); // same as quick alone
  assert.equal(filterRecipes(recipes, {}).seasonality, null);
});

test('seasonality rejects malformed dates, windows and overrides', () => {
  throwsCode(() => ramadanSeasonality({date: '2027-02-30', window}),
    'invalid_date');
  throwsCode(() => ramadanSeasonality({date: '01/03/2027', window}),
    'invalid_date');
  throwsCode(() => ramadanSeasonality({date: 20270301, window}),
    'invalid_date');
  throwsCode(() => ramadanSeasonality({date: '2027-03-01',
    window: {startsOn: '2027-03-19', endsOn: '2027-02-18'}}),
  'invalid_seasonality_window');
  throwsCode(() => ramadanSeasonality({date: '2027-03-01',
    window: {startsOn: '2027-02-18'}}), 'invalid_seasonality_window');
  throwsCode(() => ramadanSeasonality({override: 'maybe'}),
    'invalid_seasonality_override');
  throwsCode(() => ramadanSeasonality({hijriYear: 1448}),
    'invalid_seasonality');
});

// --- Malformed input fails closed ----------------------------------------

test('unknown or malformed filter options throw stable codes', () => {
  throwsCode(() => filterRecipes(recipes, {maxMinute: 15}),
    'invalid_filter_options'); // typo must not silently widen
  throwsCode(() => filterRecipes(recipes, {maxMinutes: 0}),
    'invalid_max_minutes');
  throwsCode(() => filterRecipes(recipes, {maxMinutes: NaN}),
    'invalid_max_minutes');
  throwsCode(() => filterRecipes(recipes, {goals: ['cheap']}),
    'invalid_goals');
  throwsCode(() => filterRecipes(recipes, {goals: ['quick', 'quick']}),
    'invalid_goals');
  throwsCode(() => filterRecipes(recipes, {equipmentAvailable: 'stove'}),
    'invalid_equipment_available');
  throwsCode(() => filterRecipes(recipes,
    {fictionalCostPiastersPerServingById: {cheese_cucumber: 10.5}}),
  'invalid_fictional_costs');
  throwsCode(() => filterRecipes(recipes,
    {fictionalCostPiastersPerServingById: {cheese_cucumber: -1}}),
  'invalid_fictional_costs');
  throwsCode(() => filterRecipes(recipes,
    {economicalMaxPiastersPerServing: -5}), 'invalid_economical_cap');
  throwsCode(() => filterRecipes('recipes', {}), 'invalid_recipes');
  throwsCode(() => filterRecipes([byId('fava_tahini'), byId('fava_tahini')]),
    'duplicate_recipe_id');
  throwsCode(() => filterRecipes([{ar: 'من غير معرف'}]), 'invalid_recipe');
});

test('sparse arrays and getters cannot fail a filter open', () => {
  const sparse = [];
  sparse.length = 1;
  throwsCode(() => filterRecipes(sparse, {}), 'invalid_recipes');
  throwsCode(() => filterRecipes(recipes, {equipmentAvailable: sparse}),
    'invalid_equipment_available');
  let reads = 0;
  const sneaky = {...byId('oven_potato_peppers')};
  Object.defineProperty(sneaky, 'equipment', {
    enumerable: true,
    get() { reads += 1; return []; },
  });
  throwsCode(() => filterRecipes([sneaky], {goals: ['no_oven']}),
    'invalid_recipe');
  assert.equal(reads, 0); // accessor rejected without being invoked
});

test('full current 176-recipe filters retain the historical cohort and append exact new matching recipes',()=>{
 const expanded=CATALOG.recipes, additions=expanded.slice(158);
 assert.equal(expanded.length,176);
 assert.equal(additions.length,18);
 const by=(opts,predicate)=>{
  const prior=filterRecipes(recipes,opts).ids;
  assert.deepEqual(filterRecipes(expanded,opts).ids,[...prior,...additions.filter(predicate).map(r=>r.id)]);
 };
 by({},()=>true);
 by({maxMinutes:15},r=>r.cookMinutesEstimate<=15);
 by({goals:['quick']},r=>r.cookMinutesEstimate<=20);
 for(const equipmentAvailable of [[],['stove'],['oven'],['stove','oven','food_thermometer']])
  by({equipmentAvailable},r=>r.equipment.every(e=>equipmentAvailable.includes(e)));
 by({goals:['no_oven']},r=>!r.equipment.includes('oven'));
 assert.deepEqual(filterRecipes(expanded,{goals:['economical']}).ids,[]);
 const full=filterRecipes(expanded,{goals:['light']});
 assert.ok(full.ids.includes('sweet_couscous_milk_raisins'));
 assert.ok(!filterRecipes(expanded,{goals:['filling']}).ids.includes('sweet_couscous_milk_raisins'));
});
