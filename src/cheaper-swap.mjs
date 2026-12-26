// Pure "cook it or swap it" helper: when one recipe's fictional cost is
// over the caller's budget, find cheaper alternatives from the same family
// — same meal type and at least `minSharedIngredients` shared ingredients —
// that respect the caller's allergies and available equipment. It never
// invents a recipe, a price, or a saving: every cost is supplied by the
// caller (integer piasters, fictional), every money label says so in Arabic
// and English, and when nothing qualifies the result says so honestly
// (`no_cheaper_alternative`) with a per-reason exclusion count instead of
// padding the list with a different meal or an unsafe recipe.
//
// Generic inputs, no catalog coupling. A recipe/candidate is a plain record:
//   {id, ar?, en?, family?, meals? | mealType?,
//    ingredientIds? | ingredients? (ids, or {id}/{ingredient} records),
//    allergens? | knownAllergens?, equipment? | equipmentNeeded?,
//    costPiasters}
// Extra fields (a full catalog record, say) are ignored; inputs are never
// mutated and no input array is returned by reference. Catalog recipes carry
// no price of their own, so the caller prices each one first (engine/cart)
// and passes `costPiasters`; a candidate without a usable cost is excluded
// as `unknown_cost`, never priced by guesswork. If both records name a
// `family` and they differ, the candidate is a different family outright;
// when family is absent (the current catalog), meal type + shared
// ingredients are the family proxy.
//
// Safety is fail-closed. A candidate whose declared allergens intersect
// `allergies` is out, and so is one that does not declare its allergens at
// all while allergies are declared (`unknown_allergens`) — silence is not
// "allergen-free". Equipment needs must be a subset of `availableEquipment`
// (alias `equipment`); omitting it means nothing is available, matching the
// engine's default, so a stove recipe is excluded rather than assumed
// cookable. Absent candidate equipment means "needs none".
//
// Ranking is similarity first, then saving: within-budget candidates before
// still-over-budget ones, then shared-ingredient ratio, then larger saving,
// then id, so the order is deterministic for equal inputs. A cheaper swap
// that still misses the budget is reported as exactly that
// (`cheaper_but_still_over_budget`, `fitsBudget: false`), never dressed up
// as fitting. Invalid structure throws a TypeError whose message and .code
// are the same stable code, matching budget-scenarios. Helper names are
// csw-prefixed because scripts/build-demo.mjs concatenates modules into one
// scope.

export const CHEAPER_SWAP_ERRORS = Object.freeze([
  'invalid_cheaper_swap_input',
  'invalid_recipe',
  'invalid_recipe_cost',
  'invalid_budget',
  'invalid_candidate',
  'duplicate_candidate',
  'invalid_allergies',
  'invalid_equipment',
  'invalid_max_alternatives',
  'invalid_min_shared_ingredients',
]);

const cswMaxPiasters = 100_000_000; // same money cap as the engine
const cswMaxCandidates = 500;
const cswMaxTokens = 100;

const cswFail = (code) => {
  const error = new TypeError(code);
  error.code = code;
  throw error;
};
const cswIsRecord = (value) =>
  value !== null && typeof value === 'object' && !Array.isArray(value);
// Integer-exact EGP formatting: no float division, negatives keep sign.
const cswMoney = (piasters) => {
  const sign = piasters < 0 ? '-' : '';
  const abs = Math.abs(piasters);
  const cents = abs % 100;
  return sign + (abs - cents) / 100 + '.' + String(cents).padStart(2, '0');
};
// Basis points (10000 = 100.00%) of a denominator, integer-exact with an
// exact flag; a zero denominator is nulls, never Infinity or invented 0%.
function cswBasisPoints(numerator, denominator) {
  if (denominator === 0) return {basisPoints: null, exact: null};
  const scaled = numerator * 10_000;
  return {
    basisPoints: Math.round(scaled / denominator),
    exact: scaled % denominator === 0,
  };
}
const cswPercent = (basisPoints) => (basisPoints / 100).toFixed(2);

