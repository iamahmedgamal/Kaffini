// Photo-calories lane (Kaffini nutrition): pure flow/contract logic for
// estimating a meal from a photo. No network, no provider SDK, no API key
// anywhere in this module — it runs on the client and therefore must never
// hold a key. The client only talks to Kaffini's own server endpoint; the
// server holds the vision-provider key in its environment and calls the
// provider. See docs/PHOTO-CALORIES.md for the full design.
//
// Honesty rules enforced here, not just documented:
//   * Consent before upload: the state machine cannot reach `analyzing`
//     without an explicit grant, and declining lands in manual search.
//   * No retention by default: the retention policy is `none`, the server
//     deletes the photo before responding, and confirming/saving a result
//     is blocked while a server deletion is still unconfirmed.
//   * No fake precision: portions and calories are always ranges
//     (low / likely / high), portions are rounded to 5 g, calories to
//     5–10 kcal, and a too-narrow provider range is widened, never shown
//     as-is. A single point estimate is never returned.
//   * Vision identifies food + portion only. Any calorie number a provider
//     smuggles into its response is stripped and flagged, never used:
//     calories come only from the nutrition layer (caller-injected index),
//     and an unmatched food yields `kcal: null`, never an invented number.
//   * Deterministic fallback: manual search over the same nutrition index
//     is a pure, order-independent ranking (score, then id), used when
//     consent is declined, the upload/vision fails, or a food is unmatched
//     or ambiguous. Ambiguity asks the user; it never silently picks.
//
// The nutrition layer is injected, not imported: entries are
// { id, nameAr, nameEn, aliasesAr?, aliasesEn?, kcalPer100g, source? }
// with kcalPer100g null when unknown. When the nutrition lane lands, the
// coordinator passes its index/search results in this shape.
//
// Invalid input throws a TypeError whose message and .code are the same
// stable machine-readable code, matching the other Kaffini modules;
// unknown fields are malformed, never silently ignored (a typo'd
// `consent:` field must not read as consent). Internal names are
// pc-prefixed because scripts/build-demo.mjs concatenates modules into
// one scope.

export const PHOTO_CALORIES_ERRORS = Object.freeze([
  'invalid_photo_input',
  'invalid_flow_state',
  'invalid_flow_event',
  'invalid_transition',
  'consent_required',
  'invalid_consent_version',
  'invalid_locale',
  'invalid_photo_meta',
  'photo_too_large',
  'unsupported_photo_type',
  'metadata_not_stripped',
  'client_key_forbidden',
  'invalid_endpoint',
  'invalid_photo_id',
  'invalid_vision_response',
  'invalid_vision_item',
  'invalid_portion',
  'invalid_confidence',
  'invalid_nutrition_index',
  'duplicate_nutrition_id',
  'invalid_nutrition_entry',
  'invalid_search_query',
  'invalid_correction',
  'unknown_nutrition_entry',
  'deletion_not_confirmed',
]);

export const PHOTO_CONSENT_VERSION = 'photo-calories-consent-1';
export const PHOTO_ANALYZE_ENDPOINT = '/api/photo-calories/analyze';

export const PHOTO_LIMITS = Object.freeze({
  maxBytes: 8 * 1024 * 1024,
  mimeTypes: Object.freeze(['image/jpeg', 'image/png', 'image/webp']),
  maxItems: 12,
  maxLabelLength: 80,
  maxPortionGrams: 3000,
  // Orphan sweep ceiling on the server if a request dies mid-flight.
  // This is a deletion deadline, not a retention period: the normal path
  // deletes before the response is sent.
  orphanSweepMaxSeconds: 15 * 60,
});

export const PHOTO_RETENTION_POLICY = Object.freeze({
  mode: 'none',
  retainOriginal: false,
  retainAfterAnalysis: false,
  deleteAfter: 'analysis_complete_or_failure_or_cancel',
  serverDeletesBeforeResponse: true,
  includedInBackups: false,
  usedForTraining: false,
  logImageData: false,
  stripExifBeforeProvider: true,
  orphanSweepMaxSeconds: PHOTO_LIMITS.orphanSweepMaxSeconds,
});

// Server contract, described for the coordinator/server implementer.
// `envVarName` is a NAME only: the value lives in the server environment
// and must never be shipped to, or typed into, the client.
export const PHOTO_CALORIES_SERVER_CONTRACT = Object.freeze({
  endpoint: PHOTO_ANALYZE_ENDPOINT,
  method: 'POST',
  encoding: 'multipart/form-data',
  providerAgnostic: true,
  providerKeyLocation: 'server_environment_only',
  envVarName: 'PHOTO_VISION_API_KEY',
  clientKey: null,
  visionTask: 'identify_food_and_portion_only',
  visionReturnsCalories: false,
  retention: PHOTO_RETENTION_POLICY,
});

export const PHOTO_FALLBACK_REASONS = Object.freeze([
  'consent_declined',
  'upload_failed',
  'vision_unavailable',
  'vision_no_food_found',
  'food_unmatched',
  'food_ambiguous',
  'user_chose_manual',
]);

