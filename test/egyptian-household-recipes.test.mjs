import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {CATALOG as c} from '../src/catalog-data.mjs';
import {validateCatalog,catalogCandidates,RECIPE_PROVENANCE} from '../src/catalog-adapter.mjs';
import {coverageReport,validateTaxonomy} from '../src/ingredient-taxonomy.mjs';
const read=n=>JSON.parse(fs.readFileSync(new URL('../data/'+n,import.meta.url)));
const fresh=c.recipes.slice(158), byId=id=>c.recipes.find(r=>r.id===id);
const canonical=new Map(c.ingredients.map(i=>[i.id,i]));
const equipment=['stove','oven','food_thermometer','fridge'];
const find=(id,allergies=[],eq=equipment)=>catalogCandidates(c,{equipment:eq,allergies,dislikes:[]}).find(x=>x.recipe.id===id);

test('data/mirror exact, 176 recipes and 82 canonical ingredients, strict schema validates',()=>{
 assert.deepEqual(c,read('recipes.json'));assert.equal(validateCatalog(c),true);
 assert.equal(c.recipes.length,176);assert.equal(c.ingredients.length,82);assert.equal(fresh.length,18);
 assert.equal(c.recipes.filter(r=>r.recipeRole==='main').length,167);
});
test('dedicated slot coverage and seven lunch-only ideas',()=>{
 for(const [slot,count] of [['breakfast',57],['lunch',117],['dinner',169]])assert.equal(c.recipes.filter(r=>r.meals.includes(slot)).length,count);
 assert.equal(fresh.filter(r=>r.meals.length===1&&r.meals[0]==='lunch').length,7);
 assert.deepEqual(byId('baladi_bread_pizza').meals,['dinner']);
 assert.deepEqual(byId('sayadeya_tilapia_brown_rice').meals,['lunch']);
 assert.deepEqual(byId('sweet_couscous_milk_raisins').meals,['breakfast','dinner']);
});
test('new food plans use positive canonical edible quantities, no unsupported conversions',()=>{
 for(const r of fresh){assert.ok(r.servings>=2&&r.servings<=4);assert.equal(new Set(r.items.map(i=>i.ingredient)).size,r.items.length);
  for(const i of r.items){assert.ok(canonical.has(i.ingredient));assert.equal(i.unit,canonical.get(i.ingredient).unit);assert.ok(i.amount>0&&i.amount/r.servings<={g:500,ml:300,unit:3}[i.unit]);if(i.unit==='unit')assert.ok(Number.isInteger(i.amount));}
  assert.ok(r.steps.ar.length===3&&r.steps.en.length===3);
 }
});
test('known/unknown allergen derivation and safety gating',()=>{
 for(const r of fresh){const ingredients=r.items.map(i=>canonical.get(i.ingredient));
  assert.deepEqual(r.knownAllergens,[...new Set(ingredients.flatMap(i=>i.allergens||[]))].sort());assert.deepEqual(r.unknownAllergenIngredientIds,ingredients.filter(i=>i.allergens===null).map(i=>i.id).sort());assert.equal(r.containsFava,r.knownAllergens.includes('fava'));
 }
 assert.equal(find('sayadeya_tilapia_brown_rice',['fish']).eligible,false);
 assert.equal(find('eggplant_tahini_baladi_sandwich',['sesame']).eligible,false);
 assert.equal(find('fava_cumin_stuffed_bread',['fava']).eligible,false);
 assert.equal(find('skillet_cheese_flatbread',['milk']).eligible,false);
 assert.equal(find('egg_cheese_baladi_toast',['egg']).eligible,false);
 assert.equal(find('baladi_potato_tahini_sandwich',['soy']).eligible,true);
 assert.equal(find('chicken_shawarma_baladi',['soy']).eligible,false);
});
test('raw animal food temperatures present in both languages and thermometer required',()=>{
 for(const r of fresh){
  for(const [ingredient,temp] of [['chicken',74],['minced_meat',71],['tilapia',63],['egg',71]])if(r.items.some(i=>i.ingredient===ingredient)){
   assert.ok(r.equipment.includes('food_thermometer'),r.id);
   for(const lang of ['ar','en']){const required=ingredient==='egg'&&r.items.some(i=>i.ingredient==='chicken')?74:temp;assert.ok(r.steps[lang].join(' ').includes(required+'°C'),r.id+lang);}
   assert.equal(find(r.id,[],['stove','oven','fridge']).eligible,false,r.id);
  }
  if(r.equipment.includes('oven'))assert.equal(find(r.id,[],['stove','fridge','food_thermometer']).eligible,false,r.id);
 }
});
test('all data remains draft-only, no made-up price/nutrition/yield or leftover claims',()=>{
 for(const r of c.recipes){assert.equal(r.provenance,RECIPE_PROVENANCE);assert.equal(r.price,null);assert.equal(r.nutrition,null);assert.equal(r.leftoverDays,0);assert.equal(r.checkActualLabels,true);assert.equal(r.crossContactUnknown,true);}
 assert.equal(find('sweet_couscous_milk_raisins').eligible,false);
});
test('legacy instruction placeholders removed across complete source',()=>{
 for(const r of c.recipes)for(const lang of ['ar','en'])for(const step of r.steps[lang])assert.doesNotMatch(step,/\s{2,}/,r.id+lang);
});
test('taxonomy current exact slots and label coverage, not price availability',()=>{
 const t=read('ingredient-taxonomy.json'),p=read('extracted-prices.json');
 assert.equal(validateTaxonomy(t,{catalog:c,extracted:p}).ok,true);
 const report=coverageReport(t,c,p);
 assert.equal(report.ingredientSlotsTotal,1408);assert.equal(report.ingredientSlotsCovered,1204);assert.equal(report.fullyCoveredRecipeIds.length,72);
 assert.equal(t.generatedFrom.catalogRecipes,176);assert.deepEqual(t.mapping.catalogMissingByRecipeUse,report.missingByRecipeUse);
});
