import test from 'node:test';
import assert from 'node:assert/strict';
import {budgetScenarios, BUDGET_SCENARIO_ERRORS} from '../src/budget-scenarios.mjs';

// The demo fixture: 158.00 EGP fictional minimum from a 180.00 EGP budget.
const fixture = {totalPiasters: 15800, budgetPiasters: 18000, days: 2, people: 2};

test('within budget: remaining, utilization and per-day allowance are exact', () => {
  const r = budgetScenarios(fixture);
  assert.equal(r.syntheticOnly, true);
  assert.equal(r.fictionalPrices, true);
  assert.equal(r.status, 'within_budget');
  assert.equal(r.remainingPiasters, 2200);
  assert.equal(r.gapPiasters, 0);
  assert.equal(r.differencePiasters, 2200);
  assert.equal(r.minimumBudgetPiasters, 15800);
  // 158/180 = 87.777...% -> 8778 basis points, flagged not exact.
  assert.equal(r.utilizationBasisPoints, 8778);
  assert.equal(r.utilizationExact, false);
  assert.deepEqual(r.perDay.planTotal, {piasters: 7900, exact: true});
  assert.deepEqual(r.perDay.budget, {piasters: 9000, exact: true});
  assert.deepEqual(r.perDay.remaining, {piasters: 1100, exact: true});
  assert.deepEqual(r.perDay.gap, {piasters: 0, exact: true});
  assert.deepEqual(r.perDay.planTotalPerPerson, {piasters: 3950, exact: true});
  assert.deepEqual(r.perDay.budgetPerPerson, {piasters: 4500, exact: true});
});

test('default what-if scenarios are -20/-10/+10/+20 percent of the budget', () => {
  const r = budgetScenarios(fixture);
  assert.deepEqual(r.scenarios.map((s) => s.deltaPercent), [-20, -10, 10, 20]);
  assert.deepEqual(r.scenarios.map((s) => s.budgetPiasters),
    [14400, 16200, 19800, 21600]);
  assert.deepEqual(r.scenarios.map((s) => s.status),
    ['over_budget', 'within_budget', 'within_budget', 'within_budget']);
  assert.equal(r.scenarios[0].gapPiasters, 1400);
  assert.equal(r.scenarios[1].remainingPiasters, 400);
  assert.ok(r.scenarios.every((s) => s.budgetExact));
  assert.deepEqual(r.scenarios[2].budgetPerDay, {piasters: 9900, exact: true});
});

test('derived tiers are 10% under, the fictional minimum, and 10% over', () => {
  const r = budgetScenarios(fixture);
  assert.deepEqual(r.tiers.map((t) => t.budgetPiasters), [14220, 15800, 17380]);
  assert.deepEqual(r.tiers.map((t) => t.relation),
    ['below_minimum', 'minimum', 'above_minimum']);
  assert.deepEqual(r.tiers.map((t) => t.status),
    ['over_budget', 'exact_budget', 'within_budget']);
  assert.ok(r.tiers.every((t) => t.source === 'derived'));
  assert.equal(r.tiers[1].differenceFromCurrentPiasters, -2200);
});

test('over budget: exact gap, and a bigger scenario can still fall short', () => {
  const r = budgetScenarios({totalPiasters: 15800, budgetPiasters: 10000, days: 2});
  assert.equal(r.status, 'over_budget');
  assert.equal(r.gapPiasters, 5800);
  assert.equal(r.remainingPiasters, 0);
  assert.equal(r.differencePiasters, -5800);
  assert.equal(r.utilizationBasisPoints, 15800);
  assert.equal(r.utilizationExact, true);
  const plus20 = r.scenarios.at(-1);
  assert.equal(plus20.budgetPiasters, 12000);
  assert.equal(plus20.status, 'over_budget');
  assert.equal(plus20.gapPiasters, 3800);
});

