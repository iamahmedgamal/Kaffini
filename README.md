FPMA Egypt research review (2026-12-28): a separate CAPMAS/FAO monthly-average metadata probe and fail-closed parser. Current October series are stale, third-party rights pending, no price data imported, no app/solver integration or deployment. See [FPMA research reference](docs/FPMA-RESEARCH-REFERENCE-2026-12-28.md).

Price reference coverage review (2026-12-28): SW v26, standalone 3,432,799 bytes; distinguish recent observed references, old-only and unavailable by view date, retain last received API snapshot date. No solver, data or deployment change.

Mobile coverage review (2026-12-27): SW v25, standalone 3,430,961 bytes; compact actionable disclosure preserves every uncovered requested slot. No price, selection, solver or deployment changes.

Motion/food review (2026-12-27): SW v24, standalone 3,429,056 bytes; 43 local assets, 14/176 original draft recipes with representative photos. No prices, solver, or deployment changed.

UX/pricing-integrity review (2026-12-27): SW v23, standalone 3,399,196 bytes. Solver total and budget gap stay on the fictional basis; unreviewed seller listings are shown only as dated exact product/pack references. Calendar selection contrast and readable type improved. Native date presentation source-only; device QA still pending. No deployment.

Integrated review (2026-12-27): **176 original unpriced drafts** (167 mains/9 light), **384 additional licensed browse-only source recipes** (none planner-eligible), 82 canonical ingredients. Actual Web Node 922/922 and Chromium archive/calendar/average/studio/catalog checks passed; WFP refresh unit 11 passed / 1 optional skipped. 41 WebP assets, 12 precise original recipe photos, 164 original recipes remain unpictured. 3 generated decorative step illustrations. SW v22, exact standalone 3,400,374 bytes. Date/area/source review required before any independent-seller average; stale WFP references cannot be used as live prices. Native asset/catalog pin branch separate; actual updated native compile pending. No deployment.

Separate 3D-focused web review: SW v22, standalone 3,400,374 bytes. Actual three project-generated transparent contextual wallet/kitchen/pantry WebP illustrations with source SHA in `docs/brand/step-hero-art.json`; original board retained. Mobile primary navigation remains bottom only; local pantry/plan choices and edit actions are functional. Existing exact recipe photos and native asset pins unchanged by this artwork. No price source or calculation changes, no deploy.

Combined calendar + pricing + photos review: SW v20, standalone 1,751,195 bytes. 41 local thumbnails (35 licensed actual food/ingredient images and 6 generated generic appliances), 12 exact catalogue recipe mappings and 21 ingredient mappings; 146 unpictured catalogue recipes remain accurately unpictured. Trial fava plate and rice/lentils explicitly use representative photographs of the same dishes; garnish/quantities may differ. No new false exact map. `src/source-average.mjs` and `docs/SOURCE-AVERAGE.md`: explicit per-ingredient independent seller average (3+ reviewed matching observations, no checkout), in-memory local receipt only. Source engine/native unchanged here; Android asset pin update required before integrated release.

Onboarding review: budget first, separate adults and children (each counts as one full serving; not nutrition advice), days/meals then restrictions then kitchen, city and optional store choice last. Old saved adult-only total restores as adults with 0 children.

Weekly calendar review: SW v18, standalone 1,366,381 bytes. Select any planned day, show all days explicitly, and print/export all requested slots; sticky trial cost and coverage stay distinct from observed receipts. Native still uses its verified prior week layout.

Imported-price planner review: SW v17, standalone 1,352,869 bytes. Private price-only local comparison from Settings for existing shopping needs; no change to synthetic calculation or checkout guarantee.

Weekly planner review: SW v16; standalone 1,338,860 bytes. 1–7 days, all 21 slots optional, complete candidate only; no proven minimum after bounded search. Prices remain fictional checkout inputs and dated observations are not a live cart.

# Kaffini — كفّيني · Egyptian meal-budget prototype

> ## ⚠ TWO PRICE WORLDS — READ FIRST
> **Seller prices are dated public-page snapshots** (seller + source +
> observed date on every row, stale rows demoted, never live shelf truth
> and never a shopping recommendation). **The trial checkout beside them
> is fictional** — its stores, stock and totals are labelled fictional in
> the UI and in every shared/printed/CSV text.
> **أسعار البائعين لقطات من صفحاتهم بتاريخها، وخطة التجربة اللي جنبها
> خيالية ومكتوب عليها كده.**
> No ordering, account or payment exists. Recipes are original untested
> drafts; calorie numbers are sourced ranges, not medical advice, and no
> allergy-safety claim is made anywhere.

