import test from 'node:test';
import assert from 'node:assert/strict';
import {
  PHOTO_CALORIES_ERRORS,
  PHOTO_CALORIES_SERVER_CONTRACT,
  PHOTO_CONSENT_VERSION,
  PHOTO_PRIVACY_COPY,
  PHOTO_RETENTION_POLICY,
  applyManualCorrection,
  buildAnalyzeRequestPlan,
  buildDeletionRequestPlan,
  createManualEstimate,
  estimatePhotoCalories,
  initialPhotoFlow,
  manualSearchFallback,
  mapItemToNutrition,
  normalizeFoodQuery,
  normalizePortionGrams,
  parseVisionResponse,
  searchNutritionIndex,
  totalPhotoEstimate,
  transitionPhotoFlow,
  validatePhotoMeta,
} from '../src/photo-calories.mjs';

// Fictional test-fixture nutrition values, in the injected nutrition-layer
// shape. They prove the arithmetic/mapping only; they are not nutrition
// data and must never ship as such.
const INDEX = [
  { id: 'rice_cooked', nameAr: 'أرز أبيض مطبوخ', nameEn: 'Cooked white rice', aliasesAr: ['رز'], aliasesEn: ['rice'], kcalPer100g: 130, source: 'test fixture' },
  { id: 'grilled_chicken', nameAr: 'فراخ مشوية', nameEn: 'Grilled chicken', aliasesAr: ['دجاج مشوي'], kcalPer100g: 165, source: 'test fixture' },
  { id: 'white_cheese', nameAr: 'جبنة بيضا', nameEn: 'White cheese', kcalPer100g: 260, source: 'test fixture' },
  { id: 'mystery_stew', nameAr: 'طاجن مجهول', nameEn: 'Mystery stew', kcalPer100g: null, source: null },
];
const PHOTO = { mimeType: 'image/jpeg', byteLength: 500_000, width: 1200, height: 900, exifStripped: true };
const throwsCode = (fn, code) => assert.throws(fn, (error) => {
  assert.equal(error.code, code);
  assert.equal(error.message, code);
  assert.ok(PHOTO_CALORIES_ERRORS.includes(code), code);
  return true;
});
const consentedFlow = () => transitionPhotoFlow(
  transitionPhotoFlow(initialPhotoFlow(), { type: 'select_photo', photo: PHOTO }),
  { type: 'grant_consent' },
);

// ------------------------------------------------------------- portions

test('point portion becomes a ±25% range rounded to 5g, never a point', () => {
  assert.deepEqual(normalizePortionGrams(200), { low: 150, likely: 200, high: 250 });
  assert.deepEqual(normalizePortionGrams(123), { low: 90, likely: 125, high: 155 });
});

test('too-narrow provider range is widened to at least ±15%', () => {
  assert.deepEqual(
    normalizePortionGrams({ low: 190, likely: 200, high: 210 }),
    { low: 170, likely: 200, high: 230 });
});

test('honest wide range is kept; weighed portion narrows to ±5% but stays a range', () => {
  assert.deepEqual(
    normalizePortionGrams({ low: 100, likely: 200, high: 320 }),
    { low: 100, likely: 200, high: 320 });
  assert.deepEqual(normalizePortionGrams(200, { weighed: true }),
    { low: 190, likely: 200, high: 210 });
});

test('invalid portions throw stable codes', () => {
  for (const bad of [0, -5, NaN, 3001, '200', null,
    { low: 300, likely: 200 }, { likely: 200, high: 100 }, { likely: 200, grams: 1 }]) {
    throwsCode(() => normalizePortionGrams(bad), 'invalid_portion');
  }
});

// ------------------------------------------------------------------ flow

test('happy path: select → consent → upload → review → confirm', () => {
  let flow = consentedFlow();
  assert.equal(flow.status, 'ready_to_upload');
  flow = transitionPhotoFlow(flow, { type: 'start_upload' });
  assert.equal(flow.status, 'analyzing');
  assert.equal(flow.deletion.status, 'pending');
  flow = transitionPhotoFlow(flow,
    { type: 'analysis_succeeded', result: { items: [] }, photoDeleted: true });
  assert.equal(flow.status, 'review');
  assert.equal(flow.deletion.status, 'confirmed');
  flow = transitionPhotoFlow(flow, { type: 'confirm' });
  assert.equal(flow.status, 'confirmed');
  assert.equal(flow.photo, null);
});

