import test from 'node:test';
import assert from 'node:assert/strict';
import {estimateSourceAverage,reviewPrivatePriceRows} from '../src/source-average.mjs';
// All fixtures below are invented synthetic rows, not real retailer prices or offers.
const q={ingredientId:'potato',comparisonKey:'potato:fresh:ordinary',area:'cairo',category:'retail-online',unit:'g',asOf:'2026-12-27'};
const mk=(i,over={})=>({observationId:'fictional-obs-'+i,sellerGroupId:'fixture-seller-'+i,sellerName:'Synthetic store '+i,ingredientId:q.ingredientId,comparisonKey:q.comparisonKey,area:q.area,category:q.category,currency:'EGP',sourceType:'reviewed_retail_observation',sourceRef:'synthetic test only',sourceUrl:'https://example.test/'+i,packAmount:1,packUnit:'kg',pricePiasters:1000+i*100,observedOn:'2026-12-27',authorized:true,reviewStatus:'reviewed_comparable',...over});
test('ten independent synthetic sellers: arithmetic mean, range, normalized packs and explicit whole-pack estimate',()=>{
 const a=Array.from({length:10},(_,i)=>mk(i+1,i%2?{packAmount:500,packUnit:'g',pricePiasters:(1000+(i+1)*100)/2}:{}));
 const r=estimateSourceAverage(a,{...q,needAmount:1300,assumedPackAmount:500});
 assert.equal(r.status,'estimated');assert.equal(r.sellerCount,10);
 assert.equal(r.meanEgpPerUnit,15.5);assert.equal(r.minEgpPerUnit,11);assert.equal(r.maxEgpPerUnit,20);
 assert.equal(r.displayUnit,'kg');assert.equal(r.oldestAgeDays,0);
 assert.deepEqual(r.wholePackEstimate,{basis:'explicit_assumed_pack_not_seller_offer',needAmount:1300,baseUnit:'g',assumedPackAmount:500,packs:3,purchaseAmount:1500,estimatedPiasters:2325,estimatedEgp:23.25,deliveryPiasters:null,stockConfirmed:false,checkoutAvailable:false});
 assert.equal(r.checkoutTotalPiasters,null);assert.equal(r.stockConfirmed,false);assert.equal(r.sourceRows.length,10);
});
test('same independent seller group including aliases counts once; freshest replaces old, no overweight',()=>{
 const a=[mk(1,{observedOn:'2026-12-25',pricePiasters:999}),mk(1,{observationId:'same-newer',observedOn:'2026-12-26',pricePiasters:1500}),mk(1,{observationId:'same-listed-on-marketplace',sellerName:'Same seller via marketplace',observedOn:'2026-12-26',packAmount:500,packUnit:'g',pricePiasters:750}),mk(2,{pricePiasters:2000}),mk(3,{pricePiasters:2500})];
 const r=estimateSourceAverage(a,q);assert.equal(r.sellerCount,3);assert.equal(r.meanEgpPerUnit,20);assert.equal(r.oldestAgeDays,1);
 assert.equal(r.exclusions.superseded_seller_observation,1);assert.equal(r.exclusions.duplicate_seller_observation,1);
 assert.deepEqual(r,estimateSourceAverage([...a].reverse(),q));
});
test('conflicting same-day rates from one seller excluded, no artificial cheapest or one-vote weighting',()=>{
 const r=estimateSourceAverage([mk(1),mk(1,{observationId:'conflict',pricePiasters:3000}),mk(2),mk(3)],q);
 assert.equal(r.exclusions.same_day_seller_conflict,2);assert.equal(r.sellerCount,2);assert.equal(r.status,'insufficient_coverage');assert.equal(r.estimatePiastersPerUnit,null);assert.equal(r.sampleMeanPiastersPerUnit,1250);
});
test('forms, regions, promotion categories, unsupported dimensions and unreviewed references never mixed',()=>{
 const r=estimateSourceAverage([mk(1),mk(2,{comparisonKey:'potato:frozen:fries'}),mk(3,{area:'giza'}),mk(4,{category:'retail-promo',validFrom:'2026-12-20',validTo:'2026-12-29'}),mk(5,{packUnit:'piece'}),mk(6,{sourceType:'market_aggregate_reference'}),mk(7,{reviewStatus:'unverified'}),mk(8,{authorized:false}),mk(9,{currency:'USD'}),mk(10,{area:undefined})],q);
 assert.equal(r.sellerCount,1);assert.equal(r.status,'insufficient_coverage');assert.equal(r.estimatePiastersPerUnit,null);
 assert.equal(r.exclusions.different_ingredient_or_form,1);assert.equal(r.exclusions.different_or_unknown_area,1);assert.equal(r.exclusions.different_price_category,1);assert.equal(r.exclusions.different_or_invalid_unit,1);assert.equal(r.exclusions.non_retail_reference,1);assert.equal(r.exclusions.unreviewed_or_unauthorized,2);assert.equal(r.exclusions.invalid_observation,2);
});
test('freshness, future, promo validity and malformed evidence fail closed',()=>{
 const r=estimateSourceAverage([mk(1),mk(2,{observedOn:'2026-12-19'}),mk(3,{observedOn:'2026-12-28'}),mk(4,{validTo:'2026-12-26'}),mk(5,{validFrom:'2026-12-28'}),mk(6,{sourceUrl:'https://user:pass@example.test/x'}),mk(7,{packAmount:0}),mk(8,{observedOn:'2026-02-30'})],q);
 assert.equal(r.sellerCount,1);assert.equal(r.exclusions.stale_observation,1);assert.equal(r.exclusions.future_observation,1);assert.equal(r.exclusions.expired_observation,1);assert.equal(r.exclusions.not_yet_valid,1);assert.equal(r.exclusions.invalid_online_evidence,1);assert.equal(r.exclusions.different_or_invalid_unit,1);assert.equal(r.exclusions.invalid_observation,1);
 const promo=estimateSourceAverage([mk(1,{category:'retail-promo'})],{...q,category:'retail-promo'});assert.equal(promo.exclusions.promotion_window_missing,1);assert.equal(promo.status,'no_coverage');
});
test('litres and pieces stay separate, legitimate conversions normalize and round only the result',()=>{
 const liquid={...q,ingredientId:'milk',comparisonKey:'milk:whole:liquid',unit:'ml'};
 const a=[mk(1,{ingredientId:liquid.ingredientId,comparisonKey:liquid.comparisonKey,packAmount:0.5,packUnit:'L',pricePiasters:2000}),mk(2,{ingredientId:liquid.ingredientId,comparisonKey:liquid.comparisonKey,packAmount:1000,packUnit:'ml',pricePiasters:4100}),mk(3,{ingredientId:liquid.ingredientId,comparisonKey:liquid.comparisonKey,packAmount:1,packUnit:'l',pricePiasters:4200})];
 const r=estimateSourceAverage(a,liquid);assert.equal(r.meanEgpPerUnit,41);assert.equal(r.displayUnit,'L');
 const egg={...q,ingredientId:'egg',comparisonKey:'egg:medium:piece',unit:'unit'};
 const e=estimateSourceAverage([mk(1,{ingredientId:'egg',comparisonKey:egg.comparisonKey,packAmount:6,packUnit:'piece',pricePiasters:2401}),mk(2,{ingredientId:'egg',comparisonKey:egg.comparisonKey,packAmount:12,packUnit:'unit',pricePiasters:4802}),mk(3,{ingredientId:'egg',comparisonKey:egg.comparisonKey,packAmount:1,packUnit:'piece',pricePiasters:401})],{...egg,needAmount:13,assumedPackAmount:6});
 assert.equal(e.displayUnit,'piece');assert.equal(e.sellerCount,3);assert.equal(e.wholePackEstimate.purchaseAmount,18);assert.equal(e.wholePackEstimate.estimatedPiasters,7208);
});
test('insufficient coverage, no implied checkout or assumed pack; stale national references never admitted',()=>{
 const r=estimateSourceAverage([mk(1)],{...q,needAmount:1000,assumedPackAmount:1000});assert.equal(r.status,'insufficient_coverage');assert.equal(r.wholePackEstimate,null);assert.equal(r.deliveryPiasters,null);assert.equal(r.checkoutAvailable,false);
 const n=estimateSourceAverage([],q);assert.equal(n.status,'no_coverage');assert.equal(n.meanEgpPerUnit,null);
 const v=estimateSourceAverage([mk(1),mk(2),mk(3)],{...q,needAmount:1000});assert.equal(v.status,'estimated');assert.equal(v.wholePackEstimate,null);
 assert.throws(()=>estimateSourceAverage([], {...q,assumedPackAmount:500}),/invalid_pack_assumption/);
});
test('explicit unlocated Egyptian online sample cannot be presented as Cairo area',()=>{
 const a=[mk(1,{area:'egypt-online-unlocated'}),mk(2,{area:'egypt-online-unlocated'}),mk(3,{area:'cairo'})];
 assert.equal(estimateSourceAverage(a,q).sellerCount,1);
 const r=estimateSourceAverage(a,{...q,area:'egypt-online-unlocated'});assert.equal(r.sellerCount,2);assert.equal(r.scope,'egypt_online_area_unspecified_not_local');assert.equal(r.status,'insufficient_coverage');
});
test('private redacted CSV rows require explicit comparison confirmation; receipt/catalog stay separate',()=>{
 const row={ingredientId:'potato',sellerId:'amazon',area:'cairo',observedOn:'2026-12-27',packAmount:1000,packUnit:'g',pricePiasters:1200,evidenceType:'receipt',sourceType:'user_entered_observation',rawReceipt:'DO NOT COPY'};
 const a=[row,{...row,sellerId:'noon',pricePiasters:1400,evidenceType:'catalog'},{...row,sellerId:'local_1',pricePiasters:1600},{...row,sellerId:'local_2',pricePiasters:1800},{...row,sellerId:'fake_unknown'}];
 assert.deepEqual(reviewPrivatePriceRows(a),[]);
 assert.deepEqual(reviewPrivatePriceRows(a,{confirmed:true}),[]);
 const reviewed=reviewPrivatePriceRows(a,{confirmed:true,comparisonKeys:{potato:q.comparisonKey}});
 assert.equal(reviewed.length,4);assert.ok(!JSON.stringify(reviewed).includes('DO NOT COPY'));
 const r=estimateSourceAverage(reviewed,{...q,category:'private-receipt'});
 assert.equal(r.sellerCount,3);assert.equal(r.meanEgpPerUnit,15.33);assert.equal(r.exclusions.different_price_category,1);
 assert.equal(r.sourceRows[0].sourceUrl,null);
});
