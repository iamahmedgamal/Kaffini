// Round-3 invariants (lane F, coverage+evidence).
// These assert properties that must hold regardless of which other lane's
// changes land on top of the base: fictional pricing is labelled in every
// share output, money totals reconcile exactly, AR and EN strings are both
// present, and ordering is deterministic (including under shuffled input).
// No exact fixture total is hard-coded, so legitimate fixture/price edits
// in other lanes do not break this file; broken arithmetic or a dropped
// disclaimer does.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {solveMealBudget, formatEgp} from '../src/engine.mjs';
import {demoInput, INGREDIENTS, RECIPES} from '../src/fixtures.mjs';
import {CATALOG} from '../src/catalog-data.mjs';
import {buildShoppingListText} from '../src/share-list.mjs';
import {buildMealPlanText} from '../src/share-plan.mjs';
import {costBreakdown} from '../src/cost-breakdown.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const ARABIC = /[\u0600-\u06FF]/;
const result = solveMealBudget(demoInput());
const candidates = [result.best, result.bestSingle, result.bestSplit, ...(result.alternatives ?? [])]
  .filter(Boolean);

const nameAr = id => [...INGREDIENTS, ...RECIPES].find(x => x.id === id)?.ar ?? id;
const nameEn = id => [...INGREDIENTS, ...RECIPES].find(x => x.id === id)?.en ?? id;
const shareOpts = lang => ({
  lang,
  asOf: result.asOf,
  nameOf: lang === 'ar' ? nameAr : nameEn,
  unitOf: u => ({g: lang === 'ar' ? 'جم' : 'g', ml: lang === 'ar' ? 'مل' : 'ml',
                 unit: lang === 'ar' ? 'وحدة' : 'unit'})[u] ?? u,
  mealOf: m => ({breakfast: lang === 'ar' ? 'فطار' : 'Breakfast',
                 lunch: lang === 'ar' ? 'غدا' : 'Lunch',
                 dinner: lang === 'ar' ? 'عشا' : 'Dinner'})[m] ?? m,
  dayOf: d => d,
  moneyOf: p => formatEgp(p) + (lang === 'ar' ? ' ج.م' : ' EGP'),
});
const listText = lang => buildShoppingListText(
  {...shareOpts(lang), carts: result.best.carts, totalPiasters: result.best.totalPiasters});
const planText = lang => buildMealPlanText(
  {...shareOpts(lang), plan: result.best.plan, totalPiasters: result.best.totalPiasters,
   budgetPiasters: result.budgetPiasters, people: result.people});

// ---- fictional pricing labelled in share outputs ---------------------------

test('share outputs label prices fictional before any amount, in AR and EN', () => {
  assert.ok(result.best, 'demo fixture must produce a priced best plan');
  for (const [lang, label, notReal] of [
    ['ar', /افتراضي/, /مش أسعار سوق حقيقية/],
    ['en', /[Ff]ictional/, /not real market prices/],
  ]) {
    for (const [kind, text] of [['list', listText(lang)], ['plan', planText(lang)]]) {
      const lines = text.split('\n');
      const labelLine = lines.findIndex(l => label.test(l) && notReal.test(l));
      assert.notEqual(labelLine, -1, `${lang} ${kind}: fictional-price disclaimer missing`);
      const firstAmount = lines.findIndex(l => /\d+\.\d{2}/.test(l));
      assert.ok(firstAmount === -1 || labelLine < firstAmount,
        `${lang} ${kind}: disclaimer must precede the first money amount`);
      // The headline total itself is labelled fictional, not just a footnote.
      const totalLine = lines.find(l => l.includes(formatEgp(result.best.totalPiasters)));
      assert.ok(totalLine, `${lang} ${kind}: total amount missing from share text`);
    }
    // Store lines in the list and the total line in the plan carry the label.
    for (const line of listText(lang).split('\n').filter(l => /— \d+\.\d{2}/.test(l)))
      assert.match(line, label, `${lang} list: unlabelled store total: ${line}`);
    const planTotal = planText(lang).split('\n')
      .find(l => l.includes(formatEgp(result.best.totalPiasters)));
    assert.match(planTotal, label, `${lang} plan: total line not labelled fictional`);
  }
});

