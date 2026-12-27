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

Refresh path: re-run the same public extraction periodically, regenerate
with `scripts/normalize-extract.py`, never invent a price, always display
seller + observed date, normalise pack bases (per kg/L/piece) before
comparing sellers.
