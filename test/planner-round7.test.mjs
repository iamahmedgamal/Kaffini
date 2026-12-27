// Round-7 lane G: web planner/result/browse polish.
// app.mjs needs a DOM, so it is read as text (like planner-flows.test.mjs);
// the pure stale-lot helper is extracted and exercised for real.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const app = readFileSync(new URL('../web/app.mjs', import.meta.url), 'utf8');

test('staleLotIndexes flags only lots expiring before the first selected meal', () => {
  const match = app.match(/function staleLotIndexes\(\)\{[^}]*\}/);
  assert.ok(match, 'staleLotIndexes not found in app.mjs');
  const pantryLots = [
    {ingredient: 'rice', expiresOn: '2026-12-26'},
    {ingredient: 'oil', expiresOn: '2026-12-27'},
    {ingredient: 'lentils', expiresOn: '2026-12-28'},
  ];
  let slots = [{date: '2026-12-27', meal: 'breakfast'}];
  const selectedSlots = () => slots;
  const staleLotIndexes = eval(`(${match[0]})`);
  // Lot added while 26th meals were selected, then only the 27th remains:
  // the engine would silently skip it, so the planner must surface it.
  assert.deepEqual(staleLotIndexes(), [0]);
  slots = [{date: '2026-12-26', meal: 'lunch'}, {date: '2026-12-27', meal: 'lunch'}];
  assert.deepEqual(staleLotIndexes(), [], 'expiring on the first meal day is usable');
  slots = [];
  assert.deepEqual(staleLotIndexes(), [], 'no meals is the noMeal error, not stale lots');
});

test('stale lots warn in review and block calculate with a real exit', () => {
  assert.match(app, /staleLot:\['[^']*[\u0600-\u06ff][^']*','[^']*[A-Za-z][^']*'\]/,
    'bilingual stale-lot message');
  assert.match(app, /Remove it from the pantry or go back and edit the requested meals/);
  assert.match(app, /احذفها من الموجود أو ارجع عدّل الوجبات المطلوبة/);
  // Review (step 3) warns before Calculate, with the count.
  const review = app.slice(app.indexOf('function review()'), app.indexOf('function renderPending()'));
  assert.match(review, /const stale=staleLotIndexes\(\);if\(stale\.length\)box\.append/);
  assert.match(review, /pantry amount\(s\) expire before the first meal and will not be deducted/);
  // Calculate validates step 2 after the pending-draft check, focusing the
  // offending lot's Remove button (stable ids), never silently dropping it.
  assert.match(app, /remove\.id='lot-remove-'\+i/);
  assert.match(app, /if\(i===2\)\{const stale=staleLotIndexes\(\);if\(stale\.length\)return markInvalid\('staleLot',stale\.map\(i=>\$\('lot-remove-'\+i\)\)\)\}/);
  const submit = app.slice(app.indexOf("$('planner').onsubmit"));
  assert.ok(submit.indexOf("markInvalid('pendingLot'") < submit.indexOf('if(!validate(2))'),
    'pending draft is reported before stale lots');
  assert.match(submit, /if\(!validate\(2\)\)\{focusInvalidStep\(2\);return\}/);
  // Moving TO the pantry step must not block: that is where the user fixes it.
  const move = app.slice(app.indexOf('function move('), app.indexOf("$('next1')"));
  assert.match(move, /for\(let i=step;i<index;i\+\+\)if\(!validate\(i\)\)/);
  assert.doesNotMatch(move, /validate\(2\)/);
});

test('catalog count warns about selected-but-ineligible recipes, never deselects', () => {
  const update = app.slice(app.indexOf('function updateCatalog()'), app.indexOf('let invalidIds'));
  // Plain-text counter; ineligible selections are counted, never removed.
  assert.match(update, /liveText\(\$\('catalog-count'\),phrase\('المختار: ','Selected: '\)/);
  assert.match(update, /Not matching your restrictions: /);
  assert.match(update, /مش مناسبة لشروطك: /);
  // The warning is a count in the role=status line; selection is untouched
  // even when a restriction change (allergy/dislike/equipment) invalidates
  // a recipe the user already picked, and even if search hides its row.
  assert.doesNotMatch(update, /\.checked=false/, 'updateCatalog never unchecks a recipe');
});

test('pantry-only result hides clear-ticks with the other tick controls', () => {
  // Expanded-catalog / pantry-covered plans have zero cart lines: the
  // remaining-only toggle and progress bar already hide, clear-ticks did not.
  assert.match(app, /updatePicked\(\)\},'clear-ticks'\)/);
  assert.match(app, /const clear=screens\.shopping\.querySelector\('\.clear-ticks'\);if\(clear\)clear\.hidden=!total/);
  assert.match(app, /All requirements covered by pantry/);
});

test('Enter on a checkbox or select never advances the wizard or calculates', () => {
  const submit = app.slice(app.indexOf("$('planner').onsubmit"));
  const guard = submit.indexOf("active.tagName==='SELECT'||active.type==='checkbox'");
  assert.ok(guard > -1, 'checkbox/select Enter guard present');
  assert.ok(guard < submit.indexOf('if(step<2)'), 'guard runs before wizard advance');
  // Pantry draft fields keep their Enter-to-add behaviour, and recipe
  // search keeps Enter-to-refilter; text fields still advance via submit.
  assert.match(submit, /!\['pantry-ingredient','pantry-amount','pantry-expiry'\]\.includes\(activeId\)/);
  assert.ok(submit.indexOf("activeId==='catalog-search'") < guard);
  assert.match(submit, /\['pantry-ingredient','pantry-amount','pantry-expiry'\]\.includes\(activeId\)\)\{\$\('add-lot'\)\.click\(\);return\}/);
});

test('switching dataset refreshes pantry and dislike names to that dataset', () => {
  // Overlapping ids have dataset-specific names (rice vs dry white rice);
  // lot rows and dislike labels used to keep the previous dataset's names
  // until a language switch, mismatching recipe ingredient previews.
  const listener = app.slice(app.indexOf("const plannerInput=e=>"));
  assert.match(listener, /if\(e\.target\.id==='dataset'\)\{renderLots\(\);/);
  assert.match(listener, /const src=expanded\(\)\?\(expandedNames\[i\.id\]\|\|i\):i,span=\$\('dislike_'\+i\.id\)\.closest\('label'\)\.querySelector\('span\[data-ar\]'\)/);
  assert.match(listener, /span\.dataset\.ar=src\.ar;span\.dataset\.en=src\.en;span\.textContent=src\[lang\]/);
});

test('planner persistence is opt-in only (lane I); no other keys', () => {
  const keys = [...app.matchAll(/localStorage\.(?:get|set)Item\(([^,)]*)/g)].map(m => m[1]);
  assert.ok(keys.length > 0);
  for (const key of keys)
    assert.ok(key === "'kaffini-lang'" || key === 'themeStorage' || key === 'plannerStorage',
      `unexpected persisted key: ${key}`);
  assert.match(app, /const themeStorage='kaffini-appearance'/);
});
