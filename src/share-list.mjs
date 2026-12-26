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

// Safe integers only: an unsafe integer (or 1e21) cannot be stated
// exactly, and float addition on it can print a false equation such as
// 9007199254740992 + 1 = 9007199254740992.
const listValidMoney = p => Number.isSafeInteger(p) && p >= 0;
const listValidCount = n => Number.isSafeInteger(n) && n > 0;
const listValidAmount = (n, allowZero = false) =>
  typeof n === 'number' && Number.isFinite(n) && n <= Number.MAX_SAFE_INTEGER
  && (allowZero ? n >= 0 : n > 0);
// Accept BCP-47-ish Arabic tags ('ar-EG', 'AR'), not only bare 'ar', so
// the disclaimer never silently switches language on a locale tag.
// Hostile-input boundary (round 8): options, carts/lines/slots and
// callback results are snapshotted through getters that may throw,
// Symbols and objects whose toString throws. Builders must degrade to
// the fictional-labelled empty/partial output, never crash a share.
function listSafeString(value) {
  if (value === null || value === undefined) return '';
  try { return typeof value === 'symbol' ? '' : String(value); } catch { return ''; }
}
function listGet(obj, key) { try { return obj?.[key]; } catch { return undefined; } }
function listOpts(options) {
  return options && (typeof options === 'object' || typeof options === 'function') ? options : {};
}
function* listIter(value) {
  let arr; try { arr = Array.isArray(value) ? value : []; } catch { arr = []; }
  const len = listGet(arr, 'length');
  const n = Number.isSafeInteger(len) && len > 0 ? len : 0;
  for (let i = 0; i < n; i++) yield listGet(arr, i);
}
const listIsAr = lang => /^(?:ar|ara|arb)(?:[-_]|$)/i.test(listSafeString(lang).trim());

