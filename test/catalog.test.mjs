import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {CATALOG} from '../src/catalog-data.mjs';
import {catalogCandidates,catalogScope,applyCatalogScope,validateCatalog,MAX_CANDIDATES} from '../src/catalog-adapter.mjs';
import {solveMealBudget} from '../src/engine.mjs';
import {demoInput} from '../src/fixtures.mjs';
const source=JSON.parse(fs.readFileSync(new URL('../data/recipes.json',import.meta.url)));
const fixtures=JSON.parse(fs.readFileSync(new URL('../data/synthetic-fixtures.json',import.meta.url)));
const equipment=['stove','oven','fridge','food_thermometer'];
const slot=(meal,date='2026-12-26')=>({date,meal});
const prefs={equipment,allergies:[],dislikes:[]};
const find=(c,id)=>c.find(x=>x.recipe.id===id);
test('JS mirror exact original 24 recipe/33 ingredient JSON; 23 mains and 1 light; no price/nutrition/yield claims',()=>{
 assert.deepEqual(CATALOG,source);assert.equal(CATALOG.ingredients.length,33);assert.equal(CATALOG.recipes.length,24);
 assert.equal(CATALOG.recipes.filter(x=>x.recipeRole==='main').length,23);assert.equal(CATALOG.recipes.filter(x=>x.recipeRole==='light').length,1);
 for(const r of CATALOG.recipes){assert.equal(r.price,null);assert.equal(r.nutrition,null);assert.equal(r.leftoverDays,0);assert.ok(r.checkActualLabels&&r.crossContactUnknown)}
});
test('exact explicit 12 accepted, 13 rejected without truncation or silently selecting recipes',()=>{
 const ids=CATALOG.recipes.filter(x=>x.recipeRole==='main').slice(0,12).map(x=>x.id);
 const base=demoInput({slots:[slot('breakfast'),slot('lunch')],equipment});const r=applyCatalogScope(base,CATALOG,ids);
 assert.equal(MAX_CANDIDATES,12);assert.deepEqual(r.model.recipes.map(x=>x.id),ids);assert.equal(r.scope.count,12);assert.equal(r.scope.mainCount,23);
 const too=[...ids,CATALOG.recipes.filter(x=>x.recipeRole==='main')[12].id];assert.throws(()=>applyCatalogScope(base,CATALOG,too),e=>e.code==='catalog_scope_invalid'&&e.report.count===13);
 assert.throws(()=>applyCatalogScope(base,CATALOG,[]),/catalog_scope_invalid/);
});
test('light recipe cannot fulfill main, unknown/duplicate IDs rejected not silently discarded',()=>{
 const base=demoInput({slots:[slot('breakfast')],equipment});
 for(const ids of [['milk_rice_pudding'],['cheese_cucumber','bogus'],['cheese_cucumber','cheese_cucumber']])assert.throws(()=>applyCatalogScope(base,CATALOG,ids),/catalog_scope_invalid/);
 assert.ok(find(catalogCandidates(CATALOG,prefs),'milk_rice_pudding').reasons.includes('light_not_full_meal'));
});
test('missing equipment, fava ingredient exclusion, declared allergy and unknown oil checks',()=>{
 const c=catalogCandidates(CATALOG,{equipment:['stove'],allergies:['sesame'],dislikes:['fava']});
 assert.ok(find(c,'chicken_rice_onepot').missingEquipment.includes('food_thermometer'));
 assert.ok(find(c,'oven_potato_peppers').reasons.includes('missing_equipment'));
 assert.ok(find(c,'fava_tahini').reasons.includes('disliked_ingredient'));
 assert.ok(find(c,'fava_tahini').reasons.includes('declared_allergen'));
 assert.ok(find(c,'shakshuka_pan').reasons.includes('unknown_allergen'));assert.ok(find(c,'shakshuka_pan').unknown.includes('oil'));
 assert.ok(find(c,'boiled_eggs_salad').eligible);
 const fish=catalogCandidates(CATALOG,{equipment,allergies:['fish']});assert.ok(find(fish,'tuna_pasta_tomato').known.includes('tuna'));
});
test('uncovered requested meals reported individually; no meal-count change',()=>{
 const slots=[slot('breakfast'),slot('lunch'),slot('lunch','2026-12-27')];
 const s=catalogScope(CATALOG,['cheese_cucumber'],prefs,slots);assert.equal(s.ok,false);assert.deepEqual(s.uncovered,slots.slice(1));
 assert.throws(()=>applyCatalogScope(demoInput({slots,equipment}),CATALOG,['cheese_cucumber']),e=>e.report.uncovered.length===2);
});
test('expanded mode never mixes old synthetic price catalog; all requested slots and restrictions retained, no priced result or pantry-only zero when fully covered',()=>{
 const slots=[slot('breakfast'),slot('lunch')],base=demoInput({slots,equipment,allergies:[],dislikes:[],people:3,budgetPiasters:20000});
 const r=applyCatalogScope(base,CATALOG,['cheese_cucumber','lentil_rice_onions']);assert.deepEqual(r.model.stores,[]);assert.equal(r.model.allowTwoStores,false);assert.deepEqual(r.model.slots,slots);assert.equal(r.model.people,3);assert.equal(r.model.budgetPiasters,20000);assert.deepEqual(r.model.pantry,base.pantry);
 const unpriced=solveMealBudget(r.model);assert.equal(unpriced.classification,'not_computable');assert.equal(unpriced.minimumFeasiblePiasters,null);assert.equal(unpriced.requestedSlots.length,2);
 const chosen=CATALOG.recipes.find(x=>x.id==='cheese_cucumber');
 const fully=applyCatalogScope(demoInput({people:2,budgetPiasters:0,slots:[slot('breakfast')],equipment,pantry:chosen.items.map(x=>({...x,expiresOn:'2026-12-26'}))}),CATALOG,[chosen.id]);
 const zero=solveMealBudget(fully.model);assert.equal(zero.minimumFeasiblePiasters,0);assert.equal(zero.best.carts.length,0);assert.equal(zero.best.plan.length,1);
});
for(const f of fixtures.cases)test('independent original synthetic fixture: '+f.name,()=>{
 assert.equal(fixtures.dataMode,'synthetic_only_no_market_prices');const actual=solveMealBudget(f.model);
 for(const [key,value] of Object.entries(f.expected))assert.deepEqual(actual[key],value);
 if(f.name==='no auto reuse second day')assert.ok(actual.best.plan.every(p=>p.reusedServings===0));
});
const clone=()=>structuredClone(CATALOG);
const invalid=(catalog,code,id)=>assert.throws(()=>validateCatalog(catalog),e=>e.code==='catalog_invalid'&&e.issues.some(i=>i.code===code&&(id===undefined||i.id===id)));
test('shipped catalog validates; no orphan ingredients; parsley used, unspecified spice_mix removed everywhere in catalog data',()=>{
 assert.equal(validateCatalog(CATALOG),true);
 const used=new Set(CATALOG.recipes.flatMap(r=>r.items.map(i=>i.ingredient)));
 assert.deepEqual(CATALOG.ingredients.filter(i=>!used.has(i.id)),[]);
 assert.equal(CATALOG.ingredients.some(i=>i.id==='spice_mix'),false);
 assert.deepEqual(CATALOG.recipes.find(r=>r.id==='boiled_eggs_salad').items.find(i=>i.ingredient==='parsley'),{ingredient:'parsley',amount:20,unit:'g'});
 for(const f of fixtures.cases){
  assert.equal(f.model.ingredients.some(i=>i.id==='spice_mix'),false);
  assert.ok(f.model.stores.every(s=>s.id==='synthetic_only'));
 }
 assert.equal(fixtures.dataMode,'synthetic_only_no_market_prices');
});
test('duplicate ingredient/recipe/item ids throw one stable catalog_invalid error, never last-wins',()=>{
 const dupIngredient=clone();dupIngredient.ingredients.push({...dupIngredient.ingredients[0],en:'Shadow fava'});
 assert.throws(()=>catalogCandidates(dupIngredient,prefs),e=>e.code==='catalog_invalid'&&e.message==='catalog_invalid:duplicate_ingredient_id:fava'&&e.issues.length===1);
 const dupRecipe=clone();dupRecipe.recipes.push(structuredClone(dupRecipe.recipes[0]));
 invalid(dupRecipe,'duplicate_recipe_id','fava_lemon_plate');
 const dupItem=clone();const recipe=dupItem.recipes.find(r=>r.id==='cheese_cucumber');recipe.items.push({...recipe.items[0]});
 invalid(dupItem,'duplicate_recipe_item','cheese_cucumber');
 // Same malformed input, same error: stable across calls.
 const messages=new Set();for(let n=0;n<3;n++){try{validateCatalog(dupIngredient)}catch(e){messages.add(e.message+JSON.stringify(e.issues))}}
 assert.equal(messages.size,1);
});
test('servings must be a positive integer and quantities finite numbers above zero',()=>{
 for(const servings of [0,-1,1.5,'2',null,undefined,NaN]){
  const c=clone();c.recipes[0].servings=servings;invalid(c,'invalid_servings',c.recipes[0].id);
 }
 for(const amount of [0,-5,'400',null,undefined,NaN,Infinity]){
  const c=clone();c.recipes[0].items[0].amount=amount;invalid(c,'invalid_quantity',c.recipes[0].id);
 }
 const empty=clone();empty.recipes[0].items=[];invalid(empty,'invalid_items',empty.recipes[0].id);
});
test('allergen derived fields cross-checked against ingredients actually used',()=>{
 const dropped=clone();const tahini=dropped.recipes.find(r=>r.id==='fava_tahini');
 tahini.knownAllergens=tahini.knownAllergens.filter(a=>a!=='sesame');
 assert.throws(()=>validateCatalog(dropped),e=>e.code==='catalog_invalid'&&e.issues.some(i=>i.code==='allergen_derived_mismatch'&&i.field==='knownAllergens'&&i.expected.includes('sesame')));
 const hiddenUnknown=clone();hiddenUnknown.recipes.find(r=>r.id==='shakshuka_pan').unknownAllergenIngredientIds=[];
 assert.throws(()=>validateCatalog(hiddenUnknown),e=>e.issues.some(i=>i.code==='allergen_derived_mismatch'&&i.field==='unknownAllergenIngredientIds'&&i.expected.includes('oil')));
 const favaFlag=clone();favaFlag.recipes.find(r=>r.id==='fava_lemon_plate').containsFava=false;
 assert.throws(()=>validateCatalog(favaFlag),e=>e.issues.some(i=>i.code==='allergen_derived_mismatch'&&i.field==='containsFava'&&i.expected===true));
 const invented=clone();invented.recipes.find(r=>r.id==='cheese_cucumber').knownAllergens.push('peanut');
 invalid(invented,'allergen_derived_mismatch','cheese_cucumber');
 // Changing an ingredient's allergens without updating recipes is caught too.
 const relabelled=clone();relabelled.ingredients.find(i=>i.id==='tahini').allergens=[];
 invalid(relabelled,'allergen_derived_mismatch');
});
test('unknown ingredient reference stays per-recipe ineligible, not a catalog throw',()=>{
 const c=clone();c.recipes.find(r=>r.id==='cheese_cucumber').items.push({ingredient:'mystery',amount:10,unit:'g'});
 assert.equal(validateCatalog(c),true);
 assert.ok(find(catalogCandidates(c,prefs),'cheese_cucumber').reasons.includes('invalid_ingredient'));
});
