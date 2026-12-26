import test from 'node:test';
import assert from 'node:assert/strict';
import {budgetScenarios} from '../src/budget-scenarios.mjs';
import {costBreakdown, costBreakdownDetail} from '../src/cost-breakdown.mjs';

const fixture = {totalPiasters: 15800, budgetPiasters: 18000, days: 2, people: 2};

test('candidate summary: cheapest covering and closest short across both lists', () => {
  const r = budgetScenarios({...fixture, meals: 4});
  const summary = r.candidateSummary;
  assert.equal(summary.candidateCount, 7); // 4 scenarios + 3 derived tiers
  assert.equal(summary.coveringCount, 5);
  assert.equal(summary.shortCount, 2);
  // The derived minimum tier is the cheapest budget that still covers.
  assert.deepEqual(summary.cheapestCovering, {
    kind: 'tier', budgetPiasters: 15800, deltaPercent: null,
    relation: 'minimum', status: 'exact_budget', coversPlan: true,
    remainingPiasters: 0, gapPiasters: 0, differenceFromCurrentPiasters: -2200,
  });
  // -20% (144.00) is closer than the below-minimum tier (142.20).
  assert.equal(summary.closestShort.kind, 'scenario');
  assert.equal(summary.closestShort.deltaPercent, -20);
  assert.equal(summary.closestShort.gapPiasters, 1400);
  assert.match(summary.labels.en,
    /^Cheapest candidate covering the fictional plan total is 158\.00 EGP \(budget tier\), leaving 0\.00 EGP; closest short candidate is 144\.00 EGP \(scenario\), short by 14\.00 EGP$/);
  assert.match(summary.labels.ar, /أرخص مرشح يغطي إجمالي الخطة الافتراضي/);
  assert.deepEqual(r.labels.candidateSummary, summary.labels);
});

test('candidate summary edges: empty, all-short, all-covering, budget tie', () => {
  const empty = budgetScenarios({...fixture, deltasPercent: [], tiersPiasters: []});
  assert.deepEqual(
    [empty.candidateSummary.candidateCount, empty.candidateSummary.coveringCount,
      empty.candidateSummary.shortCount, empty.candidateSummary.cheapestCovering,
      empty.candidateSummary.closestShort],
    [0, 0, 0, null, null]);
  assert.match(empty.candidateSummary.labels.en,
    /No budget scenarios or tiers to compare against the fictional plan total/);
  assert.match(empty.candidateSummary.labels.ar, /الافتراضي/);

  const allShort = budgetScenarios({totalPiasters: 10000, budgetPiasters: 5000,
    deltasPercent: [-10, 10], tiersPiasters: []});
  assert.equal(allShort.candidateSummary.cheapestCovering, null);
  assert.equal(allShort.candidateSummary.closestShort.budgetPiasters, 5500);
  assert.match(allShort.candidateSummary.labels.en,
    /^No candidate covers the fictional plan total; closest short/);

  const allCover = budgetScenarios({totalPiasters: 100, budgetPiasters: 5000,
    deltasPercent: [0], tiersPiasters: [200]});
  assert.equal(allCover.candidateSummary.closestShort, null);
  assert.equal(allCover.candidateSummary.cheapestCovering.budgetPiasters, 200);
  assert.doesNotMatch(allCover.candidateSummary.labels.en, /closest short/);

  // Same budget as scenario and tier: the scenario (actionable delta) wins.
  const tie = budgetScenarios({totalPiasters: 10000, budgetPiasters: 10000,
    deltasPercent: [0], tiersPiasters: [10000, 9000]});
  assert.equal(tie.candidateSummary.cheapestCovering.kind, 'scenario');
  assert.equal(tie.candidateSummary.cheapestCovering.deltaPercent, 0);
  assert.equal(tie.candidateSummary.closestShort.kind, 'tier');
});

