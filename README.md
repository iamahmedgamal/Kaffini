# Kaffini — Egyptian meal-budget prototype

**Kaffini** is the approved product/repository name. This is the initial internal lab; approved olive/cream/tomato direction is reflected in the prototype; launch is not implied.
A standalone deterministic, network-free prototype. **Every price, store, inventory, pantry date and recipe fixture is fictional**. No provider calls, scraping, real retailer hookup, user data, purchase, nutrition target, health/medical claim, deployment, or workflows.

## Run
Node 20+ (plain ESM, no dependencies); `npm test` runs the deterministic unit suite.
`npm run demo` starts loopback-only HTTP; open `http://127.0.0.1:4290/web/`. A generated `meal-budget-demo.html` is the same demo as one self-contained HTML file, no server or internet required.
Browser smoke: start the local demo, set `PLAYWRIGHT_MODULE` to locally installed Playwright and `CHROMIUM_PATH` to local Chromium, then `node test/browser.mjs`. No dependency downloaded by the project.

## Calculation contract
- Inputs: dated price snapshot, requested household and exact meals (1–6 slots, 1–12 people, slots within 7 days), integer piaster budget, canonical ingredient IDs, amount/unit normalizer (g/kg, ml/l, unit; no mass↔volume or fractional canonical units), confirmed dated pantry lots, equipment, explicit dislikes and declared allergen exclusions.
- Local original recipe examples specify serving yield, eligible meals, equipment, ingredients. Batch scales via ceiling; all requested slots must be filled. Model-only surplus serving reuse requires already cooked same recipe, fridge flag, and max one-day fixture reuse; this is not food handling advice. Pantry earliest-expiry lots consumed exactly once per plan and unusable after date.
- Checkout: all unmet ingredient quantities aggregated, each selected offer uses full pack count ceil(required/pack amount) and pays full integer piaster shelf price. Leftover unused purchased amount displayed, no fractional pack savings. One offer/pack size per ingredient/store in this prototype; paid split of one ingredient across stores not searched. Store simulated stock must cover full pack count, price observed and valid-through dates required, expiry and snapshot age enforced. No invented prices, missing stock or free lines. A pantry-only basket has no delivery or minimum.
- A complete one-store or optional exactly two-store cart is evaluated. Every needed item must be bought, both stores meet independent minima, both delivery fees included; no fictitious filler. Same-menu comparison and separately global best single vs split options are returned. Minimum over all eligible fully priced menu/cart candidates in the bounded fixture only (not a market guarantee). Price completeness/stock eligibility always required, price validity is snapshot-date only, not future availability.
- Allergen exclusion uses provided ingredient label metadata; declared allergy plus unknown metadata excludes. Unknown ingredients / invalid unit or quantity fail validation; never claim real food safety, allergy safety, nutrition completeness or actual dietary equivalence. Dislike and equipment are hard exclusions. Alternative menus have same requested slots and restrictions. No silent relaxation.
- Status `within_budget` (classification feasible); `over_budget` (infeasible budget, exact gap and verified-offer minimum); `no_feasible_menu` (infeasible constraints); `no_priced_plan` (not_computable if relevant missing, stale or incomplete price/stock inputs; infeasible for known checkout constraints); `search_limited` (not_computable; no claimed minimum, possible candidate explicitly labeled). No silent meal-count reduction. Suggested changes require user opt-in; no allergy relaxation.
- Search bounds: up to 20,000 evaluated menus, 250,000 store-split traversal nodes, 5 stores, 12 recipes, 6 meal slots, 40 ingredients. Deterministic tie order by cost and recipe IDs, with at most two additional alternatives. Search incomplete disclosed explicitly.

## Verification
23 deterministic tests pass, including pack rounding, one-time pantry subtraction, per-slot expiry, modeled leftover reuse/no fridge/expiry, no oven, allergen and unknown label fail-closed, dislike, stock/price missing, stale and future prices, checkout minimum, pantry-only, full split coverage, fees make split more expensive, independent minima, impossible budget, exact slot count and bounded search. Actual Chromium 1440px AR and 320px EN/AR with 4/4 requested meals, 158.00 EGP fictional minimum from 180.00 budget; 1.00 budget returns a 157.00 gap and same 4/4 plan; toggling missing data returns no priced result, never fabricated zeros. Allergy choice changes allowed options, no off-origin requests and no browser errors. Sampled semantic contrast minimum 6.82:1 after approved Kaffini brand update. Fixed an actual RTL header flex shrink overflow found by the browser test; rerun passed.

