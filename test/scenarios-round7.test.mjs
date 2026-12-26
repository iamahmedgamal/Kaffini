import test from 'node:test';
import assert from 'node:assert/strict';
import {budgetScenarios, BUDGET_SCENARIO_ERRORS}
  from '../src/budget-scenarios.mjs';
import {costBreakdown, costBreakdownDetail} from '../src/cost-breakdown.mjs';

const fixture = {totalPiasters: 15800, budgetPiasters: 18000, days: 2, people: 2};

test('cost splits are integer-exact at safe-integer magnitudes', () => {
  // Float division used to round MAX/3 up (…331, delta +1); the exact
  // share is …330.33, so it rounds down with delta -1.
  const third = costBreakdown(
    {totalPiasters: Number.MAX_SAFE_INTEGER, people: 3, meals: 1});
  assert.equal(third.perPerson.piasters, 3002399751580330);
  assert.equal(third.perPerson.roundingDeltaPiasters, -1);
  assert.equal(third.perPerson.roundedTotalPiasters, 9007199254740990);
  // MAX/2 is an exact half piaster: rounds up, but the rounded total
  // leaves the safe-integer range, so it is null, never a neighbour float.
  const half = costBreakdownDetail(
    {totalPiasters: Number.MAX_SAFE_INTEGER, people: 2, meals: 1});
  assert.equal(half.perPerson.piasters, 4503599627370496);
  assert.equal(half.perPerson.roundingDeltaPiasters, 1);
  assert.equal(half.perPerson.roundedTotalPiasters, null);
  assert.match(half.labels.perPerson.en,
    /Fictional total 90071992547409\.91 EGP: approx\. 45035996273704\.96 EGP/);
});

test('cost splits match a BigInt half-up oracle across magnitudes', () => {
  const totals = [0, 1, 2, 5, 99, 100, 101, 10000, 10001, 15800,
    100_000_000, 123_456_789_012_345, Number.MAX_SAFE_INTEGER - 1,
    Number.MAX_SAFE_INTEGER];
  for (const totalPiasters of totals) {
    for (const people of [1, 2, 3, 7, 12, 999]) {
      const split = costBreakdown({totalPiasters, people, meals: 1}).perPerson;
      const total = BigInt(totalPiasters);
      const divisor = BigInt(people);
      // Round half up, exactly: floor((2*total + divisor) / (2*divisor)).
      const expected = (2n * total + divisor) / (2n * divisor);
      assert.equal(BigInt(split.piasters), expected,
        `${totalPiasters}/${people}`);
      assert.equal(split.exact, total % divisor === 0n);
      assert.equal(BigInt(split.remainderPiasters), total % divisor);
      assert.equal(BigInt(split.roundingDeltaPiasters),
        expected * divisor - total);
      if (split.roundedTotalPiasters !== null) {
        assert.equal(BigInt(split.roundedTotalPiasters), expected * divisor);
      } else {
        assert.ok(expected * divisor > BigInt(Number.MAX_SAFE_INTEGER));
      }
    }
  }
  // Cents are zero-padded and exact in labels.
  const small = costBreakdownDetail({totalPiasters: 5, people: 1, meals: 1});
  assert.match(small.labels.perPerson.en, /Fictional total 0\.05 EGP: 0\.05 EGP/);
  const padded = costBreakdownDetail({totalPiasters: 101, people: 1, meals: 1});
  assert.match(padded.labels.perPerson.en, /1\.01 EGP/);
});

