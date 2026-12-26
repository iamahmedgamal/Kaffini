// Pure text builder for sharing/copying the shopping receipt.
// Prices in this prototype are fictional fixtures; the disclaimer travels
// with the text so a shared list can never read as real market prices.
//
// WhatsApp-friendly plain text: *bold* title/store/total lines, ☑/☐ tick
// state with a progress summary, and reconciliation equations that are only
// printed when the arithmetic actually reconciles. Interpolated values are
// sanitized (no newlines, WhatsApp markdown, or bidi controls can be
// injected through a name) and length-capped; an over-long list is
// truncated in the middle so the disclaimer and the fictional total always
// survive. Helper names are list-prefixed: build-demo.mjs concatenates this
// module with share-plan.mjs into one scope. The CSV export builder at
// the bottom follows the same rules for spreadsheet files.
export const SHARE_LIST_MAX_CHARS = 3500;

const listValidMoney = p => Number.isInteger(p) && p >= 0;

function listClean(value, max = 80) {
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
function listLabel(fn, id, max) {
  let value;
  try { value = typeof fn === 'function' ? fn(id) : undefined; } catch { value = undefined; }
  return listClean(value ?? id, max) || listClean(id, max);
}

function listMoney(moneyOf, piasters) {
  let value;
  try { value = typeof moneyOf === 'function' ? moneyOf(piasters) : undefined; } catch { value = undefined; }
  return listClean(value ?? piasters, 40);
}

// Arabic counted nouns: 1 / 2 / 3-10 / 11+ take different forms.
function listArCount(n, one, two, few, many) {
  if (n === 1) return one;
  if (n === 2) return two;
  return n + ' ' + (n >= 3 && n <= 10 ? few : many);
}

function listFit(head, body, tail, ar) {
  const full = [...head, ...body, ...tail].join('\n').trimEnd();
  if (full.length <= SHARE_LIST_MAX_CHARS) return full;
  const note = omitted => ar
    ? '…اتحذف ' + listArCount(omitted, 'سطر واحد', 'سطران', 'أسطر', 'سطرًا') + ' عشان طول الرسالة.'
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
    if (length <= SHARE_LIST_MAX_CHARS)
      return [...head, ...body.slice(0, kept),
        note(Math.max(suffixNonEmpty[kept], 1)), ...tail].join('\n').trimEnd();
  }
  return [...head, note(Math.max(suffixNonEmpty[0], 1)), ...tail].join('\n').trimEnd();
}