// Privacy / consent copy shown BEFORE any upload. The Arabic is Egyptian
// dialect, matching the app voice; both languages say the same things:
// what is sent, where, that it is deleted, that it is not kept or used
// for training, that the result is an estimate range, and that manual
// search works without a photo at all.
export const PHOTO_PRIVACY_COPY = Object.freeze({
  ar: Object.freeze({
    title: 'تقدير السعرات من صورة',
    consentBody:
      'لو وافقت، الصورة هتتبعت لخادم كفّيني عشان خدمة تعرّف على الأكل تحدد الأصناف والكميات تقريبًا. الصورة مش هتتخزن عندنا: بتتمسح بعد التحليل على طول، سواء نجح أو فشل، ومش بتستخدم في تدريب أي نموذج. متصوّرش ناس ولا ورق ولا أي حاجة خاصة — صوّر الأكل بس.',
    consentGrant: 'موافق، ارفع الصورة',
    consentDecline: 'لأ، هدوّر بنفسي',
    retentionNote: 'الصورة بتتمسح بعد التحليل ومش بتتخزن.',
    estimateNote:
      'النتيجة تقدير تقريبي في صورة مدى (من–إلى)، مش رقم دقيق. راجع الأصناف والكميات وعدّلها قبل ما تحفظ.',
    manualFallback: 'تقدر تدوّر على الأكل بنفسك من غير صورة خالص.',
    deletionPending: 'لسه بنأكد مسح الصورة من الخادم…',
    deletionConfirmed: 'الصورة اتمسحت.',
    notMedical: 'التقدير ده للإرشاد العام ومش نصيحة طبية أو نظام غذائي.',
  }),
  en: Object.freeze({
    title: 'Estimate calories from a photo',
    consentBody:
      'If you agree, the photo is sent to the Kaffini server so a food-recognition service can identify the items and approximate portions. The photo is not stored by us: it is deleted right after analysis, whether it succeeds or fails, and it is never used to train any model. Please photograph food only — no people, documents, or anything private.',
    consentGrant: 'Agree, upload the photo',
    consentDecline: 'No, I will search myself',
    retentionNote: 'The photo is deleted after analysis and is not stored.',
    estimateNote:
      'The result is a rough estimate shown as a range (from–to), not an exact number. Check the items and portions and correct them before saving.',
    manualFallback: 'You can search for the food yourself with no photo at all.',
    deletionPending: 'Confirming the photo was deleted from the server…',
    deletionConfirmed: 'The photo has been deleted.',
    notMedical: 'This estimate is general guidance, not medical or dietary advice.',
  }),
});

const pcUnsafeText = /[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufeff]/;
const pcIdPattern = /^[a-z][a-z0-9_-]{0,63}$/;
const pcPhotoIdPattern = /^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/;
const pcKeyFieldPattern = /api[-_]?key|provider[-_]?key|authorization|secret|access[-_]?token/i;

function pcFail(code) {
  const error = new TypeError(code);
  error.code = code;
  throw error;
}
function pcIsObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}
function pcCheckFields(obj, allowed, code) {
  for (const key of Object.keys(obj)) {
    if (!allowed.has(key)) pcFail(code);
  }
}
// A key (or anything key-shaped) in client input is a hard error, not a
// field to quietly drop: it means someone is wiring the provider directly
// from the client, which this design forbids.
function pcRejectClientKey(obj) {
  if (!pcIsObject(obj)) return;
  for (const [key, value] of Object.entries(obj)) {
    if (pcKeyFieldPattern.test(key) && value !== null && value !== undefined) {
      pcFail('client_key_forbidden');
    }
  }
}
function pcCleanText(value, maxLength, code) {
  if (typeof value !== 'string') pcFail(code);
  const text = value.trim().replace(/\s+/g, ' ');
  if (!text || text.length > maxLength || pcUnsafeText.test(text)) pcFail(code);
  return text;
}
function pcOptionalText(value, maxLength, code) {
  if (value === undefined || value === null) return null;
  return pcCleanText(value, maxLength, code);
}
function pcRoundTo(value, step) {
  return Math.round(value / step) * step;
}

// ---------------------------------------------------------------- portions

// Normalize any portion input into an honest { low, likely, high } gram
// range rounded to 5 g. A point value becomes ±25%; a range narrower
// than ±15% (or ±10 g) is widened — the camera cannot see oil, sugar, or
// what is under the top layer, so narrow ranges would be fake precision.
// `weighed: true` (user put it on a scale) narrows to ±5%, still a range.
export function normalizePortionGrams(input, options = {}) {
  const weighed = pcIsObject(options) && options.weighed === true;
  let low;
  let likely;
  let high;
  if (typeof input === 'number') {
    likely = input;
  } else if (pcIsObject(input)) {
    pcCheckFields(input, new Set(['low', 'likely', 'high']), 'invalid_portion');
    ({ low, likely, high } = input);
  } else {
    pcFail('invalid_portion');
  }
  if (typeof likely !== 'number' || !Number.isFinite(likely) ||
      likely <= 0 || likely > PHOTO_LIMITS.maxPortionGrams) {
    pcFail('invalid_portion');
  }
  for (const bound of [low, high]) {
    if (bound !== undefined &&
        (typeof bound !== 'number' || !Number.isFinite(bound) ||
         bound <= 0 || bound > PHOTO_LIMITS.maxPortionGrams)) {
      pcFail('invalid_portion');
    }
  }
  if (low !== undefined && low > likely) pcFail('invalid_portion');
  if (high !== undefined && high < likely) pcFail('invalid_portion');

  const spread = weighed ? 0.05 : 0.25;
  if (low === undefined) low = likely * (1 - spread);
  if (high === undefined) high = likely * (1 + spread);
  if (!weighed) {
    const minHalf = Math.max(10, likely * 0.15);
    if (likely - low < minHalf) low = likely - minHalf;
    if (high - likely < minHalf) high = likely + minHalf;
  }
  likely = Math.max(5, pcRoundTo(likely, 5));
  low = Math.max(5, Math.floor(low / 5) * 5);
  high = Math.ceil(high / 5) * 5;
  if (low >= likely) low = Math.max(5, likely - 5);
  if (high <= likely) high = likely + 5;
  return Object.freeze({ low, likely, high });
}

