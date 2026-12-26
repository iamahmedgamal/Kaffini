// Pure budget-scenario helper for one already-priced plan.
//
// It never reprices a plan and never invents a price: it only compares the
// exact fictional checkout total it is given against the user's budget,
// hypothetical +/- percent budgets, and budget tiers, and derives a per-day
// allowance. Every returned label that mentions the plan total calls it
// fictional in Arabic and English, and the disclaimer travels in the result
// so a coordinator cannot render these numbers without it being at hand.
//
// Money is integer piasters throughout (1 EGP = 100 piasters), matching
// src/engine.mjs. Presentational divisions (per day, percent budgets) round
// to the nearest piaster, halves up, and carry an `exact` flag so the UI can
// label them approximate instead of implying exact piasters. The plan total
// and the user's budget themselves never change.
//
// Invalid input throws a TypeError whose message and .code are the same
// stable machine-readable code, matching the engine's rejection contract.
// Top-level helper names are bs-prefixed because scripts/build-demo.mjs
// concatenates modules into one scope for the standalone demo.

export const BUDGET_SCENARIO_ERRORS = Object.freeze([
  'invalid_budget_scenario_input',
  'invalid_plan_total',
  'invalid_budget',
  'invalid_days',
  'invalid_people',
  'invalid_budget_delta',
  'invalid_budget_tier',
]);

const bsMaxPiasters = 100_000_000; // same money cap as the engine
const bsMaxScenarios = 12;
const bsMaxTiers = 12;

const bsFail = (code) => {
  const error = new TypeError(code);
  error.code = code;
  throw error;
};
const bsIsRecord = (value) =>
  value !== null && typeof value === 'object' && !Array.isArray(value);
const bsMoney = (piasters) => (piasters / 100).toFixed(2);
const bsSplit = (piasters, divisor) => ({
  piasters: Math.round(piasters / divisor),
  exact: piasters % divisor === 0,
});
const bsStatus = (totalPiasters, budgetPiasters) =>
  budgetPiasters > totalPiasters
    ? 'within_budget'
    : budgetPiasters < totalPiasters
      ? 'over_budget'
      : 'exact_budget';
const bsCeilDiv = (numerator, denominator) =>
  Math.floor((numerator + denominator - 1) / denominator);

function bsCheckedPiasters(value, code) {
  if (!Number.isSafeInteger(value) || value < 0 || value > bsMaxPiasters) {
    bsFail(code);
  }
  return value;
}

function bsCheckedCount(value, code, min, max) {
  if (!Number.isSafeInteger(value) || value < min || value > max) bsFail(code);
  return value;
}

// Arabic day counts: 1 يوم, 2 يومين, 3-10 أيام, otherwise يومًا.
function bsDaysAr(days) {
  if (days === 1) return 'يوم واحد';
  if (days === 2) return 'يومين';
  if (days >= 3 && days <= 10) return days + ' أيام';
  return days + ' يومًا';
}
const bsDaysEn = (days) => days + (days === 1 ? ' day' : ' days');

function bsOutcomeAr(status, remainingPiasters, gapPiasters) {
  if (status === 'within_budget') return 'يتبقى ' + bsMoney(remainingPiasters) + ' ج.م';
  if (status === 'exact_budget') return 'مش هيتبقى حاجة';
  return 'ناقص ' + bsMoney(gapPiasters) + ' ج.م';
}
function bsOutcomeEn(status, remainingPiasters, gapPiasters) {
  if (status === 'within_budget') return bsMoney(remainingPiasters) + ' EGP left';
  if (status === 'exact_budget') return 'nothing left';
  return 'short by ' + bsMoney(gapPiasters) + ' EGP';
}
function bsCoverageAr(status, remainingPiasters, gapPiasters) {
  const outcome = bsOutcomeAr(status, remainingPiasters, gapPiasters);
  if (status === 'within_budget') return 'تغطي إجمالي الخطة الافتراضي، و' + outcome;
  if (status === 'exact_budget') {
    return 'تغطي إجمالي الخطة الافتراضي بالضبط، و' + outcome;
  }
  return 'مش كفاية لإجمالي الخطة الافتراضي، ' + outcome;
}
function bsCoverageEn(status, remainingPiasters, gapPiasters) {
  const outcome = bsOutcomeEn(status, remainingPiasters, gapPiasters);
  if (status === 'within_budget') return 'covers the fictional plan total, ' + outcome;
  if (status === 'exact_budget') {
    return 'exactly covers the fictional plan total, ' + outcome;
  }
  return 'does not cover the fictional plan total, ' + outcome;
}

function bsPerDayAr(perDay, days) {
  return (perDay.exact ? '' : 'تقريبًا ') + bsMoney(perDay.piasters)
    + ' ج.م في اليوم على ' + bsDaysAr(days);
}
function bsPerDayEn(perDay, days) {
  return (perDay.exact ? '' : 'approx. ') + bsMoney(perDay.piasters)
    + ' EGP/day over ' + bsDaysEn(days);
}

