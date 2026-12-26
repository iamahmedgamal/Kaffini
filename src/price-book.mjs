// Pure price-book schema for Kaffini. This module never talks to a seller:
// it does no scraping and calls no API. Prices arrive already extracted
// (indirectly, by a separate extraction coordinator, the same way train /
// SuperJet fares are gathered) and this module only validates, ranks,
// labels and (de)serializes them.
//
// Provenance is the whole point. Every price carries its method:
//   extracted — read from a seller source by the coordinator (primary)
//   flyer     — read from a seller flyer, valid only inside its window
//   manual    — typed in by the user (secondary, never the default path)
//   fictional — invented placeholder, used ONLY where no real price exists
// A fictional price is never dressed as a seller price (a seller on a
// fictional entry is a validation error), a real price is never shown
// without its source and date, and a mixed basket must say it is mixed
// (summarizePriceBasis) — unlabelled mixing is refused, not rendered.
//
// Staleness auto-demotes: an extracted/manual price older than
// staleAfterDays (default 14) drops below every fresh real price and is
// labelled stale wherever it surfaces; a price past its expiry / flyer
// validity is excluded from selection entirely. Delivery fee and minimum
// order travel beside the price, never folded into it: unknown delivery
// is null, which is not the same fact as free delivery (0).
//
// Seller list is Kaffini's own. Apps are separate: a seller being
// boycotted in Rafeeq (e.g. Noon) does not bar it here (Ahmed, 2026-12-27).
// Top-level helper names are pb-prefixed because scripts/build-demo.mjs
// concatenates modules into one scope.

export const PRICE_BOOK_SCHEMA = 'kaffini-price-book-1';
export const PRICE_STALE_AFTER_DAYS = 14;
export const PRICE_BOOK_MAX_ENTRIES = 5000;

export const PRICE_SELLERS = Object.freeze([
  {id: 'amazon', ar: 'أمازون', en: 'Amazon'},
  {id: 'noon', ar: 'نون', en: 'Noon'},
  {id: 'carrefour', ar: 'كارفور', en: 'Carrefour'},
  {id: 'kheir_zaman', ar: 'خير زمان', en: 'Kheir Zaman'},
  {id: 'bim', ar: 'بيم', en: 'BIM'},
  {id: 'breadfast', ar: 'بريدفاست', en: 'Breadfast'},
  {id: 'talabat', ar: 'طلبات', en: 'Talabat'},
  {id: 'rabbit', ar: 'رابيت', en: 'Rabbit'},
  {id: 'instashop', ar: 'إنستاشوب', en: 'InstaShop'},
  {id: 'other', ar: 'بائع آخر', en: 'Other seller'},
].map((s) => Object.freeze(s)));

export const PRICE_METHODS = Object.freeze(['extracted', 'flyer', 'manual', 'fictional']);

const pbSellerById = new Map(PRICE_SELLERS.map((s) => [s.id, s]));
const pbMethodRank = {extracted: 0, flyer: 1, manual: 2, fictional: 3};
const pbUnits = new Set(['g', 'ml', 'unit']);
const pbDayMs = 86_400_000;

const pbIsObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const pbText = (v, max = 200) => {
  if (typeof v !== 'string') return null;
  const t = v.replace(/\s+/g, ' ').trim();
  return t && t.length <= max ? t : null;
};
const pbPiasters = (v) => (Number.isSafeInteger(v) && v >= 0 ? v : null);

// Strict calendar date: 'YYYY-MM-DD' or an ISO datetime whose date part is
// real (2026-02-30 is rejected, not rolled over). Returns UTC ms of the
// date part, or null. Times are dropped: price age is counted in days.
function pbDateMs(v) {
  if (typeof v !== 'string') return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})(?:[T ]\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})?)?$/.exec(v.trim());
  if (!m) return null;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const ms = Date.UTC(y, mo - 1, d);
  const back = new Date(ms);
  return back.getUTCFullYear() === y && back.getUTCMonth() === mo - 1 && back.getUTCDate() === d
    ? ms : null;
}
const pbDateStr = (ms) => new Date(ms).toISOString().slice(0, 10);