test('cost detail: person-day shares, counts, rounding direction, share labels', () => {
  const b = costBreakdownDetail(
    {totalPiasters: 10000, people: 3, meals: 3, days: 3});
  assert.deepEqual(b.counts, {personMeals: 9, personDays: 9,
    mealsPerDay: {count: 1, exact: true, remainder: 0},
    personMealsPerDay: {count: 3, exact: true, remainder: 0}});
  assert.equal(b.shares.perPersonPerDay.sharesPiasters
    .reduce((a, x) => a + x, 0), 10000);
  assert.deepEqual(b.roundingDirection, {
    perPerson: 'down', perMeal: 'down', perPersonMeal: 'down',
    perDay: 'down', perPersonPerDay: 'down',
  });
  assert.match(b.labels.exactSharesPerPerson.en,
    /exact per-person shares run 33\.33 to 33\.34 EGP and sum exactly to the fictional total/);
  assert.match(b.labels.exactSharesPerPerson.ar, /الافتراضي بالضبط/);
  assert.doesNotMatch(b.labels.exactSharesPerPerson.en, /approx/);

  const up = costBreakdownDetail({totalPiasters: 10001, people: 2, meals: 1});
  assert.equal(up.roundingDirection.perPerson, 'up');
  assert.equal(up.roundingDirection.perMeal, 'exact');
  assert.equal(up.roundingDirection.perDay, null);
  assert.equal(up.counts.personDays, null);
  assert.equal(up.shares.perPersonPerDay, null);
  assert.equal(up.labels.exactSharesPerDay, null);
  assert.match(up.labels.exactSharesPerMeal.en,
    /every exact per-meal share is 100\.01 EGP/);

  // Capped share lists still get an exact-share *range* label (round8):
  // the wording states min/max, never a list it cannot show.
  const capped = costBreakdownDetail(
    {totalPiasters: 10000, people: 10001, meals: 1, days: 2});
  assert.equal(capped.shares.perPersonPerDay, null);
  assert.match(capped.labels.exactSharesPerPerson.en,
    /exact per-person shares run 0\.00 to 0\.01 EGP/);
  assert.notEqual(capped.labels.exactSharesPerPersonPerDay, null);
  assert.notEqual(capped.labels.exactSharesPerDay, null);
});

test('scenarios: optional meals add per-meal splits, absent stays null', () => {
  const none = budgetScenarios(fixture);
  assert.equal(none.meals, null);
  assert.equal(none.perMeal, null);
  assert.equal(none.labels.perMeal, null);

  const r = budgetScenarios({...fixture, meals: 4});
  assert.equal(r.meals, 4);
  assert.deepEqual(r.perMeal.planTotal, {piasters: 3950, exact: true});
  assert.deepEqual(r.perMeal.budget, {piasters: 4500, exact: true});
  assert.deepEqual(r.perMeal.remaining, {piasters: 550, exact: true});
  assert.deepEqual(r.perMeal.gap, {piasters: 0, exact: true});
  assert.deepEqual(r.perMeal.planTotalPerPersonMeal,
    {piasters: 1975, exact: true});
  assert.match(r.labels.perMeal.en,
    /^Fictional plan total per meal 39\.50 EGP \(4 meals\)$/);
  assert.doesNotMatch(r.labels.perMeal.en, /approx/);

  const approx = budgetScenarios(
    {totalPiasters: 10000, budgetPiasters: 10000, meals: 3});
  assert.deepEqual(approx.perMeal.planTotal, {piasters: 3333, exact: false});
  assert.match(approx.labels.perMeal.en, /approx\. 33\.33 EGP \(3 meals\)/);
  assert.match(approx.labels.perMeal.ar, /الافتراضي للوجبة تقريبًا 33\.33/);

  for (const meals of [0, -1, 1.5, null, '4', 10001, NaN]) {
    assert.throws(() => budgetScenarios({...fixture, meals}),
      (error) => error instanceof TypeError
        && error.code === 'invalid_meals', String(meals));
  }
  assert.ok(BUDGET_SCENARIO_ERRORS.includes('invalid_meals'));
});