export function buildShoppingListText({carts = [], totalPiasters = null, asOf = '', lang = 'ar', nameOf, unitOf, moneyOf, picked = new Set()} = {}) {
  const ar = lang === 'ar';
  const safeCarts = (Array.isArray(carts) ? carts : []).filter(c => c && typeof c === 'object');
  let pickedSet;
  try { pickedSet = picked instanceof Set ? picked : new Set(picked ?? []); }
  catch { pickedSet = new Set(); }

  const head = [
    ar ? '*قائمة شراء كفّيني*' : '*Kaffini shopping list*',
    ar
      ? 'أسعار افتراضية من تجربة داخلية — مش أسعار سوق حقيقية.'
      : 'Fictional prices from an internal lab — not real market prices.',
  ];
  const fixtureDate = listClean(asOf, 40);
  if (fixtureDate) head.push((ar ? 'تاريخ المثال: ' : 'Fixture date: ') + fixtureDate);

  if (!safeCarts.length) {
    head.push('', ar
      ? 'كل المكونات المطلوبة متغطية من الموجود عندك.'
      : 'All requirements are covered by your pantry.');
    return head.join('\n');
  }

  const cartLines = safeCarts.map(c => (Array.isArray(c.lines) ? c.lines : [])
    .filter(l => l && typeof l === 'object'));
  const itemCount = cartLines.reduce((s, lines) => s + lines.length, 0);
  // Only ticks that match a line actually in the list count toward progress;
  // stale keys from an earlier plan must not inflate it.
  const ticked = safeCarts.reduce((s, cart, i) =>
    s + cartLines[i].filter(l => pickedSet.has(cart.store + ':' + l.ingredient)).length, 0);

  const summary = ar
    ? listArCount(itemCount, 'صنف واحد', 'صنفان', 'أصناف', 'صنفًا')
      + ' من ' + listArCount(safeCarts.length, 'متجر افتراضي واحد', 'متجران افتراضيان', 'متاجر افتراضية', 'متجرًا افتراضيًا')
    : itemCount + (itemCount === 1 ? ' item' : ' items')
      + ' from ' + safeCarts.length + (safeCarts.length === 1 ? ' fictional store' : ' fictional stores');
  const progress = itemCount === 0 ? ''
    : ticked === itemCount
      ? (ar ? 'علّمت ' + ticked + ' من ' + itemCount + ' — خلصت القائمة ✓'
            : 'Ticked ' + ticked + ' of ' + itemCount + ' — list complete ✓')
      : (ar ? 'علّمت ' + ticked + ' من ' + itemCount + '، فاضل ' + (itemCount - ticked)
            : 'Ticked ' + ticked + ' of ' + itemCount + ', ' + (itemCount - ticked) + ' left');
  head.push(summary + (progress ? ' · ' + progress : ''), '————————');

  const body = [];
  safeCarts.forEach((cart, i) => {
    const store = cart.store === 'fixture_a' ? 'A' : cart.store === 'fixture_b' ? 'B'
      : listLabel(null, cart.store, 40);
    const storeHead = (ar ? 'متجر افتراضي ' : 'Fictional store ') + store
      + (listValidMoney(cart.totalPiasters) ? ' — ' + listMoney(moneyOf, cart.totalPiasters) : '');
    body.push('*' + storeHead + '*');
    for (const line of cartLines[i]) {
      const mark = pickedSet.has(cart.store + ':' + line.ingredient) ? '☑' : '☐';
      let text = mark + ' ' + listLabel(nameOf, line.ingredient);
      if (Number.isInteger(line.packs) && line.packs > 0
          && Number.isFinite(line.packAmount) && line.packAmount > 0) {
        text += ' — ' + (ar ? 'هتشتري ' : 'buy ') + line.packs + ' × ' + line.packAmount
          + ' ' + listLabel(unitOf, line.unit, 24);
      }
      if (listValidMoney(line.costPiasters))
        text += ' · ' + listMoney(moneyOf, line.costPiasters);
      if (Number.isFinite(line.unused) && line.unused > 0)
        text += (ar ? ' · هيتبقى ' : ' · surplus ') + line.unused + ' ' + listLabel(unitOf, line.unit, 24);
      body.push(text);
    }
    const subtotalOk = listValidMoney(cart.subtotalPiasters);
    const deliveryOk = listValidMoney(cart.deliveryPiasters);
    if (subtotalOk || deliveryOk) {
      body.push([
        subtotalOk ? (ar ? 'قيمة المشتريات الافتراضية: ' : 'Fictional basket subtotal: ')
          + listMoney(moneyOf, cart.subtotalPiasters) : '',
        deliveryOk ? (ar ? 'توصيل افتراضي: ' : 'Fictional delivery: ')
          + listMoney(moneyOf, cart.deliveryPiasters) : '',
      ].filter(Boolean).join(' · '));
    }
    // Reconciliation is printed only when it is true: a shared equation that
    // does not add up would be worse than no equation at all.
    if (subtotalOk && deliveryOk && listValidMoney(cart.totalPiasters)
        && cart.subtotalPiasters + cart.deliveryPiasters === cart.totalPiasters) {
      body.push((ar ? 'الحساب الافتراضي: ' : 'Fictional math: ')
        + listMoney(moneyOf, cart.subtotalPiasters) + ' + '
        + listMoney(moneyOf, cart.deliveryPiasters) + ' = '
        + listMoney(moneyOf, cart.totalPiasters));
    }
    if (subtotalOk && cartLines[i].length
        && cartLines[i].every(l => listValidMoney(l.costPiasters))
        && cartLines[i].reduce((s, l) => s + l.costPiasters, 0) !== cart.subtotalPiasters) {
      body.push(ar
        ? 'ملحوظة: مجموع الأصناف لا يساوي قيمة المشتريات الافتراضية.'
        : 'Note: the items do not add up to the fictional basket subtotal.');
    }
    body.push('');
  });
  while (body.length && body[body.length - 1] === '') body.pop();

  const tail = [];
  // Same fictional label as the shared plan total; never print a total that
  // is not an exact non-negative integer number of piasters.
  if (listValidMoney(totalPiasters)) {
    const cartTotalsOk = safeCarts.every(c => listValidMoney(c.totalPiasters));
    const cartsSum = cartTotalsOk ? safeCarts.reduce((s, c) => s + c.totalPiasters, 0) : null;
    if (safeCarts.length > 1 && cartsSum === totalPiasters) {
      tail.push((ar ? 'مجموع المتاجر الافتراضية: ' : 'Fictional stores combined: ')
        + safeCarts.map(c => listMoney(moneyOf, c.totalPiasters)).join(' + ')
        + ' = ' + listMoney(moneyOf, totalPiasters));
    } else if (cartsSum !== null && cartsSum !== totalPiasters) {
      tail.push(ar
        ? 'ملحوظة: الإجمالي الافتراضي لا يساوي مجموع المتاجر الافتراضية.'
        : 'Note: the fictional total does not equal the sum of the fictional stores.');
    }
    tail.push('*' + (ar ? 'إجمالي الشراء الافتراضي: ' : 'Fictional checkout total: ')
      + listMoney(moneyOf, totalPiasters) + '*');
  }
  if (tail.length) tail.unshift('————————');
  return listFit(head, body, tail, ar);
}

