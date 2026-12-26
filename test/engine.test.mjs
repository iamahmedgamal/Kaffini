import test from 'node:test';
import assert from 'node:assert/strict';
import {normalizeQuantity,egpToPiasters,formatEgp,solveMealBudget} from '../src/engine.mjs';
import {demoInput} from '../src/fixtures.mjs';
const day='2026-12-26',tomorrow='2026-12-27';
const ing=(id,unit='g',allergens=[])=>({id,unit,allergens});
const rec=(id,items,{servings=2,meals=['lunch'],equipment=['stove'],leftoverDays=0}={})=>({id,items:items.map(([ingredient,amount,unit='g'])=>({ingredient,amount,unit})),servings,meals,equipment,leftoverDays});
const offer=(ingredient,packAmount,pricePiasters,extra={})=>({ingredient,packAmount,pricePiasters,unit:'g',stockPacks:10,observedOn:day,validThrough:tomorrow,...extra});
const store=(id,offers,minimumPiasters=0,deliveryPiasters=0)=>({id,offers,minimumPiasters,deliveryPiasters});
const slot=(date=day,meal='lunch')=>({date,meal});
const input=(over={})=>({asOf:day,maxPriceAgeDays:3,people:2,budgetPiasters:10000,equipment:['stove','fridge'],allergies:[],dislikes:[],allowTwoStores:false,ingredients:[ing('rice')],recipes:[rec('rice_plate',[['rice',150]])],slots:[slot()],pantry:[],stores:[store('shop_a',[offer('rice',100,1234)],0,600)],...over});
const total=r=>r.best?.totalPiasters;
test('canonical quantities, integer piasters, no mass-volume conversion',()=>{
 assert.deepEqual(normalizeQuantity(1.25,'kg'),{amount:1250,unit:'g'});
 assert.deepEqual(normalizeQuantity(.75,'l'),{amount:750,unit:'ml'});
 assert.deepEqual(normalizeQuantity(3,'unit'),{amount:3,unit:'unit'});
 assert.throws(()=>normalizeQuantity(.0001,'kg'),/fractional/);assert.throws(()=>normalizeQuantity(.5,'unit'),/fractional/);
 assert.equal(egpToPiasters(12.34),1234);assert.equal(formatEgp(2468),'24.68');assert.throws(()=>egpToPiasters(.001),/fractional/);
 assert.throws(()=>solveMealBudget(input({recipes:[rec('rice_plate',[['rice',100,'ml']])]})),/unit_mismatch/);
});
test('pays whole packs and delivery, unused amount is not invented saving',()=>{
 const r=solveMealBudget(input());assert.equal(total(r),3068);assert.equal(r.minimumFeasiblePiasters,3068);
 const line=r.best.carts[0].lines[0];assert.equal(line.need,150);assert.equal(line.packs,2);assert.equal(line.bought,200);assert.equal(line.unused,50);assert.equal(line.costPiasters,2468);
});
test('pantry canonical quantity subtracts once across two meals',()=>{
 const r=solveMealBudget(input({slots:[slot(),slot(tomorrow)],pantry:[{ingredient:'rice',amount:.2,unit:'kg',expiresOn:tomorrow}]}));
 assert.equal(r.best.pantryUsed[0].amount,200);assert.equal(r.best.shoppingNeeds[0].amount,100);assert.equal(r.best.carts[0].lines[0].packs,1);assert.equal(total(r),1834);
});
test('old pantry excluded; lot expiry checked at each slot, earliest expiring first',()=>{
 const r=solveMealBudget(input({slots:[slot(),slot(tomorrow)],pantry:[{ingredient:'rice',amount:100,unit:'g',expiresOn:'2026-12-25'},{ingredient:'rice',amount:200,unit:'g',expiresOn:day},{ingredient:'rice',amount:100,unit:'g',expiresOn:tomorrow}]}));
 assert.equal(r.best.pantryUsed[0].amount,250);assert.equal(r.best.shoppingNeeds[0].amount,50);assert.equal(total(r),1834);
});
test('leftover servings reused once, reduce cooked batches and purchase needs',()=>{
 const r=solveMealBudget(input({slots:[slot(),slot(tomorrow)],recipes:[rec('rice_plate',[['rice',200]],{servings:4,leftoverDays:1})]}));
 assert.equal(r.best.plan[0].batches,1);assert.equal(r.best.plan[1].batches,0);assert.equal(r.best.plan[1].reusedServings,2);assert.equal(r.best.shoppingNeeds[0].amount,200);assert.equal(total(r),3068);
});
test('without fridge no planned reuse; expired synthetic leftovers not reused',()=>{
 const recipe=rec('rice_plate',[['rice',200]],{servings:4,leftoverDays:1});
 const nofridge=solveMealBudget(input({equipment:['stove'],slots:[slot(),slot(tomorrow)],recipes:[recipe]}));
 const old=solveMealBudget(input({slots:[slot(),slot('2026-12-28')],recipes:[recipe]}));
 for(const r of [nofridge,old]){assert.equal(r.best.plan[1].batches,1);assert.equal(r.best.plan[1].reusedServings,0);assert.equal(r.best.shoppingNeeds[0].amount,400)}
});
test('household scales recipe batch ceiling; remainders are explicit',()=>{
 const r=solveMealBudget(input({people:5,recipes:[rec('rice_plate',[['rice',200]],{servings:2,leftoverDays:1})]}));
 assert.equal(r.best.plan[0].batches,3);assert.equal(r.best.plan[0].servings,5);assert.equal(r.best.leftoverServings,1);assert.equal(r.best.shoppingNeeds[0].amount,600);
});
test('no oven hard exclude even if oven recipe cheaper',()=>{
 const r=solveMealBudget(input({recipes:[rec('oven_rice',[['rice',10]],{equipment:['oven']}),rec('pan_rice',[['rice',150]])]}));
 assert.equal(r.best.plan[0].recipe,'pan_rice');assert.deepEqual(r.diagnostics.excludedRecipes,[{recipe:'oven_rice',reason:'equipment'}]);
});
test('allergen and unknown allergen metadata fail closed, no relaxation when budget impossible',()=>{
 const r=solveMealBudget(input({budgetPiasters:100,allergies:['MILK'],ingredients:[ing('rice'),ing('cheese','g',['milk']),ing('unknown','g',null)],recipes:[rec('cheap_cheese',[['cheese',1]]),rec('cheap_unknown',[['unknown',1]]),rec('safe_rice',[['rice',150]])],stores:[store('shop_a',[offer('rice',100,1234),offer('cheese',100,100),offer('unknown',100,100)])]}));
 assert.equal(r.best.plan[0].recipe,'safe_rice');assert.equal(r.status,'over_budget');assert.equal(r.minimumFeasiblePiasters,2468);assert.equal(r.budgetGapPiasters,2368);assert.ok(r.guidance.includes('never_relax_allergy'));
 assert.deepEqual(r.diagnostics.excludedRecipes.map(x=>x.reason),['allergen','unknown_allergen']);
});
test('disliked ingredient exclusion cannot be silently relaxed',()=>{
 const r=solveMealBudget(input({dislikes:['rice']}));assert.equal(r.status,'no_feasible_menu');assert.equal(r.minimumFeasiblePiasters,null);assert.deepEqual(r.diagnostics.missingSlots,[slot()]);
});
test('missing or unknown stock or price cannot become free item',()=>{
 for(const stores of [[],[store('shop_a',[])],[store('shop_a',[offer('rice',100,1234,{stockPacks:null})])],[store('shop_a',[offer('rice',100,1234,{pricePiasters:null})])],[store('shop_a',[offer('rice',100,1234,{stockPacks:1})])]]){
  const r=solveMealBudget(input({stores}));assert.equal(r.status,'no_priced_plan');assert.equal(r.minimumFeasiblePiasters,null);assert.deepEqual(r.diagnostics.missingIngredients,['rice']);
 }
});
test('expired stale future price/unknown inventory never used',()=>{
 const variants=[['expired_price',{observedOn:'2026-12-24',validThrough:'2026-12-25'}],['stale_price',{observedOn:'2026-12-20'}],['future_price',{observedOn:tomorrow}],['unknown_stock',{stockPacks:null}],['out_of_stock',{stockPacks:0}],['incomplete_offer',{pricePiasters:null}]];
 for(const [reason,extra] of variants){
  const r=solveMealBudget(input({stores:[store('shop_a',[offer('rice',100,1234,extra)])]}));
  assert.equal(r.status,'no_priced_plan');assert.equal(r.diagnostics.unavailableOffers[0].reason,reason);
 }
});
test('order minimum not met means infeasible rather than fictional filler',()=>{
 const r=solveMealBudget(input({stores:[store('shop_a',[offer('rice',100,1234)],2500,100)]}));
 assert.equal(r.status,'no_priced_plan');assert.equal(r.minimumFeasiblePiasters,null);
});
test('pantry-only plan creates no cart and pays no minimum or delivery',()=>{
 const r=solveMealBudget(input({budgetPiasters:0,stores:[store('shop_a',[],5000,900)],pantry:[{ingredient:'rice',amount:150,unit:'g',expiresOn:day}]}));
 assert.equal(r.status,'within_budget');assert.equal(total(r),0);assert.deepEqual(r.best.carts,[]);assert.equal(r.best.pantryUsed[0].amount,150);
});
const twoIngredients={ingredients:[ing('rice'),ing('lentils')],recipes:[rec('mixed_plate',[['rice',100],['lentils',100]])],allowTwoStores:true};
test('two stores rejected unless all requested ingredients can be bought, no missing item',()=>{
 const r=solveMealBudget(input({...twoIngredients,stores:[store('shop_a',[offer('rice',100,1000)]),store('shop_b',[offer('rice',100,500)])]}));
 assert.equal(r.status,'no_priced_plan');assert.equal(r.bestSplit,null);assert.deepEqual(r.diagnostics.missingIngredients,['lentils']);
});
test('optional split fully covers items and includes both fees',()=>{
 const shops=[store('shop_a',[offer('rice',100,1000)],0,300),store('shop_b',[offer('lentils',100,500)],0,500)];
 const r=solveMealBudget(input({...twoIngredients,stores:shops}));assert.equal(total(r),2300);assert.equal(r.bestSingle,null);assert.equal(r.bestSplit.carts.length,2);assert.equal(r.best.comparison.twoStorePiasters,2300);
 const single=solveMealBudget(input({...twoIngredients,allowTwoStores:false,stores:shops}));assert.equal(single.status,'no_priced_plan');
});
test('cheaper item prices can lose to extra delivery; compare completed alternatives',()=>{
 const shops=[store('shop_a',[offer('rice',100,1000),offer('lentils',100,2000)],0,500),store('shop_b',[offer('lentils',100,1000)],0,1500)];
 const r=solveMealBudget(input({...twoIngredients,stores:shops}));assert.equal(total(r),3500);assert.equal(r.best.comparison.singlePiasters,3500);assert.equal(r.best.comparison.twoStorePiasters,4000);assert.equal(r.best.carts.length,1);
});
test('two-store minimum enforced separately, no free split',()=>{
 const r=solveMealBudget(input({...twoIngredients,stores:[store('shop_a',[offer('rice',100,1000)],1001),store('shop_b',[offer('lentils',100,1000)],0)]}));
 assert.equal(r.status,'no_priced_plan');assert.equal(r.bestSplit,null);
});
test('deterministic alternate plans and impossible budget minimum with non-null gap',()=>{
 const r=solveMealBudget(input({budgetPiasters:100,recipes:[rec('a_rice',[['rice',100]]),rec('b_rice',[['rice',200]])]}));
 assert.equal(r.status,'over_budget');assert.equal(r.minimumFeasiblePiasters,1834);assert.equal(r.budgetGapPiasters,1734);assert.equal(r.alternatives[0].totalPiasters,3068);
 assert.equal(r.diagnostics.searchComplete,true);assert.deepEqual(solveMealBudget(input({budgetPiasters:100,recipes:[rec('a_rice',[['rice',100]]),rec('b_rice',[['rice',200]])]})),r);
});
test('malformed dates, duplicated slots and noninteger stock/price reject',()=>{
 assert.throws(()=>solveMealBudget(input({asOf:'2026-02-30'})),/invalid_date/);
 assert.throws(()=>solveMealBudget(input({slots:[slot(),slot()]})),/invalid_slots/);
 assert.throws(()=>solveMealBudget(input({stores:[store('shop_a',[offer('rice',100,1.5)])]})),/invalid_price/);
});
test('full fictional Egyptian household fixture remains deterministic, billed cart totals reconcile',()=>{
 const r=solveMealBudget(demoInput());assert.equal(r.status,'within_budget');assert.equal(r.minimumFeasiblePiasters,15800);assert.equal(r.best.plan.length,4);assert.equal(r.diagnostics.searchComplete,true);
 assert.equal(r.best.carts.reduce((a,c)=>a+c.totalPiasters,0),r.best.totalPiasters);
 for(const c of r.best.carts){assert.equal(c.subtotalPiasters,c.lines.reduce((a,l)=>a+l.packs*l.pricePiasters,0));assert.equal(c.totalPiasters,c.subtotalPiasters+c.deliveryPiasters)}
});

