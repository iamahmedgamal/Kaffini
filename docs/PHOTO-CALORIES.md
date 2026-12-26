# Kaffini photo calories — design & contract

Lane M (nutrition). Code: `src/photo-calories.mjs` (pure, no network, no
key). Tests: `test/photo-calories.test.mjs` (33 tests). This document is
the design the coordinator/server implementer builds against; the module
enforces the client-side half of every rule below.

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

Server duties, in order: authenticate/rate-limit → validate consent
version → sniff mime + size → strip EXIF again → hold in memory (or a
temp file outside any backup path) → call provider with the
server-env key, with a prompt that asks **only** for food items,
Arabic/English labels, search queries, portion gram ranges, and
confidence, and instructs it to ignore people, faces, text, and
documents and never to identify a person → normalize to the response
shape → **delete the photo in a `finally`** → respond with
`photoDeleted: true`. If deletion somehow fails, respond with
`photoDeleted: false` + a `photoId` so the client can call DELETE and
the orphan sweep (≤ 15 min ceiling — a deletion deadline, not a
retention period) removes it. Never log image bytes or the provider
payload; log only status, item count, latency, and error code.

Provider choice must satisfy the privacy copy: zero-retention / no
training on submitted images, and the provider named as a subprocessor
in the privacy policy before launch. If a provider cannot contractually
promise that, it is not eligible, whatever its accuracy.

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
(`buildDeletionRequestPlan`). Same-origin, no client key.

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

## Not built here / integration checklist

- No server code, provider adapter, or UI in this lane — the module is
  the client contract + flow logic only. Server implementer: endpoint
  above, env key, zero-retention provider terms, subprocessor listing,
  rate limits, orphan sweep, deletion confirmation.
- Coordinator: wire the upload UI to `transitionPhotoFlow` +
  `buildAnalyzeRequestPlan`, render ranges (never a point), candidates
  for `needs_manual_choice`, correction controls, deletion-pending and
  partial-total states, and the manual-search fallback entry on the
  consent screen itself.
- Nutrition lane: supply the index in the injected shape with real
  sources; `kcalPer100g: null` wherever a value is not sourced.
- Before launch: privacy-policy subprocessor entry, consent-version
  review, and a deletion drill (kill a request mid-flight, prove the
  sweep removes the photo and nothing reaches backups/logs).