test('exact budget and zero total: no invented percentages or tiers', () => {
  const exact = budgetScenarios({totalPiasters: 5000, budgetPiasters: 5000});
  assert.equal(exact.status, 'exact_budget');
  assert.equal(exact.remainingPiasters, 0);
  assert.equal(exact.gapPiasters, 0);
  assert.equal(exact.utilizationBasisPoints, 10000);

  // Pantry-covered plan with a zero budget: 0/0 is null, never NaN.
  const zero = budgetScenarios({totalPiasters: 0, budgetPiasters: 0, days: 3});
  assert.equal(zero.status, 'exact_budget');
  assert.equal(zero.utilizationBasisPoints, null);
  assert.equal(zero.utilizationExact, null);
  assert.deepEqual(zero.tiers.map((t) => t.budgetPiasters), [0]);
  assert.equal(zero.tiers[0].relation, 'minimum');
  assert.ok(zero.scenarios.every((s) => s.budgetPiasters === 0
    && s.status === 'exact_budget'));

  // Zero budget against a priced plan: gap is the whole total, % is null.
  const broke = budgetScenarios({totalPiasters: 15800, budgetPiasters: 0});
  assert.equal(broke.status, 'over_budget');
  assert.equal(broke.gapPiasters, 15800);
  assert.equal(broke.utilizationBasisPoints, null);
  assert.ok(!JSON.stringify(broke).includes('NaN'));
  assert.ok(!JSON.stringify(broke).includes('Infinity'));
});

test('tiny totals collapse duplicate derived tiers onto the minimum', () => {
  // ceil(1*0.9)=1 equals the minimum; only minimum and 10%-over remain.
  const r = budgetScenarios({totalPiasters: 1, budgetPiasters: 1});
  assert.deepEqual(r.tiers.map((t) => t.budgetPiasters), [1, 2]);
  assert.deepEqual(r.tiers.map((t) => t.relation), ['minimum', 'above_minimum']);
});

test('caller deltas and tiers are sorted, deduplicated, never mutated', () => {
  const deltasPercent = [10, -10, 10, 0];
  const tiersPiasters = [20000, 10000, 20000, 15800];
  const r = budgetScenarios({...fixture, deltasPercent, tiersPiasters});
  assert.deepEqual(r.scenarios.map((s) => s.deltaPercent), [-10, 0, 10]);
  assert.deepEqual(r.tiers.map((t) => t.budgetPiasters), [10000, 15800, 20000]);
  assert.ok(r.tiers.every((t) => t.source === 'provided'));
  assert.deepEqual(r.tiers.map((t) => t.relation),
    ['below_minimum', 'minimum', 'above_minimum']);
  assert.deepEqual(deltasPercent, [10, -10, 10, 0]);
  assert.deepEqual(tiersPiasters, [20000, 10000, 20000, 15800]);
  // Explicit empty lists mean "none", not the defaults.
  const none = budgetScenarios({...fixture, deltasPercent: [], tiersPiasters: []});
  assert.deepEqual(none.scenarios, []);
  assert.deepEqual(none.tiers, []);
});

test('percent budgets round to the nearest piaster and say when they did', () => {
  const r = budgetScenarios({
    totalPiasters: 10000, budgetPiasters: 10001, deltasPercent: [-10, 10],
  });
  // 10001*0.9 = 9000.9 -> 9001; 10001*1.1 = 11001.1 -> 11001.
  assert.deepEqual(r.scenarios.map((s) => s.budgetPiasters), [9001, 11001]);
  assert.deepEqual(r.scenarios.map((s) => s.budgetExact), [false, false]);
  // A half piaster rounds up: 10005*1.1 = 11005.5 -> 11006.
  const half = budgetScenarios({
    totalPiasters: 0, budgetPiasters: 10005, deltasPercent: [10],
  });
  assert.equal(half.scenarios[0].budgetPiasters, 11006);
  // -100% is exactly a zero budget.
  const zeroed = budgetScenarios({...fixture, deltasPercent: [-100]});
  assert.equal(zeroed.scenarios[0].budgetPiasters, 0);
  assert.equal(zeroed.scenarios[0].budgetExact, true);
  assert.equal(zeroed.scenarios[0].gapPiasters, 15800);
});

test('non-divisible per-day splits round and are flagged approximate', () => {
  const r = budgetScenarios({totalPiasters: 10000, budgetPiasters: 10000, days: 3});
  assert.deepEqual(r.perDay.planTotal, {piasters: 3333, exact: false});
  assert.deepEqual(r.perDay.budget, {piasters: 3333, exact: false});
  assert.match(r.labels.summary.en, /approx\. 33\.33 EGP\/day over 3 days/);
  assert.match(r.labels.summary.ar, /تقريبًا 33\.33 ج\.م في اليوم على 3 أيام/);
});