test('empty/pantry share outputs still carry the disclaimer and invent no total', () => {
  for (const lang of ['ar', 'en']) {
    const label = lang === 'ar' ? /افتراضي/ : /[Ff]ictional/;
    const emptyList = buildShoppingListText({...shareOpts(lang), carts: [], totalPiasters: 0});
    assert.match(emptyList, label, `${lang} empty list: disclaimer missing`);
    assert.doesNotMatch(emptyList, /\d+\.\d{2}/, `${lang} empty list: invented amount`);
    const emptyPlan = buildMealPlanText(
      {...shareOpts(lang), plan: [], totalPiasters: null, budgetPiasters: null});
    assert.match(emptyPlan, label, `${lang} empty plan: disclaimer missing`);
    assert.doesNotMatch(emptyPlan, /\d+\.\d{2}/, `${lang} empty plan: invented amount`);
  }
});

test('engine result is marked synthetic-only', () => {
  assert.equal(result.syntheticOnly, true);
});

// ---- totals sum -------------------------------------------------------------

test('every candidate total reconciles: lines -> subtotal -> +delivery -> total', () => {
  assert.ok(candidates.length >= 1);
  for (const c of candidates) {
    assert.equal(c.carts.reduce((a, cart) => a + cart.totalPiasters, 0), c.totalPiasters,
      'candidate total != sum of cart totals');
    for (const cart of c.carts) {
      assert.equal(cart.lines.reduce((a, l) => a + l.costPiasters, 0), cart.subtotalPiasters,
        `${cart.store}: subtotal != sum of line costs`);
      assert.equal(cart.subtotalPiasters + cart.deliveryPiasters, cart.totalPiasters,
        `${cart.store}: total != subtotal + delivery`);
      for (const l of cart.lines) {
        assert.equal(l.costPiasters, l.packs * l.pricePiasters,
          `${cart.store}/${l.ingredient}: line cost != packs * price`);
        assert.equal(l.bought, l.packs * l.packAmount);
        assert.equal(l.unused, l.bought - l.need);
        assert.ok(l.unused >= 0 && l.bought >= l.need, 'bought must cover need');
        assert.ok(Number.isInteger(l.costPiasters) && l.costPiasters > 0);
      }
    }
    assert.ok(Number.isInteger(c.totalPiasters) && c.totalPiasters >= 0);
  }
  if (result.minimumFeasiblePiasters != null)
    assert.equal(result.minimumFeasiblePiasters, result.best.totalPiasters);
  if (result.budgetGapPiasters != null)
    assert.equal(result.budgetGapPiasters,
      Math.max(0, result.best.totalPiasters - result.budgetPiasters));
});

test('cost breakdown splits are honest: exact flag matches divisibility', () => {
  for (const [total, people, meals] of [
    [result.best.totalPiasters, result.people, result.best.plan.length],
    [10000, 3, 3], [1, 12, 6], [0, 2, 4], [99999, 7, 5],
  ]) {
    const b = costBreakdown({totalPiasters: total, people, meals});
    for (const [split, divisor] of [[b.perPerson, people], [b.perMeal, meals],
                                    [b.perPersonMeal, people * meals]]) {
      assert.equal(split.exact, total % divisor === 0);
      if (split.exact) assert.equal(split.piasters * divisor, total);
      else assert.ok(Math.abs(split.piasters * divisor - total) < divisor,
        'rounded split must stay within one piaster per share of the total');
    }
  }
});

// ---- AR/EN strings present --------------------------------------------------

test('every fixture and catalog ingredient/recipe has AR and EN names', () => {
  const named = [...INGREDIENTS, ...RECIPES, ...CATALOG.ingredients, ...CATALOG.recipes];
  assert.ok(named.length > 20);
  for (const x of named) {
    assert.ok(typeof x.ar === 'string' && ARABIC.test(x.ar), `${x.id}: missing Arabic name`);
    assert.ok(typeof x.en === 'string' && /[A-Za-z]/.test(x.en) && !ARABIC.test(x.en),
      `${x.id}: missing/unclean English name`);
  }
  assert.deepEqual([...CATALOG.language].sort(), ['ar', 'en']);
});

