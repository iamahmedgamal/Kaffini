// Round-5 lane C: catalog recipe search/filter (web only, no persistence).
// app.mjs needs a DOM, so it is read as text; the pure normaliser is
// extracted and exercised for real against the shipped catalog data.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {CATALOG} from '../src/catalog-data.mjs';

const app = readFileSync(new URL('../web/app.mjs', import.meta.url), 'utf8');
const html = readFileSync(new URL('../web/index.html', import.meta.url), 'utf8');
const css = readFileSync(new URL('../web/style.css', import.meta.url), 'utf8');

const match = app.match(/const normalizeSearchText=([\s\S]*?);\n/);
assert.ok(match, 'normalizeSearchText not found in app.mjs');
const normalizeSearchText = eval(match[1]);

const ingredientById = Object.fromEntries(CATALOG.ingredients.map(x => [x.id, x]));
const haystack = r => normalizeSearchText(
  [r.ar, r.en, ...r.items.flatMap(x => {
    const i = ingredientById[x.ingredient];
    return i ? [i.ar, i.en] : [];
  })].join(' '));
const search = (query, mealFilter = 'all') => {
  const terms = normalizeSearchText(query).split(' ').filter(Boolean);
  return CATALOG.recipes.filter(r =>
    (mealFilter === 'all' || r.meals.includes(mealFilter)) &&
    terms.every(term => haystack(r).includes(term)));
};

test('normaliser folds Arabic spelling variants and Latin case/accents', () => {
  assert.equal(normalizeSearchText('  عَدَس  '), normalizeSearchText('عدس')); // tashkeel
  assert.equal(normalizeSearchText('إفطار'), normalizeSearchText('افطار')); // hamza forms
  assert.equal(normalizeSearchText('طماطمـ'), normalizeSearchText('طماطم')); // tatweel
  assert.equal(normalizeSearchText('وصفة'), normalizeSearchText('وصفه')); // ة/ه
  assert.equal(normalizeSearchText('Lentil'), 'lentil');
  assert.equal(normalizeSearchText(''), '');
  assert.equal(normalizeSearchText(null), '');
});

test('search matches recipe names and ingredients in both languages', () => {
  assert.ok(search('عدس').length > 0, 'Arabic ingredient search finds recipes');
  assert.deepEqual(search('عدس').map(r => r.id), search('lentil').map(r => r.id),
    'Arabic and English ingredient terms find the same recipes');
  assert.deepEqual(search('عَدَس').map(r => r.id), search('عدس').map(r => r.id),
    'tashkeel in the query does not change results');
  assert.ok(search('فول').length > 0 && search('fava').length > 0);
  assert.equal(search('zzzz-no-such-recipe').length, 0);
  assert.equal(search('').length, CATALOG.recipes.length, 'empty query shows all');
});

test('meal filter narrows by slot and combines with search', () => {
  for (const meal of ['breakfast', 'lunch', 'dinner']) {
    const rows = search('', meal);
    assert.ok(rows.length > 0);
    // Breakfast/lunch narrow the list; every catalog recipe serves dinner.
    if (meal !== 'dinner') assert.ok(rows.length < CATALOG.recipes.length);
    assert.ok(rows.every(r => r.meals.includes(meal)));
  }
  assert.ok(search('فول', 'breakfast').every(r => r.meals.includes('breakfast')));
  assert.ok(search('فول', 'breakfast').length <= search('فول').length);
});

test('markup: labelled search + meal filter, live status, clear control', () => {
  assert.match(html, /<input id="catalog-search" type="search"[^>]*aria-controls="catalog-rows"/);
  assert.match(html, /aria-describedby="catalog-search-help catalog-search-status"/);
  assert.match(html, /<select id="catalog-meal-filter"[^>]*aria-controls="catalog-rows"/);
  for (const value of ['all', 'breakfast', 'lunch', 'dinner'])
    assert.match(html, new RegExp(`<option value="${value}" data-i18n="\\w+">`));
  assert.match(html, /<p id="catalog-search-status"[^>]*role="status"/);
  assert.match(html, /<button type="button" id="catalog-search-clear"[^>]*\bhidden>/);
  // Search controls live inside the expanded-catalog panel only.
  assert.ok(html.indexOf('id="catalog-panel"') < html.indexOf('id="catalog-search"'));
  assert.ok(html.indexOf('id="catalog-search"') < html.indexOf('id="catalog-rows"'));
});

test('filtering only hides rows: never deselects, persists, or invalidates', () => {
  const block = app.slice(app.indexOf('function applyCatalogFilter()'),
                          app.indexOf('function updateCatalog()'));
  assert.match(block, /row\.hidden=!visible/);
  assert.doesNotMatch(block, /checked\s*=/, 'filter must not change selection');
  assert.doesNotMatch(app, /localStorage\.(?:setItem|getItem)\('kaffini-(?:catalog|search)/,
    'search/filter state is session-only, never persisted');
  // Typing in search must not clear a calculated result via planner input.
  assert.match(app, /'catalog-search','catalog-meal-filter'\]\.includes\(e\.target\.id\)/);
  // Hidden rows really disappear: the [hidden] rule follows .recipe-choice.
  assert.ok(css.indexOf('\n[hidden]{display:none!important}') >
            css.indexOf('.recipe-choice{display:flex!important'),
    '[hidden] must win over .recipe-choice display');
});

test('clear/Escape reset the filter and validation reveals hidden rows', () => {
  assert.match(app, /\$\('catalog-search-clear'\)\.onclick=\(\)=>clearCatalogFilter\(true\)/);
  assert.match(app, /e\.key==='Escape'&&catalogFilterActive\(\)/);
  assert.match(app, /catalogFilterActive\(\)\)clearCatalogFilter\(\);/,
    'validation clears the filter before focusing a recipe');
  assert.match(app, /\$\('catalog-search'\)\.addEventListener\('input',\(\)=>\{catalogDeselectGrace\.clear\(\);applyCatalogFilter\(\)\}\)/);
  assert.match(app, /\$\('catalog-meal-filter'\)\.addEventListener\('change',\(\)=>\{catalogDeselectGrace\.clear\(\);applyCatalogFilter\(\)\}\)/);
});

test('AR/EN copy is complete for every new string', () => {
  for (const key of ['catalogSearch', 'catalogSearchHelp', 'catalogMealFilter',
                     'allMeals', 'breakfast', 'lunch', 'dinner', 'clearSearch'])
    assert.match(app, new RegExp(`(?:^|[,{]\\s*)${key}:\\['[^']*[\\u0600-\\u06ff][^']*','[^']*[A-Za-z][^']*'\\]`),
      `missing bilingual dict entry: ${key}`);
  assert.match(app, /\$\('catalog-search'\)\.placeholder=phrase\('[^']*','[^']*'\)/);
  assert.match(app, /selected recipes that are hidden stay selected/);
  assert.match(app, /الوصفات المختارة المخفية لسه مختارة/);
  assert.match(app, /No recipes match this search/);
});
