import test from 'node:test';
import assert from 'node:assert/strict';
import {normalizeQuantity,egpToPiasters,formatEgp,solveMealBudget} from '../src/engine.mjs';

// Deterministic property/fuzz tests: seeded PRNG only, no Math.random, no clock,
// no network, no real prices (every amount below is fictional test data).
let seed=0x9e3779b9;
const rnd=()=>{seed^=seed<<13;seed^=seed>>>17;seed^=seed<<5;seed>>>=0;return seed/4294967296};
const ri=(a,b)=>a+Math.floor(rnd()*(b-a+1));
const pick=a=>a[Math.floor(rnd()*a.length)];
const shuffle=a=>{a=[...a];for(let i=a.length-1;i>0;i--){const j=Math.floor(rnd()*(i+1));[a[i],a[j]]=[a[j],a[i]]}return a};
const day='2026-12-26',tomorrow='2026-12-27';
const assertCode=(fn,code)=>assert.throws(fn,err=>err instanceof TypeError&&err.message===code&&err.code===code);
const assertStableCode=fn=>assert.throws(fn,err=>err instanceof TypeError&&err.code===err.message&&/^[a-z][a-z0-9_]*$/.test(err.code));

function randomInput(){
 const ingredients=['rice','lentils','milk'].slice(0,ri(2,3)).map(id=>({id,unit:id==='milk'?'ml':'g',allergens:id==='milk'?['milk']:[]}));
 const recipes=[];
 for(let i=0;i<ri(2,4);i++)recipes.push({
  id:'r'+i,
  items:shuffle(ingredients).slice(0,ri(1,ingredients.length)).map(g=>({ingredient:g.id,amount:ri(1,20)*50,unit:g.unit})),
  servings:ri(1,4),meals:pick([['lunch'],['lunch','dinner'],['dinner']]),
  equipment:pick([[],['stove'],['oven']]),leftoverDays:ri(0,1),
 });
 const stores=[];
 for(let i=0;i<ri(1,3);i++)stores.push({
  id:'shop_'+i,minimumPiasters:pick([0,0,500,2000]),deliveryPiasters:pick([0,300,700]),
  offers:ingredients.filter(()=>rnd()<0.85).map(g=>({
   ingredient:g.id,packAmount:pick([100,250,500]),unit:g.unit,pricePiasters:ri(1,30)*100,
   stockPacks:pick([0,1,2,5,10,null]),
   ...pick([{observedOn:day,validThrough:tomorrow},{observedOn:day,validThrough:tomorrow},
     {observedOn:'2026-12-20',validThrough:tomorrow},{observedOn:tomorrow,validThrough:tomorrow},
     {observedOn:'2026-12-20',validThrough:'2026-12-25'}]),
  })),
 });
 return {
  asOf:day,maxPriceAgeDays:3,people:ri(1,5),budgetPiasters:ri(0,200)*100,
  equipment:['stove','fridge'],allergies:rnd()<0.3?['milk']:[],dislikes:[],allowTwoStores:rnd()<0.5,
  ingredients,recipes,
  slots:[{date:day,meal:'lunch'},{date:tomorrow,meal:pick(['lunch','dinner'])}],
  pantry:ingredients.filter(()=>rnd()<0.5).map(g=>({ingredient:g.id,amount:ri(1,6)*50,unit:g.unit,expiresOn:pick(['2026-12-25',day,tomorrow])})),
  stores,
 };
}

test('property: result is invariant under input ordering (JSON-identical)',()=>{
 for(let t=0;t<250;t++){
  const input=randomInput();
  const expected=JSON.stringify(solveMealBudget(structuredClone(input)));
  const permuted=structuredClone(input);
  permuted.ingredients=shuffle(permuted.ingredients);permuted.recipes=shuffle(permuted.recipes);
  permuted.stores=shuffle(permuted.stores);permuted.slots=shuffle(permuted.slots);permuted.pantry=shuffle(permuted.pantry);
  for(const r of permuted.recipes){r.items=shuffle(r.items);r.meals=shuffle(r.meals)}
  for(const s of permuted.stores)s.offers=shuffle(s.offers);
  assert.equal(JSON.stringify(solveMealBudget(permuted)),expected,`permutation changed result at case ${t}`);
  assert.equal(JSON.stringify(solveMealBudget(structuredClone(input))),expected,`rerun changed result at case ${t}`);
 }
});