test('every data-i18n key in index.html has an AR/EN pair in app.mjs', () => {
  const html = readFileSync(root + 'web/index.html', 'utf8');
  const app = readFileSync(root + 'web/app.mjs', 'utf8');
  const keys = [...html.matchAll(/data-i18n="([^"]+)"/g)].map(m => m[1]);
  assert.ok(keys.length >= 10, 'index.html should declare i18n keys');
  // dict entries look like: key:['arabic','english'] (either quote style)
  const pairs = new Map([...app.matchAll(
    /(\w+):\[\s*(['"])((?:(?!\2)[\s\S])*?)\2\s*,\s*(['"])((?:(?!\4)[\s\S])*?)\4\s*\]/g)]
    .map(m => [m[1], [m[3], m[5]]]));
  assert.ok(pairs.size >= 20, `expected a real AR/EN dict, parsed ${pairs.size} pairs`);
  for (const [key, [ar, en]] of pairs) {
    assert.ok(ar.trim() && ARABIC.test(ar), `dict.${key}: Arabic string missing`);
    assert.ok(en.trim() && /[A-Za-z]/.test(en) && !ARABIC.test(en),
      `dict.${key}: English string missing or contains Arabic`);
  }
  for (const key of new Set(keys))
    assert.ok(pairs.has(key), `data-i18n="${key}" has no AR/EN pair in app.mjs dict`);
  // The fictional-pricing label must exist in the page chrome, both languages.
  assert.match(app, /خطة التجربة خيالية ومكتوب عليها كده/);
  assert.match(app, /أسعار البائعين لقطات بتاريخها/);
  assert.match(app, /trial plan is fictional and labelled/i);
  assert.match(app, /Seller prices are dated snapshots/i);
});

test('english share output contains no Arabic; arabic output contains Arabic', () => {
  assert.doesNotMatch(listText('en'), ARABIC);
  assert.doesNotMatch(planText('en'), ARABIC);
  assert.match(listText('ar'), ARABIC);
  assert.match(planText('ar'), ARABIC);
});

// ---- deterministic ordering -------------------------------------------------

test('solving twice gives byte-identical results and share text', () => {
  assert.deepEqual(solveMealBudget(demoInput()), result);
  assert.equal(listText('ar'), listText('ar'));
  assert.equal(planText('en'), planText('en'));
});

test('shuffled input arrays give the same best plan, carts and total', () => {
  const input = demoInput();
  const shuffled = {
    ...input,
    ingredients: [...input.ingredients].reverse(),
    recipes: [...input.recipes].reverse(),
    slots: [...input.slots].reverse(),
    pantry: [...input.pantry].reverse(),
    stores: [...input.stores].reverse()
      .map(s => ({...s, offers: [...s.offers].reverse()})),
  };
  const r2 = solveMealBudget(shuffled);
  assert.equal(r2.best.totalPiasters, result.best.totalPiasters);
  assert.deepEqual(r2.best.plan, result.best.plan);
  assert.deepEqual(r2.best.carts, result.best.carts);
  assert.deepEqual(
    (r2.alternatives ?? []).map(a => a.totalPiasters),
    (result.alternatives ?? []).map(a => a.totalPiasters));
});

test('plan is chronological, alternatives non-decreasing, cart lines sorted', () => {
  const mealOrder = {breakfast: 0, lunch: 1, dinner: 2};
  const stamps = result.best.plan.map(s => `${s.date}:${mealOrder[s.meal]}`);
  assert.deepEqual(stamps, [...stamps].sort(), 'plan slots out of chronological order');
  assert.equal(result.best.plan.length, result.requestedSlots.length,
    'plan must cover every requested slot, never silently fewer');
  const altTotals = (result.alternatives ?? []).map(a => a.totalPiasters);
  assert.deepEqual(altTotals, [...altTotals].sort((a, b) => a - b));
  for (const a of result.alternatives ?? [])
    assert.ok(a.totalPiasters >= result.best.totalPiasters);
  for (const c of candidates)
    for (const cart of c.carts) {
      const ids = cart.lines.map(l => l.ingredient);
      assert.deepEqual(ids, [...ids].sort(), `${cart.store}: cart lines not sorted`);
    }
});

// ---- DOM-snapshot evidence script ------------------------------------------

test('dom-snapshot script runs and labels itself NOT a screenshot', () => {
  const out = execFileSync(process.execPath, [root + 'scripts/dom-snapshot.mjs'],
    {encoding: 'utf8', timeout: 30_000});
  assert.match(out, /NOT A SCREENSHOT/);
  assert.match(out, /fictional/i);
  assert.doesNotMatch(out, /screenshot (taken|captured|saved)/i);
});
