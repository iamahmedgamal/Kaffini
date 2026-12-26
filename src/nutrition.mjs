// Pure nutrition/calorie engine for Kaffini (Ahmed, 2026-12-27: per-meal
// calories, daily total, and search-an-item calories).
//
// This module never talks to the network and never invents a kcal value:
// it does no fetching and calls no AI. Values arrive already sourced
// (data/nutrition-sources.json, or a payload parsed by the pure parsers
// below from USDA FoodData Central / Open Food Facts responses that a
// separate automation fetched). Provenance is the whole point, exactly
// like src/price-book.mjs:
//
//   sourced       — kcalPer100g from a named source record
//                   (provider + sourceId + url are mandatory)
//   estimate      — kcalRangePer100g + written basis + isEstimate:true;
//                   a precise kcalPer100g on an estimate is an error
//   pending_fetch — kcalPer100g:null, with the fetch query that would
//                   resolve it. Unknown is never 0, never guessed.
//
// State matters: dry rice (365/100 g) and cooked rice (130/100 g) are
// different entries. Totals sum unrounded values and round once to
// 0.1 kcal; display labels round to whole kcal. A total with any
// unknown line is incomplete: its kcal range has max:null and its label
// says "at least", so a partial sum can never pose as the whole meal.
//
// Automation fetch design (implemented as pure URL builders + parsers;
// the actual HTTP, caching and scheduling live outside this module):
//   1. Generic ingredient -> USDA FoodData Central search
//      (dataType=Foundation,SR Legacy), human/automation picks the
//      record whose description matches the entry state (dry/cooked/
//      raw), then GET /food/{fdcId}; parseUsdaFood extracts nutrient
//      id 1008 (Energy, KCAL, per 100 g). Free api.data.gov key,
//      api_key query param, documented 1000 req/hour/IP; DEMO_KEY is
//      exploration-only (30/hour, 50/day). Cache by fdcId, refresh on
//      dataset release, diff before replacing a bundled value.
//   2. Packaged/branded item (baladi bread, white cheese, a named
//      product) -> Open Food Facts by barcode
//      GET /api/v2/product/{barcode}, fields=...nutriments, with a
//      Kaffini User-Agent; parseOpenFoodFactsProduct reads
//      nutriments['energy-kcal_100g']. energy_100g / energy-kj_100g
//      are kilojoules: converted (/4.184) and flagged kj_converted,
//      never read as kcal. ODbL: attribution + share-alike apply to
//      a derived database, so OFF rows keep their source label.
//   3. Gates before any fetched value is bundled: per-100 g basis,
//      0..1000 kcal sanity, state/description match, source id + URL
//      + retrieval date recorded, and a diff review when a refresh
//      changes a published value. A failed/absent fetch leaves the
//      entry pending_fetch — the AI/UI must not fill the gap.
//
// Top-level helper names are nt-prefixed because scripts/build-demo.mjs
// concatenates modules into one scope.

export const NUTRITION_SCHEMA = 'kaffini-nutrition-1';
export const NUTRITION_STATUSES = Object.freeze(['sourced', 'estimate', 'pending_fetch']);
export const USDA_ENERGY_NUTRIENT_ID = 1008;
export const KJ_PER_KCAL = 4.184;

export const NUTRITION_PROVIDERS = Object.freeze({
  usda_fdc: Object.freeze({
    id: 'usda_fdc', ar: 'USDA FoodData Central', en: 'USDA FoodData Central',
    licence: 'CC0 1.0', apiBase: 'https://api.nal.usda.gov/fdc/v1',
    docsUrl: 'https://fdc.nal.usda.gov/api-guide/',
  }),
  open_food_facts: Object.freeze({
    id: 'open_food_facts', ar: 'Open Food Facts', en: 'Open Food Facts',
    licence: 'ODbL 1.0', apiBase: 'https://world.openfoodfacts.org/api/v2',
    docsUrl: 'https://openfoodfacts.github.io/openfoodfacts-server/api/',
  }),
});

const ntIsObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const ntText = (v, max = 300) => {
  if (typeof v !== 'string') return null;
  const t = v.replace(/\s+/g, ' ').trim();
  return t && t.length <= max ? t : null;
};
const ntNum = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const ntRound1 = (v) => Math.round(v * 10) / 10;
const ntDate = (v) => {
  if (typeof v !== 'string') return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v.trim());
  if (!m) return null;
  const ms = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  const b = new Date(ms);
  return b.getUTCFullYear() === Number(m[1]) && b.getUTCMonth() === Number(m[2]) - 1
    && b.getUTCDate() === Number(m[3]) ? v.trim() : null;
};
function ntUrl(v) {
  if (typeof v !== 'string' || v.length > 2000) return null;
  let u;
  try { u = new URL(v.trim()); } catch { return null; }
  return (u.protocol === 'https:' || u.protocol === 'http:') && !u.username && !u.password
    ? u.href : null;
}
const ntAliases = (v) => (Array.isArray(v)
  ? [...new Set(v.map((a) => ntText(a, 120)).filter(Boolean))].slice(0, 24) : []);

