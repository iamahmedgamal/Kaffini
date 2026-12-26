import test from 'node:test';
import assert from 'node:assert/strict';
import {solveMealBudget} from '../src/engine.mjs';
import {CATALOG} from '../src/catalog-data.mjs';
import {catalogCandidates,catalogScope,applyCatalogScope,validateCatalog} from '../src/catalog-adapter.mjs';

// Round 6 lane C: remaining fail-open hunt after round 5's sparse-array fix.
// Every amount below is fictional test data; no real prices or stores.
const day='2026-12-26',tomorrow='2026-12-27';
const assertCode=(fn,code)=>assert.throws(fn,err=>err instanceof TypeError&&err.message===code&&err.code===code);
const base=()=>({
 asOf:day,people:2,budgetPiasters:10000,equipment:['stove','fridge'],allergies:['milk'],dislikes:[],allowTwoStores:false,
 ingredients:[{id:'cheese',unit:'g',allergens:['milk']},{id:'rice',unit:'g',allergens:[]}],
 recipes:[
  {id:'cheese_plate',items:[{ingredient:'cheese',amount:100,unit:'g'}],servings:2,meals:['lunch'],equipment:['stove'],leftoverDays:0},
  {id:'rice_plate',items:[{ingredient:'rice',amount:100,unit:'g'}],servings:2,meals:['lunch'],equipment:['stove'],leftoverDays:0},
 ],
 slots:[{date:day,meal:'lunch'}],pantry:[],
 stores:[{id:'shop_a',minimumPiasters:0,deliveryPiasters:0,offers:[
  {ingredient:'cheese',packAmount:100,unit:'g',pricePiasters:100,stockPacks:10,observedOn:day,validThrough:tomorrow},
  {ingredient:'rice',packAmount:100,unit:'g',pricePiasters:200,stockPacks:10,observedOn:day,validThrough:tomorrow},
 ]}],
});
const chosen=input=>solveMealBudget(input).best?.plan[0]?.recipe;

test('engine: accessor fields are rejected without invoking the getter (no validation/use swap)',()=>{
 // allergens returning ['milk'] for validation then [] for the check used to
 // serve the cheese plate to a milk-allergic household.
 let input=base(),reads=0;
 Object.defineProperty(input.ingredients[0],'allergens',{enumerable:true,get(){reads++;return reads===1?['milk']:[]}});
 assertCode(()=>solveMealBudget(input),'invalid_ingredients');assert.equal(reads,0);
 // leftoverDays 0 for validation then 99 used to reuse servings three days on.
 input=base();input.allergies=[];input.recipes=[{...input.recipes[1],servings:4}];
 input.slots=[{date:day,meal:'lunch'},{date:'2026-12-29',meal:'lunch'}];
 Object.defineProperty(input.recipes[0],'leftoverDays',{enumerable:true,get(){return 99}});
 assertCode(()=>solveMealBudget(input),'invalid_recipes');
 // stockPacks, asOf and recipe id getters likewise never run.
 input=base();Object.defineProperty(input.stores[0].offers[0],'stockPacks',{enumerable:true,get(){return 10}});
 assertCode(()=>solveMealBudget(input),'invalid_store_offer');
 input=base();Object.defineProperty(input,'asOf',{enumerable:true,get(){return day}});
 assertCode(()=>solveMealBudget(input),'invalid_input');
 input=base();Object.defineProperty(input.allergies,'0',{enumerable:true,get(){return 'milk'}});
 assertCode(()=>solveMealBudget(input),'invalid_allergies');
 // A throwing getter/proxy is one stable code, never a raw arbitrary error.
 input=base();Object.defineProperty(input,'people',{enumerable:true,get(){throw new Error('boom')}});
 assertCode(()=>solveMealBudget(input),'invalid_input');
 input=base();input.ingredients=new Proxy(input.ingredients,{get(){throw new Error('boom')}});
 assertCode(()=>solveMealBudget(input),'invalid_input');
});

