// Photo-vision server core (Kaffini lane J): the server half of
// docs/PHOTO-CALORIES.md. Pure and runtime-agnostic (Uint8Array in,
// plain objects out) so Node tests drive it without a Worker; the
// route wiring lives in worker/index.mjs.
//
// Zero-retention by construction, not by cleanup job:
//   * The photo is never written to KV/R2/disk/cache and never logged.
//     It exists only as request memory; the route zeroes the buffers
//     in a finally before responding, so `photoDeleted: true` means
//     "nothing was stored and the in-memory copy is wiped", on
//     success, failure, and provider error alike. There is therefore
//     no orphan to sweep; DELETE is idempotent confirmation that no
//     copy is held (any well-formed id refers to nothing retained).
//   * The provider is Workers AI through the env.AI binding (no key
//     anywhere) with a zero-data-retention vision model; on Workers
//     Free the daily Neuron cap fails requests instead of billing,
//     so the worst case is the manual-search fallback, never a bill.
//   * EXIF is stripped again here, server-side, before the provider
//     call, and stripping fails closed: a malformed container is
//     rejected rather than forwarded with metadata intact.
//
// Vision identifies food + portion only. Any calorie number the model
// emits is dropped here; calories come only from the client's
// nutrition layer. Portions leave as honest ranges, widened by
// confidence (the uncertainty breakdown the review UI renders:
// low/likely/high + confidence + alternatives), never a point.

import {
  PHOTO_CONSENT_VERSION,
  PHOTO_LIMITS,
  normalizePortionGrams,
} from './photo-calories.mjs';

export const PHOTO_VISION_PROVIDER = 'cloudflare-workers-ai';
// Current Workers AI vision model, zero data retention (Cloudflare
// model page, checked 2026-12-27). First use on an account requires
// agreeing to Meta's license once (docs/PHOTO-CALORIES.md); until
// then the model call errors and the route answers the manual
// fallback. LLaVA-1.5 was deprecated 2026-11-20 — do not revert to it.
export const DEFAULT_PHOTO_VISION_MODEL = '@cf/meta/llama-3.2-11b-vision-instruct';
export const PHOTO_VISION_MAX_TOKENS = 700;
export const PHOTO_RATE_LIMIT_DEFAULTS = Object.freeze({
  perMinute: 4,
  perHour: 20,
});

const pvUnsafeText = /[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufeff]/;

function pvFail(code) {
  const error = new TypeError(code);
  error.code = code;
  throw error;
}

// ------------------------------------------------------------ mime sniff
// Trust magic bytes, never the declared type or filename: a renamed
// executable must not reach the provider, and a mislabelled photo
// must not be rejected for its label.
export function sniffPhotoMime(bytes) {
  if (!(bytes instanceof Uint8Array) || bytes.length < 12) return null;
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return 'image/jpeg';
  }
  const png = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  if (png.every((b, i) => bytes[i] === b)) return 'image/png';
  const riff = String.fromCharCode(...bytes.slice(0, 4));
  const webp = String.fromCharCode(...bytes.slice(8, 12));
  if (riff === 'RIFF' && webp === 'WEBP') return 'image/webp';
  return null;
}

// ------------------------------------------------------------ EXIF strip
// Returns {bytes, mimeType, stripped} where stripped counts metadata
// segments/chunks removed. Throws invalid_image on any malformed
// container — fail closed, never forward unstripped bytes.

