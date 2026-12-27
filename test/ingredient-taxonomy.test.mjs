import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { CATALOG } from '../src/catalog-data.mjs';
import {
  buildTaxonomyIndex, resolveIngredientLabel, searchTermsFor,
  convertQuantity, productKey, coverageReport, extractionQueue,
  validateTaxonomy, normalizeLabel,
} from '../src/ingredient-taxonomy.mjs';

const readJson = (name) => JSON.parse(readFileSync(new URL(`../data/${name}`, import.meta.url)));
const taxonomy = readJson('ingredient-taxonomy.json');
const recipes = readJson('recipes.json');
const extracted = readJson('extracted-prices.json');
const index = buildTaxonomyIndex(taxonomy);

test('source counts: 158 recipes, 82 catalog ingredients, 291 extracted rows', () => {
  assert.deepEqual(CATALOG, recipes);
  assert.equal(recipes.recipes.length, 158);
  assert.equal(recipes.ingredients.length, 82);
  assert.equal(extracted.prices.length, 291);
  assert.equal(taxonomy.generatedFrom.commit, 'b8e30d4');
  assert.equal(taxonomy.generatedFrom.catalogRecipes, 158);
  assert.equal(taxonomy.generatedFrom.catalogIngredients, 82);
  assert.equal(taxonomy.generatedFrom.extractedRawLabels, 48);
  assert.equal(taxonomy.generatedFrom.extractedCanonicalIngredients, 45);
});

test('taxonomy scales: 178 canonical = 82 catalog + 1 extracted-only + 95 expansion', () => {
  assert.equal(taxonomy.ingredients.length, 178);
  const byStatus = {};
  for (const ing of taxonomy.ingredients) byStatus[ing.status] = (byStatus[ing.status] ?? 0) + 1;
  assert.deepEqual(byStatus, { catalog: 82, extracted_only: 1, expansion_candidate: 95 });
  assert.equal(taxonomy.categories.length, 12);
  assert.deepEqual(
    [...new Set(taxonomy.ingredients.map((i) => i.stapleTier))].sort(),
    [0, 1, 2, 3, 4],
  );
  assert.equal(taxonomy.scaling.targetRecipes, 500);
  assert.equal(taxonomy.scaling.targetProducts, 1000);
  assert.ok(taxonomy.scaling.productsPerCanonicalNeededAtTaxonomySize < 6);
  assert.equal(taxonomy.scaling.projectedSlotsAt500RecipesSameAverage, 3959.0);
});

test('every canonical ingredient has AR/EN names, aliases, seller search, category, tier, unit family', () => {
  const { ok, errors } = validateTaxonomy(taxonomy, { catalog: recipes, extracted });
  assert.deepEqual(errors, []);
  assert.equal(ok, true);
  for (const ing of taxonomy.ingredients) {
    assert.ok(ing.names.ar && ing.names.en, ing.id);
    assert.ok(ing.sellerSearch.ar.length && ing.sellerSearch.en.length, ing.id);
    assert.ok(ing.aliases.ar.length && ing.aliases.en.length, ing.id);
  }
});

test('no invented prices or recipes: taxonomy carries no price fields, expansion claims no use', () => {
  const walk = (value) => {
    if (Array.isArray(value)) return value.forEach(walk);
    if (value && typeof value === 'object') {
      for (const [key, child] of Object.entries(value)) {
        assert.notEqual(key, 'priceEgp');
        assert.notEqual(key, 'price');
        walk(child);
      }
    }
  };
  walk(taxonomy.ingredients);
  for (const ing of taxonomy.ingredients.filter((i) => i.status === 'expansion_candidate')) {
    assert.equal(ing.usage.recipeCount, 0, ing.id);
    assert.equal(ing.usage.extractedRows, 0, ing.id);
  }
  assert.equal(taxonomy.policy.noInventedPrices, true);
  assert.equal(taxonomy.policy.noInventedRecipes, true);
});

test('raw extracted labels canonicalise: 48 labels -> 45 ingredients, 44 catalog + tea', () => {
  const report = coverageReport(taxonomy, recipes, extracted);
  assert.equal(report.extractedRawLabels, 48);
  assert.equal(report.extractedCanonicalIngredients, 45);
  assert.equal(report.coveredIngredientIds.length, 44);
  assert.equal(report.missingIngredientIds.length, 38);
  assert.deepEqual(report.extractedOnlyIds, ['tea']);
  assert.deepEqual(taxonomy.mapping.catalogCoveredByExtractedLabel, report.coveredIngredientIds);
  assert.deepEqual(
    [...taxonomy.mapping.catalogMissingExtractedLabel].sort(),
    [...report.missingIngredientIds].sort(),
  );
  for (const [raw, canonical] of [
    ['eggs', 'egg'], ['fava beans', 'fava'], ['fava_beans', 'fava'],
    ['cooking_oil', 'oil'], ['minced meat', 'minced_meat'],
  ]) {
    assert.deepEqual(resolveIngredientLabel(index, raw),
      { status: 'resolved', id: canonical, via: 'extracted_raw_label' });
  }
});

