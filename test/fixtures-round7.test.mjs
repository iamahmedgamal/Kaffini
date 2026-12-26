import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {INGREDIENTS,RECIPES,demoInput} from '../src/fixtures.mjs';
import {CATALOG} from '../src/catalog-data.mjs';
import {solveMealBudget} from '../src/engine.mjs';

const fixtures=JSON.parse(fs.readFileSync(new URL('../data/synthetic-fixtures.json',import.meta.url)));
// Same folds the web recipe search applies, so these tests prove fixture
// names are findable by the terms a user would actually type.
const fold=value=>String(value??'').normalize('NFKD').replace(/[\u064B-\u065F\u0670\u0640\u0300-\u036F]/g,'').replace(/[إأآٱ]/g,'ا').replace(/ة/g,'ه').replace(/ى/g,'ي').replace(/ؤ/g,'و').replace(/ئ/g,'ي').replace(/\u0621/g,'').replace(/\u06CC/g,'ي').replace(/\u06A9/g,'ك').toLowerCase().replace(/[^\p{L}\p{N}]+/gu,' ').trim();
const byId=new Map(INGREDIENTS.map(i=>[i.id,i]));
const dayMs=86_400_000;

test('shared ingredient ids carry the exact catalog name, unit, and allergen declaration',()=>{
 for(const ingredient of INGREDIENTS){
  const catalog=CATALOG.ingredients.find(i=>i.id===ingredient.id);
  if(!catalog){assert.equal(ingredient.id,'spice_mix','only the unspecified seasoning is fixture-only');continue}
  assert.deepEqual(
   {ar:ingredient.ar,en:ingredient.en,unit:ingredient.unit,allergens:ingredient.allergens},
   {ar:catalog.ar,en:catalog.en,unit:catalog.unit,allergens:catalog.allergens},
   ingredient.id);
 }
 // The two declarations that used to be weaker than the catalog:
 assert.deepEqual(byId.get('fava').allergens,['fava']);
 assert.equal(byId.get('oil').allergens,null,'unspecified oil allergens are unknown, not none');
 assert.equal(byId.get('spice_mix').allergens,null);
});

test('declared allergies exclude fava and unknown-allergen recipes in the priced demo',()=>{
 const breakfast=[{date:'2026-12-26',meal:'breakfast'}];
 for(const allergy of ['fava','sesame','egg']){
  const r=solveMealBudget(demoInput({allergies:[allergy],slots:breakfast}));
  assert.equal(r.status,'within_budget',allergy);
  assert.deepEqual(r.best.plan.map(p=>p.recipe),['cheese_bread'],allergy);
 }
 // Milk leaves no breakfast: cheese declares milk, the rest use
 // unknown-allergen oil. Unknown is never treated as safe.
 assert.equal(solveMealBudget(demoInput({allergies:['milk'],slots:breakfast})).status,'no_feasible_menu');
 // Every fixture lunch uses oil or unspecified seasoning, so any declared
 // allergy makes the full demo honestly infeasible, as in the catalog.
 assert.equal(solveMealBudget(demoInput({allergies:['sesame']})).status,'no_feasible_menu');
 assert.equal(solveMealBudget(demoInput()).minimumFeasiblePiasters,15800,'default demo unchanged');
});

test('fixture names are searchable in Arabic and English by catalog terms',()=>{
 const ingredientHaystack=fold(INGREDIENTS.map(i=>i.ar+' '+i.en).join(' '));
 for(const term of ['عدس بني','أرز أبيض','زيت نباتي','جبنة بيضا سادة','فول مطبوخ ومصفى','brown lentils','dry white rice','plain white cheese','vegetable oil'])
  assert.ok(ingredientHaystack.includes(fold(term)),term);
 // Recipe haystacks (name + ingredient names, as web search builds them)
 // find each recipe by its main ingredient in either language.
 const haystack=r=>fold([r.ar,r.en,...r.items.flatMap(x=>[byId.get(x.ingredient).ar,byId.get(x.ingredient).en])].join(' '));
 const find=term=>RECIPES.filter(r=>haystack(r).includes(fold(term))).map(r=>r.id);
 assert.deepEqual(find('بطاطس').sort(),['oven_potato','potato_pan']);
 assert.deepEqual(find('lentils').sort(),['rice_lentils','seasoned_rice']);
 assert.deepEqual(find('جبنة'),['cheese_bread']);
 assert.deepEqual(find('eggs'),['eggs_plate']);
 // No two fixture names collide after search folding.
 for(const list of [INGREDIENTS,RECIPES])for(const lang of ['ar','en'])
  assert.equal(new Set(list.map(x=>fold(x[lang]))).size,list.length,lang);
});

