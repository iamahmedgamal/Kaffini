import { normalizePriceEntry, assessPrice, PRICE_SELLERS } from './price-book.mjs';
import { normalizeQuantity, egpToPiasters } from './engine.mjs';
// A redacted price-only CSV. No receipt numbers, shopper details, raw images,
// product identifiers from accounts, or free-form branch addresses accepted.
export const RECEIPT_HEADER='ingredient_id,seller_id,area,observed_on,pack_amount,pack_unit,price_egp,currency,evidence_type';
export const RECEIPT_AREAS=Object.freeze(['cairo','giza','alexandria','mansoura','sohag','tanta','ismailia','aswan','luxor','fayoum','minya','asyut','qena','beni_suef','suez','port_said']);
const sellerIds=new Set(PRICE_SELLERS.filter(x=>x.id!=='other').map(x=>x.id));
const sellerOK=s=>sellerIds.has(s)||/^local_[1-9]$/.test(s);
const compare=(a,b)=>a<b?-1:a>b?1:0;
const isDate=s=>typeof s==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(s)&&Number.isFinite(Date.parse(s+'T00:00:00Z'))&&new Date(Date.parse(s+'T00:00:00Z')).toISOString().slice(0,10)===s;
const decimal=s=>{const q=s.replace(/[٠-٩]/g,c=>String(c.charCodeAt(0)-1632)).replace(/[۰-۹]/g,c=>String(c.charCodeAt(0)-1776)).replace(/٫/g,'.');return /^(0|[1-9]\d*)(\.\d{1,3})?$/.test(q)?Number(q):NaN};
const err=(code,row=null)=>({code,row});
const validAge=n=>Number.isInteger(n)&&n>=0&&n<=30;
export function importReceiptPrices(csv,ingredients,{asOf,staleAfterDays=7}={}){
 const reject=code=>({ok:false,rows:[],errors:[err(code)]});
 if(!isDate(asOf)||!validAge(staleAfterDays)||typeof csv!=='string'||!Array.isArray(ingredients))return reject('invalid_import');
 if(new TextEncoder().encode(csv).length>128000)return reject('file_too_large');
 const lines=csv.replace(/^\uFEFF/,'').replace(/\r\n/g,'\n').replace(/\n$/,'').split('\n');
 if(lines.shift()!==RECEIPT_HEADER||lines.length>500)return reject('wrong_header_or_row_limit');
 if(!lines.length)return reject('empty_file');
 const ing=new Map(ingredients.map(x=>[x.id,x.unit])),rows=[],errors=[],seen=new Set();
 for(const [i,line] of lines.entries()){
  const index=i+2,fields=line.split(',');if(fields.length!==9||/["\u0000-\u001F\u007F]/.test(line)){errors.push(err('invalid_row',index));continue}
  const [ingredientId,sellerId,area,date,amount,unit,price,currency,evidence]=fields;
  if(!ing.has(ingredientId)||!sellerOK(sellerId)||!RECEIPT_AREAS.includes(area)||!['receipt','catalog'].includes(evidence)||currency!=='EGP'||!isDate(date)||date>asOf){errors.push(err('invalid_scope_or_date',index));continue}
  let quantity,piasters;try{quantity=normalizeQuantity(decimal(amount),unit);piasters=egpToPiasters(decimal(price));if(!quantity.amount||quantity.amount>1000000||quantity.unit!==ing.get(ingredientId)||piasters<1)throw Error()}catch{errors.push(err('invalid_pack_or_price',index));continue}
  const key=[ingredientId,sellerId,area,date,quantity.amount,quantity.unit].join('|');if(seen.has(key)){errors.push(err('duplicate_observation',index));continue}seen.add(key);
  const normalized=normalizePriceEntry({ingredientId,sellerId:sellerIds.has(sellerId)?sellerId:'other',sellerName:sellerIds.has(sellerId)?null:sellerId,branch:area,packAmount:quantity.amount,packUnit:quantity.unit,pricePiasters:piasters,deliveryPiasters:null,minOrderPiasters:null,provenance:{method:'manual',enteredAt:date,evidenceRef:evidence==='receipt'?'user_redacted_receipt':'user_redacted_catalog'}});
  if(!normalized.ok){errors.push(err('invalid_observation',index));continue}
  rows.push(Object.freeze({ingredientId,sellerId,area,observedOn:date,packAmount:quantity.amount,packUnit:quantity.unit,pricePiasters:piasters,evidenceType:evidence,sourceType:'user_entered_observation',stock:null,deliveryPiasters:null,minimumPiasters:null,freshness:assessPrice(normalized.entry,{asOf,staleAfterDays}).status}));
 }
 // Atomic: no silently dropped rows, no raw content in errors.
 return {ok:errors.length===0,rows:errors.length?[]:rows,errors};
}
export function estimateReceiptBasket(rows,rawNeeds,{area,asOf,staleAfterDays=7}={}){
 if(!RECEIPT_AREAS.includes(area)||!isDate(asOf)||!validAge(staleAfterDays)||!Array.isArray(rows)||rows.length>500||!Array.isArray(rawNeeds)||!rawNeeds.length||rawNeeds.length>82)throw TypeError('invalid_basket');
 const needs=new Map();for(const n of rawNeeds){if(!n||typeof n.ingredientId!=='string'||!/^[a-z][a-z0-9_-]{0,39}$/.test(n.ingredientId)||!['g','ml','unit'].includes(n.unit)||!Number.isSafeInteger(n.amount)||n.amount<1||n.amount>1000000)throw TypeError('invalid_need');const old=needs.get(n.ingredientId);if(old&&old.unit!==n.unit)throw TypeError('invalid_need_unit');const amount=(old?.amount??0)+n.amount;if(amount>1000000)throw TypeError('invalid_need_amount');needs.set(n.ingredientId,{ingredientId:n.ingredientId,unit:n.unit,amount})}
 const latest=new Map();for(const r of rows){if(!r||r.sourceType!=='user_entered_observation'||r.area!==area||!isDate(r.observedOn)||r.observedOn>asOf||!Number.isSafeInteger(r.packAmount)||r.packAmount<=0||r.packAmount>1000000||!Number.isSafeInteger(r.pricePiasters)||r.pricePiasters<1||r.pricePiasters>100000000||!sellerOK(r.sellerId)||!['g','ml','unit'].includes(r.packUnit)||!['receipt','catalog'].includes(r.evidenceType))continue;const key=[r.sellerId,r.ingredientId,r.packAmount,r.packUnit].join('|'),old=latest.get(key);if(!old||old.observedOn<r.observedOn)latest.set(key,r)}
 const eligible=[...latest.values()].filter(r=>(Date.parse(asOf)-Date.parse(r.observedOn))/86400000<=staleAfterDays),sellers=[...new Set(eligible.map(r=>r.sellerId))].sort(compare),ordered=[...needs.values()].sort((a,b)=>compare(a.ingredientId,b.ingredientId));
 const choose=(n,seller)=>eligible.filter(r=>r.ingredientId===n.ingredientId&&r.packUnit===n.unit&&(!seller||r.sellerId===seller)).map(r=>({...r,need:n.amount,packs:Math.ceil(n.amount/r.packAmount),costPiasters:Math.ceil(n.amount/r.packAmount)*r.pricePiasters})).sort((a,b)=>a.costPiasters-b.costPiasters||compare(b.observedOn,a.observedOn)||compare(a.sellerId,b.sellerId)||a.packAmount-b.packAmount)[0]??null;
 const candidate=seller=>{const selected=ordered.map(n=>choose(n,seller)),missing=ordered.filter((_,i)=>!selected[i]).map(n=>n.ingredientId),lines=selected.filter(Boolean);return {sellerId:seller??null,lines,missing,subtotalPiasters:missing.length?null:lines.reduce((n,r)=>n+r.costPiasters,0),deliveryPiasters:null,minimumPiasters:null,checkoutTotalPiasters:null,stockConfirmed:false,sourceType:'user_entered_observation',area}};
 const bySeller=sellers.map(candidate),splitReference=candidate(null),bestCompleteSingle=bySeller.filter(x=>!x.missing.length).sort((a,b)=>a.subtotalPiasters-b.subtotalPiasters||compare(a.sellerId,b.sellerId))[0]??null;
 return {bySeller,bestCompleteSingle,splitReference,checkoutAvailable:false,staleExcluded:latest.size-eligible.length};
}
