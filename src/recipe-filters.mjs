// Pure recipe filters + light seasonality for Kaffini (round 8, lane L).
//
// Everything here is derived from fields the catalog actually carries, and
// the basis of every chip is stated in its AR/EN label text so the UI can
// show it instead of implying data that does not exist:
//
// - Time: the catalog carries `cookMinutesEstimate` on every recipe, so a
//   max-time filter and the «سريع / Quick» chip use that estimate and say
//   "estimate". A recipe with no usable time value is never guessed into
//   a time filter: it is excluded with reason `time_unknown`.
// - Equipment: `equipment` is a closed token list in the catalog
//   (stove / oven / food_thermometer; fridge exists in fixtures). A recipe
//   passes only when every token it needs is in the caller's available
//   set. A missing equipment field is unknown, not "needs nothing".
// - «اقتصادي / Economical»: catalog prices are null (`priceStatus:
//   'not_provided'`), so this module never ranks recipes by invented
//   prices or by ingredient stereotypes. The chip only works when the
//   caller supplies fictional per-serving costs, and every label that
//   mentions it says the prices are fictional. Without supplied costs
//   the chip reports itself unavailable and matches nothing.
// - «يشبّع / Filling» and «خفيف / Light»: the catalog has no nutrition or
//   calorie data (`nutrition: null`), and none is invented here. Both
//   chips are a transparent planned-quantity heuristic over real fields:
//   `recipeRole` plus the grams/ml of catalog items per planned serving
//   (unit items such as eggs/bread have no catalog mass and are counted
//   separately, never converted), with dry staples (rice, lentils, pasta,
//   flour) tracked apart because their planned dry grams are not
//   comparable to fresh weight. The basis text says exactly this; it is
//   not a satiety guarantee and not a low-calorie claim.
// - Seasonality: Ramadan visibility is decided only from a date and a
//   window the caller supplies. This module never computes or guesses
//   religious dates. After the window ends the seasonal surface hides
//   again unless the caller passes a manual override, and the override
//   wins in both directions. No recipe is tagged seasonal here: the
//   catalog carries no such field, so seasonality gates a surface/chip,
//   it does not filter recipes by an invented tag.
//
// No web/catalog wiring lives here (lane boundary); callers pass recipes
// (full catalog objects are fine — only the fields above are read, each
// exactly once through its descriptor so a getter cannot answer twice)
// and plain options. Unknown option keys are rejected, never ignored: a
// typo'd `maxMinute` must not silently widen the filter. Every rejection
// is a TypeError whose message and `.code` are the same stable code,
// matching src/engine.mjs. Private helpers are rf-prefixed because
// scripts/build-demo.mjs concatenates modules into one scope when a
// future lane wires this in.

export const QUICK_MAX_MINUTES = 20;
export const FILLING_MIN_GRAMS_PER_SERVING = 340;
export const FILLING_MIN_DRY_STAPLE_GRAMS_PER_SERVING = 100;
export const LIGHT_MAX_GRAMS_PER_SERVING = 270;
export const LIGHT_MAX_DRY_STAPLE_GRAMS_PER_SERVING = 20;

// Dry staples whose catalog grams are dry weight. Ingredient ids are the
// catalog's own; anything else simply is not counted as a dry staple.
const rfDryStaples = new Set(['rice', 'lentils', 'red_lentils', 'pasta', 'flour',
  'bulgur', 'freekeh', 'couscous', 'oats', 'vermicelli']);
const rfMaxRecipes = 500; // matches MAX_CATALOG_RECIPES in catalog-adapter
const rfMaxItems = 50; // matches MAX_RECIPE_ITEMS in catalog-adapter

const rfFail = (code) => {
  const error = new TypeError(code);
  error.code = code;
  throw error;
};
const rfIsRecord = (value) =>
  value !== null && typeof value === 'object' && !Array.isArray(value);