**Kaffini / كفّيني** is the approved product/repository name. This is an
internal lab prototype (planner fully offline-capable; seller prices/AI/
photo call Kaffini's own Worker when reachable, saved-copy fallback):
given a budget, household, requested meals, equipment, declared allergies,
dislikes and confirmed pantry lots, it finds the cheapest complete plan
over a bounded fictional fixture — or says honestly why it cannot
(over budget with the exact gap, no feasible menu, or prices unknown).
Merged to `main` and the price/AI Worker is live at
https://kaffini-prices.ahmedgamalhq.workers.dev (Cloudflare free tier,
$0; see HANDOFF for exact deploy proof). Extracted seller prices are
real public-page snapshots with seller + source + date, never live
truth; the trial checkout beside them stays fictional and labelled.
Current status and handoff notes live in [HANDOFF.md](HANDOFF.md). Read the first section for the latest canonical review. The approved plate/check/spoon vector is [here](docs/approved-identity/mark.svg); the earlier initial-letter proposal is historical only. The isolated Android source preview is linked in the handoff; it is not a production APK.

## Current state (integrator round + closure audit, 2026-12-27)


- `npm test`: **922/922 pass** (deterministic Node unit/invariant suite,

  no dependencies, no network; TMPDIR outside the repo).
- Live API wired into the web UI (seller prices + AI explain, saved-copy
  fallback), calories search/photo screens, photo-vision endpoint in
  the Worker, 176-recipe catalog, 291 extracted price rows, seller
  basket as the result hero over the fictional total, real today/
  tomorrow plan dates, opt-in planner persistence, SW v15, demo 1,334,396 bytes.