// Evidence URL: http(s) only, no embedded credentials, bounded length.
// Anything else (javascript:, data:, bare text) is not evidence.
function pbUrl(v) {
  if (typeof v !== 'string' || v.length > 2000) return null;
  let u;
  try { u = new URL(v.trim()); } catch { return null; }
  if ((u.protocol !== 'https:' && u.protocol !== 'http:') || u.username || u.password) return null;
  return u.href;
}

// Money from integer piasters, no float division (exact at any magnitude).
const pbMoney = (piasters, lang) => {
  const cents = piasters % 100;
  const pounds = (piasters - cents) / 100;
  return pounds + '.' + String(cents).padStart(2, '0') + (lang === 'ar' ? ' ج.م' : ' EGP');
};

// Validate + normalize one raw price entry. Never throws on bad data:
// returns {ok, entry, errors:[code,...]} and entry is null unless ok.
// Unknown fields are dropped (also keeps __proto__ & friends out).
//
// Entry shape (normalized):
// {id, ingredientId, sellerId, sellerName, branch, packAmount, packUnit,
//  pricePiasters, deliveryPiasters|null, minOrderPiasters|null,
//  provenance:{method, url|null, evidenceRef|null, extractedAt|null,
//              enteredAt|null, validFrom|null, validUntil|null,
//              expiresAt|null}}
// Dates normalize to 'YYYY-MM-DD'. extractedAt is the extraction date for
// extracted/flyer, enteredAt the typing date for manual; both may be
// supplied as `observedAt` on input. expiresAt is the last valid day.
export function normalizePriceEntry(raw) {
  const errors = [];
  if (!pbIsObj(raw)) return {ok: false, entry: null, errors: ['not_an_object']};
  const prov = pbIsObj(raw.provenance) ? raw.provenance : raw;
  const method = prov.method ?? raw.method ?? null;
  if (!PRICE_METHODS.includes(method)) errors.push('method_unknown');

  const ingredientId = pbText(raw.ingredientId, 100);
  if (!ingredientId) errors.push('ingredient_missing');

  const packAmount = typeof raw.packAmount === 'number' && Number.isFinite(raw.packAmount)
    && raw.packAmount > 0 ? raw.packAmount : null;
  if (packAmount === null) errors.push('pack_amount_invalid');
  const packUnit = pbUnits.has(raw.packUnit) ? raw.packUnit : null;
  if (!packUnit) errors.push('pack_unit_invalid');

  const pricePiasters = pbPiasters(raw.pricePiasters);
  if (pricePiasters === null) errors.push('price_invalid');
  else if (method !== 'fictional' && pricePiasters === 0) errors.push('price_zero_real');

  // Delivery / minimum: null = unknown, 0 = explicitly free / no minimum.
  const deliveryPiasters = raw.deliveryPiasters == null ? null : pbPiasters(raw.deliveryPiasters);
  if (raw.deliveryPiasters != null && deliveryPiasters === null) errors.push('delivery_invalid');
  const minOrderPiasters = raw.minOrderPiasters == null ? null : pbPiasters(raw.minOrderPiasters);
  if (raw.minOrderPiasters != null && minOrderPiasters === null) errors.push('min_order_invalid');

  let sellerId = null;
  let sellerName = pbText(raw.sellerName, 100);
  if (method === 'fictional') {
    if (raw.sellerId != null || sellerName) errors.push('fictional_seller_forbidden');
    sellerName = null;
  } else if (method) {
    if (typeof raw.sellerId === 'string' && pbSellerById.has(raw.sellerId)) {
      sellerId = raw.sellerId;
      if (sellerId === 'other' && !sellerName) errors.push('seller_name_missing');
    } else errors.push('seller_unknown');
  }
  const branch = raw.branch == null ? null : pbText(raw.branch, 100);
  if (raw.branch != null && !branch) errors.push('branch_invalid');

  const url = prov.url == null ? null : pbUrl(prov.url);
  if (prov.url != null && !url) errors.push('url_invalid');
  const evidenceRef = prov.evidenceRef == null ? null : pbText(prov.evidenceRef, 300);
  if (prov.evidenceRef != null && !evidenceRef) errors.push('evidence_ref_invalid');

  const dateField = (v, code) => {
    if (v == null) return null;
    const ms = pbDateMs(v);
    if (ms === null) errors.push(code);
    return ms === null ? null : pbDateStr(ms);
  };
  const observed = prov.observedAt ?? prov.extractedAt ?? prov.enteredAt ?? null;
  let extractedAt = null;
  let enteredAt = null;
  if (method === 'extracted' || method === 'flyer') {
    extractedAt = dateField(observed, 'extracted_at_invalid');
    if (!extractedAt && !errors.includes('extracted_at_invalid')) errors.push('extracted_at_missing');
    if (!url && !evidenceRef) errors.push('evidence_missing');
  } else if (method === 'manual') {
    enteredAt = dateField(observed, 'entered_at_invalid');
    if (!enteredAt && !errors.includes('entered_at_invalid')) errors.push('entered_at_missing');
  }
  const validFrom = dateField(prov.validFrom, 'valid_from_invalid');
  const validUntil = dateField(prov.validUntil, 'valid_until_invalid');
  const expiresAt = dateField(prov.expiresAt, 'expires_at_invalid');
  if (method === 'flyer' && !validUntil && !errors.includes('valid_until_invalid')) {
    errors.push('flyer_valid_until_missing');
  }
  if (validFrom && validUntil && validFrom > validUntil) errors.push('validity_window_inverted');
  if (method === 'fictional' && (url || evidenceRef)) errors.push('fictional_evidence_forbidden');

  if (errors.length) return {ok: false, entry: null, errors};
  const id = pbText(raw.id, 100)
    ?? [ingredientId, sellerId ?? 'fictional', method, extractedAt ?? enteredAt ?? ''].join(':');
  return {
    ok: true,
    errors: [],
    entry: Object.freeze({
      id, ingredientId, sellerId, sellerName, branch,
      packAmount, packUnit, pricePiasters, deliveryPiasters, minOrderPiasters,
      provenance: Object.freeze({
        method, url, evidenceRef, extractedAt, enteredAt,
        validFrom, validUntil, expiresAt,
      }),
    }),
  };
}

