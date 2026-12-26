// Pure budget-scenario helper for one already-priced plan.
//
// It never reprices a plan and never invents a price: it only compares the
// exact fictional checkout total it is given against the user's budget,
// hypothetical +/- percent budgets, and budget tiers, and derives a per-day
// allowance. It also reports the edge budgets around the fictional minimum
// (zero, one piaster under, exact, one piaster over), headroom percentages
// (including the smallest whole-percent scenario that covers, since scenario
// deltas are whole percents), whole-period per-person splits, optional
// per-meal splits when the caller supplies `meals`, and how many full days
// the budget covers at the plan's average daily rate,
// an exact-sum daily allocation of the total and the budget, and — when the
// caller supplies savingsTargetPiasters — whether the plan still leaves that
// much unspent. It also summarises the candidate budgets (cheapest covering,
// closest short), the single adjustment that lands exactly on the total,
// and what is left after the full covered days. Every returned label that
// mentions the plan total calls it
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
  'invalid_savings_target',
  'invalid_meals',
]);

const bsMaxPiasters = 100_000_000; // same money cap as the engine
const bsMaxScenarios = 12;
const bsMaxTiers = 12;
const bsMaxMeals = 10_000;

const bsFail = (code) => {
  const error = new TypeError(code);
  error.code = code;
  throw error;
};
const bsIsRecord = (value) =>
  value !== null && typeof value === 'object' && !Array.isArray(value);
// Integer-exact EGP formatting: no float division, so cents stay exact
// for derived amounts above the input cap (scenario/required budgets)
// and negatives keep their sign.
const bsMoney = (piasters) => {
  const sign = piasters < 0 ? '-' : '';
  const abs = Math.abs(piasters);
  const cents = abs % 100;
  return sign + (abs - cents) / 100 + '.' + String(cents).padStart(2, '0');
};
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

// Exact-sum allocation: shares differ by at most one piaster and always add
// back up to the amount being split, so a daily schedule never drifts from
// the exact total the way a rounded per-day figure can. The first
// `remainderParts` shares carry the extra piaster. (total - remainder) is
// exactly divisible, so the base share is integer-exact at any magnitude.
function bsAllocate(piasters, parts) {
  const remainderParts = piasters % parts;
  const basePiasters = (piasters - remainderParts) / parts;
  return {
    basePiasters,
    remainderParts,
    sharesPiasters: Array.from({length: parts},
      (_, index) => basePiasters + (index < remainderParts ? 1 : 0)),
  };
}

// Presentational rate over a longer span (a week, 30 days) derived from the
// plan length; rounded like bsSplit and flagged when it rounded.
const bsRate = (piasters, spanDays, days) => ({
  piasters: Math.round((piasters * spanDays) / days),
  exact: (piasters * spanDays) % days === 0,
});

// A share of a denominator in basis points (10000 = 100.00%), integer-exact
// with an `exact` flag; a zero denominator has no meaningful percentage, so
// both fields are null rather than Infinity/NaN or an invented 0%.
function bsBasisPoints(numeratorPiasters, denominatorPiasters) {
  if (denominatorPiasters === 0) return {basisPoints: null, exact: null};
  const scaled = numeratorPiasters * 10_000;
  return {
    basisPoints: Math.round(scaled / denominatorPiasters),
    exact: scaled % denominatorPiasters === 0,
  };
}

// Plan total as a share of one candidate budget, in basis points; a zero
// budget has no meaningful percentage (nulls, never Infinity/NaN).
function bsUtilization(totalPiasters, budgetPiasters) {
  if (budgetPiasters === 0) return {basisPoints: null, exact: null};
  const scaled = totalPiasters * 10_000;
  return {
    basisPoints: Math.round(scaled / budgetPiasters),
    exact: scaled % budgetPiasters === 0,
  };
}

// Savings-target verdict for one candidate budget. The signed difference is
// what truly remains, so an over-budget plan misses even a zero target by
// exactly its gap instead of falsely "meeting" it with 0 left.
function bsSavingsVerdict(differencePiasters, targetPiasters) {
  if (targetPiasters === null) {
    return {
      meetsSavingsTarget: null,
      savingsShortfallPiasters: null,
      savingsSurplusPiasters: null,
    };
  }
  return {
    meetsSavingsTarget: differencePiasters >= targetPiasters,
    savingsShortfallPiasters: Math.max(0, targetPiasters - differencePiasters),
    savingsSurplusPiasters: Math.max(0, differencePiasters - targetPiasters),
  };
}

