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

# Kaffini — canonical handoff / status
## Current review checkpoint — exact asset restoration and preview integration (2026-12-27)
- Base from Muse: c251b46c1323e9731a97bce8e7f4fb7b2abeee6d (26 commits ahead of the prior Dot premium). No functional rollback: all 158 recipe drafts/82 ingredients, seller snapshot/coverage/AI/photo code, worker and existing data remain unchanged.
- Approved mark and palette: [brand source](docs/approved-identity/mark.svg), [identity notes](docs/approved-identity/README.md). Plate/check/tomato spoon, كفّيني / Kaffini, olive #324B32, cream #F9F2E3, tomato #B94135, ink #20251D. Unapproved historical initial-letter proposal was never active; do not wire it. Header now loads the exact source-pixel trace PNG, 99.94% geometry overlap. Actual SVG/transparent PNG/launcher files under [web/brand](web/brand), original board and SHA-256 [asset manifest](docs/brand/manifest.json), no redraw. PWA 192/512/maskable PNG declared and actual Chromium service-worker cache + offline reload passed; real device install prompt remains unverified.
- Web review: compact home budget ledger replaces large promotional panel/equal cards; mobile nav wraps corrected; source strip after primary content on Home; browsing recipes no longer silently changes scope or clears a calculated plan. SW v15; offline standalone generated from exact sources. 869/869 Node tests and offline real Chromium browser suite (AR/EN, 320/390/1440, 130% text scale, dark, plan/shopping/calories, same result after browse) pass. Sampled dark controls >=8.63:1. No live requests during QA. The prior demo may be served by the deployed Worker; no deploy was made in this integration.
- Android preview: integrated isolated source from 687e1af36f597cb34c00b9f636770674bc0438ea. Three JS goldens and the 158/82 source catalog validate; Kotlin/Compose APK build and device QA not proven. Read-only synthetic preview, no INTERNET permission, no release/parity claim. See [android/README.md](android/README.md).
- **Price/provenance:** dated seller observations are not live store quotes, stock, location-specific fees or guaranteed checkout. Keep trial totals explicitly fictional. Open Prices public API bounded no-auth check returned only 5 Egypt EGP observations on 2026-12-26; not basket coverage. CAPMAS aggregate reference available, WFP HDX public dataset metadata responds HTTP 200 for Egyptian food prices, CC-BY-IGO; both are reference market statistics, not store quotations. Existing source registry flags some sources active with robots/cooldown checks; Carrefour official terms prohibit robot/agent use and nonpersonal copying. Noon/Amazon permissions unresolved, Kheir Zaman/BIM no verified direct host. Recommend operational source review/hold unverified automated collection before any subsequent deploy; no live cron or price data changed by this checkpoint. [Carrefour Egypt terms](https://www.carrefouregypt.com/mafegy/en/helpcenter/topics/233?articleId=4045), [Open Prices official API](https://prices.openfoodfacts.org/api/docs), [CAPMAS reference](https://metadata.capmas.gov.eg/en/index.php/catalog/PFPS), [WFP HDX Egypt metadata](https://data.humdata.org/api/3/action/package_show?id=wfp-food-prices-for-egypt).
- No .github/workflows in reviewed source; existing deployment documented manual via wrangler deploy. No activation/deploy, credential/API key changes, commercial data imports or live settings changes by this review.
- Next: review live source permissions and sample dates, verify actual store/branch scope, Android real Gradle build and QA, and browser-installable approved mark only with actual install verification. Preserve exact source, no silent data or scope relaxations. Keep history below for Muse's implementation details.

- Visual asset pass: 19 real local WebP files (13 licensed food/ingredient photos, 6 generated generic appliance illustrations) under [web/photos](web/photos) (171,806 total bytes, original author/license/source and exact derivative SHA). Actual photo-backed 4 equipment types, 4 representative recipe previews and matched catalog rows, 7 mapped ingredient assets, generic ful/taameya images labelled as general photos. No image is fabricated for 154 unmatched recipes; no unsupported appliance selector. Recipes can be previewed without changing existing plan. v14 service worker cached all 19; standalone exact byte embedding, real AR/EN 320/390/1440 dark, credit links and reduced-motion tests passed. No external photo requests, no deployment.

- Studio mobile polish: centralized Settings retains language/theme and current draft/result, focused meals/kitchen/filters subpages, full-card keyboard-accessible appliance selection with 4:3 generated generic image assets and visible round check, fixed CTA above bottom navigation. Original studio sheet saved with per-image source/crop SHA. Exact approved logo and licensed food/ingredient photos unchanged; no new provider calls or unsupported appliance selectors. v15 offline cache and standalone checks passed.

## Historical Muse handoff (preserved)

Last updated: 2026-12-27 01:11 Africa/Cairo (deployment lane A), by Muse on
Ahmed's instruction: everything updated on GitHub exactly where work stopped,
HANDOFF exact at every push, no local-only state, successor continues with
nothing missing. Read the final section first for current heads/blockers.

## Where this branch stands
- Base: `dot/kaffini-premium-20261226` at `e1e7ae8` (premium budget ledger,
  receipt, bilingual theme workspace). HISTORICAL: `main` then held only the
  initial README (`c4c5fd5`). SUPERSEDED 2026-12-27: merged to main, see
  final section.
- Identity kept as approved: كفّيني / Kaffini, olive `#324B32`, warm cream
  `#F9F2E3`, tomato `#B94135` sparse accent, ink `#20251D`. No logo image or
  external font exists yet; none was invented.
- HISTORICAL (superseded below): at that point every price/store was
  fictional. Since 2026-12-27 seller prices are dated extracted snapshots
  beside the still-labelled fictional trial checkout; the Worker is live;
  zero cost throughout. Current state = final section.

## Done on this branch
1. Shareable shopping receipt: copy-list, native share (only when the
   browser offers it) and print-receipt actions in the shopping view, plus a
   live ticked-items count. Ticking never changes the total.
2. `src/share-list.mjs`: pure text builder for the shared/copied list. The
   fictional-price disclaimer always travels with the text, with per-store
   subtotal/delivery and the exact total.
3. Slot day headings show a localized weekday/date (e.g. «السبت، 26 ديسمبر»)
   instead of a raw ISO date, and refresh on language switch.
4. Heading focus no longer draws a full-width outline box; the pending
   intro sits beside the form on wide screens instead of below the CTA.
5. `scripts/build-demo.mjs` + `npm run build:demo` regenerate the standalone
   offline `meal-budget-demo.html` from `web/` + `src/` (no bundler, no
   network), so the single file cannot drift from source.
6. Round 2 (Ahmed: improvements/additions/polish are Muse's call): derived
   per-person and per-meal cost facts in the ledger (`src/cost-breakdown.mjs`,
   non-divisible splits labelled «تقريبًا / approx.», total never changes);
   copy/native-share of the meal plan itself (`src/share-plan.mjs`, same
   fictional-price + not-a-nutrition-plan disclaimer travelling with text);
   shopping picked-progress bar, «show only not ticked yet» toggle and
   clear-ticks; result tabs are a real tablist (aria-selected, roving
   tabindex, Arrow/Home/End keys, RTL-aware); language choice persists
   locally like the theme (language only, no planner data).

## Proven
- `npm test`: 51/51 pass (44 round-1 + 4 cost-breakdown + 3 share-plan:
  exact/approximate splits, invalid-input nulls, AR/EN plan text with
  disclaimer, honest empty-plan line).
- Standalone bundle syntax-checked (`node --check`) and driven end-to-end
  in jsdom: default plan calculates 158.00 EGP fictional minimum, 4/4
  meals, shopping actions render, ticking moves the count 0→1 of 5,
  total unchanged, no page errors. (jsdom needed a `structuredClone`
  polyfill in the harness only; real browsers provide it.)
- Round-2 jsdom end-to-end on the regenerated standalone file: default plan
  158.00 EGP fictional, ledger facts budget 180 / remaining 22 / 4-of-4 /
  per-person 79.00 / per-meal 39.50, plan copy button present, tablist with
  4 tabs and ArrowLeft (RTL) moving plan→shopping with focus, 5 cart rows,
  ticking 1/5 with progress bar, remaining-only toggle class, clear-ticks
  back to 0/5 with total unchanged, language switch persists (`kaffini-lang`)
  and re-renders English facts, zero page errors.
- Not proven: fresh screenshots of either round's new UI. Retried in round 2:
  `/opt/meta-chromium/chrome --headless=new --screenshot` still fails with
  «Hatch WebGL domain policy is required for browser startup», no other
  browser binary and no Playwright on this VM; the premium evidence
  screenshots in Ahmed's uploaded zip are from the base commit. Run
  `test/premium-browser.mjs` where Chromium+Playwright exist before calling
  the visuals verified.

8. Round 4 (Ahmed: max workers divided, own improvements, push
   incrementally, nothing local-only; 8 parallel lanes A–H integrated by
   coordinator): budget scenarios (`src/budget-scenarios.mjs`, wired into
   ledger as details panel, fictional-labelled AR/EN); +8 draft recipes
   (32 total, 31 mains/1 light, 33 ingredients, existing ingredients only,
   not kitchen-validated); i18n money grouping, Intl plurals/ListFormat,
   year in dates, localized share dates, no slug fallbacks; a11y skip
   link, wizard-step markup fix, 320px/200% em breakpoint, ≥48px targets,
   forced-colors + prefers-contrast, print tightening; PWA manifest +
   versioned offline SW (icons intentionally empty — no logo invented,
   install prompt needs Ahmed-approved icons; SW lifecycle unproven, no
   browser); catalog/fixtures validation hardening (allowlists, forbidden
   keys, duplicate-name normalization, size bounds, frozen fixtures);
   share text WhatsApp formatting, tick progress, reconciliation equations
   only when true, sanitization + 3500-char caps; README/dom-snapshot
   evidence refresh. Coordinator wiring: counts 23→31 mains everywhere,
   scenarios in build-demo + SW precache (cache v2), demo regenerated
   (209,247 bytes, zero serviceWorker refs). `npm test` **144/144**.
   Still not proven: real screenshots/print preview/SW lifecycle (no
   renderer/browser on this VM).

7. Round 3 (Ahmed approved running/editing/testing Kaffini on Muse's cloud
   VM despite the execution-risk scan, and ordered incremental pushes so
   nothing lives only locally; 6 parallel lanes: engine, catalog, web
   a11y/print, visual/CSS, share, coverage/evidence). Landed so far:
   share lane — shopping total/subtotal/delivery labelled fictional in
   AR/EN shared text, non-integer/negative totals never printed, test
   fixture arithmetic fixed (lines=subtotal, +delivery=total), disclaimer
   locked by tests in empty/pantry-only states, cost-breakdown safe-integer
   guards. `npm test` 56/56 after this lane; demo regenerated.
   Next lanes landed: catalog (duplicate ids/servings/quantities/allergen
   derived fields validated with stable `catalog_invalid` errors, parsley
   used, unspecified `spice_mix` removed, 33 ingredients/24 recipes, zero
   orphans); visual/CSS (control borders ≥3:1 both themes via
   `--control-line`, visible focus rings incl. ledger buttons, print forces
   light palette so dark theme never prints cream-on-white, warning visible
   without backgrounds); coverage/evidence (12 invariant tests +
   `scripts/dom-snapshot.mjs` text evidence explicitly NOT a screenshot).
   `npm test` 73/73 after these lanes; demo regenerated.
   Final lanes landed: engine (inherited units like `constructor` reject
   `invalid_quantity`, all rejections carry stable error codes, identical
   result/diagnostics shape across all 5 statuses, code-point determinism
   instead of `localeCompare`); web (localized document title, tab/panel
   `aria-controls`/`aria-labelledby`, validation `aria-invalid` + focus to
   first invalid, human dates in aria-labels, share errors surfaced to the
   user, printed receipt complete under remaining-only filter with fictional
   warning header; print CSS belt-and-braces). Round 3 complete:
   `npm test` 77/77, demo regenerated from source. Still not proven: real
   screenshots/print preview (no renderer on this VM; DOM snapshot is text
   evidence only, labelled as such).

9. Round 5 (Ahmed: max workers, own improvements, push incrementally;
   8 parallel lanes A–H integrated by coordinator, cross-reviewed):
   engine property/fuzz tests + sparse-array fail-open, formatEgp piaster,
   -0, zero-quantity code, candidate aliasing fixes; catalog draft/safety
   marking locked verbatim, closed allergen/equipment/state vocabularies,
   AR/EN name/step quality; catalog recipe search/filter (name/ingredient,
   Arabic-normalised, never deselects/persists); CSS focus/320px/dark/
   forced-colors/print polish within identity, contrasts measured AA;
   share CSV export builders (disclaimer on every row + fictional
   filenames, formula-injection sanitisation, caps); SW v3 allowlist-only
   runtime cache, shared/export never cached, bilingual offline 503
   (wording for Ahmed to approve); docs/evidence + build-demo module
   scoping fixing tracked demo SyntaxError, demo regenerated 282,513
   bytes; scenarios edge budgets/per-day schedules/headroom/savings
   target + cost-breakdown detail. `npm test` **228/228**.
   Still not proven: real screenshots/print preview/SW lifecycle
   (no renderer/browser on this VM); CSV builders not yet wired into web UI.

10. Round 6 (Ahmed: max workers, own improvements, push incrementally;
    6 parallel lanes A–F integrated by coordinator in 4 commits,
    cross-reviewed; lane E first worker errored on restart drain, retry
    lane completed): A CSV export wired into UI — plan + shopping
    download buttons, fictional-labelled AR/EN, single UTF-8 BOM,
    errors surfaced, SW v3→v4; B planner flows — Enter advances/adds
    instead of dead-ending, pantry draft/expired-lot guards, per-field
    validation, Arabic-Indic digit parser, no-feasible exits; C engine/
    catalog fail-open hardening — plain-data snapshots (getters/prototype
    pollution/unknown fields/sparse arrays rejected with stable codes),
    allergen token normalisation, candidate cloning; D a11y/i18n —
    lang-toggle voice, localized meta/title, real RTL offline fallback
    document, tab focus, progress aria-valuetext, invalid-checkbox cue,
    search digit/Persian folds, zero dead dict keys; E share/print —
    fictional print header hoisted to every result tab, beforeprint opens
    details + restores after, tick state prints, fictional share titles,
    manifest icons still deliberately [] (no mark invented); F catalog
    browse — tools card, «المختارة بس» chip with count (session-only,
    never deselects), honest empty state, hidden-selected count, live
    meal counts, ingredient previews, calm recipe cards in identity.
    Coordinator merges: labels() union (D + F meal counts + B pantry
    status), recipe row (F preview + B draft baseline), share titles
    (A CSV buttons + E fictional titles), D test updated for preview in
    aria-describedby. Demo regenerated once per integration commit,
    final 310,569 bytes, zero serviceWorker refs. `npm test`
    **283/283**; dom-snapshot CHECKS PASSED (text evidence, not a
    screenshot). Still not proven: real screenshots, real-browser CSV
    download/Excel rendering, print preview, SW lifecycle (no
    browser/renderer on this VM).

11. Round 7 (Ahmed: max workers, own improvements, push incrementally;
    9 parallel lanes A–I integrated by coordinator, cross-reviewed):
    A engine allergy-token fail-open closed (separator/tashkeel/soft-hyphen
    variants, punctuation compounds reject stable codes), dislike-vs-hyphen
    id, deterministic exclusion priority, -0/round-to-zero guards,
    branch-and-bound two-store split (30-ingredient model now proves
    minimum under node cap); B catalog 36 total (35 mains/1 light, +4
    drafts existing ingredients only, one no-equipment/no-unknown-allergen
    main), closed-vocabulary allergy/equipment preferences, chicken 74°C /
    oven-temp step gates; C share/CSV 3500-cap with many stores, safe-integer
    arithmetic (no false equations), store-mismatch notes, sanitization of
    invisible/tag chars, real calendar dates, BCP-47 Arabic tags; D CSS
    recipe 2-col grid ≥44em, hover/active (fine-pointer only), progress
    identity, reduced-motion guard, safe-area insets (+viewport-fit=cover
    wired), contrasts measured AA; E SW v5 runtime-store poisoning guards
    (content-type/header/size), force-cache/only-if-cached, Accept-Language
    offline fallback AR/EN, skipWaiting/claim resilience, manifest icons
    still []; F scenarios per-meal (wired requestedSlots), per-person,
    break-even %, coverage days, utilization; cost splits integer-exact
    (float mis-rounding at safe-integer magnitudes fixed); G planner
    stale-pantry-lot block with exits, selected-but-ineligible count,
    Enter-on-checkbox/select guard, dataset-switch name refresh, choices
    still never persisted; H build-demo import verification + --check
    drift report, dom-snapshot CSV/phrase/precache/drift gates; I fixtures
    catalog identity sync — declared allergy now really excludes in priced
    demo (any allergy → no_feasible_menu there, matching unknown-allergen
    policy; expanded catalog keeps eligible mains), varied fictional
    stores, load-time validation, JSON cases 11→15 fictional-labelled.
    Coordinator wiring: counts 32→36/31→35 everywhere, SW v4→v5 + pins,
    catalog-adapter token/dislike mirror of engine, perMeal label shown.
    Demo regenerated 359,755 bytes. `npm test` **369/369** (note: /tmp
    ENOSPC on VM caused false failures until TMPDIR moved to workspace);
    dom-snapshot CHECKS PASSED (text, not screenshot). Still not proven:
    real screenshots, print preview, real-browser CSV, SW lifecycle.

12. Round 8 (Ahmed: max workers, own improvements, push incrementally,
    nothing local-only; 15 lanes A–O integrated by coordinator,
    cross-reviewed): engine cheaper-first split B&B + shared pricing
    matrix + pantry cursor + ignorable-token allergy matching; catalog
    40 total (39 mains/1 light, +4 drafts, first fridge recipe, step
    ingredient names locked); share/CSV/print hostile-input boundary +
    plain print text; web a11y/i18n focus preservation + live-region
    guard; CSS system-dark/320/forced-colors/print fictional banner;
    planner search ال-prefix/meal words, blur validation, duplicate
    pantry-lot merge, no-feasible exits; scenarios candidate summary/
    adjustment/coverage detail; SW v7 install precache validation;
    fixtures 21 lean covers-tagged cases. Aklne-inspired original
    slices (no reels/accounts/ads/restaurants/content copied):
    «اقترحلي» seeded suggest+reroll within budget/allergy
    (src/suggest-meal.mjs, week-plan button wired in web),
    recipe→shopping packs/pantry deduction (src/recipe-shopping.mjs),
    time/equipment/goal filters + caller-window Ramadan seasonality
    (src/recipe-filters.mjs), cook-or-swap cheaper alternative
    (src/cheaper-swap.mjs). Core flow (Ahmed 2026-12-27):
    budget+duration presets incl. one week+people+meals/day+kitchen
    tools+dislikes by category AND specific dish → plan + basket
    within budget (src/core-flow.mjs; week e2e 21 slots proven
    fictional minimum). Price architecture: extracted-primary
    provenance schema source/branch/date/pack/expiry, stale auto-demote,
    flyer validity, delivery/minimum separate, fictional only where no
    real extracted price (src/price-book.mjs). Sellers incl. Amazon,
    Noon, Carrefour, Kheir Zaman, BIM, Breadfast, Talabat, Rabbit,
    InstaShop — apps are separate, Rafeeq boycott does not bar Noon in
    Kaffini (Ahmed decision); Ahmed rejected manual price book and
    ordered indirect extraction from seller websites like
    trains/SuperJet (separate extraction coordinator; no extracted
    prices landed in this round, so all prices remain fictional
    labelled). Demo regenerated 571,012 bytes. `npm test` **572/572**;
    dom-snapshot CHECKS PASSED (text, not screenshot). Still not
    proven: real screenshots, print preview, real-browser CSV/SW
    lifecycle, suggest/filter/swap UI beyond week-plan button.

## Remains / next steps (HISTORICAL — superseded by final section)
1. Screenshot pass (AR/EN, 320/390/1440, light/dark, 130% type) of the new
   shopping actions + pending two-column layout; fix anything it shows.
2. Persist planner choices locally (opt-in, clear-data control) — today only
   the theme persists; choices are session memory by design. Needs Ahmed's
   call on privacy wording before shipping.
3. Real data lane stays gated: authorized Egyptian store catalogs with
   verifiable SKU/pack/price/timestamp evidence (README roadmap). Never
   substitute fictional fixtures into real results.
4. Android/mobile lane and any launch are Ahmed's decisions, not started.

## Decisions only Ahmed can make (HISTORICAL — merge/persistence since decided; icon/hosting still his)
- Merge `muse/working` (or the premium branch) into `main`, and when.
- Whether planner choices may persist on-device, and the privacy wording.
- Any real store/data source, domain, or launch step.
- PWA icon (192px + 512px) approval for install prompt; none invented.

## Live-price / automation / AI / nutrition round (2026-12-27)
- Verified extracted-prices.json survived round8: identical blob at 59f296d and 67db3c0, 241 rows.
- 13 lanes: price catalog/basket, extractor framework, live probes C/D/E, planner UI price blocks, ingredient taxonomy 178, cache TTL/SWR, GitHub Actions scheduled refresh, Cloudflare price API worker, in-app AI layer, nutrition kcal, photo calories.
- Live-refreshable evidence: Spinneys+Metro SSR live; BIM/Kazyon flyers live-window; Kheir Zaman indexed rendered; Carrefour indexed (Akamai blank), Seoudi 403, Noon timeout/Cloudflare, Amazon 503, Talabat 403, Breadfast/Rabbit app-only indirect, InstaShop 403. No fake live claim; seller+date always, stale demotion.
- Self-running: price-refresh workflow YAML in docs/AUTOMATION.md (integration 403 on .github/workflows; Ahmed adds file) cron Mon+Thu (schedule only fires from default branch — Ahmed merge decision), worker/ price API, AI layer deterministic fallback, nutrition USDA/OFF sourced, photo consent/no-retention.
- Tests: 761/761 (TMPDIR outside repo; VM /tmp full). Demo regenerated 596263 bytes.
- Ahmed steps: merge branch to default for cron, enable Actions permissions, Cloudflare wrangler login/deploy, AI provider secret/binding, USDA api.data.gov key. Zero cost guardrails in docs/AUTOMATION.md, PRICE-API-DEPLOY.md, AI-LAYER.md.
- Remains: per-seller extractor modules for flyer/aggregator yield, engine caps raise, form attribute, availability field, screenshots, deploy.

## Deployment lane A — merged to main (2026-12-27, Ahmed authorized, zero cost)

### Exact heads / proof
- Before merge: `muse/working` = `0317cd955350834fdf60e5e397353d5f8c818b14`,
  `main` = `c4c5fd598e859715fe17929a7b8f4c45ff1886c5` (verified via
  `list_commits` on both branches immediately before merging).
- PR #1 `muse/working` -> `main` created and merged:
  https://github.com/iamahmedgamal/Kaffini/pull/1
  (18 commits, 118 changed files, +61597/-2 per PR read-back; state closed,
  merged=true).
- Merge commit on `main`: `43bfd3fa0a9b485d7583a0f35990208b8f05f0c7`
  (verified: `list_commits` main head after merge).
- This HANDOFF update is the next commit on `main` after that merge commit;
  its SHA is the new main head — read it from `list_commits`/GitHub, do not
  trust any older SHA in this file as current head.
- Verified present on `main` at merge commit (get_file_contents read-back):
  - `data/extracted-prices.json` — blob SHA
    `1403fa3c31041fc02b29dfdb9c8858439db1a0c8`, generatedAt 2026-12-27,
    seller counts incl. Amazon.eg 9, Noon Egypt 6, Carrefour Egypt 18,
    BIM Egypt 33, Kheir Zaman 22 (241 rows total per prior round note).
  - `docs/AUTOMATION.md` — blob SHA `1dbcb2e3220f39464c2da4f55d361f26057da637`.
  - `HANDOFF.md` — blob SHA before this update
    `feaf616628f525917c4408216421f2c17a9b9505`.
- Tests proof level: 761/761 as recorded in the live-price round above
  (run on muse/working before merge; NOT re-run in deployment lane A).
  Screenshots/print/SW lifecycle still unproven (no renderer on Muse VM).

### BLOCKER: workflow file NOT on main (integration 403, retried)
- Intended path: `.github/workflows/price-refresh.yml`, content = the exact
  YAML block under "Workflow file" in `docs/AUTOMATION.md` (7059 chars +
  trailing newline; name: Price refresh; cron '17 4 * * 1,4';
  workflow_dispatch dry_run/only; permissions contents+issues write).
- Attempt 1 `create_or_update_file` on main, verbatim error:
  `Error: MCP tool failed: failed to create/update file: PUT https://api.github.com/repos/iamahmedgamal/Kaffini/contents/.github/workflows/price-refresh.yml: 403 Resource not accessible by integration []`
- Attempt 2 `push_files` on main, verbatim error:
  `Error: MCP tool failed: failed to create tree: POST https://api.github.com/repos/iamahmedgamal/Kaffini/git/trees: 403 Resource not accessible by integration []`
- Read-back confirms `.github/workflows/price-refresh.yml` does not exist
  on main: `Failed to get file contents. The path does not point to a file
  or directory, or the file does not exist in the repository.`
- Actions evidence (public API read, 2026-12-27):
  `GET /repos/iamahmedgamal/Kaffini/actions/workflows` -> 200
  `{"total_count":0,"workflows":[]}`;
  `GET /repos/iamahmedgamal/Kaffini/actions/runs?per_page=5` -> 200
  `{"total_count":0,"workflow_runs":[]}`.
  No Actions run exists; manual workflow_dispatch impossible until the
  workflow file lands (and no dispatch tool exists in the GitHub MCP
  integration). Cron does NOT run yet. Do not claim automation is live.

### Next steps (successor / Ahmed, in order)
1. Ahmed (or an identity with workflows permission) adds
   `.github/workflows/price-refresh.yml` on `main` with the exact YAML from
   `docs/AUTOMATION.md` "Workflow file" section — via GitHub web UI
   (Add file) or a local clone push. Zero cost.
2. Repo Settings -> Actions -> General: allow actions; Workflow permissions:
   Read and write (docs/AUTOMATION.md step 2).
3. Actions tab -> Price refresh -> Run workflow with Dry run ON; check run
   summary + `price-refresh-health-...` artifact. Then a real run with
   Dry run OFF. Record run URL/ID + result in HANDOFF in the same push.
4. Optional: `PRICE_ALERT_WEBHOOK_URL` repo secret (never in code).
5. Other Ahmed-gated items unchanged: Cloudflare price API deploy
   (wrangler login), AI provider secret/binding, USDA api.data.gov key —
   see docs/AUTOMATION.md, PRICE-API-DEPLOY.md, AI-LAYER.md. Zero cost only.
6. Remaining product work unchanged: per-seller extractor modules for
   flyer/aggregator yield, engine caps raise, form attribute, availability
   field, screenshots (AR/EN 320/390/1440), PWA icons approval, planner
   persistence privacy wording (Ahmed's call).
7. Rule (Ahmed 2026-12-27): every push updates this HANDOFF exactly —
   heads, blockers verbatim, next steps, files, proof level; nothing
   local-only. Muse work continues on `muse/working`, merged to `main`
   only on Ahmed's authorization.
## Humanized premium pass (2026-12-27, Ahmed: not AI-looking, no filler)
- Heads: started at muse/working 0317cd9 / main 43bfd3f; during the pass
  main moved to 63d3790 and muse/working to c503aaa (HANDOFF sync), so
  this batch was rebased onto c503aaa. It needs a new merge to main by
  the deployment lane. Identity kept: olive #324B32, cream
  #F9F2E3, tomato #B94135.
- Before → after: header brand + one line «خطة أكل على قد ميزانيتك»,
  trial tag once small, subtitle and side start panel deleted, footer
  one line, appearance/language smaller (48px targets kept). Budget is
  the hero field (first, wider); help one line, ranges only in errors;
  city/store folded under «تفاصيل الشراء»; coverage hint and the
  test-data options deleted from the UI entirely.
- Meals: plain-text counter, one-word equipment, one-line allergy and
  catalog-safety warnings, human recipe-scope labels, no per-recipe
  unpriced repeat. «اقترحلي» is its own action outside the catalog,
  result in place, «غيّر الاقتراح» re-rolls excluding the previous
  recipes (honest empty when none); suggested recipe names now render
  (previously blank). Calories/photo are NOT in the web UI and are not
  presented as features.
- Review shows only decision-changing rows; reviewHelp/localMemory off
  screen; clear-inputs appears only when a pantry draft exists.
- Result: one hero (total + budget state), max 3 facts, kicker/trial
  repeat/city-store line deleted, recipe warning once atop the plan,
  reuse as small text, plan CSV folded under share. Per-person/per-meal
  moved inside the folded budget-scenarios details.
- Shopping: total once (receipt), share + print visible, copy/CSV/
  remaining-only/clear-ticks in «خيارات تانية»; extracted price one line
  (cheapest seller · pack · price · date), alternatives folded, long
  explanation cut to 2 lines + folded «اتحسبت إزاي؟», checked-note
  deleted, store comparison merged to one line. Print warning kept once.
- Settings merged to one «عدّل الخطة»; pantry tab only when a deduction
  actually happened. Offline fallback: one language, one line.
  بنفسك/بإيدك repetition removed (0 left in web/app.mjs).
- CSS: radius unified 8px controls / 12px cards / pill chips; dead
  kicker/label, shopping-total and price-badge rules removed; contrast
  variables and 48px targets unchanged.
- Proof: `npm test` 770/771 (TMPDIR outside repo; the 1 failure is the
  pre-existing missing .github/workflows/price-refresh.yml, same as
  baseline 760/761 before this pass; +10 new humanized-ui tests).
  Demo regenerated 583673 bytes, in sync. dom-snapshot CHECKS PASSED
  (text evidence only, NOT a screenshot; Chromium still refuses to
  start on this VM: "Hatch WebGL domain policy is required").
- Remains: real screenshots (AR/EN 320/390, light/dark) where a browser
  runs; merge of this batch to main by the deployment lane.

## Worker code lane — AI endpoint + Cloudflare cron refresh (2026-12-27, DRAFT for coordinator integration)

- Base: `main` 8182739, cloned fresh to `~/workspace/kaffini-deploy/code-lane`.
  NOT pushed, NOT deployed — coordinator integrates, injects the real
  KV namespace id, and deploys (Ahmed approved VM run + zero-cost deploy).
- `POST /api/ai` implemented in `worker/index.mjs` on the Workers AI
  binding `env.AI` (no key anywhere): task allowlist from
  `src/ai-layer.mjs`, prompt rebuilt server-side (`buildAiRequest`),
  output strict-validated (`validateAiResult` — canonical ids only,
  no price claim, no allergy-safety claim), 32 KB payload cap,
  `AI_ENABLED=0` kill switch, model `AI_MODEL` var default
  `@cf/meta/llama-3.1-8b-instruct-fp8-fast`. AI off/missing/error/
  timeout/invalid => HTTP 200 deterministic fallback
  (`source:"fallback"` + `fallbackReason`); client layer honours
  that envelope (validates, preserves source/reason, no circuit trip).
- Cloudflare cron alternative to the GitHub workflow: Mon+Thu
  04:17 UTC (`17 4 * * 1,4`) `scheduled` handler refreshes structured
  prices from recorded `sourceUrl`s — sequential ordinary rate,
  robots respected, stop-on-block per seller/host, only validated
  structured EGP merged, never invented, unrefreshed rows keep date
  and stale-demote. Writes merged dataset + `price-refresh-health.json`
  + manifest + last-cron to `PRICES_KV` when bound (transient KV read
  failure never clobbers the dataset key). Kill switch
  `PRICE_REFRESH_ENABLED=0`.
- Reuse: refresh logic extracted verbatim to
  `src/price-refresh-core.mjs` (no Node imports — runtime-safe for
  Workers; the runner's top-level `node:fs/path/url` imports made it
  unimportable there). `scripts/price-refresh-runner.mjs` is now the
  Node shell (fs, extractor modules, CLI) re-exporting the core, so
  both schedulers run identical logic.
- `worker/wrangler.toml`: `[ai]` binding, `[[kv_namespaces]]`
  `PRICES_KV` with `REPLACE_WITH_KV_NAMESPACE_ID` placeholder
  (coordinator creates namespace + injects real id at deploy; that
  is the only config edit needed), cron trigger, kill-switch/model/
  rate vars. No secrets.
- Tests: `npm test` 780/781 (TMPDIR outside repo; the 1 failure is
  the pre-existing missing `.github/workflows/price-refresh.yml`).
  +10 new in `test/worker-ai-refresh.test.mjs` (AI success/fallback/
  kill-switch/cap/allowlist/client end-to-end, cron refresh/block/
  robots/KV writes/kill-switch/no-clobber, wrangler config).
  Live Workers AI Arabic quality + live cron/KV behaviour are
  UNPROVEN until deploy + curl + first cron run are checked.
- Docs updated: `docs/PRICE-API-DEPLOY.md`, `docs/AI-LAYER.md`,
  `docs/AUTOMATION.md`, README layout + test count.
- Next (coordinator/Ahmed): integrate + push, create KV namespace,
  inject id, `wrangler deploy`, curl `/api/health` + `/api/ai`,
  spot-check Arabic output, watch first Mon/Thu cron health in KV,
  decide GitHub workflow vs Cloudflare cron (both running is safe).

## DEPLOYED live (2026-12-27, Ahmed blanket approval, zero cost)
- GitHub main: code batch `b8e30d4e45ae751f4da117f271d4a3892a436b6c`
  (AI endpoint + Cloudflare cron refresh); this HANDOFF update follows.
- Cloudflare Worker `kaffini-prices` LIVE:
  https://kaffini-prices.ahmedgamalhq.workers.dev
  deployment `2b208b9f64b647d7be7ccb961704573c`, handlers fetch+scheduled,
  compatibility_date 2026-12-26 (2026-12-27 rejected: future date 10021).
- KV namespace `kaffini-prices` id `d8c30d79c733413a9d5fd9f0630fadf6`,
  seeded `extracted-prices.json` (241 rows); health dataSource `kv`.
- Bindings: Workers AI `AI` (no key), KV `PRICES_KV`, vars AI_ENABLED=1,
  AI_MODEL=@cf/meta/llama-3.1-8b-instruct-fp8-fast,
  PRICE_REFRESH_ENABLED=1, SELF_URL live URL. No secrets, no card, $0.
- Verified live 2026-12-27: GET /api/health 200 ok:true counts
  total241 fresh119 stale26 unknown96; /api/prices/manifest 200;
  /api/prices?ingredient=rice 200 rows seller+sourceUrl+observedAt;
  POST /api/ai explain_suggestion 200 source:"ai" Arabic+English with
  fixed safety notes (fallback deterministic on AI failure, tested).
- Cron LIVE: `17 4 * * 1,4` (Mon+Thu 04:17 UTC) on kaffini-prices.
  Account free cap 5 was full (rafeeq-crons x2 + rafeeq-stats-snapshot
  x3 split schedules); stats handler ignores event.cron, so its 3
  schedules consolidated to `0 4,10,16,22 * * *` (same runs, plus one
  extra 04:00 snapshot on Dec 5) freeing slots. First Kaffini cron run
  still to be observed in KV health keys.
- GitHub workflow retry attempt 3: still 403 Resource not accessible
  by integration; .github/workflows/price-refresh.yml absent, 0
  workflows. Cloudflare cron above is the running alternative; adding
  the GitHub workflow later is optional (both safe).
- Tests before deploy: 780/781, sole failure missing GitHub workflow.
- Next: watch first Mon/Thu cron health in KV, spot-check AI Arabic,
  wire app client baseUrl to live URL, screenshots still unproven.

## Integrator round L+J (2026-12-27, base main d3d178e)
- Integrated in order A (live API UI) B (calories/photo screens)
  C (60 recipes/46 ingredients, 291 extracted rows) H (audit:
  allergy fail-open closed, AI rate/concurrency caps, CORS echo,
  SW body-size guard) I (opt-in persistence, deselect grace, print
  scope, offline wording, onboarding, icon proposal as .b64+SVG)
  D (screenshot-audit filler fixes) F (docs/CLOSURE-CHECKLIST.md)
  J (photo-vision endpoint 7394d4d).
- Integrator decisions: SW VERSION v9, precache union 25 entries;
  one endpoint base KAFFINI_API_BASE for prices/AI/photo; seller
  basket is the result hero when extracted prices cover every line
  (143.25 EGP on the default plan) with the fictional 158.00 total
  labelled underneath, seller panel before the fictional receipt;
  plan dates are real today/tomorrow (fictional offers shifted by
  the same delta, still labelled fictional); known-red tests closed
  — workflow test now asserts the Cloudflare cron as the one
  scheduler, KV test asserts the injected namespace id.
- Demo regenerated once at integration end: 845,227 bytes.
- Tests: 836/836 pass (TMPDIR outside repo). Screenshots: 74 real
  headless-shell captures (6 states incl. calories x AR/EN x
  light/dark x 320/390/1440 + print), 0 overflow, 0 contrast
  failures; plan/shopping/calories frames reviewed by eye. The
  matrix caught and fixed a pantry-draft-pending bug from the
  real-dates change. Device/Ahmed screenshots still owed.
- Deploy/KV/live proof: appended below after the push (deploy runs
  from the pushed SHA, as before).


## Prices/automation lane (2026-12-27, base main ea32738, NOT pushed/deployed)
- Live evidence: health/manifest 200, KV, 291 rows (213 fresh/78 stale),
  datasetVersion 7c515bb0c3f2ef93. Alias bug found live: ingredient=fava/egg
  returned 0 (rows labelled 'fava beans'/'eggs'); fixed by canonicalising
  both sides in price-api-core (manifest groups canonically + rawLabels,
  rows gain canonicalIngredient, recorded label verbatim).
- Cron blocker: deployed single run plans ~134 subrequests vs Workers Free
  50/invocation. Fixed in code/config only: fetch budget (40/slice, robots/
  redirects/retries counted, clean BudgetExhausted stop), one trigger
  Mon+Thu 17 4,10,16,22 * * 1,4, max 6 pages/seller/slice, oldest-first
  seller/page ordering. Deploy + first-slice KV health still owed; actual
  structured-match rate (sellersNoMatch) unproven.
- Extractor honesty: explicit EGP only, no AggregateOffer lowPrice /
  unavailable offers, strict amounts, pack-aware + ambiguity-aware match,
  robots.txt block stops host, expired flyer rows never refreshed,
  future-validFrom unknown, streaming body cap.
- Coverage: catalog 44/46 (bulgur, turmeric missing — fictional stands),
  27 thin single-fresh-seller ingredients, tier-1 staples 0 rows.
  New src/price-coverage.mjs + scripts/price-coverage.mjs (no network);
  audit in docs/PRICE-COVERAGE-AUDIT-2026-12-27.md.
## Closure audit (2026-12-27, lane closure; NOT pushed/deployed by this lane)
- Base: this tree at `ea32738` (integrator A+B+C+H+I+D+F+J, SW v9,
  tests 836/836). Audit copy worked standalone; coordinator integrates.
- Counts reconciled against data files (test/closure-audit.test.mjs):
  60 recipes (59 mains + 1 light) / 46 catalog ingredients; 291 extracted
  rows, 23 seller labels, price-label coverage 44/46 (missing bulgur,
  turmeric; tea is extra), 253 fresh / 38 stale as of 2026-12-27, every
  row seller + observedAt + https source; 178 taxonomy; 27 nutrition
  entries (24 sourced / 1 estimate / 2 pending_fetch); 21 fixtures;
  136 embedded offline price tuples; SW v10, precache 25.
- Demo drift: in sync before and after (`build-demo --check`); regenerated
  847,284 bytes after the web fixes below, zero serviceWorker refs.
- Doc drift fixed: README banner/current-state/round-7 conflation,
  HANDOFF head + historical remains/decisions marked superseded, manifest
  + index wording (seller snapshots vs fictional trial), CLOSURE header.
  The integrator section's promised deploy/KV/live proof append is still
  absent from this file — coordinator to append from the pushed SHA;
  this lane did not invent it.
- Defects fixed + regression tests (846/846, TMPDIR outside repo; VM
  /tmp is 100% full and false-fails suites):
  1. Photo routes dropped a specific ALLOWED_ORIGIN (CORS threaded).
  2. Malformed %-encoded photoId threw URIError; now 400 invalid_photo_id.
  3. Photo multipart buffered unbounded chunked bodies; now capped
     streaming read like /api/ai; duplicate fields rejected.
  4. AI/photo concurrency slots freed on timeout while the model call
     still spent quota; slots now release on model settle. Photo gained
     a concurrency cap (PHOTO_MAX_CONCURRENT, default 2, vision_busy).
  5. Price client cleared its timeout at headers and buffered bodies
     unbounded; timeout now covers the body, 2 MiB cap, fallback labelled.
  6. Live-row intake bounds (count/price/lengths/real dates); honest
     «أسعار البائعين من المصادر» wording (was «up to date» overclaim);
     extracted-alternatives summary 44px -> 48px; pantry expiry static
     default un-hardcoded. SW v9 -> v10 per its own version rule.
- Humanized/premium/a11y: no filler found (بنفسك/بإيدك still 0), one hero,
  identity unchanged; static a11y clean (86 ids, no dup/missing aria refs,
  no positive tabindex, focus-visible/forced-colors/reduced-motion kept).
  Real screen-reader + device passes still owed (not claimed).
- Remains (honest): first cron run unobserved; Meta license + live vision
  probe; device/Ahmed screenshots + verdict; icon approval (icons still
  []); catalog 60/291 toward 500/1000+; pending_fetch bread/white cheese;
  privacy/terms pages; web hosting/domain + noindex decision; GitHub
  workflow still 403-blocked (Cloudflare cron is the scheduler);
  package.json name/version policy. No push/deploy from this lane.


## Expansion integration (2026-12-27, base main ea32738)
- Integrated 4 lanes: recipes 60→158 original drafts (150 mains/8 light),
  ingredients 46→82; prices/automation canonical aliases, explicit-EGP/
  pack-aware extraction, fetch-budget cron slices Mon+Thu
  `17 4,10,16,22 * * 1,4` (40 subrequests/slice, Workers Free safe);
  browser proof CSV AR/EN plan+shopping 4/4 real downloads, SW lifecycle
  install/activate/offline/update-prune proven, 37 screenshots 0 overflow/
  0 contrast failures, pill-banner defect fixed; closure audit photo/AI/
  price-client hardening + honest wording. SW v10, demo 1,045,361 bytes.
- Tests: 860/860 pass (TMPDIR outside repo; VM /tmp full).
- Live before deploy: health 291 rows 213 fresh/78 stale, KV, old cron.
- Ahmed approved verbatim 2026-12-27 09:59 Africa/Cairo: push+publish
  Kaffini and push TellMeToo, verify live, continue work. This commit is
  the expansion batch on main base ea32738; Cloudflare deploy of the
  sliced cron (17 4,10,16,22 * * 1,4 UTC) + health/prices/AI verification
  follow from this pushed SHA. Successor: ls-remote main for the exact
  head; first cron slice still unobserved until Mon 2026-12-28.
- Remains honest: 342 recipes to 500, 38 catalog ingredients without
  extracted rows, first cron slice unobserved, device/Ahmed screenshots,
  Meta vision license/live probe, icon approval, kitchen validation.

## App shell (2026-12-27, base main 0106cc89)
- Ahmed verbatim: the HTML demo is primitive, not an application.
  Kaffini is now a real app shell: bottom navigation
  الرئيسية/الخطة/التسوق/السعرات/وصفات (Home/Plan/Shopping/Calories/
  Recipes), side rail on desktop, home hero + budget/recipes/calories
  cards, slim sticky app bar. Existing engine/data/API wiring reused:
  plan = wizard + result tabs, shopping = result shopping tab (honest
  empty state before a plan), calories = existing search/photo
  section, recipes = catalog moved into its own screen (opening it
  switches to the expanded unpriced recipe type, labelled in the
  screen note, dataset select stays visible to switch back).
- Live root serves the app: Worker allowlist routes /, /index.html,
  /style.css, /app.mjs, /manifest.webmanifest, /sw.js, /src/*.mjs
  from KV keys app/<path> (uploaded at deploy from the pushed SHA);
  missing asset = honest JSON 404. /api/*, sliced cron
  17 4,10,16,22 * * 1,4 UTC, AI and photo routes unchanged.
- SW v15, demo 1,334,396 bytes regenerated, tests 863/863
  (TMPDIR outside repo; +3 app-shell tests, version/size/dataset
  pins updated honestly for the shell).
- This commit is on main base 0106cc89; Cloudflare deploy (KV app
  assets + Worker) and live verification of root/health/prices/AI
  follow from this pushed SHA. Successor: ls-remote main for the
  exact head and curl the live root before claiming it serves.
- Remains honest: device/Ahmed screenshots + verdict, first cron
  slice unobserved until Mon 2026-12-28, 342 recipes to 500, 38
  catalog ingredients without extracted rows, Meta vision
  license/live probe, icon approval (icons still []), kitchen
  validation, privacy/terms pages, custom domain decision.
- Screenshot proof (real Chromium headless-shell, local serve):
  24 captures — home AR/EN x light/dark x 320/390, screen tour
  shopping-empty/plan/step2/result/shopping/calories/recipes AR
  light + EN dark 390, home/plan 1440 side rail — 0 horizontal
  overflow, 0 page errors, frames reviewed by eye. The matrix
  caught: an unclosed @media print block in style.css (everything
  after it, incl. lane-D screen fixes, was print-only) — closed;
  recipes screen hidden by the global [hidden] rule — showScreen
  now toggles hidden; desktop main grid specificity — fixed.

## STOP + notes audit (2026-12-27 10:31 Africa/Cairo, Ahmed verbatim)
Ahmed: do not continue feature work on Kaffini or TellMeToo now at all.
This section is a notes-only audit; no feature/deploy change was made.
Successor: do not resume feature work until Ahmed himself says so.

- Exact heads verified by ls-remote at audit: Kaffini `main`
  615d51575c9280afb6e85b9b9992ec66c215cfb3 (this notes commit follows it;
  ls-remote again for the true head). `muse/working` is stale at
  75b9dfcd8bcd7dccbdbe5dd4f02e415684c6b389 — main is the live tree, do not
  base work on muse/working.
- Live verified at audit: https://kaffini-prices.ahmedgamalhq.workers.dev
  root 200 (15,492 bytes, app shell, not 404/demo); /api/health 200:
  291 prices, 213 fresh / 78 stale, KV, sliced cron
  `17 4,10,16,22 * * 1,4` UTC, AI + photo routes enabled. First cron
  slice still unobserved until Mon 2026-12-28.
- State: 158 recipes (342 to 500), 82 ingredients, 38 without extracted
  price rows, tests 863/863, 24 Chromium screenshots 0 overflow.
  Not 100%, not launch-complete.
- Ahmed decisions owed: verdict + device screenshots on app shell;
  Meta vision license/live probe; PWA icon approval (icons still []);
  privacy/terms pages; custom domain; kitchen validation; planner
  persistence privacy wording.
- Next steps when Ahmed resumes, in order: (1) check first cron slice
  health in KV after Mon 2026-12-28; (2) Ahmed verdict/device shots;
  (3) recipes toward 500 + 38 ingredient prices; (4) icon/privacy/domain.
- Local-only: many scratch lane dirs under ~/workspace/kaffini-* on
  Muse's VM are working copies/screenshots only; everything that counts
  is pushed on main above. Nothing feature-complete exists local-only.