// Assess one entry as of a date: fresh / stale (auto-demoted) / expired /
// not_yet_valid / fictional / invalid. `usable` = may be selected;
// `demoted` = usable but ranked below every fresh real price.
export function assessPrice(entry, opts = {}) {
  const asOfMs = pbDateMs(opts.asOf ?? pbDateStr(Date.now()));
  const staleAfterDays = Number.isSafeInteger(opts.staleAfterDays) && opts.staleAfterDays >= 0
    ? opts.staleAfterDays : PRICE_STALE_AFTER_DAYS;
  const base = {entry, staleAfterDays, ageDays: null, demoted: false, usable: false};
  if (!pbIsObj(entry) || !pbIsObj(entry.provenance) || asOfMs === null) {
    return {...base, status: 'invalid'};
  }
  const p = entry.provenance;
  if (p.method === 'fictional') return {...base, status: 'fictional', usable: true};
  const observedMs = pbDateMs(p.extractedAt ?? p.enteredAt ?? '');
  if (observedMs === null) return {...base, status: 'invalid'};
  const ageDays = Math.round((asOfMs - observedMs) / pbDayMs);
  if (ageDays < 0) return {...base, status: 'invalid', ageDays, reason: 'future_dated'};
  const out = {...base, ageDays};
  const validFromMs = p.validFrom ? pbDateMs(p.validFrom) : null;
  if (validFromMs !== null && asOfMs < validFromMs) return {...out, status: 'not_yet_valid'};
  const lastValidMs = Math.min(
    p.validUntil ? pbDateMs(p.validUntil) : Infinity,
    p.expiresAt ? pbDateMs(p.expiresAt) : Infinity,
  );
  if (asOfMs > lastValidMs) return {...out, status: 'expired'};
  // A flyer inside its validity window is fresh however old the extraction;
  // extracted/manual prices go stale purely by age.
  const stale = p.method !== 'flyer' && ageDays > staleAfterDays;
  return {...out, status: stale ? 'stale' : 'fresh', usable: true, demoted: stale};
}

