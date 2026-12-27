#!/usr/bin/env node
// DOM-snapshot evidence for Kaffini (round 8 lanes H+I; round 7 lane H,
// extends round 5 lane G and round 4 lane H).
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
//       pantry-only and empty-plan variants), each checked on its own for
//       the fictional disclaimer in its own language;
//   (e) the AR/EN CSV exports wired into the UI in round 6 (BOM, CRLF,
//       fictional price_basis on every data row, fictional filenames,
//       download buttons present in web/app.mjs as source text);
//   (f) every synthetic fixture case in data/synthetic-fixtures.json
//       re-solved against its expected outcome, with its covers-tag
//       coverage, fictional labelling and lean-ingredient shape checked;
//   (g) drift gates: the tracked standalone demo is in sync with
//       web/ + src/ (via scripts/build-demo.mjs --check) and still
//       carries its fictional labels, and the service-worker precache
//       covers every module the page imports and the demo bundles.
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
// (i18n completeness incl. inline phrase() pairs and duplicate dict keys,
// no duplicate ids, CSS/manifest/precache static gates, expected engine
// statuses, fictional disclaimers present in every share/CSV/scenario
// variant, deterministic solve, PWA icons gate as documented, tracked
// demo not drifted, every synthetic fixture case matching its expected
// outcome). A failing check prints a CHECKS FAILED line and
// exits 1; never quote a snapshot from a non-zero run as green evidence.
// An output path may not overwrite an existing repo file: snapshots are
// report evidence, and clobbering source/docs with one is a footgun.
import {existsSync, lstatSync, readFileSync, renameSync, rmSync, statSync,
        writeFileSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {createHash, randomUUID} from 'node:crypto';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {solveMealBudget, formatEgp} from '../src/engine.mjs';
import {demoInput, INGREDIENTS, RECIPES} from '../src/fixtures.mjs';
import {buildShoppingListText, buildShoppingListCsv,
        shoppingListCsvFilename} from '../src/share-list.mjs';
import {buildMealPlanText, buildMealPlanCsv,
        mealPlanCsvFilename} from '../src/share-plan.mjs';
import {costBreakdown} from '../src/cost-breakdown.mjs';
import {budgetScenarios} from '../src/budget-scenarios.mjs';
import {CATALOG} from '../src/catalog-data.mjs';
import {validateCatalog, catalogScope, applyCatalogScope}
  from '../src/catalog-adapter.mjs';

if (process.argv.length === 3
    && (process.argv[2] === '--help' || process.argv[2] === '-h')) {
  console.log('usage: node scripts/dom-snapshot.mjs [out.txt]\n'
    + '  (no args)   print deterministic text evidence (NOT A SCREENSHOT)\n'
    + '  out.txt     write it to a new file instead (do not commit it;\n'
    + '              existing repo files are never overwritten)');
  process.exit(0);
}
if (process.argv.length > 3 || (process.argv[2] ?? '').startsWith('-')) {
  console.error('usage: node scripts/dom-snapshot.mjs [out.txt]');
  process.exit(2);
}
const root = fileURLToPath(new URL('..', import.meta.url));
// Validate the output path before doing any work: evidence must never
// clobber an existing repo file (source, docs, or the tracked demo); a
// new file in the repo or any path outside it is fine.
const outputTarget = process.argv[2] ? path.resolve(process.argv[2]) : null;
if (outputTarget) {
  const failWrite = message => {
    console.error('dom-snapshot: ' + message);
    process.exit(2);
  };
  // lstat, not existsSync: a broken symlink inside the repo is still an
  // existing repo directory entry and is refused, never replaced.
  let outputEntry = null;
  try { outputEntry = lstatSync(outputTarget); } catch { /* new path */ }
  if (outputTarget.startsWith(root) && outputEntry)
    failWrite(`refusing to overwrite existing repo file `
      + `${path.relative(root, outputTarget)}; choose a new path`);
  const parent = path.dirname(outputTarget);
  if (!existsSync(parent) || !statSync(parent).isDirectory())
    failWrite(`output directory does not exist: ${parent}`);
  if (existsSync(outputTarget) && statSync(outputTarget).isDirectory())
    failWrite(`output path is a directory: ${outputTarget}`);
}
const read = rel => readFileSync(root + rel, 'utf8');
const sha = s => createHash('sha256').update(s).digest('hex').slice(0, 16);

const html = read('web/index.html');
const app = read('web/app.mjs');
const css = read('web/style.css');

// AR/EN dict pairs from app.mjs: key:['arabic','english'] (either quote).
// Duplicates are recorded, not silently overwritten by the Map: a repeated
// key would make one of the two translations dead text.
const dictEntries = [...app.matchAll(
  /(\w+):\[\s*(['"])((?:(?!\2)[\s\S])*?)\2\s*,\s*(['"])((?:(?!\4)[\s\S])*?)\4\s*\]/g)]
  .map(m => [m[1], [m[3], m[5]]]);
const dict = new Map(dictEntries);
const duplicateDictKeys = [...new Set(dictEntries.map(([k]) => k)
  .filter((k, i, keys) => keys.indexOf(k) !== i))].sort();
// Inline phrase('arabic','english') pairs are the other half of the i18n
// surface (dynamic result strings); they get the same script checks.
const phrasePairs = [...app.matchAll(
  /phrase\(\s*(['"])((?:(?!\1)[\s\S])*?)\1\s*,\s*(['"])((?:(?!\3)[\s\S])*?)\3\s*\)/g)]
  .map(m => [m[2], m[4]]);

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
      rawIds: els.filter(e => e.id).map(e => e.id),
      i18nKeys: els.filter(e => e.dataset.i18n).map(e => e.dataset.i18n),
      controls: els.filter(e => ['BUTTON', 'INPUT', 'SELECT', 'TEXTAREA', 'A']
          .includes(e.tagName))
        .map(e => `${e.tagName.toLowerCase()}${e.id ? '#' + e.id : ''}`
          + (e.getAttribute('type') ? `[type=${e.getAttribute('type')}]` : '')),
      hidden: els.filter(e => e.hidden).map(e => e.id || e.className),
    };
  } catch (e) {
    // Only a genuinely absent jsdom falls back to the static parse; a
    // broken jsdom install must surface, not silently downgrade evidence.
    if (e.code !== 'ERR_MODULE_NOT_FOUND'
        || !/jsdom/.test(e.message ?? '')) throw e;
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
      rawIds: tags.map(t => attr(t.attrs, 'id')).filter(Boolean),
      i18nKeys: tags.map(t => attr(t.attrs, 'data-i18n')).filter(Boolean),
      controls: tags.filter(t => ['button', 'input', 'select', 'textarea', 'a']
          .includes(t.name))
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
// Provenance hashes; the PWA scan below checks this list still covers
// every precached/bundled file, so a new shell module cannot silently
// drop out of the evidence header.
const hashedSources = [
  'web/index.html', 'web/app.mjs', 'web/style.css',
  'web/manifest.webmanifest', 'web/sw.js',
  'web/brand/mark-inverse-192.png','web/brand/launcher-192.png','web/brand/launcher-512.png','web/brand/launcher-maskable-512.png',
  'src/photo-assets.mjs', 'web/photos/manifest.json', 'docs/brand/step-hero-art.json', 'docs/brand/step-hero-art-source.png', 'web/illustrations/budget.webp', 'web/illustrations/kitchen.webp', 'web/illustrations/pantry.webp',
  'web/photos/meal-koshari.webp',
  'web/photos/meal-macarona-bechamel.webp',
  'web/photos/meal-molokhia.webp',
  'web/photos/meal-lentil-soup.webp',
  'web/photos/meal-ful.webp',
  'web/photos/meal-taameya.webp',
  'web/photos/ingredient-eggs.webp',
  'web/photos/ingredient-tomato.webp',
  'web/photos/ingredient-potato.webp',
  'web/photos/ingredient-rice-dry.webp',
  'web/photos/ingredient-red-lentils.webp',
  'web/photos/device-air-fryer.webp',
  'web/photos/device-pan.webp',
  'web/photos/device-stove.webp',
  'web/photos/device-fridge.webp',
  'web/photos/device-food-thermometer.webp',
  'web/photos/device-oven.webp',
  'web/photos/ingredient-bread.webp',
  'web/photos/ingredient-onion.webp',
  'web/photos/ingredient-white-cabbage.webp',
  'web/photos/ingredient-milk.webp',
  'web/photos/ingredient-bell-pepper.webp',
  'web/photos/ingredient-black-pepper.webp',
  'web/photos/meal-hawawshi.webp',
  'web/photos/ingredient-raw-chicken.webp',
  'web/photos/meal-lentil-rice.webp',
  'web/photos/meal-mesaqaa.webp',
  'web/photos/meal-stuffed-pepper.webp',
  'web/photos/ingredient-zucchini.webp',
  'web/photos/meal-cabbage-mahshi.webp',
  'web/photos/meal-shakshuka.webp',
  'web/photos/meal-hummus-cucumber.webp',
  'web/photos/ingredient-pasta-dry.webp',
  'web/photos/meal-tomato-pasta.webp',
  'web/photos/ingredient-ground-cumin.webp',
  'web/photos/ingredient-carrots.webp',
  'web/photos/ingredient-cucumber.webp',
  'web/photos/ingredient-lemon.webp',
  'web/photos/meal-rice-pudding.webp',
  'web/photos/meal-chicken-molokhia.webp',
  'web/photos/ingredient-garlic.webp',
  'web/photos/ingredient-parsley.webp',
  'web/photos/ingredient-salt.webp',
  'src/engine.mjs', 'src/fixtures.mjs', 'src/catalog-data.mjs', 'src/cookwala-browse-data.mjs',
  'src/catalog-adapter.mjs', 'src/share-list.mjs', 'src/share-plan.mjs',
  'src/cost-breakdown.mjs', 'src/budget-scenarios.mjs',
  'src/suggest-meal.mjs',
  'src/recipe-shopping.mjs',
  'src/recipe-filters.mjs',
  'src/cheaper-swap.mjs',
  'src/core-flow.mjs',
  'src/price-book.mjs', 'src/receipt-price-import.mjs', 'src/source-average.mjs',
  'src/price-api-core.mjs', 'src/price-api-client.mjs',
  'src/ai-layer.mjs',
  'data/recipes.json', 'data/synthetic-fixtures.json',
  'src/nutrition.mjs', 'src/nutrition-data.mjs',
  'src/photo-calories.mjs', 'src/ai-layer.mjs', 'src/calories-ui.mjs',
  'data/recipes.json', 'data/nutrition-sources.json', 'data/synthetic-fixtures.json',
  'meal-budget-demo.html',
  'scripts/build-demo.mjs', 'scripts/dom-snapshot.mjs',
];
push('KAFFINI DOM SNAPSHOT — TEXT EVIDENCE ONLY, NOT A SCREENSHOT',
  'No renderer exists on this VM: layout, colour, spacing, overflow and',
  'tap targets are NOT proven by this output. Prices are fictional fixtures.',
  `method: ${inv.method}`,
  'sources (sha256, first 16 hex): ' + hashedSources
    .map(rel => `${rel}:${sha(/\.(png|webp)$/.test(rel)?readFileSync(path.join(root,rel)):read(rel))}`).join(' · '),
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
const phraseArWithoutArabic = phrasePairs.filter(([ar]) => !arabic.test(ar));
const phraseEnWithArabic = phrasePairs.filter(([, en]) => arabic.test(en));
push('',
  'i18n completeness (text check, NOT A SCREENSHOT):',
  `  HTML keys without AR/EN pair: ${missingPairs.length}`
    + (missingPairs.length ? ` (${missingPairs.join(' ')})` : ''),
  `  AR strings without Arabic script: ${arWithoutArabic.length}`
    + (arWithoutArabic.length ? ` (${arWithoutArabic.join(' ')})` : ''),
  `  EN strings containing Arabic script: ${enWithArabic.length}`
    + (enWithArabic.length ? ` (${enWithArabic.join(' ')})` : ''),
  `  duplicate dict keys: ${duplicateDictKeys.length}`
    + (duplicateDictKeys.length ? ` (${duplicateDictKeys.join(' ')})` : ''),
  `  inline phrase() AR/EN pairs: ${phrasePairs.length}`
    + ` · AR without Arabic script: ${phraseArWithoutArabic.length}`
    + ` · EN containing Arabic script: ${phraseEnWithArabic.length}`,
  `  dict keys not in static HTML (dynamic strings, ${dynamicKeys.length}):`
    + ` ${dynamicKeys.join(' ')}`);
// Duplicate detection on the raw id, not tag#id: the same id on two
// different tags is still a duplicate id.
const dupIds = inv.rawIds.filter((id, i) => inv.rawIds.indexOf(id) !== i);
push(`duplicate element ids: ${dupIds.length}`
  + (dupIds.length ? ` (${[...new Set(dupIds)].join(' ')})` : ''));
check('i18n: HTML keys without AR/EN pair', missingPairs.length === 0);
check('i18n: AR strings without Arabic script', arWithoutArabic.length === 0);
check('i18n: EN strings containing Arabic script', enWithArabic.length === 0);
check('i18n: duplicate dict keys', duplicateDictKeys.length === 0);
check('i18n: inline phrase() pairs keep AR/EN scripts apart',
  phrasePairs.length > 0 && phraseArWithoutArabic.length === 0
  && phraseEnWithArabic.length === 0);
check('duplicate element ids', dupIds.length === 0);
check('document is Arabic-first (lang=ar dir=rtl, branded title)',
  inv.lang === 'ar' && inv.dir === 'rtl' && inv.title.includes('كفّيني'));
check('fictional lab label present in dict (AR and EN)',
  /(?:خيالي|افتراضي)/.test(dict.get('lab')?.[0] ?? '')
  && /fictional/i.test(dict.get('lab')?.[1] ?? ''));
check('index.html carries noindex and the fictional description',
  html.includes('noindex,nofollow') && /(?:خيالي|افتراضي)/.test(html));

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
check('CSS static gates (print/focus/reduced-motion/dark/control-line)',
  cssCount(/@media\s+print/g) >= 1 && cssCount(/:focus-visible/g) >= 1
  && cssCount(/prefers-reduced-motion/g) >= 1
  && cssCount(/data-theme=dark/g) >= 1
  && [...css.matchAll(/--control-line:\s*([^;}]+)/g)].length >= 2
  && /@media print\{[^}]*color-scheme:light/.test(css)
  && css.includes('.remaining-only .cart-row.picked'));
check('CSS references no external resource (standalone-safe)',
  !/@import\b/i.test(css)
  && [...css.matchAll(/url\(\s*(['"]?)([^'")]+)\1\s*\)/gi)]
    .every(m => /^data:/i.test(m[2].trim())));

// PWA shell as source text only: manifest + service worker precache. The
// icons gate is evidence, not a defect to hide: with "icons": [] no install
// prompt is claimed until Ahmed approves 192/512px artwork. Round 8: a
// manifest that stops parsing is a recorded check failure with the rest
// of the evidence still produced, not an uncaught stack trace; the
// bundle list is parsed from build-demo's modules array itself (not
// every 'src/...' string in that file, which error messages could
// pollute); manifest keys/colours, precache entry shape, registration
// updateViaCache, and hashed-source completeness are gated here as
// they are in scripts/build-demo.mjs and test/pwa.test.mjs.
const manifestRaw = read('web/manifest.webmanifest');
let manifest = {};
let manifestParseError = null;
try { manifest = JSON.parse(manifestRaw); }
catch (e) { manifestParseError = e.message; }
const sw = read('web/sw.js');
// Parse the PRECACHE list itself, not every quoted string in the worker.
const precacheBlock = sw.match(/const PRECACHE = \[([\s\S]*?)\];/)?.[1] ?? null;
const precache = precacheBlock === null ? []
  : [...precacheBlock.matchAll(/'([^']+)'/g)].map(m => m[1]);
const precacheMissing = precache
  .filter(entry => !existsSync(path.normalize(path.join(root, 'web', entry))));
const precacheShapeBad = precache.filter(entry =>
  !/^(\.\/(index\.html|style\.css|app\.mjs|manifest\.webmanifest|brand\/(?:mark-inverse-192|launcher-192|launcher-512|launcher-maskable-512)\.png|photos\/[a-z0-9-]+\.webp|illustrations\/(?:budget|kitchen|pantry)\.webp)|\.\.\/src\/[a-z-]+\.mjs)$/
    .test(entry));
const appImports = [...app.matchAll(/from\s+(['"])(\.\.\/src\/[^'"]+)\1/g)]
  .map(m => m[2]);
const bundleBlock = read('scripts/build-demo.mjs')
  .match(/const modules = \[([\s\S]*?)\];/)?.[1] ?? null;
const bundledModules = bundleBlock === null ? []
  : [...bundleBlock.matchAll(/'([^']+)'/g)].map(m => m[1]);
const hashedGaps = [...new Set([
  ...precache.map(entry => path.posix.normalize(
    path.posix.join('web', entry))),
  ...bundledModules,
])].filter(rel => !hashedSources.includes(rel));
const precacheGaps = [
  './index.html', './style.css', './app.mjs', './manifest.webmanifest',
  ...appImports,
  ...bundledModules.map(mod => mod.startsWith('src/') ? '../' + mod : './app.mjs'),
].filter(entry => !precache.includes(entry));
push('',
  'PWA static scan (source text only, NOT install/offline proof):',
  `  manifest name=${JSON.stringify(manifest.name)} display=${manifest.display}`
    + ` icons=${JSON.stringify(manifest.icons)}`
    + ' (approved exact icon assets present; install prompt NOT claimed)',
  `  sw VERSION=${sw.match(/const VERSION = '([^']+)'/)?.[1] ?? '?'}`
    + ` precache (${precache.length}): ${precache.join(' ')}`,
  `  precache entries missing on disk: ${precacheMissing.length}`
    + (precacheMissing.length ? ` (${precacheMissing.join(' ')})` : '')
    + ` · shell/import/bundle entries not precached: ${precacheGaps.length}`
    + (precacheGaps.length ? ` (${[...new Set(precacheGaps)].join(' ')})` : ''),
  `  registration protocol-guarded in index.html: `
    + `${html.includes("serviceWorker.register") && html.includes('https?:')}`
    + ` · updateViaCache none: ${html.includes("updateViaCache:'none'")}`,
  `  manifest parses: ${manifestParseError === null}`
    + (manifestParseError ? ` (${manifestParseError})` : '')
    + ` · keys: ${Object.keys(manifest).sort().join(' ')}`
    + ` · theme=${manifest.theme_color} background=${manifest.background_color}`,
  `  precache entries not shell-shaped: ${precacheShapeBad.length}`
    + (precacheShapeBad.length ? ` (${precacheShapeBad.join(' ')})` : '')
    + ` · precached/bundled files missing from hashed sources: `
    + `${hashedGaps.length}`
    + (hashedGaps.length ? ` (${hashedGaps.join(' ')})` : ''));
check('manifest parses as JSON', manifestParseError === null);
check('PWA icons gate documented (manifest icons empty or 192+512 present)',
  Array.isArray(manifest.icons)
  && (manifest.icons.length === 0
    || (['192x192', '512x512'].every(size =>
        manifest.icons.some(icon => (icon.sizes ?? '').includes(size)))
      && manifest.icons.every(icon => typeof icon.src === 'string'
        && !/[?#]/.test(icon.src) && precache.includes(icon.src)
        && existsSync(path.normalize(path.join(root, 'web', icon.src)))))));
check('manifest is Arabic-first, fictional-labelled, same-origin scoped',
  manifest.lang === 'ar' && manifest.dir === 'rtl'
  && manifest.display === 'standalone'
  && /(?:خيالي|افتراضي)/.test(manifest.name ?? '')
  && /(?:خيالي|افتراضي)/.test(manifest.description ?? '')
  && /fictional/i.test(manifest.description ?? '')
  && [manifest.start_url, manifest.scope, manifest.id]
    .every(value => typeof value === 'string' && value.startsWith('./')
      && !/[?#]/.test(value)));
check('manifest keys, identity and colours match the pinned shell',
  Object.keys(manifest).sort().join(',') === 'background_color,description,'
    + 'dir,display,icons,id,lang,name,scope,short_name,start_url,theme_color'
  && manifest.short_name === 'كفّيني'
  && manifest.start_url === './index.html' && manifest.scope === './'
  && manifest.id === './index.html'
  && manifest.theme_color === css.match(/--green:(#[0-9A-Fa-f]{6})/)?.[1]
  && manifest.background_color === css.match(/--cream:(#[0-9A-Fa-f]{6})/)?.[1]
  && !/https?:\/\//.test(manifestRaw));
check('precache has no duplicates, all entries exist, shell fully covered',
  precacheBlock !== null && bundleBlock !== null && bundledModules.length > 0
  && precache.length > 0 && new Set(precache).size === precache.length
  && precacheMissing.length === 0 && precacheGaps.length === 0
  && precacheShapeBad.length === 0 && hashedGaps.length === 0
  && /const VERSION = 'v\d+';/.test(sw)
  && html.includes("updateViaCache:'none'"));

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

// Synthetic fixture cases: each JSON case is re-solved and compared with
// its own expected outcome, so the evidence cannot quote a case the
// solver no longer produces. Cases must stay fictional-labelled, lean
// (only ingredients their recipes use) and covers-tagged; a case that
// loses any of those fails the snapshot instead of silently rotting.
const fixtureFile = JSON.parse(read('data/synthetic-fixtures.json'));
const fixtureResults = fixtureFile.cases.map(fixtureCase => {
  const solved = solveMealBudget(fixtureCase.model);
  const used = new Set(fixtureCase.model.recipes
    .flatMap(recipe => recipe.items.map(item => item.ingredient)));
  return {fixtureCase, solved,
    matches: Object.entries(fixtureCase.expected)
      .every(([key, value]) => JSON.stringify(solved[key])
        === JSON.stringify(value)),
    lean: fixtureCase.model.ingredients.length === used.size
      && fixtureCase.model.ingredients.every(i => used.has(i.id))};
});
const fixtureByStatus = {};
for (const {solved} of fixtureResults)
  fixtureByStatus[solved.status] = (fixtureByStatus[solved.status] ?? 0) + 1;
const fixtureCovers = [...new Set(fixtureFile.cases
  .flatMap(fixtureCase => fixtureCase.covers ?? []))].sort();
push('',
  'synthetic fixture cases (fictional, NOT A SCREENSHOT):',
  `  cases=${fixtureFile.cases.length}`
    + ` byStatus=${Object.entries(fixtureByStatus).sort()
        .map(([status, count]) => `${status}:${count}`).join(' ')}`
    + ` covers(${fixtureCovers.length}): ${fixtureCovers.join(' ')}`,
  `  fictional=${fixtureFile.fictional} dataMode=${fixtureFile.dataMode}`
    + ` priceBasis=${fixtureFile.priceBasis}`
    + ` storeBasis=${fixtureFile.storeBasis}`);
for (const {fixtureCase, solved, matches, lean} of fixtureResults)
  push(`  case ${JSON.stringify(fixtureCase.name)}: status=${solved.status}`
    + ` classification=${solved.classification}`
    + ` minimumFeasible=${money(solved.minimumFeasiblePiasters)}`
    + ` expectedMatches=${matches} lean=${lean}`
    + ` covers=[${(fixtureCase.covers ?? []).join(' ')}]`);
check('every synthetic fixture case matches its expected outcome',
  fixtureResults.length > 0 && fixtureResults.every(r => r.matches));
check('fixture cases stay fictional-labelled, lean and covers-tagged',
  fixtureFile.fictional === true
  && fixtureFile.dataMode === 'synthetic_only_no_market_prices'
  && /not_market_prices/.test(fixtureFile.priceBasis ?? '')
  && /no_real_retailer/.test(fixtureFile.storeBasis ?? '')
  && /fictional/.test(fixtureFile.coverageNote ?? '')
  && new Set(fixtureFile.cases.map(c => c.name)).size
    === fixtureFile.cases.length
  && fixtureResults.every(r => r.lean
    && Array.isArray(r.fixtureCase.covers)
    && r.fixtureCase.covers.length > 0)
  && fixtureFile.cases.every(c => c.model.stores
    .every(store => store.id === 'synthetic_only')));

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

// Every share variant is captured and checked on its own: the fictional
// disclaimer must travel in that variant's own language, not merely exist
// somewhere else in the snapshot (the old whole-output check could mask a
// variant that lost its disclaimer).
const shareVariants = [];
for (const lang of ['ar', 'en']) {
  shareVariants.push(
    {lang, label: `share shopping list (${lang})`,
     text: buildShoppingListText({...share(lang),
       carts: result.best?.carts ?? [],
       totalPiasters: result.best?.totalPiasters ?? null})},
    {lang, label: `share meal plan (${lang})`,
     text: buildMealPlanText({...share(lang), plan: result.best?.plan ?? [],
       totalPiasters: result.best?.totalPiasters ?? null,
       budgetPiasters: result.budgetPiasters, people: result.people})});
}
// Picked-items, pantry-only and empty-plan share variants, both languages:
// ticking marks a line without changing any total, and the fictional
// disclaimer travels even when there is nothing to buy or no plan.
const firstCart = result.best?.carts[0];
const picked = firstCart?.lines[0]
  ? new Set([`${firstCart.store}:${firstCart.lines[0].ingredient}`]) : new Set();
for (const lang of ['ar', 'en']) {
  shareVariants.push(
    {lang, label: `share shopping list, first line picked (${lang})`,
     text: buildShoppingListText({...share(lang),
       carts: result.best?.carts ?? [],
       totalPiasters: result.best?.totalPiasters ?? null, picked})},
    {lang, label: `share shopping list, pantry-only (${lang})`,
     text: buildShoppingListText({...share(lang), carts: [], totalPiasters: 0})},
    {lang, label: `share meal plan, empty (${lang})`,
     text: buildMealPlanText({...share(lang), plan: [], totalPiasters: null,
       budgetPiasters: result.budgetPiasters, people: result.people})});
}
for (const variant of shareVariants)
  push('', `--- ${variant.label} ---`, variant.text);
const disclaimerOf = lang => lang === 'ar'
  ? /(?:خيالية|افتراضية)/ : /fictional/i;
const shareWithoutDisclaimer = shareVariants
  .filter(v => !disclaimerOf(v.lang).test(v.text)).map(v => v.label);
check('every share variant carries the fictional disclaimer in its language',
  shareVariants.length === 10 && shareWithoutDisclaimer.length === 0);

// CSV exports (builders round 5, wired into the UI round 6): BOM + CRLF,
// the fictional price_basis on every data row in the row's language, and
// fictional filenames. The download buttons are source-text evidence only;
// a real-browser download/Excel rendering is still unproven.
const csvVariants = [];
for (const lang of ['ar', 'en']) {
  csvVariants.push(
    {lang, label: `shopping list CSV (${lang})`,
     filename: shoppingListCsvFilename(result.asOf),
     text: buildShoppingListCsv({...share(lang),
       carts: result.best?.carts ?? [],
       totalPiasters: result.best?.totalPiasters ?? null, picked})},
    {lang, label: `meal plan CSV (${lang})`,
     filename: mealPlanCsvFilename(result.asOf),
     text: buildMealPlanCsv({...share(lang), plan: result.best?.plan ?? [],
       totalPiasters: result.best?.totalPiasters ?? null,
       budgetPiasters: result.budgetPiasters, people: result.people})});
}
push('', 'CSV exports (fictional, NOT A SCREENSHOT):');
for (const variant of csvVariants) {
  const rows = variant.text.replace(/^\uFEFF/, '').trimEnd().split('\r\n');
  variant.rows = rows;
  push(`  ${variant.label}: file=${variant.filename}`
    + ` bom=${variant.text.startsWith('\uFEFF')}`
    + ` crlfOnly=${!/(?<!\r)\n/.test(variant.text)}`
    + ` rows=${rows.length} header=${JSON.stringify(rows[0])}`);
}
check('CSV exports: BOM, CRLF, fictional basis on every data row, filenames',
  csvVariants.every(variant => variant.text.startsWith('\uFEFF')
    && variant.text.endsWith('\r\n') && !/(?<!\r)\n/.test(variant.text)
    && variant.rows.length > 1
    && variant.rows.slice(1).every(row =>
      (variant.lang === 'ar' ? /افتراضية/ : /fictional/i).test(row))
    && /-fictional(?:-\d{4}-\d{2}-\d{2})?\.csv$/.test(variant.filename)));
check('CSV download buttons wired and fictional-labelled in web/app.mjs',
  app.includes("dataset.csvDownload='plan'")
  && app.includes("dataset.csvDownload='shopping'")
  && app.includes('Download plan CSV (fictional prices)')
  && app.includes('Download shopping list CSV (fictional prices)')
  && app.includes('نزّل الخطة CSV (أسعار افتراضية)')
  && app.includes('نزّل قائمة التسوق CSV (أسعار افتراضية)'));

// Tracked standalone demo drift gate: the single file Ahmed may open must
// be the current web/ + src/, with its fictional labels intact and no
// service-worker registration. Reuses build-demo --check so the snapshot
// and the build can never disagree about what "in sync" means.
let demoCheckOk = false;
let demoCheckDetail = '';
try {
  demoCheckDetail = execFileSync(process.execPath,
    [path.join(root, 'scripts/build-demo.mjs'), '--check'],
    {encoding: 'utf8', timeout: 30_000}).trim();
  demoCheckOk = true;
} catch (e) {
  demoCheckDetail = `${e.stdout ?? ''}${e.stderr ?? ''}`.trim()
    .split('\n').slice(0, 6).join(' · ')
    || `build-demo --check failed: ${e.message}`;
}
const demo = read('meal-budget-demo.html');
push('', 'standalone demo drift gate (text check, NOT A SCREENSHOT):',
  `  meal-budget-demo.html: ${Buffer.byteLength(demo, 'utf8')} bytes`
    + ` sha256:${sha(demo)} inSync=${demoCheckOk}`,
  `  build-demo --check: ${demoCheckDetail}`);
check('tracked demo in sync with web/ + src/ (build-demo --check)',
  demoCheckOk);
check('tracked demo keeps fictional labels, no SW registration',
  /fictional/i.test(demo) && /(?:خيالي|افتراضي)/.test(demo)
  && !demo.includes('serviceWorker.register')
  && !demo.includes('manifest.webmanifest'));

push('',
  failures.length
    ? `CHECKS FAILED (${failures.length}): ${failures.join(' · ')}`
    : 'CHECKS PASSED: i18n, ids, CSS/PWA/precache gates, engine statuses,'
      + ' share/CSV disclaimers, determinism, demo drift, fixture cases',
  'END OF DOM SNAPSHOT — NOT A SCREENSHOT; visual proof still owed from a real device/browser.');

const out = lines.join('\n') + '\n';
if (outputTarget) {
  const tmp = outputTarget + '.tmp-' + process.pid + '-' + randomUUID();
  try {
    writeFileSync(tmp, out);
    renameSync(tmp, outputTarget);
  } catch (e) {
    rmSync(tmp, {force: true});
    console.error(`dom-snapshot: cannot write ${outputTarget}: ${e.code ?? e.message}`);
    process.exit(2);
  }
  console.log(`wrote ${process.argv[2]}`);
} else process.stdout.write(out);
if (failures.length) process.exitCode = 1;
