// Round 6 lane A: CSV export wired into the web UI.
// The round-5 builders (src/share-list.mjs, src/share-plan.mjs) were pure
// and unreached; these tests lock the wiring: both builders imported and
// called with live state, visible AR/EN fictional-labelled buttons, and the
// download helper's behaviour (Blob MIME, single UTF-8 BOM, safe filename,
// object-URL revocation, error surfaced in the status node, never swallowed).
// downloadCsv is extracted from web/app.mjs and run against fakes, so the
// behaviour asserted is the shipped function's, not a copy of it. No real
// browser exists on this VM, so actual browser download UX stays unproven.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const app = readFileSync(root + 'web/app.mjs', 'utf8');
const demo = readFileSync(root + 'meal-budget-demo.html', 'utf8');

function downloadCsvSource() {
  const start = app.indexOf('function downloadCsv(');
  assert.notEqual(start, -1, 'downloadCsv exists in web/app.mjs');
  const end = app.indexOf('\nfunction editAt(', start);
  assert.notEqual(end, -1, 'downloadCsv is followed by editAt');
  return app.slice(start, end);
}

// Run the shipped downloadCsv with faked browser globals.
function harness({lang = 'ar', blobThrows = false} = {}) {
  const seen = {blobs: [], anchors: [], appended: [], revoked: [], timers: []};
  class FakeBlob {
    constructor(parts, opts) {
      if (blobThrows) throw new Error('no blob');
      this.parts = parts; this.type = opts?.type; seen.blobs.push(this);
    }
  }
  const fakeUrl = {
    createObjectURL: blob => 'blob:fake/' + seen.blobs.indexOf(blob),
    revokeObjectURL: url => seen.revoked.push(url),
  };
  const el = tag => {
    const node = {tag, dataset: {}, clicked: false, removed: false,
      click() { this.clicked = true; }, remove() { this.removed = true; }};
    seen.anchors.push(node); return node;
  };
  const document = {body: {append: node => seen.appended.push(node)}};
  const phrase = (ar, en) => lang === 'ar' ? ar : en;
  const fakeSetTimeout = (fn, ms) => { seen.timers.push({fn, ms}); return seen.timers.length; };
  const factory = new Function('Blob', 'URL', 'document', 'el', 'phrase', 'setTimeout',
    downloadCsvSource() + '\nreturn downloadCsv;');
  const downloadCsv = factory(FakeBlob, fakeUrl, document, el, phrase, fakeSetTimeout);
  return {downloadCsv, seen, status: {textContent: ''}};
}

test('both csv builders and filename helpers are imported and called with live state', () => {
  assert.match(app, /import \{buildShoppingListText,buildShoppingListCsv,shoppingListCsvFilename\} from '\.\.\/src\/share-list\.mjs';/);
  assert.match(app, /import \{buildMealPlanText,buildMealPlanCsv,mealPlanCsvFilename\} from '\.\.\/src\/share-plan\.mjs';/);
  // Plan CSV gets the same data as plan text, but the raw ISO asOf so the
  // filename and fixture-date basis stay machine-readable.
  assert.match(app, /buildMealPlanCsv\(\{plan:best\.plan,totalPiasters:best\.totalPiasters,budgetPiasters:r\.budgetPiasters,people:r\.people,asOf:r\.asOf,lang,nameOf:name,mealOf:meal,dayOf:formatDay,moneyOf:money\}\)/);
  // Shopping CSV reads pickedItems at click time, like the text share.
  assert.match(app, /buildShoppingListCsv\(\{carts:best\.carts,totalPiasters:best\.totalPiasters,asOf:r\.asOf,lang,nameOf:name,unitOf:unit,moneyOf:money,picked:pickedItems\}\)/);
  assert.match(app, /downloadCsv\(mealPlanCsvFilename\(r\.asOf\),planCsv\(\),planStatus\)/);
  assert.match(app, /downloadCsv\(shoppingListCsvFilename\(r\.asOf\),listCsv\(\),copyStatus\)/);
});