Standalone file was additionally opened through a real offline Chromium context using a file:// URL: same exact 158.00 EGP result, zero external requests.


## Staging roadmap (not connected or deployed)
1. Normalize actual Egyptian store catalogs using authorized, verifiable SKU, pack size, currency/piaster amount, location, timestamp, expiry, inventory and order-minimum/delivery evidence. Keep unsupported/missing/stale prices explicitly unpriced; never substitute synthetic fixtures into real results.
2. Establish reviewed Egyptian meal metadata, ingredient quantities and verified allergen labels. Until those exist, no nutrition, medical, dietary safety, or balanced-menu guarantee. Keep user-confirmed pantry dates and optional leftover modeling conservative.
3. Extend the solver only after fixture-driven acceptance (all requested slots, integer full-pack checkout, single/split order minima, missing-vs-infeasible state). Add real-cart total reconciliation and accessibility tests before any external pilot.
4. Choose a low-cost staging architecture only after verified data-source access and quota evidence, with separate test data, no production credentials committed, secure account/privacy controls if added, and no paid services or automatic deployment. Keep the actual live integration and release behind an explicit owner decision.
5. Add Android/mobile and backend lanes independently, preserving common solver contracts and public source-only snapshots on review branches. No live pricing, store connection, sign-in or production launch is part of this initial code checkpoint.


## Approved brand notes
Display name **كفّيني** in Arabic and **Kaffini** in English. Primary olive #324B32; warm cream #F9F2E3; tomato #B94135 as a sparse accent (not sole warning indicator); ink #20251D. Neutral cream surfaces and accessible derived warning/muted text. No logo image or external font included in this initial source checkpoint; no unapproved package/domain rename.

## Guided onboarding checkpoint
Builds on exact initial commit `66805f308c9817bcaf98a4d52711ca37f7f60cb7`. The original solver, recipe/ingredient fixture module and 23 unit tests are byte-for-byte unchanged.

- Three keyboard-operable steps: budget, household and city/store preference; exact requested slots, equipment, declared allergies and multiple disliked ingredients; explicitly confirmed dated pantry lots and a final review. All choices live only in ephemeral page memory.
- Cairo is **only** a fictional data example. Giza, Alexandria and Other are intentionally unsupported with no substitution of Cairo prices. Store A/B are fictional preferences; selecting one disables split comparison. Missing price/stock test control explicitly removes offers.
- Pantry supports explicit add/remove of canonical ingredient quantities and dates, up to 60 lots. A pending quantity must be added or cleared before calculation, never silently omitted.
- All user edits clear stale result. The budget-gap explanation keeps every requested meal and restriction, displays the exact gap, and offers an explicit "Use minimum as budget" action that returns to setup and requires recalculation. No automatic budget/meal/restriction change. Unpriced checkout explains missing data/offer counts without claiming free items.
- Actual Chromium browser tests: all four acceptance groups passed for keyboard progression, blank budget/zero meals step prevention, precise 4/4 plan, pantry add/remove and draft guard, 1 EGP budget gives 157 EGP gap and 4/4 slots, explicit minimum budget action, unsupported cities not substituted, single-store preference, missing price reasons, multiple restrictions and no eligible meal case, localized controls, AR/EN 320/1440 layout, zero external requests/errors. Sampled text contrast min 6.82:1; olive/cream/tomato/ink identity preserved. Original 23/23 Node tests passed.
- Offline standalone HTML remains generated from the same source. No real pricing, geographic coverage, store integrations, user accounts, paid services, deployment, or workflow.

