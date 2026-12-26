// Pure text builder for sharing/copying the meal plan itself.
// Same rule as the shopping list: the fictional-price disclaimer travels
// with the text, and no line may read as a real price or a nutrition claim.
//
// WhatsApp-friendly plain text: *bold* title/day/total lines, a date-range
// and meal/day count header, and budget reconciliation (left over / over
// budget, exact per-person split only when it divides evenly — never a
// rounded figure presented as exact). Interpolated values are sanitized
// (no newlines, WhatsApp markdown, or bidi controls can be injected through
// a name) and length-capped; an over-long plan is truncated in the middle
// so the disclaimer and the fictional total always survive. Helper names
// are plan-prefixed: build-demo.mjs concatenates this module with
// share-list.mjs into one scope. The CSV export builder at the bottom
// follows the same rules for spreadsheet files.
export const SHARE_PLAN_MAX_CHARS = 3500;

// Safe integers only: an unsafe integer (or 1e21) cannot be stated
// exactly, and float arithmetic on it can print a false reconciliation.
const planValidMoney = p => Number.isSafeInteger(p) && p >= 0;
const planValidCount = n => Number.isSafeInteger(n) && n > 0;
// Accept BCP-47-ish Arabic tags ('ar-EG', 'AR'), not only bare 'ar', so
// the disclaimer never silently switches language on a locale tag.
// Hostile-input boundary (round 8): options, slots and
// callback results are snapshotted through getters that may throw,
// Symbols and objects whose toString throws. Builders must degrade to
// the fictional-labelled empty/partial output, never crash a share.
function planSafeString(value) {
  if (value === null || value === undefined) return '';
  try { return typeof value === 'symbol' ? '' : String(value); } catch { return ''; }
}
function planGet(obj, key) { try { return obj?.[key]; } catch { return undefined; } }
function planOpts(options) {
  return options && (typeof options === 'object' || typeof options === 'function') ? options : {};
}
function* planIter(value) {
  let arr; try { arr = Array.isArray(value) ? value : []; } catch { arr = []; }
  const len = planGet(arr, 'length');
  const n = Number.isSafeInteger(len) && len > 0 ? len : 0;
  for (let i = 0; i < n; i++) yield planGet(arr, i);
}
const planIsAr = lang => /^(?:ar|ara|arb)(?:[-_]|$)/i.test(planSafeString(lang).trim());