function pvStripJpeg(bytes) {
  // Walk marker segments until SOS (start of scan); entropy data
  // after SOS is copied verbatim (it cannot carry EXIF). Drop APP1
  // (EXIF + XMP), APP13 (Photoshop IRB: captions/paths), APP12
  // (Ducky: can carry text), and COM (free-text comment). Keep APP0
  // JFIF, APP2 ICC, APP14 Adobe, and all coding segments.
  const drop = new Set([0xe1, 0xec, 0xed, 0xfe]);
  const out = [bytes.slice(0, 2)]; // SOI
  let stripped = 0;
  let pos = 2;
  while (pos < bytes.length) {
    if (bytes[pos] !== 0xff) pvFail('invalid_image');
    let marker = bytes[pos + 1];
    // Skip padding 0xFF fill bytes before the real marker.
    let markerPos = pos;
    while (marker === 0xff && markerPos + 2 < bytes.length) {
      markerPos += 1;
      marker = bytes[markerPos + 1];
    }
    if (marker === undefined || marker === 0x00 || marker === 0xd8) {
      pvFail('invalid_image');
    }
    if (marker === 0xda) { // SOS: header + scan data to EOF, verbatim.
      out.push(bytes.slice(markerPos));
      pos = bytes.length;
      break;
    }
    if (marker === 0xd9) { // EOI before SOS: no image data.
      pvFail('invalid_image');
    }
    if (marker >= 0xd0 && marker <= 0xd7) { // RSTn, no payload (pre-SOS: odd but harmless)
      out.push(bytes.slice(markerPos, markerPos + 2));
      pos = markerPos + 2;
      continue;
    }
    if (markerPos + 4 > bytes.length) pvFail('invalid_image');
    const length = (bytes[markerPos + 2] << 8) | bytes[markerPos + 3];
    if (length < 2 || markerPos + 2 + length > bytes.length) {
      pvFail('invalid_image');
    }
    if (drop.has(marker)) stripped += 1;
    else out.push(bytes.slice(markerPos, markerPos + 2 + length));
    pos = markerPos + 2 + length;
  }
  if (pos < bytes.length) pvFail('invalid_image');
  return {parts: out, stripped};
}

function pvStripPng(bytes) {
  // Drop eXIf plus every text/time chunk (tEXt/iTXt/zTXt can carry
  // GPS text, tIME the capture time). Keep IHDR/PLTE/IDAT/IEND and
  // rendering chunks. CRCs of kept chunks are untouched.
  const drop = new Set(['eXIf', 'tEXt', 'iTXt', 'zTXt', 'tIME']);
  const out = [bytes.slice(0, 8)];
  let stripped = 0;
  let pos = 8;
  let sawIend = false;
  while (pos + 8 <= bytes.length) {
    const length = (bytes[pos] << 24) | (bytes[pos + 1] << 16) |
      (bytes[pos + 2] << 8) | bytes[pos + 3];
    const type = String.fromCharCode(...bytes.slice(pos + 4, pos + 8));
    if (length < 0 || pos + 12 + length > bytes.length) pvFail('invalid_image');
    if (drop.has(type)) stripped += 1;
    else out.push(bytes.slice(pos, pos + 12 + length));
    pos += 12 + length;
    if (type === 'IEND') { sawIend = true; break; }
  }
  if (!sawIend) pvFail('invalid_image');
  return {parts: out, stripped};
}

function pvStripWebp(bytes) {
  // Drop EXIF and XMP chunks; clear their VP8X feature flags so the
  // header does not promise metadata that is no longer there.
  const riffSize = bytes[4] | (bytes[5] << 8) | (bytes[6] << 16) |
    (bytes[7] << 24);
  if (riffSize + 8 > bytes.length) pvFail('invalid_image');
  const end = riffSize + 8;
  const out = [];
  let stripped = 0;
  let pos = 12;
  while (pos + 8 <= end) {
    const type = String.fromCharCode(...bytes.slice(pos, pos + 4));
    const length = bytes[pos + 4] | (bytes[pos + 5] << 8) |
      (bytes[pos + 6] << 16) | (bytes[pos + 7] << 24);
    const padded = length + (length % 2);
    if (length < 0 || pos + 8 + padded > end) pvFail('invalid_image');
    if (type === 'EXIF' || type === 'XMP ') {
      stripped += 1;
    } else {
      const chunk = bytes.slice(pos, pos + 8 + padded);
      if (type === 'VP8X' && length >= 1) {
        // Flags byte: ICC 0x20, Alpha 0x10, EXIF 0x08, XMP 0x04,
        // Animation 0x02. Clear EXIF/XMP only.
        chunk[8] &= ~0x0c;
      }
      out.push(chunk);
    }
    pos += 8 + padded;
  }
  if (pos !== end || !out.length) pvFail('invalid_image');
  const bodyLength = out.reduce((sum, part) => sum + part.length, 0);
  const header = new Uint8Array(12);
  header.set(bytes.slice(0, 12));
  const size = bodyLength + 4; // RIFF size counts 'WEBP' + chunks
  header[4] = size & 0xff;
  header[5] = (size >> 8) & 0xff;
  header[6] = (size >> 16) & 0xff;
  header[7] = (size >> 24) & 0xff;
  return {parts: [header, ...out], stripped};
}

