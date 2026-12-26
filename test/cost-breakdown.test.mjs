import test from 'node:test';
import assert from 'node:assert/strict';
import {costBreakdown} from '../src/cost-breakdown.mjs';

test('exact splits are flagged exact',()=>{
  const b=costBreakdown({totalPiasters:15800,people:2,meals:4});
  assert.deepEqual(b.perPerson,{piasters:7900,exact:true});
  assert.deepEqual(b.perMeal,{piasters:3950,exact:true});
  assert.deepEqual(b.perPersonMeal,{piasters:1975,exact:true});
});

test('non-divisible splits round and are flagged approximate',()=>{
  const b=costBreakdown({totalPiasters:10000,people:3,meals:3});
  assert.deepEqual(b.perPerson,{piasters:3333,exact:false});
  assert.deepEqual(b.perPersonMeal,{piasters:1111,exact:false});
});

test('zero total (pantry-covered) splits to exact zeros, never negative',()=>{
  const b=costBreakdown({totalPiasters:0,people:2,meals:4});
  assert.deepEqual(b.perPerson,{piasters:0,exact:true});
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
