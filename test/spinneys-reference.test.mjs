import test from 'node:test';import assert from 'node:assert/strict';
import {SPINNEYS_PRODUCTS,parseSpinneysPublicReference as parse,assertReviewedSpinneysRobots} from '../src/spinneys-reference.mjs';
const time='2026-12-28T13:20:00.000Z',date='Mon, 28 Dec 2026 13:20:00 GMT';
const d=SPINNEYS_PRODUCTS[0];
function make(overrides={},d0=d){return {'@type':'Product',sku:d0.sku,name:d0.title,offers:{'@type':'Offer',url:d0.url.replace('www.',''),price:12.34,priceCurrency:'EGP',availability:'https://schema.org/InStock',...overrides}}}
const markup=(p)=>'<html><script type="application/ld+json">'+JSON.stringify(p)+'</script></html>';
const input=(p=make(),rest={})=>({id:d.id,html:markup(p),responseUrl:d.url,httpStatus:200,httpDate:date,observedAt:time,...rest});
test('all eight allowlisted pack/SKU variants are literal and never checkout eligible',()=>{assert.equal(SPINNEYS_PRODUCTS.length,8);assert.equal(new Set(SPINNEYS_PRODUCTS.map(x=>x.sku)).size,8);for(const p of SPINNEYS_PRODUCTS){const r=parse(input(make({},p),{id:p.id,responseUrl:p.url}));assert.equal(r.packAmount,p.amount);assert.equal(r.packUnit,p.unit);assert.equal(r.sku,p.sku);assert.equal(r.packPricePiasters,1234);assert.equal(r.region,'area_unselected');assert.equal(r.retailerUpdatedAt,null);assert.equal(r.plannerEligible,false);assert.equal(r.checkoutEligible,false);assert.equal(r.rightsStatus,'commercial_reuse_unverified');}});
test('reject missing ambiguous or malformed public markup',()=>{for(const html of ['<html/>',markup([make(),make()]),'<script type="application/ld+json">{</script>'])assert.throws(()=>parse(input(make(),{html})));});
test('reject identity change including altered pack name or SKU',()=>{for(const p of [{...make(),sku:'other'},{...make(),name:d.title.replace('1 kg','2 kg')}])assert.throws(()=>parse(input(p)),/product_identity_changed/);});
test('reject wrong status host path query currency malformed price or offer',()=>{for(const rest of [{httpStatus:403},{responseUrl:'https://example.test'+d.path},{responseUrl:d.url+'?p=1'}])assert.throws(()=>parse(input(make(),rest)));for(const o of [{priceCurrency:'USD'},{price:0},{price:'12.34'},{price:12.345},{url:'https://other.test/a'},{availability:'unknown'}])assert.throws(()=>parse(input(make(o))));assert.throws(()=>parse(input({...make(),offers:[make().offers]})));});
test('stock status is literal listing only; missing or stale stock not inferred',()=>{const r=parse(input(make({availability:'https://schema.org/OutOfStock'})));assert.equal(r.listedStock,'listed_out_of_stock');assert.equal(r.checkoutEligible,false);});
test('HTTP freshness rejects future, absent and malformed; stale is never promoted by priceValidUntil',()=>{for(const httpDate of [null,'today','Tue, 29 Dec 2026 13:20:00 GMT'])assert.throws(()=>parse(input(make(),{httpDate})));const r=parse(input(make({priceValidUntil:'2099-01-01'}),{observedAt:'2026-12-30T13:20:00.000Z'}));assert.equal(r.observationFreshness,'stale');assert.equal(r.plannerEligible,false);assert.equal(r.ageMs,172800000);});
test('public product @graph and normalized whitespace accepted but no arbitrary hidden payload',()=>{assert.equal(parse(input({'@graph':[{'@type':'WebPage'}, {...make(),name:d.title.replace('Premium Egyptian','Premium  Egyptian')}]})).sku,d.sku);assert.throws(()=>parse(input({hidden:make()})));});

test('reviewed robots policy accepts exact observed rules only, stops on any new rule',()=>{
 const observed = `User-agent: *
Disallow: /*/account$
Disallow: /*/account/
Disallow: /*/checkout$
Disallow: /*/checkout/
Disallow: /*/cart$
Disallow: /*/login$
Disallow: /*/orders/
Disallow: /*/edit-order
Disallow: /*/compare$
Disallow: /*/vendor-dashboard$
Disallow: /*/gift-cards/success
Disallow: /*/auth/
Disallow: /api/
Disallow: /graphql

Sitemap: https://mcprod.spinneys-egypt.com/media/en-sitemap.xml
Sitemap: https://mcprod.spinneys-egypt.com/media/ar-sitemap.xml
Sitemap: https://mcprod.spinneys-egypt.com/media/en-sitemap-1.xml
Sitemap: https://mcprod.spinneys-egypt.com/media/ar-sitemap-1.xml
`;
 assert.equal(assertReviewedSpinneysRobots(observed),true);
 for(const p of ['',observed+'Disallow: /en/product/','User-agent: *\nDisallow: /'])assert.throws(()=>assertReviewedSpinneysRobots(p),/robots_policy_changed/);
});
