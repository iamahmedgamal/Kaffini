# Kaffini — كفّيني · Egyptian meal-budget prototype

> ## ⚠ FICTIONAL DATA — READ FIRST
> **Every price, store, inventory level, pantry date and recipe fixture in
> this repository is fictional.** Nothing here is a real market price, a
> real store, a real product, or a shopping recommendation.
> **كل الأسعار والمتاجر والمخزون والتواريخ والوصفات هنا خيالية للتجربة
> الداخلية — مش أسعار سوق حقيقية.**
> There is no retailer connection, scraping, ordering, account, payment,
> deployment or launch. Recipes are original untested drafts: no nutrition,
> allergy-safety, dietary or health claim is made anywhere in this project.
> Any text the app shares or prints carries this warning with it.

**Kaffini / كفّيني** is the approved product/repository name. This branch
(`muse/working`) is an internal, deterministic, network-free lab prototype:
given a budget, household, requested meals, equipment, declared allergies,
dislikes and confirmed pantry lots, it finds the cheapest complete plan
over a bounded fictional fixture — or says honestly why it cannot
(over budget with the exact gap, no feasible menu, or prices unknown).
`main` still holds only the initial commit; nothing here is merged,
deployed or launched. Current status and handoff notes live in
[HANDOFF.md](HANDOFF.md).

## Current state (round 4 complete on `muse/working`)

- `npm test`: **144/144 pass** (deterministic Node unit/invariant suite,
  no dependencies, no network).
- Default fictional example: 180.00 EGP budget → **158.00 EGP fictional
  minimum**, 4/4 requested meals; a 1.00 EGP budget returns the same 4/4
  plan with an exact 157.00 EGP gap. Unknown prices return
  `no_priced_plan`, never fabricated zeros.
- **Not proven:** fresh screenshots / print preview of the round-2/3/4 UI, and real service-worker install/offline lifecycle.
  The authoring VM has no renderer (headless Chromium is policy-blocked,
  no Playwright), so visual proof is still owed from a real browser/device
  (see *Browser suites* below). `scripts/dom-snapshot.mjs` produces text
  evidence only and labels itself **NOT A SCREENSHOT** — never present it
  as visual proof.

Round 4 (8 parallel lanes): budget scenarios panel (what-if ±%, tiers,
per-day allowance, fictional-labelled), 8 more draft recipes (32 total),
i18n grouping/plurals/ListFormat, deeper a11y (skip link, 320px/200%,
forced-colors, ≥48px targets), PWA manifest + offline service worker
(no icon invented — install prompt needs Ahmed-approved 192/512px icons),
catalog/fixtures validation hardening, WhatsApp-friendly share text with
reconciliation and length caps, docs/DOM-snapshot evidence refresh.

## Features on this branch

- **Guided wizard (AR/EN, RTL/LTR):** three keyboard-operable steps —
  budget/household/city/store preference; exact requested meal slots,
  equipment, declared allergies, disliked ingredients and recipe scope;
  explicitly confirmed dated pantry lots (add/remove, up to 60, draft lots
  must be added or cleared, never silently omitted) and final review.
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
  - *Expanded original catalog (unpriced):* `data/recipes.json` holds 32
    original bilingual recipe drafts (31 main-meal candidates + 1 light
    dish explicitly unavailable as a full meal) over 33 ingredients;
    `src/catalog-data.mjs` is its generated, test-verified mirror for
    offline use. The user explicitly selects 1–12 eligible main recipes;
    nothing is silently sliced or auto-reduced, a selection that becomes
    ineligible stays visible and must be removed by hand, and the light
    dish is visibly disabled. This mode deliberately has **no stores and
    no prices** — it never borrows the fictional example's prices. If
    shopping is required the result is not-computable; only a fully
    pantry-covered selection can legitimately cost zero. Catalog structure
    is validated before use (duplicate ids, servings, quantities and
    derived allergen fields; stable `catalog_invalid` errors).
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
  copy list, native share (only when the browser offers it) and print
  receipt. The printed receipt is complete even under the remaining-only
  filter, carries a fictional-price warning header, and print CSS forces a
  light palette so a dark theme never prints cream-on-white.