// Read one own data field exactly once. Returns {present, value}; an
// accessor or non-enumerable field is malformed, never invoked.
function rfField(record, key, code) {
  const descriptor = Object.getOwnPropertyDescriptor(record, key);
  if (!descriptor) return { present: false, value: undefined };
  if (!('value' in descriptor) || !descriptor.enumerable) rfFail(code);
  return { present: true, value: descriptor.value };
}

// Dense own-data arrays only: a hole must not read as "no equipment".
function rfDense(values, code, max) {
  if (!Array.isArray(values) || values.length > max) rfFail(code);
  const out = new Array(values.length);
  let seen = 0;
  for (const key of Reflect.ownKeys(values)) {
    if (key === 'length') continue;
    if (typeof key !== 'string' || !/^(0|[1-9]\d*)$/.test(key)
      || Number(key) >= values.length) rfFail(code);
    const descriptor = Object.getOwnPropertyDescriptor(values, key);
    if (!descriptor || !('value' in descriptor) || !descriptor.enumerable) {
      rfFail(code);
    }
    out[Number(key)] = descriptor.value;
    seen += 1;
  }
  if (seen !== values.length) rfFail(code);
  return out;
}

// One token form for equipment, same idea as the engine: case, spacing
// and separator spelling cannot make 'Food Thermometer' miss the catalog
// token 'food_thermometer'. Anything else is malformed, not a silent miss.
const rfToken = (value) => value.normalize('NFKD')
  .replace(/[\u0300-\u036f\u00ad\u0640\u064b-\u065f\u0670\u06d6-\u06ed\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufeff]/g, '')
  .trim().toLowerCase().replace(/[\s\-_.]+/g, '_').replace(/^_+|_+$/g, '');

function rfTokenSet(values, code, max = 30) {
  const out = new Set();
  for (const value of rfDense(values, code, max)) {
    if (typeof value !== 'string' || value.length > 64) rfFail(code);
    const token = rfToken(value);
    if (!/^[\p{L}\p{N}]+(_[\p{L}\p{N}]+)*$/u.test(token) || out.has(token)) {
      rfFail(code);
    }
    out.add(token);
  }
  return out;
}

export const EQUIPMENT_LABELS = Object.freeze({
  stove: Object.freeze({ ar: 'بوتاجاز', en: 'Stove' }),
  oven: Object.freeze({ ar: 'فرن', en: 'Oven' }),
  fridge: Object.freeze({ ar: 'تلاجة', en: 'Fridge' }),
  food_thermometer: Object.freeze({ ar: 'ترمومتر أكل', en: 'Food thermometer' }),
});

