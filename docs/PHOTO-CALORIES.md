# Kaffini photo calories — design & contract

Lane M (nutrition) designed it; lane J built the server endpoint
(2026-12-27). Client code: `src/photo-calories.mjs` (pure, no network,
no key; tests `test/photo-calories.test.mjs`). Server code:
`src/photo-vision-core.mjs` (sniff/EXIF-strip/rate-limit/prompt/
normalize, pure) wired in `worker/index.mjs`; tests
`test/photo-vision-endpoint.test.mjs` (15 tests, fake AI binding).

## What it is

The user photographs a meal; a server-side AI vision service identifies
the food items and estimates portions; Kaffini maps each item to its own
nutrition layer and shows a calorie **range** the user reviews and
corrects before saving. Manual search is always available and is the
fallback for every failure path.

## Non-negotiables

1. **Consent before upload.** Nothing leaves the device until the user
   reads the privacy copy and explicitly agrees for the current consent
   version (`photo-calories-consent-1`). Declining is a first-class path
   into manual search, not a dead end. The state machine cannot reach
   `analyzing` without a grant (`consent_required`).
2. **No retention by default.** The photo is transient: processed,
   deleted on the server **before the response is sent**, on success,
   failure, and cancel alike. Not stored, not in backups, not used for
   training, image bytes never logged. Saving a result is blocked while
   a server deletion is unconfirmed (`deletion_not_confirmed`).
3. **Key server-side only.** The client talks only to Kaffini's own
   endpoint (`POST /api/photo-calories/analyze`, same-origin). The
   vision-provider key lives in the server environment
   (`PHOTO_VISION_API_KEY` — name only; the value never ships to, or is
   typed into, the client). The module rejects any key-shaped field in
   client input (`client_key_forbidden`) and any non-`/api/` endpoint
   (`invalid_endpoint`), so wiring a provider directly from the client
   fails loudly instead of silently.
4. **No fake precision.** Portions and calories are always ranges
   (low / likely / high). Portions round to 5 g; a point portion becomes
   ±25%, a provider range narrower than ±15% is widened. Calories round
   to 5–10 kcal, outward. A user-weighed portion narrows to ±5% and is
   still a range. The camera cannot see oil, sugar, or what is under
   the top layer — the UI must never show a single exact number.
5. **Vision identifies; the nutrition layer counts.** The vision task is
   food + portion only. Any calorie number in a provider response is
   stripped and flagged (`ignoredProviderCalories`), never used.
   Calories come only from the nutrition layer; unmatched food yields
   `kcal: null` and a **partial** total, never an invented number.
6. **Ambiguity asks the user.** A tied nutrition match returns
   `needs_manual_choice` with candidates and no calories until the user
   picks. Low-confidence items are flagged `needsReview`.

## Flow

```
idle
 └─ select_photo ─▶ consent_required ── decline_consent ─▶ manual_search
                      │ grant_consent                        (fallback)
                      ▼
                 ready_to_upload ── start_upload ─▶ analyzing
                      (EXIF stripped,                  │  │
                       consent granted)      success ──┘  └── failure/cancel
                                                  ▼                ▼
                                               review        manual_search
                                                  │        (deletion pending
                                       confirm ───┘         until confirmed)
                                       (blocked while
                                        deletion pending)
                                                  ▼
                                              confirmed
```

- Photo **bytes/file never enter flow state** — meta only (mime, size,
  dimensions, `exifStripped`) — so state can be rendered/logged safely.
- EXIF (GPS/device/time) is stripped on the client before upload
  (`metadata_not_stripped` blocks upload otherwise) and again on the
  server before the provider call.
- Limits: JPEG/PNG/WebP, ≤ 8 MiB, ≤ 12 identified items. Server must
  additionally sniff the real mime type, enforce the size cap while
  streaming, downscale before the provider call, and rate-limit per
  user/IP.
- Cancel before upload resets cleanly. Cancel/failure after upload
  keeps `deletion: pending` until the server confirms; the client then
  calls the deletion endpoint (below) if confirmation never arrives.

