import test from 'node:test';
import assert from 'node:assert/strict';
import {buildShoppingListText, buildShoppingListPrintText, buildShoppingListCsv,
  shoppingListCsvFilename} from '../src/share-list.mjs';
import {buildMealPlanText, buildMealPlanPrintText, buildMealPlanCsv,
  mealPlanCsvFilename} from '../src/share-plan.mjs';

// Round 8 lane C: hostile-input boundary for share/CSV/print text.
// Builders degrade to fictional-labelled output, never throw, and a
// value-changing getter cannot make two passes disagree.

const moneyOf = p => (p / 100).toFixed(2) + ' EGP';
const listOpts = {lang: 'en', nameOf: id => id, unitOf: u => u, moneyOf};
const planOpts = {lang: 'en', nameOf: id => id, mealOf: m => m, dayOf: d => d, moneyOf};
const cart = (over = {}) => ({store: 'fixture_a', totalPiasters: 110,
  subtotalPiasters: 100, deliveryPiasters: 10,
  lines: [{ingredient: 'rice', packs: 1, packAmount: 1000, unit: 'g',
    costPiasters: 100, unused: 0}], ...over});
const slot = (over = {}) => ({date: '2026-12-26', meal: 'lunch',
  recipe: 'koshari', servings: 2, ...over});

test('null/primitive/throwing options never crash; disclaimer survives', () => {
  for (const bad of [null, undefined, 42, 'x', true]) {
    assert.match(buildShoppingListText(bad), /أسعار افتراضية/);
    assert.match(buildMealPlanText(bad), /أسعار افتراضية/);
    assert.match(buildShoppingListCsv(bad), /أسعار افتراضية/);
    assert.match(buildMealPlanCsv(bad), /أسعار افتراضية/);
    assert.match(buildShoppingListPrintText(bad), /أسعار افتراضية/);
    assert.match(buildMealPlanPrintText(bad), /أسعار افتراضية/);
  }
  const evil = {};
  for (const key of ['carts', 'plan', 'lang', 'totalPiasters', 'asOf', 'picked'])
    Object.defineProperty(evil, key, {get() { throw new Error(key); }});
  assert.match(buildShoppingListText(evil), /أسعار افتراضية/);
  assert.match(buildMealPlanCsv(evil), /أسعار افتراضية/);
});

test('throwing getters on carts, lines and slots degrade per-field', () => {
  const badCart = {store: 'fixture_a', subtotalPiasters: 100, deliveryPiasters: 10,
    get totalPiasters() { throw new Error('total'); },
    get lines() { throw new Error('lines'); }};
  const text = buildShoppingListText({...listOpts, carts: [badCart], totalPiasters: 110});
  assert.match(text, /Fictional prices/);
  assert.match(text, /\*Fictional checkout total: 1\.10 EGP\*$/);
  const badLine = {packs: 1, packAmount: 1, unit: 'g',
    get ingredient() { throw new Error('ing'); },
    get costPiasters() { throw new Error('cost'); }};
  const csv = buildShoppingListCsv({...listOpts, carts: [cart({lines: [badLine]})]});
  assert.match(csv, /^item,A,,no,1,1,g,,,/m);
  assert.match(csv, /Fictional prices/);
  const badSlot = {meal: 'lunch', recipe: 'x',
    get date() { throw new Error('date'); },
    get servings() { throw new Error('servings'); }};
  const planText = buildMealPlanText({...planOpts, plan: [badSlot], totalPiasters: 110});
  assert.match(planText, /not a nutrition plan/);
  assert.match(planText, /· lunch: x/);
  assert.doesNotMatch(planText, /servings/);
});

test('value-changing getters are snapshotted once (passes cannot disagree)', () => {
  let totalReads = 0;
  const shifting = cart();
  Object.defineProperty(shifting, 'totalPiasters',
    {get: () => (++totalReads === 1 ? 110 : 999)});
  const text = buildShoppingListText({...listOpts, carts: [shifting], totalPiasters: 110});
  assert.match(text, /Fictional math: 1\.00 EGP \+ 0\.10 EGP = 1\.10 EGP/);
  assert.doesNotMatch(text, /9\.99|does not equal/);
  let dateReads = 0;
  const shiftingSlot = slot();
  Object.defineProperty(shiftingSlot, 'date',
    {get: () => (++dateReads === 1 ? '2026-12-26' : '2027-01-01')});
  const planText = buildMealPlanText({...planOpts, plan: [shiftingSlot]});
  assert.match(planText, /\*2026-12-26\*/);
  assert.doesNotMatch(planText, /2027-01-01/);
});

