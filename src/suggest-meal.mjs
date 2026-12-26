// Pure «اقترحلي» (suggest-me-a-meal) helper: one seeded, deterministic meal
// suggestion from caller-supplied candidates, or an honest empty result.
//
// Original Kaffini behaviour only: no copied content, feeds, accounts, ads,
// restaurants or ordering. The module never invents a price. Candidates are
// generic records in the existing catalog/engine shape (id, ar, en, meals,
// equipment, servings, items, knownAllergens,
// unknownAllergenIngredientIds, recipeRole, containsFava, plus the catalog's
// descriptive fields, which are ignored) with one added field:
// `totalPiasters`, the fictional cost of ONE batch of `servings`. A catalog
// recipe passed without `totalPiasters` is unpriced and is excluded with
// reason 'unpriced' — its catalog `price: null` is never read as a price.
// When `servings` is omitted the batch is taken to already cover `people`.
// The effective cost is ceil(people / servings) batches and a suggestion is
// NEVER over `budgetPiasters`, not even by one piaster.
//
// Allergy handling fails closed, mirroring src/engine.mjs and
// src/catalog-adapter.mjs: with any declared allergy, a candidate whose
// allergen data is unknown (unknownAllergenIngredientIds, an ingredient with
// allergens: null, an item missing from the supplied `ingredients`, or no
// allergen/ingredient declaration at all) is excluded, never assumed safe.
// Declared dislikes likewise exclude a candidate with no known ingredient
// list. Equipment is the one engine-style default: omitted means none
// required. A 'light' recipeRole is not a full meal and is excluded, as in
// the catalog adapter. Money is integer piasters (1 EGP = 100 piasters),
// people 1..12 and budgets capped like the engine.
//
// Determinism: eligible candidates are sorted by id (code points, never
// localeCompare) and one is picked by a seeded integer hash of
// (seed, roll, eligible ids), so input order never changes the pick and the
// same inputs always suggest the same meal. «غيّر» / re-roll is
// rerollMealSuggestion(input, previousResult): roll + 1 with the previous
// recipe excluded, so a change never repeats the meal just shown while any
// other eligible meal exists; if none exists the result is an honest empty
// ('no_other_option'), never the same meal again and never an over-budget
// or allergen-unsafe substitute.
//
// Every result carries the fictional-price disclaimer and a one-line AR/EN
// reason, including the empty result. Invalid input throws a TypeError whose
// message and .code are the same stable machine-readable code, matching the
// engine's rejection contract; unknown fields are malformed, never silently
// ignored (a typo'd `allergy:` field must not drop declared allergies).
// Top-level helper names are sm-prefixed because scripts/build-demo.mjs
// concatenates modules into one scope. No web wiring here: the coordinator
// imports suggestMeal / rerollMealSuggestion and renders the result.

export const SUGGEST_MEAL_ERRORS = Object.freeze([
  'invalid_suggest_input',
  'invalid_seed',
  'invalid_roll',
  'invalid_budget',
  'invalid_people',
  'invalid_meal',
  'invalid_allergies',
  'invalid_dislikes',
  'invalid_equipment',
  'invalid_exclude_recipe_ids',
  'invalid_candidates',
  'duplicate_candidate_id',
  'invalid_candidate',
  'invalid_candidate_total',
  'invalid_ingredients',
  'duplicate_ingredient_id',
  'invalid_ingredient_allergens',
  'invalid_previous_suggestion',
]);

const smMaxPiasters = 100_000_000; // same money cap as the engine
const smMaxCandidates = 500; // same bound as the catalog adapter
const smMaxIngredients = 500;
const smMaxItems = 50;
const smMaxRoll = 1_000_000;
const smMeals = ['breakfast', 'lunch', 'dinner'];
const smIdPattern = /^[a-z][a-z0-9_-]{0,39}$/;
const smUnsafeText = /[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufeff]/;
const smInputFields = new Set(['seed', 'roll', 'budgetPiasters', 'people', 'meal',
  'allergies', 'dislikes', 'excludedIngredientIds', 'equipment',
  'excludeRecipeIds', 'previousRecipeId', 'candidates', 'ingredients']);