test('engine: inherited/polluted-prototype values never supply a field',()=>{
 let input=base();delete input.ingredients[0].allergens;
 Object.prototype.allergens=[];
 try{assertCode(()=>solveMealBudget(input),'invalid_ingredient_allergens')}
 finally{delete Object.prototype.allergens}
 // An omitted recipe equipment list defaults to none; a polluted prototype
 // must not turn it into an oven requirement (or supply the user's kitchen).
 input=base();input.equipment=[];delete input.recipes[1].equipment;
 Object.prototype.equipment=['oven'];
 try{assert.equal(chosen(input),'rice_plate')}
 finally{delete Object.prototype.equipment}
 // A hole filled only by a polluted prototype is still a hole.
 input=base();input.allergies=[,];
 Object.prototype[0]='milk';
 try{assertCode(()=>solveMealBudget(input),'invalid_allergies')}
 finally{delete Object.prototype[0]}
 // Non-plain records (Date/class instance carrying the fields) are malformed.
 input=base();const dated=new Date(0);Object.assign(dated,input);
 assertCode(()=>solveMealBudget(dated),'invalid_input');
});

test('engine: unknown/typo fields are malformed, never silently dropped constraints',()=>{
 let input=base();input.allergy=input.allergies;delete input.allergies;
 assertCode(()=>solveMealBudget(input),'invalid_input');
 input=base();input.evil=1;assertCode(()=>solveMealBudget(input),'invalid_input');
 input=base();input[Symbol('evil')]=1;assertCode(()=>solveMealBudget(input),'invalid_input');
 input=base();input.slots[0].evil=1;assertCode(()=>solveMealBudget(input),'invalid_slots');
 input=base();input.stores[0].offers[0].evil=1;assertCode(()=>solveMealBudget(input),'invalid_store_offer');
 input=base();input.recipes[0].items[0].evil=1;assertCode(()=>solveMealBudget(input),'invalid_recipe_item');
 input=base();input.allergies.extra='milk';assertCode(()=>solveMealBudget(input),'invalid_allergies');
 // Catalog descriptive fields on ingredients/recipes remain legitimate.
 input=base();input.ingredients[0].ar='جبنة';input.ingredients[0].en='Cheese';
 input.recipes[0].ar='طبق جبنة';input.recipes[0].en='Cheese plate';input.recipes[0].recipeRole='main';
 assert.equal(chosen(input),'rice_plate');
});

test('engine: allergy/equipment/dislike tokens match across spelling variants',()=>{
 for(const allergen of ['MILK',' milk ','milk\u200b','ｍｉｌｋ','milk\u0301','milk\u00a0']){
  const input=base();input.ingredients[0].allergens=[allergen];
  assert.equal(chosen(input),'rice_plate',`allergen ${JSON.stringify(allergen)} must exclude cheese`);
 }
 for(const declared of ['ｍｉｌｋ','milk\u200b','Milk']){
  const input=base();input.allergies=[declared];
  assert.equal(chosen(input),'rice_plate',`declared ${JSON.stringify(declared)} must exclude cheese`);
 }
 const treeNuts=base();treeNuts.allergies=['tree nuts'];treeNuts.ingredients[0].allergens=['tree_nuts'];
 assert.equal(chosen(treeNuts),'rice_plate');
 const dislike=base();dislike.allergies=[];dislike.dislikes=['Cheese'];
 assert.equal(chosen(dislike),'rice_plate');
 const equipment=base();equipment.equipment=['Stove','fridge'];
 assert.equal(chosen(equipment),'rice_plate');
 // Duplicate tokens after normalization and oversized tokens are malformed.
 let input=base();input.allergies=['milk','MILK'];assertCode(()=>solveMealBudget(input),'invalid_allergies');
 input=base();input.recipes[0].meals=['lunch','Lunch'];assertCode(()=>solveMealBudget(input),'invalid_recipe_meals');
 input=base();input.allergies=['x'.repeat(65)];assertCode(()=>solveMealBudget(input),'invalid_allergies');
 input=base();input.allergies=['\u200b'];assertCode(()=>solveMealBudget(input),'invalid_allergies');
});