// ---- CSV export (round 5 lane E) ----
// Same fictional-price rule, stronger: the disclaimer is a price_basis
// column repeated on EVERY data row, so even a single copied row can never
// read as a real market price. Pure builder, no web wiring here (lane C
// owns download/share UI). Output is RFC 4180 CSV: CRLF rows, quoted cells
// where needed, and a UTF-8 BOM so Arabic opens correctly in Excel.
// Cells are sanitized for spreadsheets, not WhatsApp: commas/quotes in a
// name are preserved and quoted, but control/bidi characters are stripped,
// whitespace (including newlines) is collapsed so a name cannot forge a
// row, and a leading = + - @ | % is apostrophe-prefixed so a name or a
// money string can never execute as a spreadsheet formula. Row types are
// stable English tokens (item/subtotal/delivery/store_total/
// checkout_total/note/omitted) in both languages; headers and labels are
// localized. Money appears twice: exact integer piasters for machines and
// the caller's formatted string for humans; invalid money is an empty
// cell, never NaN or an invented figure. Caps: at most
// SHARE_LIST_CSV_MAX_ROWS data rows and SHARE_LIST_CSV_MAX_CHARS chars;
// overflow drops middle rows, states how many were omitted, and always
// keeps the header, the disclaimer column, and the fictional checkout
// total. Only the first capped prefix of rows is ever built as strings,
// so a huge input is counted numerically, not materialized.
export const SHARE_LIST_CSV_MAX_ROWS = 500;
export const SHARE_LIST_CSV_MAX_CHARS = 40000;