test('upload is impossible before consent', () => {
  const selected = transitionPhotoFlow(initialPhotoFlow(),
    { type: 'select_photo', photo: PHOTO });
  assert.equal(selected.status, 'consent_required');
  throwsCode(() => transitionPhotoFlow(selected, { type: 'start_upload' }),
    'consent_required');
  throwsCode(() => buildAnalyzeRequestPlan({ flow: selected }), 'consent_required');
  throwsCode(() => transitionPhotoFlow(initialPhotoFlow(), { type: 'start_upload' }),
    'consent_required');
});

test('declining consent drops the photo and lands in manual search', () => {
  const selected = transitionPhotoFlow(initialPhotoFlow(),
    { type: 'select_photo', photo: PHOTO });
  const declined = transitionPhotoFlow(selected, { type: 'decline_consent' });
  assert.equal(declined.status, 'manual_search');
  assert.equal(declined.fallbackReason, 'consent_declined');
  assert.equal(declined.photo, null);
  assert.equal(declined.deletion.status, 'not_needed');
});

test('stale consent version and unstripped EXIF block the upload', () => {
  const selected = transitionPhotoFlow(initialPhotoFlow(),
    { type: 'select_photo', photo: PHOTO });
  throwsCode(() => transitionPhotoFlow(selected,
    { type: 'grant_consent', consentVersion: 'old-version' }),
    'invalid_consent_version');
  const unstripped = transitionPhotoFlow(
    transitionPhotoFlow(initialPhotoFlow(),
      { type: 'select_photo', photo: { ...PHOTO, exifStripped: false } }),
    { type: 'grant_consent' });
  throwsCode(() => transitionPhotoFlow(unstripped, { type: 'start_upload' }),
    'metadata_not_stripped');
  throwsCode(() => buildAnalyzeRequestPlan({ flow: unstripped }),
    'metadata_not_stripped');
});

test('confirm is blocked while server deletion is unconfirmed, then allowed', () => {
  let flow = transitionPhotoFlow(consentedFlow(), { type: 'start_upload' });
  flow = transitionPhotoFlow(flow,
    { type: 'analysis_succeeded', result: { items: [] }, photoDeleted: false });
  assert.equal(flow.deletion.status, 'pending');
  throwsCode(() => transitionPhotoFlow(flow, { type: 'confirm' }),
    'deletion_not_confirmed');
  flow = transitionPhotoFlow(flow, { type: 'deletion_confirmed' });
  assert.equal(transitionPhotoFlow(flow, { type: 'confirm' }).status, 'confirmed');
});

test('analysis failure and cancel-after-upload keep deletion pending', () => {
  let flow = transitionPhotoFlow(consentedFlow(), { type: 'start_upload' });
  const failed = transitionPhotoFlow(flow,
    { type: 'analysis_failed', reason: 'vision_unavailable', photoDeleted: false });
  assert.equal(failed.status, 'manual_search');
  assert.equal(failed.fallbackReason, 'vision_unavailable');
  assert.equal(failed.deletion.status, 'pending');
  const cancelled = transitionPhotoFlow(flow, { type: 'cancel' });
  assert.equal(cancelled.status, 'cancelled');
  assert.equal(cancelled.deletion.status, 'pending');
  assert.deepEqual(
    transitionPhotoFlow(cancelled, { type: 'deletion_confirmed' }),
    initialPhotoFlow());
  // Cancel before any upload needs no deletion and resets cleanly.
  assert.deepEqual(
    transitionPhotoFlow(consentedFlow(), { type: 'cancel' }), initialPhotoFlow());
});

