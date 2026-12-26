// Pure recipe -> shopping-list helper (round 8, lane K).
//
// Given the recipe(s) a user already chose and a people count, this merges
// every ingredient requirement, deducts what the pantry already covers,
// rounds what is still missing up to whole fictional packs, and totals the
// fictional basket in integer piasters. It reuses the existing shapes
// verbatim: catalog ingredients {id, ar, en, unit, ...}, catalog recipes
// {id, ar, en, servings, items: [{ingredient, amount, unit}], ...}, engine
// pantry lots {ingredient, amount, unit, expiresOn} and engine store offers
// {ingredient, packAmount, unit, pricePiasters, stockPacks, observedOn,
// validThrough} (the caller passes one chosen store's offers; delivery and
// store minimums stay the engine's / caller's concern, so the total here is
// a basket total and its labels say delivery is not included).
//
// Scaling matches the engine exactly: a recipe is cooked in whole batches,
// batches = ceil(people / servings) per chosen occurrence, so the same
// chosen recipe and people count produce the same shopping needs here as a
// one-slot engine plan. Choosing the same recipe twice cooks it twice;
// duplicate ingredient items (within or across recipes) merge into one
// requirement, and duplicate pantry lots merge per ingredient.
//
// Pantry deduction is expiry-aware when the data allows it: with both
// `asOf` and a lot's `expiresOn`, a lot that expired before `asOf` is never
// deducted (it is reported in diagnostics.expiredPantry) and usable lots
// are consumed earliest-expiry-first. A lot whose expiry cannot be checked
// (no `expiresOn`, or no `asOf`) is deducted but the amount taken from such
// lots is reported in diagnostics.expiryUnchecked, so a caller can tell the
// user to check dates instead of silently assuming freshness. Offer dates
// follow the engine's rules when `asOf` is supplied (future / expired /
// stale beyond maxPriceAgeDays are unpriced, never quietly used); undated
// offers are priced but listed in diagnostics.priceDateUnchecked.
//
// Honesty rules, as everywhere in Kaffini: prices are fictional fixtures,
// every label that mentions the total calls it fictional in Arabic and
// English, and the disclaimer travels in the result. A missing ingredient
// with no valid offer stays on the list with null packs/cost and a stable
// reason, and the total becomes null -- a partial sum is only ever exposed
// as pricedSubtotalPiasters, never dressed up as the total; amounts that
// would overflow exact safe-integer piasters are unpriced with reason
// 'amount_too_large' rather than printed inexactly. This helper
// does NOT judge allergy, equipment or dislike eligibility (the engine and
// catalog adapter own that); it prices the recipes it is given.
//
// Invalid input throws a TypeError whose message and .code are the same
// stable machine-readable code, matching the engine's rejection contract:
// plain-data snapshots read once through descriptors (getters are never
// invoked, inherited/polluted-prototype values never supply a field),
// dense arrays only, unknown fields are malformed rather than ignored, and
// a throwing proxy trap collapses to one stable code. Helper names are
// rs-prefixed because scripts/build-demo.mjs concatenates modules into one
// scope for the standalone demo. No web/share wiring lives here.

import {normalizeQuantity, formatEgp} from './engine.mjs';

export const RECIPE_SHOPPING_ERRORS = Object.freeze([
  'invalid_recipe_shopping_input',
  'invalid_people',
  'invalid_date',
  'invalid_max_age',
  'invalid_ingredients',
  'duplicate_ingredient_id',
  'invalid_ingredient_unit',
  'invalid_display_name',
  'invalid_recipes',
  'invalid_recipe',
  'invalid_recipe_item',
  'duplicate_recipe_id',
  'invalid_servings',
  'unknown_recipe_ingredient',
  'invalid_pantry',
  'invalid_pantry_lot',
  'unknown_pantry_ingredient',
  'invalid_offers',
  'invalid_offer',
  'unknown_offer_ingredient',
  'duplicate_offer',
  'invalid_price',
  'invalid_stock',
  'invalid_offer_dates',
  'invalid_offer_date_range',
  'invalid_id',
  'invalid_quantity',
  'fractional_canonical_quantity',
  'unit_mismatch',
]);