// Catalog descriptive fields are accepted and ignored, so a coordinator can
// pass a catalog recipe plus totalPiasters without stripping it first.
const smCandidateFields = new Set(['id', 'ar', 'en', 'meals', 'equipment',
  'servings', 'items', 'ingredientIds', 'knownAllergens', 'allergens',
  'unknownAllergenIngredientIds', 'recipeRole', 'containsFava',
  'totalPiasters', 'cookMinutesEstimate', 'waterMl', 'steps',
  'checkActualLabels', 'crossContactUnknown', 'nutrition',
  'nutritionStatus', 'price', 'priceStatus', 'leftoverDays',
  'leftoverPolicy', 'provenance']);
const smIngredientFields = new Set(['id', 'ar', 'en', 'unit', 'allergens',
  'state', 'packageLabelRequired']);
const smItemFields = new Set(['ingredient', 'amount', 'unit']);
// Fixed exclusion-reason priority, never input order: safety and identity
// reasons outrank price, so reversing a candidate list cannot flip the
// reported primary reason.
const smReasonPriority = ['excluded_recipe', 'light_not_full_meal',
  'meal_mismatch', 'meal_unknown', 'allergen', 'unknown_allergen',
  'disliked_ingredient', 'unknown_ingredients', 'missing_equipment',
  'unpriced', 'over_budget'];

const smFail = (code) => {
  const error = new TypeError(code);
  error.code = code;
  throw error;
};
const smIsRecord = (value) => {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === null || Object.getPrototypeOf(prototype) === null;
};
// Plain-data snapshot read exactly once through descriptors, as in the
// engine: inherited/polluted-prototype values never supply a field and
// accessors are rejected without invoking them.
function smSnapshot(value, fields, code) {
  if (!smIsRecord(value)) smFail(code);
  const out = Object.create(null);
  for (const key of Reflect.ownKeys(value)) {
    if (typeof key !== 'string' || !fields.has(key)) smFail(code);
    const descriptor = Object.getOwnPropertyDescriptor(value, key);
    if (!descriptor || !('value' in descriptor) || !descriptor.enumerable) smFail(code);
    out[key] = descriptor.value;
  }
  return out;
}
// Dense own-data arrays only: holes, accessor elements and extra own keys
// are malformed, never a list that silently reads shorter.
function smDense(values, code, max) {
  if (!Array.isArray(values) || values.length > max) smFail(code);
  const out = new Array(values.length);
  let seen = 0;
  for (const key of Reflect.ownKeys(values)) {
    if (key === 'length') continue;
    if (typeof key !== 'string' || !/^(0|[1-9]\d*)$/.test(key) || Number(key) >= values.length) smFail(code);
    const descriptor = Object.getOwnPropertyDescriptor(values, key);
    if (!descriptor || !('value' in descriptor) || !descriptor.enumerable) smFail(code);
    out[Number(key)] = descriptor.value;
    seen++;
  }
  if (seen !== values.length) smFail(code);
  return out;
}
// Same token form as the engine/catalog adapter, so a declaration cannot
// miss its match through case, fullwidth letters, combining marks, Arabic
// tashkeel/tatweel, zero-width/bidi characters, or separator spelling.
const smToken = (value) => value.normalize('NFKD')
  .replace(/[\u0300-\u036f\u00ad\u0640\u064b-\u065f\u0670\u06d6-\u06ed\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufeff]/g, '')
  .trim().toLowerCase().replace(/[\s\-_.]+/g, '_').replace(/^_+|_+$/g, '');