test('invalid transitions and unknown event fields fail closed', () => {
  throwsCode(() => transitionPhotoFlow(initialPhotoFlow(), { type: 'confirm' }),
    'invalid_transition');
  throwsCode(() => transitionPhotoFlow(initialPhotoFlow(),
    { type: 'select_photo', photo: PHOTO, consent: true }), 'invalid_flow_event');
  throwsCode(() => transitionPhotoFlow(initialPhotoFlow(), { type: 'teleport' }),
    'invalid_flow_event');
});

// ------------------------------------------------------------- photo meta

test('photo meta validates type, size, and shape', () => {
  assert.equal(validatePhotoMeta(PHOTO).mimeType, 'image/jpeg');
  throwsCode(() => validatePhotoMeta({ ...PHOTO, mimeType: 'image/gif' }),
    'unsupported_photo_type');
  throwsCode(() => validatePhotoMeta({ ...PHOTO, byteLength: 9 * 1024 * 1024 }),
    'photo_too_large');
  throwsCode(() => validatePhotoMeta({ ...PHOTO, dataBase64: 'AAAA' }),
    'invalid_photo_meta');
});

// -------------------------------------------------------- request planning

test('analyze plan: same-origin endpoint, consent fields, no client key', () => {
  const plan = buildAnalyzeRequestPlan({ flow: consentedFlow(), locale: 'ar' });
  assert.equal(plan.endpoint, '/api/photo-calories/analyze');
  assert.equal(plan.method, 'POST');
  assert.equal(plan.encoding, 'multipart/form-data');
  assert.equal(plan.containsClientKey, false);
  assert.deepEqual(plan.headers, {});
  assert.equal(plan.fields.consentVersion, PHOTO_CONSENT_VERSION);
  assert.equal(plan.fields.retention, 'none');
  assert.equal(plan.retention.mode, 'none');
  assert.ok(!JSON.stringify(plan).match(/api[-_]?key|authorization|bearer/i));
});

test('a client key anywhere in input is a hard error, not silently dropped', () => {
  throwsCode(() => buildAnalyzeRequestPlan(
    { flow: consentedFlow(), apiKey: 'sk-whatever' }), 'client_key_forbidden');
  throwsCode(() => transitionPhotoFlow(initialPhotoFlow(),
    { type: 'select_photo', photo: PHOTO, providerKey: 'x' }),
    'client_key_forbidden');
  throwsCode(() => manualSearchFallback({ query: 'rice', authorization: 'Bearer x' }, INDEX),
    'client_key_forbidden');
});

test('absolute/provider endpoint is rejected; only Kaffini /api paths pass', () => {
  throwsCode(() => buildAnalyzeRequestPlan(
    { flow: consentedFlow(), endpoint: 'https://vision.example.com/v1' }),
    'invalid_endpoint');
  assert.equal(buildAnalyzeRequestPlan(
    { flow: consentedFlow(), endpoint: '/api/photo-calories/v2' }).endpoint,
    '/api/photo-calories/v2');
});

test('deletion plan targets the photo id on the same endpoint, key-free', () => {
  const plan = buildDeletionRequestPlan({ photoId: 'ph_123-abc' });
  assert.equal(plan.method, 'DELETE');
  assert.equal(plan.endpoint, '/api/photo-calories/analyze/ph_123-abc');
  assert.equal(plan.containsClientKey, false);
  throwsCode(() => buildDeletionRequestPlan({ photoId: '../etc' }),
    'invalid_photo_id');
});

test('server contract: key server-only, vision returns no calories, no retention', () => {
  assert.equal(PHOTO_CALORIES_SERVER_CONTRACT.providerAgnostic, true);
  assert.equal(PHOTO_CALORIES_SERVER_CONTRACT.providerKeyLocation,
    'server_environment_only');
  assert.equal(PHOTO_CALORIES_SERVER_CONTRACT.clientKey, null);
  assert.equal(PHOTO_CALORIES_SERVER_CONTRACT.visionReturnsCalories, false);
  assert.equal(PHOTO_RETENTION_POLICY.mode, 'none');
  assert.equal(PHOTO_RETENTION_POLICY.retainAfterAnalysis, false);
  assert.equal(PHOTO_RETENTION_POLICY.usedForTraining, false);
  assert.equal(PHOTO_RETENTION_POLICY.includedInBackups, false);
  assert.equal(PHOTO_RETENTION_POLICY.serverDeletesBeforeResponse, true);
});