test('catalog: sparse allergens/meals/equipment/steps no longer validate as complete',()=>{
 const clone=()=>structuredClone(CATALOG);
 const invalidField=(catalog,field)=>assert.throws(()=>validateCatalog(catalog),
  e=>e.code==='catalog_invalid'&&e.issues.some(i=>i.field===field||i.code==='invalid_'+field),field);
 let c=clone();c.ingredients.find(i=>i.id==='tahini').allergens=[,'sesame'];
 invalidField(c,'allergens');
 c=clone();c.recipes[0].meals=[c.recipes[0].meals[0],,];invalidField(c,'meals');
 c=clone();const one=c.recipes.find(x=>x.equipment.length===1);one.equipment=[one.equipment[0],,];
 invalidField(c,'equipment');
 c=clone();delete c.recipes[0].steps.ar[0];invalidField(c,'steps');
 c=clone();c.language=['ar',,];invalidField(c,'language');
 // Accessor array element: one entry for validation, another afterwards.
 c=clone();const original=c.ingredients[0];let reads=0;
 Object.defineProperty(c.ingredients,'0',{enumerable:true,get(){reads++;return original}});
 invalidField(c,'ingredients');assert.equal(reads,0);
 assert.equal(validateCatalog(clone()),true);
});

test('catalog: preference lists fail closed (sparse, accessor, polluted prototype, unicode)',()=>{
 const prefs={equipment:['stove'],allergies:['sesame'],dislikes:[]};
 const tahini=list=>list.find(x=>x.recipe.id==='fava_tahini');
 assert.ok(tahini(catalogCandidates(CATALOG,prefs)).reasons.includes('declared_allergen'));
 assert.throws(()=>catalogCandidates(CATALOG,{equipment:['stove'],allergies:[,]}),
  e=>e.code==='invalid_catalog_preferences');
 const accessor={equipment:['stove']};
 Object.defineProperty(accessor,'allergies',{enumerable:true,get(){return ['sesame']}});
 assert.throws(()=>catalogCandidates(CATALOG,accessor),e=>e.code==='invalid_catalog_preferences');
 // A polluted prototype must not supply the kitchen equipment.
 Object.prototype.equipment=['stove','oven','fridge','food_thermometer'];
 try{
  const oven=catalogCandidates(CATALOG,{}).find(x=>x.recipe.id==='oven_potato_peppers');
  assert.ok(oven.reasons.includes('missing_equipment'));
 }finally{delete Object.prototype.equipment}
 for(const declared of ['ｓｅｓａｍｅ','sesame\u200b','Sesame']){
  const found=tahini(catalogCandidates(CATALOG,{equipment:['stove'],allergies:[declared]}));
  assert.ok(found.reasons.includes('declared_allergen'),JSON.stringify(declared));
 }
 const proxyPrefs=new Proxy({},{ownKeys(){throw new Error('boom')}});
 assert.throws(()=>catalogCandidates(CATALOG,proxyPrefs),e=>e.code==='invalid_catalog_preferences');
 const thermometer=catalogCandidates(CATALOG,{equipment:['stove','food thermometer','fridge']});
 assert.ok(!thermometer.find(x=>x.recipe.id==='chicken_rice_onepot').missingEquipment.includes('food_thermometer'));
});