test('property: carts reconcile, cover needs exactly once, integer piasters throughout',()=>{
 for(let t=0;t<250;t++){
  const input=randomInput(),r=solveMealBudget(structuredClone(input));
  const candidates=[r.best,...r.alternatives].filter(Boolean);
  assert.ok(candidates.length<=3);
  assert.equal(new Set(candidates.map(c=>c.plan.map(x=>x.recipe).join(','))).size,candidates.length,'duplicate menu in alternatives');
  assert.deepEqual(candidates.map(c=>c.totalPiasters),candidates.map(c=>c.totalPiasters).sort((a,b)=>a-b),'alternatives not cheapest-first');
  if(r.diagnostics.searchComplete&&r.best)assert.equal(r.minimumFeasiblePiasters,r.best.totalPiasters);
  if(r.best&&r.bestSingle&&r.bestSplit)assert.equal(r.best.totalPiasters,Math.min(r.bestSingle.totalPiasters,r.bestSplit.totalPiasters));
  if(r.status==='within_budget'){assert.ok(r.best.totalPiasters<=input.budgetPiasters);assert.equal(r.budgetGapPiasters,0)}
  if(r.status==='over_budget')assert.equal(r.budgetGapPiasters,r.best.totalPiasters-input.budgetPiasters);
  for(const c of candidates){
   assert.equal(c.plan.length,input.slots.length,'plan must cover every requested slot');
   assert.ok(Number.isSafeInteger(c.totalPiasters)&&c.totalPiasters>=0);
   assert.equal(c.carts.reduce((a,x)=>a+x.totalPiasters,0),c.totalPiasters);
   // Every shopping need is bought exactly once across all carts: nothing missing, nothing doubled.
   assert.deepEqual(c.carts.flatMap(x=>x.lines.map(l=>l.ingredient)).sort(),c.shoppingNeeds.map(x=>x.ingredient).sort());
   for(const cart of c.carts){
    assert.ok(cart.subtotalPiasters>=cart.minimumPiasters,'store minimum violated');
    assert.equal(cart.totalPiasters,cart.subtotalPiasters+cart.deliveryPiasters);
    assert.equal(cart.subtotalPiasters,cart.lines.reduce((a,l)=>a+l.costPiasters,0));
    for(const l of cart.lines){
     for(const k of ['need','packs','packAmount','bought','unused','pricePiasters','costPiasters'])assert.ok(Number.isSafeInteger(l[k])&&l[k]>=0,`${k} not a non-negative integer`);
     assert.equal(l.bought,l.packs*l.packAmount);assert.equal(l.unused,l.bought-l.need);
     assert.ok(l.bought>=l.need&&(l.packs-1)*l.packAmount<l.need,'packs not the exact ceiling');
     assert.equal(l.costPiasters,l.packs*l.pricePiasters);
     assert.equal(l.need,c.shoppingNeeds.find(x=>x.ingredient===l.ingredient).amount);
    }
   }
   // Pantry used + shopping bought-need accounts for the gross cooked amount.
   const gross=new Map();
   for(const step of c.plan){
    const recipe=input.recipes.find(x=>x.id===step.recipe);
    assert.equal(step.servings,input.people);
    assert.equal(step.newServings+step.reusedServings,input.people);
    if(step.newServings>0)assert.equal(step.batches,Math.ceil(step.newServings/recipe.servings));
    for(const item of recipe.items)gross.set(item.ingredient,(gross.get(item.ingredient)||0)+item.amount*step.batches);
   }
   for(const [ingredient,amount] of gross){
    const used=c.pantryUsed.find(x=>x.ingredient===ingredient)?.amount||0;
    const need=c.shoppingNeeds.find(x=>x.ingredient===ingredient)?.amount||0;
    assert.equal(used+need,amount,`pantry+shopping != gross for ${ingredient}`);
   }
  }
 }
});

test('property: budget never changes the optimum; two stores never raise it',()=>{
 for(let t=0;t<150;t++){
  const input=randomInput();
  const broke=solveMealBudget({...structuredClone(input),budgetPiasters:0});
  const rich=solveMealBudget({...structuredClone(input),budgetPiasters:100_000_000});
  assert.deepEqual(broke.best,rich.best);assert.equal(broke.minimumFeasiblePiasters,rich.minimumFeasiblePiasters);
  const one=solveMealBudget({...structuredClone(input),allowTwoStores:false});
  const two=solveMealBudget({...structuredClone(input),allowTwoStores:true});
  if(one.best){assert.ok(two.best,'allowing two stores lost a feasible plan');assert.ok(two.best.totalPiasters<=one.best.totalPiasters)}
  assert.equal(one.bestSplit,null);
 }
});