## Expanded original recipe catalog (additive, unpriced)
Exact original independent draft dataset preserved in `data/recipes.json`: 24 original bilingual recipe drafts, 34 ingredient records, 23 main-meal candidates plus one light dish explicitly unavailable as a full meal. `src/catalog-data.mjs` is its generated, test-verified byte-content mirror as a JS value for offline/no-fetch use. Source metadata includes ingredient state, quantities/yield estimates and safety-source links; not kitchen-validated, not actual measured yields, not nutrition/calorie or retailer data. The expanded catalog has **no prices**, and no automatic leftover reuse. Do not present drafts as safe for allergy or tested cooking.
- Explicit mode switch: initial seven-recipe synthetic priced example/fixtures stay exactly unchanged; expanded scope requires the user to select 1–12 eligible main-meal recipes out of 23. It does not silently slice, guess or auto-reduce any requested meal. Light dish visibly disabled. The chosen count, eligible count, missing requested slots, and exact exclusion reasons remain visible.
- All declared allergies (including additional sesame/fish), unknown label metadata, explicit dislikes (including fava), and equipment requirements (including food thermometer for poultry drafts) are hard checked by the adapter and unchanged engine. Previously selected recipe that becomes ineligible remains visible/checked and must be explicitly removed, not silently dropped. Every requested slot needs an eligible selected recipe before calculation.
- Expanded mode deliberately empties stores rather than borrowing the initial fictional prices. If shopping is required it returns not-computable; if pantry fully covers every selected meal it can legitimately create no cart/zero checkout cost. No real store or dietary claim. No price estimation from portion amounts, no automatic reuse of leftovers. All recipe scope and requested meal count stated in result.
- Original 23 unit tests remain byte-for-byte intact. 17 additive tests (6 adapter/structural + 11 independently supplied synthetic fixture cases) pass, total 40/40. Actual Chromium catalog-specific AR/EN 320/1440 test passes the 24 visible / 23 main + one light distinction, explicit 12 cap and reject 13, uncovered slots, allergy/unknown oil and equipment checks, retained ineligible choices, unpriced result and no offsite traffic; original complete onboarding/price demo browser suite reruns unchanged and passes. No deployed feature, no real data.

### Premium result workspace (internal review)
- The guided wizard now gives way to four real result views: meal plan, shopping receipt, pantry and settings. Retained choices can be edited or the unchanged result reopened. Changed choices invalidate stale results.
- Ledger states retain exact meal count, complete checkout, remaining budget or explicit gap. Unknown prices remain unknown; no progress bar implies a price for that state.
- Receipt lists packed quantities, real fixture subtotals, delivery, non-additive minimum and local-only checkmarks. They do not order or alter cost. Expanded catalog remains unpriced.
- Approved olive, cream and tomato identity with light, dark and system appearance. Theme alone persists locally; planner/account data are still internal synthetic memory.
- Browser acceptance uses AR/EN 320/390/1440 px, 130% type size, keyboard navigation, and actual system theme change. No retailer connection, launch, purchase, account or production claims.

### Shareable shopping receipt (muse/working)
- Shopping view adds copy-list, native share (when the browser offers it) and print-receipt actions, plus a live ticked-items count. The copied/shared text always carries the fictional-price disclaimer, per-store subtotal/delivery and the exact total; ticking never changes cost.
- `src/share-list.mjs` is the pure text builder, covered by 4 additive tests (44/44 total). Slot day headings now show a localized weekday/date instead of a raw ISO date, heading focus no longer draws a full-width box, and the pending intro sits beside the form on wide screens instead of below the call to action.
- `npm run build:demo` regenerates the standalone offline `meal-budget-demo.html` from source (no bundler, no network), so the single file can no longer drift from `web/` + `src/`.
- Still fictional fixtures only: no real prices, stores, accounts, ordering or deployment.

### Round-2 polish (muse/working)
- Ledger shows derived per-person and per-meal splits of the exact fictional
  checkout total; non-divisible splits are labelled approximate and the total
  never changes (`src/cost-breakdown.mjs`).
- The meal plan itself can be copied/shared as text with the same
  fictional-price and not-a-nutrition-plan disclaimer (`src/share-plan.mjs`).
- Shopping view: picked-progress bar, show-only-not-ticked toggle and
  clear-ticks; ticking still never changes cost. Result tabs are a keyboard
  tablist (arrows/Home/End, RTL-aware); language choice persists locally like
  the theme. Tests 51/51; fresh screenshots still unproven on this VM
  (headless Chromium policy-blocked), see HANDOFF.md.
