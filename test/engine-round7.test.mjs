import test from 'node:test';
import assert from 'node:assert/strict';
import {normalizeQuantity,egpToPiasters,solveMealBudget} from '../src/engine.mjs';
const day='2026-12-26',tomorrow='2026-12-27';
const ing=(id,unit='g',allergens=[])=>({id,unit,allergens});
const rec=(id,items,{servings=2,meals=['lunch'],equipment=['stove'],leftoverDays=0}={})=>({id,items:items.map(([ingredient,amount,unit='g'])=>({ingredient,amount,unit})),servings,meals,equipment,leftoverDays});
const offer=(ingredient,packAmount,pricePiasters,extra={})=>({ingredient,packAmount,pricePiasters,unit:'g',stockPacks:10,observedOn:day,validThrough:tomorrow,...extra});
const store=(id,offers,minimumPiasters=0,deliveryPiasters=0)=>({id,offers,minimumPiasters,deliveryPiasters});
const slot=(date=day,meal='lunch')=>({date,meal});
const input=(over={})=>({asOf:day,maxPriceAgeDays:3,people:2,budgetPiasters:100000,equipment:['stove','fridge'],allergies:[],dislikes:[],allowTwoStores:false,ingredients:[ing('rice')],recipes:[rec('rice_plate',[['rice',150]])],slots:[slot()],pantry:[],stores:[store('shop_a',[offer('rice',100,1234)],0,600)],...over});
const code=(fn,expected)=>assert.throws(fn,e=>e instanceof TypeError&&e.code===expected&&e.message===expected);

test('round7: allergy token separator/edge variants still exclude (no silent miss)',()=>{
 for(const declared of ['tree__nuts','tree_-nuts','tree.nuts',' tree nuts ','TREE--NUTS']){
  const r=solveMealBudget(input({allergies:[declared],ingredients:[ing('rice','g',['tree_nuts'])]}));
  assert.equal(r.status,'no_feasible_menu',JSON.stringify(declared));
  assert.deepEqual(r.diagnostics.excludedRecipes,[{recipe:'rice_plate',reason:'allergen'}]);
 }
 for(const declared of ['_milk','milk_','milk.','.milk','milk\u00ad','milk\u200b']){
  const r=solveMealBudget(input({allergies:[declared],ingredients:[ing('rice','g',['milk'])]}));
  assert.equal(r.status,'no_feasible_menu',JSON.stringify(declared));
 }
 // Arabic tashkeel/tatweel on a declared token means the plain token.
 const r=solveMealBudget(input({allergies:['حَلِيــب'],ingredients:[ing('rice','g',['حليب'])]}));
 assert.equal(r.status,'no_feasible_menu');
 assert.deepEqual(r.diagnostics.excludedRecipes,[{recipe:'rice_plate',reason:'allergen'}]);
});

test('round7: punctuation-compound tokens are malformed, never match-nothing declarations',()=>{
 code(()=>solveMealBudget(input({allergies:['milk/egg']})),'invalid_allergies');
 code(()=>solveMealBudget(input({allergies:['...']})),'invalid_allergies');
 code(()=>solveMealBudget(input({allergies:["cow's milk"]})),'invalid_allergies');
 code(()=>solveMealBudget(input({equipment:['stove!']})),'invalid_equipment');
 code(()=>solveMealBudget(input({ingredients:[ing('rice','g',['milk+egg'])]})),'invalid_ingredient_allergens');
 // Clean tokens in either language still solve.
 assert.equal(solveMealBudget(input({allergies:['حليب']})).status,'within_budget');
});

test('round7: dislike matches a hyphenated ingredient id in any separator spelling',()=>{
 const model=dislikes=>input({dislikes,ingredients:[ing('olive-oil','ml')],
  recipes:[rec('oil_plate',[['olive-oil',10,'ml']])],
  stores:[store('shop_a',[offer('olive-oil',100,100,{unit:'ml'})])]});
 for(const declared of ['olive-oil','olive_oil','olive oil','Olive-Oil']){
  const r=solveMealBudget(model([declared]));
  assert.equal(r.status,'no_feasible_menu',declared);
  assert.deepEqual(r.diagnostics.excludedRecipes,[{recipe:'oil_plate',reason:'dislike'}]);
 }
 assert.equal(solveMealBudget(model([])).status,'within_budget');
});

test('round7: exclusion reason is item-order independent (fixed priority)',()=>{
 const ingredients=[ing('cheese','g',['milk']),ing('unknown','g',null),ing('rice')];
 const items=[['cheese',1],['unknown',1],['rice',1]];
 const mk=(list,over={})=>input({allergies:['milk'],dislikes:['rice'],ingredients,
  recipes:[rec('mixed_plate',list,{equipment:['oven']})],...over});
 const forward=solveMealBudget(mk(items)),reversed=solveMealBudget(mk([...items].reverse()));
 assert.deepEqual(forward.diagnostics.excludedRecipes,[{recipe:'mixed_plate',reason:'allergen'}]);
 assert.equal(JSON.stringify(reversed),JSON.stringify(forward));
 // Without the known allergen, unknown metadata outranks dislike/equipment.
 const noCheese=solveMealBudget(mk([['rice',1],['unknown',1]]));
 assert.deepEqual(noCheese.diagnostics.excludedRecipes,[{recipe:'mixed_plate',reason:'unknown_allergen'}]);
 const dislikeOnly=solveMealBudget(mk([['rice',1]],{allergies:[]}));
 assert.deepEqual(dislikeOnly.diagnostics.excludedRecipes,[{recipe:'mixed_plate',reason:'dislike'}]);
});

