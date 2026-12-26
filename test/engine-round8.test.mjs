import test from 'node:test';
import assert from 'node:assert/strict';
import {formatEgp,solveMealBudget} from '../src/engine.mjs';
const day='2026-12-26',tomorrow='2026-12-27';
const ing=(id,unit='g',allergens=[])=>({id,unit,allergens});
const rec=(id,items,{servings=2,meals=['lunch'],equipment=['stove'],leftoverDays=0}={})=>({id,items:items.map(([ingredient,amount,unit='g'])=>({ingredient,amount,unit})),servings,meals,equipment,leftoverDays});
const offer=(ingredient,packAmount,pricePiasters,extra={})=>({ingredient,packAmount,pricePiasters,unit:'g',stockPacks:10,observedOn:day,validThrough:tomorrow,...extra});
const store=(id,offers,minimumPiasters=0,deliveryPiasters=0)=>({id,offers,minimumPiasters,deliveryPiasters});
const slot=(date=day,meal='lunch')=>({date,meal});
const input=(over={})=>({asOf:day,maxPriceAgeDays:3,people:2,budgetPiasters:100000,equipment:['stove','fridge'],allergies:[],dislikes:[],allowTwoStores:false,ingredients:[ing('rice')],recipes:[rec('rice_plate',[['rice',150]])],slots:[slot()],pantry:[],stores:[store('shop_a',[offer('rice',100,1234)],0,600)],...over});
const code=(fn,expected)=>assert.throws(fn,e=>e instanceof TypeError&&e.code===expected&&e.message===expected);

test('round8: default-ignorable characters never hide an allergy declaration',()=>{
 // Variation selectors, tag characters, the Arabic letter mark and the
 // Mongolian vowel separator carry no token meaning: a declaration wearing
 // them is the plain token, not a malformed or match-nothing declaration.
 for(const declared of ['milk\ufe0f','milk\u{e0100}','milk\u{e0069}\u{e006c}','\u061cmilk','milk\u180e']){
  const r=solveMealBudget(input({allergies:[declared],ingredients:[ing('rice','g',['milk'])]}));
  assert.equal(r.status,'no_feasible_menu',JSON.stringify(declared));
  assert.deepEqual(r.diagnostics.excludedRecipes,[{recipe:'rice_plate',reason:'allergen'}]);
 }
 // The catalog side normalizes the same way.
 const catalogSide=solveMealBudget(input({allergies:['milk'],ingredients:[ing('rice','g',['milk\ufe0f'])]}));
 assert.equal(catalogSide.status,'no_feasible_menu');
 // Two spellings of one token are still a duplicate declaration.
 code(()=>solveMealBudget(input({allergies:['milk','milk\ufe0f']})),'invalid_allergies');
 // Equipment spelled with an ignorable still satisfies the recipe need.
 const equipped=solveMealBudget(input({equipment:['stove\ufe0f','fridge']}));
 assert.equal(equipped.status,'within_budget');
});

test('round8: pantry cursor never resurrects an expired or exhausted lot',()=>{
 // Day 1 needs 80g: lot A (expires day 1, 100g) covers it, 20g remains and
 // expires. Day 2 needs 80g: only lot B (50g) is usable, so 30g is bought.
 // Reusing A's expired remainder would wrongly buy only 10g.
 const r=solveMealBudget(input({slots:[slot(),slot(tomorrow)],
  recipes:[rec('rice_plate',[['rice',80]])],
  pantry:[{ingredient:'rice',amount:50,unit:'g',expiresOn:tomorrow},
          {ingredient:'rice',amount:100,unit:'g',expiresOn:day}],
  stores:[store('shop_a',[offer('rice',100,100)])]}));
 assert.deepEqual(r.best.pantryUsed,[{ingredient:'rice',amount:130,unit:'g'}]);
 assert.deepEqual(r.best.shoppingNeeds,[{ingredient:'rice',amount:30,unit:'g'}]);
 // An exhausted lot hands over to the next lot inside the same slot.
 const handover=solveMealBudget(input({
  recipes:[rec('rice_plate',[['rice',80]])],
  pantry:[{ingredient:'rice',amount:30,unit:'g',expiresOn:day},
          {ingredient:'rice',amount:100,unit:'g',expiresOn:tomorrow}],
  stores:[store('shop_a',[offer('rice',100,100)])]}));
 assert.deepEqual(handover.best.pantryUsed,[{ingredient:'rice',amount:80,unit:'g'}]);
 assert.deepEqual(handover.best.shoppingNeeds,[]);
 assert.equal(handover.best.totalPiasters,0);
});

test('round8: split search finds the optimum a store minimum forces',()=>{
 // Hand-computed: shop_a is cheapest for both items but a split must use
 // both stores. rice@a+lentils@b=400, rice@b+lentils@a=200 (the optimum,
 // found only by moving rice to the store where it is not cheaper-first
 // on a tie), either single store: a=200, b=400.
 const r=solveMealBudget(input({allowTwoStores:true,
  ingredients:[ing('rice'),ing('lentils')],
  recipes:[rec('mixed_plate',[['rice',100],['lentils',100]])],
  stores:[store('shop_a',[offer('rice',100,100),offer('lentils',100,100)],100,0),
          store('shop_b',[offer('rice',100,100),offer('lentils',100,300)],0,0)]}));
 assert.equal(r.bestSplit.totalPiasters,200);
 assert.deepEqual(r.bestSplit.carts.map(c=>[c.store,c.lines.map(l=>l.ingredient)]),
  [['shop_a',['lentils']],['shop_b',['rice']]]);
 assert.equal(r.bestSingle.totalPiasters,200);
 assert.equal(r.diagnostics.searchComplete,true);
});

