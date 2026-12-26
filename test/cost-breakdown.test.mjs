import test from 'node:test';
import assert from 'node:assert/strict';
import {costBreakdown, costBreakdownDetail} from '../src/cost-breakdown.mjs';

test('exact splits are flagged exact',()=>{
  const b=costBreakdown({totalPiasters:15800,people:2,meals:4});
  assert.deepEqual(b.perPerson,{piasters:7900,exact:true,remainderPiasters:0,roundedTotalPiasters:15800,roundingDeltaPiasters:0});
  assert.deepEqual(b.perMeal,{piasters:3950,exact:true,remainderPiasters:0,roundedTotalPiasters:15800,roundingDeltaPiasters:0});
  assert.deepEqual(b.perPersonMeal,{piasters:1975,exact:true,remainderPiasters:0,roundedTotalPiasters:15800,roundingDeltaPiasters:0});
});

test('non-divisible splits round and are flagged approximate',()=>{
  const b=costBreakdown({totalPiasters:10000,people:3,meals:3});
  assert.deepEqual(b.perPerson,{piasters:3333,exact:false,remainderPiasters:1,roundedTotalPiasters:9999,roundingDeltaPiasters:-1});
  assert.deepEqual(b.perPersonMeal,{piasters:1111,exact:false,remainderPiasters:1,roundedTotalPiasters:9999,roundingDeltaPiasters:-1});
});

test('zero total (pantry-covered) splits to exact zeros, never negative',()=>{
  const b=costBreakdown({totalPiasters:0,people:2,meals:4});
  assert.deepEqual(b.perPerson,{piasters:0,exact:true,remainderPiasters:0,roundedTotalPiasters:0,roundingDeltaPiasters:0});
});

test('invalid inputs return null instead of invented numbers',()=>{
  assert.equal(costBreakdown({totalPiasters:null,people:2,meals:4}),null);
  assert.equal(costBreakdown({totalPiasters:100,people:0,meals:4}),null);
  assert.equal(costBreakdown({totalPiasters:100,people:2,meals:0}),null);
  assert.equal(costBreakdown({totalPiasters:-5,people:2,meals:4}),null);
  assert.equal(costBreakdown({totalPiasters:10.5,people:2,meals:4}),null);
  assert.equal(costBreakdown({totalPiasters:NaN,people:2,meals:4}),null);
  assert.equal(costBreakdown({totalPiasters:100,people:2.5,meals:4}),null);
  // Unsafe magnitudes would make the exact/approximate flag meaningless.
  assert.equal(costBreakdown({totalPiasters:Number.MAX_SAFE_INTEGER+1,people:2,meals:4}),null);
  assert.equal(costBreakdown({totalPiasters:100,people:Number.MAX_SAFE_INTEGER,meals:2}),null);
  assert.equal(costBreakdown(),null);
});

test('rounding drift is signed: half piasters round up and over-collect',()=>{
  // 10001/2 = 5000.5 -> 5001 each, so charging both shares collects 10002.
  const b=costBreakdown({totalPiasters:10001,people:2,meals:1});
  assert.deepEqual(b.perPerson,{piasters:5001,exact:false,remainderPiasters:1,
    roundedTotalPiasters:10002,roundingDeltaPiasters:1});
  assert.deepEqual(b.perMeal,{piasters:10001,exact:true,remainderPiasters:0,
    roundedTotalPiasters:10001,roundingDeltaPiasters:0});
});

test('shares allocate exactly: at most one piaster apart, sum is the total',()=>{
  const b=costBreakdownDetail({totalPiasters:10000,people:3,meals:3,days:3});
  assert.deepEqual(b.shares.perPerson,
    {basePiasters:3333,remainderShares:1,sharesPiasters:[3334,3333,3333]});
  assert.deepEqual(b.shares.perDay.sharesPiasters,[3334,3333,3333]);
  for(const alloc of Object.values(b.shares)){
    assert.equal(alloc.sharesPiasters.reduce((a,x)=>a+x,0),10000);
    assert.ok(Math.max(...alloc.sharesPiasters)
      -Math.min(...alloc.sharesPiasters)<=1);
  }
  // A total smaller than the share count: early shares get the piasters.
  const tiny=costBreakdownDetail({totalPiasters:2,people:4,meals:1});
  assert.deepEqual(tiny.shares.perPerson.sharesPiasters,[1,1,0,0]);
  // Zero total allocates exact zeros.
  const zero=costBreakdownDetail({totalPiasters:0,people:2,meals:2});
  assert.deepEqual(zero.shares.perPersonMeal.sharesPiasters,[0,0,0,0]);
});

test('share lists are capped, but rounded splits work at any magnitude',()=>{
  const b=costBreakdownDetail({totalPiasters:10000,people:10001,meals:1});
  assert.equal(b.shares.perPerson,null);
  assert.equal(b.shares.perPersonMeal,null);
  assert.deepEqual(b.shares.perMeal.sharesPiasters,[10000]);
  assert.equal(b.perPerson.piasters,1);
  assert.equal(b.perPerson.exact,false);
});

