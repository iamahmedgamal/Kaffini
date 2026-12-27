// Lane J: POST /api/photo-calories/analyze + DELETE, Workers AI
// vision (injected fake — no network, no key), EXIF server strip,
// consent gate, zero retention, rate limit, uncertainty ranges,
// manual fallback. Fixture images are synthetic byte strings.
import test from 'node:test';
import assert from 'node:assert/strict';
import {createPriceWorker, DEFAULT_PHOTO_VISION_MODEL} from '../worker/index.mjs';
import {
  sniffPhotoMime, stripPhotoMetadata, createPhotoRateLimiter,
  normalizeVisionItems, buildPhotoVisionPrompt,
} from '../src/photo-vision-core.mjs';
import {
  PHOTO_CONSENT_VERSION, parseVisionResponse,
} from '../src/photo-calories.mjs';

const NOW = () => new Date('2026-12-28T04:17:00Z');
const logger = {log() {}, warn() {}};
const worker = (deps = {}) => createPriceWorker({
  bundledData: {generatedAt: '2026-12-27', method: 'fixture', prices: []},
  now: NOW, logger, sleep: async () => {}, random: () => 0.5, ...deps,
});
const ascii = (text) => new TextEncoder().encode(text);
const concat = (...parts) => {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let offset = 0;
  for (const part of parts) { out.set(part, offset); offset += part.length; }
  return out;
};
const contains = (bytes, text) =>
  new TextDecoder('latin1').decode(bytes).includes(text);

// ------------------------------------------------------------- fixtures
function jpegSegment(marker, payload) {
  const length = payload.length + 2;
  return concat(
    Uint8Array.from([0xff, marker, length >> 8, length & 0xff]), payload);
}
const JPEG_WITH_EXIF = concat(
  Uint8Array.from([0xff, 0xd8]),
  jpegSegment(0xe1, ascii('Exif\0\0GPS-SECRET-LOCATION')),
  jpegSegment(0xfe, ascii('a private comment')),
  jpegSegment(0xe0, ascii('JFIF\0')),
  jpegSegment(0xdb, Uint8Array.from([0, ...Array(64).fill(16)])),
  jpegSegment(0xda, Uint8Array.from([1, 1, 0, 0, 63, 0])),
  Uint8Array.from([0x12, 0x34, 0xff, 0x00, 0x56, 0xff, 0xd9]),
);
function pngChunk(type, payload) {
  const length = payload.length;
  return concat(
    Uint8Array.from([
      (length >> 24) & 0xff, (length >> 16) & 0xff,
      (length >> 8) & 0xff, length & 0xff]),
    ascii(type), payload, Uint8Array.from([0, 0, 0, 0])); // dummy CRC
}
const PNG_WITH_EXIF = concat(
  Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  pngChunk('IHDR', new Uint8Array(13)),
  pngChunk('tEXt', ascii('GPS\0SECRET-LOCATION')),
  pngChunk('eXIf', ascii('II*\0SECRET')),
  pngChunk('IDAT', Uint8Array.from([1, 2, 3])),
  pngChunk('IEND', new Uint8Array(0)),
);
function webpChunk(type, payload) {
  const length = payload.length;
  const pad = length % 2 ? Uint8Array.from([0]) : new Uint8Array(0);
  return concat(ascii(type), Uint8Array.from([
    length & 0xff, (length >> 8) & 0xff,
    (length >> 16) & 0xff, (length >> 24) & 0xff]), payload, pad);
}
const WEBP_WITH_EXIF = (() => {
  const vp8x = new Uint8Array(10);
  vp8x[0] = 0x0c; // EXIF + XMP flags set
  const body = concat(
    webpChunk('VP8X', vp8x),
    webpChunk('EXIF', ascii('GPS-SECRET')),
    webpChunk('XMP ', ascii('<x:xmpmeta>SECRET</x:xmpmeta>')),
    webpChunk('VP8 ', Uint8Array.from([9, 9, 9, 9])),
  );
  const size = body.length + 4;
  return concat(ascii('RIFF'), Uint8Array.from([
    size & 0xff, (size >> 8) & 0xff, (size >> 16) & 0xff,
    (size >> 24) & 0xff]), ascii('WEBP'), body);
})();

