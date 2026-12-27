import test from 'node:test';
import assert from 'node:assert/strict';
import {
 DURATION_PRESETS,FOOD_CATEGORIES,INGREDIENT_CATEGORIES,KNOWN_TOOLS,PLANNED_PRICE_SOURCES,
 buildPlanSlots,expandCategoryDislikes,filterRecipesForCoreFlow,planMealsWithinBudget,resolveDuration,
} from '../src/core-flow.mjs';
import {INGREDIENTS,RECIPES} from '../src/fixtures.mjs';
import {CATALOG} from '../src/catalog-data.mjs';

const week=(over={})=>planMealsWithinBudget({budgetEgp:1000,durationPreset:'one_week',
 people:2,mealsPerDay:3,tools:['stove','fridge'],...over});
const recipeById=new Map(RECIPES.map(r=>[r.id,r]));
// Independent recomputation: gross ingredient need of the returned plan,
// straight from the fixture recipes and the plan's batch counts.
function grossNeeds(plan){
 const gross=new Map();
 for(const entry of plan){
  const recipe=recipeById.get(entry.recipe);
  assert.ok(recipe,`plan recipe ${entry.recipe} exists`);
  assert.equal(entry.batches,Math.ceil(entry.servings/recipe.servings));
  for(const item of recipe.items)
   gross.set(item.ingredient,(gross.get(item.ingredient)??0)+item.amount*entry.batches);
 }
 return gross;
}
function assertBasketComplete(result){
 const bought=new Map();
 let cartsTotal=0;
 for(const cart of result.basket.carts){
  assert.equal(cart.totalPiasters,cart.subtotalPiasters+cart.deliveryPiasters);
  assert.equal(cart.subtotalPiasters,cart.lines.reduce((s,l)=>s+l.costPiasters,0));
  cartsTotal+=cart.totalPiasters;
  for(const line of cart.lines){
   assert.ok(line.bought>=line.need);
   assert.equal(line.bought,line.packs*line.packAmount);
   bought.set(line.ingredient,(bought.get(line.ingredient)??0)+line.bought);
  }
 }
 assert.equal(cartsTotal,result.totalPiasters);
 for(const need of result.basket.shoppingNeeds)
  assert.ok((bought.get(need.ingredient)??0)>=need.amount,
   `basket buys ${need.ingredient}: bought ${bought.get(need.ingredient)} < need ${need.amount}`);
 assert.equal(result.diagnostics.basketCoversAllNeeds,true);
 assert.equal(result.diagnostics.toolsOnlyVerified,true);
}
const throwsCode=(fn,code)=>assert.throws(fn,e=>e.code===code,`expected ${code}`);

test('duration presets include a week; slots are duration x meals/day',()=>{
 assert.deepEqual(DURATION_PRESETS.map(p=>[p.id,p.days]),
  [['one_day',1],['three_days',3],['one_week',7],['two_weeks',14],['one_month',30]]);
 assert.deepEqual(resolveDuration({durationPreset:'one_week'}),{durationDays:7,durationPreset:'one_week'});
 const slots=buildPlanSlots({startDate:'2026-12-26',durationPreset:'one_week',mealsPerDay:3});
 assert.equal(slots.length,7*3);
 assert.deepEqual(slots.slice(0,3),[
  {date:'2026-12-26',meal:'breakfast'},{date:'2026-12-26',meal:'lunch'},{date:'2026-12-26',meal:'dinner'}]);
 assert.equal(slots.at(-1).date,'2027-01-01');
 assert.equal(buildPlanSlots({startDate:'2026-12-26',durationDays:14,mealsPerDay:2}).length,28);
 assert.deepEqual(buildPlanSlots({startDate:'2026-12-26',durationDays:2,meals:['dinner','breakfast']})
  .map(s=>s.meal),['breakfast','dinner','breakfast','dinner']);
 throwsCode(()=>resolveDuration({durationPreset:'one_week',durationDays:6}),'duration_preset_mismatch');
 throwsCode(()=>resolveDuration({durationPreset:'forever'}),'unknown_duration_preset');
 throwsCode(()=>buildPlanSlots({startDate:'2026-12-26',durationDays:7,mealsPerDay:4}),'invalid_meals_per_day');
 throwsCode(()=>buildPlanSlots({startDate:'2026-12-26',durationDays:7,mealsPerDay:2,meals:['lunch']}),
  'meals_per_day_mismatch');
});

