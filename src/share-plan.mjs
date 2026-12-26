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
// share-list.mjs into one scope.
export const SHARE_PLAN_MAX_CHARS = 3500;

const planValidMoney = p => Number.isInteger(p) && p >= 0;

function planClean(value, max = 80) {
  const text = String(value ?? '')
    .replace(/[\u0000-\u001F\u007F\u202A-\u202E\u2066-\u2069]/g, ' ')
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
  const kept = [...body];
  const note = omitted => ar
    ? '…اتحذف ' + planArCount(omitted, 'سطر واحد', 'سطران', 'أسطر', 'سطرًا') + ' عشان طول الرسالة.'
    : '…' + omitted + (omitted === 1 ? ' line' : ' lines') + ' omitted to keep the message short.';
  let text = '';
  while (kept.length) {
    const omitted = body.slice(kept.length).filter(line => line.trim()).length;
    text = [...head, ...kept, note(Math.max(omitted, 1)), ...tail].join('\n').trimEnd();
    if (text.length <= SHARE_PLAN_MAX_CHARS) return text;
    kept.pop();
  }
  const omitted = body.filter(line => line.trim()).length;
  return [...head, note(Math.max(omitted, 1)), ...tail].join('\n').trimEnd();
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