// Goal chips, in display order. `basisAr`/`basisEn` are part of the chip:
// a caller that shows the chip can show why a recipe is in or out, and
// the economical chip names fictional prices in its own label.
export const GOAL_CHIPS = Object.freeze([
  Object.freeze({
    id: 'economical',
    ar: 'اقتصادي (أسعار افتراضية)',
    en: 'Economical (fictional prices)',
    basisAr: 'بيشتغل بس لما تتوفر أسعار افتراضية للفرد؛ الكتالوج نفسه مفيهوش أسعار، فمن غيرها الاختيار ده مش متاح ومش هنخمّن سعر.',
    basisEn: 'Only works when fictional per-serving costs are supplied; the catalog itself has no prices, so without them this chip is unavailable rather than guessed.',
  }),
  Object.freeze({
    id: 'quick',
    ar: 'سريع',
    en: 'Quick',
    basisAr: 'وقت الطبخ التقديري في الكتالوج ' + QUICK_MAX_MINUTES + ' دقيقة أو أقل.',
    basisEn: 'Catalog cook-time estimate of ' + QUICK_MAX_MINUTES + ' minutes or less.',
  }),
  Object.freeze({
    id: 'no_oven',
    ar: 'من غير فرن',
    en: 'No oven',
    basisAr: 'الوصفة مش محتاجة فرن حسب أدواتها في الكتالوج.',
    basisEn: 'The recipe needs no oven, per its catalog equipment.',
  }),
  Object.freeze({
    id: 'filling',
    ar: 'يشبّع',
    en: 'Filling',
    basisAr: 'طبق رئيسي كميته المخططة للفرد كبيرة (' + FILLING_MIN_GRAMS_PER_SERVING
      + ' جم/مل أو أكتر، أو نشويات جافة ' + FILLING_MIN_DRY_STAPLE_GRAMS_PER_SERVING
      + ' جم أو أكتر). ده تقدير من الكمية المخططة، مش سعرات ولا ضمان شبع.',
    basisEn: 'A main with a large planned quantity per serving (' + FILLING_MIN_GRAMS_PER_SERVING
      + ' g/ml or more, or ' + FILLING_MIN_DRY_STAPLE_GRAMS_PER_SERVING
      + ' g or more of dry staples). A planned-quantity estimate, not calories and not a satiety guarantee.',
  }),
  Object.freeze({
    id: 'light',
    ar: 'خفيف',
    en: 'Light',
    basisAr: 'دورها «خفيف» في الكتالوج، أو كميتها المخططة للفرد صغيرة (' + LIGHT_MAX_GRAMS_PER_SERVING
      + ' جم/مل أو أقل ونشويات جافة ' + LIGHT_MAX_DRY_STAPLE_GRAMS_PER_SERVING
      + ' جم أو أقل). ده تقدير من الكمية المخططة، مش سعرات قليلة.',
    basisEn: 'Catalog role is light, or the planned quantity per serving is small ('
      + LIGHT_MAX_GRAMS_PER_SERVING + ' g/ml or less and dry staples '
      + LIGHT_MAX_DRY_STAPLE_GRAMS_PER_SERVING
      + ' g or less). A planned-quantity estimate, not a low-calorie claim.',
  }),
]);

const rfGoalIds = new Set(GOAL_CHIPS.map((chip) => chip.id));

export const FILTER_DISCLAIMERS = Object.freeze({
  ar: 'الوقت تقديري من الكتالوج. «يشبّع» و«خفيف» تقدير من الكمية المخططة للفرد، مش سعرات ولا قيم غذائية. «اقتصادي» بيقارن أسعار افتراضية بس، والكتالوج مفيهوش أسعار حقيقية.',
  en: 'Times are catalog estimates. Filling and Light are planned-quantity estimates, not calories or nutrition. Economical only compares fictional prices; the catalog has no real prices.',
});

// Snapshot the fields this module reads from one recipe. Missing fields
// stay missing (unknown), they never default into a passing value.
function rfSnapshotRecipe(raw) {
  if (!rfIsRecord(raw)) rfFail('invalid_recipe');
  const id = rfField(raw, 'id', 'invalid_recipe');
  if (!id.present || typeof id.value !== 'string' || id.value.length === 0
    || id.value.length > 64) rfFail('invalid_recipe');
  const equipment = rfField(raw, 'equipment', 'invalid_recipe');
  const minutes = rfField(raw, 'cookMinutesEstimate', 'invalid_recipe');
  const servings = rfField(raw, 'servings', 'invalid_recipe');
  const items = rfField(raw, 'items', 'invalid_recipe');
  const role = rfField(raw, 'recipeRole', 'invalid_recipe');
  return {
    raw,
    id: id.value,
    // null = field absent/unknown; a Set (possibly empty) = stated needs.
    equipment: equipment.present
      ? rfTokenSet(equipment.value, 'invalid_recipe_equipment') : null,
    minutes: minutes.present && Number.isFinite(minutes.value)
      && minutes.value > 0 ? minutes.value : null,
    servings: servings.present && Number.isSafeInteger(servings.value)
      && servings.value >= 1 && servings.value <= 100 ? servings.value : null,
    items: items.present ? rfDense(items.value, 'invalid_recipe_items', rfMaxItems) : null,
    role: role.present && typeof role.value === 'string' ? role.value : null,
  };
}