// One token form for meal types / allergens / equipment: trimmed, lowered.
// Ingredient ids keep their case (they are identifiers, not vocabulary).
function cswTokenSet(value, code) {
  if (!Array.isArray(value) || value.length > cswMaxTokens) cswFail(code);
  const set = new Set();
  for (let i = 0; i < value.length; i++) {
    const raw = value[i];
    if (typeof raw !== 'string' || raw.trim() === '') cswFail(code);
    set.add(raw.trim().toLowerCase());
  }
  return set;
}
const cswSorted = (set) => [...set].sort();

function cswName(record, field, code) {
  const value = record[field];
  if (value === undefined || value === null) return null;
  if (typeof value !== 'string' || value.trim() === '') cswFail(code);
  return value.trim();
}

// Meal types from `meals: [...]` or a single `mealType: 'lunch'`; absent or
// malformed on a candidate means "cannot verify same meal type" (null),
// while the recipe itself must declare at least one.
function cswMeals(record) {
  const meals = record.meals;
  const mealType = record.mealType;
  if (meals !== undefined) {
    if (!Array.isArray(meals) || meals.length > cswMaxTokens) return null;
    const set = new Set();
    for (let i = 0; i < meals.length; i++) {
      if (typeof meals[i] !== 'string' || meals[i].trim() === '') return null;
      set.add(meals[i].trim().toLowerCase());
    }
    return set.size ? set : null;
  }
  if (typeof mealType === 'string' && mealType.trim() !== '') {
    return new Set([mealType.trim().toLowerCase()]);
  }
  return null;
}

// Ingredient ids from `ingredientIds: [...]` or `ingredients: [...]` whose
// entries are ids or {id}/{ingredient} records (catalog item shape).
function cswIngredientIds(record) {
  const raw = record.ingredientIds !== undefined
    ? record.ingredientIds : record.ingredients;
  if (!Array.isArray(raw) || raw.length > cswMaxTokens) return null;
  const set = new Set();
  for (let i = 0; i < raw.length; i++) {
    const entry = raw[i];
    const id = typeof entry === 'string' ? entry
      : cswIsRecord(entry)
        ? (typeof entry.id === 'string' ? entry.id : entry.ingredient)
        : null;
    if (typeof id !== 'string' || id.trim() === '') return null;
    set.add(id.trim());
  }
  return set;
}

// Declared allergens, or null when the record does not declare them at all
// (unknown — not the same as an explicit empty list).
function cswAllergens(record) {
  const raw = record.allergens !== undefined
    ? record.allergens : record.knownAllergens;
  if (raw === undefined) return null;
  if (!Array.isArray(raw) || raw.length > cswMaxTokens) return null;
  const set = new Set();
  for (let i = 0; i < raw.length; i++) {
    if (typeof raw[i] !== 'string' || raw[i].trim() === '') return null;
    set.add(raw[i].trim().toLowerCase());
  }
  return set;
}

// Equipment needs; absent means needs none, malformed means unverifiable.
function cswEquipmentNeeds(record) {
  const raw = record.equipment !== undefined
    ? record.equipment : record.equipmentNeeded;
  if (raw === undefined) return new Set();
  if (!Array.isArray(raw) || raw.length > cswMaxTokens) return null;
  const set = new Set();
  for (let i = 0; i < raw.length; i++) {
    if (typeof raw[i] !== 'string' || raw[i].trim() === '') return null;
    set.add(raw[i].trim().toLowerCase());
  }
  return set;
}

const cswUsableCost = (value) =>
  Number.isSafeInteger(value) && value >= 0 && value <= cswMaxPiasters
    ? value : null;

