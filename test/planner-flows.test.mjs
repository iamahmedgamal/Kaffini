// Round-6 lane B: planner-flow polish (budget/people/days/preferences).
// app.mjs needs a DOM, so it is read as text; the pure number parsers are
// extracted and exercised for real, like catalog-search.test.mjs does.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const app = readFileSync(new URL('../web/app.mjs', import.meta.url), 'utf8');
const html = readFileSync(new URL('../web/index.html', import.meta.url), 'utf8');

const extract = name => {
  const match = app.match(new RegExp(`const ${name}=([^\\n]*);\\n`));
  assert.ok(match, `${name} not found in app.mjs`);
  return eval(match[1]);
};
const normalizeDigits = extract('normalizeDigits');
const parsePlannerNumber = extract('parsePlannerNumber');

test('Arabic-Indic and Eastern digits normalize to Western digits', () => {
  assert.equal(normalizeDigits('١٨٠٫٥٠'), '180.50');
  assert.equal(normalizeDigits('۱۲'), '12');
  assert.equal(normalizeDigits('١٬٠٠٠'), '1,000');
  assert.equal(normalizeDigits(null), '');
});

test('budget parsing accepts Egyptian typing habits, rejects ambiguity', () => {
  for (const [input, expected] of [
    ['180', 180], ['180.50', 180.5], ['180,50', 180.5], ['١٨٠٫٥٠', 180.5],
    ['1,000', 1000], ['1,000,000', 1000000], ['1,000.50', 1000.5],
    ['1.000,50', 1000.5], [' 180 ', 180], ['1 000', 1000],
    ['.5', 0.5], ['180.', 180], ['180.500', 180.5], ['0', 0],
  ]) assert.equal(parsePlannerNumber(input), expected, input);
  for (const input of ['', ' ', 'abc', '-5', '+5', '1e3', '180.501',
                       '12,34,56', '1,00,000', '.', '١٨٠ جنيه', '18o'])
    assert.equal(parsePlannerNumber(input), null, input);
});

test('people/pantry parsing requires a whole number', () => {
  assert.equal(parsePlannerNumber('٢', true), 2);
  assert.equal(parsePlannerNumber('12', true), 12);
  assert.equal(parsePlannerNumber('2.0', true), 2);
  assert.equal(parsePlannerNumber('300', true), 300);
  for (const input of ['2.5', '٠٫٥', '', 'two', '-1'])
    assert.equal(parsePlannerNumber(input, true), null, input);
});

test('numeric fields are text+inputmode so Arabic digits reach the parser', () => {
  // type=number sanitizes Arabic-Indic digits to '' before JS can read them.
  assert.match(html, /<input id="people" type="text" inputmode="numeric"[^>]*aria-required="true"/);
  assert.match(html, /<input id="budget" type="text" inputmode="decimal"[^>]*aria-required="true"/);
  assert.match(html, /<input id="pantry-amount" type="text" inputmode="numeric"/);
  assert.doesNotMatch(app, /(?<![A-Za-z])Number\(\$\('(?:people|budget|pantry-amount)'\)\.value\)/,
    'planner numbers must go through parsePlannerNumber');
});

test('validation errors name the field, range and an example, in AR and EN', () => {
  for (const key of ['invalidPeople', 'invalidBudget', 'invalidLotAmount',
                     'invalidLotExpiry', 'expiredLot'])
    assert.match(app, new RegExp(`${key}:\\['[^']*[\\u0600-\\u06ff][^']*','[^']*[A-Za-z][^']*'\\]`),
      `missing bilingual message: ${key}`);
  assert.doesNotMatch(app, /invalidBasic/, 'lumped people+budget error is gone');
  assert.match(app, /markInvalid\('invalidPeople',\[\$\('people'\),\$\('children'\)\]\)/);
  assert.match(app, /markInvalid\('invalidBudget',\[\$\('budget'\)\]\)/);
  assert.match(app, /adults\+children<1\|\|adults\+children>12/);
  assert.match(app, /budget>1000000/);
  // Help is one line; the ranges live in the error messages themselves.
  assert.match(app, /householdHelp:\['الإجمالي شامل العبوات والتوصيل التجريبيين\.'/);
  assert.match(app, /invalidPeople:\['[^']*1 إلى 12/);
  assert.match(app, /Adults and children must be whole numbers, totaling 1 to 12/);
});

test('Enter advances the wizard or adds the lot, never silently nothing', () => {
  const submit = app.slice(app.indexOf("$('planner').onsubmit"));
  assert.doesNotMatch(submit, /if\(step!==2\)return/,
    'old silent dead end on Enter in steps 1-2');
  assert.match(submit, /if\(step<2\)\{move\(step\+1\);return\}/);
  assert.match(submit, /\['pantry-ingredient','pantry-amount','pantry-expiry'\]\.includes\(activeId\)\)\{\$\('add-lot'\)\.click\(\);return\}/);
  // Enter inside recipe search only re-applies the live filter.
  assert.match(submit, /activeId==='catalog-search'\)\{applyCatalogFilter\(\);return\}/);
});