test('every label names the fictional total in Arabic and English', () => {
  const r = budgetScenarios(fixture);
  assert.match(r.labels.disclaimer.ar, /افتراضية/);
  assert.match(r.labels.disclaimer.en, /fictional/i);
  assert.match(r.labels.status.ar, /الافتراضي/);
  assert.match(r.labels.status.en, /Fictional plan total/);
  assert.equal(r.labels.summary.en,
    'Fictional plan total 158.00 EGP against a 180.00 EGP budget; '
    + '22.00 EGP left. Budget allowance 90.00 EGP/day over 2 days.');
  assert.equal(r.labels.summary.ar,
    'إجمالي الخطة الافتراضي 158.00 ج.م من ميزانية 180.00 ج.م؛ '
    + 'يتبقى 22.00 ج.م. بدل الميزانية 90.00 ج.م في اليوم على يومين.');
  for (const entry of [...r.scenarios, ...r.tiers]) {
    assert.match(entry.labels.ar, /الافتراضي/);
    assert.match(entry.labels.en, /fictional/);
  }
  assert.match(r.scenarios[2].labels.en,
    /^Budget scenario \+10%: 198\.00 EGP — covers the fictional plan total, 40\.00 EGP left \(99\.00 EGP\/day over 2 days\)$/);
  assert.match(r.scenarios[0].labels.ar, /سيناريو ميزانية -20٪: 144\.00 ج\.م/);
  assert.match(r.tiers[1].labels.en, /Budget tier 158\.00 EGP \(fictional minimum\)/);
});

test('deterministic: same input, same result, fresh objects each call', () => {
  const a = budgetScenarios(fixture);
  const b = budgetScenarios({...fixture});
  assert.deepEqual(a, b);
  a.scenarios[0].budgetPiasters = -1;
  assert.equal(budgetScenarios(fixture).scenarios[0].budgetPiasters, 14400);
});

test('invalid inputs throw stable coded TypeErrors, never invented numbers', () => {
  const cases = [
    [null, 'invalid_budget_scenario_input'],
    [[], 'invalid_budget_scenario_input'],
    ['x', 'invalid_budget_scenario_input'],
    [{budgetPiasters: 100}, 'invalid_plan_total'],
    [{totalPiasters: -1, budgetPiasters: 100}, 'invalid_plan_total'],
    [{totalPiasters: 10.5, budgetPiasters: 100}, 'invalid_plan_total'],
    [{totalPiasters: NaN, budgetPiasters: 100}, 'invalid_plan_total'],
    [{totalPiasters: 100_000_001, budgetPiasters: 100}, 'invalid_plan_total'],
    [{totalPiasters: 100}, 'invalid_budget'],
    [{totalPiasters: 100, budgetPiasters: -5}, 'invalid_budget'],
    [{totalPiasters: 100, budgetPiasters: '180'}, 'invalid_budget'],
    [{...fixture, days: 0}, 'invalid_days'],
    [{...fixture, days: 367}, 'invalid_days'],
    [{...fixture, days: 1.5}, 'invalid_days'],
    [{...fixture, days: null}, 'invalid_days'],
    [{...fixture, people: 0}, 'invalid_people'],
    [{...fixture, people: 13}, 'invalid_people'],
    [{...fixture, deltasPercent: '10'}, 'invalid_budget_delta'],
    [{...fixture, deltasPercent: [-101]}, 'invalid_budget_delta'],
    [{...fixture, deltasPercent: [201]}, 'invalid_budget_delta'],
    [{...fixture, deltasPercent: [10.5]}, 'invalid_budget_delta'],
    [{...fixture, deltasPercent: Array(13).fill(0)}, 'invalid_budget_delta'],
    [{...fixture, tiersPiasters: 15800}, 'invalid_budget_tier'],
    [{...fixture, tiersPiasters: [-1]}, 'invalid_budget_tier'],
    [{...fixture, tiersPiasters: [1.5]}, 'invalid_budget_tier'],
    [{...fixture, tiersPiasters: Array(13).fill(0)}, 'invalid_budget_tier'],
    [{...fixture, savingsTargetPiasters: -1}, 'invalid_savings_target'],
    [{...fixture, savingsTargetPiasters: 1.5}, 'invalid_savings_target'],
    [{...fixture, savingsTargetPiasters: null}, 'invalid_savings_target'],
    [{...fixture, savingsTargetPiasters: '3000'}, 'invalid_savings_target'],
    [{...fixture, savingsTargetPiasters: 100_000_001}, 'invalid_savings_target'],
  ];
  for (const [input, code] of cases) {
    assert.throws(
      () => budgetScenarios(input),
      (error) => error instanceof TypeError
        && error.message === code
        && error.code === code,
      JSON.stringify(input));
    assert.ok(BUDGET_SCENARIO_ERRORS.includes(code));
  }
  // No argument at all is a missing total, not a silent zero plan.
  assert.throws(() => budgetScenarios(),
    (error) => error.code === 'invalid_plan_total');
});