function cswSnapshot(record, code) {
  if (!cswIsRecord(record)) cswFail(code);
  const id = record.id;
  if (typeof id !== 'string' || id.trim() === '') cswFail(code);
  return {
    id: id.trim(),
    ar: cswName(record, 'ar', code),
    en: cswName(record, 'en', code),
    family: cswName(record, 'family', code),
    meals: cswMeals(record),
    ingredientIds: cswIngredientIds(record),
    allergens: cswAllergens(record),
    equipmentNeeds: cswEquipmentNeeds(record),
    costPiasters: cswUsableCost(record.costPiasters),
  };
}

const cswDisplayName = (snap, lang) =>
  (lang === 'ar' ? snap.ar : snap.en) ?? snap.id;

export function cheaperSwap(input = {}) {
  if (!cswIsRecord(input)) cswFail('invalid_cheaper_swap_input');
  const recipe = cswSnapshot(input.recipe, 'invalid_recipe');
  if (recipe.costPiasters === null) cswFail('invalid_recipe_cost');
  if (recipe.meals === null) cswFail('invalid_recipe');
  if (recipe.ingredientIds === null || recipe.ingredientIds.size === 0) {
    cswFail('invalid_recipe');
  }
  const budgetPiasters = cswUsableCost(input.budgetPiasters);
  if (budgetPiasters === null) cswFail('invalid_budget');
  const allergies = input.allergies === undefined
    ? new Set() : cswTokenSet(input.allergies, 'invalid_allergies');
  // availableEquipment and its alias equipment merge; omitted = none.
  const availableEquipment = new Set();
  for (const field of ['availableEquipment', 'equipment']) {
    if (input[field] !== undefined) {
      for (const token of cswTokenSet(input[field], 'invalid_equipment')) {
        availableEquipment.add(token);
      }
    }
  }
  const maxAlternatives = input.maxAlternatives === undefined
    ? 3 : input.maxAlternatives;
  if (!Number.isSafeInteger(maxAlternatives)
      || maxAlternatives < 1 || maxAlternatives > 10) {
    cswFail('invalid_max_alternatives');
  }
  const minSharedIngredients = input.minSharedIngredients === undefined
    ? 1 : input.minSharedIngredients;
  if (!Number.isSafeInteger(minSharedIngredients)
      || minSharedIngredients < 1 || minSharedIngredients > cswMaxTokens) {
    cswFail('invalid_min_shared_ingredients');
  }
  const candidatesInput = input.candidates === undefined
    ? [] : input.candidates;
  if (!Array.isArray(candidatesInput)
      || candidatesInput.length > cswMaxCandidates) {
    cswFail('invalid_candidate');
  }
  const candidates = [];
  const seenIds = new Set();
  for (let i = 0; i < candidatesInput.length; i++) {
    const snap = cswSnapshot(candidatesInput[i], 'invalid_candidate');
    if (seenIds.has(snap.id)) cswFail('duplicate_candidate');
    seenIds.add(snap.id);
    candidates.push(snap);
  }

  const overByPiasters = Math.max(0, recipe.costPiasters - budgetPiasters);
  const excluded = {
    same_recipe: 0,
    unknown_cost: 0,
    not_cheaper: 0,
    different_family: 0,
    different_meal_type: 0,
    insufficient_shared_ingredients: 0,
    allergen: 0,
    unknown_allergens: 0,
    equipment: 0,
  };
  const eligible = [];

  // Within budget there is nothing to swap away from; candidates are not
  // judged at all, so the exclusion counts stay honestly zero.
  if (overByPiasters > 0) {
    for (const cand of candidates) {
      // First failing reason wins, in a fixed order, so counts reconcile:
      // eligible + sum(excluded) === candidates.length.
      if (cand.id === recipe.id) { excluded.same_recipe++; continue; }
      if (cand.costPiasters === null) { excluded.unknown_cost++; continue; }
      if (cand.costPiasters >= recipe.costPiasters) {
        excluded.not_cheaper++; continue;
      }
      const familyMatch = recipe.family !== null && cand.family !== null
        ? recipe.family.toLowerCase() === cand.family.toLowerCase()
        : null;
      if (familyMatch === false) { excluded.different_family++; continue; }
      const sharedMeals = cand.meals === null ? []
        : cswSorted(new Set([...cand.meals].filter((m) => recipe.meals.has(m))));
      if (sharedMeals.length === 0) {
        excluded.different_meal_type++; continue;
      }
      const sharedIngredientIds = cand.ingredientIds === null ? []
        : cswSorted(new Set([...cand.ingredientIds]
          .filter((id) => recipe.ingredientIds.has(id))));
      if (sharedIngredientIds.length < minSharedIngredients) {
        excluded.insufficient_shared_ingredients++; continue;
      }
      if (allergies.size > 0) {
        if (cand.allergens === null) {
          excluded.unknown_allergens++; continue;
        }
        if ([...cand.allergens].some((a) => allergies.has(a))) {
          excluded.allergen++; continue;
        }
      }
      if (cand.equipmentNeeds === null
          || [...cand.equipmentNeeds]
            .some((need) => !availableEquipment.has(need))) {
        excluded.equipment++; continue;
      }

      const savingsPiasters = recipe.costPiasters - cand.costPiasters;
      const savingsShare = cswBasisPoints(savingsPiasters, recipe.costPiasters);
      const unionSize = new Set(
        [...recipe.ingredientIds, ...cand.ingredientIds]).size;
      const sharedRatio = cswBasisPoints(sharedIngredientIds.length, unionSize);
      const fitsBudget = cand.costPiasters <= budgetPiasters;
      const differenceFromBudgetPiasters = budgetPiasters - cand.costPiasters;
      const nameAr = cswDisplayName(cand, 'ar');
      const nameEn = cswDisplayName(cand, 'en');
      const recipeAr = cswDisplayName(recipe, 'ar');
      const recipeEn = cswDisplayName(recipe, 'en');
      const budgetAr = fitsBudget
        ? 'وداخلة الميزانية ويتبقى افتراضيًا '
          + cswMoney(differenceFromBudgetPiasters) + ' ج.م'
        : 'ولسه أعلى من الميزانية افتراضيًا بـ'
          + cswMoney(-differenceFromBudgetPiasters) + ' ج.م';
      const budgetEn = fitsBudget
        ? 'and fits the budget with a fictional '
          + cswMoney(differenceFromBudgetPiasters) + ' EGP to spare'
        : 'but is still a fictional '
          + cswMoney(-differenceFromBudgetPiasters) + ' EGP over budget';
      eligible.push({
        id: cand.id,
        ar: cand.ar,
        en: cand.en,
        family: cand.family,
        familyMatch,
        costPiasters: cand.costPiasters,
        savingsPiasters,
        savingsBasisPoints: savingsShare.basisPoints,
        savingsBasisPointsExact: savingsShare.exact,
        fitsBudget,
        differenceFromBudgetPiasters,
        sharedMealTypes: sharedMeals,
        sharedIngredientIds,
        sharedIngredientCount: sharedIngredientIds.length,
        sharedRatioBasisPoints: sharedRatio.basisPoints,
        sharedRatioBasisPointsExact: sharedRatio.exact,
        equipmentNeeded: cswSorted(cand.equipmentNeeds),
        allergens: cand.allergens === null ? null : cswSorted(cand.allergens),
        labels: {
          ar: 'بديل أرخص من نفس العيلة: ' + nameAr + ' بتكلفة افتراضية '
            + cswMoney(cand.costPiasters) + ' ج.م بدل ' + recipeAr
            + ' بتكلفة افتراضية ' + cswMoney(recipe.costPiasters)
            + ' ج.م — توفير افتراضي ' + cswMoney(savingsPiasters) + ' ج.م ('
            + (savingsShare.exact ? '' : 'تقريبًا ')
            + cswPercent(savingsShare.basisPoints) + '٪)، ' + budgetAr + '.',
          en: 'Cheaper same-family swap: ' + nameEn + ' at a fictional '
            + cswMoney(cand.costPiasters) + ' EGP instead of ' + recipeEn
            + ' at a fictional ' + cswMoney(recipe.costPiasters)
            + ' EGP — fictional saving of ' + cswMoney(savingsPiasters)
            + ' EGP (' + (savingsShare.exact ? '' : 'approx. ')
            + cswPercent(savingsShare.basisPoints) + '%), ' + budgetEn + '.',
        },
      });
    }
  }

  eligible.sort((a, b) =>
    (b.fitsBudget - a.fitsBudget)
    || (b.sharedRatioBasisPoints - a.sharedRatioBasisPoints)
    || (b.sharedIngredientCount - a.sharedIngredientCount)
    || (b.savingsPiasters - a.savingsPiasters)
    || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const alternatives = eligible.slice(0, maxAlternatives);
  const best = alternatives.length ? alternatives[0] : null;

  const status = overByPiasters === 0
    ? 'within_budget'
    : best === null
      ? 'no_cheaper_alternative'
      : best.fitsBudget
        ? 'swap_found'
        : 'cheaper_but_still_over_budget';

  const recipeAr = cswDisplayName(recipe, 'ar');
  const recipeEn = cswDisplayName(recipe, 'en');
  const headAr = recipeAr + ' بتكلفة افتراضية '
    + cswMoney(recipe.costPiasters) + ' ج.م';
  const headEn = recipeEn + ' at a fictional '
    + cswMoney(recipe.costPiasters) + ' EGP';
  const summary = status === 'within_budget'
    ? {
      ar: headAr + ' داخلة الميزانية الافتراضية '
        + cswMoney(budgetPiasters) + ' ج.م؛ مش محتاجة بديل أرخص.',
      en: headEn + ' is within the fictional budget of '
        + cswMoney(budgetPiasters) + ' EGP; no cheaper swap is needed.',
    }
    : status === 'no_cheaper_alternative'
      ? {
        ar: headAr + ' أعلى من الميزانية الافتراضية '
          + cswMoney(budgetPiasters) + ' ج.م بـ' + cswMoney(overByPiasters)
          + ' ج.م، ومفيش بديل أرخص من نفس العيلة يناسب الحساسية والمعدات '
          + 'المتاحة في اللي اتعرض علينا.',
        en: headEn + ' is a fictional ' + cswMoney(overByPiasters)
          + ' EGP over the fictional budget of ' + cswMoney(budgetPiasters)
          + ' EGP, and no cheaper same-family alternative that respects '
          + 'the allergies and available equipment was among the candidates.',
      }
      : {
        ar: headAr + ' أعلى من الميزانية الافتراضية '
          + cswMoney(budgetPiasters) + ' ج.م بـ' + cswMoney(overByPiasters)
          + ' ج.م. ' + best.labels.ar,
        en: headEn + ' is a fictional ' + cswMoney(overByPiasters)
          + ' EGP over the fictional budget of ' + cswMoney(budgetPiasters)
          + ' EGP. ' + best.labels.en,
      };

  return {
    syntheticOnly: true,
    fictionalPrices: true,
    status,
    recipeId: recipe.id,
    recipeCostPiasters: recipe.costPiasters,
    budgetPiasters,
    overByPiasters,
    allergies: cswSorted(allergies),
    availableEquipment: cswSorted(availableEquipment),
    minSharedIngredients,
    alternatives,
    best,
    counts: {
      candidates: candidates.length,
      eligible: eligible.length,
      returned: alternatives.length,
      excluded,
    },
    labels: {
      disclaimer: {
        ar: 'كل الأسعار والمبالغ افتراضية من تجربة داخلية — مش أسعار سوق حقيقية.',
        en: 'All prices and amounts are fictional, from an internal lab — not real market prices.',
      },
      summary,
      none: status === 'no_cheaper_alternative' ? summary : null,
    },
  };
}