test('never silently reduce requested slots; missing menu or missing price distinctly classified',()=>{
 const requested=[slot(day,'lunch'),slot(tomorrow,'breakfast'),slot(tomorrow,'lunch')];
 const r=solveMealBudget(input({slots:requested}));assert.equal(r.classification,'infeasible');assert.deepEqual(r.requestedSlots,requested);assert.equal(r.diagnostics.missingSlots.length,1);assert.equal(r.best,null);
 const priced=solveMealBudget(input({slots:[slot(),slot(tomorrow)],stores:[]}));assert.equal(priced.classification,'not_computable');assert.equal(priced.requestedSlots.length,2);assert.equal(priced.best,null);
 const minOrder=solveMealBudget(input({stores:[store('shop_a',[offer('rice',100,1234)],2500)]}));assert.equal(minOrder.classification,'infeasible');
 const all=solveMealBudget(input({slots:[slot(),slot(tomorrow)]}));assert.equal(all.best.plan.length,all.requestedSlots.length);
});
test('search budget exhaustion cannot claim a proven minimum or silently shorten plan',()=>{
 const recipes=Array.from({length:8},(_,i)=>rec('menu_'+i,[['rice',100+i]],{meals:['breakfast','lunch','dinner']}));
 const r=solveMealBudget(input({recipes,slots:[slot(day,'breakfast'),slot(day,'lunch'),slot(day,'dinner'),slot(tomorrow,'breakfast'),slot(tomorrow,'lunch'),slot(tomorrow,'dinner')]}));
 assert.equal(r.status,'search_limited');assert.equal(r.classification,'not_computable');assert.equal(r.minimumFeasiblePiasters,null);assert.equal(r.diagnostics.searchComplete,false);assert.equal(r.diagnostics.evaluatedMenus,20000);assert.equal(r.best.plan.length,6);
});