test('every shipped ingredient has a food category for category dislikes',()=>{
 for(const ingredient of [...INGREDIENTS,...CATALOG.ingredients])
  assert.ok(INGREDIENT_CATEGORIES[ingredient.id]?.length,`${ingredient.id} categorised`);
 const categoryIds=new Set(FOOD_CATEGORIES.map(c=>c.id));
 for(const cats of Object.values(INGREDIENT_CATEGORIES))
  for(const cat of cats)assert.ok(categoryIds.has(cat));
 assert.deepEqual(expandCategoryDislikes(['legumes'],INGREDIENTS),['fava','lentils']);
 assert.deepEqual(expandCategoryDislikes(['Dairy'],CATALOG.ingredients),['cheese','cottage_cheese','milk','yogurt']);
 throwsCode(()=>expandCategoryDislikes(['candy'],INGREDIENTS),'unknown_disliked_category');
});

test('e2e week: 21 slots, basket holds every ingredient, total within budget, fictional labelled',()=>{
 const r=week();
 assert.equal(r.status,'within_budget');
 assert.equal(r.classification,'feasible');
 assert.equal(r.feasibleWithinBudget,true);
 assert.equal(r.durationDays,7);
 assert.equal(r.plan.length,r.durationDays*r.mealsPerDay);
 assert.deepEqual(r.plan.map(({date,meal})=>({date,meal})),r.requestedSlots);
 assert.ok(r.plan.every(entry=>entry.servings===2));
 assert.ok(r.totalPiasters<=r.budgetPiasters);
 assert.equal(r.remainingPiasters,r.budgetPiasters-r.totalPiasters);
 assert.equal(r.diagnostics.mode,'extended_exact');
 assert.equal(r.diagnostics.searchComplete,true);
 assert.equal(r.minimumFeasiblePiasters,r.totalPiasters);
 // Shopping needs equal the independently recomputed gross need (demo
 // pantry expires before the last slot, so it is reported, not spent).
 const gross=grossNeeds(r.plan);
 assert.deepEqual(Object.fromEntries(r.basket.shoppingNeeds.map(n=>[n.ingredient,n.amount])),
  Object.fromEntries(gross));
 assert.deepEqual(r.basket.pantryUsed,[]);
 assert.deepEqual(r.diagnostics.pantryIgnored.map(l=>l.ingredient),['rice','oil']);
 assertBasketComplete(r);
 assert.equal(r.priceLabel,'fictional');
 assert.equal(r.syntheticOnly,true);
 assert.equal(r.basket.priceLabel,'fictional');
 assert.match(r.disclaimer.en,/fictional/);
 assert.match(r.disclaimer.ar,/خياليين/);
});

test('planned price sources are metadata only; active stores stay fictional fixtures',()=>{
 const r=planMealsWithinBudget({budgetEgp:180,durationDays:2,people:2,mealsPerDay:2,tools:['stove','fridge']});
 assert.deepEqual(PLANNED_PRICE_SOURCES.map(s=>s.id),
  ['amazon','noon','carrefour','kheir_zaman','bim','breadfast','talabat','rabbit','instashop']);
 for(const source of PLANNED_PRICE_SOURCES){
  assert.equal(source.status,'planned_not_integrated');
  assert.equal(source.priceLabel,'fictional_until_approved_source');
 }
 assert.deepEqual(r.priceSources.planned,PLANNED_PRICE_SOURCES);
 assert.deepEqual(r.priceSources.active,
  [{store:'fixture_a',priceLabel:'fictional'},{store:'fixture_b',priceLabel:'fictional'}]);
 const plannedIds=new Set(PLANNED_PRICE_SOURCES.map(s=>s.id));
 for(const cart of r.basket.carts)assert.ok(!plannedIds.has(cart.store));
});

