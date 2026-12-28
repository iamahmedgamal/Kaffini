# Kaffini direct C Store New Cairo reference-only source, 2026-12-28

Exact source base 117b3552e857bc9970a70e4695dec112be7c5011. C Store official first-party public New Cairo product catalog: https://cstore-egy.com/newcairo_store_en/catalog/category/view/id/515 . One bounded direct automated observation performed 2026-12-28 13:22–13:23 UTC. Four exact food packs, 4/4 HTTP200 supported, no refusals:

| Exact product | Pack | EGP | SKU | Online status |
|---|---|---:|---|---|
| Al-Doha Rice | 1 kg | 46 | 86663 | listed in stock |
| Almarai Full Cream Milk | 1.5 L | 81 | 88178 | listed in stock |
| Crystal Sunflower Oil | 700 ml | 95 | 87613 | listed in stock |
| Al-Doha sugar | 1 kg | 47 | 86683 | listed in stock |

Each row preserves exact public URL, product identity, pack dimensions, number of EGP pounds, observed UTC timestamp, HTTP response Date, branch, and literal vendor availability. Explicitly **not** a national average, retailer's actual update timestamp, real store stock promise, checkout price, delivery fee or order. Four listed packs with no delivery fee assumption total 269 EGP (the pack-price sum only). A price reference expires after 24h from observation; stale references retain original dates/values. Unknown delivery and actual availability stay unknown. No recipe mapping, solver, default data/extracted-prices.json or production scheduler changed.

## Policy and technical access checks

Official public robots.txt returned HTTP200, SHA256 05300bfb17f5ab3c82e04935558938785d72d22488c36104d2bed8b75d30f001. It disallows checkout/customer/catalogsearch/wishlist/sales/sendfriend/product_compare/SID routes, none of the four fixed public product pages. Public privacy policy https://cstore-egy.com/newcairo_store_en/candy-privacy-and-policy reviewed; no automation-specific restriction found in that visible page. Robots is crawl guidance, **not** a commercial data license. No claim of permission to reproduce the whole catalog. No copying product images/descriptions, no bulk catalog, account, cart, purchase, geolocation, cookie solving, hidden API, proxy, identity impersonation, CAPTCHA/403/429 bypass or outreach.

The Python standard-library adapter attempts only the fixed allowlist, checks the exact reviewed robots digest in every explicitly requested one-shot run, stops on changed policy/network/access refusal, rejects redirects and unreviewed URLs, sequential 5-second minimum gaps, bounded response/timeout, no retry. Exact product name/SKU prove pack and variant; unique EGP price metadata and selected New Cairo branch marker and explicit in-stock marker are mandatory; future/stale HTTP Date or cache age rejected. Host Date is an HTTP response freshness check and not a retailer update guarantee. Output is separate review-only JSON and is not consumed by the calculator.

## Reproduction
```sh
python -m unittest discover -s test -p cstore_reference_check_test.py -v
python scripts/cstore_reference_check.py --reviewed-one-shot > /tmp/cstore-reference-review.json
```
Five synthetic cases passed; direct 4/4 run recorded in data/cstore-reference-review-20261228.json. Future runs are explicit only, not scheduled by this commit. Use existing guard/price-source contracts when integrating; no ingestion by default until recipe unit/form/region matching and allowed-use review.