const smCompare = (a, b) => {
  const x = [...a], y = [...b];
  for (let i = 0; i < Math.min(x.length, y.length); i++) {
    const d = x[i].codePointAt(0) - y[i].codePointAt(0);
    if (d) return d;
  }
  return x.length - y.length;
};
const smSafeInt = (n, code, min, max) => {
  if (!Number.isSafeInteger(n) || n < min || n > max) smFail(code);
  return n === 0 ? 0 : n;
};
const smOpt = (value, fallback) => (value === undefined ? fallback : value);
// Token list -> Set. Duplicates after normalization are one declaration
// (a UI checkbox list cannot double-declare an allergy), but a token with
// other punctuation is malformed, never a declaration matching nothing.
function smTokenSet(values, code, max = 100) {
  const out = new Set();
  for (const x of smDense(values, code, max)) {
    if (typeof x !== 'string' || x.length > 64) smFail(code);
    const t = smToken(x);
    if (!/^[\p{L}\p{N}]+(_[\p{L}\p{N}]+)*$/u.test(t)) smFail(code);
    out.add(t);
  }
  return out;
}
function smIdList(values, code, max) {
  const out = [];
  for (const x of smDense(values, code, max)) {
    if (typeof x !== 'string' || !smIdPattern.test(x)) smFail(code);
    if (!out.includes(x)) out.push(x);
  }
  return out;
}
const smIsName = (v) => typeof v === 'string' && v.length > 0 && v.length <= 120
  && v.trim() === v && !smUnsafeText.test(v);
// Integer-exact EGP formatting, as in the other pure helpers.
const smMoney = (piasters) => {
  const cents = piasters % 100;
  return (piasters - cents) / 100 + '.' + String(cents).padStart(2, '0');
};
const smPeopleAr = (people) => (people === 1 ? 'فرد واحد'
  : people === 2 ? 'فردين'
    : people <= 10 ? people + ' أفراد' : people + ' فردًا');
const smDisclaimer = Object.freeze({
  ar: 'الأسعار خيالية للتجربة، مش أسعار سوق حقيقية. بيانات الحساسية حسب المتاح ومش ضمان سلامة؛ راجع ملصقات المكونات الحقيقية.',
  en: 'Prices are fictional for this lab, not real market prices. Allergen data is as available and not a safety guarantee; check real ingredient labels.',
});

// Seeded pick: FNV-1a over the canonical seed, roll and eligible ids, with
// a murmur-style finalizer. Math.imul keeps it identical on every engine.
// Not cryptographic; it only has to be stable and well spread.
function smPickIndex(seed, roll, ids) {
  const text = (typeof seed === 'number' ? 'n:' + seed : 's:' + seed)
    + '\u0000' + roll + '\u0000' + ids.join('\u0000');
  let hash = 0x811c9dc5;
  for (const ch of text) {
    const cp = ch.codePointAt(0);
    hash = Math.imul(hash ^ (cp & 0xff), 0x01000193);
    hash = Math.imul(hash ^ ((cp >> 8) & 0xff), 0x01000193);
    hash = Math.imul(hash ^ ((cp >> 16) & 0xff), 0x01000193);
  }
  hash ^= hash >>> 16;
  hash = Math.imul(hash, 0x85ebca6b);
  hash ^= hash >>> 13;
  hash = Math.imul(hash, 0xc2b2ae35);
  hash ^= hash >>> 16;
  return Math.floor(((hash >>> 0) / 4294967296) * ids.length);
}