// Cheapest-per-unit comparison without float error where pack amounts are
// whole or milli-precise (the canonical case); falls back to float ratio.
function pbUnitCmp(a, b) {
  const scaled = (e) => {
    const s = e.packAmount * 1000;
    return Number.isSafeInteger(Math.round(s)) && Math.abs(s - Math.round(s)) < 1e-9
      ? BigInt(Math.round(s)) : null;
  };
  const [pa, pb] = [scaled(a), scaled(b)];
  if (pa !== null && pb !== null) {
    const left = BigInt(a.pricePiasters) * pb;
    const right = BigInt(b.pricePiasters) * pa;
    return left < right ? -1 : left > right ? 1 : 0;
  }
  const d = a.pricePiasters / a.packAmount - b.pricePiasters / b.packAmount;
  return d < 0 ? -1 : d > 0 ? 1 : 0;
}

// Selection ranking: fresh real first (cheapest per unit wins inside the
// tier), then stale real (auto-demoted), fictional always last. Expired /
// not-yet-valid / invalid never select. Ties: method trust, newer date,
// then ids — fully deterministic.
function pbRankCmp(x, y) {
  const tier = (a) => (a.status === 'fresh' ? 0 : a.status === 'stale' ? 1 : 2);
  if (tier(x) !== tier(y)) return tier(x) - tier(y);
  const unit = pbUnitCmp(x.entry, y.entry);
  if (unit) return unit;
  const m = pbMethodRank[x.entry.provenance.method] - pbMethodRank[y.entry.provenance.method];
  if (m) return m;
  const date = (a) => a.entry.provenance.extractedAt ?? a.entry.provenance.enteredAt ?? '';
  if (date(x) !== date(y)) return date(x) > date(y) ? -1 : 1;
  const key = (a) => (a.entry.sellerId ?? '') + ':' + a.entry.id;
  return key(x) < key(y) ? -1 : key(x) > key(y) ? 1 : 0;
}

export function createPriceBook(rawEntries = []) {
  const entries = [];
  const rejected = [];
  const list = Array.isArray(rawEntries) ? rawEntries.slice(0, PRICE_BOOK_MAX_ENTRIES) : [];
  list.forEach((raw, index) => {
    const r = normalizePriceEntry(raw);
    if (r.ok) entries.push(r.entry);
    else rejected.push({index, errors: r.errors});
  });
  return Object.freeze({schema: PRICE_BOOK_SCHEMA, entries: Object.freeze(entries), rejected});
}

const pbEntriesOf = (bookOrEntries) => (Array.isArray(bookOrEntries)
  ? createPriceBook(bookOrEntries).entries
  : (bookOrEntries?.entries ?? []));