test('round7: -0 store minimum/delivery publish as plain 0',()=>{
 const r=solveMealBudget(input({stores:[store('shop_a',[offer('rice',100,1234)],-0,-0)]}));
 assert.ok(Object.is(r.best.carts[0].minimumPiasters,0));
 assert.ok(Object.is(r.best.carts[0].deliveryPiasters,0));
 assert.ok(Object.is(r.best.totalPiasters,2468));
});

test('round7: a positive amount never silently rounds to zero money/quantity',()=>{
 code(()=>egpToPiasters(1e-9),'fractional_piaster');
 code(()=>egpToPiasters(4e-9),'fractional_piaster');
 code(()=>normalizeQuantity(5e-11,'kg'),'fractional_canonical_quantity');
 code(()=>normalizeQuantity(1e-9,'l'),'fractional_canonical_quantity');
 assert.equal(egpToPiasters(0),0);assert.equal(egpToPiasters(0.01),1);
 assert.deepEqual(normalizeQuantity(0,'kg'),{amount:0,unit:'g'});
 assert.deepEqual(normalizeQuantity(0.001,'kg'),{amount:1,unit:'g'});
});

test('round7: pantry lots stay expiry-ordered per ingredient after grouping',()=>{
 const r=solveMealBudget(input({slots:[slot(),slot(tomorrow)],
  ingredients:[ing('rice'),ing('oil','ml')],
  recipes:[rec('rice_oil',[['rice',150],['oil',10,'ml']])],
  pantry:[{ingredient:'rice',amount:100,unit:'g',expiresOn:tomorrow},
          {ingredient:'oil',amount:5,unit:'ml',expiresOn:tomorrow},
          {ingredient:'rice',amount:100,unit:'g',expiresOn:day}],
  stores:[store('shop_a',[offer('rice',100,100),offer('oil',100,100,{unit:'ml'})])]}));
 // Day 1 uses the day-expiring rice lot first; day 2 the tomorrow lot.
 assert.deepEqual(r.best.pantryUsed,[{ingredient:'oil',amount:5,unit:'ml'},{ingredient:'rice',amount:200,unit:'g'}]);
 assert.deepEqual(r.best.shoppingNeeds,[{ingredient:'oil',amount:15,unit:'ml'},{ingredient:'rice',amount:100,unit:'g'}]);
});

test('round7: two-store branch-and-bound proves the optimum instead of hitting the node cap',()=>{
 // 30 needed ingredients, store A always 1 piaster/pack cheaper than B:
 // the unpruned walk is 2^30 and would exhaust the 250k node cap, while
 // the bounded walk proves single=3000 / split=3001 (both carts non-empty).
 const ids=Array.from({length:30},(_,i)=>'ing_'+String(i).padStart(2,'0'));
 const half=ids.slice(0,15),rest=ids.slice(15);
 const r=solveMealBudget(input({people:1,allowTwoStores:true,
  ingredients:ids.map(id=>ing(id)),
  recipes:[rec('lunch_plate',half.map(id=>[id,1]),{servings:1,meals:['lunch'],equipment:[]}),
           rec('dinner_plate',rest.map(id=>[id,1]),{servings:1,meals:['dinner'],equipment:[]})],
  slots:[slot(day,'lunch'),slot(day,'dinner')],
  stores:[store('shop_a',ids.map(id=>offer(id,1,100))),store('shop_b',ids.map(id=>offer(id,1,101)))]}));
 assert.equal(r.status,'within_budget');
 assert.equal(r.diagnostics.searchComplete,true);
 assert.equal(r.minimumFeasiblePiasters,3000);
 assert.equal(r.bestSingle.totalPiasters,3000);
 assert.equal(r.bestSplit.totalPiasters,3001);
 assert.equal(r.bestSplit.carts.length,2);
 assert.ok(r.bestSplit.carts.every(c=>c.lines.length>0));
 assert.ok(r.diagnostics.splitNodes<5000,'splitNodes='+r.diagnostics.splitNodes);
});

test('round7: branch-and-bound keeps the true split optimum when B wins some items',()=>{
 // Hand-computed: A prices rice 100/lentils 300, B rice 300/lentils 100,
 // deliveries 10 each, minimums 0. Split rice@A + lentils@B = 220;
 // either single store = 410. Pruning must not lose the 220 split.
 const r=solveMealBudget(input({allowTwoStores:true,
  ingredients:[ing('rice'),ing('lentils')],
  recipes:[rec('mixed_plate',[['rice',100],['lentils',100]])],
  stores:[store('shop_a',[offer('rice',100,100),offer('lentils',100,300)],0,10),
          store('shop_b',[offer('rice',100,300),offer('lentils',100,100)],0,10)]}));
 assert.equal(r.bestSplit.totalPiasters,220);
 assert.equal(r.bestSingle.totalPiasters,410);
 assert.equal(r.best.totalPiasters,220);
 assert.deepEqual(r.best.carts.map(c=>[c.store,c.lines.map(l=>l.ingredient)]),
  [['shop_a',['rice']],['shop_b',['lentils']]]);
});
