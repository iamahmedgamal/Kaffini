// Lane D screenshot audit (2026-12-27): filler removed after real captures.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const app = readFileSync(new URL('../web/app.mjs', import.meta.url), 'utf8');
const html = readFileSync(new URL('../web/index.html', import.meta.url), 'utf8');
const css = readFileSync(new URL('../web/style.css', import.meta.url), 'utf8');

test('step count is announced, not printed under the step tabs', () => {
  assert.match(html, /id="step-count" class="visually-hidden" role="status"/);
  assert.match(app, /liveText\(\$\('step-count'\)/);
});

test('honest, human wording: no week promise, no الشرا, no repeated heading', () => {
  assert.match(app, /suggestWeek:\['اقترحلي وجبات','Suggest meals'\]/);
  assert.doesNotMatch(app, /قائمة الشرا|خطة أسبوع|Suggest a week/);
  assert.match(app, /catalogMode:\['نوع الوصفات','Recipe type'\]/);
});

test('meal servings said once; cook amount only when batch differs', () => {
  assert.match(app, /cooked!==x\.servings\?phrase\('هنطبخ ','Cook '\)/);
});

test('receipt total labelled once, arithmetic not repeated', () => {
  assert.match(app, /'receipt-total'\),el\('small',phrase\('الإجمالي','Total'\)\)/);
  assert.doesNotMatch(app, /phrase\('مشتريات ','Basket '\)\+money/);
});

test('no empty hint bar, dark page background, print drops folded detail', () => {
  assert.match(css, /\.hint:empty,\.copy-status:empty\{display:none\}/);
  assert.match(css, /:root\{[^}]*background:var\(--cream\)/);
  assert.match(css, /@media print\{\s*\.extracted-alternatives,\.how-calculated,\.compare-line\{display:none!important\}/);
  assert.match(css, /#equipment-options,#allergy-options,#dislike-options\{display:grid;grid-template-columns:repeat\(2/);
});