// --------------------------------------------------------- EXIF strip
test('strip: JPEG APP1/COM removed, image segments and scan kept', () => {
  const {bytes, mimeType, stripped} = stripPhotoMetadata(JPEG_WITH_EXIF);
  assert.equal(mimeType, 'image/jpeg');
  assert.equal(stripped, 2);
  assert.equal(contains(bytes, 'GPS-SECRET'), false);
  assert.equal(contains(bytes, 'private comment'), false);
  assert.equal(contains(bytes, 'JFIF'), true);
  assert.equal(bytes[0], 0xff);
  assert.equal(bytes.at(-1), 0xd9);
});

test('strip: PNG eXIf/tEXt removed, IHDR/IDAT/IEND kept', () => {
  const {bytes, mimeType, stripped} = stripPhotoMetadata(PNG_WITH_EXIF);
  assert.equal(mimeType, 'image/png');
  assert.equal(stripped, 2);
  assert.equal(contains(bytes, 'SECRET'), false);
  assert.equal(contains(bytes, 'IDAT'), true);
  assert.equal(contains(bytes, 'IEND'), true);
});

test('strip: WebP EXIF/XMP removed, VP8X flags cleared, RIFF size fixed', () => {
  const {bytes, mimeType, stripped} = stripPhotoMetadata(WEBP_WITH_EXIF);
  assert.equal(mimeType, 'image/webp');
  assert.equal(stripped, 2);
  assert.equal(contains(bytes, 'SECRET'), false);
  assert.equal(bytes[20] & 0x0c, 0); // VP8X flags byte
  const riffSize = bytes[4] | (bytes[5] << 8) | (bytes[6] << 16) |
    (bytes[7] << 24);
  assert.equal(riffSize + 8, bytes.length);
});

test('strip: sniffing trusts magic bytes; malformed fails closed', () => {
  assert.equal(sniffPhotoMime(JPEG_WITH_EXIF), 'image/jpeg');
  assert.equal(sniffPhotoMime(ascii('not an image at all')), null);
  assert.throws(() => stripPhotoMetadata(ascii('MZ executable bytes')),
    /unsupported_photo_type/);
  const truncated = JPEG_WITH_EXIF.slice(0, 14); // inside APP1
  assert.throws(() => stripPhotoMetadata(truncated), /invalid_image/);
  const noIend = PNG_WITH_EXIF.slice(0, PNG_WITH_EXIF.length - 12);
  assert.throws(() => stripPhotoMetadata(noIend), /invalid_image/);
});

// ------------------------------------------------------------- limiter
test('rate limiter: minute/hour windows, rejection does not extend', () => {
  const limiter = createPhotoRateLimiter({perMinute: 2, perHour: 3});
  assert.equal(limiter.check('1.2.3.4', 0).allowed, true);
  assert.equal(limiter.check('1.2.3.4', 1000).allowed, true);
  const blocked = limiter.check('1.2.3.4', 2000);
  assert.equal(blocked.allowed, false);
  assert.ok(blocked.retryAfterSeconds >= 58);
  assert.equal(limiter.check('5.6.7.8', 2000).allowed, true); // per-IP
  assert.equal(limiter.check('1.2.3.4', 61_000).allowed, true);
  assert.equal(limiter.check('1.2.3.4', 62_000).allowed, false); // hour cap
});

// -------------------------------------------------------- normalization
test('normalize: calories/unknown dropped, ranges widen by confidence', () => {
  const items = normalizeVisionItems({items: [
    {labelAr: 'أرز', labelEn: 'rice', portionGrams: 200, confidence: 0.9,
      kcal: 260, calories: 260, brand: 'x',
      alternatives: [{labelAr: 'أرز بالشعيرية', labelEn: 'rice vermicelli'}]},
    {labelEn: 'grilled chicken', portionGrams: {low: 140, likely: 150, high: 160},
      confidence: 0.3},
    {labelEn: 'mystery', portionGrams: 'a lot'},
    {portionGrams: 100},
  ]});
  assert.equal(items.length, 2);
  assert.equal('kcal' in items[0], false);
  assert.equal('brand' in items[0], false);
  assert.deepEqual({...items[0].portionGrams}, {low: 150, likely: 200, high: 250});
  // Low confidence: at least ±45% around 150.
  assert.ok(items[1].portionGrams.low <= 85);
  assert.ok(items[1].portionGrams.high >= 215);
  assert.equal(items[1].searchQueryEn, 'grilled chicken');
  assert.equal(normalizeVisionItems({nope: true}), null);
  assert.deepEqual(normalizeVisionItems({items: []}), []);
});