test('dislike by category excludes every dish containing that category',()=>{
 const r=week({dislikedCategories:['legumes']});
 assert.equal(r.status,'within_budget');
 assert.equal(r.plan.length,21);
 const legumes=new Set(expandCategoryDislikes(['legumes'],INGREDIENTS));
 for(const entry of r.plan)
  for(const item of recipeById.get(entry.recipe).items)
   assert.ok(!legumes.has(item.ingredient),`${entry.recipe} has no legume`);
 for(const id of ['fava_plate','rice_lentils','seasoned_rice']){
  const excluded=r.excludedRecipes.find(x=>x.recipe===id);
  assert.ok(excluded.reasons.includes('disliked_category'),id);
 }
 assertBasketComplete(r);
 // Category + tools can honestly leave no menu at all.
 const none=week({dislikedCategories:['legumes','dairy','eggs']});
 assert.equal(none.status,'no_feasible_menu');
 assert.equal(none.classification,'infeasible');
 assert.deepEqual(none.plan,[]);
 assert.equal(none.totalPiasters,null);
 assert.ok(none.diagnostics.missingSlots.length>0);
});

test('dislike by specific dish excludes exactly that dish',()=>{
 const r=week({dislikedDishIds:['potato_pan']});
 assert.equal(r.status,'within_budget');
 assert.ok(r.plan.every(entry=>entry.recipe!=='potato_pan'));
 assert.deepEqual(r.excludedRecipes.find(x=>x.recipe==='potato_pan').reasons,['disliked_dish']);
 assertBasketComplete(r);
 throwsCode(()=>week({dislikedDishIds:['pizza']}),'unknown_disliked_dish');
 throwsCode(()=>week({dislikedCategories:['candy']}),'unknown_disliked_category');
 throwsCode(()=>week({dislikedIngredientIds:['unicorn']}),'unknown_disliked_ingredient');
});

test('tools-only enforcement: recipes never need a tool the kitchen lacks',()=>{
 const ovenOnly=week({mealsPerDay:2,tools:['oven','fridge']});
 assert.equal(ovenOnly.status,'within_budget');
 assert.equal(ovenOnly.plan.length,14);
 assert.deepEqual([...new Set(ovenOnly.plan.map(p=>p.recipe))].sort(),['cheese_bread','oven_potato']);
 assert.ok(ovenOnly.plan.every(entry=>entry.equipment.every(t=>['oven','fridge'].includes(t))));
 const stoveOnly=week();
 assert.ok(stoveOnly.plan.every(entry=>!entry.equipment.includes('oven')));
 assert.deepEqual(stoveOnly.excludedRecipes.find(x=>x.recipe==='oven_potato').details.missingTools,['oven']);
 const noTools=week({tools:[]});
 assert.equal(noTools.status,'no_feasible_menu');
 assert.equal(noTools.classification,'infeasible');
 throwsCode(()=>week({tools:['laser']}),'unknown_tool');
 assert.ok(KNOWN_TOOLS.some(t=>t.id==='air_fryer'));
});

test('honest no-feasible: tiny week budget proves the minimum and the gap',()=>{
 const r=week({budgetEgp:10});
 assert.equal(r.status,'over_budget');
 assert.equal(r.classification,'infeasible');
 assert.equal(r.feasibleWithinBudget,false);
 assert.equal(r.plan.length,21);
 assert.equal(r.minimumFeasiblePiasters,r.totalPiasters);
 assert.equal(r.budgetGapPiasters,r.totalPiasters-1000);
 assert.ok(r.guidance.includes('increase_budget_by_gap'));
 assertBasketComplete(r);
});

