/**
 * Bounded deterministic meal budgeting; no network calls, user data, nutrition claims or real prices.
 * Cost is integer piasters (1 EGP = 100 piasters). Quantities canonical integer g, ml or unit.
 */
const MEALS=['breakfast','lunch','dinner'];
const DAY=86_400_000;
// Every rejection is a TypeError whose message and .code are the same stable machine-readable code.
const fail=code=>{const error=new TypeError(code);error.code=code;throw error};
const isRecord=value=>value!==null&&typeof value==='object'&&!Array.isArray(value);
const opt=(value,fallback)=>value===undefined?fallback:value;
// Locale-independent ordering: compare Unicode code points, never localeCompare (host/ICU dependent).
const compareCodePoints=(a,b)=>{const x=[...a],y=[...b];for(let i=0;i<Math.min(x.length,y.length);i++){const d=x[i].codePointAt(0)-y[i].codePointAt(0);if(d)return d}return x.length-y.length};
const compareSequences=(a,b)=>{for(let i=0;i<Math.min(a.length,b.length);i++){const d=compareCodePoints(a[i],b[i]);if(d)return d}return a.length-b.length};
// Normalize -0 to 0: piasters/quantities have one zero, so results deep-equal across -0/0 inputs.
const safeInt=(n,label,min=0,max=Number.MAX_SAFE_INTEGER)=>{if(!Number.isSafeInteger(n)||n<min||n>max)fail(label);return n===0?0:n};
const dateMs=value=>{if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(value))fail('invalid_date');const v=Date.parse(value+'T00:00:00Z');if(!Number.isFinite(v)||new Date(v).toISOString().slice(0,10)!==value)fail('invalid_date');return v};
// Map lookup only: inherited names like 'constructor' or '__proto__' are not units.
const unitFactors=new Map([['g',['g',1]],['kg',['g',1000]],['ml',['ml',1]],['l',['ml',1000]],['unit',['unit',1]]]);
export function normalizeQuantity(amount,unit){
 const entry=typeof unit==='string'?unitFactors.get(unit):undefined;
 if(typeof amount!=='number'||!Number.isFinite(amount)||amount<0||!entry)fail('invalid_quantity');
 const [canonical,factor]=entry,quantity=amount*factor;
 if(Math.abs(quantity-Math.round(quantity))>1e-7)fail('fractional_canonical_quantity');
 return {amount:safeInt(Math.round(quantity),'invalid_quantity',0,1_000_000_000),unit:canonical};
}
export function egpToPiasters(egp){if(typeof egp!=='number'||!Number.isFinite(egp)||egp<0)fail('invalid_money');const x=egp*100;if(Math.abs(x-Math.round(x))>1e-6)fail('fractional_piaster');return safeInt(Math.round(x),'invalid_money',0,100_000_000)}
// Integer-string formatting: (p/100).toFixed(2) is off by a piaster for large safe integers.
export function formatEgp(p){const s=String(safeInt(p,'invalid_money')).padStart(3,'0');return s.slice(0,-2)+'.'+s.slice(-2)}
function idCheck(id){if(typeof id!=='string'||! /^[a-z][a-z0-9_-]{0,39}$/.test(id))fail('invalid_id');return id}
function uniqueBy(items,label,max){if(!Array.isArray(items)||items.length>max)fail('invalid_'+label+'s');const m=new Map();for(const x of items){if(!isRecord(x))fail('invalid_'+label+'s');const k=idCheck(x.id);if(m.has(k))fail('duplicate_'+label+'_id');m.set(k,x)}return m}
// Index loop, not some/map: those skip holes in sparse arrays, which would fail open
// (e.g. allergens:[,] read as "known, none") or smuggle undefined into the set.
function strSet(values,label,max=30){if(!Array.isArray(values)||values.length>max)fail('invalid_'+label);const out=new Set();for(let i=0;i<values.length;i++){const x=values[i];if(typeof x!=='string'||!x.trim())fail('invalid_'+label);out.add(x.trim().toLowerCase())}return out}
function quantity(entry,ingredient){
 const q=normalizeQuantity(entry.amount,entry.unit);if(q.unit!==ingredient.unit)fail('unit_mismatch');if(q.amount<=0)fail('invalid_quantity');return q.amount;
}
function validModel(input){
 if(!isRecord(input))fail('invalid_input');
 if(input.allowTwoStores!==undefined&&typeof input.allowTwoStores!=='boolean')fail('invalid_allow_two_stores');
 const asOf=dateMs(input.asOf),maxAge=safeInt(opt(input.maxPriceAgeDays,3),'invalid_max_age',0,30);
 const people=safeInt(input.people,'invalid_people',1,12),budget=safeInt(input.budgetPiasters,'invalid_budget',0,100_000_000);
 const ingredients=uniqueBy(input.ingredients,'ingredient',40),recipes=uniqueBy(input.recipes,'recipe',12),stores=uniqueBy(input.stores,'store',5);
 // Only an omitted field defaults; explicit null is malformed, never silently "no allergies".
 const allergy=strSet(opt(input.allergies,[]),'allergies'),dislike=strSet(opt(input.dislikes,[]),'dislikes'),equipment=strSet(opt(input.equipment,[]),'equipment');
 for(const i of ingredients.values()){if(!['g','ml','unit'].includes(i.unit))fail('invalid_ingredient_unit');if(i.allergens!==null)strSet(i.allergens,'ingredient_allergens')}
 // Bound and hole-check before mapping: Array.from materializes holes as undefined,
 // where some/map would skip them and a sparse slot later crashed with a raw TypeError.
 if(!Array.isArray(input.slots)||!input.slots.length||input.slots.length>6||Array.from(input.slots).some(x=>!isRecord(x)))fail('invalid_slots');
 const slots=input.slots.map(x=>({date:x.date,ts:dateMs(x.date),meal:x.meal})).sort((a,b)=>a.ts-b.ts||MEALS.indexOf(a.meal)-MEALS.indexOf(b.meal));
 if(slots.some(x=>!MEALS.includes(x.meal)||x.ts<asOf||x.ts>asOf+6*DAY)||new Set(slots.map(x=>x.date+':'+x.meal)).size!==slots.length)fail('invalid_slots');
 const eligible=new Map(),exclusions=[];
 for(const r of recipes.values()){
  safeInt(r.servings,'invalid_servings',1,12);safeInt(opt(r.leftoverDays,0),'invalid_leftover_days',0,1);
  const needs=strSet(opt(r.equipment,[]),'recipe_equipment'),meals=strSet(r.meals,'recipe_meals');
  if([...meals].some(m=>!MEALS.includes(m))||!Array.isArray(r.items)||!r.items.length||r.items.length>15)fail('invalid_recipe');
  const items=new Map();let blocked='';
  for(const item of r.items){if(!isRecord(item))fail('invalid_recipe_item');const i=ingredients.get(item.ingredient);if(!i)fail('unknown_recipe_ingredient');if(items.has(i.id))fail('duplicate_recipe_ingredient');items.set(i.id,quantity(item,i));
   if(dislike.has(i.id))blocked=blocked||'dislike';
   if(allergy.size){if(i.allergens===null)blocked=blocked||'unknown_allergen';else if(i.allergens.some(a=>allergy.has(a.toLowerCase().trim())))blocked=blocked||'allergen'}
  }
  if([...needs].some(x=>!equipment.has(x)))blocked=blocked||'equipment';
  if(blocked)exclusions.push({recipe:r.id,reason:blocked});else eligible.set(r.id,{...r,meals,items});
 }
 const pantryInput=opt(input.pantry,[]);
 if(!Array.isArray(pantryInput))fail('invalid_pantry');
 const pantry=[];
 for(const x of pantryInput){
  if(!isRecord(x))fail('invalid_pantry_lot');
  if(pantry.length>=60)fail('too_many_pantry_lots');
  const i=ingredients.get(x.ingredient);if(!i)fail('unknown_pantry_ingredient');const expires=dateMs(x.expiresOn);
  pantry.push({ingredient:i.id,amount:quantity(x,i),expiresOn:x.expiresOn,expires});
 }
 const catalog=new Map(),unavailable=[];
 for(const store of stores.values()){
  safeInt(store.minimumPiasters,'invalid_minimum',0,100_000_000);safeInt(store.deliveryPiasters,'invalid_delivery',0,100_000_000);
  const offersInput=opt(store.offers,[]);
  if(!Array.isArray(offersInput))fail('invalid_store_offers');
  const offers=new Map(), seen=new Set();
  for(const x of offersInput){
   if(!isRecord(x))fail('invalid_store_offer');
   const i=ingredients.get(x.ingredient);if(!i)fail('unknown_offer_ingredient');
   if(seen.has(i.id))fail('duplicate_store_offer');seen.add(i.id);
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
 exclusions.sort((a,b)=>compareCodePoints(a.recipe,b.recipe));
 unavailable.sort((a,b)=>compareCodePoints(a.store,b.store)||compareCodePoints(a.ingredient,b.ingredient)||compareCodePoints(a.reason,b.reason));
 return {asOf,maxAge,people,budget,ingredients,eligible,slots,pantry,catalog,exclusions,unavailable,equipment,allowTwoStores:input.allowTwoStores===true};
}
const add=(m,k,n)=>m.set(k,(m.get(k)||0)+n);
function prepareNeed(model,choices){
 const lots=model.pantry.map(x=>({...x})).sort((a,b)=>a.expires-b.expires||compareCodePoints(a.ingredient,b.ingredient)||a.amount-b.amount),leftovers=[],shopping=new Map(),pantryUsed=new Map(),plan=[];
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
 const items=[...shopping].sort(([a],[b])=>compareCodePoints(a,b)),stores=[...model.catalog.values()].sort((a,b)=>compareCodePoints(a.id,b.id));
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
const rank=(a,b)=>a.totalPiasters-b.totalPiasters||compareSequences(a.plan.map(x=>x.recipe),b.plan.map(x=>x.recipe))||a.carts.length-b.carts.length||compareSequences(a.carts.map(c=>c.store),b.carts.map(c=>c.store));
function recordTop(list,c){list.push(c);list.sort(rank);if(list.length>3)list.pop()}
export function solveMealBudget(input){
 const m=validModel(input),bySlot=m.slots.map(s=>[...m.eligible.values()].filter(r=>r.meals.has(s.meal)).sort((a,b)=>compareCodePoints(a.id,b.id)));
 const diagnostics={excludedRecipes:m.exclusions,unavailableOffers:m.unavailable,missingSlots:m.slots.filter((_,i)=>!bySlot[i].length).map(({date,meal})=>({date,meal})),missingIngredients:[],missingInputs:false,evaluatedMenus:0,splitNodes:0,searchComplete:true};
 const base={asOf:input.asOf,budgetPiasters:m.budget,people:m.people,requestedSlots:m.slots.map(({date,meal})=>({date,meal})),diagnostics,syntheticOnly:true};
 // One result shape for every status: unknown amounts are null, never absent or a misleading 0.
 const finish=(status,classification,best,bestSingle,bestSplit,alternatives,minimumFeasiblePiasters,budgetGapPiasters,guidance)=>({...base,status,classification,best,bestSingle,bestSplit,alternatives,minimumFeasiblePiasters,budgetGapPiasters,guidance});
 if(diagnostics.missingSlots.length)return finish('no_feasible_menu','infeasible',null,null,null,[],null,null,['change_equipment_or_meal_scope','never_relax_allergy']);
 const counter={nodes:0,limited:false},top=[];let bestSingle=null,bestSplit=null;
 const missingIngredients=new Set();let missingInputs=false;
 const unknownOfferReasons=new Set(['incomplete_offer','future_price','expired_price','stale_price','unknown_stock']);
 function evaluate(choices){
  if(diagnostics.evaluatedMenus>=20_000){counter.limited=true;return}
  diagnostics.evaluatedMenus++;
  const p=prepareNeed(m,choices);const priced=optimizeCarts(m,p.shopping,counter);
  const byIngredient=map=>[...map].sort(([a],[b])=>compareCodePoints(a,b)).map(([ingredient,amount])=>({ingredient,amount,unit:m.ingredients.get(ingredient).unit}));
  const details={plan:p.plan,pantryUsed:byIngredient(p.pantryUsed),shoppingNeeds:byIngredient(p.shopping),leftoverServings:p.leftoverServings};
  // Each published candidate owns its nested objects: mutating best must not corrupt
  // bestSingle/bestSplit/alternatives that happen to describe the same menu.
  const snapshot=(pricedPart,extra={})=>({plan:details.plan.map(x=>({...x})),pantryUsed:details.pantryUsed.map(x=>({...x})),shoppingNeeds:details.shoppingNeeds.map(x=>({...x})),leftoverServings:details.leftoverServings,totalPiasters:pricedPart.totalPiasters,carts:pricedPart.carts.map(c=>({...c,lines:c.lines.map(l=>({...l}))})),...extra});
  if(priced.single){const c=snapshot(priced.single);if(!bestSingle||rank(c,bestSingle)<0)bestSingle=c}
  if(priced.split){const c=snapshot(priced.split);if(!bestSplit||rank(c,bestSplit)<0)bestSplit=c}
  const best=priced.single&&priced.split?(priced.single.totalPiasters<=priced.split.totalPiasters?priced.single:priced.split):priced.single||priced.split;
  if(best)recordTop(top,snapshot(best,{comparison:{singlePiasters:priced.single?.totalPiasters??null,twoStorePiasters:priced.split?.totalPiasters??null}}));
  else for(const [id,q] of p.shopping){
   if(![...m.catalog.values()].some(s=>offerLine(s,id,q)))missingIngredients.add(id);
   if(!m.catalog.size||[...m.catalog.values()].some(s=>!s.seen.has(id))||m.unavailable.some(x=>x.ingredient===id&&unknownOfferReasons.has(x.reason)))missingInputs=true;
  }
 }
 function menus(i,choices){if(counter.limited)return;if(i===bySlot.length){evaluate(choices);return}for(const r of bySlot[i]){menus(i+1,[...choices,r]);if(counter.limited)break}}
 menus(0,[]);
 diagnostics.splitNodes=counter.nodes;diagnostics.searchComplete=!counter.limited;diagnostics.missingIngredients=[...missingIngredients].sort(compareCodePoints);diagnostics.missingInputs=missingInputs;
 const best=top[0]??null,alternatives=top.slice(1),minimumFeasiblePiasters=counter.limited?null:best?.totalPiasters??null;
 if(counter.limited)return finish('search_limited','not_computable',best,bestSingle,bestSplit,alternatives,null,null,['reduce_meal_scope','no_proven_minimum']);
 if(!best)return finish('no_priced_plan',missingInputs?'not_computable':'infeasible',null,bestSingle,bestSplit,alternatives,null,null,['verify_prices_stock_and_minimums','change_equipment_or_meal_scope','never_relax_allergy']);
 const extra=Math.max(0,best.totalPiasters-m.budget);
 return finish(extra?'over_budget':'within_budget',extra?'infeasible':'feasible',best,bestSingle,bestSplit,alternatives,minimumFeasiblePiasters,extra,extra?['increase_budget_by_gap','provide_verified_pantry_or_reduce_meal_scope','never_relax_allergy']:[]);
}