test('edge budgets pin the exact coverage boundary around the minimum', () => {
  const r = budgetScenarios(fixture);
  assert.equal(r.edges.zeroBudget.budgetPiasters, 0);
  assert.equal(r.edges.zeroBudget.status, 'over_budget');
  assert.equal(r.edges.zeroBudget.gapPiasters, 15800);
  assert.equal(r.edges.zeroBudget.coversPlan, false);
  // One piaster under always falls short by exactly one piaster.
  assert.equal(r.edges.justUnderMinimum.budgetPiasters, 15799);
  assert.equal(r.edges.justUnderMinimum.status, 'over_budget');
  assert.equal(r.edges.justUnderMinimum.gapPiasters, 1);
  assert.equal(r.edges.minimum.budgetPiasters, 15800);
  assert.equal(r.edges.minimum.status, 'exact_budget');
  assert.equal(r.edges.minimum.coversPlan, true);
  assert.equal(r.edges.justOverMinimum.budgetPiasters, 15801);
  assert.equal(r.edges.justOverMinimum.status, 'within_budget');
  assert.equal(r.edges.justOverMinimum.remainingPiasters, 1);
  assert.deepEqual(r.edges.justOverMinimum.remainingPerDay,
    {piasters: 1, exact: false});
  for (const edge of Object.values(r.edges)) {
    assert.match(edge.labels.ar, /الافتراضي/);
    assert.match(edge.labels.en, /fictional/);
  }
  assert.match(r.edges.justUnderMinimum.labels.en,
    /^Edge budget 157\.99 EGP \(one piaster under the fictional minimum\)/);
});

test('edge budgets at zero and one-piaster totals never go negative', () => {
  const zero = budgetScenarios({totalPiasters: 0, budgetPiasters: 0, days: 3});
  assert.equal(zero.edges.justUnderMinimum, null);
  assert.equal(zero.edges.zeroBudget.status, 'exact_budget');
  assert.equal(zero.edges.minimum.budgetPiasters, 0);
  assert.equal(zero.edges.justOverMinimum.budgetPiasters, 1);
  assert.equal(zero.edges.justOverMinimum.remainingPiasters, 1);
  const one = budgetScenarios({totalPiasters: 1, budgetPiasters: 1});
  assert.equal(one.edges.justUnderMinimum.budgetPiasters, 0);
  assert.equal(one.edges.justUnderMinimum.gapPiasters, 1);
});

test('daily schedule allocates exactly, unlike the rounded per-day figure', () => {
  const r = budgetScenarios(
    {totalPiasters: 10000, budgetPiasters: 10001, days: 3, people: 2});
  assert.deepEqual(r.perDay.schedule.planTotal,
    {basePiasters: 3333, remainderParts: 1, sharesPiasters: [3334, 3333, 3333]});
  assert.deepEqual(r.perDay.schedule.budget.sharesPiasters, [3334, 3334, 3333]);
  assert.equal(r.perDay.schedule.planTotal.sharesPiasters
    .reduce((a, x) => a + x, 0), 10000);
  assert.equal(r.perDay.schedule.budget.sharesPiasters
    .reduce((a, x) => a + x, 0), 10001);
  assert.match(r.labels.schedule.en,
    /splits the fictional plan total exactly: 33\.34 EGP on the first 1 day, 33\.33 EGP on the rest/);
  assert.match(r.labels.schedule.ar, /إجمالي الخطة الافتراضي بالضبط/);
  // Per-person-per-day names, legacy aliases, and remaining/gap splits.
  assert.deepEqual(r.perDay.planTotalPerPersonPerDay, r.perDay.planTotalPerPerson);
  assert.notEqual(r.perDay.planTotalPerPersonPerDay, r.perDay.planTotalPerPerson);
  assert.deepEqual(r.perDay.remainingPerPersonPerDay, {piasters: 0, exact: false});
  assert.deepEqual(r.perDay.gapPerPersonPerDay, {piasters: 0, exact: true});
  assert.match(r.labels.perDay.en, /Fictional plan total approx\. 33\.33 EGP\/day/);
  assert.match(r.labels.perDay.ar, /إجمالي الخطة الافتراضي تقريبًا 33\.33/);
  // Weekly / 30-day rates round and say when they did.
  assert.deepEqual(r.rates.perWeek.planTotal, {piasters: 23333, exact: false});
  assert.deepEqual(r.rates.per30Days.planTotal, {piasters: 100000, exact: true});
  const even = budgetScenarios(fixture);
  assert.deepEqual(even.rates.perWeek.planTotal, {piasters: 55300, exact: true});
  assert.match(even.labels.schedule.en, /79\.00 EGP every day over 2 days/);
});