export function stripPhotoMetadata(bytes) {
  const mimeType = sniffPhotoMime(bytes);
  if (!mimeType || !PHOTO_LIMITS.mimeTypes.includes(mimeType)) {
    pvFail('unsupported_photo_type');
  }
  const {parts, stripped} = mimeType === 'image/jpeg'
    ? pvStripJpeg(bytes)
    : mimeType === 'image/png' ? pvStripPng(bytes) : pvStripWebp(bytes);
  const total = parts.reduce((sum, part) => sum + part.length, 0);
  const clean = new Uint8Array(total);
  let offset = 0;
  for (const part of parts) { clean.set(part, offset); offset += part.length; }
  return Object.freeze({bytes: clean, mimeType, stripped});
}

// ------------------------------------------------------------- rate limit
// Isolate-local sliding windows per client key. This protects the
// shared free Neuron quota from one abusive client; it is not a
// global guarantee (each isolate counts separately) — a Cloudflare
// rate-limiting rule can be layered on by the coordinator if abuse
// ever shows up. Keys are hashed before storage so the limiter never
// holds a raw IP list; the map is capped and evicts oldest-first.
function pvHashKey(key) {
  let hash = 0x811c9dc5;
  for (let i = 0; i < key.length; i += 1) {
    hash ^= key.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(36);
}

export function createPhotoRateLimiter(options = {}) {
  const perMinute = options.perMinute ?? PHOTO_RATE_LIMIT_DEFAULTS.perMinute;
  const perHour = options.perHour ?? PHOTO_RATE_LIMIT_DEFAULTS.perHour;
  const maxKeys = options.maxKeys ?? 5000;
  const hits = new Map(); // hashedKey -> ascending timestamps (ms)
  return Object.freeze({
    // Returns {allowed:true} or {allowed:false, retryAfterSeconds}.
    // A rejected attempt is not recorded, so hammering does not
    // extend its own lockout.
    check(clientKey, nowMs) {
      const key = pvHashKey(String(clientKey || 'unknown'));
      const hourAgo = nowMs - 3_600_000;
      const list = (hits.get(key) ?? []).filter((t) => t > hourAgo);
      const minuteAgo = nowMs - 60_000;
      const inMinute = list.filter((t) => t > minuteAgo).length;
      let retryAfterSeconds = 0;
      if (inMinute >= perMinute) {
        const oldestInMinute = list[list.length - inMinute];
        retryAfterSeconds = Math.max(1,
          Math.ceil((oldestInMinute + 60_000 - nowMs) / 1000));
      } else if (list.length >= perHour) {
        retryAfterSeconds = Math.max(1,
          Math.ceil((list[0] + 3_600_000 - nowMs) / 1000));
      }
      if (retryAfterSeconds > 0) {
        if (list.length) hits.set(key, list); else hits.delete(key);
        return Object.freeze({allowed: false, retryAfterSeconds});
      }
      list.push(nowMs);
      hits.delete(key); // refresh eviction order
      hits.set(key, list);
      while (hits.size > maxKeys) hits.delete(hits.keys().next().value);
      return Object.freeze({allowed: true, retryAfterSeconds: 0});
    },
    get size() { return hits.size; },
  });
}

// ----------------------------------------------------------------- prompt
// The model is asked for food + portion only, in both languages, and
// told to ignore people/faces/text/documents and never identify a
// person. Locale only orders label emphasis; both labels are always
// requested because the nutrition index matches on either.
export function buildPhotoVisionPrompt(locale) {
  const system = 'You identify food in a photo for a meal-budget app. ' +
    'Reply with JSON only, no prose, no markdown fences.';
  const user = [
    'Look at the photo and list every distinct food or drink item visible.',
    'Ignore people, faces, hands, text, documents, packaging labels, and',
    'background objects. Never identify a person. If no food is visible,',
    'return {"items":[]}.',
    'For each item give: labelAr (Egyptian Arabic name), labelEn (English',
    'name), searchQueryAr and searchQueryEn (the cooked-food name a',
    'nutrition database would use), portionGrams as {"low":n,"likely":n,',
    '"high":n} estimated edible grams for the portion shown, confidence',
    'as a number 0..1, and alternatives (up to 3 other plausible foods',
    'it could be, each {"labelAr":...,"labelEn":...}).',
    'Do NOT estimate calories or nutrition of any kind.',
    'Portions are guesses from a photo: make low/high honestly wide.',
    `At most ${PHOTO_LIMITS.maxItems} items. The user language is ${locale === 'en' ? 'English' : 'Arabic'}.`,
    'Reply exactly: {"items":[{"labelAr":"...","labelEn":"...",',
    '"searchQueryAr":"...","searchQueryEn":"...",',
    '"portionGrams":{"low":0,"likely":0,"high":0},"confidence":0.0,',
    '"alternatives":[]}]}',
  ].join(' ');
  return Object.freeze({system, user});
}

// ------------------------------------------------------- output normalize
function pvCleanLabel(value) {
  if (typeof value !== 'string') return null;
  const text = value.trim().replace(/\s+/g, ' ');
  if (!text || text.length > PHOTO_LIMITS.maxLabelLength ||
      pvUnsafeText.test(text)) return null;
  return text;
}

function pvConfidence(value) {
  if (typeof value === 'number' && Number.isFinite(value) &&
      value >= 0 && value <= 1) {
    return Math.round(value * 100) / 100;
  }
  if (value === 'low') return 0.35;
  if (value === 'medium') return 0.65;
  if (value === 'high') return 0.9;
  return null;
}

// Uncertainty breakdown: the less sure the model is, the wider the
// portion range the user reviews. High confidence keeps the client
// contract minimum (±15% / point ±25%); medium forces at least ±30%,
// low (or unstated) at least ±45%. Widening only — a model range
// wider than the floor is kept as-is.
function pvWidenByConfidence(portion, confidence) {
  const spread = confidence === null || confidence < 0.5 ? 0.45
    : confidence < 0.8 ? 0.3 : 0;
  if (!spread) return portion;
  return normalizePortionGrams({
    low: Math.min(portion.low, portion.likely * (1 - spread)),
    likely: portion.likely,
    high: Math.max(portion.high, portion.likely * (1 + spread)),
  });
}

// Normalize untrusted model output into the wire shape
// parseVisionResponse accepts — and nothing else: unknown fields and
// any calorie claim are dropped, items without a usable label or
// portion are dropped, the list is capped. Returns null when the
// output is not an items-shaped object at all (caller falls back to
// manual search); an empty items array is a valid "no food" answer.
export function normalizeVisionItems(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw) ||
      !Array.isArray(raw.items)) {
    return null;
  }
  const items = [];
  for (const item of raw.items) {
    if (items.length >= PHOTO_LIMITS.maxItems) break;
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
    const labelAr = pvCleanLabel(item.labelAr);
    const labelEn = pvCleanLabel(item.labelEn);
    if (!labelAr && !labelEn) continue;
    let portion;
    try {
      portion = normalizePortionGrams(item.portionGrams);
    } catch {
      continue; // no honest portion, no item — never invent grams
    }
    const confidence = pvConfidence(item.confidence);
    const alternatives = [];
    if (Array.isArray(item.alternatives)) {
      for (const alt of item.alternatives) {
        if (alternatives.length >= 3) break;
        if (!alt || typeof alt !== 'object') continue;
        const altAr = pvCleanLabel(alt.labelAr);
        const altEn = pvCleanLabel(alt.labelEn);
        if (!altAr && !altEn) continue;
        if (altAr === labelAr && altEn === labelEn) continue;
        alternatives.push(Object.freeze({labelAr: altAr, labelEn: altEn}));
      }
    }
    items.push(Object.freeze({
      labelAr,
      labelEn,
      searchQueryAr: pvCleanLabel(item.searchQueryAr) ?? labelAr,
      searchQueryEn: pvCleanLabel(item.searchQueryEn) ?? labelEn,
      portionGrams: pvWidenByConfidence(portion, confidence),
      ...(confidence === null ? {} : {confidence}),
      alternatives: Object.freeze(alternatives),
    }));
  }
  return Object.freeze(items);
}

export {PHOTO_CONSENT_VERSION};