test('round8: equal-price split items land deterministically, order-invariant',()=>{
 const model=(flip)=>input({allowTwoStores:true,
  ingredients:flip?[ing('lentils'),ing('rice')]:[ing('rice'),ing('lentils')],
  recipes:[rec('mixed_plate',flip?[['lentils',100],['rice',100]]:[['rice',100],['lentils',100]])],
  stores:(flip
   ?[store('shop_b',[offer('lentils',100,100),offer('rice',100,100)]),
     store('shop_a',[offer('lentils',100,100),offer('rice',100,100)])]
   :[store('shop_a',[offer('rice',100,100),offer('lentils',100,100)]),
     store('shop_b',[offer('rice',100,100),offer('lentils',100,100)])])});
 const forward=solveMealBudget(model(false)),flipped=solveMealBudget(model(true));
 assert.equal(JSON.stringify(flipped),JSON.stringify(forward));
 // Every split totals 200; the published one is the first optimum in
 // cheaper-store-first order (earlier store wins a price tie; the all-in-
 // one-store leaf is not a split), with cart lines in ingredient order.
 assert.equal(forward.bestSplit.totalPiasters,200);
 assert.deepEqual(forward.bestSplit.carts.map(c=>[c.store,c.lines.map(l=>l.ingredient)]),
  [['shop_a',['lentils']],['shop_b',['rice']]]);
});

test('round8: extreme line costs stay exact safe integers end to end',()=>{
 // packs=stockPacks=100_000 at the 100_000_000 price cap: each line is
 // exactly 1e13 piasters, the largest the model can publish.
 const big=(id)=>offer(id,1000,100_000_000,{stockPacks:100_000});
 const r=solveMealBudget(input({budgetPiasters:100_000_000,
  ingredients:[ing('rice'),ing('lentils')],
  recipes:[rec('huge_plate',[['rice',100_000_000],['lentils',100_000_000]])],
  stores:[store('shop_a',[big('rice'),big('lentils')],0,0)]}));
 assert.equal(r.status,'over_budget');
 assert.equal(r.best.totalPiasters,20_000_000_000_000);
 assert.equal(r.minimumFeasiblePiasters,20_000_000_000_000);
 assert.equal(r.budgetGapPiasters,20_000_000_000_000-100_000_000);
 const cart=r.best.carts[0];
 assert.equal(cart.lines.reduce((a,l)=>a+l.costPiasters,0),cart.subtotalPiasters);
 for(const value of [r.best.totalPiasters,cart.subtotalPiasters,
   ...cart.lines.flatMap(l=>[l.costPiasters,l.bought,l.unused,l.packs])])
  assert.ok(Number.isSafeInteger(value),String(value));
 assert.equal(formatEgp(r.best.totalPiasters),'200000000000.00');
});

test('round8: published candidates stay mutation-isolated over shared pricing',()=>{
 const r=solveMealBudget(input({allowTwoStores:true,
  ingredients:[ing('rice'),ing('lentils')],
  recipes:[rec('plate_a',[['rice',100],['lentils',100]]),
           rec('plate_b',[['rice',200],['lentils',100]])],
  stores:[store('shop_a',[offer('rice',100,100),offer('lentils',100,300)],0,10),
          store('shop_b',[offer('rice',100,300),offer('lentils',100,100)],0,10)]}));
 assert.ok(r.best&&r.bestSingle&&r.bestSplit&&r.alternatives.length>=1);
 const singleLine=r.bestSingle.carts[0].lines[0].costPiasters;
 const alternativeTotal=r.alternatives[0].totalPiasters;
 r.bestSplit.carts[0].lines[0].costPiasters=-1;
 r.best.carts[0].lines[0].costPiasters=-1;
 r.best.plan[0].recipe='mutated';
 assert.equal(r.bestSingle.carts[0].lines[0].costPiasters,singleLine);
 assert.equal(r.alternatives[0].totalPiasters,alternativeTotal);
 assert.notEqual(r.alternatives[0].plan[0].recipe,'mutated');
});

test('round8: many-menu two-store search stays complete within a node budget',()=>{
 // 6 recipes over 3 slots = 216 menus, 5 stores, 40 ingredients with
 // similar prices everywhere: the shape that used to burn the split-node
 // cap. Cheaper-first incumbents plus the shared pricing matrix keep the
 // whole search provably complete far under the cap.
 const ids=Array.from({length:40},(_,i)=>'ing_'+String(i).padStart(2,'0'));
 const recipes=Array.from({length:6},(_,r)=>({id:'rec_'+r,servings:2,
  meals:['breakfast','lunch','dinner'],equipment:[],leftoverDays:0,
  items:Array.from({length:15},(_,k)=>({ingredient:ids[(r*3+k)%40],amount:50+k,unit:'g'}))}));
 const stores=Array.from({length:5},(_,s)=>store('shop_'+s,
  ids.map((id,i)=>offer(id,100,100+((i*37+s*91)%500),{stockPacks:1000})),0,100*s));
 const r=solveMealBudget(input({people:4,budgetPiasters:100_000_000,allowTwoStores:true,
  equipment:[],ingredients:ids.map(id=>ing(id)),recipes,
  slots:[slot(day,'breakfast'),slot(day,'lunch'),slot(day,'dinner')],stores}));
 assert.equal(r.diagnostics.evaluatedMenus,216);
 assert.equal(r.diagnostics.searchComplete,true);
 assert.ok(r.diagnostics.splitNodes<60_000,'splitNodes='+r.diagnostics.splitNodes);
 assert.equal(r.best.totalPiasters,
  Math.min(r.bestSingle.totalPiasters,r.bestSplit.totalPiasters));
});