function pcConfidenceBand(input) {
  if (input === undefined || input === null) {
    return { band: 'low', score: null };
  }
  if (typeof input === 'string') {
    if (!['low', 'medium', 'high'].includes(input)) pcFail('invalid_confidence');
    return { band: input, score: null };
  }
  if (typeof input === 'number' && Number.isFinite(input) && input >= 0 && input <= 1) {
    const band = input < 0.5 ? 'low' : input < 0.8 ? 'medium' : 'high';
    return { band, score: Math.round(input * 100) / 100 };
  }
  pcFail('invalid_confidence');
}

// ------------------------------------------------------------- photo meta

const pcPhotoMetaFields = new Set([
  'mimeType', 'byteLength', 'width', 'height', 'exifStripped',
]);

export function validatePhotoMeta(meta) {
  pcRejectClientKey(meta);
  if (!pcIsObject(meta)) pcFail('invalid_photo_meta');
  pcCheckFields(meta, pcPhotoMetaFields, 'invalid_photo_meta');
  if (!PHOTO_LIMITS.mimeTypes.includes(meta.mimeType)) {
    pcFail('unsupported_photo_type');
  }
  if (!Number.isInteger(meta.byteLength) || meta.byteLength <= 0) {
    pcFail('invalid_photo_meta');
  }
  if (meta.byteLength > PHOTO_LIMITS.maxBytes) pcFail('photo_too_large');
  for (const dim of ['width', 'height']) {
    if (meta[dim] !== undefined &&
        (!Number.isInteger(meta[dim]) || meta[dim] <= 0 || meta[dim] > 20000)) {
      pcFail('invalid_photo_meta');
    }
  }
  // EXIF (GPS, device, time) must be stripped on the client before
  // upload and again on the server before the provider; the flow will
  // not start an upload without the client-side strip attested here.
  if (meta.exifStripped !== true && meta.exifStripped !== false) {
    pcFail('invalid_photo_meta');
  }
  return Object.freeze({
    mimeType: meta.mimeType,
    byteLength: meta.byteLength,
    width: meta.width ?? null,
    height: meta.height ?? null,
    exifStripped: meta.exifStripped,
  });
}

// ------------------------------------------------------------------- flow

export function initialPhotoFlow() {
  return Object.freeze({
    status: 'idle',
    consent: Object.freeze({ status: 'not_asked', version: PHOTO_CONSENT_VERSION }),
    photo: null,
    uploaded: false,
    result: null,
    fallbackReason: null,
    deletion: Object.freeze({ required: false, status: 'not_needed' }),
  });
}

function pcCheckFlowState(state) {
  if (!pcIsObject(state) || typeof state.status !== 'string' ||
      !pcIsObject(state.consent) || !pcIsObject(state.deletion)) {
    pcFail('invalid_flow_state');
  }
}
function pcFreezeFlow(state) {
  return Object.freeze({
    ...state,
    consent: Object.freeze({ ...state.consent }),
    deletion: Object.freeze({ ...state.deletion }),
  });
}