test('candidate summary matches a brute-force scan over generated inputs', () => {
  for (let total = 0; total <= 20000; total += 3333) {
    for (let budget = 0; budget <= 20000; budget += 4444) {
      const r = budgetScenarios({totalPiasters: total, budgetPiasters: budget});
      const all = [...r.scenarios, ...r.tiers];
      const covering = all.filter((c) => c.coversPlan)
        .map((c) => c.budgetPiasters);
      const short = all.filter((c) => !c.coversPlan)
        .map((c) => c.budgetPiasters);
      assert.equal(r.candidateSummary.candidateCount, all.length);
      assert.equal(r.candidateSummary.coveringCount, covering.length);
      assert.equal(r.candidateSummary.cheapestCovering?.budgetPiasters ?? null,
        covering.length ? Math.min(...covering) : null);
      assert.equal(r.candidateSummary.closestShort?.budgetPiasters ?? null,
        short.length ? Math.max(...short) : null);
      if (r.candidateSummary.cheapestCovering) {
        assert.ok(r.candidateSummary.cheapestCovering.budgetPiasters >= total);
      }
      if (r.candidateSummary.closestShort) {
        assert.ok(r.candidateSummary.closestShort.budgetPiasters < total);
      }
    }
  }
});

test('adjustment: add the gap, trim the headroom, or no change, exact-sum daily', () => {
  const within = budgetScenarios({...fixture, meals: 4});
  assert.equal(within.adjustment.direction, 'decrease_budget');
  assert.equal(within.adjustment.amountPiasters, 2200);
  assert.deepEqual(within.adjustment.perDay, {piasters: 1100, exact: true});
  assert.deepEqual(within.adjustment.perPerson, {piasters: 1100, exact: true});
  assert.deepEqual(within.adjustment.perMeal, {piasters: 550, exact: true});
  assert.deepEqual(within.adjustment.dailyAllocation.sharesPiasters, [1100, 1100]);
  assert.match(within.adjustment.labels.en,
    /^Budget could drop by 22\.00 EGP and still exactly cover the fictional plan total/);
  assert.match(within.adjustment.labels.ar, /الافتراضي بالضبط/);

  const over = budgetScenarios({totalPiasters: 10001, budgetPiasters: 9000,
    days: 3, people: 2, meals: 5});
  assert.equal(over.adjustment.direction, 'increase_budget');
  assert.equal(over.adjustment.amountPiasters, 1001);
  assert.deepEqual(over.adjustment.perDay, {piasters: 334, exact: false});
  assert.deepEqual(over.adjustment.dailyAllocation.sharesPiasters, [334, 334, 333]);
  assert.equal(over.adjustment.dailyAllocation.sharesPiasters
    .reduce((a, x) => a + x, 0), 1001);
  assert.match(over.adjustment.labels.en,
    /^Add 10\.01 EGP to the budget to reach the fictional plan total \(approx\. 3\.34 EGP\/day over 3 days\)$/);

  const exact = budgetScenarios({totalPiasters: 5000, budgetPiasters: 5000});
  assert.equal(exact.adjustment.direction, 'no_change');
  assert.equal(exact.adjustment.amountPiasters, 0);
  assert.equal(exact.adjustment.perMeal, null); // no meals supplied
  assert.match(exact.adjustment.labels.en, /already equals the fictional plan total/);

  // Zero budget against a priced plan: the adjustment is the whole total.
  const broke = budgetScenarios({totalPiasters: 15800, budgetPiasters: 0, days: 2});
  assert.equal(broke.adjustment.amountPiasters, 15800);
  assert.deepEqual(broke.adjustment.dailyAllocation.sharesPiasters, [7900, 7900]);
});

