import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createPriceMatchReview} from '../src/price-match-review.mjs';
const taxonomy=JSON.parse(readFileSync(new URL('../data/ingredient-taxonomy.json',import.meta.url)));
const catalog=JSON.parse(readFileSync(new URL('../data/recipes.json',import.meta.url)));
const row={ingredient:'rice',productName:'Egyptian Rice',seller:'Synthetic Seller',pack:'1 kg',priceEgp:33.99,sourceType:'fixture',sourceUrl:'https://example.invalid/synthetic',observedAt:'2026-12-27'};
const today='2026-12-27';
const make=(extra={})=>createPriceMatchReview({taxonomy,catalog,sourceAllowed:u=>u.hostname==='example.invalid',...extra});
const good={ingredientId:'rice',confidence:0.98,matchedBy:'ai',candidates:[{ingredientId:'rice',score:0.98}]};
test('deterministic exact matching uses preserved price and source, never calls provider',async()=>{
 const ing=taxonomy.ingredients.find(i=>i.id==='rice'); const r={...row,productName:ing.names.en};
 const x=await make({provider:{run(){throw Error('unexpected');}},quota:{reserve(){throw Error('unexpected');}}}).review(r,{today});
 assert.equal(x.status,'accepted'); assert.deepEqual(x.acceptedRow,r); assert.deepEqual(r,{...row,productName:ing.names.en});
});
test('invalid observation/source/pack/stale fails closed before provider',async()=>{
 for(const edit of [{priceEgp:0},{priceEgp:1.001},{sourceUrl:'http://example.invalid/'},{sourceUrl:'https://wrong.invalid'},{pack:'large'},{observedAt:'2026-02-30'},{observedAt:'2026-01-01'},{validFrom:'2026-12-30'}]){
  const r=await make({provider:{run(){throw Error('unexpected');}}}).review({...row,...edit},{today}); assert.equal(r.status,'hold');assert.equal(r.acceptedRow,null);
 }
});
test('ambiguous generic title and imitation do not spend quota',async()=>{
 for(const productName of ['lentils','Rice flavour']){
 const x=await make({quota:{reserve(){throw Error('unexpected');}}}).review({...row,productName,ingredient:'lentils'},{today}); assert.equal(x.status,'hold');assert.ok(['ambiguous_label','imitation'].includes(x.reason));
 }
});
test('no model without both provider and authoritative quota',async()=>{
 let called=0;const r=await make({provider:{run(){called++;}}}).review({...row,productName:'Egyptian Rice Brand X'},{today}); assert.equal(r.status,'hold');assert.equal(called,0);
});
test('valid AI result is review only, input contains no price or provenance',async()=>{
 let seen=0; const r=await make({quota:{reserve(g){assert.equal(g.maxNeurons,100);return {allowed:true,reservationId:'synthetic-reservation'};}},provider:{run(req){seen++;const input=JSON.stringify(req);for(const x of [row.seller,row.sourceUrl,'33.99','observedAt','allergens'])assert.ok(!input.includes(x));return good;}}}).review({...row,productName:'Egyptian Rice Brand X'},{today});
 assert.equal(seen,1);assert.equal(r.status,'review_required');assert.equal(r.acceptedRow,null);assert.equal(r.suggestedIngredient,'rice');assert.equal(r.observedRow.priceEgp,33.99);
});
test('denied or failed quota and malformed or invented AI do not accept prices',async()=>{
 for(const g of [null,{allowed:false}, {allowed:true,reservationId:'synthetic-reservation'}]){
  let called=0;const x=await make({quota:{reserve:()=>g},provider:{run(){called++;return {...good,ingredientId:'invented'};}}}).review({...row,productName:'Egyptian Rice Brand X'},{today});
  assert.equal(x.status,'hold');assert.equal(x.acceptedRow,null);assert.equal(called,g?.allowed?1:0);
 }
});