const assertCode=(fn,code)=>assert.throws(fn,err=>err instanceof TypeError&&err.message===code&&err.code===code);
test('inherited Object names are not units and reject with stable invalid_quantity',()=>{
 for(const unit of ['constructor','__proto__','toString','hasOwnProperty','valueOf','prototype','G','grams','',null,undefined,1,['g'],{toString:()=>'g'}])
  assertCode(()=>normalizeQuantity(1,unit),'invalid_quantity');
 assertCode(()=>normalizeQuantity('1','g'),'invalid_quantity');
 assertCode(()=>solveMealBudget(input({recipes:[rec('rice_plate',[['rice',100,'constructor']])]})),'invalid_quantity');
 assertCode(()=>solveMealBudget(input({pantry:[{ingredient:'rice',amount:1,unit:'__proto__',expiresOn:day}]})),'invalid_quantity');
 assertCode(()=>solveMealBudget(input({stores:[store('shop_a',[offer('rice',100,1234,{unit:'toString'})])]})),'invalid_quantity');
 assertCode(()=>egpToPiasters('12.34'),'invalid_money');assertCode(()=>formatEgp(1.5),'invalid_money');
});
test('malformed inputs reject with stable error codes, never raw TypeErrors',()=>{
 for(const bad of [null,undefined,[],'x',42,true])assertCode(()=>solveMealBudget(bad),'invalid_input');
 const cases=[
  [{slots:'x'},'invalid_slots'],[{slots:[null]},'invalid_slots'],[{slots:[[]]},'invalid_slots'],[{slots:null},'invalid_slots'],
  [{pantry:{}},'invalid_pantry'],[{pantry:null},'invalid_pantry'],[{pantry:[null]},'invalid_pantry_lot'],[{pantry:[[]]},'invalid_pantry_lot'],
  [{stores:[store('shop_a','x')]},'invalid_store_offers'],[{stores:[{...store('shop_a',[]),offers:null}]},'invalid_store_offers'],
  [{stores:[store('shop_a',[null])]},'invalid_store_offer'],
  [{recipes:[{...rec('rice_plate',[['rice',100]]),items:'rice'}]},'invalid_recipe'],
  [{recipes:[{...rec('rice_plate',[['rice',100]]),items:[null]}]},'invalid_recipe_item'],
  [{ingredients:'x'},'invalid_ingredients'],[{ingredients:[null]},'invalid_ingredients'],[{ingredients:[ing('Rice')]},'invalid_id'],
  [{ingredients:[ing('rice'),ing('rice')]},'duplicate_ingredient_id'],
  [{recipes:[rec('rice_plate',[['rice',100]]),rec('rice_plate',[['rice',100]])]},'duplicate_recipe_id'],
  [{stores:[store('shop_a',[]),store('shop_a',[])]},'duplicate_store_id'],
  [{allowTwoStores:'yes'},'invalid_allow_two_stores'],[{allergies:null},'invalid_allergies'],
  [{equipment:null},'invalid_equipment'],[{maxPriceAgeDays:null},'invalid_max_age'],
 ];
 for(const [over,code] of cases)assertCode(()=>solveMealBudget(input(over)),code);
});
test('every status returns the same result and diagnostics shape, unknowns null',()=>{
 const limitedRecipes=Array.from({length:8},(_,i)=>rec('menu_'+i,[['rice',100+i]],{meals:['breakfast','lunch','dinner']}));
 const results=[
  solveMealBudget(input()),
  solveMealBudget(input({budgetPiasters:1})),
  solveMealBudget(input({dislikes:['rice']})),
  solveMealBudget(input({stores:[]})),
  solveMealBudget(input({recipes:limitedRecipes,slots:[slot(day,'breakfast'),slot(day,'lunch'),slot(day,'dinner'),slot(tomorrow,'breakfast'),slot(tomorrow,'lunch'),slot(tomorrow,'dinner')]})),
 ];
 assert.deepEqual(results.map(r=>r.status),['within_budget','over_budget','no_feasible_menu','no_priced_plan','search_limited']);
 const keys=['asOf','budgetPiasters','people','requestedSlots','diagnostics','syntheticOnly','status','classification','best','bestSingle','bestSplit','alternatives','minimumFeasiblePiasters','budgetGapPiasters','guidance'];
 const diagnosticKeys=['excludedRecipes','unavailableOffers','missingSlots','missingIngredients','missingInputs','evaluatedMenus','splitNodes','searchComplete'];
 for(const r of results){assert.deepEqual(Object.keys(r),keys);assert.deepEqual(Object.keys(r.diagnostics),diagnosticKeys);assert.ok(Array.isArray(r.alternatives))}
 const noFeasible=results[2];
 assert.equal(noFeasible.best,null);assert.equal(noFeasible.bestSingle,null);assert.equal(noFeasible.bestSplit,null);
 assert.equal(noFeasible.minimumFeasiblePiasters,null);assert.equal(noFeasible.budgetGapPiasters,null);assert.deepEqual(noFeasible.alternatives,[]);
 assert.deepEqual(noFeasible.diagnostics.missingIngredients,[]);assert.equal(noFeasible.diagnostics.missingInputs,false);assert.equal(noFeasible.diagnostics.evaluatedMenus,0);
 assert.equal(results[0].budgetGapPiasters,0);assert.ok(results[1].budgetGapPiasters>0);
 assert.equal(results[3].budgetGapPiasters,null);assert.equal(results[4].budgetGapPiasters,null);assert.equal(results[4].minimumFeasiblePiasters,null);
});
test('tie-breaking is code-point order, independent of input order and locale',()=>{
 // Code points: '-'(45) < '1'(49) < '_'(95) < 'a'(97); localeCompare orders these differently.
 const ids=['aa','a_1','a1','a-1'],recipes=ids.map(id=>rec(id,[['rice',100]]));
 const r=solveMealBudget(input({recipes}));
 assert.equal(r.best.plan[0].recipe,'a-1');assert.deepEqual(r.alternatives.map(x=>x.plan[0].recipe),['a1','a_1']);
 assert.deepEqual(solveMealBudget(input({recipes:[...recipes].reverse()})),r);
 const shops=[store('shop_1',[offer('rice',100,1000)]),store('shop-1',[offer('rice',100,1000)])];
 const tied=solveMealBudget(input({stores:shops}));
 assert.equal(tied.best.carts[0].store,'shop-1');assert.deepEqual(solveMealBudget(input({stores:[...shops].reverse()})),tied);
 const excluded=solveMealBudget(input({recipes:[rec('z_oven',[['rice',10]],{equipment:['oven']}),rec('a_oven',[['rice',10]],{equipment:['oven']}),rec('pan_rice',[['rice',150]])]}));
 assert.deepEqual(excluded.diagnostics.excludedRecipes.map(x=>x.recipe),['a_oven','z_oven']);
 const stale={observedOn:'2026-12-20'};
 const unavailable=solveMealBudget(input({stores:[store('z_shop',[offer('rice',100,1000,stale)]),store('a_shop',[offer('rice',100,1000,stale)])]}));
 assert.deepEqual(unavailable.diagnostics.unavailableOffers.map(x=>x.store),['a_shop','z_shop']);
});