test('prompt: food+portion only, ignore people/text, no calories', () => {
  const {system, user} = buildPhotoVisionPrompt('ar');
  assert.match(system, /JSON only/);
  assert.match(user, /Never identify a person/);
  assert.match(user, /Do NOT estimate calories/);
  assert.match(user, /labelAr/);
});

// -------------------------------------------------------------- endpoint
const MODEL_ITEMS = {items: [{
  labelAr: 'أرز أبيض', labelEn: 'white rice',
  searchQueryAr: 'أرز أبيض مطبوخ', searchQueryEn: 'cooked white rice',
  portionGrams: {low: 150, likely: 200, high: 250}, confidence: 0.9,
  alternatives: [{labelAr: 'أرز بالشعيرية', labelEn: 'rice with vermicelli'}],
  kcal: 260,
}]};
const fakeAi = (result, calls = []) => ({
  async run(model, input) {
    calls.push({model, input});
    if (result instanceof Error) throw result;
    return {response: typeof result === 'string' ? result : JSON.stringify(result)};
  },
});
function analyzeReq(fields = {}, photo = JPEG_WITH_EXIF, headers = {}) {
  const form = new FormData();
  if (photo !== null) {
    form.append('photo', new Blob([photo], {type: 'image/jpeg'}), 'plate.jpg');
  }
  const defaults = {
    locale: 'ar', consentVersion: PHOTO_CONSENT_VERSION,
    retention: 'none', task: 'identify_food_and_portion_only',
  };
  for (const [key, value] of Object.entries({...defaults, ...fields})) {
    if (value !== null) form.append(key, value);
  }
  return new Request('https://kaffini-prices.test/api/photo-calories/analyze', {
    method: 'POST', body: form,
    headers: {'cf-connecting-ip': '203.0.113.7', ...headers},
  });
}

test('analyze: success wire shape passes client contract, EXIF never sent', async () => {
  const calls = [];
  const w = worker();
  const res = await w.fetch(analyzeReq(), {AI: fakeAi(MODEL_ITEMS, calls)});
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('cache-control'), 'no-store');
  const body = await res.json();
  assert.deepEqual(Object.keys(body).sort(),
    ['items', 'model', 'photoDeleted', 'provider']);
  assert.equal(body.photoDeleted, true);
  assert.equal(body.provider, 'cloudflare-workers-ai');
  assert.equal(body.model, DEFAULT_PHOTO_VISION_MODEL);
  assert.equal('kcal' in body.items[0], false);
  const parsed = parseVisionResponse(body); // lane B client gate
  assert.equal(parsed.items[0].labelEn, 'white rice');
  assert.equal(parsed.photoDeleted, true);
  // Provider received the stripped copy only.
  assert.equal(calls.length, 1);
  assert.equal(calls[0].model, DEFAULT_PHOTO_VISION_MODEL);
  const sent = Buffer.from(
    calls[0].input.image.split(',')[1], 'base64').toString('latin1');
  assert.equal(sent.includes('GPS-SECRET'), false);
  assert.equal(sent.includes('JFIF'), true);
  assert.match(calls[0].input.messages[1].content, /Never identify a person/);
});

test('analyze: no food is 200 empty items (client manual fallback)', async () => {
  const res = await worker().fetch(analyzeReq(), {AI: fakeAi({items: []})});
  assert.equal(res.status, 200);
  assert.deepEqual((await res.json()).items, []);
});

test('analyze: consent/retention/task/locale/field gates reject pre-model', async () => {
  const calls = [];
  const env = {AI: fakeAi(MODEL_ITEMS, calls)};
  const cases = [
    [{consentVersion: 'photo-calories-consent-0'}, 403, 'invalid_consent_version'],
    [{consentVersion: null}, 403, 'invalid_consent_version'],
    [{retention: 'keep'}, 400, 'bad_request'],
    [{task: 'estimate_calories'}, 400, 'bad_request'],
    [{locale: 'fr'}, 400, 'invalid_locale'],
    [{apiKey: 'sk-nope'}, 400, 'bad_request'],
    [{}, 400, 'invalid_photo', null],
  ];
  for (const [fields, status, code, photo] of cases) {
    const w = worker();
    const res = await w.fetch(
      analyzeReq(fields, photo === null ? null : undefined), env);
    assert.equal(res.status, status, JSON.stringify(fields));
    const body = await res.json();
    assert.equal(body.error.code, code);
    assert.equal(body.photoDeleted, true);
    assert.equal(body.fallback.mode, 'manual_search');
    assert.ok(body.photoId);
  }
  assert.equal(calls.length, 0); // model never reached
});

