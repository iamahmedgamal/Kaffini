// Canonical ingredient taxonomy for scaling Kaffini beyond the current
// 158 recipes / 82 catalog ingredients toward 500 recipes / 1000+ products.
//
// Data lives in data/ingredient-taxonomy.json (no prices, no recipes in it).
// This module is pure logic over that document plus, optionally, the recipe
// catalog and the extracted-price rows, so coverage is always recomputed
// from source data instead of trusted from a stored summary.
//
// Core rules encoded here:
//  - A product is ingredient + subtype/form + brand + pack + seller;
//    1000+ products does not require 1000 ingredients.
//  - Generic labels (عدس, جبنة, زيت, عيش, فراخ, فلفل, cheese, oil, ...)
//    are ambiguous and never resolve silently to one canonical id.
//  - Quantities convert only inside a unit family. Count-to-mass,
//    dry-to-cooked and whole-to-boneless need a sourced yield and are
//    refused here (null), never guessed.

export function normalizeLabel(label) {
  return String(label ?? '')
    .toLowerCase()
    .replace(/[ً-ٰٟـ]/g, '') // Arabic diacritics + tatweel
    .replace(/[إأآ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/[_-]+/g, ' ')
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function buildTaxonomyIndex(doc) {
  const byId = new Map();
  const aliasToIds = new Map();
  const addAlias = (alias, id) => {
    const key = normalizeLabel(alias);
    if (!key) return;
    if (!aliasToIds.has(key)) aliasToIds.set(key, new Set());
    aliasToIds.get(key).add(id);
  };
  for (const ing of doc?.ingredients ?? []) {
    byId.set(ing.id, ing);
    addAlias(ing.id, ing.id);
    for (const lang of ['ar', 'en']) {
      addAlias(ing.names?.[lang], ing.id);
      for (const alias of ing.aliases?.[lang] ?? []) addAlias(alias, ing.id);
    }
  }
  const ambiguous = new Map();
  for (const entry of doc?.ambiguousAliases ?? []) {
    ambiguous.set(normalizeLabel(entry.alias), [...entry.candidates]);
  }
  return { doc, byId, aliasToIds, ambiguous };
}

function asIndex(docOrIndex) {
  return docOrIndex?.byId instanceof Map ? docOrIndex : buildTaxonomyIndex(docOrIndex);
}

// Resolve a raw seller/catalog label to a canonical ingredient id.
// Returns {status:'resolved', id, via} | {status:'ambiguous', candidates}
//         | {status:'unknown'}.
export function resolveIngredientLabel(docOrIndex, label) {
  const index = asIndex(docOrIndex);
  const key = normalizeLabel(label);
  // Ambiguity wins over the raw-label map: extracted labels like "lentils",
  // "cheese", "oil", "bread" and "chicken" are generic words whose rows
  // mix subtypes/forms, so resolving them silently would re-create the
  // exact misclassification the match audit documents. Specific raw
  // labels (eggs, fava_beans, cooking_oil, minced meat) still resolve.
  if (index.ambiguous.has(key)) {
    return { status: 'ambiguous', candidates: index.ambiguous.get(key) };
  }
  const rawMap = index.doc?.mapping?.extractedRawLabelToCanonical ?? {};
  if (Object.hasOwn(rawMap, label)) {
    return { status: 'resolved', id: rawMap[label], via: 'extracted_raw_label' };
  }
  const ids = index.aliasToIds.get(key);
  if (!ids?.size) return { status: 'unknown' };
  if (ids.size > 1) return { status: 'ambiguous', candidates: [...ids].sort() };
  return { status: 'resolved', id: [...ids][0], via: 'name_or_alias' };
}

export function searchTermsFor(docOrIndex, ingredientId) {
  const ing = asIndex(docOrIndex).byId.get(ingredientId);
  if (!ing) return null;
  return {
    id: ing.id,
    ar: [...(ing.sellerSearch?.ar ?? [])],
    en: [...(ing.sellerSearch?.en ?? [])],
    exclude: {
      ar: [...(ing.match?.exclude?.ar ?? [])],
      en: [...(ing.match?.exclude?.en ?? [])],
    },
    strictness: ing.match?.strictness ?? null,
    form: ing.form ?? null,
    unitFamily: ing.unitFamily,
    canonicalUnit: ing.canonicalUnit,
  };
}

export function unitFamilyOf(doc, unit) {
  const key = normalizeLabel(unit);
  for (const [family, def] of Object.entries(doc?.unitFamilies ?? {})) {
    if (Object.hasOwn(def.units ?? {}, unit)) return family;
    for (const [alias, canonical] of Object.entries(def.aliases ?? {})) {
      if (normalizeLabel(alias) === key && Object.hasOwn(def.units ?? {}, canonical)) {
        return family;
      }
    }
  }
  return null;
}

function canonicalUnit(doc, unit) {
  const key = normalizeLabel(unit);
  for (const def of Object.values(doc?.unitFamilies ?? {})) {
    if (Object.hasOwn(def.units ?? {}, unit)) return unit;
    for (const [alias, canonical] of Object.entries(def.aliases ?? {})) {
      if (normalizeLabel(alias) === key) return canonical;
    }
  }
  return null;
}

// Convert inside one unit family only; null for cross-family/unknown/pack.
export function convertQuantity(doc, quantity, fromUnit, toUnit) {
  if (!Number.isFinite(quantity)) return null;
  const from = canonicalUnit(doc, fromUnit);
  const to = canonicalUnit(doc, toUnit);
  if (!from || !to) return null;
  const fromFamily = unitFamilyOf(doc, from);
  if (!fromFamily || fromFamily !== unitFamilyOf(doc, to)) return null;
  const units = doc.unitFamilies[fromFamily].units;
  return (quantity * units[from]) / units[to];
}

// Stable identity for one seller listing. Brand/pack/seller are product
// axes, not new ingredients: this is how 178 canonical ids hold 1000+
// products without taxonomy explosion.
export function productKey({ ingredientId, subtype = '', brand = '', packQuantity = '', packUnit = '', seller = '' } = {}) {
  if (!ingredientId) return null;
  return [ingredientId, subtype, brand, packQuantity, packUnit, seller]
    .map((part) => normalizeLabel(part).replace(/\s+/g, '-'))
    .join('|');
}

// Recompute coverage from source catalog + extracted rows. The taxonomy's
// stored mapping is a snapshot; this is the check that keeps it honest.
export function coverageReport(doc, catalog, extracted) {
  const rawMap = doc?.mapping?.extractedRawLabelToCanonical ?? {};
  const toCanonical = (label) => rawMap[label] ?? label;
  const catalogIds = (catalog?.ingredients ?? []).map((i) => i.id);
  const catalogSet = new Set(catalogIds);
  const usage = new Map(catalogIds.map((id) => [id, 0]));
  let slots = 0;
  for (const recipe of catalog?.recipes ?? []) {
    for (const item of recipe.items ?? []) {
      slots += 1;
      if (usage.has(item.ingredient)) usage.set(item.ingredient, usage.get(item.ingredient) + 1);
    }
  }
  const rowsByCanonical = new Map();
  for (const row of extracted?.prices ?? []) {
    const id = toCanonical(row.ingredient);
    rowsByCanonical.set(id, (rowsByCanonical.get(id) ?? 0) + 1);
  }
  const covered = catalogIds.filter((id) => rowsByCanonical.has(id));
  const coveredSet = new Set(covered);
  const missing = catalogIds
    .filter((id) => !coveredSet.has(id))
    .sort((a, b) => usage.get(b) - usage.get(a) || a.localeCompare(b));
  let coveredSlots = 0;
  const fullyCoveredRecipeIds = [];
  for (const recipe of catalog?.recipes ?? []) {
    let all = true;
    for (const item of recipe.items ?? []) {
      if (coveredSet.has(item.ingredient)) coveredSlots += 1;
      else all = false;
    }
    if (all) fullyCoveredRecipeIds.push(recipe.id);
  }
  return {
    catalogRecipes: catalog?.recipes?.length ?? 0,
    catalogIngredients: catalogIds.length,
    extractedRows: extracted?.prices?.length ?? 0,
    extractedRawLabels: new Set((extracted?.prices ?? []).map((r) => r.ingredient)).size,
    extractedCanonicalIngredients: rowsByCanonical.size,
    coveredIngredientIds: covered,
    missingIngredientIds: missing,
    missingByRecipeUse: missing.map((id) => ({ id, recipeCount: usage.get(id) })),
    extractedOnlyIds: [...rowsByCanonical.keys()].filter((id) => !catalogSet.has(id)).sort(),
    ingredientSlotsCovered: coveredSlots,
    ingredientSlotsTotal: slots,
    fullyCoveredRecipeIds,
    rowsByCanonical: Object.fromEntries([...rowsByCanonical.entries()].sort()),
  };
}

// What to extract next: catalog ingredients with no extracted label,
// staple tier first, then recipe use. Carries the exact seller search
// terms + exclusions so a worker never searches a bare ambiguous word.
export function extractionQueue(doc, catalog, extracted) {
  const index = buildTaxonomyIndex(doc);
  const report = coverageReport(doc, catalog, extracted);
  const auditById = new Map(
    (doc?.mapping?.extractedMatchAudit ?? []).map((entry) => [entry.id, entry]),
  );
  return report.missingByRecipeUse
    .map(({ id, recipeCount }) => {
      const ing = index.byId.get(id);
      return {
        id,
        recipeCount,
        stapleTier: ing?.stapleTier ?? null,
        category: ing?.category ?? null,
        search: searchTermsFor(index, id),
        auditAction: auditById.get(id)?.action ?? null,
      };
    })
    .sort((a, b) => a.stapleTier - b.stapleTier || b.recipeCount - a.recipeCount || a.id.localeCompare(b.id));
}

export function validateTaxonomy(doc, { catalog = null, extracted = null } = {}) {
  const errors = [];
  const ingredients = doc?.ingredients ?? [];
  const categories = new Set((doc?.categories ?? []).map((c) => c.id));
  const tiers = new Set((doc?.stapleTiers ?? []).map((t) => t.tier));
  const families = new Set(Object.keys(doc?.unitFamilies ?? {}));
  const ids = new Set();
  for (const ing of ingredients) {
    if (!ing.id || ids.has(ing.id)) errors.push(`duplicate_or_missing_id:${ing.id}`);
    ids.add(ing.id);
    if (!categories.has(ing.category)) errors.push(`unknown_category:${ing.id}:${ing.category}`);
    if (!tiers.has(ing.stapleTier)) errors.push(`unknown_tier:${ing.id}:${ing.stapleTier}`);
    if (!families.has(ing.unitFamily)) errors.push(`unknown_unit_family:${ing.id}:${ing.unitFamily}`);
    for (const lang of ['ar', 'en']) {
      if (!ing.names?.[lang]) errors.push(`missing_name_${lang}:${ing.id}`);
      if (!ing.aliases?.[lang]?.length) errors.push(`missing_alias_${lang}:${ing.id}`);
      if (!ing.sellerSearch?.[lang]?.length) errors.push(`missing_seller_search_${lang}:${ing.id}`);
    }
    if (ing.status === 'expansion_candidate'
      && (ing.usage?.recipeCount !== 0 || ing.usage?.extractedRows !== 0)) {
      errors.push(`expansion_candidate_claims_use:${ing.id}`);
    }
  }
  const index = buildTaxonomyIndex(doc);
  for (const [alias, owners] of index.aliasToIds) {
    if (owners.size > 1) errors.push(`alias_collision:${alias}:${[...owners].sort().join(',')}`);
  }
  for (const entry of doc?.ambiguousAliases ?? []) {
    for (const candidate of entry.candidates) {
      if (!ids.has(candidate)) errors.push(`ambiguous_unknown_candidate:${entry.alias}:${candidate}`);
    }
  }
  if (catalog) {
    for (const ing of catalog.ingredients ?? []) {
      const tax = index.byId.get(ing.id);
      if (!tax) errors.push(`catalog_ingredient_not_in_taxonomy:${ing.id}`);
      else if (tax.status !== 'catalog') errors.push(`catalog_ingredient_wrong_status:${ing.id}`);
      else if (tax.catalogUnit !== ing.unit) errors.push(`catalog_unit_mismatch:${ing.id}`);
    }
    for (const recipe of catalog.recipes ?? []) {
      for (const item of recipe.items ?? []) {
        if (!ids.has(item.ingredient)) errors.push(`recipe_ingredient_not_in_taxonomy:${item.ingredient}`);
      }
    }
  }
  if (extracted) {
    const rawMap = doc?.mapping?.extractedRawLabelToCanonical ?? {};
    for (const row of extracted.prices ?? []) {
      const canonical = rawMap[row.ingredient] ?? row.ingredient;
      if (!ids.has(canonical)) errors.push(`extracted_label_not_in_taxonomy:${row.ingredient}`);
    }
  }
  return { ok: errors.length === 0, errors };
}