test('scenarios: whole-period per-person splits and coversPlan', () => {
  const r = budgetScenarios(fixture);
  assert.equal(r.coversPlan, true);
  // Whole period, not per day: 158.00/2 people, unlike the 39.50/day legacy.
  assert.deepEqual(r.perPerson.planTotal, {piasters: 7900, exact: true});
  assert.deepEqual(r.perPerson.budget, {piasters: 9000, exact: true});
  assert.deepEqual(r.perPerson.remaining, {piasters: 1100, exact: true});
  assert.deepEqual(r.perPerson.gap, {piasters: 0, exact: true});
  assert.match(r.labels.perPerson.en,
    /Fictional plan total per person 79\.00 EGP for the whole plan \(2 people\)/);
  assert.match(r.labels.perPerson.ar, /الافتراضي للفرد 79\.00/);

  const over = budgetScenarios(
    {totalPiasters: 10001, budgetPiasters: 9000, people: 2});
  assert.equal(over.coversPlan, false);
  assert.deepEqual(over.perPerson.planTotal, {piasters: 5001, exact: false});
  assert.deepEqual(over.perPerson.gap, {piasters: 501, exact: false});
  assert.match(over.labels.perPerson.en, /approx\. 50\.01 EGP/);
  const exact = budgetScenarios({totalPiasters: 5000, budgetPiasters: 5000});
  assert.equal(exact.coversPlan, true);
});

test('headroom whole-percent break-even matches the scenario engine', () => {
  const over = budgetScenarios({totalPiasters: 15800, budgetPiasters: 10000});
  assert.equal(over.headroom.increaseNeededPercent, 58);
  assert.equal(over.headroom.increaseNeededPercentWithinDeltaRange, true);
  assert.match(over.headroom.labels.en,
    /smallest whole-percent budget scenario that covers is \+58%$/);
  assert.match(over.headroom.labels.ar, /الافتراضي/);

  // Rounding edge: exact-arithmetic max cut is 0bp, but a -16% scenario
  // budget rounds 2.52 -> 3 piasters and still covers a 3-piaster total.
  const tiny = budgetScenarios({totalPiasters: 3, budgetPiasters: 3});
  assert.equal(tiny.headroom.maxCutBasisPoints, 0);
  assert.equal(tiny.headroom.maxCutPercent, 16);
  assert.equal(tiny.headroom.increaseNeededPercent, 0);

  // Beyond the +200% scenario cap is reported, not hidden.
  const far = budgetScenarios({totalPiasters: 10000, budgetPiasters: 100});
  assert.equal(far.headroom.increaseNeededPercent, 9900);
  assert.equal(far.headroom.increaseNeededPercentWithinDeltaRange, false);
  assert.match(far.headroom.labels.en, /beyond the \+200% scenario range/);

  // Zero budget cannot be scaled; zero total can be cut entirely.
  const broke = budgetScenarios({totalPiasters: 15800, budgetPiasters: 0});
  assert.equal(broke.headroom.increaseNeededPercent, null);
  assert.equal(broke.headroom.increaseNeededPercentWithinDeltaRange, null);
  assert.equal(broke.headroom.maxCutPercent, null);
  const free = budgetScenarios({totalPiasters: 0, budgetPiasters: 5000});
  assert.equal(free.headroom.maxCutPercent, 100);
  assert.match(free.headroom.labels.en, /still covers is -100%$/);

  // Property: the named percent is exactly where scenario coverage flips.
  for (let budgetPiasters = 1; budgetPiasters <= 400; budgetPiasters += 37) {
    for (let totalPiasters = 0; totalPiasters <= 900; totalPiasters += 53) {
      const r = budgetScenarios({totalPiasters, budgetPiasters,
        deltasPercent: []});
      const scenarioCovers = (delta) => budgetScenarios(
        {totalPiasters, budgetPiasters, deltasPercent: [delta]})
        .scenarios[0].coversPlan;
      const rise = r.headroom.increaseNeededPercent;
      if (totalPiasters > budgetPiasters && rise <= 200) {
        assert.ok(scenarioCovers(rise), `${budgetPiasters}->${totalPiasters}`);
        assert.ok(!scenarioCovers(rise - 1));
      }
      const cut = r.headroom.maxCutPercent;
      if (totalPiasters <= budgetPiasters) {
        assert.ok(scenarioCovers(-cut), `${budgetPiasters}->${totalPiasters}`);
        if (cut < 100) assert.ok(!scenarioCovers(-cut - 1));
      }
    }
  }
});

