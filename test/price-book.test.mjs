import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {
  PRICE_SELLERS, PRICE_STALE_AFTER_DAYS, normalizePriceEntry, assessPrice,
  createPriceBook, selectPrice, priceLabel, priceLabels, deliveryLabel,
  assessSellerTerms, summarizePriceBasis, serializePriceBook,
  deserializePriceBook, serializeManualPrices, deserializeManualPrices,
} from '../src/price-book.mjs';

const AS_OF = '2026-12-27';
const extracted = (over = {}) => ({
  ingredientId: 'rice', sellerId: 'carrefour', branch: 'المعادي',
  packAmount: 1000, packUnit: 'g', pricePiasters: 4500,
  deliveryPiasters: 2500, minOrderPiasters: 20000,
  provenance: {method: 'extracted', url: 'https://example.com/rice',
    extractedAt: '2026-12-20'},
  ...over,
});
const manual = (over = {}) => ({
  ingredientId: 'rice', sellerId: 'bim', packAmount: 1000, packUnit: 'g',
  pricePiasters: 4000,
  provenance: {method: 'manual', enteredAt: '2026-12-26'}, ...over,
});
const fictional = (over = {}) => ({
  ingredientId: 'rice', packAmount: 1000, packUnit: 'g', pricePiasters: 3000,
  provenance: {method: 'fictional'}, ...over,
});
const okEntry = (raw) => {
  const r = normalizePriceEntry(raw);
  assert.equal(r.ok, true, JSON.stringify(r.errors));
  return r.entry;
};

test('seller list covers the nine named sellers, Noon included', () => {
  const ids = PRICE_SELLERS.map((s) => s.id);
  for (const id of ['amazon', 'noon', 'carrefour', 'kheir_zaman', 'bim',
    'breadfast', 'talabat', 'rabbit', 'instashop']) assert.ok(ids.includes(id), id);
  for (const s of PRICE_SELLERS) { assert.ok(s.ar); assert.ok(s.en); }
});