// Planned quantity per serving from catalog items, or null when servings
// or items are not usable. Grams and millilitres are summed as planned
// input quantity (the catalog policy already says cooked mass/yield is
// not verified); unit items have no catalog mass, so they are counted
// per serving and never converted to grams.
function rfQuantity(recipe) {
  if (recipe.servings === null || recipe.items === null
    || recipe.items.length === 0) return null;
  let gramsMl = 0;
  let dryStapleGrams = 0;
  let unitItems = 0;
  for (const rawItem of recipe.items) {
    if (!rfIsRecord(rawItem)) return null;
    const ingredient = rfField(rawItem, 'ingredient', 'invalid_recipe_items');
    const amount = rfField(rawItem, 'amount', 'invalid_recipe_items');
    const unit = rfField(rawItem, 'unit', 'invalid_recipe_items');
    if (!ingredient.present || typeof ingredient.value !== 'string'
      || !amount.present || !Number.isFinite(amount.value) || amount.value <= 0
      || !unit.present || !['g', 'ml', 'unit'].includes(unit.value)) return null;
    if (unit.value === 'unit') {
      unitItems += amount.value;
    } else {
      gramsMl += amount.value;
      if (unit.value === 'g' && rfDryStaples.has(ingredient.value)) {
        dryStapleGrams += amount.value;
      }
    }
  }
  return {
    servings: recipe.servings,
    gramsMlPerServing: gramsMl / recipe.servings,
    dryStapleGramsPerServing: dryStapleGrams / recipe.servings,
    unitItemsPerServing: unitItems / recipe.servings,
  };
}

export function recipeQuantityPerServing(recipe) {
  return rfQuantity(rfSnapshotRecipe(recipe));
}

// Fictional per-serving costs: plain object or Map of id -> integer
// piasters. Anything else is rejected; a float/negative cost must not
// quietly rank a recipe as economical.
function rfCosts(value) {
  if (value === undefined) return null;
  const out = new Map();
  const entries = value instanceof Map ? [...value.entries()]
    : rfIsRecord(value) ? Object.entries(value) : rfFail('invalid_fictional_costs');
  if (entries.length > rfMaxRecipes) rfFail('invalid_fictional_costs');
  for (const [id, piasters] of entries) {
    if (typeof id !== 'string' || id.length === 0 || id.length > 64
      || !Number.isSafeInteger(piasters) || piasters < 0) {
      rfFail('invalid_fictional_costs');
    }
    out.set(id, piasters === 0 ? 0 : piasters);
  }
  return out;
}

// Economical threshold: the caller's explicit cap when given, otherwise
// the lower median of the supplied fictional costs for the recipes being
// filtered ("at or below the middle fictional cost"). Integer piasters
// throughout, so the threshold itself is always a real supplied cost.
function rfEconomicalThreshold(recipes, costs, cap) {
  if (cap !== null) return cap;
  if (costs === null) return null;
  const supplied = recipes
    .map((recipe) => costs.get(recipe.id))
    .filter((piasters) => piasters !== undefined)
    .sort((a, b) => a - b);
  if (supplied.length === 0) return null;
  return supplied[Math.floor((supplied.length - 1) / 2)];
}