// Pure state machine. Statuses: idle → consent_required →
// ready_to_upload → analyzing → review → confirmed, with manual_search
// as the always-available fallback and cancelled as the abort path.
// The photo bytes/file never enter the state (meta only), so state can
// be logged/rendered without leaking the image.
export function transitionPhotoFlow(state, event) {
  pcCheckFlowState(state);
  pcRejectClientKey(event);
  if (!pcIsObject(event) || typeof event.type !== 'string') {
    pcFail('invalid_flow_event');
  }
  const next = {
    ...state,
    consent: { ...state.consent },
    deletion: { ...state.deletion },
  };
  switch (event.type) {
    case 'select_photo': {
      pcCheckFields(event, new Set(['type', 'photo']), 'invalid_flow_event');
      if (!['idle', 'manual_search', 'cancelled'].includes(state.status)) {
        pcFail('invalid_transition');
      }
      next.photo = validatePhotoMeta(event.photo);
      next.status = 'consent_required';
      next.consent = { status: 'not_asked', version: PHOTO_CONSENT_VERSION };
      next.uploaded = false;
      next.result = null;
      next.fallbackReason = null;
      next.deletion = { required: false, status: 'not_needed' };
      return pcFreezeFlow(next);
    }
    case 'grant_consent': {
      pcCheckFields(event, new Set(['type', 'consentVersion']), 'invalid_flow_event');
      if (state.status !== 'consent_required') pcFail('invalid_transition');
      if (event.consentVersion !== undefined &&
          event.consentVersion !== PHOTO_CONSENT_VERSION) {
        pcFail('invalid_consent_version');
      }
      next.consent = { status: 'granted', version: PHOTO_CONSENT_VERSION };
      next.status = 'ready_to_upload';
      return pcFreezeFlow(next);
    }
    case 'decline_consent': {
      pcCheckFields(event, new Set(['type']), 'invalid_flow_event');
      if (state.status !== 'consent_required') pcFail('invalid_transition');
      // Nothing was uploaded, so nothing to delete server-side; the
      // local preview is dropped with the photo meta.
      next.consent = { status: 'declined', version: PHOTO_CONSENT_VERSION };
      next.photo = null;
      next.status = 'manual_search';
      next.fallbackReason = 'consent_declined';
      return pcFreezeFlow(next);
    }
    case 'start_upload': {
      pcCheckFields(event, new Set(['type']), 'invalid_flow_event');
      if (state.consent.status !== 'granted') pcFail('consent_required');
      if (state.status !== 'ready_to_upload') pcFail('invalid_transition');
      if (!state.photo || state.photo.exifStripped !== true) {
        pcFail('metadata_not_stripped');
      }
      next.status = 'analyzing';
      next.uploaded = true;
      next.deletion = { required: true, status: 'pending' };
      return pcFreezeFlow(next);
    }
    case 'analysis_succeeded': {
      pcCheckFields(event, new Set(['type', 'result', 'photoDeleted']),
        'invalid_flow_event');
      if (state.status !== 'analyzing') pcFail('invalid_transition');
      if (!pcIsObject(event.result)) pcFail('invalid_flow_event');
      next.result = event.result;
      next.status = 'review';
      next.deletion = event.photoDeleted === true
        ? { required: true, status: 'confirmed' }
        : { required: true, status: 'pending' };
      return pcFreezeFlow(next);
    }
    case 'analysis_failed': {
      pcCheckFields(event, new Set(['type', 'reason', 'photoDeleted']),
        'invalid_flow_event');
      if (state.status !== 'analyzing') pcFail('invalid_transition');
      const reason = event.reason ?? 'vision_unavailable';
      if (!PHOTO_FALLBACK_REASONS.includes(reason)) pcFail('invalid_flow_event');
      next.status = 'manual_search';
      next.fallbackReason = reason;
      next.photo = null;
      next.deletion = event.photoDeleted === true
        ? { required: true, status: 'confirmed' }
        : { required: true, status: 'pending' };
      return pcFreezeFlow(next);
    }
    case 'choose_manual': {
      pcCheckFields(event, new Set(['type']), 'invalid_flow_event');
      if (!['consent_required', 'ready_to_upload', 'review'].includes(state.status)) {
        pcFail('invalid_transition');
      }
      next.status = 'manual_search';
      next.fallbackReason = 'user_chose_manual';
      next.photo = null;
      return pcFreezeFlow(next);
    }
    case 'cancel': {
      pcCheckFields(event, new Set(['type']), 'invalid_flow_event');
      if (['idle', 'confirmed'].includes(state.status)) pcFail('invalid_transition');
      next.photo = null;
      next.result = null;
      if (state.uploaded && state.deletion.status !== 'confirmed') {
        next.status = 'cancelled';
        next.deletion = { required: true, status: 'pending' };
      } else {
        return initialPhotoFlow();
      }
      return pcFreezeFlow(next);
    }
    case 'deletion_confirmed': {
      pcCheckFields(event, new Set(['type']), 'invalid_flow_event');
      if (state.deletion.status !== 'pending') pcFail('invalid_transition');
      if (state.status === 'cancelled') return initialPhotoFlow();
      next.deletion = { required: true, status: 'confirmed' };
      return pcFreezeFlow(next);
    }
    case 'confirm': {
      pcCheckFields(event, new Set(['type']), 'invalid_flow_event');
      if (state.status !== 'review') pcFail('invalid_transition');
      // Viewing/correcting is fine while deletion is pending; saving
      // the result is not — the no-retention promise comes first.
      if (state.deletion.status === 'pending') pcFail('deletion_not_confirmed');
      next.status = 'confirmed';
      next.photo = null;
      return pcFreezeFlow(next);
    }
    default:
      pcFail('invalid_flow_event');
  }
}

// ------------------------------------------------------- request planning

function pcCheckEndpoint(endpoint) {
  // Same-origin Kaffini API path only. An absolute URL here would mean
  // sending the photo (and implicitly a key) straight to a provider
  // from the client, which is exactly what this design forbids.
  if (typeof endpoint !== 'string' ||
      !/^\/api\/[a-z0-9/_-]{1,80}$/.test(endpoint)) {
    pcFail('invalid_endpoint');
  }
  return endpoint;
}

// Describe the upload the UI should perform. Contains no key, no
// Authorization header, and no image bytes (the UI attaches the File as
// the `photo` form field). Throws unless consent was granted for the
// current consent version and EXIF was stripped.
export function buildAnalyzeRequestPlan(input) {
  pcRejectClientKey(input);
  if (!pcIsObject(input)) pcFail('invalid_photo_input');
  pcCheckFields(input, new Set(['flow', 'locale', 'endpoint']), 'invalid_photo_input');
  pcCheckFlowState(input.flow);
  const locale = input.locale ?? 'ar';
  if (!['ar', 'en'].includes(locale)) pcFail('invalid_locale');
  const flow = input.flow;
  if (flow.consent.status !== 'granted' ||
      flow.consent.version !== PHOTO_CONSENT_VERSION) {
    pcFail('consent_required');
  }
  if (!flow.photo) pcFail('invalid_photo_meta');
  const photo = validatePhotoMeta(flow.photo);
  if (photo.exifStripped !== true) pcFail('metadata_not_stripped');
  return Object.freeze({
    endpoint: pcCheckEndpoint(input.endpoint ?? PHOTO_ANALYZE_ENDPOINT),
    method: 'POST',
    encoding: 'multipart/form-data',
    credentials: 'same-origin',
    headers: Object.freeze({}),
    containsClientKey: false,
    fileField: 'photo',
    fields: Object.freeze({
      locale,
      consentVersion: PHOTO_CONSENT_VERSION,
      retention: 'none',
      task: 'identify_food_and_portion_only',
    }),
    photo,
    retention: PHOTO_RETENTION_POLICY,
  });
}