test('small scope delegates to the engine with pantry and leftovers intact',()=>{
 const r=planMealsWithinBudget({budgetEgp:180,durationDays:2,people:2,mealsPerDay:2,
  tools:['stove','fridge']});
 assert.equal(r.diagnostics.mode,'engine');
 assert.equal(r.status,'within_budget');
 assert.equal(r.plan.length,4);
 assert.equal(r.totalEgp,'158.00');
 assertBasketComplete(r);
 const byCategory=planMealsWithinBudget({budgetEgp:500,durationDays:2,people:2,mealsPerDay:2,
  tools:['stove','fridge'],dislikedCategories:['legumes'],dislikedDishIds:['eggs_plate']});
 assert.equal(byCategory.status,'within_budget');
 assert.ok(byCategory.plan.every(entry=>!['fava_plate','rice_lentils','seasoned_rice','eggs_plate']
  .includes(entry.recipe)));
 assertBasketComplete(byCategory);
});

test('people count scales servings and needs; pantry valid through the end is deducted once',()=>{
 const one=week({people:1,allowTwoStores:false});
 const two=week({people:2,allowTwoStores:false});
 assert.ok(one.plan.every(entry=>entry.servings===1));
 assert.ok(one.totalPiasters<=two.totalPiasters);
 const withPantry=week({allowTwoStores:false,pantry:[{ingredient:'rice',amount:300,unit:'g',expiresOn:'2027-01-05'}]});
 const riceNeed=r=>r.basket.shoppingNeeds.find(n=>n.ingredient==='rice')?.amount??0;
 assert.deepEqual(withPantry.basket.pantryUsed,[{ingredient:'rice',amount:300,unit:'g'}]);
 // The optimiser may pick a different menu once rice is partly free, so
 // pin the identity shopping = gross - pantryUsed, not a fixed delta.
 assert.equal(riceNeed(withPantry),grossNeeds(withPantry.plan).get('rice')-300);
 assert.ok(withPantry.totalPiasters<=two.totalPiasters);
 assertBasketComplete(withPantry);
 throwsCode(()=>week({people:0}),'invalid_people');
 throwsCode(()=>week({budgetPiasters:100,budgetEgp:2}),'budget_mismatch');
 throwsCode(()=>planMealsWithinBudget({durationPreset:'one_week'}),'invalid_budget');
});

test('declared allergy mirrors the engine unknown-allergen policy in extended mode',()=>{
 const r=week({allergies:['egg']});
 assert.equal(r.status,'no_feasible_menu');
 const reasons=Object.fromEntries(r.excludedRecipes.map(x=>[x.recipe,x.reasons]));
 assert.ok(reasons.eggs_plate.includes('allergen'));
 assert.ok(reasons.fava_plate.includes('unknown_allergen')); // unspecified oil
 assert.ok(!r.excludedRecipes.some(x=>x.recipe==='cheese_bread'));
});

test('custom categories fail closed; explicit dish category is honoured',()=>{
 const ingredients=[
  {id:'rice',unit:'g',allergens:[],categories:['grains_bread']},
  {id:'mystery',unit:'g',allergens:[]},
  {id:'chili',unit:'g',allergens:[],category:'spices_seasoning'},
 ];
 const recipes=[
  {id:'plain_rice',meals:['lunch'],equipment:['stove'],servings:2,items:[{ingredient:'rice',amount:200,unit:'g'}]},
  {id:'mystery_rice',meals:['lunch'],equipment:['stove'],servings:2,
   items:[{ingredient:'rice',amount:100,unit:'g'},{ingredient:'mystery',amount:50,unit:'g'}]},
  {id:'hot_rice',meals:['lunch'],equipment:['stove'],servings:2,categories:['spicy'],
   items:[{ingredient:'rice',amount:150,unit:'g'},{ingredient:'chili',amount:5,unit:'g'}]},
 ];
 const filtered=filterRecipesForCoreFlow({ingredients,recipes,tools:['stove'],
  dislikedCategories:['spicy']});
 // 'spicy' dislike excludes hot_rice by dish category and also fails
 // closed on the uncategorised mystery ingredient.
 assert.deepEqual(filtered.eligible.map(r=>r.id),['plain_rice']);
 assert.ok(filtered.excluded.find(x=>x.recipe==='hot_rice').reasons.includes('disliked_category'));
 assert.ok(filtered.excluded.find(x=>x.recipe==='mystery_rice').reasons.includes('unknown_category'));
 const failClosed=filterRecipesForCoreFlow({ingredients,recipes,tools:['stove'],
  dislikedCategories:['legumes']});
 const mystery=failClosed.excluded.find(x=>x.recipe==='mystery_rice');
 assert.ok(mystery.reasons.includes('unknown_category'));
 assert.deepEqual(mystery.details.uncategorisedIngredients,['mystery']);
});

