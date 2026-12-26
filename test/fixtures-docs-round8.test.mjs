// Fixtures/docs/evidence locks (round 8, lane I). The synthetic fixture
// file is lean (only ingredients each recipe uses), covers-tagged, and
// grown with boundary cases; README recipe/fixture counts are derived
// from the data files, never trusted as prose; dom-snapshot re-solves
// every fixture case as an evidence gate. All prices/stores/dates in
// every case are fictional. Nothing here is visual proof.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {spawnSync} from 'node:child_process';
import {cpSync, mkdtempSync, readFileSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {solveMealBudget} from '../src/engine.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const read = rel => readFileSync(path.join(root, rel), 'utf8');
const readme = read('README.md');
const catalog = JSON.parse(read('data/recipes.json'));
const fixtures = JSON.parse(read('data/synthetic-fixtures.json'));
const byName = new Map(fixtures.cases.map(c => [c.name, c]));

test('README recipe counts are derived from data/recipes.json (36 = 35 + 1)', () => {
  const mains = catalog.recipes.filter(r => r.recipeRole === 'main');
  const light = catalog.recipes.filter(r => r.recipeRole === 'light');
  assert.equal(catalog.recipes.length, 36);
  assert.equal(mains.length, 35);
  assert.equal(light.length, 1);
  assert.equal(catalog.ingredients.length, 33);
  const split = ['breakfast', 'lunch', 'dinner']
    .map(meal => mains.filter(r => r.meals.includes(meal)).length);
  assert.deepEqual(split, [14, 21, 35]);
  // Every count the README states must be the derived one.
  assert.match(readme, /holds 36\s+original bilingual recipe drafts \(35 main-meal/);
  assert.match(readme, /catalog 36 total \(35 mains \+ 1 light\)/);
  assert.match(readme, /35 mains split 14 breakfast \/ 21 lunch \/ 35 dinner/);
  assert.match(readme, /\| `data\/recipes\.json` \| 36 original unpriced recipe drafts, 33 ingredients \|/);
  assert.match(readme, /\*\*Round 7\*\* \(`c160ec6`\)/);
  // No stale catalog total may survive in the features/layout prose
  // (round-by-round history above legitimately cites older totals).
  const features = readme.split('## Features on this branch')[1]
    .split('## Roadmap')[0];
  assert.doesNotMatch(features, /32 total|31 mains|24 unpriced|32 recipes/);
});

test('README fixture-case count matches the JSON file', () => {
  assert.equal(fixtures.cases.length, 21);
  assert.match(readme,
    new RegExp(`${fixtures.cases.length} fictional synthetic fixture cases`));
  assert.match(readme,
    new RegExp(`all ${fixtures.cases.length} synthetic fixture cases`));
  assert.match(fixtures.coverageNote, /fictional/);
  assert.match(fixtures.coverageNote, /never a market price/);
});

test('every fixture case is lean, covers-tagged, and fictional-only', () => {
  const allTags = new Set();
  for (const fixtureCase of fixtures.cases) {
    const model = fixtureCase.model;
    const used = new Set(model.recipes
      .flatMap(r => r.items.map(i => i.ingredient)));
    // Lean: no unused ingredient rows hiding what the case exercises.
    assert.deepEqual(model.ingredients.map(i => i.id).sort(),
      [...used].sort(), fixtureCase.name);
    for (const store of model.stores) {
      assert.equal(store.id, 'synthetic_only', fixtureCase.name);
      for (const offer of store.offers) {
        assert.ok(used.has(offer.ingredient),
          `${fixtureCase.name}: offer for unused ${offer.ingredient}`);
        if (offer.pricePiasters != null)
          assert.equal(offer.pricePiasters % 100, 0,
            `${fixtureCase.name}: invented prices stay round`);
      }
    }
    for (const lot of model.pantry)
      assert.ok(used.has(lot.ingredient), fixtureCase.name);
    assert.ok(Array.isArray(fixtureCase.covers)
      && fixtureCase.covers.length >= 1
      && fixtureCase.covers.length <= 3, fixtureCase.name);
    assert.equal(new Set(fixtureCase.covers).size,
      fixtureCase.covers.length, fixtureCase.name);
    for (const tag of fixtureCase.covers) {
      assert.match(tag, /^[a-z]+(?:-[a-z]+)*$/, tag);
      allTags.add(tag);
    }
    const actual = solveMealBudget(model);
    for (const [key, value] of Object.entries(fixtureCase.expected))
      assert.deepEqual(actual[key], value, `${fixtureCase.name}:${key}`);
  }
  // The coverage taxonomy must keep naming every behaviour the file
  // exists to pin; dropping a case drops its tag and fails here.
  for (const tag of ['whole-pack', 'pantry', 'pantry-only', 'zero-cost',
    'pantry-expired', 'budget-boundary', 'budget-gap', 'batch-ceiling',
    'delivery', 'order-minimum', 'stale-price', 'expired-price',
    'incomplete-offer', 'unknown-price', 'out-of-stock',
    'allergy-known', 'allergy-unknown-metadata', 'dislike', 'equipment',
    'meal-slot', 'no-auto-reuse', 'multi-slot'])
    assert.ok(allTags.has(tag), `missing covers tag: ${tag}`);
});

test('round-8 boundary cases pin exact solver semantics', () => {
  const exact = solveMealBudget(
    byName.get('exact budget boundary fictional').model);
  assert.equal(exact.status, 'within_budget');
  assert.equal(exact.budgetGapPiasters, 0);

  const below = solveMealBudget(
    byName.get('one piaster below fictional minimum').model);
  assert.equal(below.status, 'over_budget');
  assert.equal(below.budgetGapPiasters, 1);
  assert.equal(below.best.plan.length, 1, 'plan still shown, gap exact');

  const pantryOnly = solveMealBudget(byName.get(
    'pantry only zero fictional no delivery or minimum').model);
  assert.equal(pantryOnly.minimumFeasiblePiasters, 0);
  assert.equal(pantryOnly.best.carts.length, 0,
    'no delivery/minimum invented for a basket that buys nothing');

  const ceil = solveMealBudget(
    byName.get('three people ceil batch fictional').model);
  assert.equal(ceil.best.plan[0].batches, 2, '3 people / 2 servings ceils');
  assert.equal(ceil.minimumFeasiblePiasters, 3200);

  const expired = solveMealBudget(
    byName.get('expired fictional price not computable').model);
  assert.ok(expired.diagnostics.unavailableOffers
    .every(o => o.reason === 'expired_price'));
  assert.equal(expired.minimumFeasiblePiasters, null,
    'expired prices are unknown, never zero-filled');

  const incomplete = solveMealBudget(
    byName.get('incomplete fictional offer not computable').model);
  assert.deepEqual(incomplete.diagnostics.unavailableOffers
    .map(o => o.reason), ['incomplete_offer']);
  assert.equal(incomplete.classification, 'not_computable');
});

function runSnapshot(cwd) {
  const result = spawnSync(process.execPath,
    [path.join(cwd, 'scripts/dom-snapshot.mjs')],
    {cwd, encoding: 'utf8', timeout: 60_000});
  return {status: result.status, stdout: result.stdout ?? '',
          stderr: result.stderr ?? ''};
}

test('dom-snapshot re-solves fixture cases and fails when one drifts', () => {
  const ok = runSnapshot(root);
  assert.equal(ok.status, 0, ok.stderr);
  assert.match(ok.stdout, /synthetic fixture cases \(fictional, NOT A SCREENSHOT\):/);
  assert.match(ok.stdout, /cases=21 byStatus=/);
  assert.match(ok.stdout, /within_budget:8/);
  assert.match(ok.stdout,
    /case "pantry only zero fictional no delivery or minimum": status=within_budget/);
  assert.match(ok.stdout, /expectedMatches=true lean=true/);
  assert.doesNotMatch(ok.stdout, /expectedMatches=false|lean=false/);
  assert.match(ok.stdout, /CHECKS PASSED:.*demo drift, fixture cases/);

  // Mutation: break one expected outcome in a throwaway copy; the
  // evidence gate must go red and name the fixture check.
  const dir = mkdtempSync(path.join(tmpdir(), 'kaffini-r8-i-'));
  cpSync(root, dir, {recursive: true,
    filter: src => !/(^|\/)(\.git|test|node_modules)(\/|$)/.test(
      path.relative(root, src))});
  const file = path.join(dir, 'data/synthetic-fixtures.json');
  const mutated = JSON.parse(readFileSync(file, 'utf8'));
  mutated.cases.find(c => c.name === 'whole pack cost')
    .expected.minimumFeasiblePiasters = 9999;
  writeFileSync(file, JSON.stringify(mutated, null, 2) + '\n');
  const drift = runSnapshot(dir);
  assert.equal(drift.status, 1);
  assert.match(drift.stdout, /expectedMatches=false/);
  assert.match(drift.stdout,
    /CHECKS FAILED \(\d+\):.*every synthetic fixture case matches/);
});
