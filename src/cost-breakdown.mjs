// Pure derived-cost helper: splits one exact fictional checkout total per
// person, per requested meal, and — when the caller supplies `days` — per
// day and per person per day. Division is presentational only; the checkout
// total itself never changes, and non-divisible splits are flagged
// approximate so the UI can label them honestly instead of implying exact
// piasters. Each split also carries its remainder and the signed drift of
// the rounded figure, and `shares` gives an exact-sum allocation (shares
// differ by at most one piaster and always add back up to the total) for
// callers that need figures which reconcile to the piaster. `shareSummary`
// carries the same allocation as a range (min/max share and how many of
// each) without listing shares, so it stays available when the share list
// itself is capped; when `days` is supplied the meal-slot density per day
// is reported alongside the person-day counts.
//
// Invalid input returns null instead of invented numbers, as before. Every
// label calls the total fictional in Arabic and English and the disclaimer
// travels in the detail result. Top-level helper names are cb-prefixed
// because scripts/build-demo.mjs concatenates modules into one scope.
//
// Two entry points, one computation: costBreakdown keeps its original
// split-only shape (every enumerable value is a split, which existing
// consumers iterate), while costBreakdownDetail returns the full object
// with flags, exact-sum shares and AR/EN labels. Splits and money labels
// are computed with integer arithmetic only: float division mis-rounds
// near Number.MAX_SAFE_INTEGER (MAX/3 would round up instead of down),
// and a rounded total that leaves the safe-integer range is reported as
// null rather than as a neighbouring float pretending to be exact.

const cbMaxShares = 10_000; // allocation arrays stay bounded; splits do not
const cbMaxDays = 366;

// Integer-exact EGP formatting: no float division, so cents stay exact
// at any safe-integer magnitude and negatives keep their sign.
const cbMoney = (piasters) => {
  const sign = piasters < 0 ? '-' : '';
  const abs = Math.abs(piasters);
  const cents = abs % 100;
  return sign + (abs - cents) / 100 + '.' + String(cents).padStart(2, '0');
};

// Arabic day counts: 1 يوم, 2 يومين, 3-10 أيام, otherwise يومًا.
function cbDaysAr(days) {
  if (days === 1) return 'يوم واحد';
  if (days === 2) return 'يومين';
  if (days >= 3 && days <= 10) return days + ' أيام';
  return days + ' يومًا';
}
const cbDaysEn = (days) => days + (days === 1 ? ' day' : ' days');

function cbSplit(totalPiasters, divisor) {
  // Integer arithmetic throughout: (total - remainder) is exactly
  // divisible, and remainder >= divisor - remainder is the half-up test
  // written without doubling either side past the safe-integer range.
  const remainderPiasters = totalPiasters % divisor;
  const basePiasters = (totalPiasters - remainderPiasters) / divisor;
  const roundsUp = remainderPiasters !== 0
    && remainderPiasters >= divisor - remainderPiasters;
  const piasters = basePiasters + (roundsUp ? 1 : 0);
  // Signed drift if the rounded share were charged to every share:
  // positive means rounding over-collects against the exact total.
  const roundingDeltaPiasters = remainderPiasters === 0
    ? 0
    : roundsUp ? divisor - remainderPiasters : -remainderPiasters;
  const roundedTotalPiasters = totalPiasters + roundingDeltaPiasters;
  return {
    piasters,
    exact: remainderPiasters === 0,
    remainderPiasters,
    // Null only when the rounded total itself is not a safe integer
    // (total within half a share of MAX_SAFE_INTEGER and rounding up).
    roundedTotalPiasters: Number.isSafeInteger(roundedTotalPiasters)
      ? roundedTotalPiasters : null,
    roundingDeltaPiasters,
  };
}

const cbDirection = (split) => split === null ? null
  : split.roundingDeltaPiasters > 0 ? 'up'
    : split.roundingDeltaPiasters < 0 ? 'down' : 'exact';

