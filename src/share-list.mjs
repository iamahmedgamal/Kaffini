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
// module with share-plan.mjs into one scope.
export const SHARE_LIST_MAX_CHARS = 3500;

const listValidMoney = p => Number.isInteger(p) && p >= 0;

function listClean(value, max = 80) {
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
  const kept = [...body];
  const note = omitted => ar
    ? '…اتحذف ' + listArCount(omitted, 'سطر واحد', 'سطران', 'أسطر', 'سطرًا') + ' عشان طول الرسالة.'
    : '…' + omitted + (omitted === 1 ? ' line' : ' lines') + ' omitted to keep the message short.';
  let text = '';
  while (kept.length) {
    const omitted = body.slice(kept.length).filter(line => line.trim()).length;
    text = [...head, ...kept, note(Math.max(omitted, 1)), ...tail].join('\n').trimEnd();
    if (text.length <= SHARE_LIST_MAX_CHARS) return text;
    kept.pop();
  }
  const omitted = body.filter(line => line.trim()).length;
  return [...head, note(Math.max(omitted, 1)), ...tail].join('\n').trimEnd();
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
