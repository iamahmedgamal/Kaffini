# Metro Egypt public store-listing reference review — 2026-12-28

Exact base: `117b3552e857bc9970a70e4695dec112be7c5011`. Independent review lane; no solver, existing extracted price book, source registry, schedule, Worker, deployment or main change.

## Official public source
Canonical HTTPS `https://www.metro-markets.com/robots.txt` returned HTTP 200 text/plain, User-agent:* and empty Disallow. Public terms https://www.metro-markets.com/terms-and-conditions returned HTTP200; reviewed text contains no explicit automated/public-price-reading restriction, but no open commercial data license or bulk feed is claimed. Prices vary by delivery location and availability. No outreach, credentials, login, API, app endpoint, proxy rotation, bypass or impersonation. No copies of web pages, store photos, product descriptions or catalogs are retained. Facts only.
- Metro direct product public HTML, exact bounded URLs and stable Product JSON-LD / product ID / name/brand/URL + one Offer + explicit EGP, new/in-stock; cross-check OG amount, currency, availability.
- Exact title includes pack quantity. Approved targets retain explicit quantity and unit (g/ml), ingredient/form mapping is research-only. HTTP response Date must be valid, not >5 min future or >1h old; Age header if present must be <=1h. No retailer update timestamp is claimed; observed date is Cairo calendar day at GET. Reference expiry +24h, no live or local checkout claim. Branch/delivery area unspecified; real stock unknown despite listing label.
- Manual run only: from repo `node scripts/review-metro-public-prices.mjs --review-public-metro`. If execution environment uses a configured HTTPS proxy, Node 24 supports `NODE_USE_ENV_PROXY=1` to honor the existing system network setup; no proxy rotation or alternate host. Fixed 8 known public URLs, one request at a time, wait 5s before each product, one robots read, no retry, redirect or fallback. Stops on changed robots/HTTP non-200/access challenge/network failure/body limit. No write of any data book. Output schema kaffini-store-reference-review-1, read-only source evidence. Do not enable on schedule or merge into current-price UI until reviewed source-policy and area matching.

## Actual direct run — 28 December 2026, approximately 15:26–15:28 Cairo
Nine GETs (robots + eight product URLs); 6 accepted listing facts, 2 out-of-stock rejected. A previous separate seven-page research verification matched all six accepted prices. Actual machine evidence JSON is adjacent. All values EGP per named pack, not per unspecified kilogram, not national averages.
- Lamar Full Cream Milk 1 L = 56.75 (25808). Independent public cross-check: https://theangryshopper.com/aisles/dairy-eggs/milk?store=metro had same 56.75 EGP today.
- Metro Excellent Rice 1 kg = 35.99 (26557).
- El-Maleka Penne Pasta 400 g = 16.99 (4495).
- Rehana White Sugar 1 kg = 35.99 (6896).
- Al Doha Fine Flour 1 kg = 32.99 (6565).
- Al Doha Yellow Lentil 500 g = 59.99 (9497), reviewed as dry yellow/red lentil form, not brown lentils.
- Crystal Sunflower Oil 800 ml (8903) and Afia Sunflower Oil 2.2 L (9038) listed out of stock; **no price row admitted**, no estimated replacement.

## Verification
6/6 targeted tests plus 952/952 full Node test suite: product/pack tampering, unknown URL, currency mismatch, duplicate products/meta, stock status, stale/future/missing date, caching, robots change, fixed sequential GET and stop-on-403 without retry. Real direct run confirmed no source-book mutation. This is a bounded public-source reference, not a production price feed or whole weekly basket proof.