// Exact-sum allocation, or null when there are too many shares to list
// (the rounded split above remains available at any magnitude). The first
// `remainderShares` shares carry the extra piaster. (total - remainder) is
// exactly divisible, so the base share is integer-exact at any magnitude.
function cbAllocate(totalPiasters, parts) {
  if (parts > cbMaxShares) return null;
  const remainderShares = totalPiasters % parts;
  const basePiasters = (totalPiasters - remainderShares) / parts;
  return {
    basePiasters,
    remainderShares,
    sharesPiasters: Array.from({length: parts},
      (_, index) => basePiasters + (index < remainderShares ? 1 : 0)),
  };
}

// Exact-share range without the list: `higherShareCount` shares carry one
// extra piaster over `minPiasters`. Uncapped (no array), integer-exact at
// any safe magnitude, so a capped `shares` list still reconciles.
function cbShareSummary(totalPiasters, parts) {
  const remainderShares = totalPiasters % parts;
  const basePiasters = (totalPiasters - remainderShares) / parts;
  return {
    parts,
    basePiasters,
    minPiasters: basePiasters,
    maxPiasters: basePiasters + (remainderShares > 0 ? 1 : 0),
    remainderShares,
    lowerShareCount: parts - remainderShares,
    higherShareCount: remainderShares,
    uniform: remainderShares === 0,
  };
}

// Presentational count rate (meal slots per day), rounded half up with
// integer arithmetic and flagged when it rounded, like the money splits.
function cbCountRate(numerator, denominator) {
  const remainder = numerator % denominator;
  const base = (numerator - remainder) / denominator;
  const roundsUp = remainder !== 0 && remainder >= denominator - remainder;
  return {count: base + (roundsUp ? 1 : 0), exact: remainder === 0, remainder};
}

const cbApproxAr = (split) => (split.exact ? '' : 'تقريبًا ');
const cbApproxEn = (split) => (split.exact ? '' : 'approx. ');

// Exact-share label for one allocation summary, or null only when that
// split does not exist (no days supplied). The wording states a range,
// never a list, so it stays honest when the share list itself is capped.
// Shares are exact, so no approximate wording; total still fictional.
function cbShareLabel(alloc, totalAr, totalEn, unitAr, unitEn) {
  if (alloc === null) return null;
  const maxPiasters = alloc.maxPiasters;
  if (alloc.uniform) {
    return {
      ar: totalAr + ': كل الأسهم الدقيقة ' + unitAr + ' '
        + cbMoney(alloc.basePiasters) + ' ج.م وبتجمع للإجمالي الافتراضي بالضبط',
      en: totalEn + ': every exact ' + unitEn + ' share is '
        + cbMoney(alloc.basePiasters)
        + ' EGP and they sum exactly to the fictional total',
    };
  }
  return {
    ar: totalAr + ': الأسهم الدقيقة ' + unitAr + ' من '
      + cbMoney(alloc.basePiasters) + ' لـ' + cbMoney(maxPiasters)
      + ' ج.م وبتجمع للإجمالي الافتراضي بالضبط',
    en: totalEn + ': exact ' + unitEn + ' shares run '
      + cbMoney(alloc.basePiasters) + ' to ' + cbMoney(maxPiasters)
      + ' EGP and sum exactly to the fictional total',
  };
}