test('analyze: non-image, oversize, wrong content-type are 4xx', async () => {
  const env = {AI: fakeAi(MODEL_ITEMS)};
  let res = await worker().fetch(
    analyzeReq({}, ascii('plain text, not a photo')), env);
  assert.equal(res.status, 415);
  const big = concat(JPEG_WITH_EXIF, new Uint8Array(8 * 1024 * 1024));
  res = await worker().fetch(analyzeReq({}, big), env);
  assert.equal(res.status, 413);
  assert.equal((await res.json()).photoDeleted, true);
  res = await worker().fetch(new Request(
    'https://kaffini-prices.test/api/photo-calories/analyze',
    {method: 'POST', headers: {'content-type': 'application/json'},
      body: '{}'}), env);
  assert.equal(res.status, 415);
});

test('analyze: disabled/missing binding/model error/bad output => manual fallback', async () => {
  const cases = [
    [{AI: fakeAi(MODEL_ITEMS), PHOTO_VISION_ENABLED: '0'}, 503, 'vision_disabled'],
    [{}, 503, 'vision_binding_missing'],
    [{AI: fakeAi(new Error('license agreement required'))}, 503, 'vision_provider_error'],
    [{AI: fakeAi('I see a lovely plate of rice!')}, 502, 'vision_invalid_output'],
    [{AI: fakeAi({items: 'rice'})}, 502, 'vision_invalid_output'],
  ];
  for (const [env, status, code] of cases) {
    const res = await worker().fetch(analyzeReq(), env);
    assert.equal(res.status, status, code);
    const body = await res.json();
    assert.equal(body.error.code, code);
    assert.equal(body.photoDeleted, true);
    assert.deepEqual(body.fallback,
      {mode: 'manual_search', reason: 'vision_unavailable'});
    assert.equal('items' in body, false); // never invented items
  }
});

test('analyze: per-IP rate limit 429 + Retry-After, other IP unaffected', async () => {
  const w = worker({
    photoRateLimiter: createPhotoRateLimiter({perMinute: 2, perHour: 20}),
  });
  const env = {AI: fakeAi({items: []})};
  assert.equal((await w.fetch(analyzeReq(), env)).status, 200);
  assert.equal((await w.fetch(analyzeReq(), env)).status, 200);
  const blocked = await w.fetch(analyzeReq(), env);
  assert.equal(blocked.status, 429);
  assert.ok(Number(blocked.headers.get('retry-after')) > 0);
  assert.equal((await blocked.json()).fallback.mode, 'manual_search');
  const other = await w.fetch(
    analyzeReq({}, undefined, {'cf-connecting-ip': '198.51.100.9'}), env);
  assert.equal(other.status, 200);
});

test('delete: idempotent confirm, malformed id 400, wrong method 405', async () => {
  const w = worker();
  const url = 'https://kaffini-prices.test/api/photo-calories/analyze/photo_abc123';
  for (let i = 0; i < 2; i += 1) { // retry-safe
    const res = await w.fetch(new Request(url, {method: 'DELETE'}), {});
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.photoDeleted, true);
    assert.equal(body.stored, false);
    assert.equal(body.retention, 'none');
  }
  const bad = await w.fetch(new Request(
    'https://kaffini-prices.test/api/photo-calories/analyze/..%2Fetc',
    {method: 'DELETE'}), {});
  assert.equal(bad.status, 400);
  const wrong = await w.fetch(new Request(url, {method: 'GET'}), {});
  assert.equal(wrong.status, 405);
  assert.match(wrong.headers.get('allow'), /DELETE/);
  const wrongAnalyze = await w.fetch(new Request(
    'https://kaffini-prices.test/api/photo-calories/analyze',
    {method: 'GET'}), {});
  assert.equal(wrongAnalyze.status, 405);
});

test('health: photoCalories summary names model/retention/consent', async () => {
  const res = await worker().fetch(
    new Request('https://kaffini-prices.test/api/health'),
    {AI: fakeAi({items: []})});
  const body = await res.json();
  assert.equal(body.photoCalories.enabled, true);
  assert.equal(body.photoCalories.binding, true);
  assert.equal(body.photoCalories.model, DEFAULT_PHOTO_VISION_MODEL);
  assert.equal(body.photoCalories.retention, 'none');
  assert.equal(body.photoCalories.consentVersion, PHOTO_CONSENT_VERSION);
});
