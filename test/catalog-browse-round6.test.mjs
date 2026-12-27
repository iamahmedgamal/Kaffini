// Round-6 lane F: recipe browse/search polish (selected-only chip, empty
// state, ingredient previews, meal counts, card hierarchy). Web only;
// filtering still only hides rows and never deselects or persists.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {CATALOG} from '../src/catalog-data.mjs';
import {INGREDIENTS} from '../src/fixtures.mjs';

const app = readFileSync(new URL('../web/app.mjs', import.meta.url), 'utf8');
const html = readFileSync(new URL('../web/index.html', import.meta.url), 'utf8');
const css = readFileSync(new URL('../web/style.css', import.meta.url), 'utf8');
const applyBlock = app.slice(app.indexOf('function applyCatalogFilter()'),
                             app.indexOf('function updateCatalog()'));

test('markup: tools card, selected-only chip, clear, empty state inside panel', () => {
  assert.match(html, /<div class="catalog-tools">/);
  assert.match(html, /<button type="button" id="catalog-selected-only" aria-pressed="false" aria-controls="catalog-rows" aria-describedby="catalog-search-status" data-i18n="selectedOnly">/);
  assert.match(html, /<div id="catalog-empty" class="catalog-empty" hidden><strong id="catalog-empty-title" data-i18n="catalogNoMatch"><\/strong><p id="catalog-empty-help" class="muted" data-i18n="catalogNoMatchHelp"><\/p><\/div>/);
  // Order: search tools, then rows, then the empty card where rows were.
  const at = id => html.indexOf(`id="${id}"`);
  assert.ok(at('catalog-panel') < at('catalog-search'));
  assert.ok(at('catalog-search') < at('catalog-selected-only'));
  assert.ok(at('catalog-selected-only') < at('catalog-rows'));
  assert.ok(at('catalog-rows') < at('catalog-empty'));
  assert.ok(at('catalog-empty') < at('catalog-uncovered'));
});

test('AR/EN copy is complete and clear now covers every filter', () => {
  for (const key of ['selectedOnly', 'catalogNoMatch', 'catalogNoMatchHelp'])
    assert.match(app, new RegExp(`(?:^|[,{]\\s*)${key}:\\['[^']*[\\u0600-\\u06ff][^']*','[^']*[A-Za-z][^']*'\\]`),
      `missing bilingual dict entry: ${key}`);
  assert.match(app, /clearSearch:\['امسح البحث وكل الفلاتر','Clear search and all filters'\]/);
  assert.match(app, /لسه ما اخترتش وصفات/);
  assert.match(app, /You have not selected any recipes yet/);
  assert.match(app, /مختارة مخفية/);
  assert.match(app, /selected hidden/);
});

test('selected-only joins search+meal, resets on clear, never deselects/persists', () => {
  assert.match(app, /let catalogSelectedOnly=false;/);
  assert.match(app, /function catalogFilterActive\(\)\{[^}]*\|\|catalogSelectedOnly\}/);
  assert.match(applyBlock, /\(!catalogSelectedOnly\|\|cb\.checked\)/);
  assert.doesNotMatch(applyBlock, /checked\s*=/, 'filter must not change selection');
  assert.match(app, /catalogSelectedOnly=false;\$\('catalog-selected-only'\)\.setAttribute\('aria-pressed','false'\)/);
  assert.match(app, /\$\('catalog-selected-only'\)\.onclick=\(\)=>\{catalogDeselectGrace\.clear\(\);catalogSelectedOnly=!catalogSelectedOnly;\$\('catalog-selected-only'\)\.setAttribute\('aria-pressed',String\(catalogSelectedOnly\)\);applyCatalogFilter\(\)\}/);
  assert.doesNotMatch(app, /localStorage\.(?:setItem|getItem)\('kaffini-(?:catalog|search|selected)/,
    'browse filter state is session-only, never persisted');
  // Validation still reveals hidden rows because active includes the chip.
  assert.match(app, /catalogFilterActive\(\)\)clearCatalogFilter\(\);/);
});

test('empty state and hidden-selected count follow the shown rows', () => {
  assert.match(applyBlock, /const empty=\$\('catalog-empty'\);empty\.hidden=shown!==0;/);
  assert.match(applyBlock, /noneSelected=catalogSelectedOnly&&!selectedTotal/);
  assert.match(applyBlock, /else if\(cb\.checked\)hiddenSelected\+\+/);
  assert.match(applyBlock, /\$\('catalog-selected-only'\)\.textContent=t\('selectedOnly'\)\+' · '\+int\(selectedTotal\)/);
});

