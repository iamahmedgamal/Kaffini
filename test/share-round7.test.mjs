import test from 'node:test';
import assert from 'node:assert/strict';
import {buildShoppingListText, buildShoppingListCsv, shoppingListCsvFilename,
  SHARE_LIST_MAX_CHARS} from '../src/share-list.mjs';
import {buildMealPlanText, buildMealPlanCsv, mealPlanCsvFilename,
  SHARE_PLAN_MAX_CHARS} from '../src/share-plan.mjs';

// Round 7 lane C: share/CSV audit. The fictional disclaimer always
// travels; these tests pin the cap, exactness, sanitization and
// reconciliation holes found in the round 6 builders.

const moneyOf = p => (p / 100).toFixed(2) + ' EGP';
const listOpts = {lang: 'en', nameOf: id => id, unitOf: u => u, moneyOf};
const planOpts = {lang: 'en', nameOf: id => id, mealOf: m => m, dayOf: d => d, moneyOf};
const cart = (over = {}) => ({store: 'fixture_a', totalPiasters: 110,
  subtotalPiasters: 100, deliveryPiasters: 10,
  lines: [{ingredient: 'rice', packs: 1, packAmount: 1000, unit: 'g',
    costPiasters: 100, unused: 0}], ...over});

test('many stores: text cap holds, compact verified sum, disclaimer and total survive', () => {
  const carts = Array.from({length: 400}, (_, i) => cart({store: 's' + i}));
  for (const lang of ['en', 'ar']) {
    const text = buildShoppingListText({...listOpts, carts, totalPiasters: 44000, lang});
    assert.ok(text.length <= SHARE_LIST_MAX_CHARS, `length ${text.length}`);
    assert.match(text, lang === 'ar' ? /أسعار افتراضية/ : /Fictional prices/);
    assert.match(text, lang === 'ar'
      ? /مجموع المتاجر الافتراضية \(400 متجرًا افتراضيًا\) = 440\.00 EGP/
      : /Fictional stores combined \(400 fictional stores\) = 440\.00 EGP/);
    assert.match(text, lang === 'ar'
      ? /\*إجمالي الشراء الافتراضي: 440\.00 EGP\*$/
      : /\*Fictional checkout total: 440\.00 EGP\*$/);
    // The 400-term equation is never printed.
    assert.doesNotMatch(text, /\+ 1\.10 EGP \+ 1\.10 EGP \+ 1\.10 EGP/);
  }
  // A dozen stores still get the full equation.
  const twelve = buildShoppingListText({...listOpts,
    carts: Array.from({length: 12}, (_, i) => cart({store: 's' + i})),
    totalPiasters: 1320});
  assert.match(twelve, /Fictional stores combined: 1\.10 EGP \+ 1\.10 EGP/);
});

test('unsafe integers are never stated: no false equation, no 1e+21 anywhere', () => {
  const big = 2 ** 53; // big + 1 === big in float arithmetic
  const text = buildShoppingListText({...listOpts, totalPiasters: big,
    carts: [cart({totalPiasters: big, subtotalPiasters: big, deliveryPiasters: 1,
      lines: [{ingredient: 'rice', costPiasters: big}]})]});
  assert.doesNotMatch(text, /Fictional math|checkout total|9007199254740992/);
  const csv = buildShoppingListCsv({...listOpts, totalPiasters: 1e21,
    carts: [cart({totalPiasters: 1e21, lines: []})]});
  assert.doesNotMatch(csv, /1e\+21|checkout_total|store_total/);
  assert.match(csv, /Fictional prices/);
  // Counts follow the same rule in both builders.
  const planText = buildMealPlanText({...planOpts, people: 1e21,
    totalPiasters: 100, budgetPiasters: 100,
    plan: [{date: '2026-12-26', meal: 'lunch', recipe: 'x',
      servings: 1e21, reusedServings: 1e21}]});
  assert.doesNotMatch(planText, /1e\+21|People:|servings/);
  const listText = buildShoppingListText({...listOpts, totalPiasters: 110,
    carts: [cart({lines: [{ingredient: 'rice', packs: 1e21, packAmount: 1,
      unit: 'g', costPiasters: 100, unused: 0}]})]});
  assert.doesNotMatch(listText, /1e\+21|buy/);
});