## Server endpoint contract (provider-agnostic)

The provider is a server implementation detail. Any vision provider
that can return the normalized shape below works; swapping providers
changes server code only, never the client.

### `POST /api/photo-calories/analyze`

`multipart/form-data`, same-origin credentials:

| Field | Value |
|---|---|
| `photo` | the image file (EXIF already stripped client-side) |
| `locale` | `ar` \| `en` |
| `consentVersion` | `photo-calories-consent-1` (server rejects stale) |
| `retention` | `none` |
| `task` | `identify_food_and_portion_only` |

Server duties, in order (as built, lane J): rate-limit per IP
(4/min + 20/hour default, env-tunable, isolate-local) → validate
consent version / retention / task / locale, unknown fields rejected
→ sniff mime from magic bytes + 8 MiB cap → strip EXIF again
server-side, fail-closed on a malformed container (JPEG APP1/APP12/
APP13/COM, PNG eXIf/text/time chunks, WebP EXIF/XMP chunks + VP8X
flags) → hold **only in request memory** → call the provider with a
prompt that asks **only** for food items, Arabic/English labels,
search queries, portion gram ranges, and confidence, and instructs
it to ignore people, faces, text, and documents and never to
identify a person → normalize (calorie claims and unknown fields
dropped; portion ranges widened by confidence: medium ≥ ±30%, low
≥ ±45% — the uncertainty breakdown the review UI renders) →
validate against `parseVisionResponse` → **zero the buffers in a
`finally`** → respond with `photoDeleted: true`. The photo is never
written to KV/R2/cache/disk/log, so there is no orphan to sweep and
deletion cannot fail; error responses also carry `photoDeleted:
true`, a `photoId`, and `fallback: {mode: 'manual_search'}`. Logs
carry only item count, stripped-segment count, and latency. No
server-side downscale exists on the free Worker (no image decode);
the client already caps at 1600px and the server caps bytes.

Provider as built: **Cloudflare Workers AI** via the existing
`env.AI` binding — no key anywhere — model
`@cf/meta/llama-3.2-11b-vision-instruct` (zero data retention per
Cloudflare's model page, checked 2026-12-27; LLaVA-1.5 deprecated
2026-11-20). Zero cost on Workers Free: the 10,000 Neurons/day cap
fails requests past it instead of billing, and every provider
failure (disabled, binding missing, timeout, invalid output, quota
exhausted, license not yet agreed) answers the manual-search
fallback, never invented items. Kill switch
`PHOTO_VISION_ENABLED=0`; model/rate-limit/timeout are wrangler vars.
**One-time account step before first live use:** agree to Meta's
license for the model (Cloudflare llama-vision tutorial:
`cf ai run @cf/meta/llama-3.2-11b-vision-instruct --body
'{ "prompt": "agree" }'`); until then the endpoint honestly answers
`vision_provider_error` + manual fallback. Cloudflare must be named
as a subprocessor in the privacy policy before launch.

### Response (normalized, provider-agnostic)

```json
{
  "photoDeleted": true,
  "provider": "any-provider",
  "model": "any-model",
  "items": [
    {
      "labelAr": "أرز أبيض",
      "labelEn": "White rice",
      "searchQueryAr": "أرز أبيض مطبوخ",
      "searchQueryEn": "cooked white rice",
      "portionGrams": { "low": 150, "likely": 200, "high": 250 },
      "confidence": 0.9,
      "alternatives": [{ "labelAr": "أرز بالشعيرية", "labelEn": "Rice with vermicelli" }]
    }
  ]
}
```

`portionGrams` may be a point number (widened client-side);
`confidence` may be 0–1 or `low|medium|high`. Calorie fields, if a
provider emits them, are stripped by `parseVisionResponse`.

### `DELETE /api/photo-calories/analyze/:photoId`

Idempotent explicit deletion for the pending/cancel path
(`buildDeletionRequestPlan`). Same-origin, no client key. As built:
nothing is ever stored, so any well-formed id confirms immediately
with `{ok, photoId, photoDeleted: true, retention: 'none', stored:
false}` and is safe to retry; a malformed id is a 400.