test('headroom: max cut floors, increase needed ceils, zero stays null', () => {
  // Remaining 200 of a 300 budget: share rounds to 66.67%, but the largest
  // cut that still covers is 66.66% (floor), never the rounded figure.
  const within = budgetScenarios({totalPiasters: 100, budgetPiasters: 300});
  assert.equal(within.headroom.remainingBasisPoints, 6667);
  assert.equal(within.headroom.remainingBasisPointsExact, false);
  assert.equal(within.headroom.maxCutBasisPoints, 6666);
  assert.equal(within.headroom.maxCutExact, false);
  assert.equal(within.headroom.increaseNeededBasisPoints, 0);
  assert.equal(within.headroom.budgetBasisPointsOfPlanTotal, 30000);
  assert.match(within.headroom.labels.en,
    /could fall by up to approx\. 66\.66% and still cover the fictional plan total/);
  assert.match(within.headroom.labels.ar, /الافتراضي/);

  // Gap 5000 on a 15000 budget is 33.333...%: the increase that truly
  // reaches the total is 33.34% (ceiling), not the rounded 33.33%.
  const over = budgetScenarios({totalPiasters: 20000, budgetPiasters: 15000});
  assert.equal(over.headroom.increaseNeededBasisPoints, 3334);
  assert.equal(over.headroom.increaseNeededExact, false);
  assert.equal(over.headroom.maxCutBasisPoints, 0);
  assert.equal(over.headroom.gapBasisPointsOfPlanTotal, 2500);
  assert.equal(over.headroom.gapBasisPointsExact, true);
  assert.match(over.headroom.labels.en,
    /must rise by at least approx\. 33\.34% to cover the fictional plan total/);
  const overExact = budgetScenarios({totalPiasters: 15800, budgetPiasters: 10000});
  assert.equal(overExact.headroom.increaseNeededBasisPoints, 5800);
  assert.equal(overExact.headroom.increaseNeededExact, true);
  assert.match(overExact.headroom.labels.en, /at least 58\.00%/);

  // Zero budget: no percentage reaches the total; nulls, never Infinity.
  const broke = budgetScenarios({totalPiasters: 15800, budgetPiasters: 0});
  assert.equal(broke.headroom.increaseNeededBasisPoints, null);
  assert.equal(broke.headroom.increaseNeededExact, null);
  assert.equal(broke.headroom.remainingBasisPoints, null);
  assert.equal(broke.headroom.maxCutBasisPoints, null);
  assert.equal(broke.headroom.gapBasisPointsOfPlanTotal, 10000);
  assert.match(broke.headroom.labels.en,
    /No percentage of a zero budget covers the fictional plan total/);
  assert.ok(!JSON.stringify(broke).includes('Infinity'));

  // Zero total and zero budget: nothing needed, shares of zero are null.
  const zero = budgetScenarios({totalPiasters: 0, budgetPiasters: 0});
  assert.equal(zero.headroom.budgetBasisPointsOfPlanTotal, null);
  assert.equal(zero.headroom.gapBasisPointsOfPlanTotal, null);
  assert.equal(zero.headroom.increaseNeededBasisPoints, 0);
  assert.match(zero.headroom.labels.en, /Fictional plan total is zero/);
});

