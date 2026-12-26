// Static i18n assertions for web/app.mjs (it needs a DOM, so it is read as
// text, never imported) plus the Intl behaviour its helpers rely on.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const app = readFileSync(new URL('../web/app.mjs', import.meta.url), 'utf8');
const html = readFileSync(new URL('../web/index.html', import.meta.url), 'utf8');
const arabic = /[\u0600-\u06ff]/;

test('every data-i18n key in index.html is defined in the app dictionary', () => {
  const used = [...html.matchAll(/data-i18n="(\w+)"/g)].map(m => m[1]);
  assert.ok(used.length > 40);
  for (const key of new Set(used))
    assert.match(app, new RegExp(`(?:^|[,{]\\s*)${key}:\\['`), `missing dict key: ${key}`);
});

test('no phrase()/dictionary pair mixes Arabic into English or Latin words into Arabic', () => {
  // Simple single-quoted pairs only; store identifiers A/B are single letters.
  const pairs = [
    ...app.matchAll(/phrase\('([^']*)','([^']*)'\)/g),
    ...app.matchAll(/\w+:\['([^']*)','([^']*)'\]/g),
  ];
  assert.ok(pairs.length > 100);
  for (const [, ar, en] of pairs) {
    assert.doesNotMatch(en, arabic, `Arabic leaked into EN string: ${en}`);
    // CSV is a file-format name, kept Latin in Arabic labels (round 6).
    assert.doesNotMatch(ar.replace(/\bCSV\b/g, ''), /[A-Za-z]{3,}/,
      `Latin word leaked into AR string: ${ar}`);
  }
});

test('lists use Intl.ListFormat, never a hardcoded Arabic comma', () => {
  assert.doesNotMatch(app, /join\('،/);
  assert.match(app, /new Intl\.ListFormat\(locale\(\)/);
  assert.ok((app.match(/\blist\(/g) || []).length >= 6);
});

test('numbers and money are locale-formatted with grouping; dates carry the year', () => {
  assert.match(app, /'ar-EG-u-nu-latn'/); // Western digits in Arabic, as before
  assert.match(app, /new Intl\.NumberFormat\(locale\(\),\{maximumFractionDigits:0\}\)/);
  assert.match(app, /minimumFractionDigits:2,maximumFractionDigits:2/);
  assert.match(app, /year:'numeric'/);
  // The budget input still receives a plain machine value, not grouped text.
  assert.match(app, /\$\('budget'\)\.value=formatEgp\(/);
  // Shared/copied text gets the localized date, not a raw ISO date.
  assert.equal((app.match(/asOf:formatDay\(r\.asOf\)/g) || []).length, 2);
  // CSV export (round 6) is the deliberate exception: the two builders get
  // the raw ISO date so the download filename and fixture-date basis stay
  // machine-readable. Exactly those two call sites, no more.
  assert.equal((app.match(/asOf:r\.asOf/g) || []).length, 2);
});

test('counted nouns carry Arabic dual/few/many and English one/other forms', () => {
  for (const form of ['حصتين', 'حصص', 'حصتين تخطيطيتين', 'وجبتين', 'وجبات',
                      'وصفتين', 'وصفات', 'وحدتين', 'وحدات'])
    assert.ok(app.includes(form), `missing Arabic plural form: ${form}`);
  for (const form of ["{one:'serving',other:'servings'}", "{one:'meal',other:'meals'}",
                      "{one:'recipe',other:'recipes'}", "{one:'unit',other:'units'}"])
    assert.ok(app.includes(form), `missing English plural form: ${form}`);
  assert.match(app, /new Intl\.PluralRules\(locale\(\)\)\.select\(n\)/);
  // No call site glues a bare count to a fixed noun any more.
  assert.doesNotMatch(app, /\+' '\+phrase\('حصة/);
  assert.doesNotMatch(app, /\.(?:amount|need|unused)\+' '\+unit\(/);
});

test('unknown ids/reasons never leak raw slugs into either language', () => {
  assert.doesNotMatch(app, /\|\|reason\)/);
  assert.doesNotMatch(app, /labels\[reason\]\|\|reason/);
  assert.ok(app.includes("phrase('عنصر غير معروف','Unknown item')"));
  assert.ok(app.includes("phrase('سبب غير معروف','Unknown reason')"));
});

test('Intl platform behaviour the helpers assume', () => {
  const ar = new Intl.PluralRules('ar-EG-u-nu-latn');
  assert.equal(ar.select(1), 'one');
  assert.equal(ar.select(2), 'two');
  assert.equal(ar.select(3), 'few');
  assert.equal(ar.select(11), 'many');
  assert.equal(new Intl.PluralRules('en-GB').select(1), 'one');
  assert.equal(new Intl.NumberFormat('ar-EG-u-nu-latn').format(1000000), '1,000,000');
  assert.match(
    new Intl.DateTimeFormat('en-GB', {day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC'})
      .format(new Date('2026-12-27T00:00:00Z')),
    /27 December 2026/);
});
