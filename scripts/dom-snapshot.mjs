#!/usr/bin/env node
// DOM-snapshot evidence for Kaffini (round 3, lane F).
//
// NOT A SCREENSHOT. The VM has no renderer/browser, so this script cannot
// show pixels, layout, colour, spacing, overflow or tap targets, and must
// never be presented as visual proof. What it does produce is deterministic
// text evidence of (a) the static DOM structure of web/index.html with its
// AR/EN i18n strings resolved from web/app.mjs, and (b) the computed demo
// result + share texts from the pure engine. Prices are fictional fixtures.
//
// Uses jsdom if it happens to be installed; otherwise falls back to a
// static parse of the HTML source. Either way the output is labelled with
// the method actually used. No network, no writes unless an output path
// argument is given:  node scripts/dom-snapshot.mjs [out.txt]
import {readFileSync, writeFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {solveMealBudget, formatEgp} from '../src/engine.mjs';
import {demoInput, INGREDIENTS, RECIPES} from '../src/fixtures.mjs';
import {buildShoppingListText} from '../src/share-list.mjs';
import {buildMealPlanText} from '../src/share-plan.mjs';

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
    + ` · web/style.css sha256:${sha(css)}`,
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
push('',
  `engine demo: status=${result.status} classification=${result.classification}`
    + ` syntheticOnly=${result.syntheticOnly} people=${result.people}`
    + ` budget=${formatEgp(result.budgetPiasters)} EGP (fictional)`,
  `best total: ${result.best ? formatEgp(result.best.totalPiasters) : 'none'} EGP (fictional)`
    + ` · carts=${result.best?.carts.length ?? 0}`
    + ` · plan slots=${result.best?.plan.length ?? 0}/${result.requestedSlots.length}`);
for (const cart of result.best?.carts ?? [])
  push(`  fictional store ${cart.store}: lines=${cart.lines.length}`
    + ` subtotal=${formatEgp(cart.subtotalPiasters)}`
    + ` delivery=${formatEgp(cart.deliveryPiasters)}`
    + ` total=${formatEgp(cart.totalPiasters)} EGP (fictional)`);
for (const lang of ['ar', 'en']) {
  push('', `--- share shopping list (${lang}) ---`,
    buildShoppingListText({...share(lang), carts: result.best?.carts ?? [],
      totalPiasters: result.best?.totalPiasters ?? null}),
    '', `--- share meal plan (${lang}) ---`,
    buildMealPlanText({...share(lang), plan: result.best?.plan ?? [],
      totalPiasters: result.best?.totalPiasters ?? null,
      budgetPiasters: result.budgetPiasters, people: result.people}));
}
push('', 'END OF DOM SNAPSHOT — NOT A SCREENSHOT; visual proof still owed from a real device/browser.');

const out = lines.join('\n') + '\n';
if (process.argv[2]) { writeFileSync(process.argv[2], out); console.log(`wrote ${process.argv[2]}`); }
else process.stdout.write(out);