// ---------------------------------------------------------- vision parsing

const VISION = {
  photoDeleted: true,
  provider: 'any-provider',
  items: [
    { labelAr: 'أرز أبيض', labelEn: 'White rice', searchQueryEn: 'cooked white rice', portionGrams: 200, confidence: 0.9, kcal: 9999 },
    { labelAr: 'فراخ مشوية', labelEn: 'Grilled chicken', portionGrams: { low: 120, likely: 150, high: 190 }, confidence: 'medium' },
  ],
};

test('vision parse normalizes portions/confidence and strips provider kcal', () => {
  const parsed = parseVisionResponse(VISION);
  assert.equal(parsed.status, 'identified');
  assert.equal(parsed.photoDeleted, true);
  assert.equal(parsed.ignoredProviderCalories, true);
  assert.deepEqual(parsed.items[0].portionGrams, { low: 150, likely: 200, high: 250 });
  assert.equal(parsed.items[0].confidence, 'high');
  assert.equal(parsed.items[0].needsReview, false);
  assert.ok(!('kcal' in parsed.items[0]));
  assert.equal(parsed.items[1].confidence, 'medium');
});

test('low confidence flags needsReview; empty items fall back to manual', () => {
  const parsed = parseVisionResponse({
    items: [{ labelEn: 'Something', portionGrams: 100, confidence: 0.3 }],
  });
  assert.equal(parsed.items[0].confidence, 'low');
  assert.equal(parsed.items[0].needsReview, true);
  const empty = parseVisionResponse({ items: [], photoDeleted: true });
  assert.equal(empty.status, 'no_food_found');
  assert.equal(empty.fallbackReason, 'vision_no_food_found');
});

test('malformed vision responses fail closed', () => {
  throwsCode(() => parseVisionResponse(null), 'invalid_vision_response');
  throwsCode(() => parseVisionResponse({ items: 'rice' }), 'invalid_vision_response');
  throwsCode(() => parseVisionResponse({ items: [{ portionGrams: 100 }] }),
    'invalid_vision_item');
  throwsCode(() => parseVisionResponse(
    { items: [{ labelEn: 'Rice', portionGrams: 100, confidence: 2 }] }),
    'invalid_confidence');
  throwsCode(() => parseVisionResponse(
    { items: Array.from({ length: 13 }, () => ({ labelEn: 'Rice', portionGrams: 100 })) }),
    'invalid_vision_response');
});

// ------------------------------------------------------- nutrition mapping

test('Arabic query normalization folds hamza, ة/ه, ى/ي, diacritics, digits', () => {
  assert.equal(normalizeFoodQuery('أرزٌ أبيض'), 'ارز ابيض');
  assert.equal(normalizeFoodQuery('جبنة بيضا'), normalizeFoodQuery('جبنه بيضا'));
  assert.equal(normalizeFoodQuery('١٠٠ جرام'), '100 جرام');
  assert.equal(normalizeFoodQuery('  Grilled   Chicken '), 'grilled chicken');
});

test('search is deterministic and independent of index order', () => {
  const forward = searchNutritionIndex(INDEX, 'رز');
  const shuffled = searchNutritionIndex([...INDEX].reverse(), 'رز');
  assert.deepEqual(shuffled, forward);
  assert.equal(forward[0].entry.id, 'rice_cooked');
  assert.equal(forward[0].score, 95); // exact alias, below exact name
  assert.equal(searchNutritionIndex(INDEX, 'جبنه بيضا')[0].score, 100);
  assert.deepEqual(searchNutritionIndex(INDEX, 'sushi'), []);
});

