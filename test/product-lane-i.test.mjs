// Lane I product completeness: opt-in planner persistence + privacy,
// selected-only deselect grace, print scope, offline wording, PWA icon
// proposal (unwired), onboarding without filler, empty/error states.
// Static checks plus a vm simulation of the persistence slice only;
// no browser exists on this VM, so nothing here proves real print
// preview, install prompt, or offline reload on a device.
import test from 'node:test';
import assert from 'node:assert/strict';
import {existsSync, readFileSync} from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import vm from 'node:vm';

const root = fileURLToPath(new URL('..', import.meta.url));
const read = rel => readFileSync(path.join(root, rel), 'utf8');
const app = read('web/app.mjs');
const html = read('web/index.html');
const css = read('web/style.css');
const sw = read('web/sw.js');
const manifest = JSON.parse(read('web/manifest.webmanifest'));

test('persistence is opt-in, off by default, erasable, privacy-worded', () => {
  assert.match(html, /id="persist-optin" type="checkbox"/);
  assert.doesNotMatch(html, /id="persist-optin"[^>]*checked/);
  assert.match(html, /id="persist-clear"[^>]*hidden/);
  assert.match(app, /persistPrivacy:\['الحفظ اختياري ومقفول افتراضيًا\./);
  assert.match(app, /Saving is optional and off by default\./);
  assert.match(app, /never sent anywhere, with no account/);
  // Nothing writes until opt-in; erasing removes the only record.
  assert.match(app, /function savePlanner\(\)\{if\(!persistOptIn\)return;/);
  assert.match(app, /function erasePlanner\(\)\{try\{localStorage\.removeItem\(plannerStorage\)/);
  assert.match(app, /\$\('persist-optin'\)\.onchange=/);
  assert.match(app, /\$\('persist-clear'\)\.onclick=/);
  // Snapshot carries planner choices only: no results/prices/search/ticks.
  const snap = app.slice(app.indexOf('function plannerSnapshot()'),
                         app.indexOf('function savePlanner()'));
  for (const banned of ['pickedItems', 'catalog-search', 'totalPiasters',
                        'minimumFeasible', 'catalogSelectedOnly'])
    assert.ok(!snap.includes(banned), `snapshot must not store ${banned}`);
  // Toggling opt-in must not invalidate the current result.
  assert.match(app, /if\(e\.target\.id==='persist-optin'\)return;/);
});

// --- Behaviour simulation of the persistence slice -----------------------
function loadPersistence(stored) {
  const start = app.indexOf("const plannerStorage='kaffini-planner'");
  const end = app.indexOf("$('persist-optin').onchange=");
  assert.ok(start >= 0 && end > start, 'persistence slice present');
  const nodes = new Map();
  const node = id => {
    if (!nodes.has(id)) nodes.set(id, {id, value: '', checked: false,
                                       hidden: false, textContent: ''});
    return nodes.get(id);
  };
  const store = new Map(stored ? [['kaffini-planner', stored]] : []);
  const ctx = {
    $: node,
    duration: () => 2,
    localStorage: {
      getItem: k => store.get(k) ?? null,
      setItem: (k, v) => store.set(k, String(v)),
      removeItem: k => store.delete(k),
    },
    phrase: (ar, en) => en,
    inputDates: ['2026-12-26', '2026-12-27'],
    mealKeys: ['breakfast', 'lunch', 'dinner'],
    equipmentKeys: ['stove', 'oven'],
    allergyKeys: ['milk'],
    allIngredients: [{id: 'rice', unit: 'g'}, {id: 'oil', unit: 'ml'}],
    CATALOG: {recipes: [{id: 'r1'}, {id: 'r2'}]},
    MAX_CANDIDATES: 12,
    selectedSlots: () => [{date: '2026-12-26', meal: 'lunch'}],
    selectedDislikes: () => [],
    chosenRecipes: () => [],
    pantryLots: [],
  };
  vm.createContext(ctx);
  vm.runInContext(app.slice(start, end) +
    ';this.api={restorePlanner,savePlanner,erasePlanner,plannerSnapshot,' +
    'get optIn(){return persistOptIn},set optIn(v){persistOptIn=v},' +
    'get lots(){return pantryLots}};', ctx);
  return {api: ctx.api, node, store};
}
const validRecord = JSON.stringify({v: 1, people: '3', budget: '250',
  city: 'cairo', store: 'any', split: true, dataset: 'expanded',
  slots: ['2026-12-26|lunch'], equipment: ['stove'], allergies: ['milk'],
  dislikes: ['oil'], recipes: ['r1'],
  pantry: [{ingredient: 'rice', amount: 300, unit: 'g',
            expiresOn: '2026-12-27'}]});

test('valid saved record restores choices and re-arms opt-in', () => {
  const {api, node, store} = loadPersistence(validRecord);
  api.restorePlanner();
  assert.equal(api.optIn, true);
  assert.equal(node('persist-optin').checked, true);
  assert.equal(node('people').value, '3');assert.equal(node('children').value,'0');
  assert.equal(node('budget').value, '250');
  assert.equal(node('slot_0_lunch').checked, true);
  assert.equal(node('slot_0_dinner').checked, false);
  assert.equal(node('recipe_r1').checked, true);
  assert.equal(api.lots.length, 1);
  assert.ok(store.has('kaffini-planner'), 'record kept after restore');
});

test('hostile or stale records are erased whole, never partially applied', () => {
  const variants = [
    'not json',
    JSON.stringify({v: 2}),
    validRecord.replace('"r1"', '"nope"'),               // unknown recipe
    validRecord.replace('"unit":"g"', '"unit":"ml"'),    // unit mismatch
    validRecord.replace('"amount":300', '"amount":-5'),  // bad amount
    validRecord.replace('"city":"cairo"', '"city":"x"'), // bad enum
    validRecord.replace('"people":"3"', '"people":"' + '9'.repeat(40) + '"'),
  ];
  for (const bad of variants) {
    const {api, node, store} = loadPersistence(bad);
    api.restorePlanner();
    assert.equal(api.optIn, false, bad.slice(0, 40));
    assert.equal(store.has('kaffini-planner'), false, 'record erased');
    assert.equal(node('people').value, '', 'nothing applied');
  }
});

test('savePlanner writes nothing while opt-in is off', () => {
  const {api, store} = loadPersistence(null);
  api.savePlanner();
  assert.equal(store.size, 0);
  api.optIn = true;
  api.savePlanner();
  const saved = JSON.parse(store.get('kaffini-planner'));
  assert.equal(saved.v, 1);
  assert.deepEqual(Object.keys(saved).sort(),
    ['allergies', 'budget', 'children', 'city', 'dataset', 'dislikes', 'durationDays', 'equipment',
     'pantry', 'people', 'recipes', 'slots', 'split', 'store', 'v']);
});

test('selected-only deselect keeps the row for undo until refilter', () => {
  assert.match(app, /let catalogDeselectGrace=new Set\(\)/);
  assert.match(app, /if\(!e\.target\.checked&&catalogSelectedOnly\)catalogDeselectGrace\.add\(rid\)/);
  assert.match(app, /const grace=!cb\.checked&&catalogDeselectGrace\.has\(r\.id\);const visible=grace\|\|/);
  assert.match(app, /row\.classList\.toggle\('deselect-grace',grace&&visible\)/);
  // Explicit refilter (search / meal / selected-only / clear) ends grace.
  assert.match(app, /\$\('catalog-search'\)\.addEventListener\('input',\(\)=>\{catalogDeselectGrace\.clear\(\)/);
  assert.match(app, /\$\('catalog-selected-only'\)\.onclick=\(\)=>\{catalogDeselectGrace\.clear\(\)/);
  assert.match(app, /function clearCatalogFilter\(focus=false\)\{catalogDeselectGrace\.clear\(\)/);
  // The user is told, bilingually, and the row is labelled in CSS.
  assert.match(app, /A recipe you just deselected is still shown here so you can undo it/);
  assert.match(css, /\.recipe-choice\.deselect-grace\{border-style:dashed\}/);
  assert.match(css, /Deselected — tick it again to undo/);
});

test('print scope is the whole result, labelled as such, restored after', () => {
  assert.match(app, /printHidden=Object\.entries\(screens\)\.map\(\(\[k,screen\]\)=>\[k,screen\.hidden\]\)/);
  assert.match(app, /for\(const screen of Object\.values\(screens\)\)screen\.hidden=false/);
  assert.match(app, /for\(const \[k,wasHidden\] of printHidden\)screens\[k\]\.hidden=wasHidden/);
  // Both entry points name the full scope, not just a receipt.
  assert.equal(app.match(/Print plan & shopping list/g).length, 2);
  assert.doesNotMatch(app, /Print receipt/);
  assert.match(css, /\.result-screen\{break-before:page\}/);
  assert.match(css, /\.result-screen\.plan-screen\{break-before:auto\}/);
});

test('offline wording in-app and in the SW fallback', () => {
  assert.match(html, /id="offline-note"[^>]*hidden/);
  assert.match(app, /function updateOfflineNote\(\)/);
  assert.match(app, /addEventListener\('offline',updateOfflineNote\)/);
  assert.match(app, /running from the copy saved on this device/);
  assert.match(app, /Prices shown carry their own date and are not live/);
  assert.match(app, /مفيش اتصال دلوقتي\. كفّيني شغال من النسخة المحفوظة على الجهاز/);
  assert.match(sw, /Choices you saved on /);
  assert.match(sw, /اختياراتك المحفوظة على الجهاز، لو كنت فعّلت الحفظ/);
  assert.match(sw, /const VERSION = 'v24';/);
});

test('icon proposal exists from identity, manifest still unwired', () => {
  assert.deepEqual(manifest.icons, [{"src": "./brand/launcher-192.png", "sizes": "192x192", "type": "image/png"}, {"src": "./brand/launcher-512.png", "sizes": "512x512", "type": "image/png"}, {"src": "./brand/launcher-maskable-512.png", "sizes": "512x512", "type": "image/png", "purpose": "maskable"}]);
  // PNGs ship as .b64 text (snapshot push is UTF-8 only); decode here.
  for (const [file, size] of [['icon-192.png', 192], ['icon-512.png', 512],
                              ['icon-maskable-512.png', 512]]) {
    const buf = Buffer.from(readFileSync(
      path.join(root, 'docs/icon-proposal', file + '.b64'), 'utf8'), 'base64');
    assert.equal(buf.readUInt32BE(16), size, `${file} width`);
    assert.equal(buf.readUInt32BE(20), size, `${file} height`);
  }
  const doc = read('docs/icon-proposal/README.md');
  for (const hex of ['#324B32', '#F9F2E3', '#B94135'])
    assert.ok(doc.includes(hex), `identity colour ${hex} documented`);
  assert.match(doc, /proposal only/i);
  assert.ok(existsSync(path.join(root, 'docs/icon-proposal/icon.svg')));
});

test('onboarding is three concrete steps, no filler panel', () => {
  const pending = app.slice(app.indexOf('function renderPending()'),
                            app.indexOf('function invalidate()'));
  assert.match(pending, /Your plan in 3 steps/);
  assert.match(pending, /pending-steps/);
  assert.match(pending, /meals and restrictions are never quietly reduced/);
  assert.doesNotMatch(pending, /Start your plan|No real user data/);
});

test('empty/error states: all-ticked list and failed calculation', () => {
  assert.match(app, /remaining-empty/);
  assert.match(app, /Everything in the list is ticked\./);
  assert.match(app, /علّمت على كل حاجة في القائمة/);
  assert.match(app, /remainingBox\.onchange=\(\)=>\{[^}]*updatePicked\(\)\}/);
  // A thrown calculation is an error state with choices intact, not the
  // onboarding panel; any later edit clears it via invalidate().
  assert.match(app, /calcFailed=true;setError\('invalidCalculation'\)/);
  assert.match(app, /The plan was not calculated/);
  assert.match(app, /function invalidate\(\)\{calcFailed=false;/);
});