- App shell (2026-12-27): bottom navigation screens
  الرئيسية/الخطة/التسوق/السعرات/وصفات (Home/Plan/Shopping/Calories/
  Recipes), side rail on desktop, served at the live Worker root
  from KV app assets; /api/*, cron and AI unchanged.
- Screenshot matrix proven 2026-12-27: 74 real headless-shell captures
  (6 states x AR/EN x light/dark x 320/390/1440 + print), 0 horizontal
  overflow, 0 contrast failures. Device/Ahmed screenshots still owed.
- Default fictional example: 180.00 EGP budget → **158.00 EGP fictional
  minimum**, 4/4 requested meals; a 1.00 EGP budget returns the same 4/4
  plan with an exact 157.00 EGP gap. Unknown prices return
  `no_priced_plan`, never fabricated zeros.
- **Standalone demo repaired (round 5), regenerated every round since:**
  the tracked demo previously did not parse (module private names
  collided in one script scope). `scripts/build-demo.mjs` now scopes
  each module, lifts only its exports, verifies every import against the
  bundle list (target bundled earlier, imported names really exported),
  parse-checks before writing, and refuses a bundle that lost its
  fictional-data labels. The tracked `meal-budget-demo.html` is
  regenerated from source every round (847,284 bytes at the closure
  audit, zero `serviceWorker` references);
  `node scripts/build-demo.mjs --check`
  is the drift gate and reports sizes/hashes/first differing line.
- **CSV export is wired into the UI (round 6):** plan and shopping-list
  download buttons (fictional-labelled in AR and EN) download the
  round-5 pure CSV builders as a local file — UTF-8 BOM, CRLF, the
  fictional `price_basis` disclaimer on every data row, fictional
  filenames, formula-injection sanitisation, row/char caps. Nothing is
  uploaded; download failures are surfaced, not swallowed.
- **Calories screens (lane B, 2026-12-27):** header «السعرات» opens
  search (Arabic/English, USDA FoodData Central / Open Food Facts
  source beside every number, pending items honestly unknown), a
  per-meal/day log, and photo plate estimation with consent, range
  breakdown, uncertainty, manual correction and deletion states;
  plan meals/days carry per-person kcal with missing items named.
  The vision endpoint is in `worker/` (lane J, Workers AI, zero
  retention by construction); analysis failure falls back to manual
  search (see HANDOFF).
- **Not proven:** device/Ahmed screenshots and his verdict, real-browser
  CSV download / spreadsheet rendering, real service-worker install/
  offline lifecycle on a device, first Mon/Thu cron run in KV, and live
  photo-vision (Meta license + probe). The 74-capture headless matrix
  above is real but is not a device trial. `scripts/dom-snapshot.mjs`
  produces text evidence only and labels itself **NOT A SCREENSHOT**.

Round 4 (8 parallel lanes): budget scenarios panel (what-if ±%, tiers,
per-day allowance, fictional-labelled), 8 more draft recipes (32 total),
i18n grouping/plurals/ListFormat, deeper a11y (skip link, 320px/200%,
forced-colors, ≥48px targets), PWA manifest + offline service worker
(no icon invented — install prompt needs Ahmed-approved 192/512px icons),
catalog/fixtures validation hardening, WhatsApp-friendly share text with
reconciliation and length caps, docs/DOM-snapshot evidence refresh.

Round 5 (8 lanes): engine property/fuzz hardening, catalog draft/safety
marking and recipe search/filter (Arabic-normalised, never deselects),
CSS polish with measured contrasts, share CSV export builders, service
worker v3 allowlist-only runtime cache, standalone-demo module-scoping
fix, scenario/cost-breakdown detail. 228/228 tests.

Round 6 (6 lanes): CSV export wired into the UI (above); planner flows
(Enter advances/adds, pantry draft/expired-lot guards, per-field
validation, Arabic-Indic digit input, no-feasible exits); engine/catalog
fail-open hardening (plain-data snapshots, stable error codes); a11y/i18n
(lang-toggle voice, localized meta/title, RTL offline fallback, progress
`aria-valuetext`); print/share (fictional print header on every result
tab, `beforeprint` opens details and restores after, tick state prints,
fictional share titles); catalog browse («المختارة بس» selected-only chip
with count, honest empty state, hidden-selected count, live meal counts,
ingredient previews). 283/283 tests; demo regenerated (310,569 bytes).

Round 7 (9 lanes): engine allergy-token fail-open closed + branch-and-bound
split search; catalog 36 total (35 mains + 1 light) with closed-vocabulary
preferences; share/CSV cap/arithmetic/sanitization hardening; CSS recipe
grid/hover/progress/reduced-motion; SW v5 runtime-store poisoning guards +
Accept-Language offline fallback; scenarios per-meal/coverage/break-even +
integer-exact cost splits; planner stale-lot/ineligible-selected guards;
build-demo import verification + snapshot CSV/drift gates; fixtures catalog
identity sync (allergy exclusion now real in the priced demo). 369/369
tests; demo regenerated (359,755 bytes). Round 8 then took the catalog to
40 and the demo to 571,012 bytes (572/572); see HANDOFF.

## Features on this branch

- **Guided wizard (AR/EN, RTL/LTR):** three keyboard-operable steps —
  budget/household/city/store preference; exact requested meal slots,
  equipment, declared allergies, disliked ingredients and recipe scope;
  explicitly confirmed dated pantry lots (add/remove, up to 60, draft lots
  must be added or cleared, never silently omitted) and final review.
  Enter advances/adds instead of dead-ending, numeric fields accept
  Arabic-Indic digits (١٨٠) as well as Latin digits, and validation is
  per-field with the first invalid field focused.
  Cairo is only a fictional data example; Giza, Alexandria and Other are
  intentionally unsupported with **no substitution** of Cairo prices.
  Store A/B are fictional preferences; selecting one disables split
  comparison. Any edit clears the stale result; nothing (budget, meals,
  restrictions) ever changes automatically — the budget-gap state offers an
  explicit "Use minimum as budget" action that returns to setup and
  requires recalculation.
- **Solver (`src/engine.mjs`):** deterministic, integer-piaster, full-pack
  checkout (see *Calculation contract*). Stable machine-readable error
  codes on every rejection, identical result/diagnostics shape across all
  five statuses, code-point (locale-independent) tie-breaking.
- **Two data modes, never mixed:**
  - *Original fictional priced example:* 7 synthetic recipes, 2 fictional
    stores, fictional prices/stock/dates.
  - *Expanded original catalog (unpriced):* `data/recipes.json` holds 176 original bilingual recipe drafts (167 main-meal candidates + 9 light
    dishes explicitly unavailable as a full meal) over 82 ingredients.
    By meal, the 167 mains split 48 breakfast / 117 lunch / 160 dinner
    (a main may serve more than one meal; light dishes are listed for
    breakfast/dinner but never count as a full meal);
    `src/catalog-data.mjs` is its generated, test-verified mirror for
    offline use. The user explicitly selects 1–12 eligible main recipes;
    nothing is silently sliced or auto-reduced, a selection that becomes
    ineligible stays visible and must be removed by hand, and light
    dishes are visibly disabled. This mode deliberately has **no stores and
    no prices** — it never borrows the fictional example's prices. If
    shopping is required the result is not-computable; only a fully
    pantry-covered selection can legitimately cost zero. Catalog structure
    is validated before use (duplicate ids, servings, quantities and
    derived allergen fields; stable `catalog_invalid` errors). Browsing
    (rounds 5–6): name/ingredient search with Arabic normalisation, meal
    filter, a «المختارة بس» selected-only chip with count (session-only,
    filtering never deselects), hidden-selected count, live meal counts,
    ingredient previews and an honest empty state.
- **Result workspace:** four views — meal plan, shopping receipt, pantry,
  settings — as a keyboard tablist (arrows/Home/End, RTL-aware,
  `aria-controls`/`aria-labelledby`). Retained choices can be edited or the
  unchanged result reopened. The budget ledger keeps the exact meal count,
  complete checkout total, remaining budget or explicit gap, plus derived
  per-person / per-meal / per-person-meal splits (`src/cost-breakdown.mjs`;
  non-divisible splits are labelled approximate, the total never changes).
  Unknown prices stay unknown — no progress bar implies a price.
- **Shopping receipt:** packed quantities, fictional per-store
  subtotal/delivery/total, non-additive order-minimum note, tick-off
  checkmarks with a live count, picked-progress bar, "show only not ticked
  yet" toggle and clear-ticks. Ticking never changes cost. Actions:
  copy list, native share (only when the browser offers it), download
  shopping-list CSV (fictional prices) and print receipt. The printed
  receipt is complete even under the remaining-only filter, carries a
  fictional-price warning header (hoisted to every result tab in round 6;
  `beforeprint` opens collapsed details and restores them after, and tick
  state prints), and print CSS forces a light palette so a dark theme
  never prints cream-on-white.
- **Shareable meal plan:** copy/native-share of the plan itself
  (`src/share-plan.mjs`), plus a download-plan-CSV (fictional prices)
  button. Shared/copied text always carries the
  fictional-price disclaimer (and, for the plan, the
  not-a-nutrition-plan line), per-store subtotal/delivery and the exact
  total, each labelled fictional in AR and EN; non-integer or negative
  totals are never printed. Share/copy failures are surfaced to the user,
  not swallowed.
- **Appearance & language:** approved olive/cream/tomato identity, light /
  dark / system appearance, AR/EN switch with localized document title and
  localized weekday/date slot headings. Theme (`kaffini-appearance`)
  and language (`kaffini-lang`) persist in `localStorage`; planner
  choices persist only if the user opts in (`kaffini-planner`, off by
  default, erasable in the Pantry step) — no account, never sent.
- **Accessibility (rounds 3–6):** control borders ≥3:1 in both themes
  (`--control-line`), visible focus rings including ledger buttons,
  validation sets `aria-invalid` and focuses the first invalid field,
  human dates in `aria-label`s, warning state readable without background
  colour, `prefers-reduced-motion` respected, skip link, 320px / 200%
  type and forced-colors handling, ≥48px targets, lang-toggle voice,
  localized meta/title, RTL offline fallback, progress `aria-valuetext`.
  These are static/code
  checks plus earlier browser sampling — a fresh screenshot pass of the
  current UI is still owed (see *Current state*), so they are not claimed
  as device-proven.
- **Budget scenarios (round 4, `src/budget-scenarios.mjs`):** what-if
  ±% budget tiers and per-day allowance derived from the fictional
  minimum, integer-piaster exact, every label carrying the fictional
  disclaimer in AR and EN. Scenarios never change the entered budget or
  the plan by themselves.
- **PWA / offline shell (round 4, hardened rounds 5–6):**
  `web/manifest.webmanifest` + `web/sw.js` (cache `v5`) precache the app
  shell and `src/` modules same-origin when served over http(s);
  runtime caching is allowlist-only (shared/exported/downloaded URLs are
  never cached) with a bilingual offline fallback; registration is
  protocol-guarded and stripped from the standalone file, so `file://`
  never registers a worker. The DOM snapshot gates precache coverage of
  every module the page imports and the demo bundles.
  **Icons:** approved exact launcher PNGs at 192px and 512px icons, plus maskable 512px, are declared and precached; do not claim "installable" before actual device/install tests. Real install/offline lifecycle on a device is likewise unproven.

## Privacy — what leaves the device

- No account, no analytics, no external fonts, images or scripts. The
  only network calls are to Kaffini's own API
  (`https://kaffini-prices.ahmedgamalhq.workers.dev`): `GET /api/health`
  and `GET /api/prices` on load (no planner data sent; validated seller
  rows with source+date replace the embedded snapshot, which stays as
  the labelled saved copy when the API is unreachable), and
  `POST /api/ai` only when the user taps «ليه الاقتراح ده؟» (recipe
  facts only — never allergies, budget amount or prices; deterministic
  fallback text when AI is down). No key ever reaches the client.
  Same-origin static files (plus the service-worker shell precache over
  http(s)) are the only other requests; the worker never intercepts or
  caches the cross-origin API.
  planner, calorie search and day log make no network calls at all.
  Exactly two explicit, user-triggered calls go to Kaffini's own
  same-origin API and nowhere else: the optional smart-match button
  (`POST /api/ai`, food name + canonical item names only, deterministic
  fallback when unavailable) and, only after the consent screen is
  accepted, a plate photo (`POST /api/photo-calories/analyze`,
  EXIF-stripped on the device, deleted server-side after analysis,
  never stored or used for training; declining sends nothing and lands
  in manual search). No provider key ever reaches the client.
- **`localStorage` keys:** `kaffini-appearance` (theme), `kaffini-lang`
  (language), and — only after explicit opt-in — `kaffini-planner`
  (planner choices on this device only, erasable; off by default and
  never transmitted).
- Sharing/printing is user-initiated only (copy, native share sheet,
  print, or CSV download), and the shared/printed text always carries
  the fictional-data warning (every CSV data row carries it as its
  `price_basis`). A CSV download is a local file the browser saves on
  the device — nothing is uploaded, and nothing is sent anywhere by the
  app itself.
- `web/index.html` carries `noindex,nofollow`; this is an internal lab,
  not a public site. Planner persistence wording is Ahmed's to approve
  before any launch (see *Decisions only Ahmed can make*).

## Run, test, build

Prerequisites: Node 20+ (plain ESM, **zero dependencies** — nothing to
install, nothing downloaded; `npm test` is `node --test test/*.test.mjs`,
which needs a shell that expands the glob). The demo server additionally
needs `python` on PATH (standard library only; on systems with only
`python3`, run `python3 -m http.server 4290 --bind 127.0.0.1` instead).
No build step is needed to run the demo from source.

```sh
npm test                  # deterministic tests (count in Current state) (node --test test/*.test.mjs)
npm run demo              # loopback-only HTTP on 127.0.0.1:4290
                          # then open http://127.0.0.1:4290/web/
npm run build:demo        # regenerate meal-budget-demo.html from web/ + src/
node scripts/build-demo.mjs --check      # fail if the tracked demo has drifted
node scripts/build-demo.mjs --out /tmp/demo.html   # standalone copy elsewhere
node scripts/dom-snapshot.mjs            # text evidence to stdout
node scripts/dom-snapshot.mjs out.txt    # …or to a new file (do not commit it)
```

- `meal-budget-demo.html` is the same demo as one self-contained offline
  file (no server, no internet). It is generated by
  `scripts/build-demo.mjs` (modules in dependency order, each wrapped in
  its own scope with only its exports lifted, imports verified against
  the bundle list before their syntax is stripped, bundle parse-checked,
  fictional AR/EN labels and `noindex` required, no bundler, no network;
  sources are BOM/CRLF-normalized so the output is platform-identical,
  and `--out` refuses to overwrite an existing repo file) and is tracked
  in git — **regenerate it with `npm run build:demo` after any `web/` or
  `src/` change**, and gate with `node scripts/build-demo.mjs --check`
  (drift reports tracked vs expected sizes, hashes and the first
  differing line), so the single file cannot silently drift or break
  again (see the known-broken note in *Current state*).
- `scripts/dom-snapshot.mjs` exits non-zero if any of its evidence checks
  fail (missing i18n pair or inline `phrase()` script leak, duplicate
  dict keys or element ids, CSS/manifest/precache static gates,
  unexpected engine status, missing fictional disclaimer in any single
  share/CSV/scenario variant, CSV BOM/CRLF/filename shape, tracked demo
  drifted from `web/` + `src/`, non-deterministic solve, any of the 21
  synthetic fixture cases no longer matching its expected outcome or
  losing its fictional/lean/`covers` shape), so a green exit
  is part of the evidence. It prints deterministic **text** evidence:
  static DOM inventory, resolved AR/EN i18n strings with completeness
  checks, a static CSS scan (print/focus/theme rules as source text),
  PWA manifest/precache coverage, computed engine states (within budget,
  over budget, no priced plan, no feasible menu, expanded unpriced
  catalog), a determinism check, all 21 synthetic fixture cases
  re-solved against their expected outcomes (by status, with `covers`
  tags), the AR/EN share texts, CSV export summaries, and the
  standalone-demo drift gate. It is labelled NOT A
  SCREENSHOT throughout: layout, colour, spacing, overflow and tap
  targets are not proven by it. Generated snapshots are report evidence,
  not tracked artifacts — do not commit them unless a tracked-snapshot
  pattern is deliberately adopted; the script refuses to overwrite an
  existing repo file.

### Browser suites (need a real Chromium + Playwright)

`test/browser.mjs`, `test/catalog-browser.mjs` and
`test/premium-browser.mjs` drive the actual demo in Chromium (AR/EN,
320/390/1440 px, light/dark, 130% type, keyboard paths, contrast sampling,
zero off-origin requests). They are **not** part of `npm test` and the
project downloads nothing for them: start `npm run demo`, set
`PLAYWRIGHT_MODULE` to a locally installed Playwright and `CHROMIUM_PATH`
to a local Chromium, then e.g. `node test/browser.mjs`. Optional
`QA_URL` (default `http://127.0.0.1:4290`) and `QA_OUTPUT` (default
`evidence/`, untracked) override the target and screenshot directory.
These suites passed at earlier checkpoints; the round-2/3/4/5/6/7 UI still owes a
fresh screenshot pass (see *Current state*).

## Calculation contract

- Inputs: dated price snapshot, requested household and exact meals (1–6
  slots, 1–12 people, slots within 7 days), integer piaster budget,
  canonical ingredient IDs, amount/unit normalizer (g/kg, ml/l, unit; no
  mass↔volume or fractional canonical units), confirmed dated pantry lots,
  equipment, explicit dislikes and declared allergen exclusions.
- Local original recipe examples specify serving yield, eligible meals,
  equipment, ingredients. Batch scales via ceiling; all requested slots
  must be filled. Model-only surplus serving reuse requires already cooked
  same recipe, fridge flag, and max one-day fixture reuse; this is not
  food handling advice. Pantry earliest-expiry lots consumed exactly once
  per plan and unusable after date.
- Checkout: all unmet ingredient quantities aggregated, each selected offer
  uses full pack count ceil(required/pack amount) and pays full integer
  piaster shelf price. Leftover unused purchased amount displayed, no
  fractional pack savings. One offer/pack size per ingredient/store in
  this prototype; paid split of one ingredient across stores not searched.
  Store simulated stock must cover full pack count, price observed and
  valid-through dates required, expiry and snapshot age enforced. No
  invented prices, missing stock or free lines. A pantry-only basket has
  no delivery or minimum.
- A complete one-store or optional exactly two-store cart is evaluated.
  Every needed item must be bought, both stores meet independent minima,
  both delivery fees included; no fictitious filler. Same-menu comparison
  and separately global best single vs split options are returned. Minimum
  over all eligible fully priced menu/cart candidates in the bounded
  fixture only (not a market guarantee). Price completeness/stock
  eligibility always required, price validity is snapshot-date only, not
  future availability.
- Allergen exclusion uses provided ingredient label metadata; declared
  allergy plus unknown metadata excludes. Unknown ingredients / invalid
  unit or quantity fail validation; never claim real food safety, allergy
  safety, nutrition completeness or actual dietary equivalence. Dislike
  and equipment are hard exclusions. Alternative menus have same requested
  slots and restrictions. No silent relaxation.
- Status `within_budget` (classification feasible); `over_budget`
  (infeasible budget, exact gap and verified-offer minimum);
  `no_feasible_menu` (infeasible constraints); `no_priced_plan`
  (not_computable if relevant missing, stale or incomplete price/stock
  inputs; infeasible for known checkout constraints); `search_limited`
  (not_computable; no claimed minimum, possible candidate explicitly
  labeled). No silent meal-count reduction. Suggested changes require user
  opt-in; no allergy relaxation.
- Search bounds: up to 20,000 evaluated menus, 250,000 store-split
  traversal nodes, 5 stores, 12 recipes, 6 meal slots, 40 ingredients.
  Deterministic tie order by cost and recipe IDs, with at most two
  additional alternatives. Search incomplete disclosed explicitly.

## Repository layout

| Path | What it is |
| --- | --- |
| `src/engine.mjs` | Pure deterministic solver + money/unit helpers |
| `src/fixtures.mjs` | Fictional priced example (7 recipes, 2 fictional stores) |
| `src/catalog-adapter.mjs` | Catalog validation, eligibility, explicit scope |
| `src/catalog-data.mjs` | Generated mirror of `data/recipes.json` (offline) |
| `src/share-list.mjs` / `src/share-plan.mjs` | Pure AR/EN share-text + CSV export builders (fictional disclaimer on every row) |
| `src/cost-breakdown.mjs` | Derived per-person/per-meal splits |
| `src/budget-scenarios.mjs` | Fictional-labelled what-if budget tiers |
| `src/suggest-meal.mjs` | Seeded «اقترحلي» meal suggestion + re-roll (pure, not yet web-wired) |
| `src/recipe-shopping.mjs` | Chosen recipe(s) + people -> merged missing ingredients, pantry deduction, pack rounding, fictional-labelled total (pure, not yet wired into web/share) |
| `src/recipe-filters.mjs` | Pure max-time/equipment/goal-chip filters (اقتصادي/سريع/من غير فرن/يشبّع/خفيف) + caller-window Ramadan seasonality; fictional prices labelled, no invented calories |
| `src/cheaper-swap.mjs` | Cheaper same-family swap for an over-budget recipe (allergy/equipment-safe, fictional diff) |
| `src/core-flow.mjs` | Core flow: budget + duration presets (incl. one week) + people + meals/day + kitchen tools (tools-only) + dislikes by category/specific dish → plan for the whole duration + shopping basket with every ingredient, within budget or honest no-feasible; prices fictional-labelled, seller sources planned-not-integrated |
| `src/price-book.mjs` | Pure price provenance schema: extracted (primary) / flyer / manual (secondary) / fictional-only-where-no-real, stale auto-demote, source+date AR/EN labels, delivery/minimum kept separate; no scraping/API in-module |
| `src/price-extract.mjs` | Extracted-price freshness/stale demotion |
| `src/price-catalog.mjs` | Canonical ingredient→seller products, unit prices, basket split vs single |
| `src/price-sources.mjs` / `scripts/extract-prices.mjs` | Seller registry, cadence/TTL, stop-on-block extraction framework |
| `src/supermarket-offer-reference.mjs` / `scripts/import-supermarket-reference.mjs` | Offline dated Spinneys offer evidence; never planner/average input (docs/SPINNEYS-OFFER-REFERENCE.md) |
| `src/price-refresh.mjs` | Manifest-on-open cache TTL/SWR/offline last-known |
| `src/price-api-core.mjs` / `src/price-api-client.mjs` / `worker/` | Price API core, app client (own API), Cloudflare Worker (prices + `POST /api/ai` Workers AI + Mon/Thu refresh cron) |
| `src/price-refresh-core.mjs` | Server-only refresh logic shared by Worker cron + Node runner (explicit-EGP structured only, pack-aware match, robots, stop-on-block, per-slice fetch budget; never in web bundle) |
| `src/price-refresh-guard.mjs` | Persistent Worker source-refusal guard: hard refusal held for reviewed clearance, ordinary 429 cooldown respects Retry-After, no seller fetch if guard storage unavailable; docs/PRICE-SOURCE-REFUSAL-GUARD-2026-12-27.md |
| `src/price-coverage.mjs` / `scripts/price-coverage.mjs` | Price-coverage audit: missing/thin catalog ingredients, tier-0/1 expansion staples, refresh-pass slice plan (no network, no invented prices; docs/PRICE-COVERAGE-AUDIT-2026-12-27.md) |
| `src/ingredient-taxonomy.mjs` / `data/ingredient-taxonomy.json` | 178 canonical ingredients scaling taxonomy |
| `src/ai-layer.mjs` | Provider-agnostic in-app AI abstraction, deterministic fallback, no client key |
| `src/nutrition.mjs` / `data/nutrition-sources.json` | Sourced kcal/100g, meal/day totals, USDA/OFF automation design |
| `src/photo-calories.mjs` | Photo-calorie consent/privacy/range logic, manual fallback |
| `src/nutrition-data.mjs` | Generated mirror of `data/nutrition-sources.json` entries (offline calorie search) |
| `src/calories-ui.mjs` | Pure calories-screen adapter: source labels, per-meal/day plan totals, day-log totals, photo/AI index shapes |
| `src/photo-vision-core.mjs` | Photo-vision server core: EXIF strip, rate limit, prompt, range widening (worker endpoint) |
| `scripts/price-refresh-runner.mjs` / `.github/workflows/price-refresh.yml` | Self-running scheduled extraction automation |
| `data/extracted-prices.json` / `data/live-probe-c.json` / `data/live-probe-d.json` / `data/live-probe-e.json` | Extracted/live-probe seller prices with source+date |
| `web/` | Wizard + result workspace (`index.html`, `app.mjs`, `style.css`, `manifest.webmanifest`, `sw.js`) |
| `data/recipes.json` | 176 original unpriced recipe drafts, 82 ingredients |
| `data/synthetic-fixtures.json` | 21 fictional synthetic fixture cases (lean: only the ingredients each recipe uses; `covers` tags name what each case exercises) used by tests and re-solved by the DOM snapshot |
| `scripts/build-demo.mjs` | Regenerates the standalone offline demo (`--check` = drift gate with first-difference report, `--out` = copy elsewhere) |
| `scripts/dom-snapshot.mjs` | Text evidence with exit-code checks (NOT a screenshot) |
| `test/*.test.mjs` | Deterministic tests run by `npm test` (count above) |
| `test/*browser*.mjs` | Chromium/Playwright suites (manual, see above) |
| `meal-budget-demo.html` | Generated standalone demo (tracked) |
| `HANDOFF.md` | Branch status, proof state, next steps |

## Roadmap — gated, in order (nothing below is connected or deployed)

Each step is blocked until its gate is met; fictional fixtures must never
be substituted into real results at any step.

1. **Visual proof gate:** fresh screenshot pass (AR/EN, 320/390/1440,
   light/dark, 130% type) of the current UI plus print preview and a
   real-browser CSV download/spreadsheet check, run where
   Chromium+Playwright exist; fix anything it shows. Until then the
   round-2/3/4/5/6 visuals are unproven, whatever the text evidence says.
2. **Real data gate:** normalize actual Egyptian store catalogs only from
   authorized, verifiable SKU, pack size, currency/piaster amount,
   location, timestamp, expiry, inventory and order-minimum/delivery
   evidence. Keep unsupported/missing/stale prices explicitly unpriced.
3. **Recipe/allergen gate:** reviewed Egyptian meal metadata, ingredient
   quantities and verified allergen labels. Until those exist, no
   nutrition, medical, dietary-safety or balanced-menu guarantee. Keep
   user-confirmed pantry dates and optional leftover modeling
   conservative.
4. **Solver/pilot gate:** extend the solver only after fixture-driven
   acceptance (all requested slots, integer full-pack checkout,
   single/split order minima, missing-vs-infeasible state). Add real-cart
   total reconciliation and accessibility tests before any external pilot.
5. **Staging gate:** choose a low-cost staging architecture only after
   verified data-source access and quota evidence, with separate test
   data, no production credentials committed, secure account/privacy
   controls if added, and no paid services or automatic deployment.
6. **Platform gate:** Android/mobile and backend lanes independently,
   preserving common solver contracts and public source-only snapshots on
   review branches. No live pricing, store connection, sign-in or
   production launch is part of this checkpoint.

## Decisions only Ahmed can make

- Merge `muse/working` (or the premium branch) into `main`, and when.
- Whether planner choices may persist on-device (today only theme and
  language persist), and the privacy wording for it.
- Any real store/data source, and the evidence standard for trusting it.
- Any domain, Android/mobile lane, or launch step.
- Logo image / external font (none exists yet; none was invented) and any
  package/domain rename.
- PWA icons: exact approved 192px + 512px artwork declared, no install prompt is claimed until device QA.

## Approved brand notes

Display name **كفّيني** in Arabic and **Kaffini** in English. Primary olive
`#324B32`; warm cream `#F9F2E3`; tomato `#B94135` as a sparse accent (not
sole warning indicator); ink `#20251D`. Neutral cream surfaces and
accessible derived warning/muted text. No logo image or external font is
included; no unapproved package/domain rename.

## Checkpoint history (for traceability; counts are as of each checkpoint)

- **Initial lab** (`66805f3`): solver, synthetic fixtures, branded offline
  prototype, 23 unit tests. Chromium 1440px AR and 320px EN/AR verified
  the 158.00 EGP fictional minimum / 157.00 EGP gap behaviour, sampled
  semantic contrast minimum 6.82:1, zero off-origin requests; standalone
  file opened offline via `file://` with the same exact result.
- **Guided onboarding** (`825727c`): three-step wizard, pantry lots,
  unsupported cities, explicit minimum-budget action; four Chromium
  acceptance groups passed.
- **Expanded catalog** (`a7c5814`): 24 unpriced original drafts, explicit
  1–12 selection adapter; 40/40 tests, catalog Chromium suite passed.
- **Premium workspace** (`e1e7ae8`): budget ledger, receipt and bilingual
  theme workspace; AR/EN 320/390/1440 + 130% type browser checks.
- **Shareable receipt + round 2** (`2bdcb3d`…`5e270aa`): copy/share/print
  receipt, per-person/per-meal splits, shareable plan, shopping progress,
  keyboard tablist, persisted language; 51/51 tests; `npm run build:demo`
  introduced so the standalone file cannot drift.
- **Round 3** (`f669fe3`…`c14da20`): fictional-labelled share totals and
  honest fixture arithmetic; catalog validation, ≥3:1 control contrast,
  print palette, invariant tests + `scripts/dom-snapshot.mjs`; stable
  error codes, determinism, accessibility fixes, complete print receipt.
  77/77 tests, demo regenerated. Screenshots/print preview still unproven
  (no renderer on the authoring VM).
- **Round 4** (`d3668b3`): budget scenarios, catalog grown to 32 recipes,
  i18n grouping/plurals, deeper a11y, PWA manifest + offline service
  worker (icons gate open, see above), validation hardening,
  WhatsApp-friendly share text, docs/DOM-snapshot refresh. 144/144 tests.
  Screenshots, print preview and real SW install/offline lifecycle still
  unproven.
- **Round 5** (`d1b4f2f`): engine property/fuzz hardening, catalog
  draft/safety marking + recipe search/filter, CSS polish (measured AA
  contrasts), share CSV export builders (disclaimer on every row,
  fictional filenames — not yet wired into the UI), SW v3 allowlist-only
  runtime cache, standalone demo repaired by module scoping and
  regenerated (282,513 bytes), scenario/cost-breakdown detail. 228/228
  tests. Screenshots/print/SW lifecycle still unproven.
- **Round 6** (`279104d`): CSV export wired into the UI (plan + shopping
  download buttons, fictional-labelled, SW v4), planner flows, engine/
  catalog fail-open hardening, a11y/i18n, print/share fictional headers,
  catalog browse. 283/283 tests, demo regenerated (310,569 bytes).
  Screenshots, real-browser CSV download, print preview and SW lifecycle
  still unproven.
- **Round 7** (`c160ec6`): 9 lanes — engine allergy-token fail-open
  closed + branch-and-bound split search; catalog 40 total (39 mains +
  1 light, 33 ingredients); share/CSV hardening; CSS recipe grid; SW v5
  poisoning guards; scenario per-meal/coverage/break-even detail;
  planner stale-lot/ineligible-selected guards; build-demo import
  verification + snapshot CSV/drift gates; fixtures catalog identity
  sync. 369/369 tests, demo regenerated (571,012 bytes). Screenshots,
  real-browser CSV download, print preview and SW lifecycle still
  unproven.

### Local photo asset layer
- `src/photo-assets.mjs`: exact keyed runtime map; actual local WebP files and bilingual attribution/license metadata are under [web/photos](web/photos). 19 thumbnails, 13 licensed food/ingredient photographs and 6 generated generic appliance illustrations, 171,806 bytes; no external image requests. 4 representative recipe images, 7 matched ingredients, 4 actual equipment types, and 4 explicitly generic category illustrations. Unpictured recipes remain text, no false photo match or unsupported equipment selector.

### Studio mobile polish
One Settings destination for language/theme, guided meals → kitchen → filters, whole-card keyboard-accessible 4:3 appliance selections with visible round state and fixed mobile task actions above navigation. Six consistent generated generic illustrations, no named brands/retail models, original sheet and provenance in docs/brand. Existing exact food photographs preserved. Recipe preview remains read-only and does not change plan scope or cost.

### Optional private price intake (review branch)

- `src/receipt-price-import.mjs` — strict local price-only CSV import and whole-pack historical basket reference, no checkout assumptions.
- `src/market-reference.mjs` — 17 dated WFP Egypt retail averages, deliberately segregated from retailer quotes.
- `src/fpma-reference.mjs` / `scripts/fpma_research_check.mjs` — opt-in private FAO FPMA/CAPMAS monthly research references only; no price-book or planner path, pending rights review.
- `web/price-intake.html`, `web/price-intake.css`, `web/price-intake.mjs` — isolated Arabic/English local-only preview; no transmission, persistence or main planner integration.
- `docs/PRIVATE-PRICE-INTAKE.md` — confirmed source coverage, licenses, input schema and limitations.


Integrated review: `src/cookwala-browse-data.mjs` generated from 384 separately licensed source recipes, read-only, never eligible for planning or pricing. `src/price-match-review.mjs` source-only safety boundary; [WFP reference refresh](docs/WFP-REFERENCE-REFRESH.md) dated reference only. No live activation or deployment.

- `src/spinneys-reference.mjs` / `scripts/spinneys_research_check.mjs`: bounded review-only public Spinneys JSON-LD observation probe; area unselected, no live checkout/solver/automation; see `docs/SPINNEYS-CAIRO-REFERENCE-2026-12-28.md`.