test('exact reconciliation at the safe-integer edge', () => {
  const max = Number.MAX_SAFE_INTEGER;
  const opts = {...listOpts, moneyOf: p => String(p)};
  // subtotal + delivery overflows float precision: flag, never equate.
  const store = buildShoppingListText({...opts, totalPiasters: max,
    carts: [cart({totalPiasters: max, subtotalPiasters: max, deliveryPiasters: 1,
      lines: [{ingredient: 'rice', costPiasters: max}]})]});
  assert.doesNotMatch(store, /Fictional math/);
  assert.match(store, /does not equal the fictional store total/);
  // Two maximal lines cannot sum to one maximal subtotal.
  const lines = buildShoppingListText({...opts, totalPiasters: max,
    carts: [cart({totalPiasters: max, subtotalPiasters: max, deliveryPiasters: 0,
      lines: [{ingredient: 'a', costPiasters: max},
              {ingredient: 'b', costPiasters: max}]})]});
  assert.match(lines, /items do not add up/);
  // Store totals past the total are a mismatch, not a rounded equality.
  const cartsText = buildShoppingListText({...opts, totalPiasters: max,
    carts: [cart({totalPiasters: max, subtotalPiasters: max, deliveryPiasters: 0, lines: []}),
            cart({store: 'fixture_b', totalPiasters: 2, subtotalPiasters: 2,
              deliveryPiasters: 0, lines: []})]});
  assert.match(cartsText, /does not equal the sum of the fictional stores/);
  assert.doesNotMatch(cartsText, /stores combined/);
});

test('store subtotal + delivery mismatch is flagged in text and CSV, both languages', () => {
  const broken = [cart({totalPiasters: 999})];
  const en = buildShoppingListText({...listOpts, carts: broken, totalPiasters: 999});
  assert.match(en, /Note: the fictional basket subtotal plus delivery does not equal the fictional store total\./);
  assert.doesNotMatch(en, /Fictional math/);
  const ar = buildShoppingListText({...listOpts, carts: broken, totalPiasters: 999, lang: 'ar'});
  assert.match(ar, /ملحوظة: قيمة المشتريات والتوصيل لا يساويان إجمالي المتجر الافتراضي\./);
  const csv = buildShoppingListCsv({...listOpts, carts: broken, totalPiasters: 999});
  assert.match(csv, /^note,A,Note: the fictional basket subtotal plus delivery/m);
  for (const row of csv.replace(/^\uFEFF/, '').trimEnd().split('\r\n').slice(1))
    assert.match(row, /Fictional prices/);
  // A reconciling store gets the equation and no note.
  const ok = buildShoppingListText({...listOpts, carts: [cart()], totalPiasters: 110});
  assert.match(ok, /Fictional math: 1\.00 EGP \+ 0\.10 EGP = 1\.10 EGP/);
  assert.doesNotMatch(ok, /does not equal the fictional store total/);
  assert.doesNotMatch(buildShoppingListCsv({...listOpts, carts: [cart()], totalPiasters: 110}),
    /does not equal the fictional store total/);
});

test('amounts print without float noise or exponent notation', () => {
  const text = buildShoppingListText({...listOpts, totalPiasters: 110,
    carts: [cart({lines: [{ingredient: 'rice', packs: 1, packAmount: 0.1 + 0.2,
      unit: 'g', costPiasters: 100, unused: 1e-7}]})]});
  assert.match(text, /buy 1 × 0\.3 g · 1\.00 EGP · surplus 0\.0000001 g/);
  assert.doesNotMatch(text, /0\.30000000000000004|1e-7/);
  // Real fractions survive in the CSV machine cells.
  const csv = buildShoppingListCsv({...listOpts,
    carts: [cart({lines: [{ingredient: 'rice', packs: 1, packAmount: 0.5,
      unit: 'kg', costPiasters: 100, unused: 0.25}]})]});
  assert.match(csv, /^item,A,rice,no,1,0\.5,kg,0\.25,100,/m);
  // Amounts too large to state exactly are omitted, not approximated.
  const huge = buildShoppingListText({...listOpts, totalPiasters: 110,
    carts: [cart({lines: [{ingredient: 'rice', packs: 1, packAmount: 1e21,
      unit: 'g', costPiasters: 100, unused: Infinity}]})]});
  assert.doesNotMatch(huge, /buy|surplus|Infinity|1e\+21/);
});

