// Narrow, explicit Metro public HTML listing review. No integration with scheduler,
// consumer price book, Worker or solver. No hidden/API/account URLs or redistributing pages.
const BASE='https://www.metro-markets.com';
export const METRO_ROBOTS=BASE+'/robots.txt';
const target=(sku,slug,name,brand,ingredient,form,packAmount,packUnit,pack)=>Object.freeze({sku,url:BASE+'/product/'+slug+'/'+sku,name,brand,ingredient,form,packAmount,packUnit,pack});
export const METRO_PRODUCTS=Object.freeze([
 target('25808','Lamar-Full-Cream-Milk---1L','Lamar Full Cream Milk - 1L','Lamar','milk','whole_milk',1000,'ml','1 L'),
 target('26557','Metro-Excellent-Rice---1kg','Metro Excellent Rice - 1Kg','Private Label','rice','white_rice',1000,'g','1 kg'),
 target('4495','El-Maleka-Penne-Pasta---400g','El-Maleka Penne Pasta - 400g','El-Maleka','pasta','dry_pasta',400,'g','400 g'),
 target('6896','Rehana-White-Sugar---1kg','Rehana White Sugar - 1kg','Rehana','sugar','white_sugar',1000,'g','1 kg'),
 target('8903','Crystal-Sunflower-Oil---800ml','Crystal Sunflower Oil - 800ml','Crystal','oil','sunflower_oil',800,'ml','800 ml'),
 target('6565','Al-Doha-Fine-Flour---1kg','Al Doha Fine Flour - 1Kg','Al Doha','flour','plain_wheat_flour',1000,'g','1 kg'),
 target('9497','Al-Doha-Yellow-Lentil---500g','Al Doha Yellow Lentil - 500g','Al Doha','red_lentils','dry_yellow_lentil',500,'g','500 g'),
 target('9038','Afia-Sunflower-Oil---2.2L','Afia Sunflower Oil - 2.2L','Afia','oil','sunflower_oil',2200,'ml','2.2 L'),
]);
const byUrl=new Map(METRO_PRODUCTS.map(p=>[p.url,p]));
const UA='KaffiniPriceReview/1.0 (+https://github.com/iamahmedgamal/Kaffini)';
const MAX_BODY=1_000_000,MAX_AGE=3600,MAX_SKEW_MS=300_000,DURATION=86_400_000;
const fail=code=>{throw Object.assign(Error(code),{code})};
const plain=x=>typeof x==='string'?x.replace(/\s+/g,' ').trim():null;
function attrs(tag){
 const map=new Map();
 for(const m of tag.matchAll(/([\w:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)){
  const k=m[1].toLowerCase();if(map.has(k))fail('duplicate_attribute');map.set(k,m[2]??m[3]);
 }return map;
}
function meta(html,key){
 const values=[];for(const tag of html.matchAll(/<meta\b[^>]*>/gi)){
  const a=attrs(tag[0]);if(a.get('property')===key)values.push(a.get('content'));
 }
 if(values.length!==1||typeof values[0]!=='string')fail('missing_or_duplicate_meta');return values[0];
}
function product(html){
 const rows=[];
 for(const m of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)){
  if(attrs(m[1]).get('type')!=='application/ld+json')continue;
  let value;try{value=JSON.parse(m[2]);}catch{fail('invalid_jsonld');}
  if(value?.['@type']==='Product')rows.push(value);
 }
 if(rows.length!==1)fail('missing_or_ambiguous_product');
 return rows[0];
}
const price=x=>{
 if(typeof x!=='string'||!/^\d{1,5}(?:\.\d{1,2})?$/.test(x))fail('invalid_price');
 const n=Number(x);if(!Number.isFinite(n)||n<=0||n>10000)fail('invalid_price');return n;
};
function cairoDate(ms){
 const p=Object.fromEntries(new Intl.DateTimeFormat('en-US',{timeZone:'Africa/Cairo',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(ms).map(x=>[x.type,x.value]));
 return p.year+'-'+p.month+'-'+p.day;
}
function dateHeader(value,observedMs,age){
 if(!Number.isFinite(observedMs)||typeof value!=='string'||!value.includes('GMT'))fail('missing_response_date');
 const m=Date.parse(value);if(!Number.isFinite(m)||new Date(m).toUTCString()!==value||m-observedMs>MAX_SKEW_MS||observedMs-m>MAX_AGE*1000)fail('stale_or_future_http_date');
 if(age!==null&&(!/^\d+$/.test(age)||Number(age)>MAX_AGE))fail('stale_http_cache');
 return new Date(m).toISOString();
}
export function parseMetroListing({url,html,httpDate,age=null,observedMs}){
 const t=byUrl.get(url);if(!t)fail('unreviewed_product_url');
 if(typeof html!=='string'||html.length<1||html.length>MAX_BODY)fail('bounded_html_required');
 if(/cf-challenge|checking your browser|verify you are human|unusual traffic|<title>[^<]*captcha/i.test(html))fail('access_challenge');
 const httpResponseDateUtc=dateHeader(httpDate,observedMs,age),x=product(html);
 if(x['@context']!=='https://schema.org'||x.productID!==t.sku||plain(x.name)!==t.name||plain(x.brand)!==t.brand||x.url!==t.url)fail('product_identity_mismatch');
 if(!Array.isArray(x.offers)||x.offers.length!==1||x.offers[0]?.['@type']!=='Offer')fail('ambiguous_offer');
 const o=x.offers[0];if(o.priceCurrency!=='EGP'||meta(html,'product:price:currency')!=='EGP')fail('wrong_currency');
 if(o.itemCondition!=='new'||o.availability!=='in stock'||meta(html,'product:availability')!=='in stock')fail('not_listed_in_stock');
 const amount=price(o.price);if(price(meta(html,'product:price:amount'))!==amount)fail('price_mismatch');
 // Exact approved product names (including quantity suffix) are matched above;
 // never estimate package weight or treat a unit price as pack price.
 const observedAt=cairoDate(observedMs);
 return Object.freeze({seller:'Metro Market Egypt',branch:'online catalog; delivery area unspecified',sku:t.sku,ingredient:t.ingredient,form:t.form,productName:t.name,pack:t.pack,packAmount:t.packAmount,packUnit:t.packUnit,priceEgp:amount,currency:'EGP',sourceUrl:t.url,sourceType:'public_store_listing_reference',observedAt,observedAtUtc:new Date(observedMs).toISOString(),httpResponseDateUtc,retailerUpdatedAt:null,referenceExpiresAtUtc:new Date(observedMs+DURATION).toISOString(),listingAvailability:'listed-in-stock',availability:'unknown',validFrom:null,validTo:null,note:'Public Metro online listing only; branch, checkout price, actual stock, retailer update time and ingredient suitability not certified.',extractedAt:observedAt});
}
// Deliberately accept only the verified, simple allow-all rule. A changed or
// complex policy pauses this narrow reviewer until reviewed explicitly.
export function metroRobotsAllowed(text){
 return typeof text==='string'&&text.replace(/\r/g,'').split('\n').map(l=>l.replace(/#.*$/,'').trim()).filter(Boolean).join('\n').toLowerCase()==='user-agent: *\ndisallow:';
}
async function boundedText(response,max){
 if(!response.body)fail('missing_body');const size=response.headers.get('content-length');
 if(size!==null&&(!/^\d+$/.test(size)||Number(size)>max))fail('oversized_body');
 const reader=response.body.getReader();let count=0;const decoder=new TextDecoder('utf-8',{fatal:true});let result='';
 try{for(;;){const chunk=await reader.read();if(chunk.done)break;count+=chunk.value.byteLength;if(count>max)fail('oversized_body');result+=decoder.decode(chunk.value,{stream:true});}result+=decoder.decode();return result;}
 catch(err){await reader.cancel().catch(()=>{});throw err;}finally{reader.releaseLock();}
}
export async function runMetroReview({fetcher=fetch,now=()=>Date.now(),wait=ms=>new Promise(r=>setTimeout(r,ms))}={}){
 const prices=[],errors=[];let requests=0,stopped=false;
 async function get(url,expectedType,max){
  if(url!==METRO_ROBOTS&&!byUrl.has(url))fail('unreviewed_product_url');
  requests++; const response=await fetcher(url,{method:'GET',redirect:'manual',credentials:'omit',headers:{'User-Agent':UA,'Accept':expectedType,'Cache-Control':'no-cache'},signal:AbortSignal.timeout(20_000)});
  if(response.status!==200||response.redirected===true||(response.url&&response.url!==url))fail('http_stop_'+response.status);
  if(!(response.headers.get('content-type')||'').toLowerCase().startsWith(expectedType))fail('unexpected_content_type');
  const html=await boundedText(response,max);return {response,html};
 }
 try{const r=await get(METRO_ROBOTS,'text/plain',10000);if(!metroRobotsAllowed(r.html))fail('robots_policy_changed_or_denied');}
 catch(e){errors.push({url:METRO_ROBOTS,reason:e.code||'robots_unavailable'});stopped=true;}
 if(!stopped){for(const t of METRO_PRODUCTS){
  await wait(5000);
  try{const {response,html}=await get(t.url,'text/html',MAX_BODY);prices.push(parseMetroListing({url:t.url,html,httpDate:response.headers.get('date'),age:response.headers.get('age'),observedMs:now()}));}
  catch(e){const reason=e.code||'network_or_parse_failure';errors.push({url:t.url,sku:t.sku,reason});if(reason.startsWith('http_stop_')||['access_challenge','network_or_parse_failure','unexpected_content_type','oversized_body'].includes(reason)){stopped=true;break;}}
 }}
 return Object.freeze({schema:'kaffini-store-reference-review-1',source:'official_metro_product_html',branch:'online catalog; delivery area unspecified',reviewOnly:true,automaticPublication:false,requests,stopped,prices,errors});
}