test('savings target met: surplus, max spend and required budget are exact', () => {
  const r = budgetScenarios({...fixture, savingsTargetPiasters: 2000});
  const s = r.savingsTarget;
  assert.equal(s.status, 'target_met');
  assert.equal(s.met, true);
  assert.equal(s.remainingPiasters, 2200);
  assert.equal(s.shortfallPiasters, 0);
  assert.equal(s.surplusPiasters, 200);
  assert.equal(s.feasibleWithinBudget, true);
  assert.equal(s.maxSpendPiasters, 16000);
  assert.equal(s.requiredBudgetPiasters, 17800);
  assert.equal(s.additionalBudgetNeededPiasters, 0);
  assert.deepEqual(s.targetPerDay, {piasters: 1000, exact: true});
  assert.deepEqual(s.shortfallPerDay, {piasters: 0, exact: true});
  // 2000/18000 = 11.111...% -> 1111 basis points, flagged not exact.
  assert.equal(s.targetBasisPointsOfBudget, 1111);
  assert.equal(s.targetBasisPointsExact, false);
  assert.match(s.labels.en, /Savings target met: fictional plan total leaves 22\.00 EGP/);
  assert.match(s.labels.ar, /هدف التوفير اتحقق: إجمالي الخطة الافتراضي/);
  assert.deepEqual(r.labels.savingsTarget, s.labels);
});

test('savings target missed, infeasible, and zero-target-over-budget', () => {
  const short = budgetScenarios({...fixture, savingsTargetPiasters: 3000});
  assert.equal(short.savingsTarget.status, 'target_short');
  assert.equal(short.savingsTarget.shortfallPiasters, 800);
  assert.equal(short.savingsTarget.requiredBudgetPiasters, 18800);
  assert.equal(short.savingsTarget.additionalBudgetNeededPiasters, 800);
  assert.deepEqual(short.savingsTarget.shortfallPerDay,
    {piasters: 400, exact: true});
  assert.match(short.savingsTarget.labels.en,
    /short by 8\.00 EGP; a budget of 188\.00 EGP would cover both/);

  // Target larger than the whole budget: impossible even at zero spend.
  const infeasible = budgetScenarios(
    {totalPiasters: 100, budgetPiasters: 500, savingsTargetPiasters: 600});
  assert.equal(infeasible.savingsTarget.feasibleWithinBudget, false);
  assert.equal(infeasible.savingsTarget.maxSpendPiasters, -100);
  assert.equal(infeasible.savingsTarget.shortfallPiasters, 200);
  assert.equal(infeasible.savingsTarget.requiredBudgetPiasters, 700);

  // Over budget, even a zero target is missed by exactly the gap.
  const over = budgetScenarios(
    {totalPiasters: 15800, budgetPiasters: 10000, savingsTargetPiasters: 0});
  assert.equal(over.savingsTarget.met, false);
  assert.equal(over.savingsTarget.shortfallPiasters, 5800);
  assert.equal(over.savingsTarget.additionalBudgetNeededPiasters, 5800);

  // No target supplied: null everywhere, never an invented default.
  const none = budgetScenarios(fixture);
  assert.equal(none.savingsTarget, null);
  assert.equal(none.labels.savingsTarget, null);
  assert.ok(none.scenarios.every((x) => x.meetsSavingsTarget === null
    && x.savingsShortfallPiasters === null));
  assert.ok(none.tiers.every((x) => x.meetsSavingsTarget === null));
});

test('scenarios and tiers carry savings verdicts and current-budget flags', () => {
  const r = budgetScenarios({...fixture, savingsTargetPiasters: 2000,
    deltasPercent: [-20, 0, 10]});
  assert.deepEqual(r.scenarios.map((x) => x.meetsSavingsTarget),
    [false, true, true]);
  assert.deepEqual(r.scenarios.map((x) => x.savingsShortfallPiasters),
    [3400, 0, 0]);
  assert.deepEqual(r.scenarios.map((x) => x.isCurrentBudget),
    [false, true, false]);
  assert.deepEqual(r.scenarios.map((x) => x.coversPlan), [false, true, true]);
  assert.deepEqual(r.scenarios.map((x) => x.differenceFromCurrentPiasters),
    [-3600, 0, 1800]);
  assert.deepEqual(r.scenarios[0].gapPerDay, {piasters: 700, exact: true});
  assert.deepEqual(r.scenarios[2].remainingPerDay, {piasters: 2000, exact: true});
  // Derived tiers: below-minimum and minimum miss a 20.00 EGP target.
  assert.deepEqual(r.tiers.map((x) => x.meetsSavingsTarget),
    [false, false, false]);
  assert.deepEqual(r.tiers.map((x) => x.savingsShortfallPiasters),
    [3580, 2000, 420]);
  assert.ok(r.tiers.every((x) => x.isCurrentBudget === false));
  const tierIsCurrent = budgetScenarios(
    {...fixture, tiersPiasters: [18000]});
  assert.equal(tierIsCurrent.tiers[0].isCurrentBudget, true);
  assert.equal(tierIsCurrent.tiers[0].differencePiasters, 2200);
});