function cbCompute(input) {
  if (input === null || typeof input !== 'object' || Array.isArray(input)) {
    return null;
  }
  let {totalPiasters = null, people = null, meals = null, days = null} = input;
  if (!Number.isSafeInteger(totalPiasters) || totalPiasters < 0) return null;
  totalPiasters += 0; // normalise -0 so splits never carry a signed zero
  if (!Number.isSafeInteger(people) || people < 1) return null;
  if (!Number.isSafeInteger(meals) || meals < 1) return null;
  if (!Number.isSafeInteger(people * meals)) return null;
  // Days are optional: absent means no per-day figures (null), never an
  // invented plan length; a supplied value must be a real day count.
  if (days !== null
      && (!Number.isSafeInteger(days) || days < 1 || days > cbMaxDays)) {
    return null;
  }
  if (days !== null && !Number.isSafeInteger(people * days)) return null;

  const perPerson = cbSplit(totalPiasters, people);
  const perMeal = cbSplit(totalPiasters, meals);
  const perPersonMeal = cbSplit(totalPiasters, people * meals);
  const perDay = days === null ? null : cbSplit(totalPiasters, days);
  const perPersonPerDay = days === null
    ? null
    : cbSplit(totalPiasters, people * days);

  const totalAr = 'الإجمالي الافتراضي ' + cbMoney(totalPiasters) + ' ج.م';
  const totalEn = 'Fictional total ' + cbMoney(totalPiasters) + ' EGP';
  const shares = {
    perPerson: cbAllocate(totalPiasters, people),
    perMeal: cbAllocate(totalPiasters, meals),
    perPersonMeal: cbAllocate(totalPiasters, people * meals),
    perDay: days === null ? null : cbAllocate(totalPiasters, days),
    perPersonPerDay: days === null
      ? null : cbAllocate(totalPiasters, people * days),
  };

  const shareSummary = {
    perPerson: cbShareSummary(totalPiasters, people),
    perMeal: cbShareSummary(totalPiasters, meals),
    perPersonMeal: cbShareSummary(totalPiasters, people * meals),
    perDay: days === null ? null : cbShareSummary(totalPiasters, days),
    perPersonPerDay: days === null
      ? null : cbShareSummary(totalPiasters, people * days),
  };
  const mealsPerDay = days === null ? null : cbCountRate(meals, days);
  const personMealsPerDay = days === null
    ? null : cbCountRate(people * meals, days);

  return {
    syntheticOnly: true,
    fictionalPrices: true,
    totalPiasters,
    people,
    meals,
    days,
    perPerson,
    perMeal,
    perPersonMeal,
    perDay,
    perPersonPerDay,
    counts: {
      personMeals: people * meals,
      personDays: days === null ? null : people * days,
      mealsPerDay,
      personMealsPerDay,
    },
    shareSummary,
    // Which way each rounded split moved from the exact share.
    roundingDirection: {
      perPerson: cbDirection(perPerson),
      perMeal: cbDirection(perMeal),
      perPersonMeal: cbDirection(perPersonMeal),
      perDay: cbDirection(perDay),
      perPersonPerDay: cbDirection(perPersonPerDay),
    },
    shares,
    labels: {
      disclaimer: {
        ar: 'كل الأسعار والمبالغ افتراضية من تجربة داخلية — مش أسعار سوق حقيقية.',
        en: 'All prices and amounts are fictional, from an internal lab — not real market prices.',
      },
      perPerson: {
        ar: totalAr + ': ' + cbApproxAr(perPerson)
          + cbMoney(perPerson.piasters) + ' ج.م للفرد (عدد الأفراد '
          + people + ')',
        en: totalEn + ': ' + cbApproxEn(perPerson)
          + cbMoney(perPerson.piasters) + ' EGP per person (' + people
          + (people === 1 ? ' person' : ' people') + ')',
      },
      perMeal: {
        ar: totalAr + ': ' + cbApproxAr(perMeal)
          + cbMoney(perMeal.piasters) + ' ج.م للوجبة (عدد الوجبات '
          + meals + ')',
        en: totalEn + ': ' + cbApproxEn(perMeal)
          + cbMoney(perMeal.piasters) + ' EGP per meal (' + meals
          + (meals === 1 ? ' meal' : ' meals') + ')',
      },
      perPersonMeal: {
        ar: totalAr + ': ' + cbApproxAr(perPersonMeal)
          + cbMoney(perPersonMeal.piasters) + ' ج.م للفرد في الوجبة',
        en: totalEn + ': ' + cbApproxEn(perPersonMeal)
          + cbMoney(perPersonMeal.piasters) + ' EGP per person per meal',
      },
      perDay: perDay === null ? null : {
        ar: totalAr + ': ' + cbApproxAr(perDay)
          + cbMoney(perDay.piasters) + ' ج.م في اليوم على '
          + cbDaysAr(days) + '؛ للفرد في اليوم '
          + cbApproxAr(perPersonPerDay)
          + cbMoney(perPersonPerDay.piasters) + ' ج.م',
        en: totalEn + ': ' + cbApproxEn(perDay)
          + cbMoney(perDay.piasters) + ' EGP/day over ' + cbDaysEn(days)
          + '; per person per day ' + cbApproxEn(perPersonPerDay)
          + cbMoney(perPersonPerDay.piasters) + ' EGP',
      },
      summary: {
        ar: totalAr + ': ' + cbApproxAr(perPerson)
          + cbMoney(perPerson.piasters) + ' ج.م للفرد، '
          + cbApproxAr(perMeal) + cbMoney(perMeal.piasters)
          + ' ج.م للوجبة'
          + (perDay === null ? '' : '، ' + cbApproxAr(perDay)
            + cbMoney(perDay.piasters) + ' ج.م في اليوم على '
            + cbDaysAr(days))
          + '.',
        en: totalEn + ': ' + cbApproxEn(perPerson)
          + cbMoney(perPerson.piasters) + ' EGP per person, '
          + cbApproxEn(perMeal) + cbMoney(perMeal.piasters)
          + ' EGP per meal'
          + (perDay === null ? '' : ', ' + cbApproxEn(perDay)
            + cbMoney(perDay.piasters) + ' EGP/day over ' + cbDaysEn(days))
          + '.',
      },
      mealsPerDay: mealsPerDay === null ? null : {
        ar: totalAr + ': ' + (mealsPerDay.exact ? '' : 'تقريبًا ')
          + mealsPerDay.count + ' وجبة في اليوم على ' + cbDaysAr(days)
          + ' (عدد الوجبات ' + meals + '؛ '
          + (personMealsPerDay.exact ? '' : 'تقريبًا ')
          + personMealsPerDay.count + ' وجبة للأفراد في اليوم)',
        en: totalEn + ': ' + (mealsPerDay.exact ? '' : 'approx. ')
          + mealsPerDay.count + (mealsPerDay.count === 1 ? ' meal' : ' meals')
          + '/day over ' + cbDaysEn(days) + ' (' + meals
          + (meals === 1 ? ' meal' : ' meals') + '; '
          + (personMealsPerDay.exact ? '' : 'approx. ')
          + personMealsPerDay.count
          + (personMealsPerDay.count === 1
            ? ' person-meal' : ' person-meals') + '/day)',
      },
      exactSharesPerPerson: cbShareLabel(
        shareSummary.perPerson, totalAr, totalEn, 'للفرد', 'per-person'),
      exactSharesPerMeal: cbShareLabel(
        shareSummary.perMeal, totalAr, totalEn, 'للوجبة', 'per-meal'),
      exactSharesPerPersonMeal: cbShareLabel(shareSummary.perPersonMeal,
        totalAr, totalEn, 'للفرد في الوجبة', 'per-person-per-meal'),
      exactSharesPerDay: cbShareLabel(
        shareSummary.perDay, totalAr, totalEn, 'لليوم', 'per-day'),
      exactSharesPerPersonPerDay: cbShareLabel(shareSummary.perPersonPerDay,
        totalAr, totalEn, 'للفرد في اليوم', 'per-person-per-day'),
    },
  };
}

export function costBreakdown(input = {}) {
  const detail = cbCompute(input);
  if (detail === null) return null;
  const splits = {
    perPerson: detail.perPerson,
    perMeal: detail.perMeal,
    perPersonMeal: detail.perPersonMeal,
  };
  // Per-day splits join the split-only shape only when days were supplied,
  // so iterating the result always yields splits with piasters/exact.
  if (detail.days !== null) {
    splits.perDay = detail.perDay;
    splits.perPersonPerDay = detail.perPersonPerDay;
  }
  return splits;
}

export function costBreakdownDetail(input = {}) {
  return cbCompute(input);
}