- **Shareable meal plan:** copy/native-share of the plan itself
  (`src/share-plan.mjs`). Shared/copied text always carries the
  fictional-price disclaimer (and, for the plan, the
  not-a-nutrition-plan line), per-store subtotal/delivery and the exact
  total, each labelled fictional in AR and EN; non-integer or negative
  totals are never printed. Share/copy failures are surfaced to the user,
  not swallowed.
- **Appearance & language:** approved olive/cream/tomato identity, light /
  dark / system appearance, AR/EN switch with localized document title and
  localized weekday/date slot headings. **Only** the theme
  (`kaffini-appearance`) and language (`kaffini-lang`) persist in
  `localStorage`; planner choices live in ephemeral session memory — no
  account, no data transmission.
- **Accessibility (round 3):** control borders ≥3:1 in both themes
  (`--control-line`), visible focus rings including ledger buttons,
  validation sets `aria-invalid` and focuses the first invalid field,
  human dates in `aria-label`s, warning state readable without background
  colour, `prefers-reduced-motion` respected.

## Run, test, build

Prerequisites: Node 20+ (plain ESM, **zero dependencies** — nothing to
install, nothing downloaded). The demo server additionally needs `python`
on PATH (standard library only).

```sh
npm test                  # 77 deterministic tests (node --test test/*.test.mjs)
npm run demo              # loopback-only HTTP on 127.0.0.1:4290
                          # then open http://127.0.0.1:4290/web/
npm run build:demo        # regenerate meal-budget-demo.html from web/ + src/
node scripts/dom-snapshot.mjs            # text evidence to stdout
node scripts/dom-snapshot.mjs out.txt    # …or to a file (do not commit it)
```

- `meal-budget-demo.html` is the same demo as one self-contained offline
  file (no server, no internet). It is generated by
  `scripts/build-demo.mjs` (modules concatenated in dependency order,
  import/export syntax stripped, no bundler, no network) and is tracked in
  git — **regenerate it with `npm run build:demo` after any `web/` or
  `src/` change** so the single file cannot drift from source.
- `scripts/dom-snapshot.mjs` prints deterministic **text** evidence: static
  DOM inventory, resolved AR/EN i18n strings with completeness checks, a
  static CSS scan (print/focus/theme rules as source text), computed
  engine states (within budget, over budget, no priced plan, no feasible
  menu, expanded unpriced catalog), a determinism check, and the AR/EN
  share texts. It is labelled NOT A SCREENSHOT throughout: layout, colour,
  spacing, overflow and tap targets are not proven by it. Generated
  snapshots are report evidence, not tracked artifacts — do not commit
  them unless a tracked-snapshot pattern is deliberately adopted.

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
These suites passed at earlier checkpoints; the round-2/3 UI still owes a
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
| `src/share-list.mjs` / `src/share-plan.mjs` | Pure AR/EN share-text builders |
| `src/cost-breakdown.mjs` | Derived per-person/per-meal splits |
| `web/` | Wizard + result workspace (`index.html`, `app.mjs`, `style.css`) |
| `data/recipes.json` | 32 original unpriced recipe drafts, 33 ingredients |
| `data/synthetic-fixtures.json` | Synthetic fixture cases used by tests |
| `scripts/build-demo.mjs` | Regenerates the standalone offline demo |
| `scripts/dom-snapshot.mjs` | Text evidence (NOT a screenshot) |
| `test/*.test.mjs` | 77 deterministic tests run by `npm test` |
| `test/*browser*.mjs` | Chromium/Playwright suites (manual, see above) |
| `meal-budget-demo.html` | Generated standalone demo (tracked) |
| `HANDOFF.md` | Branch status, proof state, next steps |

## Roadmap — gated, in order (nothing below is connected or deployed)

Each step is blocked until its gate is met; fictional fixtures must never
be substituted into real results at any step.

1. **Visual proof gate:** fresh screenshot pass (AR/EN, 320/390/1440,
   light/dark, 130% type) of the current UI plus print preview, run where
   Chromium+Playwright exist; fix anything it shows. Until then the
   round-2/3 visuals are unproven, whatever the text evidence says.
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
