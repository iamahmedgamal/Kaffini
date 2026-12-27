// Pure, offline price estimate from explicitly reviewed observations.
// No network, inferred seller identity, guessed area/variety, or checkout calculation.
export const SOURCE_AVERAGE_MIN_SELLERS = 3;
export const SOURCE_AVERAGE_MAX_AGE_DAYS = 7;
export const SOURCE_AVERAGE_CATEGORIES = Object.freeze(['retail-online','retail-promo','private-receipt','private-catalog']);
const saDayMs=86400000;
const saId=s=>typeof s==='string'&&/^[a-z0-9][a-z0-9_:-]{0,99}$/.test(s);
const saText=(s,max=200)=>typeof s==='string'&&s.trim()===s&&s.length>0&&s.length<=max&&!/[\u0000-\u001f\u007f]/.test(s);
const saDate=s=>typeof s==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(s)&&Number.isFinite(Date.parse(s+'T00:00:00Z'))&&new Date(Date.parse(s+'T00:00:00Z')).toISOString().slice(0,10)===s;
const saPrice=n=>Number.isSafeInteger(n)&&n>0&&n<=100000000;
const saAmount=n=>Number.isSafeInteger(n)&&n>0&&n<=1000000;
const saUnitTable=Object.freeze({g:['g',1],kg:['g',1000],ml:['ml',1],l:['ml',1000],L:['ml',1000],unit:['unit',1],piece:['unit',1]});
const saDisplay=Object.freeze({g:['kg',1000],ml:['L',1000],unit:['piece',1]});
const saCategory=c=>SOURCE_AVERAGE_CATEGORIES.includes(c);
const saPrivateSeller=s=>['amazon','noon','carrefour','kheir_zaman','bim','breadfast','talabat','rabbit','instashop'].includes(s)||/^local_[1-9]$/.test(s);
const saAge=(date,asOf)=>(Date.parse(asOf+'T00:00:00Z')-Date.parse(date+'T00:00:00Z'))/saDayMs;
const saCompare=(a,b)=>a<b?-1:a>b?1:0;
const saRatioEqual=(a,b)=>BigInt(a.pricePiasters)*BigInt(b.packBaseAmount)===BigInt(b.pricePiasters)*BigInt(a.packBaseAmount);
const saRoundPiasters=n=>Math.round(n);
function saPublicUrl(s){
 if(!saText(s,1800))return false;
 try{const u=new URL(s);return u.protocol==='https:'&&!u.username&&!u.password&&u.hostname.includes('.')&&!u.hostname.endsWith('.local')&&!u.hostname.endsWith('.internal')&&!u.hostname.includes(':')&&!/^[0-9.]+$/.test(u.hostname)&&u.hostname!=='localhost'}catch{return false}
}
function saPack(amount,unit){
 if(typeof amount!=='number'||!Number.isFinite(amount)||amount<=0||!Object.hasOwn(saUnitTable,unit))return null;
 const [base,factor]=saUnitTable[unit],scaled=amount*factor,rounded=Math.round(scaled);
 if(Math.abs(scaled-rounded)>1e-7||!saAmount(rounded))return null;
 return {packBaseAmount:rounded,packBaseUnit:base};
}
function saValidateQuery(q){
 if(!q||!saId(q.ingredientId)||!saId(q.comparisonKey)||!saId(q.area)||!saCategory(q.category)||!Object.hasOwn(saDisplay,q.unit)||!saDate(q.asOf))throw TypeError('invalid_average_query');
 const minimumSellers=q.minimumSellers??SOURCE_AVERAGE_MIN_SELLERS,staleAfterDays=q.staleAfterDays??SOURCE_AVERAGE_MAX_AGE_DAYS;
 if(!Number.isInteger(minimumSellers)||minimumSellers<2||minimumSellers>20||!Number.isInteger(staleAfterDays)||staleAfterDays<0||staleAfterDays>30)throw TypeError('invalid_average_policy');
 if(q.needAmount!=null&&!saAmount(q.needAmount))throw TypeError('invalid_need_amount');
 if(q.assumedPackAmount!=null&&(!saAmount(q.assumedPackAmount)||q.needAmount==null))throw TypeError('invalid_pack_assumption');
 return {...q,minimumSellers,staleAfterDays};
}
function saNormalize(raw,q){
 if(!raw||typeof raw!=='object'||Array.isArray(raw))return {reason:'invalid_row'};
 // Only a trusted, deliberate input review can assert these; the module never
 // upgrades a search snippet, arbitrary data field or national statistic itself.
 if(raw.authorized!==true||raw.reviewStatus!=='reviewed_comparable')return {reason:'unreviewed_or_unauthorized'};
 if(raw.sourceType==='market_aggregate_reference'||raw.sourceType==='fictional'||raw.sourceType==='market_reference')return {reason:'non_retail_reference'};
 if(raw.currency!=='EGP'||!saCategory(raw.category)||!saPrice(raw.pricePiasters)||!saDate(raw.observedOn)||!saId(raw.sellerGroupId)||!saText(raw.sellerName,120)||!saText(raw.observationId,180)||!saId(raw.ingredientId)||!saId(raw.comparisonKey)||!saId(raw.area))return {reason:'invalid_observation'};
 if(raw.ingredientId!==q.ingredientId||raw.comparisonKey!==q.comparisonKey)return {reason:'different_ingredient_or_form'};
 if(raw.area!==q.area)return {reason:'different_or_unknown_area'};
 if(raw.category!==q.category)return {reason:'different_price_category'};
 const privateCategory=raw.category==='private-receipt'||raw.category==='private-catalog';
 if(privateCategory){
  // Price-only local observations; no receipt IDs, shopper data, addresses or raw text.
  const expected=raw.category==='private-receipt'?'user_redacted_receipt':'user_redacted_catalog';
  if(raw.sourceType!=='user_entered_observation'||raw.sourceRef!==expected||raw.sourceUrl!=null)return {reason:'invalid_private_evidence'};
 }else if(raw.sourceType!=='reviewed_retail_observation'||!saPublicUrl(raw.sourceUrl)||!saText(raw.sourceRef,160)){
  return {reason:'invalid_online_evidence'};
 }
 if(raw.validFrom!=null&&!saDate(raw.validFrom)||raw.validTo!=null&&!saDate(raw.validTo)||raw.validFrom&&raw.validTo&&raw.validFrom>raw.validTo)return {reason:'invalid_validity_window'};
 if(raw.category==='retail-promo'&&(!raw.validFrom||!raw.validTo))return {reason:'promotion_window_missing'};
 if(raw.observedOn>q.asOf)return {reason:'future_observation'};
 if(raw.validFrom&&raw.validFrom>q.asOf)return {reason:'not_yet_valid'};
 if(raw.validTo&&raw.validTo<q.asOf)return {reason:'expired_observation'};
 const ageDays=saAge(raw.observedOn,q.asOf);
 if(ageDays>q.staleAfterDays)return {reason:'stale_observation'};
 const pack=saPack(raw.packAmount,raw.packUnit);
 if(!pack||pack.packBaseUnit!==q.unit)return {reason:'different_or_invalid_unit'};
 // Do not propagate unstructured fields or personal evidence.
 return {row:Object.freeze({
  observationId:raw.observationId,ingredientId:raw.ingredientId,comparisonKey:raw.comparisonKey,
  sellerGroupId:raw.sellerGroupId,sellerName:raw.sellerName,area:raw.area,category:raw.category,
  currency:'EGP',sourceType:raw.sourceType,sourceRef:raw.sourceRef,sourceUrl:privateCategory?null:raw.sourceUrl,
  observedOn:raw.observedOn,ageDays,validFrom:raw.validFrom??null,validTo:raw.validTo??null,
  packAmount:raw.packAmount,packUnit:raw.packUnit,...pack,pricePiasters:raw.pricePiasters,
 })};
}
export function estimateSourceAverage(observations,query){
 const q=saValidateQuery(query);
 if(!Array.isArray(observations)||observations.length>5000)throw TypeError('invalid_average_observations');
 const exclusions={},excluded=(k,n=1)=>{exclusions[k]=(exclusions[k]??0)+n};
 const groups=new Map();
 for(const raw of observations){const r=saNormalize(raw,q);if(!r.row){excluded(r.reason);continue}
  const a=groups.get(r.row.sellerGroupId)??[];a.push(r.row);groups.set(r.row.sellerGroupId,a)}
 const selected=[];
 for(const [seller,rows] of groups){
  const latest=rows.map(r=>r.observedOn).sort(saCompare).at(-1);
  const current=rows.filter(r=>r.observedOn===latest);
  if(rows.length>current.length)excluded('superseded_seller_observation',rows.length-current.length);
  // Treat a same-day inconsistent rate as ambiguous, rather than cherry-pick
  // cheaper packs or let a seller with many listings overweight the average.
  if(current.some(r=>!saRatioEqual(r,current[0]))){excluded('same_day_seller_conflict',current.length);continue}
  current.sort((a,b)=>saCompare(a.observationId,b.observationId)||saCompare(a.sourceRef,b.sourceRef)||saCompare(a.sourceUrl??'',b.sourceUrl??'')||saCompare(a.packBaseAmount,b.packBaseAmount)||saCompare(a.pricePiasters,b.pricePiasters));
  selected.push(current[0]);if(current.length>1)excluded('duplicate_seller_observation',current.length-1);
 }
 selected.sort((a,b)=>saCompare(a.sellerGroupId,b.sellerGroupId));
 const [displayUnit,scale]=saDisplay[q.unit];
 const sourceRows=selected.map(r=>Object.freeze({...r,normalizedPricePiasters:saRoundPiasters(r.pricePiasters/r.packBaseAmount*scale),normalizedUnit:displayUnit}));
 const ratios=selected.map(r=>r.pricePiasters/r.packBaseAmount);
 const sellerCount=ratios.length,mean=sellerCount?ratios.reduce((a,b)=>a+b,0)/sellerCount:null;
 const enough=sellerCount>=q.minimumSellers;
 const min=sellerCount?Math.min(...ratios):null,max=sellerCount?Math.max(...ratios):null;
 const meanPiasters=mean===null?null:saRoundPiasters(mean*scale);
 const result={
  status:sellerCount===0?'no_coverage':enough?'estimated':'insufficient_coverage',
  currency:'EGP',ingredientId:q.ingredientId,comparisonKey:q.comparisonKey,area:q.area,category:q.category,asOf:q.asOf,
  baseUnit:q.unit,displayUnit,minimumSellers:q.minimumSellers,sellerCount,staleAfterDays:q.staleAfterDays,
  // Partial samples may be shown as observed statistics, NOT a supported cost estimate.
  sampleMeanPiastersPerUnit:meanPiasters,
  minPiastersPerUnit:min===null?null:saRoundPiasters(min*scale),
  maxPiastersPerUnit:max===null?null:saRoundPiasters(max*scale),
  meanEgpPerUnit:meanPiasters===null?null:meanPiasters/100,
  minEgpPerUnit:min===null?null:saRoundPiasters(min*scale)/100,
  maxEgpPerUnit:max===null?null:saRoundPiasters(max*scale)/100,
  estimatePiastersPerUnit:enough?meanPiasters:null,
  oldestAgeDays:sellerCount?Math.max(...selected.map(r=>r.ageDays)):null,
  newestAgeDays:sellerCount?Math.min(...selected.map(r=>r.ageDays)):null,
  sourceRows,exclusions:Object.freeze(exclusions),
  scope:q.area==='egypt-online-unlocated'?'egypt_online_area_unspecified_not_local':'exact_declared_area',
  checkoutAvailable:false,stockConfirmed:false,deliveryPiasters:null,checkoutTotalPiasters:null,
  wholePackEstimate:null,
 };
 if(enough&&q.needAmount!=null&&q.assumedPackAmount!=null){
  const packs=Math.ceil(q.needAmount/q.assumedPackAmount),purchaseAmount=packs*q.assumedPackAmount;
  result.wholePackEstimate=Object.freeze({basis:'explicit_assumed_pack_not_seller_offer',needAmount:q.needAmount,baseUnit:q.unit,
   assumedPackAmount:q.assumedPackAmount,packs,purchaseAmount,estimatedPiasters:saRoundPiasters(mean*purchaseAmount),
   estimatedEgp:saRoundPiasters(mean*purchaseAmount)/100,deliveryPiasters:null,stockConfirmed:false,checkoutAvailable:false});
 }
 return Object.freeze({...result,sourceRows:Object.freeze(sourceRows)});
}
// Adapt only validated, user-entered price-only CSV rows after the person
// explicitly confirms the exact canonical ingredient/form comparison and scope.
// The caller supplies reviewed comparison keys; never infer variety from names.
// Local seller IDs are meaningful only inside the same private import scope.
export function reviewPrivatePriceRows(rows,{confirmed=false,comparisonKeys={}}={}){
 if(!confirmed||!Array.isArray(rows)||rows.length>500||!comparisonKeys||typeof comparisonKeys!=='object')return [];
 const out=[];
 for(const r of rows){
  if(!r||r.sourceType!=='user_entered_observation'||!saId(r.ingredientId)||!saPrivateSeller(r.sellerId)||!saId(r.area)||!saDate(r.observedOn)||!saAmount(r.packAmount)||!Object.hasOwn(saDisplay,r.packUnit)||!saPrice(r.pricePiasters)||!['receipt','catalog'].includes(r.evidenceType)||!Object.hasOwn(comparisonKeys,r.ingredientId)||!saId(comparisonKeys[r.ingredientId]))continue;
  out.push(Object.freeze({observationId:[r.ingredientId,r.sellerId,r.area,r.observedOn,r.packAmount,r.packUnit].join(':'),
   ingredientId:r.ingredientId,comparisonKey:comparisonKeys[r.ingredientId],sellerGroupId:r.sellerId,sellerName:r.sellerId,
   area:r.area,category:r.evidenceType==='receipt'?'private-receipt':'private-catalog',
   sourceType:'user_entered_observation',sourceRef:r.evidenceType==='receipt'?'user_redacted_receipt':'user_redacted_catalog',
   observedOn:r.observedOn,pricePiasters:r.pricePiasters,currency:'EGP',packAmount:r.packAmount,packUnit:r.packUnit,
   authorized:true,reviewStatus:'reviewed_comparable'}));
 }
 return out;
}