test('coverage days: full days at the average daily rate, zero is null', () => {
  const within = budgetScenarios(fixture);
  assert.deepEqual(within.coverageDays, {fullDaysCovered: 2, exact: false});
  assert.match(within.labels.coverageDays.en,
    /fictional plan total's average daily rate, the budget covers 2 full days \(plan spans 2 days\)/);
  assert.match(within.labels.coverageDays.ar, /الافتراضي/);
  const double = budgetScenarios(
    {totalPiasters: 10000, budgetPiasters: 20000, days: 2});
  assert.deepEqual(double.coverageDays, {fullDaysCovered: 4, exact: true});
  const over = budgetScenarios(
    {totalPiasters: 15800, budgetPiasters: 10000, days: 2});
  assert.deepEqual(over.coverageDays, {fullDaysCovered: 1, exact: false});
  const broke = budgetScenarios({totalPiasters: 15800, budgetPiasters: 0});
  assert.deepEqual(broke.coverageDays, {fullDaysCovered: 0, exact: true});
  const zero = budgetScenarios({totalPiasters: 0, budgetPiasters: 5000});
  assert.deepEqual(zero.coverageDays, {fullDaysCovered: null, exact: null});
  assert.match(zero.labels.coverageDays.en, /Fictional plan total is zero/);
  assert.ok(!JSON.stringify(zero).includes('Infinity'));
});

test('utilization and savings surplus ride scenarios, tiers and edges', () => {
  const r = budgetScenarios({...fixture, savingsTargetPiasters: 2000,
    deltasPercent: [-100, 0, 10]});
  assert.equal(r.scenarios[0].utilizationBasisPoints, null);
  assert.equal(r.scenarios[0].utilizationExact, null);
  assert.equal(r.scenarios[1].utilizationBasisPoints, 8778);
  assert.equal(r.scenarios[1].utilizationExact, false);
  assert.deepEqual(r.scenarios.map((s) => s.savingsSurplusPiasters),
    [0, 200, 2000]);
  assert.deepEqual(r.tiers.map((t) => t.savingsSurplusPiasters), [0, 0, 0]);
  assert.equal(r.tiers[1].utilizationBasisPoints, 10000);
  assert.equal(r.tiers[1].utilizationExact, true);
  assert.equal(r.edges.zeroBudget.utilizationBasisPoints, null);
  assert.equal(r.edges.minimum.utilizationBasisPoints, 10000);
  assert.equal(r.edges.minimum.meetsSavingsTarget, false);
  assert.equal(r.edges.minimum.savingsShortfallPiasters, 2000);
  assert.equal(r.edges.justOverMinimum.savingsSurplusPiasters, 0);

  const none = budgetScenarios(fixture);
  assert.ok(none.scenarios.every((s) => s.savingsSurplusPiasters === null));
  assert.equal(none.edges.minimum.meetsSavingsTarget, null);
  assert.equal(none.edges.minimum.savingsSurplusPiasters, null);
});

test('derived amounts above the input cap format exact cents', () => {
  const r = budgetScenarios({totalPiasters: 100_000_000,
    budgetPiasters: 100_000_000, savingsTargetPiasters: 100_000_000,
    deltasPercent: [200]});
  assert.equal(r.scenarios[0].budgetPiasters, 300_000_000);
  assert.match(r.scenarios[0].labels.en, /3000000\.00 EGP/);
  assert.equal(r.savingsTarget.requiredBudgetPiasters, 200_000_000);
  assert.match(r.savingsTarget.labels.en, /budget of 2000000\.00 EGP/);
  assert.equal(r.edges.justOverMinimum.budgetPiasters, 100_000_001);
  assert.match(r.edges.justOverMinimum.labels.en, /1000000\.01 EGP/);
});