// Explicit deletion for the pending case (server normally deletes before
// responding; this is the belt-and-braces path and the cancel path).
export function buildDeletionRequestPlan(input) {
  pcRejectClientKey(input);
  if (!pcIsObject(input)) pcFail('invalid_photo_input');
  pcCheckFields(input, new Set(['photoId', 'endpoint']), 'invalid_photo_input');
  if (typeof input.photoId !== 'string' || !pcPhotoIdPattern.test(input.photoId)) {
    pcFail('invalid_photo_id');
  }
  const base = pcCheckEndpoint(input.endpoint ?? PHOTO_ANALYZE_ENDPOINT);
  return Object.freeze({
    endpoint: `${base}/${input.photoId}`,
    method: 'DELETE',
    credentials: 'same-origin',
    headers: Object.freeze({}),
    containsClientKey: false,
    retention: PHOTO_RETENTION_POLICY,
  });
}

// --------------------------------------------------------- vision parsing

const pcVisionItemFields = new Set([
  'labelAr', 'labelEn', 'searchQueryAr', 'searchQueryEn',
  'portionGrams', 'confidence', 'alternatives',
  // Tolerated only so they can be stripped and flagged, never used:
  'kcal', 'calories', 'kcalPer100g',
]);

// Validate/normalize the server's provider-agnostic response:
// { items: [{ labelAr?, labelEn?, searchQueryAr?, searchQueryEn?,
//             portionGrams: number|{low,likely,high}, confidence?,
//             alternatives?: [{labelAr?,labelEn?}] }], photoDeleted }
// At least one label is required per item. Provider calorie claims are
// dropped (`ignoredProviderCalories: true`); calories are computed later
// from the nutrition layer or not at all.
export function parseVisionResponse(raw) {
  if (!pcIsObject(raw)) pcFail('invalid_vision_response');
  pcCheckFields(raw,
    new Set(['items', 'photoDeleted', 'photoId', 'provider', 'model']),
    'invalid_vision_response');
  // photoId is present only when deletion is unconfirmed, so the
  // client can call DELETE (docs/PHOTO-CALORIES.md); it is an opaque
  // server handle, validated like the deletion plan validates it.
  if (raw.photoId !== undefined && raw.photoId !== null &&
      (typeof raw.photoId !== 'string' ||
       !pcPhotoIdPattern.test(raw.photoId))) {
    pcFail('invalid_photo_id');
  }
  if (!Array.isArray(raw.items) || raw.items.length > PHOTO_LIMITS.maxItems) {
    pcFail('invalid_vision_response');
  }
  let ignoredProviderCalories = false;
  const items = raw.items.map((item, index) => {
    if (!pcIsObject(item)) pcFail('invalid_vision_item');
    pcCheckFields(item, pcVisionItemFields, 'invalid_vision_item');
    if ('kcal' in item || 'calories' in item || 'kcalPer100g' in item) {
      ignoredProviderCalories = true;
    }
    const labelAr = pcOptionalText(item.labelAr, PHOTO_LIMITS.maxLabelLength,
      'invalid_vision_item');
    const labelEn = pcOptionalText(item.labelEn, PHOTO_LIMITS.maxLabelLength,
      'invalid_vision_item');
    if (!labelAr && !labelEn) pcFail('invalid_vision_item');
    const confidence = pcConfidenceBand(item.confidence);
    let alternatives = [];
    if (item.alternatives !== undefined) {
      if (!Array.isArray(item.alternatives) || item.alternatives.length > 5) {
        pcFail('invalid_vision_item');
      }
      alternatives = item.alternatives.map((alt) => {
        if (!pcIsObject(alt)) pcFail('invalid_vision_item');
        pcCheckFields(alt, new Set(['labelAr', 'labelEn']), 'invalid_vision_item');
        const altAr = pcOptionalText(alt.labelAr, PHOTO_LIMITS.maxLabelLength,
          'invalid_vision_item');
        const altEn = pcOptionalText(alt.labelEn, PHOTO_LIMITS.maxLabelLength,
          'invalid_vision_item');
        if (!altAr && !altEn) pcFail('invalid_vision_item');
        return Object.freeze({ labelAr: altAr, labelEn: altEn });
      });
    }
    return Object.freeze({
      itemId: `photo_item_${index + 1}`,
      labelAr,
      labelEn,
      searchQueryAr: pcOptionalText(item.searchQueryAr,
        PHOTO_LIMITS.maxLabelLength, 'invalid_vision_item') ?? labelAr,
      searchQueryEn: pcOptionalText(item.searchQueryEn,
        PHOTO_LIMITS.maxLabelLength, 'invalid_vision_item') ?? labelEn,
      portionGrams: normalizePortionGrams(item.portionGrams),
      confidence: confidence.band,
      confidenceScore: confidence.score,
      needsReview: confidence.band === 'low',
      alternatives: Object.freeze(alternatives),
      correctedByUser: false,
    });
  });
  return Object.freeze({
    status: items.length ? 'identified' : 'no_food_found',
    fallbackReason: items.length ? null : 'vision_no_food_found',
    items: Object.freeze(items),
    photoDeleted: raw.photoDeleted === true,
    photoId: raw.photoId ?? null,
    ignoredProviderCalories,
    // Provider/model names are for server logs/support, not a user claim.
    provider: pcOptionalText(raw.provider, 60, 'invalid_vision_response'),
    model: pcOptionalText(raw.model, 80, 'invalid_vision_response'),
  });
}