function smSuggestImpl(rawInput) {
  const input = smSnapshot(rawInput, smInputFields, 'invalid_suggest_input');
  const seed = smOpt(input.seed, 'kaffini-suggest');
  if (!((typeof seed === 'string' && seed.length >= 1 && seed.length <= 128 && !smUnsafeText.test(seed))
    || Number.isSafeInteger(seed))) smFail('invalid_seed');
  const roll = smSafeInt(smOpt(input.roll, 0), 'invalid_roll', 0, smMaxRoll);
  const budgetPiasters = smSafeInt(input.budgetPiasters, 'invalid_budget', 0, smMaxPiasters);
  const people = smSafeInt(input.people, 'invalid_people', 1, 12);
  const meal = smOpt(input.meal, null);
  if (meal !== null && !smMeals.includes(meal)) smFail('invalid_meal');
  const allergies = smTokenSet(smOpt(input.allergies, []), 'invalid_allergies');
  const dislikes = smTokenSet(smOpt(input.dislikes, []), 'invalid_dislikes');
  for (const t of smTokenSet(smOpt(input.excludedIngredientIds, []), 'invalid_dislikes')) dislikes.add(t);
  const equipment = smTokenSet(smOpt(input.equipment, []), 'invalid_equipment');
  const excludeIds = new Set(smIdList(smOpt(input.excludeRecipeIds, []),
    'invalid_exclude_recipe_ids', smMaxCandidates));
  if (input.previousRecipeId !== undefined) {
    if (typeof input.previousRecipeId !== 'string' || !smIdPattern.test(input.previousRecipeId)) {
      smFail('invalid_exclude_recipe_ids');
    }
    excludeIds.add(input.previousRecipeId);
  }
  // Ingredient allergen declarations, engine/catalog shape. allergens must
  // be present as null (unknown) or a list; omitted is malformed, never
  // silently "known, none".
  const ingredientAllergens = new Map();
  for (const raw of smDense(smOpt(input.ingredients, []), 'invalid_ingredients', smMaxIngredients)) {
    const ingredient = smSnapshot(raw, smIngredientFields, 'invalid_ingredients');
    if (typeof ingredient.id !== 'string' || !smIdPattern.test(ingredient.id)) smFail('invalid_ingredients');
    if (ingredientAllergens.has(ingredient.id)) smFail('duplicate_ingredient_id');
    ingredientAllergens.set(ingredient.id, ingredient.allergens === null
      ? null
      : smTokenSet(ingredient.allergens, 'invalid_ingredient_allergens'));
  }
  const candidates = smDense(input.candidates, 'invalid_candidates', smMaxCandidates);
  const seenIds = new Set();
  const eligible = [];
  const excluded = [];
  for (const raw of candidates) {
    const c = smSnapshot(raw, smCandidateFields, 'invalid_candidate');
    if (typeof c.id !== 'string' || !smIdPattern.test(c.id)) smFail('invalid_candidate');
    if (seenIds.has(c.id)) smFail('duplicate_candidate_id');
    seenIds.add(c.id);
    if (!smIsName(c.ar) || !smIsName(c.en)) smFail('invalid_candidate');
    if (c.recipeRole !== undefined && c.recipeRole !== 'main' && c.recipeRole !== 'light') smFail('invalid_candidate');
    if (c.containsFava !== undefined && typeof c.containsFava !== 'boolean') smFail('invalid_candidate');
    const servings = smSafeInt(smOpt(c.servings, people), 'invalid_candidate', 1, 12);
    let meals = null;
    if (c.meals !== undefined) {
      meals = smIdList(c.meals, 'invalid_candidate', 3);
      if (meals.some((m) => !smMeals.includes(m))) smFail('invalid_candidate');
    }
    const requiredEquipment = [...smTokenSet(smOpt(c.equipment, []), 'invalid_candidate')].sort(smCompare);
    // Known ingredient ids from either shape; null when neither is declared.
    let ingredientIds = null;
    if (c.items !== undefined || c.ingredientIds !== undefined) {
      ingredientIds = [];
      for (const rawItem of smDense(smOpt(c.items, []), 'invalid_candidate', smMaxItems)) {
        const item = smSnapshot(rawItem, smItemFields, 'invalid_candidate');
        if (typeof item.ingredient !== 'string' || !smIdPattern.test(item.ingredient)) smFail('invalid_candidate');
        if (!ingredientIds.includes(item.ingredient)) ingredientIds.push(item.ingredient);
      }
      for (const id of smIdList(smOpt(c.ingredientIds, []), 'invalid_candidate', smMaxItems)) {
        if (!ingredientIds.includes(id)) ingredientIds.push(id);
      }
    }
    const hasDeclaration = c.knownAllergens !== undefined || c.allergens !== undefined;
    const declaredAllergens = new Set();
    if (c.knownAllergens !== undefined) {
      for (const t of smTokenSet(c.knownAllergens, 'invalid_candidate')) declaredAllergens.add(t);
    }
    if (c.allergens !== undefined) {
      for (const t of smTokenSet(c.allergens, 'invalid_candidate')) declaredAllergens.add(t);
    }
    if (c.containsFava === true) declaredAllergens.add('fava');
    const unknownIds = c.unknownAllergenIngredientIds === undefined
      ? [] : smIdList(c.unknownAllergenIngredientIds, 'invalid_candidate', smMaxItems);
    let unknownAllergen = unknownIds.length > 0;
    if (ingredientIds !== null) {
      for (const id of ingredientIds) {
        if (!ingredientAllergens.has(id)) {
          // An item with no supplied declaration is unknown data, unless
          // the candidate itself declares its allergens (catalog shape).
          if (!hasDeclaration) unknownAllergen = true;
        } else if (ingredientAllergens.get(id) === null) unknownAllergen = true;
        else for (const t of ingredientAllergens.get(id)) declaredAllergens.add(t);
      }
    }
    let batchPiasters = null;
    if (c.totalPiasters !== undefined && c.totalPiasters !== null) {
      batchPiasters = smSafeInt(c.totalPiasters, 'invalid_candidate_total', 0, smMaxPiasters);
    }
    const batches = Math.ceil(people / servings);
    const totalPiasters = batchPiasters === null ? null : batches * batchPiasters;

    const reasons = [];
    if (excludeIds.has(c.id)) reasons.push('excluded_recipe');
    if (c.recipeRole === 'light') reasons.push('light_not_full_meal');
    if (meal !== null) {
      if (meals === null) reasons.push('meal_unknown');
      else if (!meals.includes(meal)) reasons.push('meal_mismatch');
    }
    if (allergies.size) {
      if ([...declaredAllergens].some((t) => allergies.has(t))) reasons.push('allergen');
      else if (unknownAllergen || (!hasDeclaration && ingredientIds === null)) reasons.push('unknown_allergen');
    }
    if (dislikes.size) {
      if (ingredientIds === null) reasons.push('unknown_ingredients');
      else if (ingredientIds.some((id) => dislikes.has(smToken(id)))) reasons.push('disliked_ingredient');
    }
    const missingEquipment = requiredEquipment.filter((t) => !equipment.has(t));
    if (missingEquipment.length) reasons.push('missing_equipment');
    if (totalPiasters === null) reasons.push('unpriced');
    else if (totalPiasters > budgetPiasters) reasons.push('over_budget');

    if (reasons.length) {
      reasons.sort((a, b) => smReasonPriority.indexOf(a) - smReasonPriority.indexOf(b));
      excluded.push({ recipeId: c.id, reason: reasons[0], reasons, missingEquipment });
    } else {
      eligible.push({
        recipeId: c.id, ar: c.ar, en: c.en, meals, servings, batches,
        batchPiasters, totalPiasters, equipment: requiredEquipment, ingredientIds,
      });
    }
  }
  eligible.sort((a, b) => smCompare(a.recipeId, b.recipeId));
  excluded.sort((a, b) => smCompare(a.recipeId, b.recipeId));
  const base = {
    fictionalPrices: true, syntheticOnly: true, seed, roll, nextRoll: roll + 1,
    people, budgetPiasters, meal, candidateCount: candidates.length,
    eligibleCount: eligible.length, excluded, disclaimer: { ...smDisclaimer },
  };
  if (!eligible.length) {
    const onlyReason = (reason) => excluded.some((x) => x.reasons.length === 1 && x.reasons[0] === reason);
    const anyReason = (reason) => excluded.some((x) => x.reasons.includes(reason));
    const guidance = [];
    let reason;
    if (!candidates.length) {
      guidance.push('no_candidates');
      reason = {
        ar: 'مفيش وصفات متاحة للاقتراح أصلًا، فمش هنخترع وصفة من عندنا.',
        en: 'There are no recipes available to suggest, so we will not invent one.',
      };
    } else if (onlyReason('excluded_recipe')) {
      guidance.push('no_other_option');
      reason = {
        ar: 'مفيش بديل تاني بنفس الشروط غير اللي شفته، ومش هنكرره عليك.',
        en: 'No other option fits the same conditions besides the one you already saw, and we will not repeat it.',
      };
    } else {
      reason = {
        ar: 'مفيش وصفة تناسب ميزانيتك وشروطك دلوقتي، ومش هنقترح حاجة فوق الميزانية أو ضد حساسياتك.',
        en: 'No recipe fits your budget and conditions right now; we will not suggest anything over budget or against your declared allergies.',
      };
    }
    if (onlyReason('over_budget')) guidance.push('increase_budget');
    if (onlyReason('missing_equipment')) guidance.push('change_equipment');
    if (onlyReason('meal_mismatch') || onlyReason('meal_unknown')) guidance.push('change_meal');
    if (onlyReason('disliked_ingredient') || onlyReason('unknown_ingredients')) guidance.push('review_exclusions');
    if (anyReason('unpriced')) guidance.push('unpriced_candidates');
    if (anyReason('allergen') || anyReason('unknown_allergen')) guidance.push('never_relax_allergy');
    return { ...base, status: 'no_suggestion', suggestion: null, reason, guidance };
  }
  const pick = eligible[smPickIndex(seed, roll, eligible.map((x) => x.recipeId))];
  const remainingPiasters = budgetPiasters - pick.totalPiasters;
  const perPersonRemainder = pick.totalPiasters % people;
  const perPersonPiasters = (pick.totalPiasters - perPersonRemainder) / people
    + (perPersonRemainder !== 0 && perPersonRemainder >= people - perPersonRemainder ? 1 : 0);
  const allergyNoteAr = allergies.size ? '، ومن غير الحساسيات اللي أعلنتها حسب البيانات المتاحة' : '';
  const allergyNoteEn = allergies.size ? ', with none of your declared allergens in the available data' : '';
  const equipmentNoteAr = pick.equipment.length ? '، وبالمعدات المتاحة عندك' : '';
  const equipmentNoteEn = pick.equipment.length ? ', using equipment you have' : '';
  const reason = {
    ar: pick.ar + ': يكفي ' + smPeopleAr(people) + '، وبتكلفة خيالية '
      + smMoney(pick.totalPiasters) + ' جنيه ضمن ميزانيتك ' + smMoney(budgetPiasters)
      + ' جنيه' + allergyNoteAr + equipmentNoteAr + '.',
    en: pick.en + ': serves ' + people + (people === 1 ? ' person' : ' people')
      + ' for a fictional ' + smMoney(pick.totalPiasters) + ' EGP within your '
      + smMoney(budgetPiasters) + ' EGP budget' + allergyNoteEn + equipmentNoteEn + '.',
  };
  return {
    ...base,
    status: 'suggested',
    suggestion: {
      recipeId: pick.recipeId, ar: pick.ar, en: pick.en, meal, meals: pick.meals,
      servings: pick.servings, batches: pick.batches, people,
      batchPiasters: pick.batchPiasters, totalPiasters: pick.totalPiasters,
      budgetPiasters, remainingPiasters, perPersonPiasters,
      perPersonExact: perPersonRemainder === 0,
      equipment: pick.equipment, ingredientIds: pick.ingredientIds,
      reason, fictional: true,
    },
    reason,
    guidance: [],
  };
}