// One goal against one snapshotted recipe. Returns a reason code when it
// does not match, so exclusion is explainable instead of a bare no.
function rfGoalReason(recipe, goalId, context) {
  switch (goalId) {
    case 'economical': {
      const cost = context.costs === null ? undefined : context.costs.get(recipe.id);
      if (cost === undefined || context.economicalThreshold === null) {
        return 'fictional_price_unavailable';
      }
      return cost <= context.economicalThreshold ? null : 'above_economical_threshold';
    }
    case 'quick':
      if (recipe.minutes === null) return 'time_unknown';
      return recipe.minutes <= QUICK_MAX_MINUTES ? null : 'not_quick';
    case 'no_oven':
      if (recipe.equipment === null) return 'equipment_unknown';
      return recipe.equipment.has('oven') ? 'needs_oven' : null;
    case 'filling': {
      const quantity = rfQuantity(recipe);
      if (quantity === null) return 'quantity_unknown';
      const filling = recipe.role === 'main'
        && (quantity.gramsMlPerServing >= FILLING_MIN_GRAMS_PER_SERVING
          || quantity.dryStapleGramsPerServing
            >= FILLING_MIN_DRY_STAPLE_GRAMS_PER_SERVING);
      return filling ? null : 'not_filling';
    }
    case 'light': {
      if (recipe.role === 'light') return null;
      const quantity = rfQuantity(recipe);
      if (quantity === null) return 'quantity_unknown';
      const light = quantity.gramsMlPerServing <= LIGHT_MAX_GRAMS_PER_SERVING
        && quantity.dryStapleGramsPerServing
          <= LIGHT_MAX_DRY_STAPLE_GRAMS_PER_SERVING;
      return light ? null : 'not_light';
    }
    default:
      return rfFail('invalid_goal');
  }
}

const rfOptionFields = new Set([
  'maxMinutes',
  'equipmentAvailable',
  'goals',
  'fictionalCostPiastersPerServingById',
  'economicalMaxPiastersPerServing',
  'seasonality',
]);

function rfOptions(rawOptions) {
  const options = rawOptions === undefined ? {} : rawOptions;
  if (!rfIsRecord(options)) rfFail('invalid_filter_options');
  for (const key of Reflect.ownKeys(options)) {
    if (typeof key !== 'string' || !rfOptionFields.has(key)) {
      rfFail('invalid_filter_options');
    }
  }
  const read = (key) => rfField(options, key, 'invalid_filter_options');

  const maxMinutes = read('maxMinutes');
  if (maxMinutes.present && (!Number.isFinite(maxMinutes.value)
    || maxMinutes.value <= 0 || maxMinutes.value > 24 * 60)) {
    rfFail('invalid_max_minutes');
  }
  const equipment = read('equipmentAvailable');
  const goals = read('goals');
  let goalList = [];
  if (goals.present) {
    goalList = rfDense(goals.value, 'invalid_goals', GOAL_CHIPS.length);
    const seen = new Set();
    for (const goal of goalList) {
      if (typeof goal !== 'string' || !rfGoalIds.has(goal) || seen.has(goal)) {
        rfFail('invalid_goals');
      }
      seen.add(goal);
    }
  }
  const cap = read('economicalMaxPiastersPerServing');
  if (cap.present && (!Number.isSafeInteger(cap.value) || cap.value < 0)) {
    rfFail('invalid_economical_cap');
  }
  const seasonality = read('seasonality');
  return {
    maxMinutes: maxMinutes.present ? maxMinutes.value : null,
    // null = no equipment constraint stated; a Set (possibly empty) =
    // exactly these tools are available, so [] keeps only no-equipment
    // recipes. The two must never collapse into each other.
    equipmentAvailable: equipment.present
      ? rfTokenSet(equipment.value, 'invalid_equipment_available') : null,
    goals: goalList,
    costs: rfCosts(read('fictionalCostPiastersPerServingById').value),
    economicalCap: cap.present ? (cap.value === 0 ? 0 : cap.value) : null,
    seasonality: seasonality.present ? ramadanSeasonality(seasonality.value) : null,
  };
}

function rfSnapshots(recipes) {
  const list = rfDense(recipes, 'invalid_recipes', rfMaxRecipes);
  const seen = new Set();
  return list.map((raw) => {
    const recipe = rfSnapshotRecipe(raw);
    if (seen.has(recipe.id)) rfFail('duplicate_recipe_id');
    seen.add(recipe.id);
    return recipe;
  });
}