// Arabic/English search folding: diacritics, tatweel, ة/ه, ي/ى, hamza
// forms and Arabic-Indic digits fold together, so «بيضه», «بيضة» and
// «بَيض» find the same entry; English folds case/punctuation/plural s.
export function normalizeNutritionQuery(q) {
  if (typeof q !== 'string') return '';
  return q
    .replace(/[ً-ٰٟـ]/g, '')
    .replace(/[إأآٱ]/g, 'ا').replace(/ة/g, 'ه').replace(/ى/g, 'ي')
    .replace(/ؤ/g, 'و').replace(/ئ/g, 'ي')
    .replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)))
    .toLowerCase()
    .replace(/[^a-z0-9؀-ۿ]+/g, ' ')
    .trim().replace(/\s+/g, ' ');
}
const ntFoldEn = (s) => normalizeNutritionQuery(s).split(' ')
  .map((w) => (w.length > 3 && w.endsWith('s') ? w.slice(0, -1) : w)).join(' ');

// Validate + normalize one raw entry. Never throws: {ok, entry, errors}.
// Unknown fields are dropped (also keeps __proto__ & friends out).
export function normalizeNutritionEntry(raw) {
  const errors = [];
  if (!ntIsObj(raw)) return {ok: false, entry: null, errors: ['not_an_object']};
  const ingredientId = ntText(raw.ingredientId, 100);
  if (!ingredientId || !/^[a-z0-9_]+$/.test(ingredientId)) errors.push('ingredient_id_invalid');
  const ar = ntText(raw.ar, 160);
  const en = ntText(raw.en, 160);
  if (!ar) errors.push('name_ar_missing');
  if (!en) errors.push('name_en_missing');
  const state = ntText(raw.state, 60) ?? 'unspecified';
  const status = NUTRITION_STATUSES.includes(raw.status) ? raw.status : null;
  if (!status) errors.push('status_unknown');

  const kcal = raw.kcalPer100g == null ? null : ntNum(raw.kcalPer100g);
  if (raw.kcalPer100g != null && (kcal === null || kcal < 0 || kcal > 1000)) {
    errors.push('kcal_out_of_range');
  }
  let range = null;
  if (raw.kcalRangePer100g != null) {
    const r = raw.kcalRangePer100g;
    if (ntIsObj(r) && ntNum(r.min) !== null && ntNum(r.max) !== null
        && r.min >= 0 && r.max <= 1000 && r.min <= r.max) {
      range = Object.freeze({min: r.min, max: r.max});
    } else errors.push('kcal_range_invalid');
  }

  let source = null;
  if (raw.source != null) {
    const s = ntIsObj(raw.source) ? raw.source : {};
    const provider = NUTRITION_PROVIDERS[s.provider] ? s.provider : null;
    const sourceId = ntText(s.sourceId, 120);
    const sourceName = ntText(s.sourceName, 300);
    const url = ntUrl(s.url);
    const retrievedAt = s.retrievedAt == null ? null : ntDate(s.retrievedAt);
    if (!provider) errors.push('source_provider_unknown');
    if (!sourceId) errors.push('source_id_missing');
    if (!sourceName) errors.push('source_name_missing');
    if (!url) errors.push('source_url_invalid');
    if (s.retrievedAt != null && !retrievedAt) errors.push('source_date_invalid');
    if (provider && sourceId && sourceName && url) {
      source = Object.freeze({provider, sourceId, sourceName,
        dataset: ntText(s.dataset, 120), url, retrievedAt,
        energySource: ntText(s.energySource, 60)});
    }
  }

  const basisAr = ntText(raw.estimateBasisAr, 500);
  const basisEn = ntText(raw.estimateBasisEn, 500);
  if (status === 'sourced') {
    if (kcal === null) errors.push('sourced_kcal_missing');
    if (range) errors.push('sourced_range_forbidden');
    if (!source) errors.push('sourced_source_missing');
  } else if (status === 'estimate') {
    if (kcal !== null) errors.push('estimate_precise_kcal_forbidden');
    if (!range) errors.push('estimate_range_missing');
    if (!basisAr || !basisEn) errors.push('estimate_basis_missing');
    if (!source) errors.push('estimate_source_missing');
  } else if (status === 'pending_fetch') {
    if (kcal !== null || range) errors.push('pending_kcal_forbidden');
  }

  const typicalUnitGrams = raw.typicalUnitGrams == null ? null : ntNum(raw.typicalUnitGrams);
  if (raw.typicalUnitGrams != null
      && (typicalUnitGrams === null || typicalUnitGrams <= 0 || typicalUnitGrams > 5000)) {
    errors.push('typical_unit_invalid');
  }
  let fetchQuery = null;
  if (ntIsObj(raw.fetchQuery)) {
    fetchQuery = Object.freeze({
      usdaSearch: ntText(raw.fetchQuery.usdaSearch, 200),
      openFoodFactsSearch: ntText(raw.fetchQuery.openFoodFactsSearch, 200),
      barcode: ntText(raw.fetchQuery.barcode, 32),
      noteAr: ntText(raw.fetchQuery.noteAr, 500),
      noteEn: ntText(raw.fetchQuery.noteEn, 500),
    });
  }
  if (status === 'pending_fetch' && !fetchQuery?.usdaSearch
      && !fetchQuery?.openFoodFactsSearch && !fetchQuery?.barcode) {
    errors.push('pending_fetch_query_missing');
  }
  if (errors.length) return {ok: false, entry: null, errors};
  return {ok: true, errors: [], entry: Object.freeze({
    ingredientId, ar, en, state, status,
    kcalPer100g: status === 'sourced' ? kcal : null,
    kcalRangePer100g: status === 'estimate' ? range : null,
    isEstimate: status === 'estimate',
    estimateBasisAr: basisAr, estimateBasisEn: basisEn,
    aliasesAr: Object.freeze(ntAliases(raw.aliasesAr)),
    aliasesEn: Object.freeze(ntAliases(raw.aliasesEn)),
    typicalUnitGrams,
    typicalUnitAr: ntText(raw.typicalUnitAr, 120),
    typicalUnitEn: ntText(raw.typicalUnitEn, 120),
    source, fetchQuery,
  })};
}

