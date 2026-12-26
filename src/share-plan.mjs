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

const planValidMoney = p => Number.isInteger(p) && p >= 0;

function planClean(value, max = 80) {
  const text = String(value ?? '')
    .replace(/[\u0000-\u001F\u007F-\u009F\u061C\u200B-\u200F\u202A-\u202E\u2066-\u2069\uFEFF]/g, ' ')
    .replace(/[*_~`]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  const chars = Array.from(text);
  return chars.length > max ? chars.slice(0, max - 1).join('').trimEnd() + '…' : text;
}

// A display callback may return undefined or throw on an unknown id; fall
// back to the id itself instead of printing "undefined" or crashing a share.
function planLabel(fn, id, max) {
  let value;
  try { value = typeof fn === 'function' ? fn(id) : undefined; } catch { value = undefined; }
  return planClean(value ?? id, max) || planClean(id, max);
}

function planMoney(moneyOf, piasters) {
  let value;
  try { value = typeof moneyOf === 'function' ? moneyOf(piasters) : undefined; } catch { value = undefined; }
  return planClean(value ?? piasters, 40);
}

// Arabic counted nouns: 1 / 2 / 3-10 / 11+ take different forms.
function planArCount(n, one, two, few, many) {
  if (n === 1) return one;
  if (n === 2) return two;
  return n + ' ' + (n >= 3 && n <= 10 ? few : many);
}

function planFit(head, body, tail, ar) {
  const full = [...head, ...body, ...tail].join('\n').trimEnd();
  if (full.length <= SHARE_PLAN_MAX_CHARS) return full;
  const note = omitted => ar
    ? '…اتحذف ' + planArCount(omitted, 'سطر واحد', 'سطران', 'أسطر', 'سطرًا') + ' عشان طول الرسالة.'
    : '…' + omitted + (omitted === 1 ? ' line' : ' lines') + ' omitted to keep the message short.';
  // Largest kept prefix that fits, found by length arithmetic (prefix sums
  // + suffix non-empty counts) instead of re-joining the text per dropped
  // line: a huge list must not turn truncation into quadratic string work.
  // The note sits after the kept lines, so the joined text never ends in
  // whitespace here and the computed length is exact.
  const fixed = head.reduce((s, l) => s + l.length, 0)
    + tail.reduce((s, l) => s + l.length, 0);
  const prefix = [0];
  for (const line of body) prefix.push(prefix[prefix.length - 1] + line.length);
  const suffixNonEmpty = new Array(body.length + 1).fill(0);
  for (let i = body.length - 1; i >= 0; i--)
    suffixNonEmpty[i] = suffixNonEmpty[i + 1] + (body[i].trim() ? 1 : 0);
  for (let kept = body.length - 1; kept >= 0; kept--) {
    const lines = head.length + kept + 1 + tail.length;
    const length = fixed + prefix[kept]
      + note(Math.max(suffixNonEmpty[kept], 1)).length + lines - 1;
    if (length <= SHARE_PLAN_MAX_CHARS)
      return [...head, ...body.slice(0, kept),
        note(Math.max(suffixNonEmpty[kept], 1)), ...tail].join('\n').trimEnd();
  }
  return [...head, note(Math.max(suffixNonEmpty[0], 1)), ...tail].join('\n').trimEnd();
}

export function buildMealPlanText({plan = [], totalPiasters = null, budgetPiasters = null, people = null, asOf = '', lang = 'ar', nameOf, mealOf, dayOf, moneyOf} = {}) {
  const ar = lang === 'ar';
  const slots = (Array.isArray(plan) ? plan : []).filter(s => s && typeof s === 'object');

  const head = [
    ar ? '*خطة وجبات كفّيني*' : '*Kaffini meal plan*',
    ar
      ? 'أسعار افتراضية من تجربة داخلية — مش أسعار سوق حقيقية، ومش خطة غذائية.'
      : 'Fictional prices from an internal lab — not real market prices, and not a nutrition plan.',
  ];
  const fixtureDate = planClean(asOf, 40);
  if (fixtureDate) head.push((ar ? 'تاريخ المثال: ' : 'Fixture date: ') + fixtureDate);

  if (slots.length) {
    const dates = [...new Set(slots.map(s => planClean(s.date, 40)).filter(Boolean))];
    const isoDates = dates.filter(d => /^\d{4}-\d{2}-\d{2}$/.test(d)).sort();
    const range = isoDates.length > 1
      ? (ar ? 'من ' + isoDates[0] + ' إلى ' + isoDates[isoDates.length - 1]
            : isoDates[0] + ' to ' + isoDates[isoDates.length - 1])
      : '';
    const dayCount = Math.max(dates.length, 1);
    const summary = ar
      ? planArCount(slots.length, 'وجبة واحدة', 'وجبتان', 'وجبات', 'وجبة')
        + ' في ' + planArCount(dayCount, 'يوم واحد', 'يومان', 'أيام', 'يومًا')
      : slots.length + (slots.length === 1 ? ' meal' : ' meals')
        + ' over ' + dayCount + (dayCount === 1 ? ' day' : ' days');
    head.push([range, summary].filter(Boolean).join(' · '));
  }
  if (Number.isInteger(people) && people > 0)
    head.push((ar ? 'الأشخاص: ' : 'People: ') + people);

  const body = [];
  if (!slots.length) {
    body.push('', ar ? 'مفيش خطة وجبات قابلة للحساب.' : 'No computable meal plan.');
  } else {
    body.push('————————');
    let prev = null;
    for (const slot of slots) {
      if (slot.date !== prev) {
        if (prev !== null) body.push('');
        body.push('*' + planLabel(dayOf, slot.date, 60) + '*');
        prev = slot.date;
      }
      const servingsOk = Number.isInteger(slot.servings) && slot.servings > 0;
      let text = '· ' + planLabel(mealOf, slot.meal, 40) + ': ' + planLabel(nameOf, slot.recipe);
      if (servingsOk)
        text += ' (' + slot.servings + (ar ? ' حصة' : slot.servings === 1 ? ' serving' : ' servings') + ')';
      // Reused servings are a modelled figure: label them, and never print
      // a count that cannot fit inside the servings it claims to be part of.
      if (Number.isInteger(slot.reusedServings) && slot.reusedServings > 0
          && (!servingsOk || slot.reusedServings <= slot.servings)) {
        text += ' — ' + (ar
          ? 'فيها ' + slot.reusedServings + ' حصة من طبخة سابقة (افتراضي)'
          : 'includes ' + slot.reusedServings + ' modeled reused servings');
      }
      body.push(text);
    }
  }

  const tail = [];
  // Never print a total/budget that is not an exact non-negative integer
  // number of piasters (no NaN, no negative invented figures).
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
  if (totalOk && Number.isInteger(people) && people > 1 && totalPiasters % people === 0)
    tail.push((ar ? 'للفرد (افتراضي): ' : 'Per person (fictional): ')
      + planMoney(moneyOf, totalPiasters / people));
  if (tail.length) tail.unshift('————————');
  return planFit(head, body, tail, ar);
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
// is collapsed so a name cannot forge a row, and a leading = + - @ | % is
// apostrophe-prefixed so a name or a money string can never execute as a
// spreadsheet formula. Row types are stable English tokens (meal/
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
  const text = String(value ?? '')
    .replace(/[\u0000-\u001F\u007F-\u009F\u061C\u200B-\u200F\u202A-\u202E\u2066-\u2069\uFEFF]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  const chars = Array.from(text);
  return chars.length > max ? chars.slice(0, max - 1).join('').trimEnd() + '…' : text;
}

function planCsvLabel(fn, id, max) {
  let value;
  try { value = typeof fn === 'function' ? fn(id) : undefined; } catch { value = undefined; }
  return planCsvClean(value ?? id, max) || planCsvClean(id, max);
}

function planCsvMoney(moneyOf, piasters) {
  let value;
  try { value = typeof moneyOf === 'function' ? moneyOf(piasters) : undefined; } catch { value = undefined; }
  return planCsvClean(value ?? piasters, 40);
}

function planCsvCell(value) {
  let text = String(value ?? '');
  if (/^[=+\-@|%]/.test(text)) text = "'" + text;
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
  const iso = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.test(date) ? '-' + date : '';
  return 'kaffini-meal-plan-fictional' + iso + '.csv';
}

export function buildMealPlanCsv({plan = [], totalPiasters = null, budgetPiasters = null, people = null, asOf = '', lang = 'ar', nameOf, mealOf, dayOf, moneyOf} = {}) {
  const ar = lang === 'ar';
  const slots = (Array.isArray(plan) ? plan : []).filter(s => s && typeof s === 'object');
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
        const servingsOk = Number.isInteger(slot.servings) && slot.servings > 0;
        // Same rule as the text share: never export a reused count that
        // cannot fit inside the servings it claims to be part of.
        const reusedOk = Number.isInteger(slot.reusedServings) && slot.reusedServings >= 0
          && (!servingsOk || slot.reusedServings <= slot.servings);
        return ['meal', planCsvClean(slot.date, 40), planCsvLabel(dayOf, slot.date, 60),
          planCsvLabel(mealOf, slot.meal, 40), planCsvLabel(nameOf, slot.recipe),
          servingsOk ? slot.servings : '', reusedOk ? slot.reusedServings : '',
          '', '', basis];
      });
    }
  }

  const tail = [];
  const summary = (type, label, piasters) => tail.push(planCsvRow(
    [type, '', '', '', label, '', '', piasters, planCsvMoney(moneyOf, piasters), basis]));
  if (Number.isInteger(people) && people > 0) {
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
  if (totalOk && Number.isInteger(people) && people > 1 && totalPiasters % people === 0)
    summary('per_person', ar ? 'للفرد (افتراضي)' : 'Per person (fictional)',
      totalPiasters / people);
  return planCsvFit(header, middle, middleTotal, tail, omittedRowOf);
}
