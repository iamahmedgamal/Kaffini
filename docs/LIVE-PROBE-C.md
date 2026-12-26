# Kaffini live-price lane C probe — 2026-12-27 ~00:56–00:58 EET

Base: `muse/working` @ `67db3c0`, cloned to `~/workspace/kaffini-live-c`
(detached at that commit; nothing pushed, main untouched).
Method: curl, public pages only, ordinary rate (2 s gaps, ≤5 pages/seller),
no login, no captcha/block bypass; stopped a seller on block.
Rows: `data/live-probe-c.json` — 43 live staple rows
(Spinneys 24, Metro 19, Carrefour 0, Seoudi 0), parsed from 113 unique
live product cards. Prices EGP; `extracted_at` = server `Date` header.

## Verdict per seller

| Seller | Live-refreshable? | Evidence |
|---|---|---|
| Spinneys Egypt | **Yes** | Brand/category/search/product all HTTP 200 SSR HTML (~400 KB listing, 248 KB product), prices in markup |
| Metro Market Egypt | **Yes** | Home/category/search/product all HTTP 200 SSR HTML (274 KB category, 233 KB search), prices in markup |
| Carrefour Egypt | **No — indexed snapshot only** | curl robots/category/product all HTTP 200 but 53-byte empty `<html><body><p></p>` (Akamai). Search index still rich (crawl 1–5 d) |
| Seoudi Market | **No — blocked, indexed snapshot only** | Category HTTP 403 Cloudflare "Attention Required"; stopped, no alternate-host retry |

## Spinneys Egypt — live

- URLs: `/en/brands/<slug>`, `/en/category/<...>/<slug>`,
  `/en/search?q=<term>`, `/en/product/<slug>` on `spinneys-egypt.com`
  (Arabic mirror `/ar/...`). 24 cards/page, "Showing 24 out of N".
- Structured data: JSON-LD on every page. Listing/search: WebSite,
  WebPage/SearchResultsPage, Organization, BreadcrumbList — no Product
  offers. Product page adds `Product` with `offers.price`,
  `priceCurrency: EGP`, `availability: InStock`, sku, brand
  (verified: Zamzam Egyptian Rice 1 Kg, 33.95 EGP, sku 446606 —
  card, product page and JSON-LD all agree; also matches the
  2026-12-25 indexed snapshot price).
- No microdata (`itemscope` 0), no `og:price`. Listing prices are SSR
  text `Name 33.95 EGP [37.95 EGP]`; parse cards, or fetch product
  pages for JSON-LD offers.
- robots.txt: disallows `/*/account`, `/*/checkout`, `/*/cart`,
  `/*/login`, `/*/orders/`, `/*/auth/`, `/api/`, `/graphql`;
  product/category/brand/search not disallowed. Sitemaps on
  `mcprod.spinneys-egypt.com/media/{en,ar}-sitemap*.xml`.
  Refresh path must use SSR pages, **not** `/api/` or `/graphql`.

## Metro Market Egypt — live

- URLs: `www.metro-markets.com/` (home cards),
  `/categoryl1/<Name>/<id>?page=N`, `/search?key=<term>`,
  `/product/<Slug>/<id>`. Category/search 12 cards/page;
  Commodities category reports 295 results. The older
  `developer.metro-markets.com` subdomain serves the same catalogue
  and prices; prefer the main domain.
- Structured data: **none on home/category/search** (no JSON-LD,
  no microdata, no og tags) — prices are SSR card markup
  (`<h5>Name</h5>` + `<p class="after">25 LE</p>`, optional
  `<p class="before">` old price). Product page has JSON-LD
  `Product` with `offers[0].price`, `priceCurrency: EGP`,
  availability (verified: Juhayna Full Cream Milk, 49.99 EGP —
  home card and product JSON-LD agree).
- robots.txt: `User-agent: *` + empty `Disallow:` (allow all).
- Caveats: slow (7–13 s/page vs Spinneys ~1 s) — refresh at low
  rate, few pages. Card `<h5>` sometimes drops the pack
  (Juhayna milk card vs product-page name "- 1Kg"; home text said
  1L) — take pack from product page/slug, flag conflicts.
  Live Al Doha Fine Flour 1Kg = 32.99 vs indexed snapshot 32.5:
  live fetch does move prices.

## Carrefour Egypt — indexed snapshot only

- curl `robots.txt`, `/mafegy/EN/c/FEGY1701200` (category) and a
  `/mafegy/en/<...>/p/<id>` product URL each returned HTTP 200,
  `Server: AkamaiGHost`, `Content-Length: 53`, empty body. No
  title, no JSON-LD/microdata, no prices, no robots rules
  retrievable this way. This is a soft blanking, not a 403/captcha
  page; no bypass attempted. `browser.open` on the category failed
  with the same local tool error as the earlier extraction.
- Search index remains fresh and price-rich: category
  `/mafegy/en/c/FEGY1701243` (Egyptian Rice) crawl 5 d,
  promo category crawl 1 d, product pages crawl 1–5 d, e.g.
  Almazag Egyptian White Rice 1kg EGP 26.50 (crawl 1 d).
  URL patterns: `/mafegy/{en,EN,AR}/c/<code|promo-slug>?currentPage=N`,
  `/mafegy/en/<cat>/<slug>/p/<id>`.
- Refresh path: periodic search-index extraction with crawl-date
  labelling (as in `data/extracted-prices.json`), **not** live fetch
  from this network. Do not present Carrefour rows as live.

## Seoudi Market — blocked, indexed snapshot only

- `seoudisupermarket.com/robots.txt` HTTP 200 (Cloudflare-managed):
  generic `User-agent: *` `Allow: /` with
  `Content-Signal: search=yes, ai-train=no, use=reference`, but
  `Disallow: /` for many AI agents by name (Claude-User,
  ChatGPT-User, Perplexity-User, FireCrawl, GPTBot, ClaudeBot, …).
- `GET /en/dairy-eggs-cheese` → HTTP 403 Cloudflare
  "Attention Required!" (captcha marker). Stopped there per probe
  rules: no retry, no `mcprod.` alternate-host attempt, no
  browser.open attempt.
- Indexed snapshot: `mcprod.seoudisupermarket.com/<cat>.html?...`
  pages crawl 6–7 d for some dairy listings (much older, 99–274 d,
  for others — check crawl date per row). Prior rows also came
  from flyer aggregators. Refresh path: search-index/flyer only,
  with dates; live fetch is blocked and robots signals against
  AI-agent use.

## Refresh design implication

Spinneys + Metro can be refreshed live from SSR listing/search
pages at ordinary rate (respect Spinneys robots: no /api/ or
/graphql; Metro: allow-all but slow). Carrefour + Seoudi stay on
dated search-index snapshots with stale demotion. Never merge the
two kinds without the seller + observed-date label.