export function createNutritionBook(rawEntries = []) {
  const entries = [];
  const rejected = [];
  const seen = new Set();
  (Array.isArray(rawEntries) ? rawEntries.slice(0, 5000) : []).forEach((raw, index) => {
    const r = normalizeNutritionEntry(raw);
    if (!r.ok) { rejected.push({index, errors: r.errors}); return; }
    if (seen.has(r.entry.ingredientId)) {
      rejected.push({index, errors: ['duplicate_ingredient_id']});
      return;
    }
    seen.add(r.entry.ingredientId);
    entries.push(r.entry);
  });
  return Object.freeze({schema: NUTRITION_SCHEMA,
    entries: Object.freeze(entries), rejected: Object.freeze(rejected)});
}

const ntEntriesOf = (bookOrEntries) => (Array.isArray(bookOrEntries)
  ? createNutritionBook(bookOrEntries).entries
  : (bookOrEntries?.entries ?? []));
const ntById = (bookOrEntries) => new Map(
  ntEntriesOf(bookOrEntries).map((e) => [e.ingredientId, e]));

// Per-100 g range for an entry, or null when honestly unknown.
export function kcalRangePer100g(entry) {
  if (!ntIsObj(entry)) return null;
  if (entry.status === 'sourced' && ntNum(entry.kcalPer100g) !== null) {
    return {min: entry.kcalPer100g, max: entry.kcalPer100g};
  }
  if (entry.status === 'estimate' && ntIsObj(entry.kcalRangePer100g)) {
    return {min: entry.kcalRangePer100g.min, max: entry.kcalRangePer100g.max};
  }
  return null;
}

const ntFmtRange = (range, lang) => {
  if (!range) return lang === 'ar' ? 'السعرات غير معروفة لسه' : 'calories not known yet';
  const lo = Math.round(range.min);
  if (range.max === null) {
    return lang === 'ar' ? `على الأقل ${lo} سعرة` : `at least ${lo} kcal`;
  }
  const hi = Math.round(range.max);
  if (lo === hi) return lang === 'ar' ? `${lo} سعرة` : `${lo} kcal`;
  return lang === 'ar' ? `${lo}–${hi} سعرة` : `${lo}–${hi} kcal`;
};

