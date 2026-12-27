// Round-8 lane F: planner flows / validation / empty-no-feasible exits /
// search UX. app.mjs needs a DOM, so it is read as text; the pure number
// parser and search-term matcher are extracted and exercised for real.
// No new i18n dict/messages keys: every new string is an inline phrase()
// AR/EN pair, so an i18n lane can lift them without key collisions.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {CATALOG} from '../src/catalog-data.mjs';

const app = readFileSync(new URL('../web/app.mjs', import.meta.url), 'utf8');
const html = readFileSync(new URL('../web/index.html', import.meta.url), 'utf8');

const extract = name => {
  const match = app.match(new RegExp(`const ${name}=([^\\n]*);\\n`));
  assert.ok(match, `${name} not found in app.mjs`);
  return eval(match[1]);
};
const normalizeDigits = extract('normalizeDigits');
const parsePlannerNumber = extract('parsePlannerNumber');
const normalizeSearchText = eval(
  app.match(/const normalizeSearchText=([\s\S]*?);\n/)[1]);
const searchTermMatches = extract('searchTermMatches');

test('full-width digits and dot-thousands parse like other typing habits', () => {
  assert.equal(normalizeDigits('１８０'), '180');
  assert.equal(parsePlannerNumber('１８０．５０'.replace('．', '.')), 180.5);
  assert.equal(parsePlannerNumber('1.000.000'), 1000000);
  assert.equal(parsePlannerNumber('12.345.678'), 12345678);
  // Single dot stays a decimal point; malformed groups stay rejected.
  assert.equal(parsePlannerNumber('180.500'), 180.5);
  assert.equal(parsePlannerNumber('1.00.000'), null);
  assert.equal(parsePlannerNumber('1.0000.000'), null);
  assert.equal(parsePlannerNumber('1..000.000'), null);
});

test('search: ال-prefixed terms match the bare word, short terms untouched', () => {
  assert.equal(searchTermMatches('عدس بني جاف', 'العدس'), true);
  assert.equal(searchTermMatches('العدس', 'عدس'), true, 'substring still works');
  assert.equal(searchTermMatches('فول مطبوخ', 'الفول'), true);
  assert.equal(searchTermMatches('فول', 'العدس'), false);
  assert.equal(searchTermMatches('الى', 'ال'), true, 'ال alone is not stripped');
  assert.equal(searchTermMatches('lentil', 'العدس'), false);
  // Against the shipped catalog: العدس finds exactly what عدس finds.
  const byId = Object.fromEntries(CATALOG.ingredients.map(x => [x.id, x]));
  const haystack = r => normalizeSearchText(
    [r.ar, r.en, ...r.items.flatMap(x => {
      const i = byId[x.ingredient];
      return i ? [i.ar, i.en] : [];
    })].join(' '));
  const find = q => CATALOG.recipes
    .filter(r => searchTermMatches(haystack(r), normalizeSearchText(q)))
    .map(r => r.id);
  assert.ok(find('عدس').length > 0);
  assert.deepEqual(find('العدس'), find('عدس'));
});

test('search haystack carries meal words and is cached per recipe', () => {
  assert.match(app, /breakfast:'فطار إفطار breakfast',lunch:'غدا غداء lunch',dinner:'عشا عشاء dinner'/);
  assert.match(app, /const recipeSearchCache=new Map\(\);/);
  assert.match(app, /recipeSearchCache\.set\(r\.id,cached\)/);
  // Catalog recipes search by their expanded-catalog ingredient names first.
  assert.match(app, /expandedNames\[x\.ingredient\]\|\|names\[x\.ingredient\]/);
  const block = app.slice(app.indexOf('function applyCatalogFilter()'),
                          app.indexOf('function updateCatalog()'));
  assert.match(block, /terms\.every\(term=>searchTermMatches\(haystack,term\)\)/);
  assert.doesNotMatch(block, /checked\s*=/, 'filter still never deselects');
});