// Independent brute-force oracle on a simplified slice (no pantry/leftovers,
// one batch per slot): enumerate every menu and every store assignment.
test('property: optimum matches a brute-force oracle on small models',()=>{
 for(let t=0;t<200;t++){
  const input=randomInput();
  input.people=2;input.pantry=[];input.budgetPiasters=100_000_000;
  for(const r of input.recipes){r.servings=2;r.leftoverDays=0;r.meals=['lunch']}
  input.slots=[{date:day,meal:'lunch'},{date:tomorrow,meal:'lunch'}];
  const eligible=input.recipes.filter(r=>
   r.equipment.every(e=>input.equipment.includes(e))&&
   !(input.allergies.includes('milk')&&r.items.some(i=>i.ingredient==='milk')));
  const usable=(store,ingredient)=>{
   const o=store.offers.find(x=>x.ingredient===ingredient);
   if(!o||o.stockPacks==null||o.stockPacks===0)return null;
   if(o.observedOn>day||o.validThrough<day)return null;
   if((Date.parse(day)-Date.parse(o.observedOn))/86_400_000>input.maxPriceAgeDays)return null;
   return o;
  };
  const cartTotal=(store,needs)=>{
   if(!needs.size)return null;
   let subtotal=0;
   for(const [ingredient,need] of needs){
    const o=usable(store,ingredient);if(!o)return null;
    const packs=Math.ceil(need/o.packAmount);if(packs>o.stockPacks)return null;
    subtotal+=packs*o.pricePiasters;
   }
   return subtotal<store.minimumPiasters?null:subtotal+store.deliveryPiasters;
  };
  let oracle=null;
  for(const a of eligible)for(const b of eligible){
   const needs=new Map();
   for(const r of [a,b])for(const i of r.items)needs.set(i.ingredient,(needs.get(i.ingredient)||0)+i.amount);
   const totals=[];
   for(const s of input.stores){const v=cartTotal(s,needs);if(v!==null)totals.push(v)}
   if(input.allowTwoStores)for(let x=0;x<input.stores.length;x++)for(let y=x+1;y<input.stores.length;y++){
    const keys=[...needs.keys()];
    for(let mask=1;mask<(1<<keys.length)-1;mask++){
     const left=new Map(),right=new Map();
     keys.forEach((k,i)=>(mask>>i&1?left:right).set(k,needs.get(k)));
     const l=cartTotal(input.stores[x],left),rgt=cartTotal(input.stores[y],right);
     if(l!==null&&rgt!==null)totals.push(l+rgt);
    }
   }
   if(totals.length)oracle=oracle===null?Math.min(...totals):Math.min(oracle,...totals);
  }
  const r=solveMealBudget(structuredClone(input));
  if(!eligible.length){assert.equal(r.status,'no_feasible_menu',`case ${t}`);continue}
  if(oracle===null){assert.equal(r.status,'no_priced_plan',`case ${t}`);assert.equal(r.best,null)}
  else{assert.equal(r.minimumFeasiblePiasters,oracle,`case ${t}`);assert.equal(r.best.totalPiasters,oracle,`case ${t}`)}
 }
});