// ------------------------------------------------------ nutrition mapping

const pcNutritionFields = new Set([
  'id', 'nameAr', 'nameEn', 'aliasesAr', 'aliasesEn', 'kcalPer100g', 'source',
]);

function pcValidateNutritionEntry(entry) {
  if (!pcIsObject(entry)) pcFail('invalid_nutrition_entry');
  pcCheckFields(entry, pcNutritionFields, 'invalid_nutrition_entry');
  if (typeof entry.id !== 'string' || !pcIdPattern.test(entry.id)) {
    pcFail('invalid_nutrition_entry');
  }
  const nameAr = pcOptionalText(entry.nameAr, PHOTO_LIMITS.maxLabelLength,
    'invalid_nutrition_entry');
  const nameEn = pcOptionalText(entry.nameEn, PHOTO_LIMITS.maxLabelLength,
    'invalid_nutrition_entry');
  if (!nameAr && !nameEn) pcFail('invalid_nutrition_entry');
  const aliases = (value) => {
    if (value === undefined) return [];
    if (!Array.isArray(value) || value.length > 10) pcFail('invalid_nutrition_entry');
    return value.map((alias) => pcCleanText(alias, PHOTO_LIMITS.maxLabelLength,
      'invalid_nutrition_entry'));
  };
  let kcalPer100g = entry.kcalPer100g ?? null;
  if (kcalPer100g !== null &&
      (typeof kcalPer100g !== 'number' || !Number.isFinite(kcalPer100g) ||
       kcalPer100g < 0 || kcalPer100g > 950)) {
    pcFail('invalid_nutrition_entry');
  }
  return Object.freeze({
    id: entry.id,
    nameAr,
    nameEn,
    aliasesAr: Object.freeze(aliases(entry.aliasesAr)),
    aliasesEn: Object.freeze(aliases(entry.aliasesEn)),
    kcalPer100g,
    source: pcOptionalText(entry.source, 120, 'invalid_nutrition_entry'),
  });
}

export function validateNutritionIndex(index) {
  if (!Array.isArray(index) || index.length > 5000) {
    pcFail('invalid_nutrition_index');
  }
  const seen = new Set();
  return Object.freeze(index.map((entry) => {
    const clean = pcValidateNutritionEntry(entry);
    if (seen.has(clean.id)) pcFail('duplicate_nutrition_id');
    seen.add(clean.id);
    return clean;
  }));
}

// Arabic-aware normalization for search: strip diacritics/tatweel, fold
// hamza/taa-marbuta/alef-maqsura variants, westernize Arabic-Indic
// digits, lowercase Latin. Deterministic and locale-independent.
export function normalizeFoodQuery(text) {
  if (typeof text !== 'string') pcFail('invalid_search_query');
  return text
    .replace(/[\u064b-\u065f\u0670\u0640]/g, '')
    .replace(/[أإآ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/ؤ/g, 'و')
    .replace(/ئ/g, 'ي')
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x660))
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
    .replace(/\s+/g, ' ');
}

function pcScoreName(query, name) {
  if (!query || !name) return 0;
  const q = normalizeFoodQuery(query);
  const n = normalizeFoodQuery(name);
  if (!q || !n) return 0;
  if (q === n) return 100;
  const qTokens = q.split(' ');
  const nTokens = n.split(' ');
  if (qTokens.every((token) => nTokens.includes(token))) return 80;
  if (qTokens.every((token) =>
    nTokens.some((nameToken) => nameToken.startsWith(token)))) return 60;
  if (n.includes(q) || q.includes(n)) return 40;
  return 0;
}

function pcEntryScore(entry, queries) {
  let best = 0;
  for (const query of queries) {
    if (!query) continue;
    best = Math.max(best,
      pcScoreName(query, entry.nameAr),
      pcScoreName(query, entry.nameEn));
    for (const alias of [...entry.aliasesAr, ...entry.aliasesEn]) {
      // An exact alias match is strong but below an exact name match.
      const score = pcScoreName(query, alias);
      best = Math.max(best, score === 100 ? 95 : score);
    }
  }
  return best;
}

// Deterministic ranked search: score descending, then id by code points
// (never localeCompare), so input order never changes the result. This
// is both the vision-mapping search and the manual fallback search.
export function searchNutritionIndex(index, query, options = {}) {
  const entries = validateNutritionIndex(index);
  const queries = Array.isArray(query) ? query : [query];
  if (!queries.length || queries.some((q) => typeof q !== 'string' || !q.trim())) {
    pcFail('invalid_search_query');
  }
  const limit = pcIsObject(options) && options.limit !== undefined
    ? options.limit : 5;
  if (!Number.isInteger(limit) || limit < 1 || limit > 20) {
    pcFail('invalid_search_query');
  }
  return Object.freeze(entries
    .map((entry) => Object.freeze({ entry, score: pcEntryScore(entry, queries) }))
    .filter((hit) => hit.score > 0)
    .sort((a, b) => b.score - a.score ||
      (a.entry.id < b.entry.id ? -1 : a.entry.id > b.entry.id ? 1 : 0))
    .slice(0, limit));
}