// Pick the price to plan with for one ingredient. Real (extracted / flyer /
// manual) always beats fictional; fictional — from the book or from
// opts.fictionalFallback {pricePiasters, packAmount, packUnit} — is used
// only when no usable real price exists, and is labelled as such. No price
// is ever invented here: with neither, selected is null, basis 'none'.
export function selectPrice(bookOrEntries, ingredientId, opts = {}) {
  const asOf = opts.asOf ?? pbDateStr(Date.now());
  const assessed = pbEntriesOf(bookOrEntries)
    .filter((e) => e.ingredientId === ingredientId && e.packUnit === (opts.packUnit ?? e.packUnit))
    .map((e) => assessPrice(e, {...opts, asOf}))
    .filter((a) => a.usable)
    .sort(pbRankCmp);
  let chosen = assessed[0] ?? null;
  if ((!chosen || chosen.entry.provenance.method === 'fictional') && opts.fictionalFallback
      && !assessed.some((a) => a.entry.provenance.method !== 'fictional')) {
    const fb = normalizePriceEntry({
      ...opts.fictionalFallback, ingredientId,
      packUnit: opts.fictionalFallback.packUnit ?? opts.packUnit ?? 'unit',
      provenance: {method: 'fictional'},
    });
    if (fb.ok && (!chosen || pbUnitCmp(fb.entry, chosen.entry) < 0)) {
      chosen = assessPrice(fb.entry, {asOf});
    }
  }
  if (!chosen) {
    return {selected: null, basis: 'none', isFictional: false, demoted: false,
      status: 'none', labels: pbNoneLabels()};
  }
  const {entry} = chosen;
  const basis = entry.provenance.method;
  return {
    selected: entry,
    basis,
    isFictional: basis === 'fictional',
    demoted: chosen.demoted,
    status: chosen.status,
    ageDays: chosen.ageDays,
    // Delivery / minimum stay separate facts, never added into the price.
    pricePiasters: entry.pricePiasters,
    deliveryPiasters: entry.deliveryPiasters,
    minOrderPiasters: entry.minOrderPiasters,
    labels: priceLabels(entry, {...opts, asOf}),
  };
}

function pbNoneLabels() {
  const ar = 'مفيش سعر متاح — لا حقيقي ولا افتراضي';
  const en = 'No price available — neither real nor fictional';
  return {ar: {ui: ar, share: ar, print: ar}, en: {ui: en, share: en, print: en}};
}

const pbSellerLabel = (entry, lang) => {
  if (entry.sellerId === 'other') return entry.sellerName;
  const s = pbSellerById.get(entry.sellerId);
  return s ? s[lang] : entry.sellerId;
};

// Source + date label for every surface. UI is compact; share adds the
// evidence URL; print adds URL/evidence ref and validity in full. Every
// surface carries the method word and, where true, stale / fictional —
// no surface can present a price cleaner than its provenance.
export function priceLabel(entry, opts = {}) {
  const lang = opts.lang === 'en' ? 'en' : 'ar';
  const surface = ['ui', 'share', 'print'].includes(opts.surface) ? opts.surface : 'ui';
  const ar = lang === 'ar';
  if (!pbIsObj(entry) || !pbIsObj(entry.provenance)) return ar ? 'سعر غير معروف المصدر' : 'Price of unknown source';
  const p = entry.provenance;
  const money = pbMoney(entry.pricePiasters, lang);
  const pack = entry.packAmount + ' ' + (ar
    ? {g: 'جم', ml: 'مل', unit: 'وحدة'}[entry.packUnit]
    : entry.packUnit);
  if (p.method === 'fictional') {
    return ar
      ? `سعر افتراضي ${money} / ${pack} — مش سعر سوق حقيقي`
      : `Fictional price ${money} / ${pack} — not a real market price`;
  }
  const a = assessPrice(entry, opts);
  const seller = pbSellerLabel(entry, lang) + (entry.branch ? ` (${entry.branch})` : '');
  const date = p.extractedAt ?? p.enteredAt;
  const methodWord = {
    extracted: ar ? 'مستخرج من' : 'extracted from',
    flyer: ar ? 'من نشرة' : 'from flyer of',
    manual: ar ? 'دخّله المستخدم —' : 'entered by you —',
  }[p.method];
  let label = ar
    ? `${money} / ${pack} · ${methodWord} ${seller} · ${date}`
    : `${money} / ${pack} · ${methodWord} ${seller} · ${date}`;
  if (p.method === 'flyer' && p.validUntil) {
    label += ar ? ` · النشرة سارية لحد ${p.validUntil}` : ` · flyer valid until ${p.validUntil}`;
  }
  if (a.status === 'stale') {
    label += ar ? ` · سعر قديم (${a.ageDays} يوم) — اتأكد قبل ما تشتري`
      : ` · stale price (${a.ageDays} days old) — check before buying`;
  } else if (a.status === 'expired') {
    label += ar ? ' · منتهي الصلاحية' : ' · expired';
  } else if (a.status === 'not_yet_valid') {
    label += ar ? ' · لسه ما بدأش' : ' · not yet valid';
  }
  if (surface !== 'ui' && p.url) label += ` · ${p.url}`;
  if (surface === 'print' && p.evidenceRef) {
    label += ar ? ` · مرجع الدليل: ${p.evidenceRef}` : ` · evidence ref: ${p.evidenceRef}`;
  }
  if (surface === 'print' && p.expiresAt) {
    label += ar ? ` · صالح لحد ${p.expiresAt}` : ` · valid until ${p.expiresAt}`;
  }
  return label;
}

