#!/usr/bin/env node
// DOM-snapshot evidence for Kaffini (round 4, lane H; extends round 3 lane F).
//
// NOT A SCREENSHOT. The VM has no renderer/browser, so this script cannot
// show pixels, layout, colour, spacing, overflow or tap targets, and must
// never be presented as visual proof. What it does produce is deterministic
// text evidence of:
//   (a) the static DOM structure of web/index.html with its AR/EN i18n
//       strings resolved from web/app.mjs, plus i18n completeness checks;
//   (b) a static text scan of web/style.css (print/focus/theme rules are
//       reported as source text only, never as rendered contrast proof);
//   (c) computed engine states from the pure solver: within budget, over
//       budget, no priced plan, no feasible menu, and the expanded
//       unpriced catalog scope, with diagnostics and a determinism check;
//   (d) the AR/EN share texts (shopping list, meal plan, picked-items,
//       pantry-only and empty-plan variants).
// Every price, store and recipe here is a fictional fixture.
//
// Uses jsdom if it happens to be installed; otherwise falls back to a
// static parse of the HTML source. Either way the output is labelled with
// the method actually used. No network, no writes unless an output path
// argument is given:  node scripts/dom-snapshot.mjs [out.txt]
// Generated output is evidence for a report, not a tracked artifact: do
// not commit it unless a tracked-snapshot pattern is deliberately adopted.
import {readFileSync, writeFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {solveMealBudget, formatEgp} from '../src/engine.mjs';
import {demoInput, INGREDIENTS, RECIPES} from '../src/fixtures.mjs';
import {buildShoppingListText} from '../src/share-list.mjs';
import {buildMealPlanText} from '../src/share-plan.mjs';
import {costBreakdown} from '../src/cost-breakdown.mjs';
import {CATALOG} from '../src/catalog-data.mjs';
import {validateCatalog, catalogScope, applyCatalogScope}
  from '../src/catalog-adapter.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const read = rel => readFileSync(root + rel, 'utf8');
const sha = s => createHash('sha256').update(s).digest('hex').slice(0, 16);

const html = read('web/index.html');
const app = read('web/app.mjs');
const css = read('web/style.css');

// AR/EN dict pairs from app.mjs: key:['arabic','english'] (either quote).
const dict = new Map([...app.matchAll(
  /(\w+):\[\s*(['"])((?:(?!\2)[\s\S])*?)\2\s*,\s*(['"])((?:(?!\4)[\s\S])*?)\4\s*\]/g)]
  .map(m => [m[1], [m[3], m[5]]]));

async function domInventory() {
  try {
    const {JSDOM} = await import('jsdom');
    const {document} = new JSDOM(html).window;
    const els = [...document.querySelectorAll('*')];
    return {
      method: 'jsdom (parsed DOM; still NOT A SCREENSHOT, no layout/rendering)',
      lang: document.documentElement.lang, dir: document.documentElement.dir,
      title: document.title,
      ids: els.filter(e => e.id).map(e => `${e.tagName.toLowerCase()}#${e.id}`),
      i18nKeys: els.filter(e => e.dataset.i18n).map(e => e.dataset.i18n),
      controls: els.filter(e => ['BUTTON', 'INPUT', 'SELECT'].includes(e.tagName))
        .map(e => `${e.tagName.toLowerCase()}${e.id ? '#' + e.id : ''}`
          + (e.getAttribute('type') ? `[type=${e.getAttribute('type')}]` : '')),
      hidden: els.filter(e => e.hidden).map(e => e.id || e.className),
    };
  } catch {
    // Static fallback: regex inventory of the HTML source, in source order.
    const attr = (tag, name) => tag.match(new RegExp(`${name}="([^"]*)"`))?.[1];
    const tags = [...html.matchAll(/<([a-z][a-z0-9]*)\b([^>]*)>/gi)]
      .map(m => ({name: m[1].toLowerCase(), attrs: m[2]}));
    return {
      method: 'static HTML source parse (jsdom not installed; NOT A SCREENSHOT)',
      lang: attr(html.match(/<html[^>]*>/)?.[0] ?? '', 'lang') ?? '?',
      dir: attr(html.match(/<html[^>]*>/)?.[0] ?? '', 'dir') ?? '?',
      title: html.match(/<title>([^<]*)<\/title>/)?.[1] ?? '?',
      ids: tags.filter(t => attr(t.attrs, 'id'))
        .map(t => `${t.name}#${attr(t.attrs, 'id')}`),
      i18nKeys: tags.map(t => attr(t.attrs, 'data-i18n')).filter(Boolean),
      controls: tags.filter(t => ['button', 'input', 'select'].includes(t.name))
        .map(t => `${t.name}${attr(t.attrs, 'id') ? '#' + attr(t.attrs, 'id') : ''}`
          + (attr(t.attrs, 'type') ? `[type=${attr(t.attrs, 'type')}]` : '')),
      hidden: tags.filter(t => /\bhidden\b/.test(t.attrs))
        .map(t => attr(t.attrs, 'id') || attr(t.attrs, 'class') || t.name),
    };
  }
}

const inv = await domInventory();
const result = solveMealBudget(demoInput());
const nameOf = lang => id =>
  [...INGREDIENTS, ...RECIPES].find(x => x.id === id)?.[lang] ?? id;
const share = lang => ({
  lang, asOf: result.asOf, nameOf: nameOf(lang),
  unitOf: u => ({g: lang === 'ar' ? 'جم' : 'g', ml: lang === 'ar' ? 'مل' : 'ml',
                 unit: lang === 'ar' ? 'وحدة' : 'unit'})[u] ?? u,
  mealOf: m => ({breakfast: lang === 'ar' ? 'فطار' : 'Breakfast',
                 lunch: lang === 'ar' ? 'غدا' : 'Lunch',
                 dinner: lang === 'ar' ? 'عشا' : 'Dinner'})[m] ?? m,
  dayOf: d => d,
  moneyOf: p => formatEgp(p) + (lang === 'ar' ? ' ج.م' : ' EGP'),
});

const lines = [];
const push = (...xs) => lines.push(...xs);
push('KAFFINI DOM SNAPSHOT — TEXT EVIDENCE ONLY, NOT A SCREENSHOT',
  'No renderer exists on this VM: layout, colour, spacing, overflow and',
  'tap targets are NOT proven by this output. Prices are fictional fixtures.',
  `method: ${inv.method}`,
  `sources: web/index.html sha256:${sha(html)} · web/app.mjs sha256:${sha(app)}`
    + ` · web/style.css sha256:${sha(css)}`
    + ` · src/engine.mjs sha256:${sha(read('src/engine.mjs'))}`
    + ` · src/fixtures.mjs sha256:${sha(read('src/fixtures.mjs'))}`,
  '',
  `document: lang=${inv.lang} dir=${inv.dir} title=${JSON.stringify(inv.title)}`,
  `element ids (${inv.ids.length}): ${inv.ids.join(' ')}`,
  `controls (${inv.controls.length}): ${inv.controls.join(' ')}`,
  `hidden at load (${inv.hidden.length}): ${inv.hidden.join(' ')}`,
  '',
  `i18n keys in HTML (${new Set(inv.i18nKeys).size} unique, ${dict.size} AR/EN pairs in app.mjs):`);
for (const key of [...new Set(inv.i18nKeys)].sort()) {
  const pair = dict.get(key);
  push(pair ? `  ${key}: AR=${JSON.stringify(pair[0])} EN=${JSON.stringify(pair[1])}`
            : `  ${key}: !! NO AR/EN PAIR FOUND IN app.mjs`);
}

// i18n completeness, as text checks only: every HTML key resolves, every
// AR string actually contains Arabic script, no EN string leaks Arabic,
// and dict keys unused by static HTML (dynamic result strings) are listed.
const arabic = /[؀-ۿ]/;
const htmlKeys = new Set(inv.i18nKeys);
const missingPairs = [...htmlKeys].filter(k => !dict.has(k)).sort();
const arWithoutArabic = [...dict].filter(([, [ar]]) => !arabic.test(ar))
  .map(([k]) => k).sort();
const enWithArabic = [...dict].filter(([, [, en]]) => arabic.test(en))
  .map(([k]) => k).sort();
const dynamicKeys = [...dict.keys()].filter(k => !htmlKeys.has(k)).sort();
push('',
  'i18n completeness (text check, NOT A SCREENSHOT):',
  `  HTML keys without AR/EN pair: ${missingPairs.length}`
    + (missingPairs.length ? ` (${missingPairs.join(' ')})` : ''),
  `  AR strings without Arabic script: ${arWithoutArabic.length}`
    + (arWithoutArabic.length ? ` (${arWithoutArabic.join(' ')})` : ''),
  `  EN strings containing Arabic script: ${enWithArabic.length}`
    + (enWithArabic.length ? ` (${enWithArabic.join(' ')})` : ''),
  `  dict keys not in static HTML (dynamic strings, ${dynamicKeys.length}):`
    + ` ${dynamicKeys.join(' ')}`);

// Static CSS scan: presence of rules in source text. This does not prove
// rendered contrast, print output, or focus visibility on a real device.
const cssCount = re => [...css.matchAll(re)].length;
push('',
  'CSS static scan (source text only, NOT rendered proof):',
  `  @media print blocks: ${cssCount(/@media\s+print/g)}`
    + ` · :focus-visible rules: ${cssCount(/:focus-visible/g)}`
    + ` · prefers-reduced-motion: ${cssCount(/prefers-reduced-motion/g)}`
    + ` · dark-theme selectors: ${cssCount(/data-theme=dark/g)}`,
  `  --control-line values: ${[...css.matchAll(/--control-line:\s*([^;}]+)/g)]
    .map(m => m[1].trim()).join(' ')}`,
  `  print forces light palette: ${/@media print\{[^}]*color-scheme:light/.test(css)}`
    + ` · remaining-only print override: ${css.includes('.remaining-only .cart-row.picked')}`);

// Engine states. Each is a pure solve over fictional fixtures; totals are
// labelled fictional and unknown prices stay unknown (never zero-filled).
const money = p => p == null ? 'none' : `${formatEgp(p)} EGP (fictional)`;
function stateLine(label, r) {
  const d = r.diagnostics;
  push(`state ${label}: status=${r.status} classification=${r.classification}`
    + ` syntheticOnly=${r.syntheticOnly}`
    + ` budget=${money(r.budgetPiasters)}`
    + ` best=${money(r.best?.totalPiasters ?? null)}`
    + ` minimumFeasible=${money(r.minimumFeasiblePiasters)}`
    + ` budgetGap=${money(r.budgetGapPiasters)}`
    + ` plan slots=${r.best?.plan.length ?? 0}/${r.requestedSlots.length}`
    + ` carts=${r.best?.carts.length ?? 0}`
    + ` alternatives=${r.alternatives.length}`
    + ` guidance=[${r.guidance.join(' ')}]`,
    `  diagnostics: evaluatedMenus=${d.evaluatedMenus} splitNodes=${d.splitNodes}`
    + ` searchComplete=${d.searchComplete} missingInputs=${d.missingInputs}`
    + ` excluded=[${d.excludedRecipes.map(x => `${x.recipe}:${x.reason}`).join(' ')}]`
    + ` missingSlots=[${d.missingSlots.map(s => `${s.date}/${s.meal}`).join(' ')}]`
    + ` missingIngredients=[${d.missingIngredients.join(' ')}]`
    + ` unavailableOffers=${d.unavailableOffers.length}`);
}
push('', 'engine states (fictional fixtures only, NOT A SCREENSHOT):');
stateLine('within_budget/default', result);
stateLine('over_budget/budget-1EGP', solveMealBudget(demoInput({budgetPiasters: 100})));
stateLine('no_priced_plan/stores-removed', solveMealBudget(demoInput({stores: []})));
stateLine('no_feasible_menu/no-equipment', solveMealBudget(demoInput({equipment: []})));

// Expanded catalog: validated, explicitly selected, deliberately unpriced.
// Fixture prices are never borrowed into this scope.
const catalogBase = demoInput(
  {equipment: ['stove', 'fridge', 'oven', 'food_thermometer']});
const emptyScope = catalogScope(CATALOG, [],
  {equipment: catalogBase.equipment, allergies: [], dislikes: []},
  catalogBase.slots);
const scoped = applyCatalogScope(catalogBase, CATALOG,
  ['fava_lemon_plate', 'lentil_rice_onions']);
push(`catalog: validateCatalog=${validateCatalog(CATALOG)}`
  + ` ingredients=${CATALOG.ingredients.length} recipes=${CATALOG.recipes.length}`
  + ` main=${emptyScope.mainCount} light=${emptyScope.lightCount}`
  + ` eligible(full equipment)=${emptyScope.eligibleCount}`
  + ` empty-selection ok=${emptyScope.ok} uncovered=${emptyScope.uncovered.length}`,
  `  selected scope: ids=[${scoped.scope.selectedIds.join(' ')}]`
  + ` count=${scoped.scope.count} priceMode=${scoped.scope.priceMode}`
  + ` dataMode=${scoped.scope.dataMode} stores=${scoped.model.stores.length}`);
stateLine('expanded-catalog/unpriced', solveMealBudget(scoped.model));

// Default-plan detail: slots in both languages, single vs split, derived
// per-person/per-meal splits (presentational; total never changes), and a
// determinism check (two solves, byte-identical JSON).
push('',
  `default plan detail: people=${result.people}`
  + ` bestSingle=${money(result.bestSingle?.totalPiasters ?? null)}`
  + ` bestSplit=${money(result.bestSplit?.totalPiasters ?? null)}`
  + ` alternatives=[${result.alternatives
      .map(a => formatEgp(a.totalPiasters)).join(' ')}] EGP (fictional)`);
for (const slot of result.best?.plan ?? [])
  push(`  slot ${slot.date} ${slot.meal}: ${slot.recipe}`
    + ` AR=${JSON.stringify(nameOf('ar')(slot.recipe))}`
    + ` EN=${JSON.stringify(nameOf('en')(slot.recipe))}`
    + ` servings=${slot.servings} batches=${slot.batches}`
    + ` reusedServings=${slot.reusedServings} newServings=${slot.newServings}`);
for (const cart of result.best?.carts ?? [])
  push(`  fictional store ${cart.store}: lines=${cart.lines.length}`
    + ` [${cart.lines.map(l => l.ingredient).join(' ')}]`
    + ` subtotal=${formatEgp(cart.subtotalPiasters)}`
    + ` delivery=${formatEgp(cart.deliveryPiasters)}`
    + ` total=${formatEgp(cart.totalPiasters)} EGP (fictional)`);
const breakdown = costBreakdown({totalPiasters: result.best?.totalPiasters,
  people: result.people, meals: result.requestedSlots.length});
if (breakdown)
  for (const [label, split] of Object.entries(breakdown))
    push(`  cost split ${label}: ${formatEgp(split.piasters)} EGP (fictional)`
      + ` exact=${split.exact}${split.exact ? '' : ' (approximate)'}`);
const rerun = solveMealBudget(demoInput());
push(`determinism: two default solves byte-identical=`
  + `${JSON.stringify(result) === JSON.stringify(rerun)}`
  + ` result sha256:${sha(JSON.stringify(result))}`);

for (const lang of ['ar', 'en']) {
  push('', `--- share shopping list (${lang}) ---`,
    buildShoppingListText({...share(lang), carts: result.best?.carts ?? [],
      totalPiasters: result.best?.totalPiasters ?? null}),
    '', `--- share meal plan (${lang}) ---`,
    buildMealPlanText({...share(lang), plan: result.best?.plan ?? [],
      totalPiasters: result.best?.totalPiasters ?? null,
      budgetPiasters: result.budgetPiasters, people: result.people}));
}
// Picked-items, pantry-only and empty-plan share variants, both languages:
// ticking marks a line without changing any total, and the fictional
// disclaimer travels even when there is nothing to buy or no plan.
const firstCart = result.best?.carts[0];
const picked = firstCart?.lines[0]
  ? new Set([`${firstCart.store}:${firstCart.lines[0].ingredient}`]) : new Set();
for (const lang of ['ar', 'en']) {
  push('', `--- share shopping list, first line picked (${lang}) ---`,
    buildShoppingListText({...share(lang), carts: result.best?.carts ?? [],
      totalPiasters: result.best?.totalPiasters ?? null, picked}),
    '', `--- share shopping list, pantry-only (${lang}) ---`,
    buildShoppingListText({...share(lang), carts: [], totalPiasters: 0}),
    '', `--- share meal plan, empty (${lang}) ---`,
    buildMealPlanText({...share(lang), plan: [], totalPiasters: null,
      budgetPiasters: result.budgetPiasters, people: result.people}));
}
push('', 'END OF DOM SNAPSHOT — NOT A SCREENSHOT; visual proof still owed from a real device/browser.');

const out = lines.join('\n') + '\n';
if (process.argv[2]) { writeFileSync(process.argv[2], out); console.log(`wrote ${process.argv[2]}`); }
else process.stdout.write(out);
