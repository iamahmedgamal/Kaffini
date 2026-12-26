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