export function priceLabels(entry, opts = {}) {
  const out = {};
  for (const lang of ['ar', 'en']) {
    out[lang] = {};
    for (const surface of ['ui', 'share', 'print']) {
      out[lang][surface] = priceLabel(entry, {...opts, lang, surface});
    }
  }
  return out;
}

// Delivery + minimum as their own labelled line. Unknown is said out loud;
// "free" appears only for an explicit 0.
export function deliveryLabel(entry, opts = {}) {
  const ar = opts.lang !== 'en';
  if (!pbIsObj(entry)) return ar ? 'التوصيل: غير معروف' : 'Delivery: unknown';
  const d = entry.deliveryPiasters == null
    ? (ar ? 'التوصيل: غير معروف' : 'Delivery: unknown')
    : entry.deliveryPiasters === 0
      ? (ar ? 'التوصيل: مجاني' : 'Delivery: free')
      : (ar ? 'التوصيل: ' : 'Delivery: ') + pbMoney(entry.deliveryPiasters, ar ? 'ar' : 'en');
  const m = entry.minOrderPiasters == null
    ? (ar ? 'الحد الأدنى للطلب: غير معروف' : 'Minimum order: unknown')
    : entry.minOrderPiasters === 0
      ? (ar ? 'مفيش حد أدنى للطلب' : 'No minimum order')
      : (ar ? 'الحد الأدنى للطلب: ' : 'Minimum order: ')
        + pbMoney(entry.minOrderPiasters, ar ? 'ar' : 'en');
  return d + ' · ' + m;
}

// Basket check against one seller's terms, keeping the three figures
// separate. totalPiasters is null while delivery is unknown — an unknown
// fee is never silently treated as zero.
export function assessSellerTerms(entry, subtotalPiasters) {
  const subtotal = pbPiasters(subtotalPiasters);
  if (!pbIsObj(entry) || subtotal === null) return null;
  const deliveryPiasters = entry.deliveryPiasters ?? null;
  const minOrderPiasters = entry.minOrderPiasters ?? null;
  const meetsMinimum = minOrderPiasters === null ? null : subtotal >= minOrderPiasters;
  return {
    subtotalPiasters: subtotal,
    deliveryPiasters,
    minOrderPiasters,
    meetsMinimum,
    shortfallPiasters: meetsMinimum === false ? minOrderPiasters - subtotal : 0,
    totalPiasters: deliveryPiasters === null ? null : subtotal + deliveryPiasters,
  };
}