// Source label for one entry; no surface may show a cleaner number
// than its provenance (estimate/pending words travel with the value).
export function nutritionLabel(entry, opts = {}) {
  const lang = opts.lang === 'en' ? 'en' : 'ar';
  const ar = lang === 'ar';
  if (!ntIsObj(entry)) return ar ? 'صنف غير معروف' : 'Unknown item';
  const name = ar ? entry.ar : entry.en;
  const range = kcalRangePer100g(entry);
  if (!range) {
    const note = ar ? entry.fetchQuery?.noteAr : entry.fetchQuery?.noteEn;
    return `${name}: ${ntFmtRange(null, lang)}${note ? ' — ' + note : ''}`;
  }
  const per = ar ? 'لكل 100 جم' : 'per 100 g';
  const src = entry.source
    ? ` · ${NUTRITION_PROVIDERS[entry.source.provider]?.[lang] ?? entry.source.provider}`
      + ` ${entry.source.sourceId}`
    : '';
  const est = entry.isEstimate ? (ar ? ' (تقدير)' : ' (estimate)') : '';
  const basis = entry.isEstimate
    ? ' — ' + (ar ? entry.estimateBasisAr : entry.estimateBasisEn) : '';
  const url = opts.surface === 'share' && entry.source?.url ? ` · ${entry.source.url}` : '';
  return `${name}: ${ntFmtRange(range, lang)} ${per}${est}${src}${basis}${url}`;
}

// Search an item's calories by Arabic or English name/alias.
// Deterministic ranking: exact name/alias > prefix > substring >
// all-tokens; ties by ingredientId. Pending items still surface,
// labelled unknown — hiding them would invite an invented answer.
export function searchNutrition(bookOrEntries, query, opts = {}) {
  const q = normalizeNutritionQuery(query);
  const qEn = ntFoldEn(query ?? '');
  const limit = Number.isSafeInteger(opts.limit) && opts.limit > 0
    ? Math.min(opts.limit, 50) : 10;
  if (!q) return [];
  const scored = [];
  for (const entry of ntEntriesOf(bookOrEntries)) {
    const names = [entry.ar, entry.en, ...entry.aliasesAr, ...entry.aliasesEn];
    let score = null;
    for (const name of names) {
      const n = normalizeNutritionQuery(name);
      const nEn = ntFoldEn(name);
      let s = null;
      if (n === q || nEn === qEn) s = 0;
      else if (n.startsWith(q) || nEn.startsWith(qEn)) s = 1;
      else if (n.includes(q) || nEn.includes(qEn)) s = 2;
      else if (q.split(' ').every((t) => n.includes(t))
        || qEn.split(' ').every((t) => nEn.includes(t))) s = 3;
      if (s !== null && (score === null || s < score)) score = s;
    }
    if (score !== null) scored.push({entry, score});
  }
  scored.sort((a, b) => a.score - b.score
    || (a.entry.ingredientId < b.entry.ingredientId ? -1 : 1));
  return scored.slice(0, limit).map(({entry, score}) => ({
    entry, score,
    kcalPer100g: entry.kcalPer100g,
    kcalRangePer100g: kcalRangePer100g(entry),
    isEstimate: entry.isEstimate,
    known: kcalRangePer100g(entry) !== null,
    labels: {ar: nutritionLabel(entry, {lang: 'ar'}),
      en: nutritionLabel(entry, {lang: 'en'})},
  }));
}

// Grams for one amount spec. Conversions are never assumed: ml needs
// an explicit densityGPerMl, a piece needs gramsPerUnit or the entry's
// sourced typicalUnitGrams (flagged as a typical-weight estimate).
function ntGrams(entry, spec) {
  if (!ntIsObj(spec)) return {grams: null, error: 'amount_missing'};
  if (ntNum(spec.grams) !== null) {
    return spec.grams >= 0 && spec.grams <= 100000
      ? {grams: spec.grams} : {grams: null, error: 'amount_out_of_range'};
  }
  const amount = ntNum(spec.amount);
  const unit = spec.unit ?? 'g';
  if (amount === null || amount < 0) return {grams: null, error: 'amount_invalid'};
  if (unit === 'g') return {grams: amount};
  if (unit === 'kg') return {grams: amount * 1000};
  if (unit === 'ml' || unit === 'l') {
    const density = ntNum(spec.densityGPerMl);
    if (density === null || density <= 0) {
      return {grams: null, error: 'density_missing_for_ml'};
    }
    return {grams: amount * (unit === 'l' ? 1000 : 1) * density};
  }
  if (unit === 'unit' || unit === 'piece') {
    const per = ntNum(spec.gramsPerUnit) ?? entry?.typicalUnitGrams ?? null;
    if (per === null || per <= 0) return {grams: null, error: 'grams_per_unit_missing'};
    return {grams: amount * per,
      typicalUnitUsed: ntNum(spec.gramsPerUnit) === null};
  }
  return {grams: null, error: 'unit_unknown'};
}