test('every recipe previews its ingredients bilingually, deduplicated', () => {
  assert.match(app, /preview\.dataset\.ar='المكونات: '\+ings\.slice\(0,4\)\.map\(i=>i\.ar\)\.join\(' · '\)\+\(ings\.length>4\?' · وغيرها':''\)/);
  assert.match(app, /preview\.dataset\.en='Ingredients: '\+ings\.slice\(0,4\)\.map\(i=>i\.en\)\.join\(' · '\)\+\(ings\.length>4\?' · and more':''\)/);
  assert.match(app, /append\(content,title,meta,preview,reason\)/);
  assert.match(app, /cb\.setAttribute\('aria-describedby',meta\.id\+' '\+preview\.id\+' '\+reason\.id\)/);
  const known = new Set([...CATALOG.ingredients, ...INGREDIENTS].map(i => i.id));
  for (const r of CATALOG.recipes) {
    assert.ok(r.items.length > 0, `${r.id} has ingredients to preview`);
    for (const item of r.items)
      assert.ok(known.has(item.ingredient), `${r.id}: preview name resolves for ${item.ingredient}`);
  }
});

test('meal filter options carry live counts from the catalog', () => {
  assert.match(app, /for\(const o of \$\('catalog-meal-filter'\)\.options\)o\.textContent=t\(o\.dataset\.i18n\)\+' \('\+int\(o\.value==='all'\?CATALOG\.recipes\.length:CATALOG\.recipes\.filter\(r=>r\.meals\.includes\(o\.value\)\)\.length\)\+'\)'/);
  for (const meal of ['breakfast', 'lunch', 'dinner']) {
    const n = CATALOG.recipes.filter(r => r.meals.includes(meal)).length;
    assert.ok(n > 0 && n <= CATALOG.recipes.length, `${meal} count ${n}`);
  }
  assert.ok(CATALOG.recipes.filter(r => r.meals.includes('breakfast')).length
            < CATALOG.recipes.length, 'breakfast count really narrows');
});

const lum = hex => {
  const c = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map(x => x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4);
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
};
const ratio = (a, b) => {
  const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m);
  return (x + 0.05) / (y + 0.05);
};

test('css: identity variables only, AA pairs, 48px chips, checked/empty states', () => {
  const block = css.slice(css.indexOf('/* Round 6 lane F'));
  assert.ok(block.length > 0, 'round-6 block present');
  const noComments = block.replace(/\/\*[\s\S]*?\*\//g, '');
  assert.doesNotMatch(noComments, /#[0-9a-fA-F]{3,8}\b/,
    'no new colour: existing theme variables only');
  // Text pairs the new surfaces introduce (light / dark theme values).
  const textPairs = [
    ['#324B32', '#FFF9EE'], ['#324B32', '#E3EAD8'], // meta/empty title on paper/soft
    ['#5B6254', '#E3EAD8'], ['#5B6254', '#FFF9EE'], // muted help/preview
    ['#AFC6A0', '#1D241C'], ['#AFC6A0', '#263C2A'],
    ['#BAC7B2', '#263C2A'], ['#BAC7B2', '#1D241C'],
    ['#F9F2E3', '#324B32'], ['#F5EDDE', '#263C2A'], // pressed chip
    ['#324B32', '#FFF9EE'], ['#D8E9CB', '#1D241C'], // status on paper
  ];
  for (const [fg, bg] of textPairs)
    assert.ok(ratio(fg, bg) >= 4.5, `${fg} on ${bg} = ${ratio(fg, bg).toFixed(2)}`);
  // Control boundaries against the soft tools card.
  assert.ok(ratio('#64755A', '#E3EAD8') >= 3);
  assert.ok(ratio('#7E9377', '#263C2A') >= 3);
  assert.match(block, /\.catalog-chips button\{[^}]*border-radius:999px;min-height:48px/);
  assert.match(block, /#catalog-selected-only\[aria-pressed="true"\]\{background:var\(--action-bg\);color:var\(--action-ink\)/);
  assert.match(block, /\.recipe-choice:has\(>input:checked\)\{background:var\(--soft\)/);
  assert.match(block, /\.catalog-empty\{[^}]*border:1\.5px dashed var\(--control-line\)/);
  // Forced-colours rules join the existing last block (older tests read it).
  assert.match(css, /#catalog-selected-only\[aria-pressed="true"\]\{background:Highlight;color:HighlightText/);
  assert.match(css, /\.recipe-choice:has\(>input:checked\)\{border-inline-start:4px solid Highlight\}/);
  assert.match(block, /@media print\{\.catalog-tools,\.catalog-empty\{display:none!important\}\}/);
  // [hidden] still wins over the card display for filtered-out rows.
  assert.ok(css.indexOf('\n[hidden]{display:none!important}') <
            css.indexOf('/* Round 6 lane F'));
  assert.doesNotMatch(noComments, /\.recipe-choice\{[^}]*display:/,
    'card rule must not resurrect hidden rows');
});