## Nutrition mapping & manual correction

The nutrition layer is **injected**, not imported (it lands in its own
lane): entries are
`{ id, nameAr, nameEn, aliasesAr?, aliasesEn?, kcalPer100g, source? }`,
with `kcalPer100g: null` when unknown — unknown stays unknown.

- `searchNutritionIndex` ranks deterministically (exact name 100, exact
  alias 95, all-tokens 80, token-prefix 60, substring 40; ties by id
  code points, never `localeCompare`), with Arabic-aware normalization
  (diacritics/tatweel stripped; أ/إ/آ→ا, ة→ه, ى→ي, ؤ→و, ئ→ي;
  Arabic-Indic digits westernized). Input order never changes results.
- `mapItemToNutrition` auto-accepts only a clear winner (score ≥ 40,
  not tied within 2); otherwise `unmatched` / `needs_manual_choice` /
  `nutrition_unavailable`, all with `kcal: null`.
- `estimatePhotoCalories` totals only estimated items and labels the
  total `partial` with an excluded count when anything is unresolved.
- `applyManualCorrection` handles `set_portion` (optionally `weighed`),
  `select_entry`, `rename` (re-maps), and `remove`, recording
  `correctedFrom` for the review UI. Every correction recomputes from
  the nutrition layer; none accepts a typed-in calorie number.

## Deterministic fallback

`manualSearchFallback({ query, reason })` + `createManualEstimate`
cover: `consent_declined`, `upload_failed`, `vision_unavailable`,
`vision_no_food_found`, `food_unmatched`, `food_ambiguous`,
`user_chose_manual`. Same index, same ranking, same range-shaped
estimate — one review UI for both paths, and the feature is fully
usable with no photo, no upload, and no provider at all.

## Privacy copy (shown before upload)

Source of truth: `PHOTO_PRIVACY_COPY` in the module (Egyptian Arabic +
English, same content). In short, both languages state: the photo goes
to Kaffini's server for food recognition; it is not stored, is deleted
right after analysis success or failure, and is never used for
training; photograph food only — no people or documents; the result is
a rough range to review and correct, not an exact number; manual
search works with no photo; and the estimate is general guidance, not
medical/dietary advice. Consent copy changes require a new
`PHOTO_CONSENT_VERSION` and re-consent.

## Web UI wiring (lane B, 2026-12-27)

The calories screens in `web/` now wire this contract end to end on
the client: photo pick -> on-device EXIF strip (canvas re-encode,
max 1600px, JPEG) -> consent copy verbatim -> grant uploads the
stripped blob to `POST /api/photo-calories/analyze`, decline/delete
send nothing and land in manual search. The review renders the range
breakdown with confidence wording, source labels, candidates for
`needs_manual_choice`, portion/weighed/rename/remove correction,
partial totals, and deletion-pending blocking the save until
confirmed (DELETE retry when the server returns a `photoId`;
`parseVisionResponse` accepts and surfaces that field). Any
analysis failure falls back to manual search with the photo dropped
locally. The nutrition index comes from
`src/calories-ui.mjs:photoNutritionIndex` over the bundled
USDA/Open Food Facts book; pending items stay `kcalPer100g: null`.

## Integration state / checklist

- Server endpoint built (lane J, above); UI wired client-side in
  lane B. Success wire shape is exactly `{items, photoDeleted,
  provider, model}` so `parseVisionResponse` accepts it unchanged.
- Coordinator before deploy: agree to Meta's license on the
  Cloudflare account (above), deploy, then live-probe with a real
  food photo (Arabic labels + portion sanity are unproven until a
  real model answer is reviewed — the fake-binding tests prove the
  contract, not model quality).
- Nutrition lane: supply the index in the injected shape with real
  sources; `kcalPer100g: null` wherever a value is not sourced.
- Before launch: privacy-policy subprocessor entry (Cloudflare),
  consent-version review, and a deletion drill (kill a request
  mid-flight; nothing should exist in KV/logs/backups because
  nothing is ever written).