// Calories for one ingredient amount: {ingredientId, grams} or
// {ingredientId, amount, unit, gramsPerUnit?, densityGPerMl?}.
export function ingredientCalories(bookOrEntries, spec, opts = {}) {
  const byId = ntById(bookOrEntries);
  const entry = ntIsObj(spec) ? byId.get(spec.ingredientId) ?? null : null;
  const base = {ingredientId: spec?.ingredientId ?? null, entry,
    grams: null, kcal: null, known: false, isEstimate: false,
    typicalUnitUsed: false, error: null};
  if (!entry) return {...base, error: 'ingredient_unknown'};
  const g = ntGrams(entry, spec);
  if (g.grams === null) return {...base, error: g.error};
  const range = kcalRangePer100g(entry);
  if (!range) {
    return {...base, grams: g.grams, error: 'kcal_pending_fetch',
      typicalUnitUsed: Boolean(g.typicalUnitUsed),
      labels: {ar: nutritionLabel(entry, {lang: 'ar'}),
        en: nutritionLabel(entry, {lang: 'en'})}};
  }
  const kcal = {min: ntRound1(range.min * g.grams / 100),
    max: ntRound1(range.max * g.grams / 100)};
  const isEstimate = entry.isEstimate || Boolean(g.typicalUnitUsed);
  const label = (lang) => {
    const name = lang === 'ar' ? entry.ar : entry.en;
    const unitNote = g.typicalUnitUsed
      ? (lang === 'ar'
        ? ` (${entry.typicalUnitAr ?? 'وحدة تقريبية'}: ${entry.typicalUnitGrams} جم)`
        : ` (${entry.typicalUnitEn ?? 'typical unit'}: ${entry.typicalUnitGrams} g)`)
      : ` (${ntRound1(g.grams)} ${lang === 'ar' ? 'جم' : 'g'})`;
    return `${name}${unitNote}: ${ntFmtRange(kcal, lang)}`
      + (isEstimate ? (lang === 'ar' ? ' (تقدير)' : ' (estimate)') : '');
  };
  return {...base, grams: g.grams, kcal, known: true, isEstimate,
    typicalUnitUsed: Boolean(g.typicalUnitUsed),
    labels: {ar: label('ar'), en: label('en')}};
}

// Sum calorie lines. Unknown lines keep the total incomplete with
// max:null; knownMin is the honest "at least" figure.
function ntSumLines(lines) {
  let min = 0;
  let max = 0;
  let complete = true;
  let isEstimate = false;
  const missing = [];
  for (const line of lines) {
    if (line.isEstimate) isEstimate = true;
    if (line.kcal) {
      // A partial line (known minimum, max:null) still contributes its
      // honest "at least" minimum; it just keeps the total incomplete.
      min += line.kcal.min;
      if (line.known && line.kcal.max !== null) max += line.kcal.max;
      else { complete = false; missing.push(line.ingredientId); }
    } else { complete = false; missing.push(line.ingredientId); }
  }
  return {kcal: {min: ntRound1(min), max: complete ? ntRound1(max) : null},
    complete, isEstimate, missing};
}
const ntTotalLabels = (sum, lang, whatAr, whatEn) => {
  const what = lang === 'ar' ? whatAr : whatEn;
  return `${what}: ${ntFmtRange(sum.kcal, lang)}`
    + (sum.isEstimate ? (lang === 'ar' ? ' (فيه تقدير)' : ' (includes an estimate)') : '')
    + (!sum.complete
      ? (lang === 'ar' ? ` — ناقص: ${sum.missing.join('، ')}`
        : ` — missing: ${sum.missing.join(', ')}`)
      : '');
};