test('coverage after expansion: 1058/1251 ingredient slots, 63 recipes fully label-covered', () => {
  const report = coverageReport(taxonomy, recipes, extracted);
  assert.equal(report.ingredientSlotsCovered, 1058);
  assert.equal(report.ingredientSlotsTotal, 1251);
  assert.equal(report.fullyCoveredRecipeIds.length, 63);
  // Stored snapshot matches the recomputed missing list exactly; the
  // heaviest missing ingredient is paprika, bulgur/turmeric still missing.
  assert.deepEqual(report.missingByRecipeUse,
    taxonomy.mapping.catalogMissingByRecipeUse);
  assert.deepEqual(report.missingByRecipeUse[0], { id: 'paprika', recipeCount: 20 });
  assert.ok(report.missingByRecipeUse.some(
    (entry) => entry.id === 'bulgur' && entry.recipeCount === 6));
  assert.ok(report.missingByRecipeUse.some(
    (entry) => entry.id === 'turmeric' && entry.recipeCount === 4));
});

test('ambiguous generic labels never resolve silently; specific aliases do', () => {
  for (const label of ['عدس', 'lentils', 'جبنة', 'cheese', 'زيت', 'عيش', 'فراخ', 'فلفل']) {
    assert.equal(resolveIngredientLabel(index, label).status, 'ambiguous', label);
  }
  assert.equal(resolveIngredientLabel(index, 'عدس أصفر').id, 'red_lentils');
  assert.equal(resolveIngredientLabel(index, 'عدس بني').id, 'lentils');
  assert.equal(resolveIngredientLabel(index, 'عيش بلدي').id, 'bread');
  assert.equal(resolveIngredientLabel(index, 'جبنة رومي').id, 'romy_cheese');
  assert.equal(resolveIngredientLabel(index, 'فلفل رومي').id, 'pepper');
  assert.equal(resolveIngredientLabel(index, 'فلفل أسود مطحون').id, 'black_pepper');
  assert.equal(resolveIngredientLabel(index, 'no such ingredient').status, 'unknown');
  assert.equal(normalizeLabel('  عيش   بلدي '), normalizeLabel('عيش بلدي'));
});

test('seller search terms are form-specific with exclusions for exact-form ingredients', () => {
  const bread = searchTermsFor(index, 'bread');
  assert.deepEqual(bread.ar, ['عيش بلدي']);
  assert.ok(bread.exclude.ar.includes('فينو'));
  assert.equal(bread.strictness, 'exact_form');
  const chicken = searchTermsFor(index, 'chicken');
  assert.match(chicken.ar[0], /مخلية/);
  assert.ok(chicken.exclude.en.includes('whole chicken'));
  assert.match(searchTermsFor(index, 'garlic').ar[0], /ثوم/);
  assert.equal(searchTermsFor(index, 'missing-id'), null);
});

test('extraction queue: 38 missing after expansion, tier-then-use order', () => {
  const queue = extractionQueue(taxonomy, recipes, extracted);
  assert.equal(queue.length, 38);
  assert.equal(queue[0].id, 'banana');
  assert.equal(queue[0].recipeCount, 4);
  assert.ok(queue.every((entry) => entry.search?.ar.length && entry.search?.en.length));
  assert.ok(!queue.some((entry) => ['tea', 'minced_meat', 'rice', 'garlic', 'cumin', 'lemon'].includes(entry.id)));
  assert.deepEqual(
    queue.filter((entry) => entry.auditAction === 'extract_next')
      .map((entry) => entry.id).sort(),
    ['bulgur', 'turmeric']);
  const tiers = queue.map((entry) => entry.stapleTier);
  assert.deepEqual(tiers, [...tiers].sort((a, b) => a - b));
});

test('match audit records the variant traps behind the headline 18', () => {
  const audit = new Map(taxonomy.mapping.extractedMatchAudit.map((e) => [e.id, e]));
  assert.deepEqual(audit.get('lentils').counts, { brown_named: 4, yellow_named: 5 });
  assert.deepEqual(audit.get('bread').counts, { baladi_named: 2, other_or_unknown: 7 });
  assert.equal(audit.get('chicken').counts.exact_form_named, 0);
  assert.equal(audit.get('chicken').counts.rows, 12);
  assert.ok(audit.has('cheese') && audit.has('fava') && audit.has('oil'));
});

test('unit conversion only inside a family; count-to-mass and pack guesses refused', () => {
  assert.equal(convertQuantity(taxonomy, 1, 'kg', 'g'), 1000);
  assert.equal(convertQuantity(taxonomy, 500, 'جم', 'kg'), 0.5);
  assert.equal(convertQuantity(taxonomy, 2, 'لتر', 'ml'), 2000);
  assert.equal(convertQuantity(taxonomy, 1, 'dozen', 'piece'), 12);
  assert.equal(convertQuantity(taxonomy, 1, 'kg', 'ml'), null);
  assert.equal(convertQuantity(taxonomy, 1, 'piece', 'g'), null);
  assert.equal(convertQuantity(taxonomy, 1, 'pack_with_known_count', 'piece'), null);
  assert.equal(convertQuantity(taxonomy, 1, 'tea_bag', 'g'), null);
});

test('product identity scales by brand/pack/seller, not by new ingredients', () => {
  const base = { ingredientId: 'rice', subtype: 'egyptian white', brand: 'Al Doha', packQuantity: 1, packUnit: 'kg', seller: 'Carrefour Egypt' };
  assert.equal(productKey(base), productKey({ ...base, brand: '  al   doha ' }));
  assert.notEqual(productKey(base), productKey({ ...base, packQuantity: 5 }));
  assert.notEqual(productKey(base), productKey({ ...base, seller: 'Spinneys Egypt' }));
  assert.equal(productKey({}), null);
});