test('catalog: selection, slots and base are snapshots read exactly once',()=>{
 const prefs={equipment:['stove'],allergies:[],dislikes:[]};
 const slot={date:day,meal:'breakfast'};
 assert.throws(()=>catalogScope(CATALOG,[,],prefs,[slot]),e=>e.code==='invalid_catalog_selection');
 // slots:[,] used to report ok:true with no requested slot covered at all.
 assert.throws(()=>catalogScope(CATALOG,['cheese_cucumber'],prefs,[,]),
  e=>e.code==='invalid_catalog_slots');
 const accessorSlot={meal:'breakfast'};
 Object.defineProperty(accessorSlot,'date',{enumerable:true,get(){return day}});
 assert.throws(()=>catalogScope(CATALOG,['cheese_cucumber'],prefs,[accessorSlot]),
  e=>e.code==='invalid_catalog_slots');
 // Base getter must not declare no allergies for the check, sesame for the model.
 const baseModel={asOf:day,people:2,budgetPiasters:10000,
  equipment:['stove','oven','fridge','food_thermometer'],dislikes:[],
  slots:[{date:day,meal:'breakfast'}],pantry:[],stores:[]};
 let reads=0;
 Object.defineProperty(baseModel,'allergies',{enumerable:true,get(){reads++;return reads===1?[]:['sesame']}});
 assert.throws(()=>applyCatalogScope(baseModel,CATALOG,['fava_tahini']),
  e=>e.code==='invalid_catalog_base');
 assert.equal(reads,0);
 const typo={...baseModel,allergies:[],allergy:['sesame']};
 assert.throws(()=>applyCatalogScope(typo,CATALOG,['fava_tahini']),
  e=>e.code==='invalid_catalog_base');
 // Mutating the caller's base after applying cannot rewrite the model.
 const honest={...baseModel,allergies:[],equipment:[...baseModel.equipment],slots:[{...slot}]};
 const applied=applyCatalogScope(honest,CATALOG,['cheese_cucumber']);
 honest.allergies.push('milk');honest.slots[0].meal='dinner';
 assert.deepEqual(applied.model.allergies,[]);
 assert.deepEqual(applied.model.slots,[slot]);
 assert.equal(solveMealBudget(applied.model).requestedSlots.length,1);
});

test('catalog: candidates own their recipe copy',()=>{
 const first=catalogCandidates(CATALOG,{equipment:['stove']});
 first[0].recipe.id='mutated';first[0].recipe.items.length=0;
 const second=catalogCandidates(CATALOG,{equipment:['stove']});
 assert.equal(second[0].recipe.id,CATALOG.recipes[0].id);
 assert.ok(second[0].recipe.items.length>0);
});

test('fuzz: accessor/sparse/extra-key mutations throw only stable codes or solve in shape',()=>{
 let seed=0x51ab3;
 const rnd=()=>{seed^=seed<<13;seed^=seed>>>17;seed^=seed<<5;seed>>>=0;return seed/4294967296};
 const mutations=[
  i=>{Object.defineProperty(i,'allergies',{enumerable:true,get(){return []}})},
  i=>{i.allergies=[,]},
  i=>{i.equipment=[,'fridge']},
  i=>{i.ingredients[0].allergens=[,]},
  i=>{i.recipes[0].items=[,]},
  i=>{i.stores[0].offers.extra=1},
  i=>{i.pantry=[{ingredient:'rice',amount:50,unit:'g',expiresOn:day,evil:1}]},
  i=>{i.slots=[{date:day,meal:'lunch'},{date:day,meal:'lunch'}]},
  i=>{i.allergies=['milk','milk']},
  i=>{i.people=2;i.budgetPiasters=-0},
  i=>{i.stores[0].offers[1].packAmount=30},
  i=>{i.pantry=[{ingredient:'rice',amount:100,unit:'g',expiresOn:'2026-12-25'}]},
 ];
 for(let t=0;t<240;t++){
  const input=base();
  mutations[Math.floor(rnd()*mutations.length)](input);
  try{
   const r=solveMealBudget(input);
   assert.ok(['within_budget','over_budget','no_feasible_menu','no_priced_plan','search_limited'].includes(r.status));
   assert.equal(r.requestedSlots.length,input.slots.length);
   if(r.best)for(const cart of r.best.carts)for(const line of cart.lines){
    assert.equal(line.bought,line.packs*line.packAmount);
    assert.ok(line.bought>=line.need&&(line.packs-1)*line.packAmount<line.need);
   }
  }catch(err){
   assert.ok(err instanceof TypeError&&err.code===err.message&&/^[a-z][a-z0-9_]*$/.test(err.code),
    `case ${t} threw ${err?.constructor?.name}: ${err?.message}`);
  }
 }
});
