/**
 * Bounded deterministic meal budgeting; no network calls, user data, nutrition claims or real prices.
 * Cost is integer piasters (1 EGP = 100 piasters). Quantities canonical integer g, ml or unit.
 */
const MEALS=['breakfast','lunch','dinner'];
const DAY=86_400_000;
const fail=message=>{throw new TypeError(message)};
const safeInt=(n,label,min=0,max=Number.MAX_SAFE_INTEGER)=>{if(!Number.isSafeInteger(n)||n<min||n>max)fail(label);return n};
const dateMs=value=>{if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(value))fail('invalid_date');const v=Date.parse(value+'T00:00:00Z');if(!Number.isFinite(v)||new Date(v).toISOString().slice(0,10)!==value)fail('invalid_date');return v};
const unitFactors={g:['g',1],kg:['g',1000],ml:['ml',1],l:['ml',1000],unit:['unit',1]};
export function normalizeQuantity(amount,unit){
 if(typeof amount!=='number'||!Number.isFinite(amount)||amount<0||!unitFactors[unit])fail('invalid_quantity');
 const [canonical,factor]=unitFactors[unit],quantity=amount*factor;
 if(Math.abs(quantity-Math.round(quantity))>1e-7)fail('fractional_canonical_quantity');
 return {amount:safeInt(Math.round(quantity),'invalid_quantity',0,1_000_000_000),unit:canonical};
}
export function egpToPiasters(egp){if(typeof egp!=='number'||!Number.isFinite(egp)||egp<0)fail('invalid_money');const x=egp*100;if(Math.abs(x-Math.round(x))>1e-6)fail('fractional_piaster');return safeInt(Math.round(x),'invalid_money',0,100_000_000)}
export function formatEgp(p){safeInt(p,'invalid_money');return (p/100).toFixed(2)}
function idCheck(id){if(typeof id!=='string'||! /^[a-z][a-z0-9_-]{0,39}$/.test(id))fail('invalid_id');return id}
function uniqueBy(items,field,max){if(!Array.isArray(items)||items.length>max)fail('invalid_'+field);const m=new Map();for(const x of items){if(!x||typeof x!=='object')fail('invalid_'+field);const k=idCheck(x[field]);if(m.has(k))fail('duplicate_'+field);m.set(k,x)}return m}
function strSet(values,label,max=30){if(!Array.isArray(values)||values.length>max||values.some(x=>typeof x!=='string'||!x.trim()))fail('invalid_'+label);return new Set(values.map(x=>x.trim().toLowerCase()))}
function quantity(entry,ingredient){
 const q=normalizeQuantity(entry.amount,entry.unit);if(q.unit!==ingredient.unit||q.amount<=0)fail('unit_mismatch');return q.amount;
}
function validModel(input){
 const asOf=dateMs(input.asOf),maxAge=safeInt(input.maxPriceAgeDays??3,'invalid_max_age',0,30);
 const people=safeInt(input.people,'invalid_people',1,12),budget=safeInt(input.budgetPiasters,'invalid_budget',0,100_000_000);
 const ingredients=uniqueBy(input.ingredients,'id',40),recipes=uniqueBy(input.recipes,'id',12),stores=uniqueBy(input.stores,'id',5);
 const allergy=strSet(input.allergies??[],'allergies'),dislike=strSet(input.dislikes??[],'dislikes'),equipment=strSet(input.equipment??[],'equipment');
 for(const i of ingredients.values()){if(!['g','ml','unit'].includes(i.unit))fail('invalid_ingredient_unit');if(i.allergens!==null)strSet(i.allergens,'ingredient_allergens')}
 const slots=(input.slots??[]).map(x=>({date:x.date,ts:dateMs(x.date),meal:x.meal})).sort((a,b)=>a.ts-b.ts||MEALS.indexOf(a.meal)-MEALS.indexOf(b.meal));
 if(!slots.length||slots.length>6||slots.some(x=>!MEALS.includes(x.meal)||x.ts<asOf||x.ts>asOf+6*DAY)||new Set(slots.map(x=>x.date+':'+x.meal)).size!==slots.length)fail('invalid_slots');
 const eligible=new Map(),exclusions=[];
 for(const r of recipes.values()){
  safeInt(r.servings,'invalid_servings',1,12);safeInt(r.leftoverDays??0,'invalid_leftover_days',0,1);
  const needs=strSet(r.equipment??[],'recipe_equipment'),meals=strSet(r.meals,'recipe_meals');
  if([...meals].some(m=>!MEALS.includes(m))||!r.items?.length||r.items.length>15)fail('invalid_recipe');
  const items=new Map();let blocked='';
  for(const item of r.items){const i=ingredients.get(item.ingredient);if(!i)fail('unknown_recipe_ingredient');if(items.has(i.id))fail('duplicate_recipe_ingredient');items.set(i.id,quantity(item,i));
   if(dislike.has(i.id))blocked=blocked||'dislike';
   if(allergy.size){if(i.allergens===null)blocked=blocked||'unknown_allergen';else if(i.allergens.some(a=>allergy.has(a.toLowerCase().trim())))blocked=blocked||'allergen'}
  }
  if([...needs].some(x=>!equipment.has(x)))blocked=blocked||'equipment';
  if(blocked)exclusions.push({recipe:r.id,reason:blocked});else eligible.set(r.id,{...r,meals,items});
 }
 const pantry=[];
 for(const x of input.pantry??[]){
  if(pantry.length>=60)fail('too_many_pantry_lots');
  const i=ingredients.get(x.ingredient);if(!i)fail('unknown_pantry_ingredient');const expires=dateMs(x.expiresOn);
  pantry.push({ingredient:i.id,amount:quantity(x,i),expiresOn:x.expiresOn,expires});
 }
 const catalog=new Map(),unavailable=[];
 for(const store of stores.values()){
  safeInt(store.minimumPiasters,'invalid_minimum',0,100_000_000);safeInt(store.deliveryPiasters,'invalid_delivery',0,100_000_000);
  const offers=new Map(), seen=new Set();
  for(const x of store.offers??[]){
   if(seen.has(x.ingredient))fail('duplicate_store_offer');seen.add(x.ingredient);
   const i=ingredients.get(x.ingredient);if(!i)fail('unknown_offer_ingredient');
   if(x.packAmount==null||x.unit==null||x.pricePiasters==null||!x.observedOn||!x.validThrough){unavailable.push({store:store.id,ingredient:i.id,reason:'incomplete_offer'});continue}
   const pack=quantity({amount:x.packAmount,unit:x.unit},i),price=safeInt(x.pricePiasters,'invalid_price',1,100_000_000),observed=dateMs(x.observedOn),expiry=dateMs(x.validThrough);
   if(expiry<observed)fail('invalid_offer_date_range');
   const stock=x.stockPacks==null?null:safeInt(x.stockPacks,'invalid_stock',0,100_000);
   let reason=null;
   if(observed>asOf)reason='future_price';
   else if(expiry<asOf)reason='expired_price';
   else if(asOf-observed>maxAge*DAY)reason='stale_price';
   else if(stock===null)reason='unknown_stock';
   else if(stock===0)reason='out_of_stock';
   if(reason)unavailable.push({store:store.id,ingredient:i.id,reason});
   else offers.set(i.id,{ingredient:i.id,packAmount:pack,unit:i.unit,pricePiasters:price,stockPacks:stock,observedOn:x.observedOn,validThrough:x.validThrough});
  }
  catalog.set(store.id,{id:store.id,minimumPiasters:store.minimumPiasters,deliveryPiasters:store.deliveryPiasters,offers,seen});
 }
 return {asOf,maxAge,people,budget,ingredients,eligible,slots,pantry,catalog,exclusions,unavailable,equipment,allowTwoStores:input.allowTwoStores===true};
}
const add=(m,k,n)=>m.set(k,(m.get(k)||0)+n);
function prepareNeed(model,choices){
 const lots=model.pantry.map(x=>({...x})).sort((a,b)=>a.expires-b.expires),leftovers=[],shopping=new Map(),pantryUsed=new Map(),plan=[];
 for(let n=0;n<choices.length;n++){
  const r=choices[n],slot=model.slots[n];
  // Only previously cooked portions explicitly reusable in this synthetic model.
  let remaining=model.people,reused=0;
  for(const lot of leftovers){
   if(lot.recipe!==r.id||lot.expires<slot.ts||!lot.servings)continue;
   const used=Math.min(remaining,lot.servings);lot.servings-=used;remaining-=used;reused+=used;if(remaining===0)break;
  }
  const batches=Math.ceil(remaining/r.servings);
  if(batches){
   const made=batches*r.servings,surplus=made-remaining;
   if(surplus&&r.leftoverDays>0&&model.equipment.has('fridge'))leftovers.push({recipe:r.id,servings:surplus,expires:slot.ts+r.leftoverDays*DAY});
   for(const [ingredient,perBatch] of r.items){
    let amount=perBatch*batches;
    for(const lot of lots){
     if(lot.ingredient!==ingredient||lot.expires<slot.ts||lot.amount<=0)continue;
     const used=Math.min(amount,lot.amount);lot.amount-=used;amount-=used;add(pantryUsed,ingredient,used);if(amount===0)break;
    }
    if(amount)add(shopping,ingredient,amount);
   }
  }
  plan.push({date:slot.date,meal:slot.meal,recipe:r.id,servings:model.people,batches,reusedServings:reused,newServings:remaining});
 }
 return {plan,shopping,pantryUsed,leftoverServings:sum(leftovers.filter(x=>x.expires>=model.slots.at(-1).ts).map(x=>x.servings))};
}
const sum=arr=>arr.reduce((a,b)=>a+b,0);
function offerLine(store,ingredient,need){
 const item=store.offers.get(ingredient);if(!item)return null;
 const packs=Math.ceil(need/item.packAmount);if(packs>item.stockPacks)return null;
 const cost=packs*item.pricePiasters;if(!Number.isSafeInteger(cost))return null;
 return {...item,need,packs,bought:packs*item.packAmount,unused:packs*item.packAmount-need,costPiasters:cost};
}
function cart(store,lines){
 if(!lines.length)return null;const subtotal=sum(lines.map(x=>x.costPiasters));if(subtotal<store.minimumPiasters)return null;
 return {store:store.id,lines,subtotalPiasters:subtotal,deliveryPiasters:store.deliveryPiasters,minimumPiasters:store.minimumPiasters,totalPiasters:subtotal+store.deliveryPiasters};
}
function optimizeCarts(model,shopping,counter){
 const items=[...shopping].sort(([a],[b])=>a.localeCompare(b)),stores=[...model.catalog.values()].sort((a,b)=>a.id.localeCompare(b));
 if(!items.length)return {single:{totalPiasters:0,carts:[]},split:null};
 let single=null,split=null;
 const lower=(a,b)=>!a||b.totalPiasters<a.totalPiasters?b:a;
 for(const store of stores){const lines=items.map(([id,q])=>offerLine(store,id,q));if(lines.some(x=>!x))continue;const c=cart(store,lines);if(c)single=lower(single,{totalPiasters:c.totalPiasters,carts:[c]});}
 if(model.allowTwoStores){
  for(let a=0;a<stores.length;a++)for(let b=a+1;b<stores.length;b++){
   const A=stores[a],B=stores[b],options=items.map(([id,q])=>[offerLine(A,id,q),offerLine(B,id,q)]);
   if(options.some(x=>!x[0]&&!x[1]))continue;
   function walk(i,left,right){
    if(++counter.nodes>250_000){counter.limited=true;return}
    if(counter.limited)return;
    if(i===options.length){const c=cart(A,left),d=cart(B,right);if(c&&d)split=lower(split,{totalPiasters:c.totalPiasters+d.totalPiasters,carts:[c,d]});return}
    const [x,y]=options[i];if(x)walk(i+1,[...left,x],right);if(y)walk(i+1,left,[...right,y]);
   }
   walk(0,[],[]);if(counter.limited)return {single,split};
  }
 }
 return {single,split};
}
const rank=(a,b)=>a.totalPiasters-b.totalPiasters||a.plan.map(x=>x.recipe).join('|').localeCompare(b.plan.map(x=>x.recipe).join('|'))||a.carts.length-b.carts.length;
function recordTop(list,c){list.push(c);list.sort(rank);if(list.length>3)list.pop()}
export function solveMealBudget(input){
 const m=validModel(input),bySlot=m.slots.map(s=>[...m.eligible.values()].filter(r=>r.meals.has(s.meal)).sort((a,b)=>a.id.localeCompare(b.id)));
 const diagnostics={excludedRecipes:m.exclusions,unavailableOffers:m.unavailable,missingSlots:m.slots.filter((_,i)=>!bySlot[i].length).map(({date,meal})=>({date,meal})),evaluatedMenus:0,splitNodes:0,searchComplete:true};
 const base={asOf:input.asOf,budgetPiasters:m.budget,people:m.people,requestedSlots:m.slots.map(({date,meal})=>({date,meal})),diagnostics,syntheticOnly:true};
 if(diagnostics.missingSlots.length)return {...base,status:'no_feasible_menu',classification:'infeasible',minimumFeasiblePiasters:null,alternatives:[],guidance:['change_equipment_or_meal_scope','never_relax_allergy']};
 const counter={nodes:0,limited:false},top=[];let bestSingle=null,bestSplit=null;
 const missingIngredients=new Set();let missingInputs=false;
 const unknownOfferReasons=new Set(['incomplete_offer','future_price','expired_price','stale_price','unknown_stock']);
 function evaluate(choices){
  if(diagnostics.evaluatedMenus>=20_000){counter.limited=true;return}
  diagnostics.evaluatedMenus++;
  const p=prepareNeed(m,choices);const priced=optimizeCarts(m,p.shopping,counter);
  const details={plan:p.plan,pantryUsed:[...p.pantryUsed].map(([ingredient,amount])=>({ingredient,amount,unit:m.ingredients.get(ingredient).unit})),shoppingNeeds:[...p.shopping].map(([ingredient,amount])=>({ingredient,amount,unit:m.ingredients.get(ingredient).unit})),leftoverServings:p.leftoverServings};
  if(priced.single){const c={...details,...priced.single};if(!bestSingle||rank(c,bestSingle)<0)bestSingle=c}
  if(priced.split){const c={...details,...priced.split};if(!bestSplit||rank(c,bestSplit)<0)bestSplit=c}
  const best=priced.single&&priced.split?(priced.single.totalPiasters<=priced.split.totalPiasters?priced.single:priced.split):priced.single||priced.split;
  if(best)recordTop(top,{...details,...best,comparison:{singlePiasters:priced.single?.totalPiasters??null,twoStorePiasters:priced.split?.totalPiasters??null}});
  else for(const [id,q] of p.shopping){
   if(![...m.catalog.values()].some(s=>offerLine(s,id,q)))missingIngredients.add(id);
   if(!m.catalog.size||[...m.catalog.values()].some(s=>!s.seen.has(id))||m.unavailable.some(x=>x.ingredient===id&&unknownOfferReasons.has(x.reason)))missingInputs=true;
  }
 }
 function menus(i,choices){if(counter.limited)return;if(i===bySlot.length){evaluate(choices);return}for(const r of bySlot[i]){menus(i+1,[...choices,r]);if(counter.limited)break}}
 menus(0,[]);
 diagnostics.splitNodes=counter.nodes;diagnostics.searchComplete=!counter.limited;diagnostics.missingIngredients=[...missingIngredients].sort();diagnostics.missingInputs=missingInputs;
 const best=top[0]??null;
 const out={...base,best,bestSingle,bestSplit,alternatives:top.slice(1),minimumFeasiblePiasters:counter.limited?null:best?.totalPiasters??null};
 if(counter.limited)return {...out,status:'search_limited',classification:'not_computable',guidance:['reduce_meal_scope','no_proven_minimum']};
 if(!best)return {...out,status:'no_priced_plan',classification:missingInputs?'not_computable':'infeasible',guidance:['verify_prices_stock_and_minimums','change_equipment_or_meal_scope','never_relax_allergy']};
 const extra=Math.max(0,best.totalPiasters-m.budget);
 return {...out,status:extra?'over_budget':'within_budget',classification:extra?'infeasible':'feasible',budgetGapPiasters:extra,guidance:extra?['increase_budget_by_gap','provide_verified_pantry_or_reduce_meal_scope','never_relax_allergy']:[]};
}