function planClean(value, max = 80) {
  // Bound the work before sanitizing: a hostile label must not make the
  // cleaner scan megabytes only to keep 80 characters. Invisible and
  // tag/variation characters are stripped alongside bidi controls, and
  // lone surrogates (including one created by the bound) never survive.
  const raw = planSafeString(value);
  const text = (raw.length > 4096 ? raw.slice(0, 4096) : raw)
    .replace(/[\u0000-\u001F\u007F-\u009F\u00AD\u034F\u061C\u115F\u1160\u17B4\u17B5\u180E\u200B-\u200F\u202A-\u202E\u2060-\u206F\u2800\u3164\uFE00-\uFE0F\uFEFF\uFFA0\uFFF0-\uFFFB\uFFFC\uFFFE\uFFFF]|[\u{E0000}-\u{E007F}\u{E0100}-\u{E01EF}\u{1BCA0}-\u{1BCAF}\u{1D173}-\u{1D17A}]/gu, ' ')
    .replace(/([\uD800-\uDBFF][\uDC00-\uDFFF])|[\uD800-\uDFFF]/g, (m, pair) => pair ?? ' ')
    .replace(/[*_~`]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  const chars = Array.from(text.replace(/^\p{M}+/u, ''));
  if (chars.length <= max) return chars.join('');
  // Never end a truncated label on an orphan combining mark, emoji
  // modifier, or half a flag (odd trailing regional indicators).
  let kept = chars.slice(0, max - 1);
  while (kept.length && (/^\p{M}$/u.test(kept[kept.length - 1])
      || /^[\u{1F3FB}-\u{1F3FF}]$/u.test(kept[kept.length - 1]))) kept.pop();
  let ri = 0;
  while (ri < kept.length && /^[\u{1F1E6}-\u{1F1FF}]$/u.test(kept[kept.length - 1 - ri])) ri++;
  if (ri % 2 === 1) kept.pop();
  return kept.join('').trimEnd() + '…';
}

// A display callback may return undefined or throw on an unknown id; fall
// back to the id itself instead of printing "undefined" or crashing a share.
function planLabel(fn, id, max) {
  let value;
  try { value = typeof fn === 'function' ? fn(id) : undefined; } catch { value = undefined; }
  return planClean(value ?? id, max) || planClean(id, max) || '—';
}

function planMoney(moneyOf, piasters) {
  let value;
  try { value = typeof moneyOf === 'function' ? moneyOf(piasters) : undefined; } catch { value = undefined; }
  // A formatter returning blank/markdown-only text must not leave a
  // total with no figure: fall back to the exact piasters.
  return planClean(value ?? piasters, 40) || String(piasters);
}

// A real calendar date only: 2026-02-31 and 2026-99-99 are not plan
// dates, however ISO-shaped they look. Leap years are Gregorian.
function planValidIsoDate(date) {
  const match = /^(\d{4})-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.exec(date);
  if (!match) return false;
  const year = Number(match[1]), month = Number(match[2]), day = Number(match[3]);
  const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  return day <= [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][month - 1];
}

// Arabic counted nouns: 1 / 2 / 3-10 / 11+ take different forms.
function planArCount(n, one, two, few, many) {
  if (n === 1) return one;
  if (n === 2) return two;
  const r = n % 100;
  return n + ' ' + (r >= 3 && r <= 10 ? few : many);
}

// body is a prefix of the full body (built lazily, see below) and
// bodyNonEmptyTotal is the non-empty line count of the whole body, so
// the omitted count stays exact without materializing every line.
function planFit(head, body, tail, ar, bodyNonEmptyTotal = null) {
  const prefix = [0];
  const prefixNonEmpty = [0];
  for (const line of body) {
    prefix.push(prefix[prefix.length - 1] + line.length);
    prefixNonEmpty.push(prefixNonEmpty[prefixNonEmpty.length - 1] + (line.trim() ? 1 : 0));
  }
  const totalNonEmpty = bodyNonEmptyTotal ?? prefixNonEmpty[body.length];
  const omittedAt = kept => totalNonEmpty - prefixNonEmpty[kept];
  const full = [...head, ...body, ...tail].join('\n').trimEnd();
  if (omittedAt(body.length) === 0 && full.length <= SHARE_PLAN_MAX_CHARS) return full;
  const note = omitted => ar
    ? '…اتحذف ' + planArCount(omitted, 'سطر واحد', 'سطران', 'أسطر', 'سطرًا') + ' عشان طول الرسالة.'
    : '…' + omitted + (omitted === 1 ? ' line' : ' lines') + ' omitted to keep the message short.';
  // Largest kept prefix that fits, found by length arithmetic (prefix
  // sums) instead of re-joining the text per dropped line: a huge plan
  // must not turn truncation into quadratic string work. The note sits
  // after the kept lines, so the joined text never ends in whitespace
  // here and the computed length is exact.
  const fixed = head.reduce((sum, l) => sum + l.length, 0)
    + tail.reduce((sum, l) => sum + l.length, 0);
  for (let kept = body.length; kept >= 0; kept--) {
    const lines = head.length + kept + 1 + tail.length;
    const length = fixed + prefix[kept]
      + note(Math.max(omittedAt(kept), 1)).length + lines - 1;
    if (length <= SHARE_PLAN_MAX_CHARS)
      return [...head, ...body.slice(0, kept),
        note(Math.max(omittedAt(kept), 1)), ...tail].join('\n').trimEnd();
  }
  return [...head, note(Math.max(omittedAt(0), 1)), ...tail].join('\n').trimEnd();
}

// Snapshot slots into plain objects once: a throwing or
// value-changing getter then cannot crash the builder or make the
// header pass and the body disagree about the same slot.
function planSnapshotSlots(plan) {
  const out = [];
  for (const slot of planIter(plan)) {
    if (!slot || typeof slot !== 'object') continue;
    out.push({date: planGet(slot, 'date'), meal: planGet(slot, 'meal'),
      recipe: planGet(slot, 'recipe'), servings: planGet(slot, 'servings'),
      reusedServings: planGet(slot, 'reusedServings')});
  }
  return out;
}
function planOptions(options) {
  const o = planOpts(options);
  const lang = planGet(o, 'lang');
  return {plan: planGet(o, 'plan') ?? [], totalPiasters: planGet(o, 'totalPiasters') ?? null,
    budgetPiasters: planGet(o, 'budgetPiasters') ?? null,
    people: planGet(o, 'people') ?? null, asOf: planGet(o, 'asOf') ?? '',
    lang: lang === undefined ? 'ar' : lang, nameOf: planGet(o, 'nameOf'),
    mealOf: planGet(o, 'mealOf'), dayOf: planGet(o, 'dayOf'), moneyOf: planGet(o, 'moneyOf')};
}

export function buildMealPlanText(options) {
  const {plan, totalPiasters, budgetPiasters, people, asOf, lang, nameOf, mealOf, dayOf, moneyOf} = planOptions(options);
  const ar = planIsAr(lang);
  const slots = planSnapshotSlots(plan);

  const head = [
    ar ? '*خطة وجبات كفّيني*' : '*Kaffini meal plan*',
    ar
      ? 'أسعار افتراضية من تجربة داخلية — مش أسعار سوق حقيقية، ومش خطة غذائية.'
      : 'Fictional prices from an internal lab — not real market prices, and not a nutrition plan.',
  ];
  const fixtureDate = planClean(asOf, 40);
  if (fixtureDate) head.push((ar ? 'تاريخ المثال: ' : 'Fixture date: ') + fixtureDate);

  // Numeric pass only: distinct cleaned dates for the header and the
  // exact non-empty body-line total the truncation note needs. Grouping
  // is by cleaned date, so '2026-12-26 ' and '2026-12-26' are one day
  // with one header, and the range only ever names real calendar dates.
  const distinctDates = new Set();
  let bodyNonEmptyTotal = 1; // separator line, or the no-plan note
  if (slots.length) {
    let prev = null;
    for (const slot of slots) {
      const date = planClean(slot.date, 40);
      if (date) distinctDates.add(date);
      if (date !== prev) { bodyNonEmptyTotal++; prev = date; }
      bodyNonEmptyTotal++;
    }
    const isoDates = [...distinctDates].filter(planValidIsoDate).sort();
    const range = isoDates.length > 1
      ? (ar ? 'من ' + isoDates[0] + ' إلى ' + isoDates[isoDates.length - 1]
            : isoDates[0] + ' to ' + isoDates[isoDates.length - 1])
      : '';
    // No known date means no day count: '2 meals over 1 day' would
    // invent a day the plan does not state.
    const dayCount = distinctDates.size;
    const summary = (ar
      ? planArCount(slots.length, 'وجبة واحدة', 'وجبتان', 'وجبات', 'وجبة')
        + (dayCount ? ' في ' + planArCount(dayCount, 'يوم واحد', 'يومان', 'أيام', 'يومًا') : '')
      : slots.length + (slots.length === 1 ? ' meal' : ' meals')
        + (dayCount ? ' over ' + dayCount + (dayCount === 1 ? ' day' : ' days') : ''));
    head.push([range, summary].filter(Boolean).join(' · '));
  }
  if (planValidCount(people))
    head.push((ar ? 'الأشخاص: ' : 'People: ') + people);

  // Build only the body prefix that can survive the cap: once the built
  // non-empty characters exceed it, no later line can be kept, so label
  // callbacks never run for lines that cannot appear.
  const body = [];
  let bodyChars = 0, stopped = false;
  const pushBody = line => {
    body.push(line);
    if (line.trim()) bodyChars += line.length;
    if (bodyChars > SHARE_PLAN_MAX_CHARS) stopped = true;
  };
  if (!slots.length) {
    pushBody('');
    pushBody(ar ? 'مفيش خطة وجبات قابلة للحساب.' : 'No computable meal plan.');
  } else {
    pushBody('————————');
    let prev = null;
    for (const slot of slots) {
      if (stopped) break;
      const date = planClean(slot.date, 40);
      if (date !== prev) {
        if (prev !== null) pushBody('');
        // An unknown date gets an explicit unknown-day header instead of
        // silently grouping its meals under the previous day.
        if (!stopped) pushBody('*' + (date ? planLabel(dayOf, date, 60) : '—') + '*');
        prev = date;
        if (stopped) break;
      }
      const servingsOk = planValidCount(slot.servings);
      let text = '· ' + planLabel(mealOf, slot.meal, 40) + ': ' + planLabel(nameOf, slot.recipe);
      if (servingsOk)
        text += ' (' + slot.servings + (ar ? ' حصة' : slot.servings === 1 ? ' serving' : ' servings') + ')';
      // Reused servings are a modelled figure: label them, and never print
      // a count that cannot fit inside the servings it claims to be part of.
      if (planValidCount(slot.reusedServings)
          && (!servingsOk || slot.reusedServings <= slot.servings)) {
        text += ' — ' + (ar
          ? 'فيها ' + slot.reusedServings + ' حصة من طبخة سابقة (افتراضي)'
          : 'includes ' + slot.reusedServings + ' modeled reused servings');
      }
      pushBody(text);
    }
  }

  const tail = [];
  // Never print a total/budget that is not an exact non-negative
  // safe-integer number of piasters (no NaN, no negative invented figures).
  const totalOk = planValidMoney(totalPiasters);
  const budgetOk = planValidMoney(budgetPiasters);
  if (totalOk)
    tail.push('*' + (ar ? 'إجمالي الشراء الافتراضي: ' : 'Fictional checkout total: ')
      + planMoney(moneyOf, totalPiasters) + '*');
  if (budgetOk)
    tail.push((ar ? 'الميزانية: ' : 'Budget: ') + planMoney(moneyOf, budgetPiasters));
  if (totalOk && budgetOk) {
    const diff = budgetPiasters - totalPiasters;
    tail.push(diff >= 0
      ? (ar ? 'المتبقي من الميزانية (افتراضي): ' : 'Left from budget (fictional): ')
        + planMoney(moneyOf, diff)
      : (ar ? 'فوق الميزانية بمقدار (افتراضي): ' : 'Over budget by (fictional): ')
        + planMoney(moneyOf, -diff));
  }
  // Per-person is printed only when it divides exactly; a rounded share
  // would not sum back to the fictional total it claims to split.
  if (totalOk && planValidCount(people) && people > 1 && totalPiasters % people === 0)
    tail.push((ar ? 'للفرد (افتراضي): ' : 'Per person (fictional): ')
      + planMoney(moneyOf, totalPiasters / people));
  if (tail.length) tail.unshift('————————');
  return planFit(head, body, tail, ar, bodyNonEmptyTotal);
}

// Print/plain-text variant: identical fictional labelling and caps,
// without WhatsApp *bold* markers (asterisks on paper). Safe as a
// strip because every interpolated value already had '*' removed by
// planClean, so each remaining '*' is one of our own bold markers.
export function buildMealPlanPrintText(options) {
  return buildMealPlanText(options).replace(/\*/g, '');
}

// ---- CSV export (round 5 lane E) ----
// Same fictional-price rule as the shopping-list CSV, plus the nutrition
// disclaimer: price_basis is repeated on EVERY data row, so even a single
// copied row can never read as a real market price or a nutrition plan.
// Pure builder, no web wiring here (lane C owns download/share UI).
// RFC 4180 CSV: CRLF rows, quoted cells where needed, UTF-8 BOM so Arabic
// opens correctly in Excel. Cells are sanitized for spreadsheets, not
// WhatsApp: commas/quotes in a name are preserved and quoted, but
// control/bidi characters are stripped, whitespace (including newlines)
// is collapsed so a name cannot forge a row, and a leading = + - @ | % ; is
// apostrophe-prefixed (the ; guards semicolon-delimiter locales) so a
// name or a money string can never execute as a spreadsheet formula.
// Row types are stable English tokens (meal/
// checkout_total/budget/budget_left/over_budget/per_person/note/omitted)
// in both languages; headers and labels are localized. No per-meal cost
// exists in the plan data, so meal amount cells stay empty rather than
// inventing a split; summary money appears as exact integer piasters plus
// the caller's formatted string, and per-person is exported only when it
// divides exactly (same rule as the text share). Caps: at most
// SHARE_PLAN_CSV_MAX_ROWS data rows and SHARE_PLAN_CSV_MAX_CHARS chars;
// overflow drops middle meal rows, states how many were omitted, and
// always keeps the header, the disclaimer column, people, and the
// fictional totals. Only the first capped prefix of rows is ever built
// as strings, so a huge input is counted, not materialized.
export const SHARE_PLAN_CSV_MAX_ROWS = 500;
export const SHARE_PLAN_CSV_MAX_CHARS = 40000;

function planCsvClean(value, max = 80) {
  const raw = planSafeString(value);
  const text = (raw.length > 4096 ? raw.slice(0, 4096) : raw)
    .replace(/[\u0000-\u001F\u007F-\u009F\u00AD\u034F\u061C\u115F\u1160\u17B4\u17B5\u180E\u200B-\u200F\u202A-\u202E\u2060-\u206F\u2800\u3164\uFE00-\uFE0F\uFEFF\uFFA0\uFFF0-\uFFFB\uFFFC\uFFFE\uFFFF]|[\u{E0000}-\u{E007F}\u{E0100}-\u{E01EF}\u{1BCA0}-\u{1BCAF}\u{1D173}-\u{1D17A}]/gu, ' ')
    .replace(/([\uD800-\uDBFF][\uDC00-\uDFFF])|[\uD800-\uDFFF]/g, (m, pair) => pair ?? ' ')
    .replace(/\s+/g, ' ')
    .trim();
  const chars = Array.from(text.replace(/^\p{M}+/u, ''));
  if (chars.length <= max) return chars.join('');
  // Never end a truncated label on an orphan combining mark, emoji
  // modifier, or half a flag (odd trailing regional indicators).
  let kept = chars.slice(0, max - 1);
  while (kept.length && (/^\p{M}$/u.test(kept[kept.length - 1])
      || /^[\u{1F3FB}-\u{1F3FF}]$/u.test(kept[kept.length - 1]))) kept.pop();
  let ri = 0;
  while (ri < kept.length && /^[\u{1F1E6}-\u{1F1FF}]$/u.test(kept[kept.length - 1 - ri])) ri++;
  if (ri % 2 === 1) kept.pop();
  return kept.join('').trimEnd() + '…';
}

function planCsvLabel(fn, id, max) {
  let value;
  try { value = typeof fn === 'function' ? fn(id) : undefined; } catch { value = undefined; }
  return planCsvClean(value ?? id, max) || planCsvClean(id, max);
}

function planCsvMoney(moneyOf, piasters) {
  let value;
  try { value = typeof moneyOf === 'function' ? moneyOf(piasters) : undefined; } catch { value = undefined; }
  return planCsvClean(value ?? piasters, 40) || String(piasters);
}

function planCsvCell(value) {
  let text = String(value ?? '');
  if (/^[=+\-@|%;]/.test(text)) text = "'" + text;
  return /[",\r\n]/.test(text) ? '"' + text.replace(/"/g, '""') + '"' : text;
}

const planCsvRow = cells => cells.map(planCsvCell).join(',');

// header + candidate middle rows (already capped prefix) + tail, given the
// true middle count. Returns BOM + CRLF-terminated rows within both caps.
function planCsvFit(header, middle, middleTotal, tail, omittedRowOf) {
  const render = (kept, omitted) => '\uFEFF' + [header, ...middle.slice(0, kept),
    ...(omitted ? [omittedRowOf(omitted)] : []), ...tail].join('\r\n') + '\r\n';
  // Length arithmetic (prefix sums) instead of re-joining per dropped
  // row; the text is rendered once, at the kept count that fits.
  const prefix = [0];
  for (const row of middle) prefix.push(prefix[prefix.length - 1] + row.length);
  const fixed = 1 + header.length + tail.reduce((s, r) => s + r.length, 0);
  const lengthOf = (kept, omitted) => fixed + prefix[kept]
    + (omitted ? omittedRowOf(omitted).length : 0)
    + 2 * (1 + kept + (omitted ? 1 : 0) + tail.length);
  if (middleTotal === middle.length
      && middle.length + tail.length <= SHARE_PLAN_CSV_MAX_ROWS
      && lengthOf(middle.length, 0) <= SHARE_PLAN_CSV_MAX_CHARS) return render(middle.length, 0);
  let kept = Math.min(middle.length, SHARE_PLAN_CSV_MAX_ROWS - tail.length - 1);
  while (kept > 0 && lengthOf(kept, middleTotal - kept) > SHARE_PLAN_CSV_MAX_CHARS) kept--;
  return render(kept, middleTotal - kept);
}

export function mealPlanCsvFilename(asOf = '') {
  const date = planCsvClean(asOf, 40);
  const iso = planValidIsoDate(date) ? '-' + date : '';
  return 'kaffini-meal-plan-fictional' + iso + '.csv';
}

export function buildMealPlanCsv(options) {
  const {plan, totalPiasters, budgetPiasters, people, asOf, lang, nameOf, mealOf, dayOf, moneyOf} = planOptions(options);
  const ar = planIsAr(lang);
  const slots = planSnapshotSlots(plan);
  const fixtureDate = planCsvClean(asOf, 40);
  const basis = (ar
    ? 'أسعار افتراضية — مش أسعار سوق حقيقية، ومش خطة غذائية'
    : 'Fictional prices — not real market prices, and not a nutrition plan')
    + (fixtureDate ? (ar ? ' (تاريخ المثال: ' : ' (fixture date: ') + fixtureDate + ')' : '');
  const header = planCsvRow(ar
    ? ['نوع السطر', 'التاريخ', 'اليوم', 'الوجبة', 'الوصفة', 'الحصص',
       'حصص معاد استخدامها (افتراضي)', 'المبلغ الافتراضي (قرش)', 'المبلغ الافتراضي', 'أساس السعر']
    : ['row_type', 'date', 'day', 'meal', 'recipe', 'servings',
       'modeled_reused_servings', 'fictional_amount_piasters', 'fictional_amount', 'price_basis']);
  const omittedRowOf = omitted => planCsvRow(['omitted', '', '', '',
    ar ? 'اتحذف ' + planArCount(omitted, 'سطر واحد', 'سطران', 'أسطر', 'سطرًا') + ' عشان حد التصدير.'
       : omitted + (omitted === 1 ? ' row' : ' rows') + ' omitted due to the export limit.',
    '', '', '', '', basis]);

  const middle = [];
  let middleTotal = 0;
  // Lazy: rows past the cap are counted, never built (no label callbacks
  // run for rows that cannot appear in the export).
  const push = makeCells => {
    middleTotal++;
    if (middle.length < SHARE_PLAN_CSV_MAX_ROWS) middle.push(planCsvRow(makeCells()));
  };
  if (!slots.length) {
    push(() => ['note', '', '', '',
      ar ? 'مفيش خطة وجبات قابلة للحساب.' : 'No computable meal plan.',
      '', '', '', '', basis]);
  } else {
    for (const slot of slots) {
      push(() => {
        const servingsOk = planValidCount(slot.servings);
        // Same rule as the text share: never export a reused count that
        // cannot fit inside the servings it claims to be part of.
        const reusedOk = Number.isSafeInteger(slot.reusedServings) && slot.reusedServings >= 0
          && (!servingsOk || slot.reusedServings <= slot.servings);
        const date = planCsvClean(slot.date, 40);
        return ['meal', date, date ? planCsvLabel(dayOf, date, 60) : '',
          planCsvLabel(mealOf, slot.meal, 40), planCsvLabel(nameOf, slot.recipe),
          servingsOk ? slot.servings : '', reusedOk ? slot.reusedServings : '',
          '', '', basis];
      });
    }
  }

  const tail = [];
  const summary = (type, label, piasters) => tail.push(planCsvRow(
    [type, '', '', '', label, '', '', piasters, planCsvMoney(moneyOf, piasters), basis]));
  if (planValidCount(people)) {
    tail.push(planCsvRow(['note', '', '', '',
      (ar ? 'الأشخاص: ' : 'People: ') + people, '', '', '', '', basis]));
  }
  const totalOk = planValidMoney(totalPiasters);
  const budgetOk = planValidMoney(budgetPiasters);
  if (totalOk)
    summary('checkout_total', ar ? 'إجمالي الشراء الافتراضي' : 'Fictional checkout total',
      totalPiasters);
  if (budgetOk)
    summary('budget', ar ? 'الميزانية' : 'Budget', budgetPiasters);
  if (totalOk && budgetOk) {
    const diff = budgetPiasters - totalPiasters;
    if (diff >= 0)
      summary('budget_left', ar ? 'المتبقي من الميزانية (افتراضي)' : 'Left from budget (fictional)', diff);
    else
      summary('over_budget', ar ? 'فوق الميزانية بمقدار (افتراضي)' : 'Over budget by (fictional)', -diff);
  }
  if (totalOk && planValidCount(people) && people > 1 && totalPiasters % people === 0)
    summary('per_person', ar ? 'للفرد (افتراضي)' : 'Per person (fictional)',
      totalPiasters / people);
  return planCsvFit(header, middle, middleTotal, tail, omittedRowOf);
}