test('estimate maps to nutrition layer with a rounded kcal range', () => {
  const result = estimatePhotoCalories(parseVisionResponse(VISION), INDEX);
  assert.equal(result.status, 'review');
  const rice = result.estimates[0];
  assert.equal(rice.status, 'estimated');
  assert.equal(rice.nutritionEntryId, 'rice_cooked');
  // 150/200/250 g at 130 kcal/100 g → 195/260/325, rounded outward to 10.
  assert.deepEqual(rice.kcal,
    { low: 190, likely: 260, high: 330, unit: 'kcal', isEstimate: true });
  assert.equal(result.total.partial, false);
  assert.equal(result.total.countedItems, 2);
  assert.ok(result.total.kcal.low < result.total.kcal.likely);
  assert.ok(result.total.kcal.likely < result.total.kcal.high);
  assert.match(result.disclaimer.en, /range/);
  assert.match(result.disclaimer.ar, /مدى/);
});

test('unmatched food yields kcal null and a partial total, never invented', () => {
  const parsed = parseVisionResponse({
    photoDeleted: true,
    items: [
      { labelEn: 'Cooked white rice', portionGrams: 200, confidence: 'high' },
      { labelEn: 'Unobtainium soup', portionGrams: 300, confidence: 'high' },
    ],
  });
  const result = estimatePhotoCalories(parsed, INDEX);
  assert.equal(result.estimates[1].status, 'unmatched');
  assert.equal(result.estimates[1].kcal, null);
  assert.equal(result.estimates[1].fallbackReason, 'food_unmatched');
  assert.equal(result.total.partial, true);
  assert.equal(result.total.excludedItems, 1);
  assert.equal(result.needsUserInput, true);
});

test('matched entry without kcal data reports unavailable, not a guess', () => {
  const item = parseVisionResponse({
    items: [{ labelEn: 'Mystery stew', portionGrams: 250, confidence: 'high' }],
  }).items[0];
  const estimate = mapItemToNutrition(item, INDEX);
  assert.equal(estimate.status, 'nutrition_unavailable');
  assert.equal(estimate.kcal, null);
});

test('tied matches ask the user instead of silently picking one', () => {
  const tied = [
    { id: 'rice_a', nameAr: null, nameEn: 'Rice dish', kcalPer100g: 100, source: 'fixture' },
    { id: 'rice_b', nameAr: null, nameEn: 'Rice dish', kcalPer100g: 200, source: 'fixture' },
  ];
  const item = parseVisionResponse({
    items: [{ labelEn: 'Rice dish', portionGrams: 200, confidence: 'high' }],
  }).items[0];
  const estimate = mapItemToNutrition(item, tied);
  assert.equal(estimate.status, 'needs_manual_choice');
  assert.equal(estimate.kcal, null);
  assert.deepEqual(estimate.candidates.map((c) => c.entryId), ['rice_a', 'rice_b']);
});

test('nutrition index validation rejects duplicates and impossible kcal', () => {
  throwsCode(() => searchNutritionIndex([INDEX[0], INDEX[0]], 'rice'),
    'duplicate_nutrition_id');
  throwsCode(() => searchNutritionIndex(
    [{ id: 'x', nameEn: 'X', kcalPer100g: 5000 }], 'x'),
    'invalid_nutrition_entry');
  throwsCode(() => searchNutritionIndex(INDEX, '  '), 'invalid_search_query');
});

test('total of nothing countable is null, not zero', () => {
  const total = totalPhotoEstimate([{ status: 'unmatched', kcal: null }]);
  assert.equal(total.kcal, null);
  assert.equal(total.partial, true);
});

// ------------------------------------------------------- manual correction

test('correction: set_portion recomputes the range and records the original', () => {
  const [rice] = estimatePhotoCalories(parseVisionResponse(VISION), INDEX).estimates;
  const corrected = applyManualCorrection(rice,
    { action: 'set_portion', portionGrams: 100 }, INDEX);
  assert.equal(corrected.correctedByUser, true);
  assert.deepEqual(corrected.portionGrams, { low: 75, likely: 100, high: 125 });
  // 75/100/125 g at 130 → 97.5/130/162.5, rounded outward to 5.
  assert.deepEqual(corrected.kcal,
    { low: 95, likely: 130, high: 165, unit: 'kcal', isEstimate: true });
  assert.equal(corrected.correctedFrom.portionGrams.likely, 200);
});