test('invisible, tag and lone-surrogate characters are stripped everywhere', () => {
  const dirty = 'a\u2060b\u206Ac\u00ADd\u180Ee\u{E0041}f\uFE0Fg\u034Fh\u2061i\uD800j\uDC00k';
  const invisible = /[\u00AD\u034F\u180E\u2060-\u2064\u206A-\u206F\uFE0F\uD800-\uDFFF]/;
  const listText = buildShoppingListText({...listOpts, carts: [cart()],
    totalPiasters: 110, nameOf: () => dirty});
  assert.doesNotMatch(listText, invisible);
  assert.match(listText, /☐ a b c d e f g h i j k —/);
  const planCsv = buildMealPlanCsv({...planOpts, nameOf: () => dirty,
    plan: [{date: '2026-12-26', meal: 'lunch', recipe: 'x', servings: 1}]});
  assert.doesNotMatch(planCsv, invisible);
  assert.match(planCsv, /lunch,a b c d e f g h i j k,1/);
  // A megabyte label is bounded work and still length-capped with ellipsis.
  const huge = buildShoppingListText({...listOpts, carts: [cart()],
    totalPiasters: 110, nameOf: () => 'rice '.repeat(200000)});
  assert.ok(huge.length <= SHARE_LIST_MAX_CHARS);
  assert.match(huge, /… — buy/);
});

test('only real calendar dates reach filenames and the plan range', () => {
  assert.equal(shoppingListCsvFilename('2026-02-31'),
    'kaffini-shopping-list-fictional.csv');
  assert.equal(shoppingListCsvFilename('2026-02-29'),
    'kaffini-shopping-list-fictional.csv');
  assert.equal(shoppingListCsvFilename('2024-02-29'),
    'kaffini-shopping-list-fictional-2024-02-29.csv');
  assert.equal(mealPlanCsvFilename('1900-02-29'), 'kaffini-meal-plan-fictional.csv');
  assert.equal(mealPlanCsvFilename('2000-02-29'),
    'kaffini-meal-plan-fictional-2000-02-29.csv');
  assert.equal(mealPlanCsvFilename('2026-04-31'), 'kaffini-meal-plan-fictional.csv');
  const text = buildMealPlanText({...planOpts, plan: [
    {date: '2026-99-99', meal: 'lunch', recipe: 'x', servings: 1},
    {date: '2026-02-31', meal: 'lunch', recipe: 'x', servings: 1}]});
  assert.doesNotMatch(text, /2026-02-31 to 2026-99-99/);
  assert.match(text, /Fictional prices/);
});

test('plan grouping uses the cleaned date; unknown dates are explicit', () => {
  const text = buildMealPlanText({...planOpts, plan: [
    {date: '2026-12-26 ', meal: 'lunch', recipe: 'x', servings: 1},
    {date: '2026-12-26', meal: 'dinner', recipe: 'y', servings: 1},
    {meal: 'lunch', recipe: 'z', servings: 1}]});
  assert.equal(text.match(/\*2026-12-26\*/g).length, 1);
  assert.match(text, /3 meals over 1 day/);
  assert.match(text, /\*—\*\n· lunch: z/);
  // No known date at all: no invented day count, in either language.
  const undated = [{meal: 'lunch', recipe: 'x', servings: 1},
                   {meal: 'dinner', recipe: 'y', servings: 1}];
  assert.match(buildMealPlanText({...planOpts, plan: undated}), /^2 meals$/m);
  assert.match(buildMealPlanText({...planOpts, plan: undated, lang: 'ar'}), /^وجبتان$/m);
  // CSV day label comes from the cleaned date; undated rows stay empty.
  const csv = buildMealPlanCsv({...planOpts, plan: [
    {date: ' 2026-12-26', meal: 'lunch', recipe: 'x', servings: 1},
    {meal: 'dinner', recipe: 'y', servings: 1}]});
  assert.match(csv, /^meal,2026-12-26,2026-12-26,lunch,x,1/m);
  assert.match(csv, /^meal,,,dinner,y,1/m);
});

test('arabic locale tags keep the arabic disclaimer; english tags stay english', () => {
  for (const lang of ['ar', 'ar-EG', 'AR', 'ar_EG']) {
    assert.match(buildShoppingListText({carts: [], lang}), /أسعار افتراضية/, lang);
    assert.match(buildMealPlanCsv({plan: [], lang}), /أسعار افتراضية/, lang);
  }
  assert.match(buildShoppingListText({carts: []}), /أسعار افتراضية/);
  for (const lang of ['en', 'en-US', 'fr']) {
    assert.match(buildShoppingListText({carts: [], lang}), /Fictional prices/, lang);
  }
});