test('per-serving fixture amounts stay in a home-batch range',()=>{
 for(const recipe of RECIPES)for(const entryItem of recipe.items){
  const perServing=entryItem.amount/recipe.servings;
  assert.ok(perServing>0&&perServing<={g:500,ml:60,unit:6}[entryItem.unit],recipe.id+':'+entryItem.ingredient);
 }
 const seasoned=RECIPES.find(r=>r.id==='seasoned_rice');
 assert.ok(seasoned.items.find(i=>i.ingredient==='spice_mix').amount/seasoned.servings<=2,'seasoning per serving');
});

test('demo stores are fictional, complete, fresh, and realistically varied',()=>{
 const input=demoInput(),lastSlot=input.slots.at(-1).date;
 assert.deepEqual(input.stores.map(s=>s.id),['fixture_a','fixture_b']);
 const stocks=new Set(),observed=new Set(),packSizes=new Map();
 for(const store of input.stores){
  assert.ok(store.minimumPiasters>0&&store.deliveryPiasters>=0&&store.deliveryPiasters<store.minimumPiasters,store.id);
  assert.deepEqual(store.offers.map(o=>o.ingredient).sort(),INGREDIENTS.map(i=>i.id).sort(),store.id+' offers every ingredient once');
  for(const entryOffer of store.offers){
   const ingredient=byId.get(entryOffer.ingredient);
   assert.equal(entryOffer.unit,ingredient.unit);
   assert.ok(Number.isSafeInteger(entryOffer.pricePiasters)&&entryOffer.pricePiasters>0);
   assert.ok(Number.isSafeInteger(entryOffer.stockPacks)&&entryOffer.stockPacks>=1,'default demo stays in stock');
   assert.ok(entryOffer.observedOn<=input.asOf&&Date.parse(input.asOf)-Date.parse(entryOffer.observedOn)<=input.maxPriceAgeDays*dayMs,'fresh: '+entryOffer.ingredient);
   assert.ok(entryOffer.validThrough>=lastSlot,'valid through last slot: '+entryOffer.ingredient);
   // Broad fictional unit-price sanity bands catch decimal-point typos
   // without pretending these invented prices track any market.
   const per100=entryOffer.pricePiasters/entryOffer.packAmount*100;
   if(entryOffer.unit==='unit')assert.ok(per100/100>=100&&per100/100<=1000,entryOffer.ingredient+' per unit');
   else assert.ok(per100>=50&&per100<=3000,entryOffer.ingredient+' per 100'+entryOffer.unit);
   stocks.add(entryOffer.stockPacks);observed.add(entryOffer.observedOn);
   if(!packSizes.has(entryOffer.ingredient))packSizes.set(entryOffer.ingredient,new Set());
   packSizes.get(entryOffer.ingredient).add(entryOffer.packAmount);
  }
 }
 assert.ok(stocks.size>3,'stock is not one uniform number');
 assert.ok(observed.size>1,'observation dates are staggered');
 assert.ok([...packSizes.values()].some(sizes=>sizes.size>1),'pack sizes differ between stores somewhere');
 // Neither invented store dominates: each is unit-cheapest for something,
 // so single-vs-split comparison remains a real decision.
 const unitPrice=(store,id)=>{const o=store.offers.find(x=>x.ingredient===id);return o.pricePiasters/o.packAmount};
 for(const store of input.stores){
  const other=input.stores.find(s=>s!==store);
  assert.ok(INGREDIENTS.some(i=>unitPrice(store,i.id)<unitPrice(other,i.id)),store.id+' cheapest somewhere');
  assert.ok(INGREDIENTS.some(i=>unitPrice(store,i.id)>unitPrice(other,i.id)),store.id+' not cheapest everywhere');
 }
 const solved=solveMealBudget(input);
 assert.equal(solved.best.carts.length,1);
 assert.ok(solved.best.comparison.twoStorePiasters>solved.best.comparison.singlePiasters,'split is compared, not forced');
});