// Recipe / meal calories with serving scaling.
// recipe: {id?, ar?, en?, servings (base, default 1), ingredients:[spec]}
// opts:   {servings (target; default base), servingsPerMeal (default 1)}
// Per-serving divides the scaled total; per-meal is servingsPerMeal
// servings (one person's plate). Scaling multiplies ingredient grams,
// so a 4-serving recipe cooked for 6 scales every line by 1.5.
export function recipeCalories(bookOrEntries, recipe, opts = {}) {
  const baseServings = ntNum(recipe?.servings) > 0 ? recipe.servings : 1;
  const targetServings = ntNum(opts.servings) > 0 ? opts.servings : baseServings;
  const servingsPerMeal = ntNum(opts.servingsPerMeal) > 0 ? opts.servingsPerMeal : 1;
  const scale = targetServings / baseServings;
  const specs = Array.isArray(recipe?.ingredients) ? recipe.ingredients : [];
  const lines = specs.map((spec) => {
    const g = ntIsObj(spec) && ntNum(spec.grams) !== null
      ? {...spec, grams: spec.grams * scale}
      : ntIsObj(spec) && ntNum(spec.amount) !== null
        ? {...spec, amount: spec.amount * scale}
        : spec;
    return ingredientCalories(bookOrEntries, g, opts);
  });
  const total = ntSumLines(lines);
  const divide = (sum, by) => ({
    kcal: {min: ntRound1(sum.kcal.min / by),
      max: sum.kcal.max === null ? null : ntRound1(sum.kcal.max / by)},
    complete: sum.complete, isEstimate: sum.isEstimate, missing: sum.missing,
  });
  const perServing = divide(total, targetServings);
  const perMeal = divide(total, targetServings / servingsPerMeal);
  return {
    recipeId: recipe?.id ?? null, baseServings, servings: targetServings,
    servingsPerMeal, scale, lines, total, perServing, perMeal,
    labels: {
      ar: {total: ntTotalLabels(total, 'ar', 'إجمالي الوصفة', 'Recipe total'),
        perServing: ntTotalLabels(perServing, 'ar', 'للفرد', 'Per serving'),
        perMeal: ntTotalLabels(perMeal, 'ar', 'للوجبة', 'Per meal')},
      en: {total: ntTotalLabels(total, 'en', 'إجمالي الوصفة', 'Recipe total'),
        perServing: ntTotalLabels(perServing, 'en', 'للفرد', 'Per serving'),
        perMeal: ntTotalLabels(perMeal, 'en', 'للوجبة', 'Per meal')},
    },
  };
}

// One meal = a recipe (scaled) or a bare ingredient list.
// meal: {id?, ar?, en?, recipe?, ingredients?, servings?, servingsPerMeal?}
export function mealCalories(bookOrEntries, meal, opts = {}) {
  const recipe = meal?.recipe
    ?? {id: meal?.id, servings: meal?.servings ?? 1,
      ingredients: meal?.ingredients ?? []};
  const r = recipeCalories(bookOrEntries, recipe, {
    servings: meal?.servings ?? opts.servings,
    servingsPerMeal: meal?.servingsPerMeal ?? opts.servingsPerMeal,
  });
  return {mealId: meal?.id ?? null, ar: meal?.ar ?? null, en: meal?.en ?? null,
    ...r, kcal: r.perMeal.kcal, complete: r.perMeal.complete,
    isEstimate: r.perMeal.isEstimate, missing: r.perMeal.missing};
}

// Daily total across meals. day: {meals:[meal]} or [meal].
// The daily figure sums each meal's per-meal (one plate) calories.
export function dayCalories(bookOrEntries, day, opts = {}) {
  const meals = (Array.isArray(day) ? day : day?.meals ?? [])
    .map((meal) => mealCalories(bookOrEntries, meal, opts));
  const total = ntSumLines(meals.map((m) => ({
    ingredientId: m.mealId ?? 'meal', known: m.complete,
    kcal: m.kcal, isEstimate: m.isEstimate,
  })));
  // A partial meal contributes its known minimum and keeps the day
  // incomplete; missing names the meal, its lines name the ingredient.
  total.missing = meals.filter((m) => !m.complete)
    .map((m) => m.mealId ?? 'meal');
  return {meals, total, kcal: total.kcal, complete: total.complete,
    isEstimate: total.isEstimate, missing: total.missing,
    labels: {ar: ntTotalLabels(total, 'ar', 'إجمالي اليوم', 'Daily total'),
      en: ntTotalLabels(total, 'en', 'إجمالي اليوم', 'Daily total')}};
}

// --- Automation fetch design: pure URL builders + payload parsers ---
// Keys are supplied by the caller's secret store, never hard-coded or
// logged here; builders default to a placeholder so a built URL in a
// test/log cannot leak a real key.

export function buildUsdaFoodUrl(fdcId, opts = {}) {
  if (!Number.isSafeInteger(fdcId) || fdcId <= 0) return null;
  const key = ntText(opts.apiKey, 200) ?? 'YOUR_API_KEY';
  return `https://api.nal.usda.gov/fdc/v1/food/${fdcId}`
    + `?format=abridged&api_key=${encodeURIComponent(key)}`;
}

export function buildUsdaSearchUrl(query, opts = {}) {
  const q = ntText(query, 200);
  if (!q) return null;
  const key = ntText(opts.apiKey, 200) ?? 'YOUR_API_KEY';
  const types = Array.isArray(opts.dataTypes) && opts.dataTypes.length
    ? opts.dataTypes : ['Foundation', 'SR Legacy'];
  const pageSize = Number.isSafeInteger(opts.pageSize)
    ? Math.min(Math.max(opts.pageSize, 1), 200) : 25;
  return 'https://api.nal.usda.gov/fdc/v1/foods/search'
    + `?query=${encodeURIComponent(q)}`
    + `&dataType=${encodeURIComponent(types.join(','))}`
    + `&pageSize=${pageSize}&api_key=${encodeURIComponent(key)}`;
}

