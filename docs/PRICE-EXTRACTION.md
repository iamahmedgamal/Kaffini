# Kaffini price extraction — 2026-12-27

Ahmed's instruction: no manual price ledger; pull prices indirectly from
seller websites like the trains/SuperJet extraction. Six parallel workers,
public pages only (search-indexed text), no login/captcha/paywall bypass,
no images/descriptions copied, factual name+price+pack+source+date only.
No seller returned 403/429/captcha evidence; `browser.open` direct fetch
failed with a local tool error for every seller, so rows are search-index
snapshots with crawl/observed dates, not live shelf verification.

Data: `data/extracted-prices.json` (291 rows). Logic:
`src/price-extract.mjs` — freshness (30-day stale demotion, expired flyer
demotion), usable/best price, seller+date label. No fresh extracted price
⇒ Kaffini keeps its labelled fictional price.

## Per seller

| Seller | Rows | Coverage (of 45 priced canonical ingredients) | State |
|---|---|---|---|
| Carrefour Egypt | 64 | 44 | works, crawl 1–10d; lane C added 46 rows |
| Spinneys Egypt | 22 | 21 | works, crawl 1–7d; lane C added 4 rows (2 older, stale-demoted) |
| Talabat Egypt (mart + grocers) | 36 | 18 | works, crawl 1–102d, stale demoted |
| Breadfast | 18 | 18 | indirect via public comparison (Fattuta), app-only seller |
| Rabbit | 17 | 17 (no lentils) | indirect via public comparison, app-only seller |
| Noon Egypt + Noon Minutes | 17 | 17 (no salt) | works, crawl 2–14d |
| Amazon.eg | 9 | 9 | partial + old crawl 225–356d ⇒ all stale-demoted |
| Kheir Zaman | 22 | 10 | flyer aggregators, validity windows |
| BIM Egypt | 33 | 12 | flyer aggregators; official site has no price catalogue |
| Kazyon | 20 | 11 | flyer aggregators; kazyon.com not indexed |
| Metro Market Egypt | 20 | 18 | official + indirect, some crawl 33–41d |
| Seoudi Market | 13 | 12 | official store + flyers |
| InstaShop Egypt | 0 current | 0 | blocked for current prices: only ~262d-old, currency-unverified rows, excluded |

Lane C expansion (2026-12-27): +50 rows from public Carrefour Egypt (46)
and Spinneys Egypt (4) search-index snapshots, closing the priority gaps
garlic, cumin, lemon, cilantro and ground coriander plus 22 more catalog
ingredients. Catalog price-label coverage is now 44/46 ingredients and
457/461 recipe ingredient slots; only turmeric and bulgur still have no
extracted row (no price invented). Form traps recorded per row: lemon is
whole-fruit weight vs the catalog edible portion (no yield assumed),
canned chickpeas/white beans state net weight with drained weight
unstated, tuna states net weight only, dry legumes and flavoured/Greek
yogurt and peas-with-carrot mixes were excluded, and garlic powder was
not counted as fresh garlic.

Recipe-expansion lane (2026-12-27): catalog grew 60 -> 158 recipes and
46 -> 82 ingredients (36 taxonomy expansion candidates promoted, no new
extracted rows). Price-label coverage is therefore now 44/82 ingredients
and 1058/1251 recipe ingredient slots; 38 catalog ingredients still have
no extracted row (heaviest: paprika, spring onion, cabbage), so those
recipes stay unpriced until extraction catches up — no price invented.

Refresh path: re-run the same public extraction periodically, regenerate
with `scripts/normalize-extract.py`, never invent a price, always display
seller + observed date, normalise pack bases (per kg/L/piece) before
comparing sellers.

## Coverage audit 2026-12-27 (prices lane)

Live API + coverage + cron-budget audit:
`docs/PRICE-COVERAGE-AUDIT-2026-12-27.md`; local report:
`node scripts/price-coverage.mjs`. Headlines: 291 rows, 213 fresh /
78 stale; catalog 44/46 (bulgur + turmeric missing, fictional price
stands); 27 catalog ingredients have exactly one fresh seller;
tier-1 expansion staples (banana, orange, fino, chicken cuts,
butter, ghee, sunflower/corn oil) have no rows yet. Ingredient
labels canonicalise in the API (`fava beans`/`fava_beans` -> `fava`,
`eggs` -> `egg`, `cooking_oil` -> `oil`) — before that fix
`?ingredient=fava` and `?ingredient=egg` returned zero rows live.