test('correction: select_entry resolves ambiguity; rename re-maps; remove drops', () => {
  const tied = [
    { id: 'rice_a', nameEn: 'Rice dish', kcalPer100g: 100, source: 'fixture' },
    { id: 'rice_b', nameEn: 'Rice dish', kcalPer100g: 200, source: 'fixture' },
  ];
  const item = parseVisionResponse({
    items: [{ labelEn: 'Rice dish', portionGrams: 200, confidence: 'high' }],
  }).items[0];
  const ambiguous = mapItemToNutrition(item, tied);
  const picked = applyManualCorrection(ambiguous,
    { action: 'select_entry', entryId: 'rice_b' }, tied);
  assert.equal(picked.status, 'estimated');
  assert.equal(picked.kcal.likely, 400);
  throwsCode(() => applyManualCorrection(ambiguous,
    { action: 'select_entry', entryId: 'nope' }, tied), 'unknown_nutrition_entry');

  const [rice] = estimatePhotoCalories(parseVisionResponse(VISION), INDEX).estimates;
  const renamed = applyManualCorrection(rice,
    { action: 'rename', labelAr: 'جبنة بيضا' }, INDEX);
  assert.equal(renamed.nutritionEntryId, 'white_cheese');
  const removed = applyManualCorrection(rice, { action: 'remove' }, INDEX);
  assert.equal(removed.status, 'removed');
  assert.equal(removed.kcal, null);
  assert.equal(totalPhotoEstimate([removed]).excludedItems, 0);
  throwsCode(() => applyManualCorrection(rice, { action: 'teleport' }, INDEX),
    'invalid_correction');
});

// -------------------------------------------------------- manual fallback

test('manual fallback search is ranked, deterministic, and reason-labelled', () => {
  const result = manualSearchFallback(
    { query: 'فراخ', reason: 'consent_declined' }, INDEX);
  assert.equal(result.status, 'manual_search');
  assert.equal(result.fallbackReason, 'consent_declined');
  assert.equal(result.results[0].entryId, 'grilled_chicken');
  assert.match(result.guidance.ar, /من غير صورة/);
  assert.match(result.guidance.en, /no photo/);
  throwsCode(() => manualSearchFallback({ query: 'rice', reason: 'because' }, INDEX),
    'invalid_photo_input');
});

test('manual estimate shares the range shape; weighed narrows but never points', () => {
  const estimate = createManualEstimate(
    { entryId: 'grilled_chicken', portionGrams: 150 }, INDEX);
  assert.equal(estimate.status, 'estimated');
  assert.equal(estimate.source, 'manual_search');
  assert.ok(estimate.kcal.low < estimate.kcal.likely);
  assert.ok(estimate.kcal.likely < estimate.kcal.high);
  const weighed = createManualEstimate(
    { entryId: 'grilled_chicken', portionGrams: 150, weighed: true }, INDEX);
  assert.deepEqual(weighed.portionGrams, { low: 140, likely: 150, high: 160 });
  throwsCode(() => createManualEstimate(
    { entryId: 'nope', portionGrams: 100 }, INDEX), 'unknown_nutrition_entry');
});

// ------------------------------------------------------------------- copy

test('privacy copy exists in AR and EN and covers consent, deletion, estimate', () => {
  for (const locale of ['ar', 'en']) {
    const copy = PHOTO_PRIVACY_COPY[locale];
    for (const key of ['title', 'consentBody', 'consentGrant', 'consentDecline',
      'retentionNote', 'estimateNote', 'manualFallback', 'deletionPending',
      'deletionConfirmed', 'notMedical']) {
      assert.equal(typeof copy[key], 'string', `${locale}.${key}`);
      assert.ok(copy[key].length > 3, `${locale}.${key}`);
    }
  }
  assert.match(PHOTO_PRIVACY_COPY.ar.consentBody, /بتتمسح/);
  assert.match(PHOTO_PRIVACY_COPY.en.consentBody, /deleted/);
  assert.match(PHOTO_PRIVACY_COPY.en.consentBody, /never used to train/);
  assert.match(PHOTO_PRIVACY_COPY.ar.consentBody, /تدريب/);
});
