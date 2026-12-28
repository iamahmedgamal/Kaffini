import {test} from 'node:test';
import assert from 'node:assert/strict';
import {METRO_PRODUCTS,METRO_ROBOTS,metroRobotsAllowed,parseMetroListing,runMetroReview} from '../src/metro-public-reference-review.mjs';
const t=METRO_PRODUCTS[0],now=Date.parse('2026-12-28T22:05:00.000Z'),date=new Date(now-100).toUTCString();
function html(p=t,override={},offer={},meta={}){
 const data={'@context':'https://schema.org','@type':'Product',productID:p.sku,name:p.name,brand:p.brand,url:p.url,offers:[{'@type':'Offer',price:'56.75',priceCurrency:'EGP',itemCondition:'new',availability:'in stock',...offer}],...override};
 return '<html><meta property="product:price:amount" content="'+(meta.amount??'56.75')+'"><meta content="'+(meta.currency??'EGP')+'" property="product:price:currency"><meta property="product:availability" content="'+(meta.availability??'in stock')+'"><script type="application/ld+json">'+JSON.stringify(data)+'</script></html>';
}
const parse=(body,over={})=>parseMetroListing({url:t.url,html:body,httpDate:date,observedMs:now,...over});
test('exact reviewed product + pack + EGP + stock + source time, Cairo date crosses midnight',()=>{
 const row=parse(html());assert.equal(row.sku,'25808');assert.equal(row.priceEgp,56.75);assert.equal(row.packAmount,1000);assert.equal(row.packUnit,'ml');assert.equal(row.observedAt,'2026-12-29');assert.equal(row.listingAvailability,'listed-in-stock');assert.equal(row.availability,'unknown');assert.equal(row.retailerUpdatedAt,null);assert.equal(row.referenceExpiresAtUtc,'2026-12-29T22:05:00.000Z');
 for(const x of METRO_PRODUCTS){const r=parse(html(x),{url:x.url});assert.equal(r.packUnit,x.packUnit);assert.equal(r.packAmount,x.packAmount);}
});
test('rejects different URL, SKU, product name/pack, brand, currency, price and stock',()=>{
 for(const [body,opts,code] of [
  [html(),{url:t.url+'?a=1'},'unreviewed_product_url'],
  [html(t,{productID:'wrong'}),{},'product_identity_mismatch'],
  [html(t,{name:'Lamar Full Cream Milk - 200ml'}),{},'product_identity_mismatch'],
  [html(t,{brand:'Other'}),{},'product_identity_mismatch'],
  [html(t,{url:'https://evil.test'}),{},'product_identity_mismatch'],
  [html(t,{}, {priceCurrency:'USD'}),{},'wrong_currency'],
  [html(t,{}, {},{currency:'USD'}),{},'wrong_currency'],
  [html(t,{}, {price:'0'}),{},'invalid_price'],
  [html(t,{}, {price:'56.751'}),{},'invalid_price'],
  [html(t,{}, {},{amount:'56.74'}),{},'price_mismatch'],
  [html(t,{}, {availability:'out of stock'}),{},'not_listed_in_stock'],
  [html(t,{}, {},{availability:'out of stock'}),{},'not_listed_in_stock'],
  [html(t,{offers:[]}),{},'ambiguous_offer'],
  [html().replace('</html>',html()),{},'missing_or_ambiguous_product'],
  [html().replace('</html>','<meta property="product:price:amount" content="56.75"></html>'),{},'missing_or_duplicate_meta'],
  ['<title>captcha</title>',{},'access_challenge']
 ])assert.throws(()=>parse(body,opts),e=>e.code===code,code);
});
test('rejects missing/invalid/future/stale HTTP dates and cached pages',()=>{
 assert.throws(()=>parse(html(),{httpDate:null}),/missing_response_date/);
 assert.throws(()=>parse(html(),{httpDate:new Date(now+600000).toUTCString()}),/stale_or_future_http_date/);
 assert.throws(()=>parse(html(),{httpDate:new Date(now-3601000).toUTCString()}),/stale_or_future_http_date/);
 assert.throws(()=>parse(html(),{age:'3601'}),/stale_http_cache/);
 assert.throws(()=>parse(html(),{age:'unknown'}),/stale_http_cache/);
});
test('unchanged explicit robots accepted; altered restriction or unknown syntax fails closed',()=>{
 assert.equal(metroRobotsAllowed('User-agent: *\r\nDisallow:\r\n'),true);
 for(const s of ['User-agent: *\nDisallow: /product/','User-agent: *\nAllow: /','',null,'User-agent: *\nDisallow:\nSitemap: https://example.test'])assert.equal(metroRobotsAllowed(s),false);
});
test('actual run policy fixed capped sequential GET, no retries, out of stock excluded; stop on next 403',async()=>{
 const calls=[],delays=[];
 const fetcher=async(url,opts)=>{
  calls.push([url,opts.method,opts.redirect,opts.credentials]);
  if(url===METRO_ROBOTS)return new Response('User-agent: *\nDisallow:\n',{headers:{'Content-Type':'text/plain'}});
  const p=METRO_PRODUCTS.find(x=>x.url===url);
  if(p===METRO_PRODUCTS[2])return new Response('',{status:403});
  return new Response(html(p,{},p===METRO_PRODUCTS[1]?{availability:'out of stock'}:{}),{headers:{'Content-Type':'text/html','Date':date}});
 };
 const result=await runMetroReview({fetcher,now:()=>now,wait:async x=>delays.push(x)});
 assert.equal(result.reviewOnly,true);assert.equal(result.automaticPublication,false);assert.equal(result.stopped,true);assert.equal(result.requests,4);assert.equal(result.prices.length,1);assert.deepEqual(result.errors.map(e=>e.reason),['not_listed_in_stock','http_stop_403']);assert.deepEqual(delays,[5000,5000,5000]);assert.ok(calls.every(r=>r[1]==='GET'&&r[2]==='manual'&&r[3]==='omit'));
});
test('no product reads if robots denied or changed, reject unexpected redirect/content',async()=>{
 let n=0;const r=await runMetroReview({fetcher:async()=>{n++;return new Response('User-agent:*\nDisallow:/product',{headers:{'Content-Type':'text/plain'}})},now:()=>now,wait:async()=>{}});
 assert.equal(n,1);assert.equal(r.stopped,true);assert.equal(r.prices.length,0);
 const redirected=await runMetroReview({fetcher:async()=>new Response('',{status:302}),wait:async()=>{}});assert.equal(redirected.requests,1);assert.equal(redirected.stopped,true);
});