test('large menu space: greedy result is labelled unproven, never fake-infeasible',()=>{
 const ingredients=[{id:'rice',unit:'g',allergens:[]}];
 const recipes=[];
 for(const meal of ['breakfast','lunch','dinner'])
  for(let i=0;i<6;i++)recipes.push({id:`${meal}_${i}`,meals:[meal],equipment:['stove'],servings:2,
   items:[{ingredient:'rice',amount:100+i*10,unit:'g'}]});
 const stores=[{id:'fixture_big',minimumPiasters:0,deliveryPiasters:0,offers:[
  {ingredient:'rice',packAmount:10000,unit:'g',pricePiasters:100000,stockPacks:100,
   observedOn:'2026-12-26',validThrough:'2027-01-31'}]}];
 const base={durationPreset:'one_week',people:2,mealsPerDay:3,tools:['stove'],
  ingredients,recipes,stores,pantry:[],asOf:'2026-12-26',allowTwoStores:false};
 const within=planMealsWithinBudget({...base,budgetPiasters:200000});
 assert.equal(within.status,'within_budget');
 assert.equal(within.plan.length,21);
 assert.equal(within.diagnostics.mode,'extended_greedy');
 assert.equal(within.diagnostics.searchComplete,false);
 assert.equal(within.minimumFeasiblePiasters,null);
 assertBasketComplete(within);
 // Pack rounding makes the found basket 100000 while the prorated lower
 // bound is 21000: a 50000 budget is unproven either way, say so.
 const unproven=planMealsWithinBudget({...base,budgetPiasters:50000});
 assert.equal(unproven.status,'no_plan_found_within_budget');
 assert.equal(unproven.classification,'not_computable');
 assert.equal(unproven.lowerBoundPiasters,21000);
 assert.equal(unproven.budgetGapPiasters,null);
 assert.equal(unproven.diagnostics.foundOverByPiasters,50000);
 // Below the lower bound, over-budget is proven (exact gap still is not).
 const proven=planMealsWithinBudget({...base,budgetPiasters:10000});
 assert.equal(proven.status,'over_budget');
 assert.equal(proven.classification,'infeasible');
 assert.equal(proven.lowerBoundPiasters,21000);
 assert.equal(proven.budgetGapPiasters,null);
});

test('month with fixture stock is honestly not computable, not fake-infeasible',()=>{
 const r=planMealsWithinBudget({budgetEgp:5000,durationPreset:'one_month',people:4,
  mealsPerDay:3,tools:['stove','oven','fridge']});
 assert.equal(r.requestedSlots.length,90);
 assert.equal(r.diagnostics.searchComplete,false);
 assert.equal(r.classification,'not_computable');
 assert.notEqual(r.status,'within_budget');
});

test('deterministic and does not mutate caller input',()=>{
 const input={budgetEgp:1000,durationPreset:'one_week',people:2,mealsPerDay:3,
  tools:['stove','fridge'],dislikedCategories:['dairy'],dislikedDishIds:['eggs_plate']};
 const snapshot=structuredClone(input);
 const a=planMealsWithinBudget(input);
 const b=planMealsWithinBudget(structuredClone(input));
 assert.deepEqual(a,b);
 assert.deepEqual(input,snapshot);
 assert.ok(a.plan.every(entry=>entry.recipe!=='cheese_bread'&&entry.recipe!=='eggs_plate'));
});