// A basket of selections must declare its mix. Any selection without a
// basis/label makes the summary refuse (ok:false) instead of letting real
// and fictional prices blend unlabelled.
export function summarizePriceBasis(selections, opts = {}) {
  const ar = opts.lang !== 'en';
  const list = Array.isArray(selections) ? selections : [];
  const counts = {extracted: 0, flyer: 0, manual: 0, fictional: 0, none: 0, stale: 0};
  for (const s of list) {
    if (!pbIsObj(s) || !('basis' in s) || (s.basis !== 'none' && !s.labels)) {
      return {ok: false, errors: ['unlabelled_selection'], counts, mixed: false, label: null};
    }
    if (!(s.basis in counts)) return {ok: false, errors: ['basis_unknown'], counts, mixed: false, label: null};
    counts[s.basis] += 1;
    if (s.demoted) counts.stale += 1;
  }
  const kinds = ['extracted', 'flyer', 'manual', 'fictional'].filter((k) => counts[k] > 0);
  const words = ar
    ? {extracted: 'مستخرج', flyer: 'من نشرة', manual: 'يدوي', fictional: 'افتراضي', none: 'من غير سعر'}
    : {extracted: 'extracted', flyer: 'flyer', manual: 'manual', fictional: 'fictional', none: 'no price'};
  const parts = [...kinds, ...(counts.none ? ['none'] : [])]
    .map((k) => `${counts[k]} ${words[k]}`);
  if (counts.stale) parts.push(ar ? `منهم ${counts.stale} قديم` : `${counts.stale} of them stale`);
  return {
    ok: true, errors: [], counts, mixed: kinds.length > 1,
    label: parts.length ? (ar ? 'مصادر الأسعار: ' : 'Price sources: ') + parts.join(' · ') : null,
  };
}

// --- Serialization -------------------------------------------------------
// Deterministic JSON (entries sorted by ingredient/seller/method/date/id),
// schema-tagged. Deserialization never throws: bad rows land in `rejected`
// with their error codes, good rows survive.

const pbSortKey = (e) => [e.ingredientId, e.sellerId ?? '', e.provenance.method,
  e.provenance.extractedAt ?? e.provenance.enteredAt ?? '', e.id].join('\u0000');

export function serializePriceBook(bookOrEntries, opts = {}) {
  let entries = pbEntriesOf(bookOrEntries);
  if (opts.method) entries = entries.filter((e) => e.provenance.method === opts.method);
  const sorted = [...entries].sort((a, b) => (pbSortKey(a) < pbSortKey(b) ? -1 : 1));
  return JSON.stringify({schema: PRICE_BOOK_SCHEMA, entries: sorted}, null, opts.pretty ? 2 : 0);
}

export function deserializePriceBook(json, opts = {}) {
  let data = json;
  if (typeof json === 'string') {
    if (json.length > 5_000_000) return {ok: false, book: createPriceBook([]), errors: ['too_large']};
    try { data = JSON.parse(json); } catch { return {ok: false, book: createPriceBook([]), errors: ['not_json']}; }
  }
  if (!pbIsObj(data) || data.schema !== PRICE_BOOK_SCHEMA || !Array.isArray(data.entries)) {
    return {ok: false, book: createPriceBook([]), errors: ['schema_mismatch']};
  }
  const book = createPriceBook(data.entries);
  const rejected = [...book.rejected];
  let entries = book.entries;
  if (opts.method) {
    entries = entries.filter((e) => {
      if (e.provenance.method === opts.method) return true;
      rejected.push({index: -1, errors: ['method_not_allowed:' + e.provenance.method]});
      return false;
    });
  }
  return {
    ok: rejected.length === 0,
    errors: rejected.length ? ['entries_rejected'] : [],
    book: Object.freeze({schema: PRICE_BOOK_SCHEMA, entries: Object.freeze(entries), rejected}),
  };
}

// User-entered (manual) prices only — the secondary path's save/load.
// Importing anything non-manual through here is refused row by row, so an
// extracted or fictional price can never sneak in dressed as the user's.
export const serializeManualPrices = (bookOrEntries, opts = {}) =>
  serializePriceBook(bookOrEntries, {...opts, method: 'manual'});
export const deserializeManualPrices = (json) =>
  deserializePriceBook(json, {method: 'manual'});
