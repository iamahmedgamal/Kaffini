// Humanized premium pass (2026-12-27): the UI says each thing once.
// Static assertions over web/ sources, same style as the other UI tests.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const app = readFileSync(new URL('../web/app.mjs', import.meta.url), 'utf8');
const html = readFileSync(new URL('../web/index.html', import.meta.url), 'utf8');
const css = readFileSync(new URL('../web/style.css', import.meta.url), 'utf8');

test('header: brand, one line, small trial tag once, no subtitle/panel', () => {
  assert.match(app, /title:\['خطة أكل على قد ميزانيتك'/);
  assert.match(app, /lab:\['تجربة · أسعار خيالية','Trial · fictional prices'\]/);
  assert.doesNotMatch(html, /data-i18n="subtitle"/);
  assert.equal((html.match(/lab-tag/g) || []).length, 1);
  // No side start panel: pending renders nothing but an optional return.
  const pending = app.slice(app.indexOf('function renderPending()'),
                            app.indexOf('function invalidate()'));
  assert.doesNotMatch(pending, /ابدأ خطتك|Start your plan/); // lane I 3-step onboarding panel is concrete, not a start panel
  assert.match(app, /footer:\['الوصفات مسودات أصلية، ومش خطة غذائية أو نصيحة صحية\.'/);
});

test('planner: budget hero first, purchase folded, no test-data controls', () => {
  assert.ok(html.indexOf('id="budget"') < html.indexOf('id="people"'),
    'budget field comes before people');
  assert.match(html, /<details class="purchase-details"><summary data-i18n="purchaseDetails">/);
  assert.match(app, /purchaseDetails:\['تفاصيل الشراء','Purchase details'\]/);
  assert.doesNotMatch(html, /id="missing"|id="coverage"|test-details/);
  assert.doesNotMatch(app, /\$\('missing'\)|\$\('coverage'\)/);
  assert.match(app, /householdHelp:\['الإجمالي شامل العبوات والتوصيل التجريبيين\.'/);
});

test('meals: plain counter, one-word equipment, one-line warnings', () => {
  assert.match(html, /<p id="meal-count" class="counter muted" role="status">/);
  for (const label of ["'بوتاجاز','Stovetop'", "'تلاجة','Fridge'",
                       "'ترمومتر','Thermometer'"])
    assert.ok(app.includes(label), label);
  assert.match(app, /unknownAllergy:\['هنستبعد أي مكوّن معلومات حساسيته ناقصة\.'/);
  assert.match(app, /catalogSafety:\['وصفات مسودة مش مجرّبة في المطبخ، ومفيش ضمان حساسية\.'/);
  // No per-recipe unpriced repeat in the catalog rows.
  assert.doesNotMatch(app, /phrase\('سعر غير متاح','Unpriced'\)/);
});

test('suggest is independent, result in place, reroll excludes previous', () => {
  assert.ok(html.indexOf('id="suggest-week"') < html.indexOf('class="catalog-mode"'),
    'suggest box sits outside the catalog section');
  assert.match(html, /id="suggest-again"[^>]*hidden/);
  assert.match(app, /dislikedDishIds:reroll\?suggestPrevious:\[\]/);
  assert.match(app, /ids\.slice\(0,3\)\.map\(id=>name\(id\)\)/);
});

test('review/clear: decision rows only, clear only with a draft', () => {
  assert.doesNotMatch(html, /data-i18n="reviewHelp"|data-i18n="localMemory"/);
  assert.match(html, /id="clear-lot"[^>]*hidden/);
  assert.match(app, /function updateClearLot\(\)\{\$\('clear-lot'\)\.hidden=!pantryDraftPending\(\)\}/);
});

test('result: one hero, at most three facts, no kicker/city-store repeat', () => {
  assert.doesNotMatch(app, /ledger-kicker|ledger-label/);
  const hero = app.slice(app.indexOf("const hero=el('section'"),
                         app.indexOf('const ledgerActions='));
  // budget + (remaining|gap) + meals: five append sites, remaining/gap/candidate mutually exclusive, max three rendered.
  assert.equal((hero.match(/ledgerFacts\.append/g) || []).length, 5);
  assert.doesNotMatch(hero, /ledgerFacts\.append\(append\(el\('div'\),el\('small',phrase\('للفرد'/);
  assert.doesNotMatch(hero, /cityLabels|storeLabels|expandedMode/);
  // Recipe warning once, at the top of the plan list.
  assert.equal((app.match(/الوصفات مسودات مش مجرّبة؛ راجع المكونات والملصقات/g) || []).length, 1);
  assert.doesNotMatch(app, /وصفة افتراضية غير مجرّبة في المطبخ/);
  // Reuse is small text, not a badge.
  assert.match(app, /'reuse-note muted'/);
  // Plan CSV folded under the share menu.
  assert.match(app, /planShareMenu\.append\(planCsvBtn\)/);
});

test('shopping: total once, share/print visible, rest in menu, one-line prices', () => {
  assert.doesNotMatch(app, /shopping-total/);
  assert.equal((app.match(/receipt-total/g) || []).length, 1);
  assert.match(app, /shopActions\.append\(action\(phrase\('اطبع الخطة وقائمة التسوق','Print plan & shopping list'\)/);
  assert.match(app, /shopMenu\.append\(listCsvBtn\)/);
  assert.match(app, /sellerSourceLine\(phrase\('أرخص سعر: ','Cheapest: '\),best/);
  assert.doesNotMatch(app, /price-badge|علامة الاختيار لتنظيم القائمة/);
  assert.match(app, /compare-line muted/);
  assert.match(app, /how-calculated/);
});

test('settings merged to one edit; pantry tab only on actual deduction', () => {
  assert.equal((app.match(/phrase\('عدّل الخطة','Edit plan'\)/g) || []).length >= 1, true);
  const settings = app.slice(app.indexOf('const settings=panel('),
                             app.indexOf('if(hard&&best)'));
  assert.equal((settings.match(/action\(/g) || []).length, 2, 'one edit action and one local return');
  assert.equal((settings.match(/Edit plan/g) || []).length, 1);
  assert.equal((settings.match(/Back to plan/g) || []).length, 1);
  assert.match(app, /best\?\.pantryUsed\?\.length\?\{pantry:/);
});

test('calories/photo presented honestly; calm wording', () => {
  // Lane B (2026-12-27) wired the calories screens: search, photo
  // plate estimate and per-meal/day totals are real web features now,
  // labelled as estimates with their source, never exact numbers.
  assert.match(html, /id="calories-toggle"/);
  assert.match(html, /id="cal-search"/);
  assert.match(html, /id="cal-photo"/);
  assert.match(app, /caloriesNote:\['تقدير بمصدر مكتوب جنب كل رقم، ومش نصيحة طبية\./);
  assert.equal((app.match(/بنفسك|بإيدك/g) || []).length, 0);
});

test('radius system: 8 controls, 12 cards, pill chips, 48px targets', () => {
  assert.match(css, /button,input:not\(\[type=checkbox\]\),select\{border-radius:8px\}/);
  assert.match(css, /form,\.panel,\.basket-receipt,\.budget-ledger[^{]*\{border-radius:12px\}/);
  assert.match(css, /\.badge,\.catalog-chips button,progress\{border-radius:999px\}/);
  assert.match(css, /\.header-actions button,\.header-actions select\{[^}]*min-height:48px/);
  for (const hex of ['#324B32', '#F9F2E3', '#B94135'])
    assert.ok(css.toUpperCase().includes(hex), hex);
});