function listClean(value, max = 80) {
  // Bound the work before sanitizing: a hostile label must not make the
  // cleaner scan megabytes only to keep 80 characters. Invisible and
  // tag/variation characters are stripped alongside bidi controls, and
  // lone surrogates (including one created by the bound) never survive.
  const raw = listSafeString(value);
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
function listLabel(fn, id, max) {
  let value;
  try { value = typeof fn === 'function' ? fn(id) : undefined; } catch { value = undefined; }
  return listClean(value ?? id, max) || listClean(id, max) || '—';
}

function listMoney(moneyOf, piasters) {
  let value;
  try { value = typeof moneyOf === 'function' ? moneyOf(piasters) : undefined; } catch { value = undefined; }
  // A formatter returning blank/markdown-only text must not leave a
  // total with no figure: fall back to the exact piasters.
  return listClean(value ?? piasters, 40) || String(piasters);
}

// Human amount without float noise or exponent notation: 0.1 + 0.2
// prints 0.3 and 1e-7 prints 0.0000001, never 0.30000000000000004/1e-7.
function listAmount(value) {
  if (Number.isSafeInteger(value)) return String(value);
  const text = value.toPrecision(12);
  if (!/[eE]/.test(text)) return text.replace(/\.?0+$/, '');
  const [mantissa, exponent] = text.split(/[eE]/);
  const digits = mantissa.replace('.', '').replace(/0+$/, '') || '0';
  const point = mantissa.split('.')[0].length + Number(exponent);
  if (point <= 0) return '0.' + '0'.repeat(-point) + digits;
  if (point >= digits.length) return digits + '0'.repeat(point - digits.length);
  return digits.slice(0, point) + '.' + digits.slice(point);
}

// Exact sum checks for non-negative safe integers without ever forming
// an unsafe partial sum: compare against the remainder instead.
function listSumEquals(values, target) {
  let rest = target;
  for (const value of values) {
    if (value > rest) return false;
    rest -= value;
  }
  return rest === 0;
}

function listLinesMismatch(lines, subtotalPiasters) {
  if (!Array.isArray(lines)) return false;
  let count = 0, allValid = true, exceeds = false, rest = subtotalPiasters;
  for (const line of lines) {
    if (!line || typeof line !== 'object') continue;
    count++;
    if (!listValidMoney(line.costPiasters)) { allValid = false; continue; }
    if (exceeds) continue;
    if (line.costPiasters > rest) exceeds = true;
    else rest -= line.costPiasters;
  }
  return count > 0 && allValid && (exceeds || rest !== 0);
}

function listCartsSumEquals(carts, target) {
  let rest = target;
  for (const cart of carts) {
    if (cart.totalPiasters > rest) return false;
    rest -= cart.totalPiasters;
  }
  return rest === 0;
}

function listStoreMismatch(cart) {
  return listValidMoney(cart.subtotalPiasters) && listValidMoney(cart.deliveryPiasters)
    && listValidMoney(cart.totalPiasters)
    && !listSumEquals([cart.subtotalPiasters, cart.deliveryPiasters], cart.totalPiasters);
}

// Arabic counted nouns: 1 / 2 / 3-10 / 11+ take different forms.
function listArCount(n, one, two, few, many) {
  if (n === 1) return one;
  if (n === 2) return two;
  const r = n % 100;
  return n + ' ' + (r >= 3 && r <= 10 ? few : many);
}

// body is a prefix of the full body (built lazily, see below) and
// bodyNonEmptyTotal is the non-empty line count of the whole body, so
// the omitted count stays exact without materializing every line.
function listFit(head, body, tail, ar, bodyNonEmptyTotal = null) {
  const prefix = [0];
  const prefixNonEmpty = [0];
  for (const line of body) {
    prefix.push(prefix[prefix.length - 1] + line.length);
    prefixNonEmpty.push(prefixNonEmpty[prefixNonEmpty.length - 1] + (line.trim() ? 1 : 0));
  }
  const totalNonEmpty = bodyNonEmptyTotal ?? prefixNonEmpty[body.length];
  const omittedAt = kept => totalNonEmpty - prefixNonEmpty[kept];
  const full = [...head, ...body, ...tail].join('\n').trimEnd();
  if (omittedAt(body.length) === 0 && full.length <= SHARE_LIST_MAX_CHARS) return full;
  const note = omitted => ar
    ? '…اتحذف ' + listArCount(omitted, 'سطر واحد', 'سطران', 'أسطر', 'سطرًا') + ' عشان طول الرسالة.'
    : '…' + omitted + (omitted === 1 ? ' line' : ' lines') + ' omitted to keep the message short.';
  // Largest kept prefix that fits, found by length arithmetic (prefix
  // sums) instead of re-joining the text per dropped line: a huge list
  // must not turn truncation into quadratic string work. The note sits
  // after the kept lines, so the joined text never ends in whitespace
  // here and the computed length is exact.
  const fixed = head.reduce((sum, l) => sum + l.length, 0)
    + tail.reduce((sum, l) => sum + l.length, 0);
  for (let kept = body.length; kept >= 0; kept--) {
    const lines = head.length + kept + 1 + tail.length;
    const length = fixed + prefix[kept]
      + note(Math.max(omittedAt(kept), 1)).length + lines - 1;
    if (length <= SHARE_LIST_MAX_CHARS)
      return [...head, ...body.slice(0, kept),
        note(Math.max(omittedAt(kept), 1)), ...tail].join('\n').trimEnd();
  }
  return [...head, note(Math.max(omittedAt(0), 1)), ...tail].join('\n').trimEnd();
}

// Snapshot carts/lines into plain objects once: a throwing or
// value-changing getter then cannot crash the builder or make the
// numeric pass and the body disagree about the same cart.
function listSnapshotCarts(carts) {
  const out = [];
  for (const cart of listIter(carts)) {
    if (!cart || typeof cart !== 'object') continue;
    const lines = [];
    for (const line of listIter(listGet(cart, 'lines'))) {
      if (!line || typeof line !== 'object') continue;
      lines.push({ingredient: listGet(line, 'ingredient'), packs: listGet(line, 'packs'),
        packAmount: listGet(line, 'packAmount'), unit: listGet(line, 'unit'),
        costPiasters: listGet(line, 'costPiasters'), unused: listGet(line, 'unused')});
    }
    out.push({store: listGet(cart, 'store'), lines,
      subtotalPiasters: listGet(cart, 'subtotalPiasters'),
      deliveryPiasters: listGet(cart, 'deliveryPiasters'),
      totalPiasters: listGet(cart, 'totalPiasters')});
  }
  return out;
}
function listPickedHas(pickedSet, cart, line) {
  try {
    return pickedSet.has(listSafeString(cart.store) + ':' + listSafeString(line.ingredient));
  } catch { return false; }
}
function listOptions(options) {
  const o = listOpts(options);
  const lang = listGet(o, 'lang');
  return {carts: listGet(o, 'carts') ?? [], totalPiasters: listGet(o, 'totalPiasters') ?? null,
    asOf: listGet(o, 'asOf') ?? '', lang: lang === undefined ? 'ar' : lang,
    nameOf: listGet(o, 'nameOf'), unitOf: listGet(o, 'unitOf'),
    moneyOf: listGet(o, 'moneyOf'), picked: listGet(o, 'picked') ?? new Set()};
}

export function buildShoppingListText(options) {
  const {carts, totalPiasters, asOf, lang, nameOf, unitOf, moneyOf, picked} = listOptions(options);
  const ar = listIsAr(lang);
  const safeCarts = listSnapshotCarts(carts);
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

  // Numeric pass only (no labels, no strings): counts for the header and
  // the exact non-empty body-line total the truncation note needs. Only
  // ticks that match a line actually in the list count toward progress;
  // stale keys from an earlier plan must not inflate it.
  let itemCount = 0, ticked = 0, bodyNonEmptyTotal = 0;
  for (const cart of safeCarts) {
    const lines = Array.isArray(cart.lines) ? cart.lines : [];
    let lineCount = 0;
    for (const line of lines) {
      if (!line || typeof line !== 'object') continue;
      lineCount++;
      if (listPickedHas(pickedSet, cart, line)) ticked++;
    }
    itemCount += lineCount;
    bodyNonEmptyTotal += 1 + lineCount
      + (listValidMoney(cart.subtotalPiasters) || listValidMoney(cart.deliveryPiasters) ? 1 : 0)
      + (listValidMoney(cart.subtotalPiasters) && listValidMoney(cart.deliveryPiasters)
          && listValidMoney(cart.totalPiasters) ? 1 : 0)
      + (listValidMoney(cart.subtotalPiasters) && listLinesMismatch(lines, cart.subtotalPiasters) ? 1 : 0);
  }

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

  // Build only the body prefix that can survive the cap: once the built
  // non-empty characters exceed it, no later line can be kept, so label
  // and money callbacks never run for lines that cannot appear (the
  // same laziness the CSV builder already had).
  const body = [];
  let bodyChars = 0, stopped = false;
  const pushBody = line => {
    body.push(line);
    if (line.trim()) bodyChars += line.length;
    if (bodyChars > SHARE_LIST_MAX_CHARS) stopped = true;
  };
  for (const cart of safeCarts) {
    if (stopped) break;
    const store = cart.store === 'fixture_a' ? 'A' : cart.store === 'fixture_b' ? 'B'
      : listLabel(null, cart.store, 40);
    const storeHead = (ar ? 'متجر افتراضي ' : 'Fictional store ') + store
      + (listValidMoney(cart.totalPiasters) ? ' — ' + listMoney(moneyOf, cart.totalPiasters) : '');
    pushBody('*' + storeHead + '*');
    for (const line of (Array.isArray(cart.lines) ? cart.lines : [])) {
      if (stopped) break;
      if (!line || typeof line !== 'object') continue;
      const mark = listPickedHas(pickedSet, cart, line) ? '☑' : '☐';
      let text = mark + ' ' + listLabel(nameOf, line.ingredient);
      if (listValidCount(line.packs) && listValidAmount(line.packAmount)) {
        text += ' — ' + (ar ? 'هتشتري ' : 'buy ') + line.packs + ' × ' + listAmount(line.packAmount)
          + ' ' + listLabel(unitOf, line.unit, 24);
      }
      if (listValidMoney(line.costPiasters))
        text += ' · ' + listMoney(moneyOf, line.costPiasters);
      if (listValidAmount(line.unused))
        text += (ar ? ' · هيتبقى ' : ' · surplus ') + listAmount(line.unused) + ' ' + listLabel(unitOf, line.unit, 24);
      pushBody(text);
    }
    if (stopped) break;
    const subtotalOk = listValidMoney(cart.subtotalPiasters);
    const deliveryOk = listValidMoney(cart.deliveryPiasters);
    if (subtotalOk || deliveryOk) {
      pushBody([
        subtotalOk ? (ar ? 'قيمة المشتريات الافتراضية: ' : 'Fictional basket subtotal: ')
          + listMoney(moneyOf, cart.subtotalPiasters) : '',
        deliveryOk ? (ar ? 'توصيل افتراضي: ' : 'Fictional delivery: ')
          + listMoney(moneyOf, cart.deliveryPiasters) : '',
      ].filter(Boolean).join(' · '));
    }
    // Reconciliation is printed only when it is true: a shared equation that
    // does not add up would be worse than no equation at all. When it is
    // false, say so instead of letting the three figures imply it holds.
    if (!stopped && subtotalOk && deliveryOk && listValidMoney(cart.totalPiasters)) {
      pushBody(listSumEquals([cart.subtotalPiasters, cart.deliveryPiasters], cart.totalPiasters)
        ? (ar ? 'الحساب الافتراضي: ' : 'Fictional math: ')
          + listMoney(moneyOf, cart.subtotalPiasters) + ' + '
          + listMoney(moneyOf, cart.deliveryPiasters) + ' = '
          + listMoney(moneyOf, cart.totalPiasters)
        : (ar
          ? 'ملحوظة: قيمة المشتريات والتوصيل لا يساويان إجمالي المتجر الافتراضي.'
          : 'Note: the fictional basket subtotal plus delivery does not equal the fictional store total.'));
    }
    if (!stopped && subtotalOk && listLinesMismatch(cart.lines, cart.subtotalPiasters)) {
      pushBody(ar
        ? 'ملحوظة: مجموع الأصناف لا يساوي قيمة المشتريات الافتراضية.'
        : 'Note: the items do not add up to the fictional basket subtotal.');
    }
    if (!stopped) pushBody('');
  }
  if (!stopped) while (body.length && body[body.length - 1] === '') body.pop();

  const tail = [];
  // Same fictional label as the shared plan total; never print a total that
  // is not an exact non-negative safe-integer number of piasters.
  if (listValidMoney(totalPiasters)) {
    const cartTotalsOk = safeCarts.every(c => listValidMoney(c.totalPiasters));
    const cartsReconcile = cartTotalsOk
      && listCartsSumEquals(safeCarts, totalPiasters);
    if (safeCarts.length > 1 && cartsReconcile) {
      // The full equation lists every store, so with many stores it alone
      // could break the character cap; past a dozen stores (or a long
      // equation) state the verified sum compactly instead.
      const equation = safeCarts.length <= 12
        ? (ar ? 'مجموع المتاجر الافتراضية: ' : 'Fictional stores combined: ')
          + safeCarts.map(c => listMoney(moneyOf, c.totalPiasters)).join(' + ')
          + ' = ' + listMoney(moneyOf, totalPiasters)
        : '';
      tail.push(equation && equation.length <= 300 ? equation
        : (ar
          ? 'مجموع المتاجر الافتراضية (' + listArCount(safeCarts.length, 'متجر افتراضي واحد', 'متجران افتراضيان', 'متاجر افتراضية', 'متجرًا افتراضيًا') + ') = '
          : 'Fictional stores combined (' + safeCarts.length + ' fictional stores) = ')
          + listMoney(moneyOf, totalPiasters));
    } else if (cartTotalsOk && !cartsReconcile) {
      tail.push(ar
        ? 'ملحوظة: الإجمالي الافتراضي لا يساوي مجموع المتاجر الافتراضية.'
        : 'Note: the fictional total does not equal the sum of the fictional stores.');
    }
    tail.push('*' + (ar ? 'إجمالي الشراء الافتراضي: ' : 'Fictional checkout total: ')
      + listMoney(moneyOf, totalPiasters) + '*');
  }
  if (tail.length) tail.unshift('————————');
  return listFit(head, body, tail, ar, bodyNonEmptyTotal);
}

// Print/plain-text variant: identical fictional labelling and caps,
// without WhatsApp *bold* markers (asterisks on paper). Safe as a
// strip because every interpolated value already had '*' removed by
// listClean, so each remaining '*' is one of our own bold markers.
export function buildShoppingListPrintText(options) {
  return buildShoppingListText(options).replace(/\*/g, '');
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
// row, and a leading = + - @ | % ; is apostrophe-prefixed (the ; guards
// semicolon-delimiter spreadsheet locales) so a name or a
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
  const raw = listSafeString(value);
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

function listCsvLabel(fn, id, max) {
  let value;
  try { value = typeof fn === 'function' ? fn(id) : undefined; } catch { value = undefined; }
  return listCsvClean(value ?? id, max) || listCsvClean(id, max);
}

function listCsvMoney(moneyOf, piasters) {
  let value;
  try { value = typeof moneyOf === 'function' ? moneyOf(piasters) : undefined; } catch { value = undefined; }
  return listCsvClean(value ?? piasters, 40) || String(piasters);
}

function listCsvCell(value) {
  let text = String(value ?? '');
  if (/^[=+\-@|%;]/.test(text)) text = "'" + text;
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

// A real calendar date only: 2026-02-31 is not a fixture date, however
// ISO-shaped it looks. Leap years follow the Gregorian rule.
function listValidIsoDate(date) {
  const match = /^(\d{4})-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.exec(date);
  if (!match) return false;
  const year = Number(match[1]), month = Number(match[2]), day = Number(match[3]);
  const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  return day <= [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][month - 1];
}

export function shoppingListCsvFilename(asOf = '') {
  const date = listCsvClean(asOf, 40);
  const iso = listValidIsoDate(date) ? '-' + date : '';
  return 'kaffini-shopping-list-fictional' + iso + '.csv';
}

export function buildShoppingListCsv(options) {
  const {carts, totalPiasters, asOf, lang, nameOf, unitOf, moneyOf, picked} = listOptions(options);
  const ar = listIsAr(lang);
  const safeCarts = listSnapshotCarts(carts);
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
    const lines = Array.isArray(cart.lines) ? cart.lines : [];
    const store = cart.store === 'fixture_a' ? 'A' : cart.store === 'fixture_b' ? 'B'
      : listCsvLabel(null, cart.store, 40);
    for (const line of lines) {
      if (!line || typeof line !== 'object') continue;
      const packsOk = listValidCount(line.packs);
      const amountOk = listValidAmount(line.packAmount);
      push(() => ['item', store, listCsvLabel(nameOf, line.ingredient),
        listPickedHas(pickedSet, cart, line) ? (ar ? 'نعم' : 'yes') : (ar ? 'لا' : 'no'),
        packsOk ? line.packs : '', amountOk ? listAmount(line.packAmount) : '',
        packsOk && amountOk ? listCsvLabel(unitOf, line.unit, 24) : '',
        listValidAmount(line.unused, true) ? listAmount(line.unused) : '',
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
    if (listStoreMismatch(cart)) {
      push(() => ['note', store,
        ar ? 'ملحوظة: قيمة المشتريات والتوصيل لا يساويان إجمالي المتجر الافتراضي.'
           : 'Note: the fictional basket subtotal plus delivery does not equal the fictional store total.',
        '', '', '', '', '', '', '', basis]);
    }
    if (listValidMoney(cart.subtotalPiasters) && listLinesMismatch(lines, cart.subtotalPiasters)) {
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
        && !listCartsSumEquals(safeCarts, totalPiasters)) {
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