function pcKcalRange(portionGrams, kcalPer100g) {
  const at = (grams) => (grams / 100) * kcalPer100g;
  const likelyRaw = at(portionGrams.likely);
  const step = likelyRaw < 200 ? 5 : 10;
  const low = Math.floor(at(portionGrams.low) / step) * step;
  const high = Math.ceil(at(portionGrams.high) / step) * step;
  const likely = pcRoundTo(likelyRaw, step);
  return Object.freeze({
    low: Math.min(low, likely),
    likely,
    high: Math.max(high, likely),
    unit: 'kcal',
    isEstimate: true,
  });
}

function pcEstimateForEntry(item, entry, extra = {}) {
  const base = {
    itemId: item.itemId ?? null,
    labelAr: item.labelAr ?? entry?.nameAr ?? null,
    labelEn: item.labelEn ?? entry?.nameEn ?? null,
    portionGrams: item.portionGrams,
    confidence: item.confidence ?? null,
    needsReview: item.needsReview === true,
    correctedByUser: item.correctedByUser === true,
    alternatives: item.alternatives ?? Object.freeze([]),
    ...extra,
  };
  if (!entry) {
    return Object.freeze({
      ...base,
      status: 'unmatched',
      fallbackReason: 'food_unmatched',
      nutritionEntryId: null,
      nutritionSource: null,
      kcal: null,
      candidates: Object.freeze([]),
    });
  }
  if (entry.kcalPer100g === null) {
    return Object.freeze({
      ...base,
      status: 'nutrition_unavailable',
      fallbackReason: 'food_unmatched',
      nutritionEntryId: entry.id,
      nutritionSource: entry.source,
      kcal: null,
      candidates: Object.freeze([]),
    });
  }
  return Object.freeze({
    ...base,
    status: 'estimated',
    fallbackReason: null,
    nutritionEntryId: entry.id,
    nutritionSource: entry.source,
    kcal: pcKcalRange(item.portionGrams, entry.kcalPer100g),
    candidates: Object.freeze([]),
  });
}

// Map one identified item to the nutrition layer. Auto-accepts only a
// clear winner (score ≥ 40 and not tied within 2 points); a tie returns
// `needs_manual_choice` with candidates and kcal: null — the user picks,
// the code does not guess between two different foods.
export function mapItemToNutrition(item, index) {
  if (!pcIsObject(item) || !pcIsObject(item.portionGrams)) {
    pcFail('invalid_vision_item');
  }
  const queries = [item.searchQueryAr, item.searchQueryEn,
    item.labelAr, item.labelEn].filter(Boolean);
  if (!queries.length) pcFail('invalid_vision_item');
  const hits = searchNutritionIndex(index, queries, { limit: 3 });
  if (!hits.length || hits[0].score < 40) {
    return pcEstimateForEntry(item, null);
  }
  if (hits.length > 1 && hits[1].score >= hits[0].score - 2) {
    return Object.freeze({
      ...pcEstimateForEntry(item, null),
      status: 'needs_manual_choice',
      fallbackReason: 'food_ambiguous',
      candidates: Object.freeze(hits.map((hit) => Object.freeze({
        entryId: hit.entry.id,
        nameAr: hit.entry.nameAr,
        nameEn: hit.entry.nameEn,
        kcalPer100g: hit.entry.kcalPer100g,
        score: hit.score,
      }))),
    });
  }
  return pcEstimateForEntry(item, hits[0].entry, { matchScore: hits[0].score });
}

export function totalPhotoEstimate(estimates) {
  if (!Array.isArray(estimates)) pcFail('invalid_photo_input');
  const counted = estimates.filter((e) => e && e.kcal && e.status === 'estimated');
  const excluded = estimates.filter((e) =>
    e && e.status !== 'removed' && !(e.kcal && e.status === 'estimated'));
  if (!counted.length) {
    return Object.freeze({
      kcal: null, partial: excluded.length > 0,
      countedItems: 0, excludedItems: excluded.length, isEstimate: true,
    });
  }
  const sum = (key) => counted.reduce((total, e) => total + e.kcal[key], 0);
  return Object.freeze({
    kcal: Object.freeze({
      low: sum('low'), likely: sum('likely'), high: sum('high'),
      unit: 'kcal', isEstimate: true,
    }),
    // A total that silently drops an unmatched item would understate
    // the meal; it is always labelled partial instead.
    partial: excluded.length > 0,
    countedItems: counted.length,
    excludedItems: excluded.length,
    isEstimate: true,
  });
}

// Full pipeline after parseVisionResponse: map every item, total what
// can be totalled, and say plainly what still needs the user.
export function estimatePhotoCalories(parsed, index) {
  if (!pcIsObject(parsed) || !Array.isArray(parsed.items)) {
    pcFail('invalid_vision_response');
  }
  const estimates = Object.freeze(
    parsed.items.map((item) => mapItemToNutrition(item, index)));
  return Object.freeze({
    status: estimates.length ? 'review' : 'manual_search',
    fallbackReason: estimates.length ? null : 'vision_no_food_found',
    estimates,
    total: totalPhotoEstimate(estimates),
    needsUserInput: estimates.some((e) =>
      e.status !== 'estimated' || e.needsReview),
    photoDeleted: parsed.photoDeleted === true,
    ignoredProviderCalories: parsed.ignoredProviderCalories === true,
    disclaimer: Object.freeze({
      ar: PHOTO_PRIVACY_COPY.ar.estimateNote,
      en: PHOTO_PRIVACY_COPY.en.estimateNote,
    }),
  });
}

// ------------------------------------------------------- manual correction