test('coverage detail: leftover after full days and next-day shortfall', () => {
  const r = budgetScenarios(fixture);
  assert.deepEqual(
    [r.coverageDaysDetail.fullDaysCovered, r.coverageDaysDetail.daysBeyondPlan,
      r.coverageDaysDetail.daysShortOfPlan],
    [2, 0, 0]);
  assert.deepEqual(r.coverageDaysDetail.leftoverAfterFullDays,
    {piasters: 2200, exact: true});
  // One more day at 79.00/day with 22.00 left needs 57.00 more.
  assert.deepEqual(r.coverageDaysDetail.shortfallForNextDay,
    {piasters: 5700, exact: true});
  assert.match(r.coverageDaysDetail.labels.en,
    /After 2 full days at the fictional plan total's average daily rate, 22\.00 EGP remains/);
  assert.match(r.coverageDaysDetail.labels.ar, /الافتراضي/);
  assert.deepEqual(r.labels.coverageDaysDetail, r.coverageDaysDetail.labels);

  // Rational leftover: (9000*3 - 2*10001)/3 = 2332.67 -> approx. 23.33.
  const over = budgetScenarios({totalPiasters: 10001, budgetPiasters: 9000, days: 3});
  assert.equal(over.coverageDaysDetail.daysShortOfPlan, 1);
  assert.deepEqual(over.coverageDaysDetail.leftoverAfterFullDays,
    {piasters: 2333, exact: false});
  assert.deepEqual(over.coverageDaysDetail.shortfallForNextDay,
    {piasters: 1001, exact: true});

  const double = budgetScenarios({totalPiasters: 10000, budgetPiasters: 20000, days: 2});
  assert.equal(double.coverageDaysDetail.daysBeyondPlan, 2);
  assert.deepEqual(double.coverageDaysDetail.leftoverAfterFullDays,
    {piasters: 0, exact: true});
  assert.deepEqual(double.coverageDaysDetail.shortfallForNextDay,
    {piasters: 5000, exact: true});

  // Zero total: no daily rate, every derived field null, never Infinity.
  const zero = budgetScenarios({totalPiasters: 0, budgetPiasters: 5000});
  assert.equal(zero.coverageDaysDetail.fullDaysCovered, null);
  assert.equal(zero.coverageDaysDetail.leftoverAfterFullDays, null);
  assert.equal(zero.coverageDaysDetail.shortfallForNextDay, null);
  assert.ok(!JSON.stringify(zero).includes('Infinity'));
});

test('candidates carry per-meal splits only when meals were supplied', () => {
  const withMeals = budgetScenarios({...fixture, meals: 4});
  assert.deepEqual(withMeals.scenarios[0].perMeal, {
    budget: {piasters: 3600, exact: true},
    remaining: {piasters: 0, exact: true},
    gap: {piasters: 350, exact: true},
  });
  assert.deepEqual(withMeals.tiers[1].perMeal.budget, {piasters: 3950, exact: true});
  assert.deepEqual(withMeals.edges.minimum.perMeal.gap, {piasters: 0, exact: true});
  assert.deepEqual(withMeals.edges.justUnderMinimum.perMeal.gap,
    {piasters: 0, exact: false}); // 1 piaster over 4 meals rounds to 0, flagged

  const without = budgetScenarios(fixture);
  assert.ok(without.scenarios.every((s) => s.perMeal === null));
  assert.ok(without.tiers.every((t) => t.perMeal === null));
  assert.equal(without.edges.minimum.perMeal, null);
});

test('sparse arrays and signed zeros never leak NaN or -0 into results', () => {
  // Regression: tiersPiasters holes used to flow through .map as undefined
  // budgets, producing NaN tiers labelled as the fictional minimum.
  assert.throws(
    () => budgetScenarios({totalPiasters: 100, budgetPiasters: 100,
      tiersPiasters: new Array(2)}),
    (error) => error.code === 'invalid_budget_tier');
  assert.throws(
    () => budgetScenarios({totalPiasters: 100, budgetPiasters: 100,
      tiersPiasters: [100, , 200]}),
    (error) => error.code === 'invalid_budget_tier');
  assert.throws(
    () => budgetScenarios({totalPiasters: 100, budgetPiasters: 100,
      deltasPercent: new Array(1)}),
    (error) => error.code === 'invalid_budget_delta');

  const r = budgetScenarios({totalPiasters: -0, budgetPiasters: -0,
    tiersPiasters: [-0], deltasPercent: [-0], savingsTargetPiasters: -0});
  for (const value of [r.totalPiasters, r.budgetPiasters,
    r.tiers[0].budgetPiasters, r.scenarios[0].deltaPercent,
    r.savingsTarget.targetPiasters, r.adjustment.amountPiasters]) {
    assert.ok(Object.is(value, 0), String(value));
  }
  assert.ok(!JSON.stringify(r).includes('NaN'));

  const cost = costBreakdownDetail({totalPiasters: -0, people: 2, meals: 2});
  assert.ok(Object.is(cost.totalPiasters, 0));
  assert.ok(Object.is(cost.perPerson.remainderPiasters, 0));
});

test('frozen inputs are read, never mutated', () => {
  const input = Object.freeze({...fixture, meals: 4,
    deltasPercent: Object.freeze([10, -10]),
    tiersPiasters: Object.freeze([20000, 10000])});
  const r = budgetScenarios(input);
  assert.deepEqual(r.scenarios.map((s) => s.deltaPercent), [-10, 10]);
  assert.deepEqual(r.tiers.map((t) => t.budgetPiasters), [10000, 20000]);
  const cost = costBreakdownDetail(Object.freeze(
    {totalPiasters: 10000, people: 3, meals: 3, days: 3}));
  assert.equal(cost.perPerson.piasters, 3333);
});

test('share summary reconciles exactly and survives the share-list cap', () => {
  const b = costBreakdownDetail({totalPiasters: 10000, people: 3, meals: 4, days: 3});
  assert.deepEqual(b.shareSummary.perPerson, {
    parts: 3, basePiasters: 3333, minPiasters: 3333, maxPiasters: 3334,
    remainderShares: 1, lowerShareCount: 2, higherShareCount: 1, uniform: false,
  });
  assert.equal(b.shareSummary.perMeal.uniform, true);
  assert.equal(b.shareSummary.perMeal.minPiasters, b.shareSummary.perMeal.maxPiasters);

  // Capped list, uncapped summary: 10000 shares of 1, one share of 0.
  const capped = costBreakdownDetail({totalPiasters: 10000, people: 10001, meals: 1});
  assert.equal(capped.shares.perPerson, null);
  assert.deepEqual(
    [capped.shareSummary.perPerson.lowerShareCount,
      capped.shareSummary.perPerson.higherShareCount,
      capped.shareSummary.perPerson.minPiasters,
      capped.shareSummary.perPerson.maxPiasters],
    [1, 10000, 0, 1]);
  assert.match(capped.labels.exactSharesPerPerson.en,
    /exact per-person shares run 0\.00 to 0\.01 EGP and sum exactly to the fictional total/);
  assert.equal(capped.shareSummary.perDay, null); // no days supplied

  // Property: summary always reconciles and matches the listed shares.
  for (const totalPiasters of [0, 1, 2, 99, 10001, 15800]) {
    for (const people of [1, 2, 3, 7, 12]) {
      const detail = costBreakdownDetail({totalPiasters, people, meals: 1});
      const summary = detail.shareSummary.perPerson;
      assert.equal(summary.lowerShareCount + summary.higherShareCount, people);
      assert.equal(summary.lowerShareCount * summary.minPiasters
        + summary.higherShareCount * summary.maxPiasters, totalPiasters);
      assert.ok(summary.maxPiasters - summary.minPiasters <= 1);
      const listed = detail.shares.perPerson.sharesPiasters;
      assert.equal(Math.min(...listed), summary.minPiasters);
      assert.equal(Math.max(...listed), summary.maxPiasters);
      assert.equal(listed.filter((x) => x === summary.maxPiasters).length,
        summary.uniform ? people : summary.higherShareCount);
    }
  }
  // Split-only entry point keeps its iterating shape (no summary inside).
  assert.deepEqual(Object.keys(costBreakdown({totalPiasters: 100, people: 2, meals: 2})),
    ['perPerson', 'perMeal', 'perPersonMeal']);
});

test('meal-slot density per day rounds half up and flags approximation', () => {
  const b = costBreakdownDetail({totalPiasters: 10000, people: 3, meals: 4, days: 3});
  assert.deepEqual(b.counts.mealsPerDay, {count: 1, exact: false, remainder: 1});
  assert.deepEqual(b.counts.personMealsPerDay, {count: 4, exact: true, remainder: 0});
  assert.match(b.labels.mealsPerDay.en,
    /^Fictional total 100\.00 EGP: approx\. 1 meal\/day over 3 days \(4 meals; 4 person-meals\/day\)$/);
  assert.match(b.labels.mealsPerDay.ar, /الإجمالي الافتراضي/);

  // Half a slot per day rounds up: 5 meals over 2 days -> approx. 3/day.
  const half = costBreakdownDetail({totalPiasters: 500, people: 1, meals: 5, days: 2});
  assert.deepEqual(half.counts.mealsPerDay, {count: 3, exact: false, remainder: 1});

  // Fewer meals than days: approx. 0/day, never an invented meal.
  const sparse = costBreakdownDetail({totalPiasters: 2, people: 4, meals: 1, days: 7});
  assert.deepEqual(sparse.counts.mealsPerDay, {count: 0, exact: false, remainder: 1});
  assert.match(sparse.labels.mealsPerDay.en, /approx\. 0 meals\/day over 7 days \(1 meal;/);

  const noDays = costBreakdownDetail({totalPiasters: 10000, people: 3, meals: 4});
  assert.equal(noDays.counts.mealsPerDay, null);
  assert.equal(noDays.counts.personMealsPerDay, null);
  assert.equal(noDays.labels.mealsPerDay, null);
});