test('fuzz: junk values in any field throw only stable machine-readable codes',()=>{
 const junk=[null,undefined,NaN,Infinity,-Infinity,-1,0,1.5,'x','',[],[null],{},true,10n,Symbol('x'),()=>1,new Date(0)];
 const base=randomInput();
 const paths=[['people'],['budgetPiasters'],['asOf'],['maxPriceAgeDays'],['allowTwoStores'],['allergies'],['dislikes'],['equipment'],
  ['ingredients'],['recipes'],['stores'],['slots'],['pantry'],
  ['ingredients',0,'id'],['ingredients',0,'unit'],['ingredients',0,'allergens'],
  ['recipes',0,'servings'],['recipes',0,'meals'],['recipes',0,'equipment'],['recipes',0,'leftoverDays'],['recipes',0,'items'],
  ['slots',0,'date'],['slots',0,'meal'],['stores',0,'minimumPiasters'],['stores',0,'deliveryPiasters'],['stores',0,'offers']];
 for(const path of paths)for(const value of junk){
  const input=structuredClone(base);let node=input;
  for(let i=0;i<path.length-1;i++)node=node[path[i]];
  node[path.at(-1)]=value;
  try{solveMealBudget(input)}catch(err){
   assert.ok(err instanceof TypeError&&err.code===err.message&&/^[a-z][a-z0-9_]*$/.test(err.code),
    `${path.join('.')}=${String(value)} threw ${err?.constructor?.name}: ${err?.message} (code=${err?.code})`);
  }
 }
 const nested=[
  (input,v)=>{input.recipes[0].items[0].amount=v},
  (input,v)=>{input.recipes[0].items[0].unit=v},
  (input,v)=>{input.recipes[0].items[0].ingredient=v},
  (input,v)=>{input.stores[0].offers=[{ingredient:input.ingredients[0].id,packAmount:100,unit:input.ingredients[0].unit,pricePiasters:v,stockPacks:5,observedOn:day,validThrough:tomorrow}]},
  (input,v)=>{input.stores[0].offers=[{ingredient:input.ingredients[0].id,packAmount:100,unit:input.ingredients[0].unit,pricePiasters:100,stockPacks:v,observedOn:day,validThrough:tomorrow}]},
  (input,v)=>{input.stores[0].offers=[{ingredient:input.ingredients[0].id,packAmount:100,unit:input.ingredients[0].unit,pricePiasters:100,stockPacks:5,observedOn:v,validThrough:tomorrow}]},
  (input,v)=>{input.pantry=[{ingredient:input.ingredients[0].id,amount:v,unit:input.ingredients[0].unit,expiresOn:day}]},
  (input,v)=>{input.pantry=[{ingredient:input.ingredients[0].id,amount:100,unit:input.ingredients[0].unit,expiresOn:v}]},
 ];
 for(const mutate of nested)for(const value of junk){
  const input=structuredClone(base);mutate(input,value);
  try{solveMealBudget(input)}catch(err){
   assert.ok(err instanceof TypeError&&err.code===err.message&&/^[a-z][a-z0-9_]*$/.test(err.code),
    `nested ${String(value)} threw ${err?.constructor?.name}: ${err?.message} (code=${err?.code})`);
  }
 }
});

test('regression: sparse arrays fail closed with stable codes, never fail open or crash raw',()=>{
 const base=()=>({
  asOf:day,people:2,budgetPiasters:10000,equipment:['stove','fridge'],allergies:[],dislikes:[],allowTwoStores:false,
  ingredients:[{id:'rice',unit:'g',allergens:[]}],
  recipes:[{id:'rice_plate',items:[{ingredient:'rice',amount:100,unit:'g'}],servings:2,meals:['lunch'],equipment:['stove'],leftoverDays:0}],
  slots:[{date:day,meal:'lunch'}],pantry:[],
  stores:[{id:'shop_a',minimumPiasters:0,deliveryPiasters:0,offers:[{ingredient:'rice',packAmount:100,unit:'g',pricePiasters:100,stockPacks:10,observedOn:day,validThrough:tomorrow}]}],
 });
 // A hole in slots used to slip past some/map and crash with a raw TypeError (no .code).
 let input=base();input.slots=[input.slots[0],,];assertCode(()=>solveMealBudget(input),'invalid_slots');
 input=base();input.slots=[,];assertCode(()=>solveMealBudget(input),'invalid_slots');
 // A hole in allergens used to read as "known, no allergens" even with an allergy set.
 input=base();input.allergies=['milk'];input.ingredients[0].allergens=[,];
 assertCode(()=>solveMealBudget(input),'invalid_ingredient_allergens');
 // Holes in both equipment lists used to match each other via a smuggled undefined.
 input=base();input.equipment=[,];input.recipes[0].equipment=[,];
 assertCode(()=>solveMealBudget(input),'invalid_equipment');
 input=base();input.allergies=[,];assertCode(()=>solveMealBudget(input),'invalid_allergies');
 input=base();input.dislikes=[,];assertCode(()=>solveMealBudget(input),'invalid_dislikes');
 input=base();input.recipes[0].meals=[,];assertCode(()=>solveMealBudget(input),'invalid_recipe_meals');
 input=base();input.recipes[0].equipment=[,];assertCode(()=>solveMealBudget(input),'invalid_recipe_equipment');
 // Every other user array already rejected holes; pin that down too.
 input=base();input.ingredients=[,];assertStableCode(()=>solveMealBudget(input));
 input=base();input.recipes=[,];assertStableCode(()=>solveMealBudget(input));
 input=base();input.stores=[,];assertStableCode(()=>solveMealBudget(input));
 input=base();input.pantry=[,];assertStableCode(()=>solveMealBudget(input));
 input=base();input.stores[0].offers=[,];assertStableCode(()=>solveMealBudget(input));
 input=base();input.recipes[0].items=[,];assertStableCode(()=>solveMealBudget(input));
});