function bsCheckedPiasters(value, code) {
  if (!Number.isSafeInteger(value) || value < 0 || value > bsMaxPiasters) {
    bsFail(code);
  }
  return value + 0; // normalise -0 so results never carry a signed zero
}

function bsCheckedCount(value, code, min, max) {
  if (!Number.isSafeInteger(value) || value < min || value > max) bsFail(code);
  return value + 0; // normalise -0 (a -0% delta is a plain 0% delta)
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
    remainingPerDay: bsSplit(remainingPiasters, days),
    gapPerDay: bsSplit(gapPiasters, days),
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

// Per-meal splits for one candidate budget, or null when the caller did
// not supply a meal count (never an invented one).
function bsCandidatePerMeal(compared, meals) {
  if (meals === null) return null;
  return {
    budget: bsSplit(compared.budgetPiasters, meals),
    remaining: bsSplit(compared.remainingPiasters, meals),
    gap: bsSplit(compared.gapPiasters, meals),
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
  // Optional: requested meal slots, for per-meal splits. Absent means no
  // per-meal figures (null), never an invented meal count.
  const meals = input.meals === undefined
    ? null
    : bsCheckedCount(input.meals, 'invalid_meals', 1, bsMaxMeals);
  // Optional: how much of the budget the user wants left unspent after the
  // fictional plan. Absent means no target is analysed (null in the result),
  // never an invented default; an explicit null is invalid like days: null.
  const savingsTargetPiasters = input.savingsTargetPiasters === undefined
    ? null
    : bsCheckedPiasters(input.savingsTargetPiasters, 'invalid_savings_target');

  const deltasInput = input.deltasPercent === undefined
    ? [-20, -10, 10, 20]
    : input.deltasPercent;
  if (!Array.isArray(deltasInput) || deltasInput.length > bsMaxScenarios) {
    bsFail('invalid_budget_delta');
  }
  for (let index = 0; index < deltasInput.length; index += 1) {
    // -100% is a zero budget; beyond that a budget would go negative.
    // Indexed access, so a sparse-array hole fails instead of slipping by.
    bsCheckedCount(deltasInput[index], 'invalid_budget_delta', -100, 200);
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
    // Indexed access, not .map: map skips sparse-array holes, and a hole
    // used to flow through as an undefined budget producing NaN tiers.
    tierBudgets = Array.from({length: input.tiersPiasters.length},
      (_, index) => bsCheckedPiasters(
        input.tiersPiasters[index], 'invalid_budget_tier'));
  }

  const current = bsCompare(totalPiasters, budgetPiasters, days);
  const planPerDay = bsSplit(totalPiasters, days);
  const planPerPersonPerDay = bsSplit(totalPiasters, days * people);

  // Utilization in basis points (10000 = 100.00%) stays integer-exact.
  // A zero budget has no meaningful percentage: null, never Infinity/NaN.
  const utilization = bsUtilization(totalPiasters, budgetPiasters);
  const utilizationBasisPoints = utilization.basisPoints;
  const utilizationExact = utilization.exact;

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
      coversPlan: compared.status !== 'over_budget',
      isCurrentBudget: scenarioBudget === budgetPiasters,
      remainingPiasters: compared.remainingPiasters,
      gapPiasters: compared.gapPiasters,
      differencePiasters: compared.differencePiasters,
      differenceFromCurrentPiasters: scenarioBudget - budgetPiasters,
      utilizationBasisPoints:
        bsUtilization(totalPiasters, scenarioBudget).basisPoints,
      utilizationExact: bsUtilization(totalPiasters, scenarioBudget).exact,
      budgetPerDay: compared.budgetPerDay,
      remainingPerDay: compared.remainingPerDay,
      gapPerDay: compared.gapPerDay,
      perMeal: bsCandidatePerMeal(compared, meals),
      ...bsSavingsVerdict(compared.differencePiasters, savingsTargetPiasters),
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
        coversPlan: compared.status !== 'over_budget',
        isCurrentBudget: tierBudget === budgetPiasters,
        remainingPiasters: compared.remainingPiasters,
        gapPiasters: compared.gapPiasters,
        differencePiasters: compared.differencePiasters,
        differenceFromCurrentPiasters: tierBudget - budgetPiasters,
        utilizationBasisPoints:
          bsUtilization(totalPiasters, tierBudget).basisPoints,
        utilizationExact: bsUtilization(totalPiasters, tierBudget).exact,
        budgetPerDay: compared.budgetPerDay,
        remainingPerDay: compared.remainingPerDay,
        gapPerDay: compared.gapPerDay,
        perMeal: bsCandidatePerMeal(compared, meals),
        ...bsSavingsVerdict(compared.differencePiasters, savingsTargetPiasters),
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

  // Headroom percentages. The increase needed rounds up (ceiling basis
  // points) so applying it truly reaches the fictional total; the maximum
  // cut rounds down so applying it never drops below the total. A percent
  // of a zero budget reaches nothing, so that case is null, not Infinity.
  const bsPercent = (basisPoints) => (basisPoints / 100).toFixed(2);
  const remainingShare = bsBasisPoints(current.remainingPiasters, budgetPiasters);
  const gapShare = bsBasisPoints(current.gapPiasters, totalPiasters);
  const budgetShare = bsBasisPoints(budgetPiasters, totalPiasters);
  const increaseNeededBasisPoints = current.status !== 'over_budget'
    ? 0
    : budgetPiasters > 0
      ? bsCeilDiv(current.gapPiasters * 10_000, budgetPiasters)
      : null;
  const increaseNeededExact = current.status !== 'over_budget'
    ? true
    : budgetPiasters > 0
      ? (current.gapPiasters * 10_000) % budgetPiasters === 0
      : null;
  const maxCutBasisPoints = budgetPiasters > 0
    ? Math.floor((current.remainingPiasters * 10_000) / budgetPiasters)
    : null;
  const maxCutExact = budgetPiasters > 0
    ? (current.remainingPiasters * 10_000) % budgetPiasters === 0
    : null;
  // Whole-percent break-even, matching the scenario engine exactly:
  // scenario budgets round to the nearest piaster (halves up), so a delta
  // p covers iff budget*(100+p) >= 100*total - 50. This is the smallest
  // integer rise / largest integer cut whose *scenario* still covers;
  // the basis-point figures above remain the exact-arithmetic version.
  // A zero budget cannot be scaled to cover a priced plan: null.
  const bsCoveringDeltaFloor = budgetPiasters > 0
    ? Math.ceil((totalPiasters * 100 - 50) / budgetPiasters) - 100
    : null;
  const increaseNeededPercent = current.status !== 'over_budget'
    ? 0
    : bsCoveringDeltaFloor;
  const maxCutPercent = budgetPiasters > 0
    ? Math.max(0, Math.min(100, -bsCoveringDeltaFloor))
    : null;
  let headroomLabels;
  if (current.status === 'over_budget' && budgetPiasters === 0) {
    headroomLabels = {
      ar: 'أي نسبة من ميزانية صفر مش هتغطي إجمالي الخطة الافتراضي؛ '
        + 'المطلوب ' + bsMoney(totalPiasters) + ' ج.م كاملة',
      en: 'No percentage of a zero budget covers the fictional plan total; '
        + 'the full ' + bsMoney(totalPiasters) + ' EGP is needed',
    };
  } else if (current.status === 'over_budget') {
    headroomLabels = {
      ar: 'الميزانية محتاجة تزيد على الأقل '
        + (increaseNeededExact ? '' : 'تقريبًا ')
        + bsPercent(increaseNeededBasisPoints)
        + '٪ عشان تغطي إجمالي الخطة الافتراضي'
        + '؛ وأصغر سيناريو ميزانية بنسبة صحيحة يغطي هو +'
        + increaseNeededPercent + '٪'
        + (increaseNeededPercent <= 200 ? '' : ' (بره نطاق سيناريوهات +200٪)'),
      en: 'Budget must rise by at least '
        + (increaseNeededExact ? '' : 'approx. ')
        + bsPercent(increaseNeededBasisPoints)
        + '% to cover the fictional plan total'
        + '; the smallest whole-percent budget scenario that covers is +'
        + increaseNeededPercent + '%'
        + (increaseNeededPercent <= 200
          ? '' : ' (beyond the +200% scenario range)'),
    };
  } else if (budgetPiasters === 0) {
    headroomLabels = {
      ar: 'إجمالي الخطة الافتراضي صفر؛ مش محتاج ميزانية',
      en: 'Fictional plan total is zero; no budget is needed',
    };
  } else {
    headroomLabels = {
      ar: 'الميزانية ممكن تقل لحد '
        + (maxCutExact ? '' : 'تقريبًا ')
        + bsPercent(maxCutBasisPoints)
        + '٪ ولسه تغطي إجمالي الخطة الافتراضي'
        + '؛ وأكبر سيناريو خفض بنسبة صحيحة يفضل مغطي هو '
        + (maxCutPercent === 0 ? '0٪' : '-' + maxCutPercent + '٪'),
      en: 'Budget could fall by up to '
        + (maxCutExact ? '' : 'approx. ')
        + bsPercent(maxCutBasisPoints)
        + '% and still cover the fictional plan total'
        + '; the largest whole-percent cut scenario that still covers is '
        + (maxCutPercent === 0 ? '0%' : '-' + maxCutPercent + '%'),
    };
  }
  const headroom = {
    remainingBasisPoints: remainingShare.basisPoints,
    remainingBasisPointsExact: remainingShare.exact,
    gapBasisPointsOfPlanTotal: gapShare.basisPoints,
    gapBasisPointsExact: gapShare.exact,
    budgetBasisPointsOfPlanTotal: budgetShare.basisPoints,
    budgetBasisPointsExact: budgetShare.exact,
    increaseNeededBasisPoints,
    increaseNeededExact,
    maxCutBasisPoints,
    maxCutExact,
    increaseNeededPercent,
    // Scenario deltas are capped at +200%; a larger break-even rise is
    // reported honestly instead of pretending a scenario can show it.
    increaseNeededPercentWithinDeltaRange: increaseNeededPercent === null
      ? null : increaseNeededPercent <= 200,
    maxCutPercent,
    labels: headroomLabels,
  };

  // Edge budgets around the fictional minimum: the exact boundary where
  // coverage flips. One piaster under always falls short by one piaster;
  // there is no "under" a zero total, so that edge is null, never negative.
  const bsEdge = (edgeBudgetPiasters, descriptorAr, descriptorEn) => {
    const compared = bsCompare(totalPiasters, edgeBudgetPiasters, days);
    return {
      budgetPiasters: edgeBudgetPiasters,
      status: compared.status,
      coversPlan: compared.status !== 'over_budget',
      remainingPiasters: compared.remainingPiasters,
      gapPiasters: compared.gapPiasters,
      differencePiasters: compared.differencePiasters,
      utilizationBasisPoints:
        bsUtilization(totalPiasters, edgeBudgetPiasters).basisPoints,
      utilizationExact:
        bsUtilization(totalPiasters, edgeBudgetPiasters).exact,
      budgetPerDay: compared.budgetPerDay,
      remainingPerDay: compared.remainingPerDay,
      gapPerDay: compared.gapPerDay,
      perMeal: bsCandidatePerMeal(compared, meals),
      ...bsSavingsVerdict(compared.differencePiasters, savingsTargetPiasters),
      labels: {
        ar: 'ميزانية حدّية ' + bsMoney(edgeBudgetPiasters) + ' ج.م ('
          + descriptorAr + ') — ' + compared.coverage.ar
          + ' (' + bsPerDayAr(compared.budgetPerDay, days) + ')',
        en: 'Edge budget ' + bsMoney(edgeBudgetPiasters) + ' EGP ('
          + descriptorEn + ') — ' + compared.coverage.en
          + ' (' + bsPerDayEn(compared.budgetPerDay, days) + ')',
      },
    };
  };
  const edges = {
    zeroBudget: bsEdge(0, 'ميزانية صفر', 'zero budget'),
    justUnderMinimum: totalPiasters > 0
      ? bsEdge(totalPiasters - 1,
        'أقل من الحد الأدنى الافتراضي بقرش واحد',
        'one piaster under the fictional minimum')
      : null,
    minimum: bsEdge(totalPiasters, 'الحد الأدنى الافتراضي', 'fictional minimum'),
    justOverMinimum: bsEdge(totalPiasters + 1,
      'أعلى من الحد الأدنى الافتراضي بقرش واحد',
      'one piaster over the fictional minimum'),
  };

  // Savings target: the plan must cover itself and still leave the target
  // unspent. requiredBudgetPiasters is the smallest budget doing both;
  // maxSpendPiasters goes negative when the target alone exceeds the
  // budget, signalling impossibility even at zero spend.
  let savingsTarget = null;
  if (savingsTargetPiasters !== null) {
    const verdict = bsSavingsVerdict(
      current.differencePiasters, savingsTargetPiasters);
    const shortfallPiasters = verdict.savingsShortfallPiasters;
    const surplusPiasters = Math.max(
      0, current.differencePiasters - savingsTargetPiasters);
    const targetShare = bsBasisPoints(savingsTargetPiasters, budgetPiasters);
    savingsTarget = {
      targetPiasters: savingsTargetPiasters,
      status: verdict.meetsSavingsTarget ? 'target_met' : 'target_short',
      met: verdict.meetsSavingsTarget,
      remainingPiasters: current.remainingPiasters,
      differencePiasters: current.differencePiasters,
      shortfallPiasters,
      surplusPiasters,
      feasibleWithinBudget: savingsTargetPiasters <= budgetPiasters,
      maxSpendPiasters: budgetPiasters - savingsTargetPiasters,
      requiredBudgetPiasters: totalPiasters + savingsTargetPiasters,
      additionalBudgetNeededPiasters: shortfallPiasters,
      targetPerDay: bsSplit(savingsTargetPiasters, days),
      shortfallPerDay: bsSplit(shortfallPiasters, days),
      targetBasisPointsOfBudget: targetShare.basisPoints,
      targetBasisPointsExact: targetShare.exact,
      labels: verdict.meetsSavingsTarget
        ? {
          ar: 'هدف التوفير اتحقق: إجمالي الخطة الافتراضي سايب '
            + bsMoney(current.remainingPiasters) + ' ج.م، والهدف '
            + bsMoney(savingsTargetPiasters) + ' ج.م (زيادة '
            + bsMoney(surplusPiasters) + ' ج.م)',
          en: 'Savings target met: fictional plan total leaves '
            + bsMoney(current.remainingPiasters) + ' EGP against a '
            + bsMoney(savingsTargetPiasters) + ' EGP target ('
            + bsMoney(surplusPiasters) + ' EGP beyond it)',
        }
        : {
          ar: 'هدف التوفير ما اتحققش: إجمالي الخطة الافتراضي سايب '
            + bsMoney(current.remainingPiasters) + ' ج.م والهدف '
            + bsMoney(savingsTargetPiasters) + ' ج.م، ناقص '
            + bsMoney(shortfallPiasters) + ' ج.م؛ ميزانية '
            + bsMoney(totalPiasters + savingsTargetPiasters)
            + ' ج.م تغطي الاتنين',
          en: 'Savings target missed: fictional plan total leaves '
            + bsMoney(current.remainingPiasters) + ' EGP against a '
            + bsMoney(savingsTargetPiasters) + ' EGP target, short by '
            + bsMoney(shortfallPiasters) + ' EGP; a budget of '
            + bsMoney(totalPiasters + savingsTargetPiasters)
            + ' EGP would cover both',
        },
    };
  }

  const planSchedule = bsAllocate(totalPiasters, days);
  const scheduleLabels = planSchedule.remainderParts === 0
    ? {
      ar: 'الجدول اليومي بيقسم إجمالي الخطة الافتراضي بالضبط: '
        + bsMoney(planSchedule.basePiasters) + ' ج.م كل يوم على '
        + bsDaysAr(days),
      en: 'Daily schedule splits the fictional plan total exactly: '
        + bsMoney(planSchedule.basePiasters) + ' EGP every day over '
        + bsDaysEn(days),
    }
    : {
      ar: 'الجدول اليومي بيقسم إجمالي الخطة الافتراضي بالضبط: '
        + bsMoney(planSchedule.basePiasters + 1) + ' ج.م في أول '
        + bsDaysAr(planSchedule.remainderParts) + ' و'
        + bsMoney(planSchedule.basePiasters) + ' ج.م في الباقي',
      en: 'Daily schedule splits the fictional plan total exactly: '
        + bsMoney(planSchedule.basePiasters + 1) + ' EGP on the first '
        + planSchedule.remainderParts
        + (planSchedule.remainderParts === 1 ? ' day' : ' days')
        + ', ' + bsMoney(planSchedule.basePiasters) + ' EGP on the rest',
    };

  // Full days the budget covers at the plan's average daily rate
  // (total/days as an exact rational): floor(budget*days/total). A zero
  // total has no daily rate, so the count is null, never Infinity.
  const coverageDays = totalPiasters === 0
    ? {fullDaysCovered: null, exact: null}
    : {
      fullDaysCovered: Math.floor((budgetPiasters * days) / totalPiasters),
      exact: (budgetPiasters * days) % totalPiasters === 0,
    };
  const coverageDaysLabels = totalPiasters === 0
    ? {
      ar: 'إجمالي الخطة الافتراضي صفر؛ مفيش معدل يومي يتحسب منه أيام تغطية',
      en: 'Fictional plan total is zero; there is no daily rate to count covered days from',
    }
    : {
      ar: 'بمعدل إجمالي الخطة الافتراضي اليومي المتوسط، الميزانية تغطي '
        + coverageDays.fullDaysCovered + ' يوم كامل (الخطة على '
        + bsDaysAr(days) + ')',
      en: "At the fictional plan total's average daily rate, the budget covers "
        + coverageDays.fullDaysCovered + ' full '
        + (coverageDays.fullDaysCovered === 1 ? 'day' : 'days')
        + ' (plan spans ' + bsDaysEn(days) + ')',
    };

  const planPerPerson = bsSplit(totalPiasters, people);
  const planPerMeal = meals === null ? null : bsSplit(totalPiasters, meals);

  // The single adjustment that lands exactly on the fictional total:
  // add the gap when over, or trim the remaining headroom when within.
  // The daily allocation is exact-sum, so following it day by day never
  // drifts a piaster from the amount that closes the difference.
  const adjustmentAmountPiasters = current.status === 'over_budget'
    ? current.gapPiasters : current.remainingPiasters;
  const adjustmentDirection = current.status === 'over_budget'
    ? 'increase_budget'
    : current.status === 'within_budget' ? 'decrease_budget' : 'no_change';
  const adjustmentPerDay = bsSplit(adjustmentAmountPiasters, days);
  const adjustmentLabels = adjustmentDirection === 'increase_budget'
    ? {
      ar: 'محتاج تزود الميزانية ' + bsMoney(adjustmentAmountPiasters)
        + ' ج.م عشان توصل لإجمالي الخطة الافتراضي ('
        + bsPerDayAr(adjustmentPerDay, days) + ')',
      en: 'Add ' + bsMoney(adjustmentAmountPiasters)
        + ' EGP to the budget to reach the fictional plan total ('
        + bsPerDayEn(adjustmentPerDay, days) + ')',
    }
    : adjustmentDirection === 'decrease_budget'
      ? {
        ar: 'الميزانية ممكن تقل ' + bsMoney(adjustmentAmountPiasters)
          + ' ج.م ولسه تغطي إجمالي الخطة الافتراضي بالضبط ('
          + bsPerDayAr(adjustmentPerDay, days) + ')',
        en: 'Budget could drop by ' + bsMoney(adjustmentAmountPiasters)
          + ' EGP and still exactly cover the fictional plan total ('
          + bsPerDayEn(adjustmentPerDay, days) + ')',
      }
      : {
        ar: 'الميزانية قد إجمالي الخطة الافتراضي بالضبط؛ مش محتاجة تعديل',
        en: 'Budget already equals the fictional plan total; no adjustment needed',
      };
  const adjustment = {
    direction: adjustmentDirection,
    amountPiasters: adjustmentAmountPiasters,
    perDay: adjustmentPerDay,
    perPerson: bsSplit(adjustmentAmountPiasters, people),
    perPersonPerDay: bsSplit(adjustmentAmountPiasters, days * people),
    perMeal: meals === null
      ? null : bsSplit(adjustmentAmountPiasters, meals),
    perPersonMeal: meals === null
      ? null : bsSplit(adjustmentAmountPiasters, people * meals),
    dailyAllocation: bsAllocate(adjustmentAmountPiasters, days),
    labels: adjustmentLabels,
  };

  // What remains after the full covered days, and what one more day at
  // the average rate would need. Both are exact rationals over `days`
  // (numerator/days piasters), rounded presentationally and flagged.
  const bsRationalPiasters = (numerator) => ({
    piasters: Math.round(numerator / days),
    exact: numerator % days === 0,
  });
  let coverageDaysDetail;
  if (totalPiasters === 0) {
    coverageDaysDetail = {
      fullDaysCovered: null,
      exact: null,
      daysBeyondPlan: null,
      daysShortOfPlan: null,
      leftoverAfterFullDays: null,
      shortfallForNextDay: null,
      labels: coverageDaysLabels,
    };
  } else {
    const fullDays = coverageDays.fullDaysCovered;
    const leftover = bsRationalPiasters(
      budgetPiasters * days - fullDays * totalPiasters);
    const nextDayShortfall = bsRationalPiasters(
      (fullDays + 1) * totalPiasters - budgetPiasters * days);
    coverageDaysDetail = {
      fullDaysCovered: fullDays,
      exact: coverageDays.exact,
      daysBeyondPlan: Math.max(0, fullDays - days),
      daysShortOfPlan: Math.max(0, days - fullDays),
      leftoverAfterFullDays: leftover,
      shortfallForNextDay: nextDayShortfall,
      labels: {
        ar: 'بعد ' + fullDays + ' يوم كامل بمعدل إجمالي الخطة الافتراضي '
          + 'اليومي المتوسط، يتبقى ' + (leftover.exact ? '' : 'تقريبًا ')
          + bsMoney(leftover.piasters) + ' ج.م؛ واليوم اللي بعده محتاج '
          + (nextDayShortfall.exact ? '' : 'تقريبًا ')
          + bsMoney(nextDayShortfall.piasters) + ' ج.م زيادة',
        en: 'After ' + fullDays + ' full '
          + (fullDays === 1 ? 'day' : 'days')
          + " at the fictional plan total's average daily rate, "
          + (leftover.exact ? '' : 'approx. ')
          + bsMoney(leftover.piasters)
          + ' EGP remains; one more day would need '
          + (nextDayShortfall.exact ? '' : 'approx. ')
          + bsMoney(nextDayShortfall.piasters) + ' EGP more',
      },
    };
  }

  // Decision summary over every candidate the caller asked to see
  // (scenarios + tiers): the cheapest one that covers and the closest
  // one that still falls short. Ties on budget prefer the scenario,
  // whose delta is the actionable knob. Empty candidate lists yield
  // nulls and zero counts, never an invented recommendation.
  const bsCandidate = (kind, entry) => ({
    kind,
    budgetPiasters: entry.budgetPiasters,
    deltaPercent: kind === 'scenario' ? entry.deltaPercent : null,
    relation: kind === 'tier' ? entry.relation : null,
    status: entry.status,
    coversPlan: entry.coversPlan,
    remainingPiasters: entry.remainingPiasters,
    gapPiasters: entry.gapPiasters,
    differenceFromCurrentPiasters: entry.differenceFromCurrentPiasters,
  });
  const candidates = [
    ...scenarios.map((entry) => bsCandidate('scenario', entry)),
    ...tiers.map((entry) => bsCandidate('tier', entry)),
  ];
  const bsKindOrder = (candidate) => (candidate.kind === 'scenario' ? 0 : 1);
  const cheapestCovering = candidates
    .filter((candidate) => candidate.coversPlan)
    .sort((a, b) => a.budgetPiasters - b.budgetPiasters
      || bsKindOrder(a) - bsKindOrder(b))[0] ?? null;
  const closestShort = candidates
    .filter((candidate) => !candidate.coversPlan)
    .sort((a, b) => b.budgetPiasters - a.budgetPiasters
      || bsKindOrder(a) - bsKindOrder(b))[0] ?? null;
  const bsKindAr = (candidate) =>
    (candidate.kind === 'scenario' ? 'سيناريو' : 'مستوى ميزانية');
  const bsKindEn = (candidate) =>
    (candidate.kind === 'scenario' ? 'scenario' : 'budget tier');
  let candidateLabels;
  if (candidates.length === 0) {
    candidateLabels = {
      ar: 'مفيش سيناريوهات أو مستويات ميزانية للمقارنة بإجمالي الخطة الافتراضي',
      en: 'No budget scenarios or tiers to compare against the fictional plan total',
    };
  } else {
    const arParts = [];
    const enParts = [];
    if (cheapestCovering !== null) {
      arParts.push('أرخص مرشح يغطي إجمالي الخطة الافتراضي هو '
        + bsMoney(cheapestCovering.budgetPiasters) + ' ج.م ('
        + bsKindAr(cheapestCovering) + ') ويتبقى '
        + bsMoney(cheapestCovering.remainingPiasters) + ' ج.م');
      enParts.push('Cheapest candidate covering the fictional plan total is '
        + bsMoney(cheapestCovering.budgetPiasters) + ' EGP ('
        + bsKindEn(cheapestCovering) + '), leaving '
        + bsMoney(cheapestCovering.remainingPiasters) + ' EGP');
    } else {
      arParts.push('مفيش مرشح يغطي إجمالي الخطة الافتراضي');
      enParts.push('No candidate covers the fictional plan total');
    }
    if (closestShort !== null) {
      arParts.push('أقرب مرشح مش مغطي ميزانيته '
        + bsMoney(closestShort.budgetPiasters) + ' ج.م ('
        + bsKindAr(closestShort) + ') وناقصه '
        + bsMoney(closestShort.gapPiasters) + ' ج.م');
      enParts.push('closest short candidate is '
        + bsMoney(closestShort.budgetPiasters) + ' EGP ('
        + bsKindEn(closestShort) + '), short by '
        + bsMoney(closestShort.gapPiasters) + ' EGP');
    }
    candidateLabels = {ar: arParts.join('؛ '), en: enParts.join('; ')};
  }
  const candidateSummary = {
    candidateCount: candidates.length,
    coveringCount: candidates.filter((c) => c.coversPlan).length,
    shortCount: candidates.filter((c) => !c.coversPlan).length,
    cheapestCovering,
    closestShort,
    labels: candidateLabels,
  };

  return {
    syntheticOnly: true,
    fictionalPrices: true,
    totalPiasters,
    budgetPiasters,
    days,
    people,
    meals,
    status: current.status,
    coversPlan: current.status !== 'over_budget',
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
      remaining: current.remainingPerDay,
      gap: current.gapPerDay,
      // Legacy names kept; both are per person per day.
      planTotalPerPerson: {...planPerPersonPerDay},
      budgetPerPerson: bsSplit(budgetPiasters, days * people),
      planTotalPerPersonPerDay: planPerPersonPerDay,
      budgetPerPersonPerDay: bsSplit(budgetPiasters, days * people),
      remainingPerPersonPerDay: bsSplit(current.remainingPiasters, days * people),
      gapPerPersonPerDay: bsSplit(current.gapPiasters, days * people),
      // Exact-sum daily allocations: shares always add back up to the
      // fictional total / the budget, unlike the rounded figures above.
      schedule: {
        planTotal: planSchedule,
        budget: bsAllocate(budgetPiasters, days),
      },
    },
    // Longer-span equivalents of the daily rate, for weekly/monthly views.
    rates: {
      perWeek: {
        planTotal: bsRate(totalPiasters, 7, days),
        budget: bsRate(budgetPiasters, 7, days),
      },
      per30Days: {
        planTotal: bsRate(totalPiasters, 30, days),
        budget: bsRate(budgetPiasters, 30, days),
      },
    },
    // Whole-period per-person splits (perDay.planTotalPerPerson is the
    // per-person-per-day figure despite its legacy name).
    perPerson: {
      planTotal: planPerPerson,
      budget: bsSplit(budgetPiasters, people),
      remaining: bsSplit(current.remainingPiasters, people),
      gap: bsSplit(current.gapPiasters, people),
    },
    perMeal: meals === null ? null : {
      planTotal: planPerMeal,
      budget: bsSplit(budgetPiasters, meals),
      remaining: bsSplit(current.remainingPiasters, meals),
      gap: bsSplit(current.gapPiasters, meals),
      planTotalPerPersonMeal: bsSplit(totalPiasters, people * meals),
      budgetPerPersonMeal: bsSplit(budgetPiasters, people * meals),
    },
    coverageDays,
    coverageDaysDetail,
    adjustment,
    candidateSummary,
    headroom,
    edges,
    savingsTarget,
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
      perDay: {
        ar: 'إجمالي الخطة الافتراضي ' + bsPerDayAr(planPerDay, days)
          + '؛ بدل الميزانية ' + bsPerDayAr(current.budgetPerDay, days)
          + '؛ للفرد في اليوم '
          + (planPerPersonPerDay.exact ? '' : 'تقريبًا ')
          + bsMoney(planPerPersonPerDay.piasters) + ' ج.م.',
        en: 'Fictional plan total ' + bsPerDayEn(planPerDay, days)
          + '; budget allowance ' + bsPerDayEn(current.budgetPerDay, days)
          + '; per person per day '
          + (planPerPersonPerDay.exact ? '' : 'approx. ')
          + bsMoney(planPerPersonPerDay.piasters) + ' EGP.',
      },
      schedule: scheduleLabels,
      perPerson: {
        ar: 'إجمالي الخطة الافتراضي للفرد '
          + (planPerPerson.exact ? '' : 'تقريبًا ')
          + bsMoney(planPerPerson.piasters) + ' ج.م على كل الخطة (عدد الأفراد '
          + people + ')',
        en: 'Fictional plan total per person '
          + (planPerPerson.exact ? '' : 'approx. ')
          + bsMoney(planPerPerson.piasters) + ' EGP for the whole plan ('
          + people + (people === 1 ? ' person' : ' people') + ')',
      },
      perMeal: meals === null ? null : {
        ar: 'إجمالي الخطة الافتراضي للوجبة '
          + (planPerMeal.exact ? '' : 'تقريبًا ')
          + bsMoney(planPerMeal.piasters) + ' ج.م (عدد الوجبات ' + meals + ')',
        en: 'Fictional plan total per meal '
          + (planPerMeal.exact ? '' : 'approx. ')
          + bsMoney(planPerMeal.piasters) + ' EGP (' + meals
          + (meals === 1 ? ' meal' : ' meals') + ')',
      },
      coverageDays: coverageDaysLabels,
      coverageDaysDetail: coverageDaysDetail.labels,
      adjustment: adjustmentLabels,
      candidateSummary: candidateLabels,
      savingsTarget: savingsTarget === null ? null : savingsTarget.labels,
    },
  };
}