export function buildOpenFoodFactsProductUrl(barcode, opts = {}) {
  const code = ntText(barcode, 32);
  if (!code || !/^[0-9]{6,14}$/.test(code)) return null;
  const fields = ntText(opts.fields, 300)
    ?? 'code,product_name,product_name_ar,product_name_en,brands,quantity,serving_size,nutriments,completeness';
  return `https://world.openfoodfacts.org/api/v2/product/${code}`
    + `?fields=${encodeURIComponent(fields)}`;
}

export function buildOpenFoodFactsSearchUrl(query, opts = {}) {
  const q = ntText(query, 200);
  if (!q) return null;
  const pageSize = Number.isSafeInteger(opts.pageSize)
    ? Math.min(Math.max(opts.pageSize, 1), 100) : 20;
  return 'https://world.openfoodfacts.org/cgi/search.pl'
    + `?search_terms=${encodeURIComponent(q)}&search_simple=1&action=process`
    + `&json=1&page_size=${pageSize}`
    + '&fields=code,product_name,brands,nutriments,completeness';
}

// Parse a USDA food payload (full or abridged) into a sourced entry.
// Energy is nutrient id 1008 in KCAL per 100 g; a kJ-only record is
// converted and flagged, anything else is rejected — never guessed.
export function parseUsdaFood(payload, meta = {}) {
  if (!ntIsObj(payload) || !Number.isSafeInteger(payload.fdcId)) {
    return {ok: false, entry: null, errors: ['usda_payload_invalid']};
  }
  const nutrients = Array.isArray(payload.foodNutrients) ? payload.foodNutrients : [];
  let kcal = null;
  let kj = null;
  for (const n of nutrients) {
    const id = n?.nutrient?.id ?? n?.nutrientId;
    const unit = String(n?.nutrient?.unitName ?? n?.unitName ?? '').toUpperCase();
    const amount = ntNum(n?.amount ?? n?.value);
    if (amount === null) continue;
    if (id === USDA_ENERGY_NUTRIENT_ID && unit === 'KCAL') kcal = amount;
    else if (unit === 'KJ' && /energy/i.test(n?.nutrient?.name ?? n?.nutrientName ?? '')) {
      kj = amount;
    }
  }
  let energySource = 'declared_kcal';
  if (kcal === null && kj !== null) {
    kcal = ntRound1(kj / KJ_PER_KCAL);
    energySource = 'kj_converted';
  }
  if (kcal === null) return {ok: false, entry: null, errors: ['usda_energy_missing']};
  return normalizeNutritionEntry({
    ingredientId: meta.ingredientId,
    ar: meta.ar, en: meta.en ?? payload.description,
    state: meta.state, status: 'sourced', kcalPer100g: kcal,
    aliasesAr: meta.aliasesAr, aliasesEn: meta.aliasesEn,
    typicalUnitGrams: meta.typicalUnitGrams,
    typicalUnitAr: meta.typicalUnitAr, typicalUnitEn: meta.typicalUnitEn,
    source: {provider: 'usda_fdc', sourceId: String(payload.fdcId),
      sourceName: payload.description, dataset: payload.dataType,
      url: `https://fdc.nal.usda.gov/food-details/${payload.fdcId}/nutrients`,
      retrievedAt: meta.retrievedAt, energySource},
  });
}

// Parse an Open Food Facts product payload into a sourced entry.
// status must be 1; energy-kcal_100g is the value, kJ fields convert
// with a flag. Crowd-sourced label data keeps its OFF source label.
export function parseOpenFoodFactsProduct(payload, meta = {}) {
  if (!ntIsObj(payload) || payload.status !== 1 || !ntIsObj(payload.product)) {
    return {ok: false, entry: null, errors: ['off_product_not_found']};
  }
  const p = payload.product;
  const code = ntText(p.code ?? payload.code, 32);
  const nutriments = ntIsObj(p.nutriments) ? p.nutriments : {};
  let kcal = ntNum(nutriments['energy-kcal_100g']);
  let energySource = 'declared_kcal';
  if (kcal === null) {
    const kj = ntNum(nutriments['energy-kj_100g'] ?? nutriments['energy_100g']);
    if (kj !== null) { kcal = ntRound1(kj / KJ_PER_KCAL); energySource = 'kj_converted'; }
  }
  if (!code) return {ok: false, entry: null, errors: ['off_barcode_missing']};
  if (kcal === null) return {ok: false, entry: null, errors: ['off_energy_missing']};
  return normalizeNutritionEntry({
    ingredientId: meta.ingredientId,
    ar: meta.ar ?? p.product_name_ar, en: meta.en ?? p.product_name_en ?? p.product_name,
    state: meta.state ?? 'ready_to_eat', status: 'sourced', kcalPer100g: kcal,
    aliasesAr: meta.aliasesAr, aliasesEn: meta.aliasesEn,
    source: {provider: 'open_food_facts', sourceId: code,
      sourceName: [p.brands, p.product_name].filter(Boolean).join(' — ') || code,
      dataset: 'Open Food Facts product',
      url: `https://world.openfoodfacts.org/product/${code}`,
      retrievedAt: meta.retrievedAt, energySource},
  });
}

