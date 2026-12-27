// Price ingestion boundary. An AI suggestion is never an accepted price row.
// The caller provides the exact observed row, canonical recipe/taxonomy data,
// and (optionally) the authoritative shared account quota + provider adapter.
import {buildTaxonomyIndex, normalizeLabel, resolveIngredientLabel} from './ingredient-taxonomy.mjs';
import {parsePackSize, catalogFreshness} from './price-catalog.mjs';
import {deterministicMatchProduct, buildAiRequest, validateAiResult} from './ai-layer.mjs';

const text = (v, max) => typeof v === 'string' && v.trim().length > 0 && v.length <= max && !/[\x00-\x1f]/.test(v);
const date = v => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && Number.isFinite(Date.parse(v)) && new Date(v).toISOString().slice(0,10) === v;
const exactCents = v => typeof v === 'number' && Number.isFinite(v) && v > 0 && v <= 1e6 && Math.abs(v*100-Math.round(v*100)) < 1e-6;
const hasPhrase = (str, phrase) => (' '+str+' ').includes(' '+phrase+' ');
const blockedForm = (title, ing) => ['ar','en'].some(l => (ing.match?.exclude?.[l] ?? []).some(x => hasPhrase(title,normalizeLabel(x))));
const blockedImitation = title => ['flavour','flavor','flavoured','flavored','imitation','نكهه','بديل','بطعم'].some(x => hasPhrase(title,x));

export function createPriceMatchReview({taxonomy, catalog, sourceAllowed, quota, provider} = {}) {
  if (typeof sourceAllowed !== 'function') throw new TypeError('source_policy_required');
  const index = buildTaxonomyIndex(taxonomy);
  const actual = new Map((catalog?.ingredients ?? []).map(x => [x.id,x]));
  const ingredients = [...index.byId.values()].filter(x => actual.has(x.id));
  const canon = ingredients.map(x => ({id:x.id,ar:x.names.ar,en:x.names.en,
    aliases:[...(x.aliases?.ar??[]),...(x.aliases?.en??[])].slice(0,10)}));
  const view = (row,status,reason,extra={}) => ({status,reason,acceptedRow:null,observedRow:structuredClone(row),...extra});
  async function review(row,{today}={}) {
    const hold=(reason,extra)=>view(row,'hold',reason,extra);
    if (!row || typeof row!=='object' || Array.isArray(row) || !text(row.productName,200) ||
        !text(row.seller,120) || !text(row.pack,120) || !text(row.sourceType,120) ||
        !exactCents(row.priceEgp) || !date(row.observedAt) || !date(today) ||
        (row.validFrom!=null&&!date(row.validFrom)) || (row.validTo!=null&&!date(row.validTo))) return hold('invalid_observation');
    let url;
    try {url=new URL(row.sourceUrl);} catch {return hold('invalid_source');}
    if (url.protocol!=='https:' || url.username || url.password || !sourceAllowed(url, row.seller,row.sourceType)) return hold('unapproved_source');
    const freshness=catalogFreshness(row,today);
    if(freshness.freshness!=='fresh') return hold('not_fresh');
    const pack=parsePackSize(row.pack);
    if(!pack || pack.approximate || pack.sizeQualified) return hold('unproven_pack');
    const title=normalizeLabel(row.productName);
    if (blockedImitation(title)) return hold('imitation');
    const allowed=ingredients.filter(x=>x.unitFamily===pack.dimension && !blockedForm(title,x));
    const allowedIds=new Set(allowed.map(x=>x.id));
    const raw=resolveIngredientLabel(index,row.ingredient);
    // An exact title/name/alias is high confidence only with a matching
    // recorded source label, known unit family, and zero ambiguity.
    // Token matching may propose an alias, not establish physical form.
    const stripped=normalizeLabel(row.productName.replace(new RegExp('(?:[\\s·–—-]+)?'+row.pack.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')+'$','i'),''));
    const named=resolveIngredientLabel(index,stripped);
    if(named.status==='resolved' && raw.status==='resolved' && named.id===raw.id && allowedIds.has(named.id)){
      return view(row,'accepted','deterministic_exact',{acceptedRow:{...structuredClone(row),ingredient:named.id}});
    }
    // Generic label or conflicting independent evidence cannot be repaired by
    // a confident AI answer, and unknown units never cross dimensions.
    if(named.status==='ambiguous'||raw.status==='ambiguous') return hold('ambiguous_label');
    if(named.status==='resolved' && raw.status==='resolved' && named.id!==raw.id) return hold('conflicting_identity');
    const candidates=canon.filter(x=>allowedIds.has(x.id));
    if(!candidates.length) return hold('no_compatible_ingredient');
    const deterministic=deterministicMatchProduct({productName:row.productName,canonicalIngredients:candidates});
    // No arbitrary provider choice, no local counter masquerading as the
    // account-wide guard. This callback must be an atomic shared reservation
    // across every AI endpoint/app; absent/failed reserve means no model call.
    if (typeof quota?.reserve!=='function'||typeof provider?.run!=='function') return hold('provider_or_quota_unavailable',{candidates:deterministic.candidates});
    // Limit input and fixed max model budget: no price, seller, URL, date,
    // user identity, allergy, or full grocery row crosses this boundary.
    const shortlist=deterministic.candidates.map(c=>candidates.find(x=>x.id===c.ingredientId)).filter(Boolean).slice(0,5);
    if(!shortlist.length) return hold('no_shortlist');
    const request=buildAiRequest('match_product',{productName:row.productName,canonicalIngredients:shortlist});
    let grant;
    try {grant=await quota.reserve({scope:'kaffini',task:'price_match_review',maxNeurons:100,day:today});} catch {return hold('quota_unavailable');}
    if (!grant || grant.allowed!==true || !text(grant.reservationId,128)) return hold('quota_unavailable');
    let result;
    try {result=await provider.run(request,{reservationId:grant.reservationId});} catch {return hold('provider_unavailable');}
    // Reservations are conservatively consumed, including timeout/failure.
    // No refund/retry can re-spend the same daily bound.
    const verdict=validateAiResult('match_product',result,{canonicalIds:shortlist.map(x=>x.id)});
    if (!verdict.valid || !result.ingredientId || result.confidence<0.92 ||
      (result.candidates[1] && result.confidence-result.candidates[1].score<0.08)) return hold('invalid_or_ambiguous_ai');
    return view(row,'review_required','ai_suggestion',{suggestedIngredient:result.ingredientId,candidates:result.candidates});
  }
  return Object.freeze({review});
}