const rsDay = 86_400_000;
const rsMaxPeople = 12; // engine cap
const rsMaxIngredients = 500; // catalog-adapter cap
const rsMaxChosenRecipes = 24;
const rsMaxRecipeItems = 50; // catalog-adapter cap
const rsMaxPantryLots = 60; // engine cap
const rsMaxOffers = 100; // engine per-store cap
const rsMaxPricePiasters = 100_000_000; // engine money cap
const rsMaxStockPacks = 100_000; // engine cap

const rsFail = (code) => {
  const error = new TypeError(code);
  error.code = code;
  throw error;
};
const rsIsRecord = (value) =>
  value !== null && typeof value === 'object' && !Array.isArray(value);
const rsOpt = (value, fallback) => (value === undefined ? fallback : value);

// Same allowlists as the engine, so catalog records pass through unchanged
// (descriptive fields are accepted and ignored, never silently dropped
// *unknown* fields: a typo'd field is malformed, as in the engine).
const rsInputFields = new Set([
  'people', 'recipes', 'ingredients', 'pantry', 'offers',
  'asOf', 'maxPriceAgeDays',
]);
const rsIngredientFields = new Set([
  'id', 'ar', 'en', 'unit', 'allergens', 'state', 'packageLabelRequired',
]);
const rsRecipeFields = new Set([
  'id', 'ar', 'en', 'meals', 'equipment', 'servings', 'cookMinutesEstimate',
  'waterMl', 'items', 'steps', 'recipeRole', 'knownAllergens',
  'unknownAllergenIngredientIds', 'checkActualLabels', 'crossContactUnknown',
  'containsFava', 'nutrition', 'nutritionStatus', 'price', 'priceStatus',
  'leftoverDays', 'leftoverPolicy', 'provenance',
]);
const rsItemFields = new Set(['ingredient', 'amount', 'unit']);
const rsPantryFields = new Set(['ingredient', 'amount', 'unit', 'expiresOn']);
const rsOfferFields = new Set([
  'ingredient', 'packAmount', 'unit', 'pricePiasters', 'stockPacks',
  'observedOn', 'validThrough',
]);

function rsSnapshot(value, fields, code) {
  if (!rsIsRecord(value)) rsFail(code);
  // Plain object only, checked by prototype-chain shape (not identity) so a
  // plain object cloned across a realm boundary still counts.
  const prototype = Object.getPrototypeOf(value);
  if (prototype !== null && Object.getPrototypeOf(prototype) !== null) {
    rsFail(code);
  }
  const out = Object.create(null);
  for (const key of Reflect.ownKeys(value)) {
    if (typeof key !== 'string' || !fields.has(key)) rsFail(code);
    const descriptor = Object.getOwnPropertyDescriptor(value, key);
    if (!descriptor || !('value' in descriptor) || !descriptor.enumerable) {
      rsFail(code);
    }
    out[key] = descriptor.value;
  }
  return out;
}

// Dense own-data arrays only: holes, accessor elements and extra own keys
// are malformed (a sparse pantry must not read as "nothing at home").
function rsDense(values, code, max) {
  if (!Array.isArray(values) || values.length > max) rsFail(code);
  const out = new Array(values.length);
  let seen = 0;
  for (const key of Reflect.ownKeys(values)) {
    if (key === 'length') continue;
    if (typeof key !== 'string' || !/^(0|[1-9]\d*)$/.test(key)
        || Number(key) >= values.length) rsFail(code);
    const descriptor = Object.getOwnPropertyDescriptor(values, key);
    if (!descriptor || !('value' in descriptor) || !descriptor.enumerable) {
      rsFail(code);
    }
    out[Number(key)] = descriptor.value;
    seen++;
  }
  if (seen !== values.length) rsFail(code);
  return out;
}

// Locale-independent ordering, as in the engine.
const rsCompare = (a, b) => {
  const x = [...a], y = [...b];
  for (let i = 0; i < Math.min(x.length, y.length); i++) {
    const d = x[i].codePointAt(0) - y[i].codePointAt(0);
    if (d) return d;
  }
  return x.length - y.length;
};

const rsSafeInt = (n, code, min, max) => {
  if (!Number.isSafeInteger(n) || n < min || n > max) rsFail(code);
  return n === 0 ? 0 : n; // one zero: -0 never leaks into results
};

function rsDateMs(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    rsFail('invalid_date');
  }
  const ms = Date.parse(value + 'T00:00:00Z');
  if (!Number.isFinite(ms)
      || new Date(ms).toISOString().slice(0, 10) !== value) {
    rsFail('invalid_date');
  }
  return ms;
}

