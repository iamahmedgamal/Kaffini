// Round-8 lane D: web a11y / i18n / RTL.
// app.mjs needs a DOM, so it is read as text; the pure liveText guard is
// extracted and exercised for real (same pattern as earlier rounds).
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const app = readFileSync(new URL('../web/app.mjs', import.meta.url), 'utf8');
const html = readFileSync(new URL('../web/index.html', import.meta.url), 'utf8');
const arabic = /[\u0600-\u06ff]/;

const match = app.match(/const liveText=([\s\S]*?);\n/);
assert.ok(match, 'liveText not found in app.mjs');
const liveText = eval(match[1]);

test('liveText writes only on a real change (no status re-announce churn)', () => {
  let writes = 0, value = '';
  const node = {};
  Object.defineProperty(node, 'textContent', {
    get: () => value,
    set: v => { writes++; value = v; },
  });
  liveText(node, 'الوجبات: 4');
  liveText(node, 'الوجبات: 4'); // status() reruns on every planner input
  liveText(node, 'الوجبات: 4');
  assert.equal(writes, 1, 'identical status text must not replace the node');
  liveText(node, 'الوجبات: 5');
  assert.equal(writes, 2);
  assert.equal(node.textContent, 'الوجبات: 5');
  liveText(node, '');
  assert.equal(writes, 3, 'clearing is a real change');
});