test('demoInput hands out isolated clones of stores, pantry, and slots',()=>{
 const first=demoInput();
 first.stores[0].offers[0].pricePiasters=1;first.pantry[0].amount=1;first.slots[0].date='2026-01-01';
 const second=demoInput();
 assert.notEqual(second.stores[0].offers[0].pricePiasters,1);
 assert.equal(second.pantry[0].amount,300);
 assert.equal(second.slots[0].date,'2026-12-26');
 assert.deepEqual(demoInput(),second,'deterministic default');
});

test('synthetic fixture file is labelled fictional and synced to the catalog',()=>{
 assert.equal(fixtures.dataMode,'synthetic_only_no_market_prices');
 assert.equal(fixtures.fictional,true);
 assert.match(fixtures.priceBasis,/not_market_prices/);
 assert.match(fixtures.storeBasis,/no_real_retailer/);
 assert.equal(new Set(fixtures.cases.map(c=>c.name)).size,fixtures.cases.length,'case names unique');
 for(const fixtureCase of fixtures.cases){
  const model=fixtureCase.model;
  // Every embedded ingredient/recipe is an exact catalog copy: no stale
  // titles, steps, or allergen declarations hiding in fixture cases.
  for(const ingredient of model.ingredients)
   assert.deepEqual(ingredient,CATALOG.ingredients.find(i=>i.id===ingredient.id),fixtureCase.name+':'+ingredient.id);
  for(const recipe of model.recipes)
   assert.deepEqual(recipe,CATALOG.recipes.find(r=>r.id===recipe.id),fixtureCase.name+':'+recipe.id);
  const known=new Map(model.ingredients.map(i=>[i.id,i]));
  for(const store of model.stores){
   assert.equal(store.id,'synthetic_only','no retailer-looking store ids');
   for(const entryOffer of store.offers){
    assert.ok(known.has(entryOffer.ingredient),fixtureCase.name+':'+entryOffer.ingredient);
    assert.equal(entryOffer.unit,known.get(entryOffer.ingredient).unit);
    assert.equal(entryOffer.pricePiasters%100,0,'invented round-number prices stay visibly invented');
    assert.ok(entryOffer.observedOn<=entryOffer.validThrough);
   }
  }
  const actual=solveMealBudget(model);
  for(const [key,value] of Object.entries(fixtureCase.expected))assert.deepEqual(actual[key],value,fixtureCase.name+':'+key);
 }
});

test('synthetic cases cover delivery, stale, out-of-stock, and minimum-blocked offers',()=>{
 const byName=new Map(fixtures.cases.map(c=>[c.name,c]));
 const delivery=byName.get('fictional delivery and minimum exact');
 assert.ok(delivery&&delivery.model.stores[0].deliveryPiasters>0&&delivery.model.stores[0].minimumPiasters>0);
 assert.equal(delivery.expected.minimumFeasiblePiasters,2900,'2200 packs + 700 fictional delivery');
 const stale=byName.get('stale fictional price not computable');
 assert.ok(stale.model.stores[0].offers.every(o=>Date.parse(stale.model.asOf)-Date.parse(o.observedOn)>stale.model.maxPriceAgeDays*dayMs));
 assert.equal(solveMealBudget(stale.model).diagnostics.unavailableOffers[0].reason,'stale_price');
 const outOfStock=byName.get('out of stock fictional offer infeasible');
 assert.ok(outOfStock.model.stores[0].offers.some(o=>o.stockPacks===0));
 assert.equal(solveMealBudget(outOfStock.model).diagnostics.unavailableOffers[0].reason,'out_of_stock');
 const blocked=byName.get('fictional minimum order blocks checkout');
 assert.ok(blocked.model.stores[0].minimumPiasters>2200,'minimum above the 2200 pack subtotal');
 assert.equal(solveMealBudget(blocked.model).status,'no_priced_plan');
 // Lean new cases: only ingredients their recipe uses, no unused rows.
 for(const fixtureCase of [delivery,stale,outOfStock,blocked]){
  const used=new Set(fixtureCase.model.recipes.flatMap(r=>r.items.map(i=>i.ingredient)));
  assert.deepEqual(fixtureCase.model.ingredients.map(i=>i.id).sort(),[...used].sort(),fixtureCase.name);
 }
});
