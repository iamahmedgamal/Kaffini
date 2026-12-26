// Pure derived-cost helper: splits one exact fictional checkout total per
// person, per requested meal, and — when the caller supplies `days` — per
// day and per person per day. Division is presentational only; the checkout
// total itself never changes, and non-divisible splits are flagged
// approximate so the UI can label them honestly instead of implying exact
// piasters. Each split also carries its remainder and the signed drift of
// the rounded figure, and `shares` gives an exact-sum allocation (shares
// differ by at most one piaster and always add back up to the total) for
// callers that need figures which reconcile to the piaster.
//
// Invalid input returns null instead of invented numbers, as before. Every
// label calls the total fictional in Arabic and English and the disclaimer
// travels in the detail result. Top-level helper names are cb-prefixed
// because scripts/build-demo.mjs concatenates modules into one scope.
//
// Two entry points, one computation: costBreakdown keeps its original
// split-only shape (every enumerable value is a split, which existing
// consumers iterate), while costBreakdownDetail returns the full object
// with flags, exact-sum shares and AR/EN labels.

const cbMaxShares = 10_000; // allocation arrays stay bounded; splits do not
const cbMaxDays = 366;

const cbMoney = (piasters) => (piasters / 100).toFixed(2);

// Arabic day counts: 1 يوم, 2 يومين, 3-10 أيام, otherwise يومًا.
function cbDaysAr(days) {
  if (days === 1) return 'يوم واحد';
  if (days === 2) return 'يومين';
  if (days >= 3 && days <= 10) return days + ' أيام';
  return days + ' يومًا';
}
const cbDaysEn = (days) => days + (days === 1 ? ' day' : ' days');

function cbSplit(totalPiasters, divisor) {
  const piasters = Math.round(totalPiasters / divisor);
  const remainderPiasters = totalPiasters % divisor;
  const roundedTotalPiasters = piasters * divisor;
  return {
    piasters,
    exact: remainderPiasters === 0,
    remainderPiasters,
    roundedTotalPiasters,
    // Signed drift if the rounded share were charged to every share:
    // positive means rounding over-collects against the exact total.
    roundingDeltaPiasters: roundedTotalPiasters - totalPiasters,
  };
}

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

const cbApproxAr = (split) => (split.exact ? '' : 'تقريبًا ');
const cbApproxEn = (split) => (split.exact ? '' : 'approx. ');

function cbCompute(input) {
  if (input === null || typeof input !== 'object' || Array.isArray(input)) {
    return null;
  }
  const {totalPiasters = null, people = null, meals = null, days = null} = input;
  if (!Number.isSafeInteger(totalPiasters) || totalPiasters < 0) return null;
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
    shares: {
      perPerson: cbAllocate(totalPiasters, people),
      perMeal: cbAllocate(totalPiasters, meals),
      perPersonMeal: cbAllocate(totalPiasters, people * meals),
      perDay: days === null ? null : cbAllocate(totalPiasters, days),
    },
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