test('passive status regions go through liveText; action feedback does not', () => {
  for (const id of ['catalog-search-status', 'catalog-count', 'meal-count',
                    'dislike-count', 'split-note', 'step-count'])
    assert.match(app, new RegExp(`liveText\\(\\$\\('${id}'\\)`), id);
  assert.match(app, /liveText\(uncovered,/);
  assert.match(app, /liveText\(pickedCount,/);
  // Copy/share/download must re-announce when the same action repeats.
  assert.match(app, /statusNode\.textContent=phrase\('اتنسخت\./);
  assert.doesNotMatch(app, /liveText\(statusNode/);
});

test('new status regions: dislike count and split note announce changes', () => {
  assert.match(html, /<p id="dislike-count" class="muted" role="status"><\/p>/);
  assert.match(html, /<p id="split-note" class="muted" role="status"><\/p>/);
  // The note explains why the split checkbox became disabled, so both
  // the store select and the checkbox itself describe themselves by it.
  assert.match(html, /<select id="store" aria-describedby="split-note">/);
  assert.match(html, /<input id="split" type="checkbox" checked aria-describedby="split-note">/);
  // Coverage hint deleted as a duplicate; city/store live folded under
  // purchase details and the review step warns when a city has no data.
  assert.doesNotMatch(html, /id="coverage"/);
  assert.match(html, /<details class="purchase-details">/);
});

test('every static control has an explicit label association', () => {
  const labelFors = [...html.matchAll(/<label[^>]*\bfor="([^"]+)"/g)].map(m => m[1]);
  const controlIds = [...html.matchAll(/<(?:input|select) id="([^"]+)"/g)].map(m => m[1]);
  assert.ok(controlIds.length >= 12);
  for (const id of controlIds)
    assert.ok(labelFors.includes(id), `no <label for="${id}">`);
  // Generated checkboxes get the same explicit association, not only
  // wrapping (some AT/browser combos resolve wrapping unreliably).
  assert.match(app, /label\.htmlFor=id;input\.type='checkbox'/);
  assert.match(app, /l\.htmlFor=cb\.id/); // recipe choices
  assert.match(app, /label\.htmlFor=tick\.id/); // shopping ticks
  assert.match(app, /remainingOnly\.htmlFor='remaining-only'/);
  assert.match(app, /tick\.id='pick-'\+c\.store\+'-'\+l\.ingredient/);
});

test('every aria-describedby / aria-controls token in markup resolves', () => {
  const ids = new Set([...html.matchAll(/\bid="([^"]+)"/g)].map(m => m[1]));
  for (const attr of ['aria-describedby', 'aria-controls', 'aria-labelledby'])
    for (const [, value] of html.matchAll(new RegExp(`${attr}="([^"]+)"`, 'g')))
      for (const token of value.split(/\s+/))
        assert.ok(ids.has(token), `${attr} token "${token}" has no element`);
});

test('grouped controls are named by their section heading', () => {
  for (const [group, title] of [['equipment-options', 'equipment-title'],
                                ['catalog-rows', 'catalog-title'],
                                ['pantry-lots', 'pantry-title'],
                                ['review-summary', 'review-title']])
    assert.match(html, new RegExp(
      `<div id="${group}" role="group" aria-labelledby="${title}">`), group);
  assert.match(html, /<form id="planner" novalidate aria-label="[^"]*[\u0600-\u06ff][^"]*">/);
  assert.match(app, /\$\('planner'\)\.setAttribute\('aria-label',phrase\('مخطط الوجبات','Meal planner'\)\)/);
  // #result is focused after calculating; it needs a name in both
  // languages (set from JS so the static article stays bare).
  assert.match(app, /\$\('result'\)\.setAttribute\('aria-label',phrase\('نتيجة الخطة','Plan result'\)\)/);
});

test('noscript explains the lab bilingually, fictional-labelled', () => {
  const block = html.match(/<noscript>([\s\S]*?)<\/noscript>/);
  assert.ok(block, 'noscript missing: blank labels with JS off explain nothing');
  assert.match(block[1], arabic);
  assert.match(block[1], /خياليين/);
  assert.match(block[1], /<p lang="en" dir="ltr">[^<]*fictional[^<]*<\/p>/);
  assert.doesNotMatch(block[1], /aria-live/);
});

test('language switch is announced in the new language', () => {
  assert.match(html, /<span id="lang-status" class="visually-hidden" role="status"><\/span>/);
  // Set only in the toggle handler, never in labels(), so first load
  // (which calls labels()) does not announce a switch that never happened.
  const labelsBlock = app.slice(app.indexOf('function labels()'),
                                app.indexOf("$('lang').onclick"));
  assert.doesNotMatch(labelsBlock, /lang-status/);
  assert.match(app, /\$\('lang-status'\)\.textContent=phrase\('اللغة دلوقتي: العربية','Language is now English'\)/);
});

test('date input follows the UI language; search input is bidi-auto', () => {
  assert.match(app, /\$\('pantry-expiry'\)\.lang=locale\(\)/);
  assert.match(html, /<input id="catalog-search" type="search" dir="auto" spellcheck="false" enterkeyhint="search"/);
  assert.match(html, /<input id="people"[^>]*enterkeyhint="next"/);
  assert.match(html, /<input id="budget"[^>]*enterkeyhint="next"/);
  assert.match(html, /<input id="pantry-amount"[^>]*aria-describedby="pantry-help">/);
  assert.match(html, /<input id="pantry-expiry"[^>]*aria-describedby="pantry-help">/);
  assert.match(html, /<p class="muted" id="pantry-help" data-i18n="pantryHelp"><\/p>/);
});

test('hiding the focused recipe row moves focus, never drops it', () => {
  const block = app.slice(app.indexOf('function applyCatalogFilter()'),
                          app.indexOf('function updateCatalog()'));
  assert.match(block, /const focusedRow=document\.activeElement\?\.closest\?\.\('\.recipe-choice'\)/);
  assert.match(block, /if\(focusedRow\?\.hidden\)\{/);
  assert.match(block, /rows\.slice\(at\+1\)\.find\(r=>!r\.hidden\)\|\|rows\.slice\(0,at\)\.reverse\(\)\.find\(r=>!r\.hidden\)/);
  assert.match(block, /\(next\?\.querySelector\('input'\)\|\|\$\('catalog-search-status'\)\)\.focus\(\)/);
  // The fallback target must be programmatically focusable.
  assert.match(html, /<p id="catalog-search-status" class="hint" role="status" tabindex="-1"><\/p>/);
});

test('ticking under remaining-only moves focus to the next visible tick', () => {
  assert.match(app, /if\(tick\.checked&&screens\.shopping\.classList\.contains\('remaining-only'\)\)/);
  assert.match(app, /ticks\.slice\(at\+1\)\.find\(x=>!x\.checked\)\|\|ticks\.slice\(0,at\)\.reverse\(\)\.find\(x=>!x\.checked\)/);
  assert.match(app, /\(next\|\|remainingBox\)\.focus\(\)/);
});

test('result tabpanels are focusable (APG tabs pattern)', () => {
  assert.match(app, /screen\.setAttribute\('aria-labelledby',button\.id\);screen\.tabIndex=0;/);
});

test('copy/share/download actions describe themselves by their status', () => {
  for (const id of ['plan-copy-status', 'shopping-copy-status'])
    assert.match(app, new RegExp(`\\.id='${id}'`), id);
  assert.equal((app.match(/setAttribute\('aria-describedby','plan-copy-status'\)/g) || []).length, 3);
  assert.equal((app.match(/setAttribute\('aria-describedby','shopping-copy-status'\)/g) || []).length, 3);
  assert.match(app, /remainingBox\.setAttribute\('aria-controls','shopping-basket'\)/);
  assert.match(app, /clearTicks\.setAttribute\('aria-controls','shopping-basket'\)/);
  assert.match(app, /basket\.id='shopping-basket'/);
  assert.match(app, /pickedBar\.setAttribute\('aria-describedby','picked-count'\)/);
});

test('add-lot keeps its status description when the error token clears', () => {
  assert.match(html, /<button type="button" id="add-lot" aria-controls="pantry-lots" aria-describedby="pantry-status"/);
  assert.match(html, /<button type="button" id="clear-lot" aria-controls="pantry-lots" aria-describedby="pantry-status"/);
  // The too-many-lots path must add form-error beside pantry-status,
  // not replace it, or clearInvalidMarks would strip the description.
  assert.match(app, /\$\('add-lot'\)\.setAttribute\('aria-describedby','pantry-status form-error'\)/);
});

test('wizard navigation buttons name the step they control', () => {
  for (const [id, step] of [['next1', 1], ['back1', 0], ['next2', 2], ['back2', 1]])
    assert.match(html, new RegExp(`id="${id}" aria-controls="wizard-step-${step}"`), id);
  assert.match(html, /<button class="primary" type="submit" aria-controls="result"/);
  assert.match(html, /<select id="dataset" aria-controls="catalog-panel">/);
});

test('fictional store letter is bidi-isolated inside the Arabic title', () => {
  assert.match(app, /storeName\.append\(el\('bdi',c\.store==='fixture_a'\?'A':c\.store==='fixture_b'\?'B':phrase\('غير معروف','unknown'\)\)\)/);
  assert.match(app, /el\('strong',phrase\('متجر افتراضي ','Fictional store '\)\)/);
});