test('regression: zero quantity is invalid_quantity; only a real unit clash is unit_mismatch',()=>{
 const base=()=>({
  asOf:day,people:2,budgetPiasters:10000,equipment:['stove'],allergies:[],allowTwoStores:false,
  ingredients:[{id:'rice',unit:'g',allergens:[]}],
  recipes:[{id:'rice_plate',items:[{ingredient:'rice',amount:100,unit:'g'}],servings:2,meals:['lunch'],equipment:['stove']}],
  slots:[{date:day,meal:'lunch'}],pantry:[],
  stores:[{id:'shop_a',minimumPiasters:0,deliveryPiasters:0,offers:[{ingredient:'rice',packAmount:100,unit:'g',pricePiasters:100,stockPacks:10,observedOn:day,validThrough:tomorrow}]}],
 });
 let input=base();input.recipes[0].items[0].amount=0;assertCode(()=>solveMealBudget(input),'invalid_quantity');
 input=base();input.pantry=[{ingredient:'rice',amount:0,unit:'g',expiresOn:day}];assertCode(()=>solveMealBudget(input),'invalid_quantity');
 input=base();input.stores[0].offers[0].packAmount=0;assertCode(()=>solveMealBudget(input),'invalid_quantity');
 input=base();input.recipes[0].items[0]={ingredient:'rice',amount:0,unit:'ml'};assertCode(()=>solveMealBudget(input),'unit_mismatch');
});

test('money/quantity conversions are exact integers, including large values and -0',()=>{
 // formatEgp against a BigInt oracle, sampled across the whole safe-integer range:
 // (p/100).toFixed(2) is off by a piaster for ~8% of large values.
 for(let t=0;t<2000;t++){
  const p=Math.floor(rnd()*Number.MAX_SAFE_INTEGER),b=BigInt(p);
  assert.equal(formatEgp(p),`${b/100n}.${String(b%100n).padStart(2,'0')}`);
 }
 for(const p of [0,1,9,10,99,100,101,100_000_000,Number.MAX_SAFE_INTEGER])
  assert.equal(formatEgp(p),`${BigInt(p)/100n}.${String(BigInt(p)%100n).padStart(2,'0')}`);
 assert.equal(formatEgp(-0),'0.00');
 // Round trips: piasters -> EGP number -> piasters, grams -> kg -> grams.
 for(let p=0;p<=100_000_000;p+=9973)assert.equal(egpToPiasters(p/100),p);
 for(let g=0;g<=1_000_000_000;g+=999_983)assert.deepEqual(normalizeQuantity(g/1000,'kg'),{amount:g,unit:'g'});
 for(let ml=0;ml<=1_000_000_000;ml+=999_983)assert.deepEqual(normalizeQuantity(ml/1000,'l'),{amount:ml,unit:'ml'});
 // One zero only: -0 must not leak into results (deepStrictEqual tells -0 from 0).
 assert.ok(Object.is(egpToPiasters(-0),0));
 assert.ok(Object.is(normalizeQuantity(-0,'g').amount,0));
 const input=randomInput();input.budgetPiasters=-0;
 assert.ok(Object.is(solveMealBudget(input).budgetPiasters,0));
});

test('published candidates are mutation-isolated from each other',()=>{
 const input=randomInput();input.allowTwoStores=true;input.budgetPiasters=100_000_000;
 // Force a priced plan with a single-store candidate sharing the best menu.
 input.allergies=[];input.pantry=[];
 for(const r of input.recipes){r.equipment=[];r.meals=['lunch','dinner']}
 input.stores=[{id:'shop_a',minimumPiasters:0,deliveryPiasters:0,offers:input.ingredients.map(g=>({ingredient:g.id,packAmount:500,unit:g.unit,pricePiasters:100,stockPacks:100,observedOn:day,validThrough:tomorrow}))}];
 const r=solveMealBudget(input);
 assert.ok(r.best&&r.bestSingle);
 const singleBefore=structuredClone(r.bestSingle),alternativesBefore=structuredClone(r.alternatives);
 r.best.plan[0].recipe='mutated';r.best.carts[0].lines[0].costPiasters=1;r.best.shoppingNeeds.length=0;
 assert.deepEqual(r.bestSingle,singleBefore);
 assert.deepEqual(r.alternatives,alternativesBefore);
});

test('input is never mutated: deep-frozen input solves identically',()=>{
 const deepFreeze=o=>{if(o&&typeof o==='object'){Object.values(o).forEach(deepFreeze);Object.freeze(o)}return o};
 for(let t=0;t<50;t++){
  const input=randomInput(),expected=solveMealBudget(structuredClone(input));
  const frozen=deepFreeze(structuredClone(input)),before=JSON.stringify(frozen);
  assert.deepEqual(solveMealBudget(frozen),expected);
  assert.equal(JSON.stringify(frozen),before);
 }
});