function rsId(value) {
  if (typeof value !== 'string' || !/^[a-z][a-z0-9_-]{0,39}$/.test(value)) {
    rsFail('invalid_id');
  }
  return value;
}

// Display names are copied into the result, so they must be plain bounded
// text: no control/bidi characters that could forge lines or flip reading
// order downstream. Missing names fall back to the other language, then id.
function rsName(value, fallback) {
  if (value === undefined || value === null) return fallback;
  if (typeof value !== 'string' || value.length > 120
      || /[\u0000-\u001F\u007F-\u009F\u061C\u200B-\u200F\u202A-\u202E\u2060-\u2069\uFEFF]/.test(value)) {
    rsFail('invalid_display_name');
  }
  const trimmed = value.trim();
  return trimmed || fallback;
}

// Canonical quantity (integer g/ml/unit) via the engine helper, checked
// against the ingredient's own unit. Zero/negative amounts are malformed
// everywhere a quantity is stated, as in the engine.
function rsQuantity(amount, unit, ingredient) {
  const q = normalizeQuantity(amount, unit);
  if (q.unit !== ingredient.unit) rsFail('unit_mismatch');
  if (q.amount <= 0) rsFail('invalid_quantity');
  return q.amount;
}

const rsAdd = (map, key, amount) => {
  const next = (map.get(key) || 0) + amount;
  if (!Number.isSafeInteger(next)) rsFail('invalid_quantity');
  map.set(key, next);
};

// Arabic counted nouns: 1 / 2 / 3-10 / 11+ take different forms.
function rsArCount(n, one, two, few, many) {
  if (n === 1) return one;
  if (n === 2) return two;
  return n + ' ' + (n >= 3 && n <= 10 ? few : many);
}
const rsEnCount = (n, one, many) => n + ' ' + (n === 1 ? one : many);