// Ordered fetch plan for one entry: what the automation should request,
// in what order, and the gates a result must pass before bundling.
export function nutritionFetchPlan(entry, opts = {}) {
  if (!ntIsObj(entry)) return null;
  const steps = [];
  if (entry.source?.provider === 'usda_fdc' && /^\d+$/.test(entry.source.sourceId)) {
    steps.push({provider: 'usda_fdc', action: 'refresh_by_id',
      url: buildUsdaFoodUrl(Number(entry.source.sourceId), opts),
      cacheKey: `usda_fdc:${entry.source.sourceId}`});
  }
  if (entry.fetchQuery?.barcode) {
    steps.push({provider: 'open_food_facts', action: 'product_by_barcode',
      url: buildOpenFoodFactsProductUrl(entry.fetchQuery.barcode),
      headers: {'User-Agent': opts.userAgent ?? 'Kaffini/0.1 (contact@example.com)'},
      cacheKey: `open_food_facts:${entry.fetchQuery.barcode}`});
  }
  if (entry.fetchQuery?.usdaSearch) {
    steps.push({provider: 'usda_fdc', action: 'search_generic',
      url: buildUsdaSearchUrl(entry.fetchQuery.usdaSearch, opts),
      then: 'pick the record whose description matches the entry state, then refresh_by_id'});
  }
  if (entry.fetchQuery?.openFoodFactsSearch) {
    steps.push({provider: 'open_food_facts', action: 'search_packaged',
      url: buildOpenFoodFactsSearchUrl(entry.fetchQuery.openFoodFactsSearch),
      headers: {'User-Agent': opts.userAgent ?? 'Kaffini/0.1 (contact@example.com)'},
      then: 'pick a specific product/barcode; never average search results into a generic value'});
  }
  return {ingredientId: entry.ingredientId, status: entry.status, steps,
    gates: ['per_100g_basis', 'kcal_0_to_1000', 'state_description_match',
      'source_id_url_date_recorded', 'diff_review_on_change',
      'failure_leaves_pending_never_ai_filled']};
}

// Coverage honesty for a book: how many entries are sourced / estimate
// / pending, so a UI or report can say exactly what is proven.
export function nutritionCoverage(bookOrEntries) {
  const entries = ntEntriesOf(bookOrEntries);
  const counts = {total: entries.length, sourced: 0, estimate: 0, pending_fetch: 0};
  for (const e of entries) counts[e.status] += 1;
  return {...counts,
    pendingIds: entries.filter((e) => e.status === 'pending_fetch')
      .map((e) => e.ingredientId),
    estimateIds: entries.filter((e) => e.status === 'estimate')
      .map((e) => e.ingredientId)};
}

// Deterministic serialization (entries sorted by ingredientId).
export function serializeNutritionBook(bookOrEntries, opts = {}) {
  const entries = [...ntEntriesOf(bookOrEntries)]
    .sort((a, b) => (a.ingredientId < b.ingredientId ? -1 : 1));
  return JSON.stringify({schema: NUTRITION_SCHEMA, entries}, null,
    opts.pretty ? 2 : 0);
}

export function deserializeNutritionBook(json) {
  let data = json;
  if (typeof json === 'string') {
    if (json.length > 5_000_000) {
      return {ok: false, book: createNutritionBook([]), errors: ['too_large']};
    }
    try { data = JSON.parse(json); } catch {
      return {ok: false, book: createNutritionBook([]), errors: ['not_json']};
    }
  }
  if (!ntIsObj(data) || !Array.isArray(data.entries)
      || (data.schema !== NUTRITION_SCHEMA
        && data.schema !== 'kaffini-nutrition-sources-1')) {
    return {ok: false, book: createNutritionBook([]), errors: ['schema_mismatch']};
  }
  const book = createNutritionBook(data.entries);
  return {ok: book.rejected.length === 0,
    errors: book.rejected.length ? ['entries_rejected'] : [], book};
}