test('module is pure: no network, no scraping surface', () => {
  const src = readFileSync(new URL('../src/price-book.mjs', import.meta.url), 'utf8');
  assert.doesNotMatch(src, /\bfetch\s*\(|XMLHttpRequest|node:http|node:https|WebSocket/);
});

test('extracted entry normalizes with seller/branch/url/date/pack', () => {
  const e = okEntry(extracted());
  assert.equal(e.sellerId, 'carrefour');
  assert.equal(e.branch, 'المعادي');
  assert.equal(e.provenance.url, 'https://example.com/rice');
  assert.equal(e.provenance.extractedAt, '2026-12-20');
  assert.equal(e.deliveryPiasters, 2500);
  assert.equal(e.minOrderPiasters, 20000);
});

test('extracted price without evidence or date is rejected', () => {
  const noEvidence = normalizePriceEntry(extracted({
    provenance: {method: 'extracted', extractedAt: '2026-12-20'}}));
  assert.ok(noEvidence.errors.includes('evidence_missing'));
  const noDate = normalizePriceEntry(extracted({
    provenance: {method: 'extracted', evidenceRef: 'snap-1'}}));
  assert.ok(noDate.errors.includes('extracted_at_missing'));
  // evidenceRef alone (coordinator snapshot id) is enough provenance
  assert.equal(normalizePriceEntry(extracted({
    provenance: {method: 'extracted', evidenceRef: 'snap-1',
      extractedAt: '2026-12-20'}})).ok, true);
});

test('unsafe urls and fake calendar dates are rejected', () => {
  for (const url of ['javascript:alert(1)', 'data:text/html,x',
    'https://user:pass@example.com/x', 'not a url']) {
    const r = normalizePriceEntry(extracted({
      provenance: {method: 'extracted', url, extractedAt: '2026-12-20'}}));
    assert.equal(r.ok, false, url);
  }
  const r = normalizePriceEntry(extracted({
    provenance: {method: 'extracted', url: 'https://e.com',
      extractedAt: '2026-02-30'}}));
  assert.ok(r.errors.includes('extracted_at_invalid'));
});

test('fictional price may not wear a seller or evidence', () => {
  assert.ok(normalizePriceEntry(fictional({sellerId: 'noon'}))
    .errors.includes('fictional_seller_forbidden'));
  assert.ok(normalizePriceEntry(fictional({
    provenance: {method: 'fictional', url: 'https://e.com'}}))
    .errors.includes('fictional_evidence_forbidden'));
  assert.equal(normalizePriceEntry(fictional()).ok, true);
});

test('real zero price, bad pack, unknown seller/method rejected', () => {
  assert.ok(normalizePriceEntry(extracted({pricePiasters: 0}))
    .errors.includes('price_zero_real'));
  assert.ok(normalizePriceEntry(extracted({packAmount: 0}))
    .errors.includes('pack_amount_invalid'));
  assert.ok(normalizePriceEntry(extracted({sellerId: 'unknown_shop'}))
    .errors.includes('seller_unknown'));
  assert.ok(normalizePriceEntry(extracted({provenance: {method: 'guessed'}}))
    .errors.includes('method_unknown'));
  assert.ok(normalizePriceEntry(extracted({sellerId: 'other'}))
    .errors.includes('seller_name_missing'));
  assert.equal(normalizePriceEntry(extracted({
    sellerId: 'other', sellerName: 'سوبر ماركت الحي'})).ok, true);
});

test('stale extracted price auto-demotes below fresh manual', () => {
  const stale = extracted({pricePiasters: 1000, provenance: {
    method: 'extracted', url: 'https://e.com', extractedAt: '2026-11-01'}});
  const book = createPriceBook([stale, manual()]);
  const a = assessPrice(book.entries[0], {asOf: AS_OF});
  assert.equal(a.status, 'stale');
  assert.equal(a.demoted, true);
  assert.equal(a.ageDays, 56);
  const sel = selectPrice(book, 'rice', {asOf: AS_OF});
  assert.equal(sel.basis, 'manual'); // cheaper-but-stale extracted loses
  assert.equal(sel.demoted, false);
});

test('stale boundary: exactly staleAfterDays is fresh, one more is stale', () => {
  const mk = (d) => okEntry(extracted({provenance: {
    method: 'extracted', url: 'https://e.com', extractedAt: d}}));
  assert.equal(PRICE_STALE_AFTER_DAYS, 14);
  assert.equal(assessPrice(mk('2026-12-13'), {asOf: AS_OF}).status, 'fresh');
  assert.equal(assessPrice(mk('2026-12-12'), {asOf: AS_OF}).status, 'stale');
  assert.equal(assessPrice(mk('2026-12-20'), {asOf: AS_OF, staleAfterDays: 3}).status, 'stale');
});

test('only-stale real still beats fictional, labelled stale', () => {
  const book = createPriceBook([
    extracted({provenance: {method: 'extracted', url: 'https://e.com',
      extractedAt: '2026-11-01'}}),
    fictional(),
  ]);
  const sel = selectPrice(book, 'rice', {asOf: AS_OF});
  assert.equal(sel.basis, 'extracted');
  assert.equal(sel.demoted, true);
  assert.match(sel.labels.ar.ui, /قديم/);
  assert.match(sel.labels.en.ui, /stale/);
});

test('fictional is default only where no real price exists', () => {
  const withReal = selectPrice(createPriceBook([fictional(), manual()]),
    'rice', {asOf: AS_OF});
  assert.equal(withReal.basis, 'manual');
  assert.equal(withReal.isFictional, false);
  const onlyFictional = selectPrice(createPriceBook([fictional()]),
    'rice', {asOf: AS_OF});
  assert.equal(onlyFictional.basis, 'fictional');
  assert.match(onlyFictional.labels.ar.ui, /افتراضي/);
  assert.match(onlyFictional.labels.en.share, /Fictional/);
  const fallback = selectPrice(createPriceBook([]), 'rice',
    {asOf: AS_OF, fictionalFallback: {pricePiasters: 3000, packAmount: 1000, packUnit: 'g'}});
  assert.equal(fallback.basis, 'fictional');
  const none = selectPrice(createPriceBook([]), 'rice', {asOf: AS_OF});
  assert.equal(none.selected, null);
  assert.equal(none.basis, 'none');
});

test('expired price is excluded; fictional fallback takes over labelled', () => {
  const book = createPriceBook([extracted({provenance: {
    method: 'extracted', url: 'https://e.com', extractedAt: '2026-12-20',
    expiresAt: '2026-12-26'}})]);
  assert.equal(assessPrice(book.entries[0], {asOf: AS_OF}).status, 'expired');
  const sel = selectPrice(book, 'rice', {asOf: AS_OF,
    fictionalFallback: {pricePiasters: 3000, packAmount: 1000, packUnit: 'g'}});
  assert.equal(sel.basis, 'fictional');
  // expiry day itself is still valid (last valid day, inclusive)
  assert.equal(assessPrice(book.entries[0], {asOf: '2026-12-26'}).status, 'fresh');
});

test('flyer validity window governs: fresh inside, expired after, not-yet before', () => {
  const flyer = okEntry({
    ingredientId: 'rice', sellerId: 'kheir_zaman', packAmount: 5000,
    packUnit: 'g', pricePiasters: 20000,
    provenance: {method: 'flyer', evidenceRef: 'flyer-dec-p3',
      extractedAt: '2026-11-25', validFrom: '2026-12-24', validUntil: '2026-12-31'}});
  assert.equal(assessPrice(flyer, {asOf: AS_OF}).status, 'fresh'); // old extraction, live flyer
  assert.equal(assessPrice(flyer, {asOf: '2027-01-01'}).status, 'expired');
  assert.equal(assessPrice(flyer, {asOf: '2026-12-23'}).status, 'not_yet_valid');
  const noWindow = normalizePriceEntry({
    ingredientId: 'rice', sellerId: 'bim', packAmount: 1, packUnit: 'unit',
    pricePiasters: 100, provenance: {method: 'flyer', evidenceRef: 'f1',
      extractedAt: '2026-12-20'}});
  assert.ok(noWindow.errors.includes('flyer_valid_until_missing'));
  assert.match(priceLabel(flyer, {lang: 'ar', asOf: AS_OF}), /نشرة.*سارية لحد 2026-12-31/);
  assert.match(priceLabel(flyer, {lang: 'en', asOf: AS_OF}), /flyer valid until 2026-12-31/);
});

test('future-dated price is invalid and never selected', () => {
  const book = createPriceBook([extracted({provenance: {
    method: 'extracted', url: 'https://e.com', extractedAt: '2027-01-05'}})]);
  assert.equal(assessPrice(book.entries[0], {asOf: AS_OF}).status, 'invalid');
  assert.equal(selectPrice(book, 'rice', {asOf: AS_OF}).basis, 'none');
});

test('cheapest per unit wins inside fresh tier, across pack sizes', () => {
  const book = createPriceBook([
    extracted({sellerId: 'amazon', packAmount: 500, pricePiasters: 2400}), // 4.80/100g
    extracted({sellerId: 'noon', packAmount: 1000, pricePiasters: 4500}),  // 4.50/100g
  ]);
  const sel = selectPrice(book, 'rice', {asOf: AS_OF});
  assert.equal(sel.selected.sellerId, 'noon');
  assert.match(sel.labels.ar.ui, /نون/);
});

test('labels carry source+date on ui/share/print, AR and EN', () => {
  const e = okEntry(extracted());
  const labels = priceLabels(e, {asOf: AS_OF});
  for (const lang of ['ar', 'en']) {
    for (const surface of ['ui', 'share', 'print']) {
      assert.match(labels[lang][surface], /2026-12-20/, lang + surface);
      assert.match(labels[lang][surface], /45\.00/);
    }
  }
  assert.match(labels.ar.ui, /مستخرج من كارفور \(المعادي\)/);
  assert.match(labels.en.ui, /extracted from Carrefour \(المعادي\)/);
  assert.doesNotMatch(labels.ar.ui, /example\.com/);
  assert.match(labels.ar.share, /example\.com/);
  assert.match(labels.en.print, /example\.com/);
  const m = okEntry(manual());
  assert.match(priceLabel(m, {lang: 'ar', asOf: AS_OF}), /دخّله المستخدم/);
  assert.match(priceLabel(m, {lang: 'en', asOf: AS_OF}), /entered by you/);
});

test('delivery and minimum stay separate; unknown is not free', () => {
  const e = okEntry(extracted());
  assert.match(deliveryLabel(e, {lang: 'ar'}), /التوصيل: 25\.00 ج\.م/);
  assert.match(deliveryLabel(e, {lang: 'en'}), /Minimum order: 200\.00 EGP/);
  const unknown = okEntry(manual()); // no delivery/min supplied
  assert.equal(unknown.deliveryPiasters, null);
  assert.match(deliveryLabel(unknown, {lang: 'ar'}), /التوصيل: غير معروف/);
  assert.doesNotMatch(deliveryLabel(unknown, {lang: 'ar'}), /مجاني/);
  const terms = assessSellerTerms(unknown, 50000);
  assert.equal(terms.totalPiasters, null); // unknown fee never becomes 0
  assert.equal(terms.meetsMinimum, null);
  const free = okEntry(manual({deliveryPiasters: 0, minOrderPiasters: 0}));
  assert.match(deliveryLabel(free, {lang: 'ar'}), /مجاني/);
  assert.equal(assessSellerTerms(free, 100).totalPiasters, 100);
  const short = assessSellerTerms(e, 15000);
  assert.equal(short.meetsMinimum, false);
  assert.equal(short.shortfallPiasters, 5000);
  assert.equal(short.totalPiasters, 17500);
  assert.equal(assessSellerTerms(e, -1), null);
});

test('selection exposes delivery/min beside, never inside, the price', () => {
  const sel = selectPrice(createPriceBook([extracted()]), 'rice', {asOf: AS_OF});
  assert.equal(sel.pricePiasters, 4500);
  assert.equal(sel.deliveryPiasters, 2500);
  assert.equal(sel.minOrderPiasters, 20000);
});

test('mixed basket must declare its mix; unlabelled selection refused', () => {
  const book = createPriceBook([extracted(), manual({ingredientId: 'egg',
    packUnit: 'unit', packAmount: 30}), fictional({ingredientId: 'oil',
    packUnit: 'ml'})]);
  const sels = ['rice', 'egg', 'oil'].map((id) =>
    selectPrice(book, id, {asOf: AS_OF}));
  const sum = summarizePriceBasis(sels, {lang: 'ar'});
  assert.equal(sum.ok, true);
  assert.equal(sum.mixed, true);
  assert.deepEqual(
    [sum.counts.extracted, sum.counts.manual, sum.counts.fictional], [1, 1, 1]);
  assert.match(sum.label, /مصادر الأسعار: 1 مستخرج · 1 يدوي · 1 افتراضي/);
  assert.match(summarizePriceBasis(sels, {lang: 'en'}).label,
    /1 extracted · 1 manual · 1 fictional/);
  assert.equal(summarizePriceBasis([{basis: 'extracted'}]).ok, false);
  assert.equal(summarizePriceBasis([{selected: {}}]).ok, false);
});

test('serialize/deserialize round-trips extracted + manual + fictional', () => {
  const book = createPriceBook([manual(), extracted(), fictional()]);
  const json = serializePriceBook(book);
  const back = deserializePriceBook(json);
  assert.equal(back.ok, true);
  assert.equal(back.book.entries.length, 3);
  assert.equal(serializePriceBook(back.book), json); // deterministic
  const sel = selectPrice(back.book, 'rice', {asOf: AS_OF});
  assert.equal(sel.basis, 'manual'); // 40.00 fresh manual < 45.00 extracted
});

test('deserialize never throws and isolates bad rows', () => {
  assert.equal(deserializePriceBook('not json').ok, false);
  assert.equal(deserializePriceBook('{"schema":"other","entries":[]}').ok, false);
  assert.equal(deserializePriceBook(null).ok, false);
  const mixed = deserializePriceBook(JSON.stringify({
    schema: 'kaffini-price-book-1',
    entries: [manual(), {ingredientId: 'rice'}, extracted()],
  }));
  assert.equal(mixed.ok, false);
  assert.equal(mixed.book.entries.length, 2);
  assert.equal(mixed.book.rejected.length, 1);
});

test('manual save/load: user-entered only, others refused row by row', () => {
  const book = createPriceBook([manual(), extracted(), fictional()]);
  const json = serializeManualPrices(book);
  const parsed = JSON.parse(json);
  assert.equal(parsed.entries.length, 1);
  assert.equal(parsed.entries[0].provenance.method, 'manual');
  const back = deserializeManualPrices(json);
  assert.equal(back.ok, true);
  assert.equal(back.book.entries[0].provenance.enteredAt, '2026-12-26');
  // smuggling an extracted price in as "user-entered" is refused
  const smuggled = deserializeManualPrices(serializePriceBook(book));
  assert.equal(smuggled.ok, false);
  assert.equal(smuggled.book.entries.length, 1);
  assert.ok(smuggled.book.rejected.some(
    (r) => r.errors.includes('method_not_allowed:extracted')));
});

test('unknown fields and prototype keys are dropped on normalize', () => {
  const raw = JSON.parse('{"ingredientId":"rice","sellerId":"bim",'
    + '"packAmount":1000,"packUnit":"g","pricePiasters":4000,'
    + '"__proto__":{"polluted":true},"evil":"x",'
    + '"provenance":{"method":"manual","enteredAt":"2026-12-26"}}');
  const e = okEntry(raw);
  assert.equal(e.evil, undefined);
  assert.equal({}.polluted, undefined);
});

test('deterministic tie-break and packUnit filter', () => {
  const book = createPriceBook([
    extracted({sellerId: 'talabat'}), extracted({sellerId: 'amazon'}),
    fictional({packUnit: 'ml'}),
  ]);
  const a = selectPrice(book, 'rice', {asOf: AS_OF, packUnit: 'g'});
  const b = selectPrice(createPriceBook([...book.entries].reverse()),
    'rice', {asOf: AS_OF, packUnit: 'g'});
  assert.equal(a.selected.sellerId, b.selected.sellerId);
  assert.equal(a.selected.packUnit, 'g');
});
