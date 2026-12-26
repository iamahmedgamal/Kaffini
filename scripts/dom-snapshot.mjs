#!/usr/bin/env node
// DOM-snapshot evidence for Kaffini (round 5, lane G; extends round 4 lane H).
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
//
// Exit code is part of the evidence: 0 only if every check below passes
// (i18n completeness, no duplicate ids, expected engine statuses, fictional
// disclaimers present in share/scenario text, deterministic solve, PWA
// icons gate as documented). A failing check prints FAIL lines and exits 1;
// never quote a snapshot from a non-zero run as green evidence.
import {readFileSync, writeFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {solveMealBudget, formatEgp} from '../src/engine.mjs';
import {demoInput, INGREDIENTS, RECIPES} from '../src/fixtures.mjs';
import {buildShoppingListText} from '../src/share-list.mjs';
import {buildMealPlanText} from '../src/share-plan.mjs';
import {costBreakdown} from '../src/cost-breakdown.mjs';
import {budgetScenarios} from '../src/budget-scenarios.mjs';
import {CATALOG} from '../src/catalog-data.mjs';
import {validateCatalog, catalogScope, applyCatalogScope}
  from '../src/catalog-adapter.mjs';

if (process.argv.length > 3 || (process.argv[2] ?? '').startsWith('-')) {
  console.error('usage: node scripts/dom-snapshot.mjs [out.txt]');
  process.exit(2);
}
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
const failures = [];
const check = (label, ok) => { if (!ok) failures.push(label); return ok; };
push('KAFFINI DOM SNAPSHOT — TEXT EVIDENCE ONLY, NOT A SCREENSHOT',
  'No renderer exists on this VM: layout, colour, spacing, overflow and',
  'tap targets are NOT proven by this output. Prices are fictional fixtures.',
  `method: ${inv.method}`,
  'sources (sha256, first 16 hex): ' + [
    'web/index.html', 'web/app.mjs', 'web/style.css',
    'web/manifest.webmanifest', 'web/sw.js',
    'src/engine.mjs', 'src/fixtures.mjs', 'src/catalog-data.mjs',
    'src/catalog-adapter.mjs', 'src/share-list.mjs', 'src/share-plan.mjs',
    'src/cost-breakdown.mjs', 'src/budget-scenarios.mjs',
  ].map(rel => `${rel}:${sha(read(rel))}`).join(' · '),
  `runtime: node ${process.version} (provenance only; output has no timestamp,`
    + ' so identical sources give identical evidence)',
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
const dupIds = inv.ids.filter((id, i) => inv.ids.indexOf(id) !== i);
push(`duplicate element ids: ${dupIds.length}`
  + (dupIds.length ? ` (${[...new Set(dupIds)].join(' ')})` : ''));
check('i18n: HTML keys without AR/EN pair', missingPairs.length === 0);
check('i18n: AR strings without Arabic script', arWithoutArabic.length === 0);
check('i18n: EN strings containing Arabic script', enWithArabic.length === 0);
check('duplicate element ids', dupIds.length === 0);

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

// PWA shell as source text only: manifest + service worker precache. The
// icons gate is evidence, not a defect to hide: with "icons": [] no install
// prompt is claimed until Ahmed approves 192/512px artwork.
const manifest = JSON.parse(read('web/manifest.webmanifest'));
const sw = read('web/sw.js');
const precache = [...sw.matchAll(/^\s*'([^']+)',?$/gm)].map(m => m[1])
  .filter(x => x.includes('.'));
push('',
  'PWA static scan (source text only, NOT install/offline proof):',
  `  manifest name=${JSON.stringify(manifest.name)} display=${manifest.display}`
    + ` icons=${JSON.stringify(manifest.icons)}`
    + ' (empty = icons gate open, install prompt NOT claimed)',
  `  sw VERSION=${sw.match(/const VERSION = '([^']+)'/)?.[1] ?? '?'}`
    + ` precache (${precache.length}): ${precache.join(' ')}`,
  `  registration protocol-guarded in index.html: `
    + `${html.includes("serviceWorker.register") && html.includes('https?:')}`);
check('PWA icons gate documented (manifest icons empty or 192+512 present)',
  Array.isArray(manifest.icons)
  && (manifest.icons.length === 0
    || ['192x192', '512x512'].every(size =>
      manifest.icons.some(icon => (icon.sizes ?? '').includes(size)))));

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
const overBudget = solveMealBudget(demoInput({budgetPiasters: 100}));
stateLine('over_budget/budget-1EGP', overBudget);
const noPriced = solveMealBudget(demoInput({stores: []}));
stateLine('no_priced_plan/stores-removed', noPriced);
const noFeasible = solveMealBudget(demoInput({equipment: []}));
stateLine('no_feasible_menu/no-equipment', noFeasible);
check('default state is within_budget at the fictional 158.00 EGP minimum',
  result.status === 'within_budget' && result.best?.totalPiasters === 15800
  && result.budgetPiasters === 18000);
check('1 EGP budget is over_budget with exact 157.00 EGP gap',
  overBudget.status === 'over_budget' && overBudget.budgetGapPiasters === 15700);
check('stores removed is no_priced_plan (never fabricated zeros)',
  noPriced.status === 'no_priced_plan' && noPriced.best == null);
check('no equipment is no_feasible_menu', noFeasible.status === 'no_feasible_menu');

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
const catalogResult = solveMealBudget(scoped.model);
stateLine('expanded-catalog/unpriced', catalogResult);
check('catalog validates and stays unpriced (no borrowed fixture prices)',
  validateCatalog(CATALOG) === true && scoped.model.stores.length === 0
  && catalogResult.status === 'no_priced_plan');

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
const deterministic = JSON.stringify(result) === JSON.stringify(rerun);
push(`determinism: two default solves byte-identical=${deterministic}`
  + ` result sha256:${sha(JSON.stringify(result))}`);
check('deterministic solve', deterministic);

// Budget scenarios over the fictional minimum: labels + disclaimer, both
// languages. What-if only; the entered budget/plan never change.
const scenarios = budgetScenarios({totalPiasters: result.best?.totalPiasters,
  budgetPiasters: result.budgetPiasters,
  days: new Set(result.requestedSlots.map(x => x.date)).size,
  people: result.people});
push('', 'budget scenarios (fictional, NOT A SCREENSHOT):',
  `  AR summary: ${scenarios.labels.summary.ar}`,
  `  EN summary: ${scenarios.labels.summary.en}`,
  `  AR disclaimer: ${scenarios.labels.disclaimer.ar}`,
  `  EN disclaimer: ${scenarios.labels.disclaimer.en}`);
check('scenario disclaimer labels amounts fictional in AR and EN',
  /افتراضية|خيالية/.test(scenarios.labels.disclaimer.ar)
  && /fictional/i.test(scenarios.labels.disclaimer.en));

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
const shareTexts = lines.join('\n');
check('share texts carry the fictional disclaimer (AR and EN)',
  shareTexts.includes('خيالية') && /fictional/i.test(shareTexts));
push('',
  failures.length
    ? `CHECKS FAILED (${failures.length}): ${failures.join(' · ')}`
    : 'CHECKS PASSED: i18n, ids, engine statuses, disclaimers, determinism, PWA gate',
  'END OF DOM SNAPSHOT — NOT A SCREENSHOT; visual proof still owed from a real device/browser.');

const out = lines.join('\n') + '\n';
if (process.argv[2]) { writeFileSync(process.argv[2], out); console.log(`wrote ${process.argv[2]}`); }
else process.stdout.write(out);
if (failures.length) process.exitCode = 1;