// One comparison of a candidate budget against the fixed fictional total.
function bsCompare(totalPiasters, budgetPiasters, days) {
  const status = bsStatus(totalPiasters, budgetPiasters);
  const remainingPiasters = Math.max(0, budgetPiasters - totalPiasters);
  const gapPiasters = Math.max(0, totalPiasters - budgetPiasters);
  return {
    budgetPiasters,
    status,
    remainingPiasters,
    gapPiasters,
    differencePiasters: budgetPiasters - totalPiasters,
    budgetPerDay: bsSplit(budgetPiasters, days),
    coverage: {
      ar: bsCoverageAr(status, remainingPiasters, gapPiasters),
      en: bsCoverageEn(status, remainingPiasters, gapPiasters),
    },
    outcome: {
      ar: bsOutcomeAr(status, remainingPiasters, gapPiasters),
      en: bsOutcomeEn(status, remainingPiasters, gapPiasters),
    },
  };
}

export function budgetScenarios(input = {}) {
  if (!bsIsRecord(input)) bsFail('invalid_budget_scenario_input');
  const totalPiasters = bsCheckedPiasters(input.totalPiasters, 'invalid_plan_total');
  const budgetPiasters = bsCheckedPiasters(input.budgetPiasters, 'invalid_budget');
  const days = bsCheckedCount(
    input.days === undefined ? 1 : input.days, 'invalid_days', 1, 366);
  const people = bsCheckedCount(
    input.people === undefined ? 1 : input.people, 'invalid_people', 1, 12);

  const deltasInput = input.deltasPercent === undefined
    ? [-20, -10, 10, 20]
    : input.deltasPercent;
  if (!Array.isArray(deltasInput) || deltasInput.length > bsMaxScenarios) {
    bsFail('invalid_budget_delta');
  }
  for (const delta of deltasInput) {
    // -100% is a zero budget; beyond that a budget would go negative.
    bsCheckedCount(delta, 'invalid_budget_delta', -100, 200);
  }
  // Deterministic order regardless of caller order; duplicates collapse.
  const deltasPercent = [...new Set(deltasInput)].sort((a, b) => a - b);

  let tierBudgets;
  let tiersSource;
  if (input.tiersPiasters === undefined) {
    tiersSource = 'derived';
    // 10% under the fictional minimum, the minimum itself, 10% over it.
    // Ceiling keeps the "over" tier truly over; duplicates (tiny totals)
    // collapse below, preferring the minimum relation.
    tierBudgets = [
      bsCeilDiv(totalPiasters * 9, 10),
      totalPiasters,
      bsCeilDiv(totalPiasters * 11, 10),
    ];
  } else {
    tiersSource = 'provided';
    if (!Array.isArray(input.tiersPiasters)
        || input.tiersPiasters.length > bsMaxTiers) {
      bsFail('invalid_budget_tier');
    }
    tierBudgets = input.tiersPiasters.map(
      (tier) => bsCheckedPiasters(tier, 'invalid_budget_tier'));
  }

  const current = bsCompare(totalPiasters, budgetPiasters, days);
  const planPerDay = bsSplit(totalPiasters, days);

  // Utilization in basis points (10000 = 100.00%) stays integer-exact.
  // A zero budget has no meaningful percentage: null, never Infinity/NaN.
  const utilizationBasisPoints = budgetPiasters > 0
    ? Math.round((totalPiasters * 10_000) / budgetPiasters)
    : null;
  const utilizationExact = budgetPiasters > 0
    ? (totalPiasters * 10_000) % budgetPiasters === 0
    : null;

  const scenarios = deltasPercent.map((deltaPercent) => {
    const numerator = budgetPiasters * (100 + deltaPercent);
    const scenarioBudget = Math.round(numerator / 100);
    const compared = bsCompare(totalPiasters, scenarioBudget, days);
    const deltaAr = deltaPercent === 0
      ? 'من غير تغيير'
      : (deltaPercent > 0 ? '+' : '') + deltaPercent + '٪';
    const deltaEn = deltaPercent === 0
      ? 'no change'
      : (deltaPercent > 0 ? '+' : '') + deltaPercent + '%';
    return {
      deltaPercent,
      budgetPiasters: scenarioBudget,
      // False when the percent of the budget is not a whole piaster and
      // the scenario budget had to round.
      budgetExact: numerator % 100 === 0,
      status: compared.status,
      remainingPiasters: compared.remainingPiasters,
      gapPiasters: compared.gapPiasters,
      differencePiasters: compared.differencePiasters,
      budgetPerDay: compared.budgetPerDay,
      labels: {
        ar: 'سيناريو ميزانية ' + deltaAr + ': ' + bsMoney(scenarioBudget)
          + ' ج.م — ' + compared.coverage.ar
          + ' (' + bsPerDayAr(compared.budgetPerDay, days) + ')',
        en: 'Budget scenario ' + deltaEn + ': ' + bsMoney(scenarioBudget)
          + ' EGP — ' + compared.coverage.en
          + ' (' + bsPerDayEn(compared.budgetPerDay, days) + ')',
      },
    };
  });

  const tierByBudget = new Map();
  for (const tierBudget of tierBudgets) {
    const relation = tierBudget < totalPiasters
      ? 'below_minimum'
      : tierBudget > totalPiasters
        ? 'above_minimum'
        : 'minimum';
    const existing = tierByBudget.get(tierBudget);
    // On a duplicate amount the minimum relation is the honest one.
    if (existing && existing.relation === 'minimum') continue;
    tierByBudget.set(tierBudget, { tierBudget, relation });
  }
  const tiers = [...tierByBudget.values()]
    .sort((a, b) => a.tierBudget - b.tierBudget)
    .map(({ tierBudget, relation }) => {
      const compared = bsCompare(totalPiasters, tierBudget, days);
      const relationAr = relation === 'minimum'
        ? 'الحد الأدنى الافتراضي'
        : relation === 'below_minimum'
          ? 'أقل من الحد الأدنى الافتراضي'
          : 'أعلى من الحد الأدنى الافتراضي';
      const relationEn = relation === 'minimum'
        ? 'fictional minimum'
        : relation === 'below_minimum'
          ? 'below the fictional minimum'
          : 'above the fictional minimum';
      return {
        budgetPiasters: tierBudget,
        source: tiersSource,
        relation,
        status: compared.status,
        remainingPiasters: compared.remainingPiasters,
        gapPiasters: compared.gapPiasters,
        differenceFromCurrentPiasters: tierBudget - budgetPiasters,
        budgetPerDay: compared.budgetPerDay,
        labels: {
          ar: 'مستوى ميزانية ' + bsMoney(tierBudget) + ' ج.م (' + relationAr
            + ') — ' + compared.coverage.ar
            + ' (' + bsPerDayAr(compared.budgetPerDay, days) + ')',
          en: 'Budget tier ' + bsMoney(tierBudget) + ' EGP (' + relationEn
            + ') — ' + compared.coverage.en
            + ' (' + bsPerDayEn(compared.budgetPerDay, days) + ')',
        },
      };
    });

  const statusLabels = {
    within_budget: {
      ar: 'إجمالي الخطة الافتراضي داخل الميزانية',
      en: 'Fictional plan total is within budget',
    },
    exact_budget: {
      ar: 'إجمالي الخطة الافتراضي قد الميزانية بالضبط',
      en: 'Fictional plan total exactly equals the budget',
    },
    over_budget: {
      ar: 'إجمالي الخطة الافتراضي أعلى من الميزانية',
      en: 'Fictional plan total is over budget',
    },
  };

  return {
    syntheticOnly: true,
    fictionalPrices: true,
    totalPiasters,
    budgetPiasters,
    days,
    people,
    status: current.status,
    remainingPiasters: current.remainingPiasters,
    gapPiasters: current.gapPiasters,
    differencePiasters: current.differencePiasters,
    // The smallest budget that covers this exact fictional plan.
    minimumBudgetPiasters: totalPiasters,
    utilizationBasisPoints,
    utilizationExact,
    perDay: {
      planTotal: planPerDay,
      budget: current.budgetPerDay,
      remaining: bsSplit(current.remainingPiasters, days),
      gap: bsSplit(current.gapPiasters, days),
      planTotalPerPerson: bsSplit(totalPiasters, days * people),
      budgetPerPerson: bsSplit(budgetPiasters, days * people),
    },
    scenarios,
    tiers,
    labels: {
      disclaimer: {
        ar: 'كل الأسعار والمبالغ افتراضية من تجربة داخلية — مش أسعار سوق حقيقية.',
        en: 'All prices and amounts are fictional, from an internal lab — not real market prices.',
      },
      status: statusLabels[current.status],
      summary: {
        ar: 'إجمالي الخطة الافتراضي ' + bsMoney(totalPiasters)
          + ' ج.م من ميزانية ' + bsMoney(budgetPiasters) + ' ج.م؛ '
          + current.outcome.ar
          + '. بدل الميزانية ' + bsPerDayAr(current.budgetPerDay, days) + '.',
        en: 'Fictional plan total ' + bsMoney(totalPiasters)
          + ' EGP against a ' + bsMoney(budgetPiasters) + ' EGP budget; '
          + current.outcome.en
          + '. Budget allowance ' + bsPerDayEn(current.budgetPerDay, days) + '.',
      },
    },
  };
}