test('csv buttons are visible, bilingual and fictional-labelled in both action rows', () => {
  assert.match(app, /phrase\('نزّل الخطة CSV \(أسعار افتراضية\)','Download plan CSV \(fictional prices\)'\)/);
  assert.match(app, /phrase\('نزّل قائمة الشرا CSV \(أسعار افتراضية\)','Download shopping list CSV \(fictional prices\)'\)/);
  assert.match(app, /planCsvBtn\.dataset\.csvDownload='plan';planActions\.append\(planCsvBtn\)/);
  assert.match(app, /listCsvBtn\.dataset\.csvDownload='shopping';shopActions\.append\(listCsvBtn\)/);
  // Built through action(): a real <button type="button">, so Enter/Space and
  // the existing :focus-visible ring and 48px .shopping-actions sizing apply.
  assert.match(app, /function action\(txt,fn,cls=''\)\{const n=el\('button',txt,cls\);n\.type='button';n\.onclick=fn;return n\}/);
  assert.match(app, /const planActions=el\('div',null,'shopping-actions plan-actions'\)/);
  assert.match(app, /const shopActions=el\('div',null,'shopping-actions'\)/);
  // Outcome announced in the existing role=status nodes, not a new live region.
  assert.match(app, /planStatus\.setAttribute\('role','status'\)/);
  assert.match(app, /copyStatus\.setAttribute\('role','status'\)/);
});

test('downloadCsv: csv MIME, single BOM, safe filename, click, revoke, AR status', () => {
  const {downloadCsv, seen, status} = harness({lang: 'ar'});
  downloadCsv('kaffini-shopping-list-fictional-2026-12-26.csv',
    '\uFEFFنوع السطر,أساس السعر\r\nitem,أسعار افتراضية\r\n', status);
  assert.equal(seen.blobs.length, 1);
  assert.equal(seen.blobs[0].type, 'text/csv;charset=utf-8');
  const text = seen.blobs[0].parts.join('');
  assert.ok(text.startsWith('\uFEFF'), 'BOM present for Arabic Excel');
  assert.ok(!text.startsWith('\uFEFF\uFEFF'), 'BOM not doubled');
  assert.equal(seen.anchors.length, 1);
  const link = seen.anchors[0];
  assert.equal(link.download, 'kaffini-shopping-list-fictional-2026-12-26.csv');
  assert.equal(link.href, 'blob:fake/0');
  assert.equal(link.clicked, true);
  assert.equal(link.removed, true);
  assert.deepEqual(seen.appended, [link]);
  assert.equal(seen.timers.length, 1);
  seen.timers[0].fn();
  assert.deepEqual(seen.revoked, ['blob:fake/0']);
  assert.match(status.textContent, /اتنزّل ملف kaffini-shopping-list-fictional-2026-12-26\.csv/);
  assert.match(status.textContent, /الأسعار اللي فيه افتراضية، مش أسعار سوق حقيقية/);
});

test('downloadCsv: missing BOM is added, unsafe filename falls back, EN status', () => {
  const {downloadCsv, seen, status} = harness({lang: 'en'});
  downloadCsv('../../evil.csv', 'row_type,price_basis\r\n', status);
  assert.ok(seen.blobs[0].parts.join('').startsWith('\uFEFFrow_type'));
  assert.equal(seen.anchors[0].download, 'fictional-export.csv');
  assert.match(status.textContent, /Downloaded fictional-export\.csv/);
  assert.match(status.textContent, /prices in it are fictional, not real market prices/);
});

test('downloadCsv: failure is surfaced in the status node, never swallowed', () => {
  const ar = harness({lang: 'ar', blobThrows: true});
  assert.doesNotThrow(() => ar.downloadCsv('kaffini-meal-plan-fictional.csv', '\uFEFFx\r\n', ar.status));
  assert.match(ar.status.textContent, /تنزيل CSV مش متاح في المتصفح ده\. انسخ النص بدل كده\./);
  const en = harness({lang: 'en'});
  en.downloadCsv('kaffini-meal-plan-fictional.csv', '   ', en.status); // empty csv
  assert.match(en.status.textContent, /CSV download is not available in this browser\. Copy the text instead\./);
  assert.equal(en.seen.blobs.length, 0, 'no blob for empty csv');
  // The shipped catch sets status text; it is not an empty catch block.
  assert.doesNotMatch(downloadCsvSource(), /catch\s*\{\s*\}/);
});

test('standalone demo carries the csv wiring (regenerated, not drifted)', () => {
  for (const needle of ['Download plan CSV (fictional prices)',
      'Download shopping list CSV (fictional prices)',
      'نزّل الخطة CSV (أسعار افتراضية)',
      'نزّل قائمة الشرا CSV (أسعار افتراضية)',
      "text/csv;charset=utf-8", 'csvDownload'])
    assert.ok(demo.includes(needle), 'demo contains: ' + needle);
});