// Apply one user correction to an estimate and recompute from the
// nutrition layer. Actions: set_portion {portionGrams, weighed?},
// select_entry {entryId}, rename {labelAr?, labelEn?} (re-maps),
// remove. The original label/portion is kept in `correctedFrom` for the
// review UI; no photo data is ever attached.
export function applyManualCorrection(estimate, correction, index) {
  if (!pcIsObject(estimate) || !pcIsObject(estimate.portionGrams)) {
    pcFail('invalid_correction');
  }
  pcRejectClientKey(correction);
  if (!pcIsObject(correction) || typeof correction.action !== 'string') {
    pcFail('invalid_correction');
  }
  const correctedFrom = Object.freeze({
    labelAr: estimate.labelAr ?? null,
    labelEn: estimate.labelEn ?? null,
    portionGrams: estimate.portionGrams,
    nutritionEntryId: estimate.nutritionEntryId ?? null,
  });
  const item = {
    itemId: estimate.itemId,
    labelAr: estimate.labelAr,
    labelEn: estimate.labelEn,
    searchQueryAr: estimate.labelAr,
    searchQueryEn: estimate.labelEn,
    portionGrams: estimate.portionGrams,
    confidence: estimate.confidence,
    needsReview: false,
    alternatives: estimate.alternatives ?? Object.freeze([]),
    correctedByUser: true,
  };
  switch (correction.action) {
    case 'remove': {
      pcCheckFields(correction, new Set(['action']), 'invalid_correction');
      return Object.freeze({
        ...estimate, status: 'removed', kcal: null,
        correctedByUser: true, needsReview: false, correctedFrom,
      });
    }
    case 'set_portion': {
      pcCheckFields(correction,
        new Set(['action', 'portionGrams', 'weighed']), 'invalid_correction');
      item.portionGrams = normalizePortionGrams(correction.portionGrams,
        { weighed: correction.weighed === true });
      break;
    }
    case 'select_entry': {
      pcCheckFields(correction, new Set(['action', 'entryId']), 'invalid_correction');
      const entries = validateNutritionIndex(index);
      const entry = entries.find((e) => e.id === correction.entryId);
      if (!entry) pcFail('unknown_nutrition_entry');
      return Object.freeze({
        ...pcEstimateForEntry(item, entry), correctedFrom,
      });
    }
    case 'rename': {
      pcCheckFields(correction, new Set(['action', 'labelAr', 'labelEn']),
        'invalid_correction');
      item.labelAr = pcOptionalText(correction.labelAr,
        PHOTO_LIMITS.maxLabelLength, 'invalid_correction');
      item.labelEn = pcOptionalText(correction.labelEn,
        PHOTO_LIMITS.maxLabelLength, 'invalid_correction');
      if (!item.labelAr && !item.labelEn) pcFail('invalid_correction');
      item.searchQueryAr = item.labelAr;
      item.searchQueryEn = item.labelEn;
      break;
    }
    default:
      pcFail('invalid_correction');
  }
  // set_portion / rename re-map through the same deterministic search;
  // without an index the portion change keeps the previous entry id
  // unresolved and reports unmatched rather than inventing calories.
  if (index === undefined) {
    return Object.freeze({ ...pcEstimateForEntry(item, null), correctedFrom });
  }
  return Object.freeze({ ...mapItemToNutrition(item, index), correctedFrom });
}

// -------------------------------------------------------- manual fallback

// The deterministic no-photo path: same index, same ranking, user-typed
// query and portion. Used after consent decline, any failure, or by
// choice. Selecting an entry produces the same range estimate shape as
// the photo path, so the review UI is shared.
export function manualSearchFallback(input, index) {
  pcRejectClientKey(input);
  if (!pcIsObject(input)) pcFail('invalid_photo_input');
  pcCheckFields(input, new Set(['query', 'reason', 'limit']), 'invalid_photo_input');
  const reason = input.reason ?? 'user_chose_manual';
  if (!PHOTO_FALLBACK_REASONS.includes(reason)) pcFail('invalid_photo_input');
  const query = pcCleanText(input.query, PHOTO_LIMITS.maxLabelLength,
    'invalid_search_query');
  const hits = searchNutritionIndex(index, query, { limit: input.limit ?? 5 });
  return Object.freeze({
    status: 'manual_search',
    fallbackReason: reason,
    query,
    results: Object.freeze(hits.map((hit) => Object.freeze({
      entryId: hit.entry.id,
      nameAr: hit.entry.nameAr,
      nameEn: hit.entry.nameEn,
      kcalPer100g: hit.entry.kcalPer100g,
      source: hit.entry.source,
      score: hit.score,
    }))),
    guidance: Object.freeze({
      ar: PHOTO_PRIVACY_COPY.ar.manualFallback,
      en: PHOTO_PRIVACY_COPY.en.manualFallback,
    }),
  });
}

export function createManualEstimate(input, index) {
  pcRejectClientKey(input);
  if (!pcIsObject(input)) pcFail('invalid_photo_input');
  pcCheckFields(input, new Set(['entryId', 'portionGrams', 'weighed']),
    'invalid_photo_input');
  const entries = validateNutritionIndex(index);
  const entry = entries.find((e) => e.id === input.entryId);
  if (!entry) pcFail('unknown_nutrition_entry');
  const item = {
    itemId: null,
    labelAr: entry.nameAr,
    labelEn: entry.nameEn,
    portionGrams: normalizePortionGrams(input.portionGrams,
      { weighed: input.weighed === true }),
    confidence: null,
    needsReview: false,
    alternatives: Object.freeze([]),
    correctedByUser: true,
  };
  return Object.freeze({
    ...pcEstimateForEntry(item, entry), source: 'manual_search',
  });
}