export function suggestMeal(input) {
  // A throwing proxy trap is malformed input with one stable code, never a
  // caller-visible arbitrary exception; our own stable codes pass through.
  try {
    return smSuggestImpl(input);
  } catch (error) {
    if (error && error.code === error.message && /^[a-z][a-z0-9_]*$/.test(error.code)) throw error;
    smFail('invalid_suggest_input');
  }
}

// «غيّر» / change: same input, next roll, previous recipe excluded. The
// previous argument is the prior result object (or a bare recipe id), so a
// coordinator keeps no extra state beyond what suggestMeal returned.
// Exclusions accumulate across a chain of re-rolls (the prior result's own
// excluded_recipe entries are carried forward), so «غيّر» cycles through
// distinct meals and ends in an honest 'no_other_option' instead of
// bouncing between two meals forever.
export function rerollMealSuggestion(input, previous) {
  try {
    const snap = smSnapshot(input, smInputFields, 'invalid_suggest_input');
    let previousId = null;
    let previousRoll = null;
    const carriedExclusions = [];
    if (typeof previous === 'string') {
      if (!smIdPattern.test(previous)) smFail('invalid_previous_suggestion');
      previousId = previous;
    } else if (smIsRecord(previous)) {
      const read = (record, key) => {
        const descriptor = Object.getOwnPropertyDescriptor(record, key);
        if (!descriptor) return undefined;
        if (!('value' in descriptor) || !descriptor.enumerable) smFail('invalid_previous_suggestion');
        return descriptor.value;
      };
      const suggestion = read(previous, 'suggestion');
      const recipeId = read(previous, 'recipeId');
      const rollValue = read(previous, 'roll');
      if (rollValue !== undefined) previousRoll = smSafeInt(rollValue, 'invalid_previous_suggestion', 0, smMaxRoll);
      if (suggestion !== undefined && suggestion !== null) {
        if (!smIsRecord(suggestion)) smFail('invalid_previous_suggestion');
        const id = read(suggestion, 'recipeId');
        if (typeof id !== 'string' || !smIdPattern.test(id)) smFail('invalid_previous_suggestion');
        previousId = id;
      } else if (recipeId !== undefined) {
        if (typeof recipeId !== 'string' || !smIdPattern.test(recipeId)) smFail('invalid_previous_suggestion');
        previousId = recipeId;
      } else if (suggestion === undefined) {
        smFail('invalid_previous_suggestion');
      }
      // A prior honest-empty result (suggestion: null) simply rolls again.
      const priorExcluded = read(previous, 'excluded');
      if (priorExcluded !== undefined) {
        for (const entry of smDense(priorExcluded, 'invalid_previous_suggestion', smMaxCandidates)) {
          if (!smIsRecord(entry)) smFail('invalid_previous_suggestion');
          const id = read(entry, 'recipeId');
          const reasons = read(entry, 'reasons');
          if (typeof id !== 'string' || !smIdPattern.test(id) || !Array.isArray(reasons)) {
            smFail('invalid_previous_suggestion');
          }
          if (reasons.includes('excluded_recipe')) carriedExclusions.push(id);
        }
      }
    } else {
      smFail('invalid_previous_suggestion');
    }
    const excludeRecipeIds = smOpt(snap.excludeRecipeIds, []);
    if (!Array.isArray(excludeRecipeIds)) smFail('invalid_exclude_recipe_ids');
    const next = { ...snap };
    next.roll = (previousRoll ?? smOpt(snap.roll, 0)) + 1;
    next.excludeRecipeIds = [...excludeRecipeIds, ...carriedExclusions,
      ...(previousId === null ? [] : [previousId])];
    return suggestMeal(next);
  } catch (error) {
    if (error && error.code === error.message && /^[a-z][a-z0-9_]*$/.test(error.code)) throw error;
    smFail('invalid_previous_suggestion');
  }
}
