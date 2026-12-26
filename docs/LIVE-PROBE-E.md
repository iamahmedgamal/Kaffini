# Kaffini live-price lane E — BIM, Kazyon, Kheir Zaman, Rabbit, InstaShop Egypt

Probed 2026-12-27 on `muse/working` 67db3c0. Data: `data/live-probe-e.json`
(29 real rows, every row source URL + observed/validity date; 0 invented).
Public pages only, one direct fetch per URL, no login/captcha bypass.
InstaShop 403 = stopped. Kazyon official empty-reply = stopped.
`browser.open` failed 2× with local browser-service error (not a seller block).

| Seller | Live fetch today | Prices source | Validity / freshness | Verdict |
|---|---|---|---|---|
| BIM Egypt | bim.eg 200 corporate, no prices; FillOffer flyer 200, 64 products in HTML | Flyer aggregators + official social index | 21–27 Dec (ends probe day), 24–27 Dec | Flyer-window only; expire 27 Dec |
| Kazyon | kazyon.com + kazyon.com.eg empty reply; FillOffer 200 (63 products), 3orod 200 (112 rows) | Flyer aggregators + official Facebook one-day | Weekly 22–28 Dec; one-day 27 Dec only | Flyer-window only |
| Kheir Zaman | kheirzaman.com 200 but React JS shell, no prices in raw HTML; LocationEG flyer 200 with prices | Official `/en/product/{id}/{slug}` indexed rendered pages (crawl 2–5d) + flyer 16–31 Dec + Fattuta 26 Dec | Catalogue crawl dates; flyer to 31 Dec | Best catalogue candidate; needs JS render/API or index extraction |
| Rabbit | rabbitmart.com 200 marketing/app only, no prices | Fattuta comparison attributed to Rabbit, dated 22–26 Dec | Indirect, not app-verified | Indirect only, label it |
| InstaShop Egypt | instashop.com, /en-eg, /ar-eg all **403** | Indexed Egypt stores (mixed locales en-ae/ar-ae/el-gr/en-eg), address-gated, no EGP prices | Rich Cut New Cairo crawl 2d, no prices | **Blocked, 0 rows** |

URL patterns: FillOffer `/{ar|en}/eg/{store}/{slug-with-dates}`;
3orod `/offers/{store}-{from}-{to}-{month}-{year}/`;
LocationEG `/{lang}/{store}/magazines/{id}`;
Kheir Zaman `/{en|ar}/product/{id}/{slug}`, `/en/search/{term}`;
BIM official `/Content-Ar/{n}/content.aspx` (no prices);
InstaShop `/{locale}/client/{store-slug}` (403/address-gated);
Rabbit marketing paths only.

Conflicts flagged in JSON: BIM Cardella pasta 250g (aggregator) vs 350g
(official IG summary); Kheir Ghadeer pasta 350g official vs 300g flyer, same 8.99.