test('Symbol and throwing-toString values fall back, never throw', () => {
  const text = buildShoppingListText({...listOpts, totalPiasters: 110,
    carts: [cart({store: Symbol('s'),
      lines: [{ingredient: Symbol('rice'), costPiasters: 100}]})],
    nameOf: () => Symbol('name'),
    asOf: {toString() { throw new Error('boom'); }}});
  assert.match(text, /Fictional store —/);
  assert.match(text, /☐ —/);
  assert.doesNotMatch(text, /Symbol|Fixture date/);
  const csv = buildMealPlanCsv({...planOpts, plan: [slot()],
    nameOf: () => ({toString() { throw new Error('boom'); }})});
  assert.match(csv, /Fictional prices/);
  assert.equal(shoppingListCsvFilename(Symbol('x')),
    'kaffini-shopping-list-fictional.csv');
  assert.equal(mealPlanCsvFilename({toString() { throw new Error('x'); }}),
    'kaffini-meal-plan-fictional.csv');
  // A picked set whose has() throws reads as nothing ticked.
  class EvilSet extends Set { has() { throw new Error('has'); } }
  const picked = buildShoppingListText({...listOpts, carts: [cart()],
    picked: new EvilSet()});
  assert.match(picked, /Ticked 0 of 1, 1 left/);
});

test('wider invisible/format characters are stripped in text and CSV', () => {
  const dirty = 'a\u3164b\uFFA0c\u2800d\uFFFCe\uFFF0f\u2065g\u{1BCA0}h\u{1D173}i\u115Fj\u17B4k';
  const invisible = /[\u115F\u17B4\u2065\u2800\u3164\uFFA0\uFFF0\uFFFC\u{1BCA0}\u{1D173}]/u;
  const text = buildShoppingListText({...listOpts, carts: [cart()],
    nameOf: () => dirty});
  assert.doesNotMatch(text, invisible);
  assert.match(text, /☐ a b c d e f g h i j k —/);
  const csv = buildMealPlanCsv({...planOpts, plan: [slot()], nameOf: () => dirty});
  assert.doesNotMatch(csv, invisible);
});

test('truncation never leaves orphan marks, modifiers or half a flag', () => {
  const name = suffix => buildShoppingListText({...listOpts, carts: [cart()],
    nameOf: () => suffix});
  const mark = name('x'.repeat(77) + 'e\u0301yyyy');
  assert.doesNotMatch(mark, /\u0301/);
  assert.match(mark, /x{77}e… —/);
  const flag = name('x'.repeat(78) + '\u{1F1EA}\u{1F1EC}yyyy');
  assert.doesNotMatch(flag, /[\u{1F1E6}-\u{1F1FF}]/u);
  assert.match(flag, /x{78}… —/);
  const tone = name('x'.repeat(77) + '\u{1F44D}\u{1F3FD}yyyy');
  assert.doesNotMatch(tone, /[\u{1F3FB}-\u{1F3FF}]/u);
  // A leading combining mark cannot fuse onto the preceding prefix.
  const lead = name('\u0301rice');
  assert.match(lead, /☐ rice —/);
});

test('arabic counted nouns follow the modulo rule past 100', () => {
  const items = n => buildShoppingListText({lang: 'ar',
    carts: [{store: 'a', lines: Array.from({length: n}, () => ({ingredient: 'r'}))}]});
  assert.match(items(103), /103 أصناف/);
  assert.match(items(110), /110 أصناف/);
  assert.match(items(111), /111 صنفًا/);
  assert.match(items(3), /3 أصناف/);
  // ISO 639-2/3 arabic tags keep the arabic disclaimer; 'arab' is not a tag.
  for (const lang of ['ara', 'arb', 'arb-EG'])
    assert.match(buildShoppingListText({carts: [], lang}), /أسعار افتراضية/, lang);
  assert.match(buildShoppingListText({carts: [], lang: 'arab'}), /Fictional prices/);
});

test('print text drops WhatsApp markers, keeps fictional label and caps', () => {
  const print = buildShoppingListPrintText({...listOpts, carts: [cart()],
    totalPiasters: 110, nameOf: () => '*rice*'});
  assert.doesNotMatch(print, /\*/);
  assert.match(print, /^Kaffini shopping list$/m);
  assert.match(print, /Fictional prices from an internal lab/);
  assert.match(print, /^Fictional checkout total: 1\.10 EGP$/m);
  assert.match(print, /☐ rice — buy 1/);
  const planPrint = buildMealPlanPrintText({...planOpts, plan: [slot()],
    totalPiasters: 110, lang: 'ar'});
  assert.doesNotMatch(planPrint, /\*/);
  assert.match(planPrint, /أسعار افتراضية/);
  assert.match(planPrint, /^إجمالي الشراء الافتراضي: 1\.10 EGP$/m);
});

test('csv formula guard covers whitespace-prefixed triggers from formatters', () => {
  const csv = buildShoppingListCsv({...listOpts, carts: [cart()],
    totalPiasters: 110, moneyOf: () => ' =SUM(A1:A9)'});
  assert.match(csv, /,'=SUM\(A1:A9\),/);
  assert.doesNotMatch(csv, /,=SUM/);
  const planCsv = buildMealPlanCsv({...planOpts, plan: [slot()],
    nameOf: () => '\t@SUM(A1:A9)'});
  assert.match(planCsv, /,'@SUM\(A1:A9\),/);
});