// Per-chip availability over a recipe list, standalone (other filters do
// not shrink the counts). `available:false` is how a UI knows to disable
// a chip honestly — e.g. economical with no fictional costs supplied, or
// quick when no recipe carries time data — instead of showing an empty
// result that looks like "nothing is quick".
function rfChipAvailability(recipes, context) {
  return GOAL_CHIPS.map((chip) => {
    let count = 0;
    let unknown = 0;
    for (const recipe of recipes) {
      const reason = rfGoalReason(recipe, chip.id, context);
      if (reason === null) count += 1;
      else if (reason.endsWith('_unknown')
        || reason === 'fictional_price_unavailable') unknown += 1;
    }
    const unavailableReason = chip.id === 'economical'
      && context.economicalThreshold === null
      ? 'fictional_price_unavailable'
      : recipes.length > 0 && unknown === recipes.length
        ? (chip.id === 'quick' ? 'time_unknown'
          : chip.id === 'no_oven' ? 'equipment_unknown' : 'quantity_unknown')
        : null;
    return {
      id: chip.id,
      ar: chip.ar,
      en: chip.en,
      basisAr: chip.basisAr,
      basisEn: chip.basisEn,
      available: unavailableReason === null,
      unavailableReason,
      count,
      unknownCount: unknown,
    };
  });
}

export function goalChipAvailability(recipes, rawOptions) {
  const snapshots = rfSnapshots(recipes);
  const options = rfOptions(rawOptions);
  const context = {
    costs: options.costs,
    economicalThreshold: rfEconomicalThreshold(
      snapshots, options.costs, options.economicalCap),
  };
  return rfChipAvailability(snapshots, context);
}

// Filter recipes by max estimated minutes, available equipment and goal
// chips (goals combine with AND). Input order is preserved and matched
// recipes are the caller's own objects, unmutated. Every excluded recipe
// carries all of its reason codes in a fixed order (time, equipment,
// then goals in chip order), so the result is deterministic and a UI can
// explain an empty list. Seasonality, when supplied, is reported in the
// result for the caller's surface; it never filters recipes, because the
// catalog has no seasonal tag to filter by.
export function filterRecipes(recipes, rawOptions) {
  const snapshots = rfSnapshots(recipes);
  const options = rfOptions(rawOptions);
  const context = {
    costs: options.costs,
    economicalThreshold: rfEconomicalThreshold(
      snapshots, options.costs, options.economicalCap),
  };
  const matched = [];
  const excluded = [];
  for (const recipe of snapshots) {
    const reasons = [];
    if (options.maxMinutes !== null) {
      if (recipe.minutes === null) reasons.push('time_unknown');
      else if (recipe.minutes > options.maxMinutes) reasons.push('over_max_minutes');
    }
    if (options.equipmentAvailable !== null) {
      if (recipe.equipment === null) reasons.push('equipment_unknown');
      else if ([...recipe.equipment]
        .some((token) => !options.equipmentAvailable.has(token))) {
        reasons.push('equipment_unavailable');
      }
    }
    for (const chip of GOAL_CHIPS) {
      if (!options.goals.includes(chip.id)) continue;
      const reason = rfGoalReason(recipe, chip.id, context);
      if (reason !== null) reasons.push(reason);
    }
    if (reasons.length === 0) matched.push(recipe.raw);
    else excluded.push({ id: recipe.id, reasons });
  }
  const withTime = snapshots.filter((recipe) => recipe.minutes !== null).length;
  return {
    recipes: matched,
    ids: matched.map((recipe) => rfField(recipe, 'id', 'invalid_recipe').value),
    total: snapshots.length,
    matchedCount: matched.length,
    excluded,
    activeFilters: {
      maxMinutes: options.maxMinutes,
      equipmentAvailable: options.equipmentAvailable === null
        ? null : [...options.equipmentAvailable].sort(),
      goals: [...options.goals],
      economicalMaxPiastersPerServing: context.economicalThreshold,
      fictionalPrices: options.costs !== null,
    },
    timeData: {
      withTime,
      withoutTime: snapshots.length - withTime,
      // A max-time filter is only meaningful when the catalog carries
      // time data; callers can hide the control when this is false.
      maxTimeFilterAvailable: withTime > 0,
    },
    chips: rfChipAvailability(snapshots, context),
    seasonality: options.seasonality,
    disclaimers: FILTER_DISCLAIMERS,
  };
}

