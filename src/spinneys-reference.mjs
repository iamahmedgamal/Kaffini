// Bounded public product reference probe; never a checkout or solver input.
// No catalog traversal, private endpoint, auth, or historical-price inference.
const host = 'www.spinneys-egypt.com';
const rows = [
 ['rice','468706','El Tawoos Premium Egyptian Rice, 1 kg','al-tawoos-premium-egyptian-rice-1kg-468706',1000,'g'],
 ['sunflower_oil','422972','Shahd Sunflower Oil - 800Ml','shahd-sunflower-oil-800ml',800,'ml'],
 ['yellow_lentils','441338','HAJ ARAFA - YELLOW LENTILS - 500G','haj-arafa-yellow-lentils-500g',500,'g'],
 ['sugar','448276','El Gizawy Sugar, 1 kg','algizawy-sugar-1kg',1000,'g'],
 ['frying_potatoes','478120','Tusca - Frying Potato Packed - 1kg','tusca-frying-potato-packed-1kg-478120',1000,'g'],
 ['white_onions','478119','Tusca - White Onion Packed - 1kg','tusca-white-onion-packed-1kg-478119',1000,'g'],
 ['cucumber','478112','Tusca - Cucumber Packed - 1kg','tusca-cucumber-packed-1kg-478112',1000,'g'],
 ['tomato','478110','Tusca Tomatoes (Packed), 1 kg','tusca-tomato-packed-1kg-478110',1000,'g'],
];
export const SPINNEYS_PRODUCTS = Object.freeze(rows.map(([id,sku,title,slug,amount,unit])=>Object.freeze({id,sku,title,path:'/en/product/'+slug,url:'https://'+host+'/en/product/'+slug,amount,unit})));
const maxBytes=1_500_000;
function requireValue(ok,code){if(!ok)throw Object.assign(new Error(code),{code});}
const titleKey=s=>typeof s==='string'?s.trim().replace(/\s+/g,' ').toLowerCase():'';
function productUrl(url,descriptor){
 try{const u=new URL(url);return u.protocol==='https:'&&[host,'spinneys-egypt.com'].includes(u.hostname)&&!u.username&&!u.password&&!u.port&&!u.search&&!u.hash&&u.pathname===descriptor.path;}catch{return false;}
}
function visibleProductMarkup(html){
 requireValue(typeof html==='string'&&Buffer.byteLength(html,'utf8')<=maxBytes,'invalid_public_html_size');
 const products=[];
 function visit(node){
  if(Array.isArray(node)){node.forEach(visit);return}
  if(node===null||typeof node!=='object')return;
  if(node['@type']==='Product'){products.push(node);return}
  // Only top-level JSON-LD and explicit @graph; do not mine arbitrary embedded payloads.
  if(Object.hasOwn(node,'@graph'))visit(node['@graph']);
 }
 for(const m of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi)){
  if(!/\btype\s*=\s*["']application\/ld\+json["']/i.test(m[1]))continue;
  let doc;try{doc=JSON.parse(m[2]);}catch{throw Object.assign(new Error('malformed_json_ld'),{code:'malformed_json_ld'});}
  visit(doc);
 }
 requireValue(products.length===1,'missing_or_ambiguous_product_markup');
 return products[0];
}
function checkedHttpDate(date,observedAt){
 requireValue(typeof date==='string'&&typeof observedAt==='string','missing_observation_timestamp');
 const source=new Date(date),checked=new Date(observedAt);
 requireValue(Number.isFinite(source.valueOf())&&source.toUTCString()===date,'invalid_http_date');
 requireValue(Number.isFinite(checked.valueOf())&&checked.toISOString()===observedAt,'invalid_observation_date');
 const age=checked-source;
 requireValue(age>=-300000,'future_http_date');
 return {httpDate:source.toISOString(),observedAt,ageMs:Math.max(0,age),observationFreshness:age>86400000?'stale':'recent_http_response'};
}
export function parseSpinneysPublicReference({id,html,responseUrl,httpStatus,httpDate,observedAt}){
 const d=SPINNEYS_PRODUCTS.find(x=>x.id===id);
 requireValue(d&&httpStatus===200&&productUrl(responseUrl,d),'unexpected_product_response');
 const stamp=checkedHttpDate(httpDate,observedAt);
 const p=visibleProductMarkup(html);
 requireValue(p.sku===d.sku&&titleKey(p.name)===titleKey(d.title),'product_identity_changed');
 const o=p.offers;
 requireValue(o&&!Array.isArray(o)&&o['@type']==='Offer'&&productUrl(o.url,d),'invalid_offer');
 requireValue(o.priceCurrency==='EGP','wrong_currency');
 const n=o.price,v=Math.round(n*100);
 requireValue(typeof n==='number'&&Number.isFinite(n)&&Number.isSafeInteger(v)&&v>0&&Math.abs(n*100-v)<1e-7,'invalid_pack_price');
 requireValue(['https://schema.org/InStock','https://schema.org/OutOfStock'].includes(o.availability),'unknown_listed_stock');
 return Object.freeze({referenceOnly:true,plannerEligible:false,checkoutEligible:false,
  rightsStatus:'commercial_reuse_unverified',retailerUpdatedAt:null,source:'Spinneys Egypt',
  region:'area_unselected',sourceUrl:d.url,commodity:d.id,variant:d.title,sku:d.sku,
  packAmount:d.amount,packUnit:d.unit,currency:'EGP',packPricePiasters:v,
  listedStock:o.availability.endsWith('/InStock')?'listed_in_stock':'listed_out_of_stock',
  ...stamp});
}

// Pin the reviewed robots policy, not just the lack of a product Disallow.
// Future policy edits stop this opt-in probe until a human rechecks access.
const knownRobots = [
 'User-agent: *','Disallow: /*/account$','Disallow: /*/account/',
 'Disallow: /*/checkout$','Disallow: /*/checkout/','Disallow: /*/cart$',
 'Disallow: /*/login$','Disallow: /*/orders/','Disallow: /*/edit-order',
 'Disallow: /*/compare$','Disallow: /*/vendor-dashboard$',
 'Disallow: /*/gift-cards/success','Disallow: /*/auth/','Disallow: /api/',
 'Disallow: /graphql','Sitemap: https://mcprod.spinneys-egypt.com/media/en-sitemap.xml',
 'Sitemap: https://mcprod.spinneys-egypt.com/media/ar-sitemap.xml',
 'Sitemap: https://mcprod.spinneys-egypt.com/media/en-sitemap-1.xml',
 'Sitemap: https://mcprod.spinneys-egypt.com/media/ar-sitemap-1.xml',
];
export function assertReviewedSpinneysRobots(text){
 requireValue(typeof text==='string'&&Buffer.byteLength(text,'utf8')<=4096,'robots_policy_unverified');
 const lines=text.split(/\r?\n/).map(x=>x.trim()).filter(Boolean);
 requireValue(lines.length===knownRobots.length&&lines.every((v,i)=>v===knownRobots[i]),'robots_policy_changed');
 return true;
}