test('punctuation-only search explains itself instead of claiming a filter', () => {
  const block = app.slice(app.indexOf('function applyCatalogFilter()'),
                          app.indexOf('function updateCatalog()'));
  assert.match(block, /rawQuery\.trim\(\)&&!terms\.length/);
  assert.match(block, /no searchable letters or numbers, so it does not narrow the results/);
  assert.match(block, /مفيهوش حروف أو أرقام قابلة للبحث/);
});

test('all-shown-ineligible search state names the exit, never auto-relaxes', () => {
  const block = app.slice(app.indexOf('function applyCatalogFilter()'),
                          app.indexOf('function updateCatalog()'));
  assert.match(block, /if\(visible\)\{shown\+\+;if\(cb\.disabled\)shownDisabled\+\+\}/);
  assert.match(block, /shown&&shownDisabled===shown/);
  assert.match(block, /Every recipe shown is unavailable under your current restrictions; review equipment, allergies and excluded ingredients above, or clear the search and filters/);
  assert.match(block, /كل الوصفات الظاهرة غير متاحة للاختيار بشروطك الحالية/);
});

test('empty catalog panel carries its own clear exit (JS-created, labelled)', () => {
  const block = app.slice(app.indexOf('function applyCatalogFilter()'),
                          app.indexOf('function updateCatalog()'));
  assert.match(block, /emptyClear\.id='catalog-empty-clear'/);
  assert.match(block, /emptyClear\.onclick=\(\)=>clearCatalogFilter\(true\)/);
  assert.match(block, /emptyClear\.textContent=t\('clearSearch'\)/,
    'reuses the existing dict label, refreshed on every filter pass/language');
  assert.match(block, /if\(!emptyClear\)\{/, 'created once, not per keystroke');
});

test('step-0 city/store folded; split note honest in expanded mode', () => {
  const status = app.slice(app.indexOf('function status()'),
                           app.indexOf('function renderLots()'));
  assert.match(html, /<details class="purchase-details"><summary data-i18n="purchaseDetails">/);
  assert.doesNotMatch(html, /id="coverage"|id="missing"|testOnly/);
  assert.match(status, /Comparison is not available for these recipes/);
  assert.match(status, /المقارنة مش متاحة مع الوصفات دي/);
  // Focusing city/store from a result exit opens the folded details first.
  assert.match(app, /querySelector\('\.purchase-details'\)\?\.setAttribute\('open',''\)/);
});

test('review shows only decision-changing rows and warns on bad inputs', () => {
  const review = app.slice(app.indexOf('function review()'),
                           app.indexOf('function renderPending()'));
  assert.match(review, /phrase\('الميزانية','Budget'\)/);
  assert.match(review, /if\(sel\.allergies\.length\)/);
  assert.match(review, /if\(sel\.dislikes\.length\)/);
  assert.match(review, /if\(sel\.pantryCount\)/);
  assert.doesNotMatch(review, /Meal details|sel\.equipment\.map|Two-store comparison/);
  assert.match(review, /People or budget is not valid yet/);
  assert.match(review, /عدد الأشخاص أو الميزانية مش صالحين لسه/);
  assert.doesNotMatch(html, /data-i18n="reviewHelp"|data-i18n="localMemory"/);
});

test('blur validation flags people/budget/pantry without stealing focus', () => {
  assert.match(app, /const softFieldCheck=\(id,key,valid\)=>\{const field=\$\(id\);field\.addEventListener\('blur'/);
  const block = app.slice(app.indexOf('const softFieldCheck'),
                          app.indexOf("$('catalog-search').addEventListener('input'"));
  assert.doesNotMatch(block, /\.focus\(\)/, 'blur check never moves focus');
  assert.match(block, /softFieldCheck\('people','invalidPeople'/);
  assert.match(block, /softFieldCheck\('budget','invalidBudget'/);
  assert.match(block, /softFieldCheck\('pantry-amount','invalidLotAmount'/);
  assert.match(block, /field\.value\.trim\(\)===''&&id==='pantry-amount'\)\{if\(errorKey===key\)setError\(\);return\}/,
    'empty optional pantry draft is not an error on blur');
  assert.match(block, /else if\(errorKey===key\)setError\(\)/,
    'fixing the field clears only its own error');
});

test('duplicate pantry lot merges with announcement; cap and overflow guard', () => {
  const add = app.slice(app.indexOf("$('add-lot').onclick"),
                        app.indexOf("$('clear-lot').onclick"));
  assert.match(add, /pantryLots\.find\(lot=>lot\.ingredient===ingredient&&lot\.expiresOn===expiresOn\)/);
  assert.match(add, /existingLot\.amount\+=amt/);
  assert.match(add, /Merged with the existing lot: /);
  assert.match(add, /اتجمعت مع نفس الكمية الموجودة: /);
  assert.match(add, /existingLot\.amount\+amt>1000000\)\{markInvalid\('invalidLotAmount'/);
  assert.match(add, /if\(!existingLot&&pantryLots\.length>=60\)/,
    'merging stays possible at the 60-lot cap');
  // A different expiry is still a separate lot (engine deducts by date).
  assert.match(add, /else pantryLots\.push\(\{ingredient,amount:amt/);
});

test('validate announces when it clears search/filters to reveal the catalog', () => {
  const validate = app.slice(app.indexOf('function validate(i)'),
                             app.indexOf('function move(index)'));
  const clearAt = validate.indexOf('clearCatalogFilter();');
  const noteAt = validate.indexOf('Search and filters were cleared');
  const emptyAt = validate.indexOf("markInvalid('catalogEmpty'");
  assert.ok(clearAt > -1 && noteAt > clearAt && noteAt < emptyAt,
    'note is appended before the early error returns');
  assert.match(validate, /اتمسح البحث والفلاتر علشان تشوف الكتالوج كله/);
});

test('no-feasible / over-budget exits focus the control that fixes them', () => {
  assert.match(app, /function editAtFocus\(index,id\)\{move\(index\);/);
  // Expanded no-best/no-cart: explicit scope exit to the dataset select,
  // never an automatic dataset switch.
  assert.equal((app.match(/Change recipes/g) || []).length, 2);
  assert.equal((app.match(/editAtFocus\(1,'dataset'\)/g) || []).length, 2);
  assert.equal((app.match(/\$\('dataset'\)\.value=(?!=)/g)||[]).length, 2, 'dataset set only by opt-in restore and the recipes screen (labelled in its note, select stays visible)');
  // Initial mode: city/store exit lands on the city select; budget exit too.
  assert.match(app, /Review city and store'\),\(\)=>editAtFocus\(0,'city'\)/);
  assert.match(app, /Review budget'\),\(\)=>editAtFocus\(0,'budget'\)/);
  // Over-budget gains a city/store/comparison exit and use-minimum lands
  // on the budget field showing the value it just set.
  assert.match(app, /Review city, store and comparison/);
  assert.match(app, /invalidate\(\);editAtFocus\(0,'budget'\)/);
  assert.match(app, /Review meals and restrictions'\),\(\)=>editAt\(1\)/);
});

test('planner persistence opt-in only; no stray dict keys', () => {
  const keys = [...app.matchAll(/localStorage\.(?:get|set)Item\(([^,)]*)/g)]
    .map(m => m[1]);
  for (const key of keys)
    assert.ok(key === "'kaffini-lang'" || key === 'themeStorage' || key === 'plannerStorage',
      `unexpected persisted key: ${key}`);
  // Dict + messages blocks keep their round-7 key sets (81 pairs total is
  // pinned by the dom-snapshot gate); lane F strings are inline phrase().
  const dictBlock = app.slice(app.indexOf('const dict={'),
                              app.indexOf('};', app.indexOf('const dict={')));
  assert.doesNotMatch(dictBlock, /round8|emptyClear|softField/);
});