function rsCompute(rawInput) {
  const input = rsSnapshot(
    rawInput, rsInputFields, 'invalid_recipe_shopping_input');
  const people = rsSafeInt(input.people, 'invalid_people', 1, rsMaxPeople);
  const maxPriceAgeDays = rsSafeInt(
    rsOpt(input.maxPriceAgeDays, 3), 'invalid_max_age', 0, 30);
  const asOf = input.asOf === undefined || input.asOf === null
    ? null : input.asOf;
  const asOfMs = asOf === null ? null : rsDateMs(asOf);

  // Ingredients: unique ids, canonical unit, display names.
  const ingredients = new Map();
  for (const raw of rsDense(input.ingredients, 'invalid_ingredients',
      rsMaxIngredients)) {
    const x = rsSnapshot(raw, rsIngredientFields, 'invalid_ingredients');
    const id = rsId(x.id);
    if (ingredients.has(id)) rsFail('duplicate_ingredient_id');
    if (!['g', 'ml', 'unit'].includes(x.unit)) {
      rsFail('invalid_ingredient_unit');
    }
    const ar = rsName(x.ar, null);
    const en = rsName(x.en, null);
    ingredients.set(id, {
      id, unit: x.unit, ar: ar ?? en ?? id, en: en ?? ar ?? id,
    });
  }
  if (!ingredients.size) rsFail('invalid_ingredients');

  // Chosen recipes: whole batches per occurrence; the same recipe chosen
  // again must be the same recipe (conflicting redefinitions are malformed,
  // never order-dependent). Duplicate items merge.
  const chosenRaw = rsDense(input.recipes, 'invalid_recipes',
    rsMaxChosenRecipes);
  if (!chosenRaw.length) rsFail('invalid_recipes');
  const chosen = new Map(); // id -> {id, ar, en, servings, items, occurrences}
  const requirements = new Map(); // ingredient id -> gross canonical amount
  for (const raw of chosenRaw) {
    const r = rsSnapshot(raw, rsRecipeFields, 'invalid_recipe');
    const id = rsId(r.id);
    const servings = rsSafeInt(r.servings, 'invalid_servings', 1, 12);
    const ar = rsName(r.ar, null);
    const en = rsName(r.en, null);
    const itemList = rsDense(r.items, 'invalid_recipe', rsMaxRecipeItems);
    if (!itemList.length) rsFail('invalid_recipe');
    const items = new Map();
    for (const rawItem of itemList) {
      const item = rsSnapshot(rawItem, rsItemFields, 'invalid_recipe_item');
      const ingredient = typeof item.ingredient === 'string'
        ? ingredients.get(item.ingredient) : undefined;
      if (!ingredient) rsFail('unknown_recipe_ingredient');
      rsAdd(items, ingredient.id,
        rsQuantity(item.amount, item.unit, ingredient));
    }
    const batches = Math.ceil(people / servings);
    const prior = chosen.get(id);
    if (prior) {
      const sameItems = prior.items.size === items.size
        && [...items].every(([k, v]) => prior.items.get(k) === v);
      if (prior.servings !== servings || prior.ar !== (ar ?? en ?? id)
          || prior.en !== (en ?? ar ?? id) || !sameItems) {
        rsFail('duplicate_recipe_id');
      }
      prior.occurrences++;
    } else {
      chosen.set(id, {
        id, ar: ar ?? en ?? id, en: en ?? ar ?? id,
        servings, items, occurrences: 1, batchesPerOccurrence: batches,
      });
    }
    for (const [ingredientId, perBatch] of items) {
      rsAdd(requirements, ingredientId, perBatch * batches);
    }
  }

  // Pantry: merge lots per ingredient; known-expired lots are reported and
  // never deducted; usable lots are consumed earliest-expiry-first, with
  // expiry-unchecked lots last (known-fresh stock is spent first).
  const lotsByIngredient = new Map();
  const expiredPantry = new Map();
  for (const raw of rsDense(rsOpt(input.pantry, []), 'invalid_pantry',
      rsMaxPantryLots)) {
    const x = rsSnapshot(raw, rsPantryFields, 'invalid_pantry_lot');
    const ingredient = typeof x.ingredient === 'string'
      ? ingredients.get(x.ingredient) : undefined;
    if (!ingredient) rsFail('unknown_pantry_ingredient');
    const amount = rsQuantity(x.amount, x.unit, ingredient);
    const expiresOn = x.expiresOn === undefined || x.expiresOn === null
      ? null : x.expiresOn;
    const expiresMs = expiresOn === null ? null : rsDateMs(expiresOn);
    if (asOfMs !== null && expiresMs !== null && expiresMs < asOfMs) {
      rsAdd(expiredPantry, ingredient.id, amount);
      continue;
    }
    const lot = {
      amount,
      expiresMs,
      checked: asOfMs !== null && expiresMs !== null,
    };
    if (lotsByIngredient.has(ingredient.id)) {
      lotsByIngredient.get(ingredient.id).push(lot);
    } else {
      lotsByIngredient.set(ingredient.id, [lot]);
    }
  }
  for (const lots of lotsByIngredient.values()) {
    lots.sort((a, b) =>
      (a.checked === b.checked ? 0 : a.checked ? -1 : 1)
      || ((a.expiresMs ?? Infinity) - (b.expiresMs ?? Infinity))
      || a.amount - b.amount);
  }

  const pantryUsed = new Map();
  const expiryUnchecked = new Map();
  const missing = new Map(); // ingredient id -> amount still to buy
  for (const [ingredientId, gross] of requirements) {
    let remaining = gross;
    for (const lot of lotsByIngredient.get(ingredientId) ?? []) {
      if (remaining === 0) break;
      const used = Math.min(remaining, lot.amount);
      remaining -= used;
      rsAdd(pantryUsed, ingredientId, used);
      if (!lot.checked) rsAdd(expiryUnchecked, ingredientId, used);
    }
    if (remaining > 0) missing.set(ingredientId, remaining);
  }

  // Offers: one per ingredient (as in an engine store). Every offer is
  // validated even if its ingredient turns out pantry-covered, so malformed
  // data is never silently ignored.
  const offers = new Map();
  for (const raw of rsDense(rsOpt(input.offers, []), 'invalid_offers',
      rsMaxOffers)) {
    const x = rsSnapshot(raw, rsOfferFields, 'invalid_offer');
    const ingredient = typeof x.ingredient === 'string'
      ? ingredients.get(x.ingredient) : undefined;
    if (!ingredient) rsFail('unknown_offer_ingredient');
    if (offers.has(ingredient.id)) rsFail('duplicate_offer');
    const packAmount = rsQuantity(x.packAmount, x.unit, ingredient);
    const pricePiasters = rsSafeInt(
      x.pricePiasters, 'invalid_price', 1, rsMaxPricePiasters);
    const stockPacks = x.stockPacks === undefined || x.stockPacks === null
      ? null
      : rsSafeInt(x.stockPacks, 'invalid_stock', 0, rsMaxStockPacks);
    const observedOn = x.observedOn === undefined || x.observedOn === null
      ? null : x.observedOn;
    const validThrough = x.validThrough === undefined
        || x.validThrough === null ? null : x.validThrough;
    if ((observedOn === null) !== (validThrough === null)) {
      rsFail('invalid_offer_dates');
    }
    let observedMs = null, validMs = null;
    if (observedOn !== null) {
      observedMs = rsDateMs(observedOn);
      validMs = rsDateMs(validThrough);
      if (validMs < observedMs) rsFail('invalid_offer_date_range');
    }
    offers.set(ingredient.id, {
      packAmount, pricePiasters, stockPacks,
      observedOn, validThrough, observedMs, validMs,
    });
  }

  // Missing lines with whole-pack rounding. An unpriced line keeps its
  // need (and required packs, when a pack size is known) but null cost:
  // nothing here invents a price or a partial total.
  const lines = [];
  const unpriced = [];
  const priceDateUnchecked = [];
  let pricedSubtotalPiasters = 0;
  let pricedOverflow = false;
  let totalPacks = 0;
  const missingIds = [...missing.keys()].sort(rsCompare);
  for (const ingredientId of missingIds) {
    const ingredient = ingredients.get(ingredientId);
    const need = missing.get(ingredientId);
    const offer = offers.get(ingredientId);
    const line = {
      ingredient: ingredientId,
      ar: ingredient.ar,
      en: ingredient.en,
      need,
      unit: ingredient.unit,
      packAmount: offer ? offer.packAmount : null,
      packs: null,
      bought: null,
      unused: null,
      pricePiasters: offer ? offer.pricePiasters : null,
      costPiasters: null,
      stockPacks: offer ? offer.stockPacks : null,
      observedOn: offer ? offer.observedOn : null,
      validThrough: offer ? offer.validThrough : null,
      priceStatus: 'priced',
    };
    let reason = null;
    if (!offer) {
      reason = 'no_offer';
    } else {
      line.packs = Math.ceil(need / offer.packAmount);
      if (asOfMs !== null && offer.observedMs !== null) {
        if (offer.observedMs > asOfMs) reason = 'future_price';
        else if (offer.validMs < asOfMs) reason = 'expired_price';
        else if (asOfMs - offer.observedMs > maxPriceAgeDays * rsDay) {
          reason = 'stale_price';
        }
      } else {
        priceDateUnchecked.push(ingredientId);
      }
      if (!reason && offer.stockPacks !== null) {
        if (offer.stockPacks === 0) reason = 'out_of_stock';
        else if (line.packs > offer.stockPacks) {
          reason = 'insufficient_stock';
        }
      }
      if (!reason) {
        const bought = line.packs * offer.packAmount;
        const cost = line.packs * offer.pricePiasters;
        if (!Number.isSafeInteger(bought) || !Number.isSafeInteger(cost)) {
          reason = 'amount_too_large';
        } else {
          line.bought = bought;
          line.unused = bought - need;
          line.costPiasters = cost;
          totalPacks += line.packs;
          if (!Number.isSafeInteger(totalPacks)) pricedOverflow = true;
          if (!Number.isSafeInteger(pricedSubtotalPiasters + cost)) {
            pricedOverflow = true;
          } else if (!pricedOverflow) {
            pricedSubtotalPiasters += cost;
          }
        }
      }
    }
    if (reason) {
      line.priceStatus = reason;
      unpriced.push({ingredient: ingredientId, reason});
    }
    lines.push(line);
  }
  if (pricedOverflow) {
    // The priced lines alone overflow exact piasters: no total, and the
    // partial subtotal is null rather than a neighbouring float.
    pricedSubtotalPiasters = null;
    if (!unpriced.length) {
      unpriced.push({ingredient: missingIds[0], reason: 'amount_too_large'});
    }
  }

  const status = !missingIds.length
    ? 'pantry_covered'
    : unpriced.length ? 'unpriced' : 'priced';
  const totalPiasters = status === 'unpriced'
    ? null
    : status === 'pantry_covered' ? 0 : pricedSubtotalPiasters;

  const byIngredient = (map) => [...map.keys()].sort(rsCompare).map((id) => {
    const ingredient = ingredients.get(id);
    return {
      ingredient: id, ar: ingredient.ar, en: ingredient.en,
      amount: map.get(id), unit: ingredient.unit,
    };
  });
  const chosenRecipes = [...chosen.values()]
    .sort((a, b) => rsCompare(a.id, b.id))
    .map((r) => {
      const batches = r.batchesPerOccurrence * r.occurrences;
      const madeServings = batches * r.servings;
      const wantedServings = people * r.occurrences;
      return {
        recipe: r.id, ar: r.ar, en: r.en,
        occurrences: r.occurrences,
        servingsPerBatch: r.servings,
        batchesPerOccurrence: r.batchesPerOccurrence,
        batches,
        madeServings,
        surplusServings: madeServings - wantedServings,
      };
    });
  const occurrences = chosenRecipes.reduce((s, r) => s + r.occurrences, 0);

  const totalLabel = status === 'priced'
    ? {
        ar: 'إجمالي الشراء الافتراضي: ' + formatEgp(totalPiasters)
          + ' ج.م (من غير توصيل)',
        en: 'Fictional shopping total: ' + formatEgp(totalPiasters)
          + ' EGP (delivery not included)',
      }
    : status === 'pantry_covered'
      ? {
          ar: 'إجمالي الشراء الافتراضي: 0.00 ج.م — كل المكونات المطلوبة '
            + 'متغطية من الموجود عندك.',
          en: 'Fictional shopping total: 0.00 EGP — all requirements are '
            + 'covered by your pantry.',
        }
      : {
          ar: 'إجمالي الشراء الافتراضي غير متاح — فيه مكونات ناقصة من غير '
            + 'سعر افتراضي صالح، ومش هنفترض أسعار.',
          en: 'Fictional shopping total unavailable — some missing '
            + 'ingredients have no valid fictional price, and no prices '
            + 'are invented.',
        };

  return {
    syntheticOnly: true,
    fictionalPrices: true,
    status,
    asOf,
    people,
    chosenRecipes,
    requirements: byIngredient(requirements),
    pantryUsed: byIngredient(pantryUsed),
    shoppingNeeds: byIngredient(missing),
    lines,
    unpriced,
    pricedSubtotalPiasters: status === 'pantry_covered'
      ? 0 : pricedSubtotalPiasters,
    totalPiasters,
    counts: {
      chosenRecipes: occurrences,
      distinctRecipes: chosenRecipes.length,
      requiredIngredients: requirements.size,
      missingIngredients: missingIds.length,
      packs: status === 'priced' ? totalPacks : null,
    },
    diagnostics: {
      expiredPantry: byIngredient(expiredPantry),
      expiryUnchecked: byIngredient(expiryUnchecked),
      priceDateUnchecked: priceDateUnchecked.sort(rsCompare),
    },
    labels: {
      disclaimer: {
        ar: 'كل الأسعار والمبالغ افتراضية من تجربة داخلية — مش أسعار سوق حقيقية.',
        en: 'All prices and amounts are fictional, from an internal lab — '
          + 'not real market prices.',
      },
      total: totalLabel,
      summary: {
        ar: rsArCount(people, 'شخص واحد', 'شخصان', 'أشخاص', 'شخصًا')
          + ' · ' + rsArCount(occurrences, 'وصفة مختارة واحدة',
              'وصفتان مختارتان', 'وصفات مختارة', 'وصفة مختارة')
          + ' · ' + (missingIds.length === 0
              ? 'مفيش مكونات ناقصة'
              : rsArCount(missingIds.length, 'مكوّن ناقص واحد',
                  'مكوّنان ناقصان', 'مكونات ناقصة', 'مكوّنًا ناقصًا')),
        en: rsEnCount(people, 'person', 'people')
          + ' · ' + rsEnCount(occurrences, 'chosen recipe', 'chosen recipes')
          + ' · ' + (missingIds.length === 0
              ? 'no missing ingredients'
              : rsEnCount(missingIds.length, 'missing ingredient',
                  'missing ingredients')),
      },
    },
  };
}

export function buildRecipeShoppingList(input) {
  // A throwing proxy trap is malformed input with one stable code, never a
  // caller-visible arbitrary exception; our own stable codes pass through.
  try {
    return rsCompute(input);
  } catch (error) {
    if (error && RECIPE_SHOPPING_ERRORS.includes(error.code)
        && error.code === error.message) throw error;
    rsFail('invalid_recipe_shopping_input');
  }
}