test('days add per-day and per-person-per-day; absent days stay null',()=>{
  const b=costBreakdownDetail({totalPiasters:15800,people:2,meals:4,days:2});
  assert.equal(b.syntheticOnly,true);
  assert.equal(b.fictionalPrices,true);
  assert.equal(b.days,2);
  assert.deepEqual(b.perDay,{piasters:7900,exact:true,remainderPiasters:0,
    roundedTotalPiasters:15800,roundingDeltaPiasters:0});
  assert.equal(b.perPersonPerDay.piasters,3950);
  assert.equal(b.perPersonPerDay.exact,true);
  const noDays=costBreakdownDetail({totalPiasters:15800,people:2,meals:4});
  assert.equal(noDays.days,null);
  assert.equal(noDays.perDay,null);
  assert.equal(noDays.perPersonPerDay,null);
  assert.equal(noDays.shares.perDay,null);
  assert.equal(noDays.labels.perDay,null);
  // Invalid day counts are rejected, never clamped or invented.
  for(const days of [0,-1,367,1.5,'2',NaN]){
    assert.equal(costBreakdown({totalPiasters:100,people:1,meals:1,days}),null,
      String(days));
  }
});

test('labels name the fictional total in Arabic and English, approx when due',()=>{
  const exact=costBreakdownDetail({totalPiasters:15800,people:2,meals:4,days:2});
  assert.match(exact.labels.disclaimer.ar,/افتراضية/);
  assert.match(exact.labels.disclaimer.en,/fictional/i);
  assert.equal(exact.labels.perPerson.en,
    'Fictional total 158.00 EGP: 79.00 EGP per person (2 people)');
  assert.equal(exact.labels.summary.en,
    'Fictional total 158.00 EGP: 79.00 EGP per person, 39.50 EGP per meal, '
    +'79.00 EGP/day over 2 days.');
  assert.match(exact.labels.perDay.ar,/الإجمالي الافتراضي 158\.00 ج\.م: 79\.00 ج\.م في اليوم على يومين؛ للفرد في اليوم 39\.50 ج\.م/);
  const approx=costBreakdownDetail({totalPiasters:10000,people:3,meals:3});
  assert.match(approx.labels.perPerson.en,/approx\. 33\.33 EGP per person/);
  assert.match(approx.labels.perPerson.ar,/تقريبًا 33\.33 ج\.م للفرد/);
  assert.match(approx.labels.perPersonMeal.en,/approx\. 11\.11 EGP per person per meal/);
  for(const label of Object.values(approx.labels)){
    if(label===null)continue;
    assert.match(label.ar,/افتراضي/);
    assert.match(label.en,/fictional/i);
  }
  // Singular forms.
  const one=costBreakdownDetail({totalPiasters:500,people:1,meals:1,days:1});
  assert.match(one.labels.perPerson.en,/\(1 person\)/);
  assert.match(one.labels.perMeal.en,/\(1 meal\)/);
  assert.match(one.labels.perDay.en,/over 1 day;/);
  assert.match(one.labels.perDay.ar,/على يوم واحد/);
});

test('non-object input returns null; results are fresh each call',()=>{
  assert.equal(costBreakdown(null),null);
  assert.equal(costBreakdown('x'),null);
  assert.equal(costBreakdown([]),null);
  const a=costBreakdownDetail({totalPiasters:10000,people:3,meals:3});
  a.shares.perPerson.sharesPiasters[0]=-1;
  a.perPerson.piasters=-1;
  const b=costBreakdownDetail({totalPiasters:10000,people:3,meals:3});
  assert.equal(b.shares.perPerson.sharesPiasters[0],3334);
  assert.equal(b.perPerson.piasters,3333);
  assert.deepEqual(b,costBreakdownDetail({totalPiasters:10000,people:3,meals:3}));
  assert.equal(costBreakdownDetail(null),null);
});

test('costBreakdown keeps its split-only shape for iterating consumers',()=>{
  // scripts/dom-snapshot.mjs iterates Object.entries(breakdown) and reads
  // split.piasters/split.exact from every value; that must stay safe.
  const plain=costBreakdown({totalPiasters:15800,people:2,meals:4});
  assert.deepEqual(Object.keys(plain),['perPerson','perMeal','perPersonMeal']);
  const withDays=costBreakdown({totalPiasters:15800,people:2,meals:4,days:2});
  assert.deepEqual(Object.keys(withDays),
    ['perPerson','perMeal','perPersonMeal','perDay','perPersonPerDay']);
  for(const split of Object.values(withDays)){
    assert.ok(Number.isSafeInteger(split.piasters));
    assert.equal(typeof split.exact,'boolean');
  }
  // Both entry points agree on the splits themselves.
  const detail=costBreakdownDetail({totalPiasters:15800,people:2,meals:4,days:2});
  assert.deepEqual(withDays.perPerson,detail.perPerson);
  assert.deepEqual(withDays.perDay,detail.perDay);
});