function listCsvClean(value, max = 80) {
  const text = String(value ?? '')
    .replace(/[\u0000-\u001F\u007F-\u009F\u061C\u200B-\u200F\u202A-\u202E\u2066-\u2069\uFEFF]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  const chars = Array.from(text);
  return chars.length > max ? chars.slice(0, max - 1).join('').trimEnd() + '…' : text;
}

function listCsvLabel(fn, id, max) {
  let value;
  try { value = typeof fn === 'function' ? fn(id) : undefined; } catch { value = undefined; }
  return listCsvClean(value ?? id, max) || listCsvClean(id, max);
}

function listCsvMoney(moneyOf, piasters) {
  let value;
  try { value = typeof moneyOf === 'function' ? moneyOf(piasters) : undefined; } catch { value = undefined; }
  return listCsvClean(value ?? piasters, 40);
}

function listCsvCell(value) {
  let text = String(value ?? '');
  if (/^[=+\-@|%]/.test(text)) text = "'" + text;
  return /[",\r\n]/.test(text) ? '"' + text.replace(/"/g, '""') + '"' : text;
}

const listCsvRow = cells => cells.map(listCsvCell).join(',');

// header + candidate middle rows (already capped prefix) + tail, given the
// true middle count. Returns BOM + CRLF-terminated rows within both caps.
function listCsvFit(header, middle, middleTotal, tail, omittedRowOf) {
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
      && middle.length + tail.length <= SHARE_LIST_CSV_MAX_ROWS
      && lengthOf(middle.length, 0) <= SHARE_LIST_CSV_MAX_CHARS) return render(middle.length, 0);
  let kept = Math.min(middle.length, SHARE_LIST_CSV_MAX_ROWS - tail.length - 1);
  while (kept > 0 && lengthOf(kept, middleTotal - kept) > SHARE_LIST_CSV_MAX_CHARS) kept--;
  return render(kept, middleTotal - kept);
}

export function shoppingListCsvFilename(asOf = '') {
  const date = listCsvClean(asOf, 40);
  const iso = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.test(date) ? '-' + date : '';
  return 'kaffini-shopping-list-fictional' + iso + '.csv';
}

export function buildShoppingListCsv({carts = [], totalPiasters = null, asOf = '', lang = 'ar', nameOf, unitOf, moneyOf, picked = new Set()} = {}) {
  const ar = lang === 'ar';
  const safeCarts = (Array.isArray(carts) ? carts : []).filter(c => c && typeof c === 'object');
  let pickedSet;
  try { pickedSet = picked instanceof Set ? picked : new Set(picked ?? []); }
  catch { pickedSet = new Set(); }
  const fixtureDate = listCsvClean(asOf, 40);
  const basis = (ar
    ? 'أسعار افتراضية — مش أسعار سوق حقيقية'
    : 'Fictional prices — not real market prices')
    + (fixtureDate ? (ar ? ' (تاريخ المثال: ' : ' (fixture date: ') + fixtureDate + ')' : '');
  const header = listCsvRow(ar
    ? ['نوع السطر', 'المتجر الافتراضي', 'الصنف', 'تم الشراء', 'عدد العبوات', 'حجم العبوة',
       'الوحدة', 'الفائض', 'التكلفة الافتراضية (قرش)', 'التكلفة الافتراضية', 'أساس السعر']
    : ['row_type', 'fictional_store', 'item', 'ticked', 'packs', 'pack_amount',
       'unit', 'surplus', 'fictional_cost_piasters', 'fictional_cost', 'price_basis']);
  const omittedRowOf = omitted => listCsvRow(['omitted', '',
    ar ? 'اتحذف ' + listArCount(omitted, 'سطر واحد', 'سطران', 'أسطر', 'سطرًا') + ' عشان حد التصدير.'
       : omitted + (omitted === 1 ? ' row' : ' rows') + ' omitted due to the export limit.',
    '', '', '', '', '', '', '', basis]);

  if (!safeCarts.length) {
    // Mirror the text share: pantry-covered, never a zero-price total row.
    const note = listCsvRow(['note', '',
      ar ? 'كل المكونات المطلوبة متغطية من الموجود عندك.'
         : 'All requirements are covered by your pantry.',
      '', '', '', '', '', '', '', basis]);
    return listCsvFit(header, [note], 1, [], omittedRowOf);
  }

  const middle = [];
  let middleTotal = 0;
  // Lazy: rows past the cap are counted, never built (no label/money
  // callbacks run for rows that cannot appear in the export).
  const push = makeCells => {
    middleTotal++;
    if (middle.length < SHARE_LIST_CSV_MAX_ROWS) middle.push(listCsvRow(makeCells()));
  };
  for (const cart of safeCarts) {
    const lines = (Array.isArray(cart.lines) ? cart.lines : [])
      .filter(l => l && typeof l === 'object');
    const store = cart.store === 'fixture_a' ? 'A' : cart.store === 'fixture_b' ? 'B'
      : listCsvLabel(null, cart.store, 40);
    for (const line of lines) {
      const packsOk = Number.isInteger(line.packs) && line.packs > 0;
      const amountOk = Number.isFinite(line.packAmount) && line.packAmount > 0;
      push(() => ['item', store, listCsvLabel(nameOf, line.ingredient),
        pickedSet.has(cart.store + ':' + line.ingredient) ? (ar ? 'نعم' : 'yes') : (ar ? 'لا' : 'no'),
        packsOk ? line.packs : '', amountOk ? line.packAmount : '',
        packsOk && amountOk ? listCsvLabel(unitOf, line.unit, 24) : '',
        Number.isFinite(line.unused) && line.unused >= 0 ? line.unused : '',
        listValidMoney(line.costPiasters) ? line.costPiasters : '',
        listValidMoney(line.costPiasters) ? listCsvMoney(moneyOf, line.costPiasters) : '',
        basis]);
    }
    const summary = (type, label, piasters) => push(() => [type, store, label,
      '', '', '', '', '', piasters, listCsvMoney(moneyOf, piasters), basis]);
    if (listValidMoney(cart.subtotalPiasters))
      summary('subtotal', ar ? 'قيمة المشتريات الافتراضية' : 'Fictional basket subtotal',
        cart.subtotalPiasters);
    if (listValidMoney(cart.deliveryPiasters))
      summary('delivery', ar ? 'توصيل افتراضي' : 'Fictional delivery', cart.deliveryPiasters);
    if (listValidMoney(cart.totalPiasters))
      summary('store_total', ar ? 'إجمالي المتجر الافتراضي' : 'Fictional store total',
        cart.totalPiasters);
    // Same honesty rule as the text share: flag arithmetic that does not
    // reconcile instead of letting the export imply that it does.
    if (listValidMoney(cart.subtotalPiasters) && lines.length
        && lines.every(l => listValidMoney(l.costPiasters))
        && lines.reduce((s, l) => s + l.costPiasters, 0) !== cart.subtotalPiasters) {
      push(() => ['note', store,
        ar ? 'ملحوظة: مجموع الأصناف لا يساوي قيمة المشتريات الافتراضية.'
           : 'Note: the items do not add up to the fictional basket subtotal.',
        '', '', '', '', '', '', '', basis]);
    }
  }
  if (!middleTotal) {
    push(() => ['note', '', ar ? 'مفيش أصناف في القائمة.' : 'No items in the list.',
      '', '', '', '', '', '', '', basis]);
  }

  const tail = [];
  if (listValidMoney(totalPiasters)) {
    const cartTotalsOk = safeCarts.every(c => listValidMoney(c.totalPiasters));
    if (cartTotalsOk
        && safeCarts.reduce((s, c) => s + c.totalPiasters, 0) !== totalPiasters) {
      tail.push(listCsvRow(['note', '',
        ar ? 'ملحوظة: الإجمالي الافتراضي لا يساوي مجموع المتاجر الافتراضية.'
           : 'Note: the fictional total does not equal the sum of the fictional stores.',
        '', '', '', '', '', '', '', basis]));
    }
    tail.push(listCsvRow(['checkout_total', '',
      ar ? 'إجمالي الشراء الافتراضي' : 'Fictional checkout total',
      '', '', '', '', '', totalPiasters, listCsvMoney(moneyOf, totalPiasters), basis]));
  }
  return listCsvFit(header, middle, middleTotal, tail, omittedRowOf);
}