test('blank money formatting falls back to exact piasters; empty labels are explicit', () => {
  for (const money of [() => '', () => '   ', () => '***', () => { throw new Error('x'); }]) {
    const text = buildShoppingListText({...listOpts, carts: [cart()],
      totalPiasters: 110, moneyOf: money});
    assert.match(text, /\*Fictional checkout total: 110\*/);
    const csv = buildShoppingListCsv({...listOpts, carts: [cart()],
      totalPiasters: 110, moneyOf: money});
    // CSV keeps a literal '***' cell (no markdown there); blank or
    // throwing formatters fall back to the exact piasters.
    assert.match(csv, /^checkout_total,,Fictional checkout total,,,,,,110,(110|\*\*\*),/m);
    const planText = buildMealPlanText({...planOpts, totalPiasters: 110,
      budgetPiasters: 110, moneyOf: money,
      plan: [{date: '2026-12-26', meal: 'lunch', recipe: 'x', servings: 1}]});
    assert.match(planText, /\*Fictional checkout total: 110\*/);
  }
  // Text shows a dash for a missing name; CSV keeps the cell honestly empty.
  const text = buildShoppingListText({...listOpts, totalPiasters: 110,
    carts: [cart({lines: [{packs: 1, packAmount: 1, unit: 'g', costPiasters: 100}]})],
    nameOf: () => ''});
  assert.match(text, /☐ — — buy/);
  const csv = buildShoppingListCsv({...listOpts,
    carts: [cart({lines: [{packs: 1, packAmount: 1, unit: 'g', costPiasters: 100}]})],
    nameOf: () => ''});
  assert.match(csv, /^item,A,,no,1,1,g,,100,/m);
});

test('csv cells starting with ; cannot become formulas in semicolon locales', () => {
  const csv = buildShoppingListCsv({...listOpts, carts: [cart()],
    nameOf: () => ';=SUM(A1:A9)'});
  assert.match(csv, /^item,A,';=SUM\(A1:A9\),no,/m);
  const planCsv = buildMealPlanCsv({...planOpts, nameOf: () => ';=SUM(A1:A9)',
    plan: [{date: '2026-12-26', meal: 'lunch', recipe: 'x', servings: 1}]});
  assert.match(planCsv, /lunch,';=SUM\(A1:A9\),1/);
});

test('text builders are lazy: callbacks never run for lines past the cap', () => {
  let listCalls = 0;
  const lines = Array.from({length: 20000}, () => ({ingredient: 'rice',
    packs: 1, packAmount: 1000, unit: 'g', costPiasters: 100, unused: 0}));
  const listText = buildShoppingListText({...listOpts, totalPiasters: 110,
    carts: [cart({lines})],
    nameOf: () => { listCalls++; return 'Rice with a fairly long name'; }});
  assert.ok(listText.length <= SHARE_LIST_MAX_CHARS);
  assert.ok(listCalls < 200, `nameOf calls ${listCalls}`);
  // Kept body lines + omitted account for every body line exactly:
  // store head + 20000 items + subtotal/delivery + equation + the
  // items-vs-subtotal mismatch note (20000 x 100 != 100).
  const omitted = Number(listText.match(/…(\d+) lines omitted/)[1]);
  const bodyLines = listText.split('\n');
  const noteAt = bodyLines.findIndex(l => /lines omitted/.test(l));
  const kept = bodyLines.slice(4, noteAt).filter(l => l.trim()).length;
  assert.equal(kept + omitted, 20004);
  assert.match(listText, /Fictional prices/);
  assert.match(listText, /\*Fictional checkout total: 1\.10 EGP\*$/);

  let planCalls = 0;
  const plan = Array.from({length: 20000}, () => ({date: '2026-12-26',
    meal: 'lunch', recipe: 'koshari', servings: 2, reusedServings: 0}));
  const planText = buildMealPlanText({...planOpts, plan, totalPiasters: 110,
    nameOf: () => { planCalls++; return 'Koshari with a fairly long name'; }});
  assert.ok(planText.length <= SHARE_PLAN_MAX_CHARS);
  assert.ok(planCalls < 200, `nameOf calls ${planCalls}`);
  const planOmitted = Number(planText.match(/…(\d+) lines omitted/)[1]);
  const planLines = planText.split('\n');
  const planNoteAt = planLines.findIndex(l => /lines omitted/.test(l));
  const planKept = planLines.slice(3, planNoteAt).filter(l => l.trim()).length;
  assert.equal(planKept + planOmitted, 20002); // separator + day header + meals
  assert.match(planText, /not a nutrition plan/);
  assert.match(planText, /\*Fictional checkout total: 1\.10 EGP\*/);
});
