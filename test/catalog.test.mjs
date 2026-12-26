import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {CATALOG} from '../src/catalog-data.mjs';
import {catalogCandidates,catalogScope,applyCatalogScope,MAX_CANDIDATES} from '../src/catalog-adapter.mjs';
import {solveMealBudget} from '../src/engine.mjs';
import {demoInput} from '../src/fixtures.mjs';
const source=JSON.parse(fs.readFileSync(new URL('../data/recipes.json',import.meta.url)));
const fixtures=JSON.parse(fs.readFileSync(new URL('../data/synthetic-fixtures.json',import.meta.url)));
const equipment=['stove','oven','fridge','food_thermometer'];
const slot=(meal,date='2026-12-26')=>({date,meal});
const prefs={equipment,allergies:[],dislikes:[]};
const find=(c,id)=>c.find(x=>x.recipe.id===id);
test('JS mirror exact original 24 recipe/34 ingredient JSON; 23 mains and 1 light; no price/nutrition/yield claims',()=>{
 assert.deepEqual(CATALOG,source);assert.equal(CATALOG.ingredients.length,34);assert.equal(CATALOG.recipes.length,24);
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