test('pantry draft: ingredient/expiry-only edits are not silently dropped', () => {
  assert.match(app, /function pantryDraftPending\(\)\{return \$\('pantry-amount'\)\.value\.trim\(\)!==''/);
  assert.match(app, /pantryDraftBase&&\(\$\('pantry-ingredient'\)\.value!==pantryDraftBase\.ingredient\|\|\$\('pantry-expiry'\)\.value!==pantryDraftBase\.expiry\)/);
  assert.match(app, /if\(pantryDraftPending\(\)\)\{markInvalid\('pendingLot'/);
  // Baseline moves on add and on clear, so a just-added lot is not "pending".
  assert.match(app, /pantryDraftBase=\{ingredient,expiry:expiresOn\}/);
  assert.match(app, /pantryDraftBase=\{ingredient:\$\('pantry-ingredient'\)\.value,expiry:\$\('pantry-expiry'\)\.value\}/);
  // Clear draft resets all three fields, not only the amount.
  const clearStart = app.indexOf("$('clear-lot').onclick");
  const clear = app.slice(clearStart, app.indexOf("$('catalog-search')", clearStart));
  assert.match(clear, /\$\('pantry-amount'\)\.value=''/);
  assert.match(clear, /\$\('pantry-expiry'\)\.value=inputDates\[1\]/);
  assert.match(clear, /\$\('pantry-ingredient'\)\.selectedIndex=0/);
});

test('expired-before-first-meal lots are refused with a reason, not zeroed', () => {
  assert.match(app, /const firstSlot=selectedSlots\(\)\.map\(x=>x\.date\)\.sort\(\)\[0\]/);
  assert.match(app, /if\(firstSlot&&expiresOn<firstSlot\)\{markInvalid\('expiredLot',\[\$\('pantry-expiry'\)\]\);return\}/);
  // Impossible calendar dates (2026-02-31) are invalid, not rolled over.
  assert.match(app, /new Date\(expiryMs\)\.toISOString\(\)\.slice\(0,10\)!==expiresOn/);
  assert.match(app, /markInvalid\('invalidLotAmount',\[\$\('pantry-amount'\)\]\)/);
});

test('pantry add/remove/clear announce via a live status; remove keeps focus place', () => {
  assert.match(html, /<p id="pantry-status" class="hint" role="status"><\/p>/);
  assert.ok((app.match(/\$\('pantry-status'\)\.textContent=phrase\(/g) || []).length >= 3,
    'add, remove and clear each announce');
  assert.match(app, /buttons\[Math\.min\(i,buttons\.length-1\)\]\|\|\$\('add-lot'\)\)\.focus\(\)/,
    'focus lands on the next remove button, not always Add');
  // Transient status never lingers in the previous language.
  assert.match(app, /\$\('pantry-status'\)\.textContent='';renderLots\(\)/);
});

test('zero requested meals warn inline before the Next-step error', () => {
  // Plain-text counter, not a hint box.
  assert.match(html, /<p id="meal-count" class="counter muted" role="status">/);
  assert.match(app, /pick at least one meal/);
  assert.match(app, /اختار وجبة واحدة على الأقل/);
});

test('no-feasible / no-priced states always offer a real exit', () => {
  // Pantry is an exit from the no-best panel (it can cover ingredients).
  assert.match(app, /noBestActions[\s\S]*?action\(phrase\('راجع الموجود عندك','Review pantry'\),\(\)=>editAt\(2\)\)/);
  // City/store review is only offered for the priced example; in the
  // unpriced catalog it was a dead end (no stores exist there).
  assert.match(app, /if\(selection\.dataset!=='expanded'\)noBestActions\.append\(action\(phrase\('راجع المدينة والمتجر'/);
  assert.match(app, /if\(selection\.dataset!=='expanded'\)noCartActions\.append\(action\(phrase\('راجع المدينة والمتجر'/);
  assert.match(app, /The expanded catalog is unpriced, so there is no shopping basket/);
  assert.match(app, /الكتالوج الموسّع بدون أسعار، فمفيش فاتورة شراء/);
});

test('review warns about unsupported city; expanded catalog hides city meaning', () => {
  assert.match(app, /sel\.dataset!=='expanded'&&sel\.city!=='cairo'/);
  assert.match(app, /No store data for this city here/);
  assert.match(app, /المدينة دي مفيش لها بيانات متاجر هنا/);
  // City/store rows only appear when they change the decision (non-default,
  // priced mode); the hero carries no city/store line at all.
  assert.match(app, /sel\.dataset!=='expanded'&&sel\.city!=='cairo'/);
  assert.doesNotMatch(app, /t\(cityLabels\[selection\.city\]\)/);
});