// --- Light seasonality -------------------------------------------------
//
// `date`, `window.startsOn` and `window.endsOn` are caller-supplied
// YYYY-MM-DD calendar dates, compared as strings after real-calendar
// validation (no timezone, no Hijri conversion, no guessed Ramadan
// dates anywhere in this module). The window is inclusive at both ends;
// a caller that wants a lead-in includes it in the window they supply.
// After `endsOn` the surface hides. `override` (true/false, or
// 'on'/'off') is the manual switch and wins over the window in both
// directions; null/absent means "follow the window".

const rfSeasonalityFields = new Set(['date', 'window', 'override']);
const rfWindowFields = new Set(['startsOn', 'endsOn']);

function rfIsoDate(value, code) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) rfFail(code);
  const parsed = Date.parse(value + 'T00:00:00Z');
  if (!Number.isFinite(parsed)
    || new Date(parsed).toISOString().slice(0, 10) !== value) rfFail(code);
  return value;
}

export function ramadanSeasonality(rawInput) {
  const input = rawInput === undefined ? {} : rawInput;
  if (!rfIsRecord(input)) rfFail('invalid_seasonality');
  for (const key of Reflect.ownKeys(input)) {
    if (typeof key !== 'string' || !rfSeasonalityFields.has(key)) {
      rfFail('invalid_seasonality');
    }
  }
  const read = (key) => rfField(input, key, 'invalid_seasonality');
  const dateField = read('date');
  const date = dateField.present ? rfIsoDate(dateField.value, 'invalid_date') : null;

  const windowField = read('window');
  let window = null;
  if (windowField.present && windowField.value !== null) {
    if (!rfIsRecord(windowField.value)) rfFail('invalid_seasonality_window');
    for (const key of Reflect.ownKeys(windowField.value)) {
      if (typeof key !== 'string' || !rfWindowFields.has(key)) {
        rfFail('invalid_seasonality_window');
      }
    }
    const startsOn = rfField(windowField.value, 'startsOn', 'invalid_seasonality_window');
    const endsOn = rfField(windowField.value, 'endsOn', 'invalid_seasonality_window');
    if (!startsOn.present || !endsOn.present) rfFail('invalid_seasonality_window');
    window = {
      startsOn: rfIsoDate(startsOn.value, 'invalid_seasonality_window'),
      endsOn: rfIsoDate(endsOn.value, 'invalid_seasonality_window'),
    };
    if (window.endsOn < window.startsOn) rfFail('invalid_seasonality_window');
  }

  const overrideField = read('override');
  let override = null;
  if (overrideField.present && overrideField.value !== null) {
    if (overrideField.value === true || overrideField.value === 'on') override = true;
    else if (overrideField.value === false || overrideField.value === 'off') override = false;
    else rfFail('invalid_seasonality_override');
  }

  // Phase is only knowable when both a date and a window were supplied;
  // without either, nothing is guessed.
  const phase = date === null || window === null ? 'unknown'
    : date < window.startsOn ? 'before'
      : date > window.endsOn ? 'after' : 'during';
  const visible = override !== null ? override : phase === 'during';
  return {
    visible,
    // `active` is the same decision named for chip/surface callers.
    active: visible,
    phase,
    source: override !== null ? 'override' : window !== null && date !== null ? 'window' : 'none',
    override,
    date,
    window,
    hidesAfter: window === null ? null : window.endsOn,
    labels: Object.freeze({
      ar: 'رمضان',
      en: 'Ramadan',
      basisAr: 'بيظهر في الفترة اللي بتتحدد من برّه وبيختفي بعد ما تخلص، إلا لو اتشغّل يدوي. التطبيق مش بيخمّن تواريخ دينية.',
      basisEn: 'Shown during the caller-supplied window and hidden after it ends, unless switched on manually. The app never guesses religious dates.',
    }),
  };
}
