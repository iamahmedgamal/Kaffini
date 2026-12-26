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
// Plain-data snapshots only, read exactly once through descriptors: inherited or
// polluted-prototype values never supply a field (a missing allergens list must
// not become "known, none"), accessors are rejected without invoking them (a
// getter must not return ['milk'] for validation and [] for the allergy check,
// or leftoverDays 0 then 99), and unknown fields are malformed, never silently
// ignored (a typo'd `allergy:` field must not drop the declared allergies).
// Ingredient/recipe allowlists include the catalog's descriptive fields, which
// the engine ignores but applyCatalogScope legitimately passes through.
const INPUT_FIELDS=new Set(['asOf','maxPriceAgeDays','people','budgetPiasters','equipment','allergies','dislikes','allowTwoStores','ingredients','recipes','slots','pantry','stores']);
const INGREDIENT_FIELDS=new Set(['id','ar','en','unit','allergens','state','packageLabelRequired']);
const RECIPE_FIELDS=new Set(['id','ar','en','meals','equipment','servings','cookMinutesEstimate','waterMl','items','steps','recipeRole','knownAllergens','unknownAllergenIngredientIds','checkActualLabels','crossContactUnknown','containsFava','nutrition','nutritionStatus','price','priceStatus','leftoverDays','leftoverPolicy','provenance']);
const ITEM_FIELDS=new Set(['ingredient','amount','unit']);
const SLOT_FIELDS=new Set(['date','meal']);
const PANTRY_FIELDS=new Set(['ingredient','amount','unit','expiresOn']);
const STORE_FIELDS=new Set(['id','minimumPiasters','deliveryPiasters','offers']);
const OFFER_FIELDS=new Set(['ingredient','packAmount','unit','pricePiasters','stockPacks','observedOn','validThrough']);
function snapshot(value,fields,code){
 if(!isRecord(value))fail(code);
 // Plain object only (class/Date/Map instances are malformed), checked by
 // prototype-chain shape rather than identity so a plain object cloned in
 // another realm (structuredClone across a vm/bundle boundary) still counts.
 const prototype=Object.getPrototypeOf(value);
 if(prototype!==null&&Object.getPrototypeOf(prototype)!==null)fail(code);
 const out=Object.create(null);
 for(const key of Reflect.ownKeys(value)){
  if(typeof key!=='string'||!fields.has(key))fail(code);
  const descriptor=Object.getOwnPropertyDescriptor(value,key);
  if(!descriptor||!('value' in descriptor)||!descriptor.enumerable)fail(code);
  out[key]=descriptor.value;
 }
 return out;
}
// Dense own-data arrays only: holes (even with a polluted Array/Object
// prototype filling them), accessor elements and extra own keys are malformed.
function dense(values,code,max){
 if(!Array.isArray(values)||values.length>max)fail(code);
 const out=new Array(values.length);let seen=0;
 for(const key of Reflect.ownKeys(values)){
  if(key==='length')continue;
  if(typeof key!=='string'||!/^(0|[1-9]\d*)$/.test(key)||Number(key)>=values.length)fail(code);
  const descriptor=Object.getOwnPropertyDescriptor(values,key);
  if(!descriptor||!('value' in descriptor)||!descriptor.enumerable)fail(code);
  out[Number(key)]=descriptor.value;seen++;
 }
 if(seen!==values.length)fail(code);
 return out;
}
// One token form for allergies/equipment/dislikes/meals/allergens, so a
// declaration cannot miss its match through case, fullwidth letters, combining
// marks, zero-width/bidi characters, or space/hyphen vs underscore spelling
// ('tree nuts', 'ｍｉｌｋ', 'milk\u200b' all mean the catalog token).
const token=value=>value.normalize('NFKD')
 .replace(/[\u0300-\u036f\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufeff]/g,'')
 .trim().toLowerCase().replace(/[\s-]+/g,'_');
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
function uniqueBy(items,label,max,fields){const list=dense(items,'invalid_'+label+'s',max);const m=new Map();for(const raw of list){const x=snapshot(raw,fields,'invalid_'+label+'s');const k=idCheck(x.id);if(m.has(k))fail('duplicate_'+label+'_id');m.set(k,x)}return m}
// Dense-checked, bounded, duplicate-free token set: some/map would skip holes
// in sparse arrays and fail open (allergens:[,] read as "known, none"), and a
// repeated token after normalization is malformed data, as in the catalog.
function strSet(values,label,max=30){const list=dense(values,'invalid_'+label,max);const out=new Set();for(const x of list){if(typeof x!=='string'||x.length>64)fail('invalid_'+label);const t=token(x);if(!t||/[\u0000-\u001f\u007f]/.test(t)||out.has(t))fail('invalid_'+label);out.add(t)}return out}
function quantity(entry,ingredient){
 const q=normalizeQuantity(entry.amount,entry.unit);if(q.unit!==ingredient.unit)fail('unit_mismatch');if(q.amount<=0)fail('invalid_quantity');return q.amount;
}
function validModel(rawInput){
 const input=snapshot(rawInput,INPUT_FIELDS,'invalid_input');
 if(input.allowTwoStores!==undefined&&typeof input.allowTwoStores!=='boolean')fail('invalid_allow_two_stores');
 const asOf=dateMs(input.asOf),maxAge=safeInt(opt(input.maxPriceAgeDays,3),'invalid_max_age',0,30);
 const people=safeInt(input.people,'invalid_people',1,12),budget=safeInt(input.budgetPiasters,'invalid_budget',0,100_000_000);
 const rawIngredients=uniqueBy(input.ingredients,'ingredient',40,INGREDIENT_FIELDS),recipes=uniqueBy(input.recipes,'recipe',12,RECIPE_FIELDS),stores=uniqueBy(input.stores,'store',5,STORE_FIELDS);
 // Only an omitted field defaults; explicit null is malformed, never silently "no allergies".
 const allergy=strSet(opt(input.allergies,[]),'allergies'),dislike=strSet(opt(input.dislikes,[]),'dislikes'),equipment=strSet(opt(input.equipment,[]),'equipment');
 // Internal ingredients carry only validated primitives: the normalized
 // allergen set computed here is the one the allergy check below uses.
 const ingredients=new Map();
 for(const i of rawIngredients.values()){
  if(!['g','ml','unit'].includes(i.unit))fail('invalid_ingredient_unit');
  ingredients.set(i.id,{id:i.id,unit:i.unit,allergens:i.allergens===null?null:strSet(i.allergens,'ingredient_allergens')});
 }
 const slotList=dense(input.slots,'invalid_slots',6);
 if(!slotList.length)fail('invalid_slots');
 const slots=slotList.map(raw=>{const x=snapshot(raw,SLOT_FIELDS,'invalid_slots');return {date:x.date,ts:dateMs(x.date),meal:x.meal}}).sort((a,b)=>a.ts-b.ts||MEALS.indexOf(a.meal)-MEALS.indexOf(b.meal));
 if(slots.some(x=>!MEALS.includes(x.meal)||x.ts<asOf||x.ts>asOf+6*DAY)||new Set(slots.map(x=>x.date+':'+x.meal)).size!==slots.length)fail('invalid_slots');
 const eligible=new Map(),exclusions=[];
 for(const r of recipes.values()){
  const servings=safeInt(r.servings,'invalid_servings',1,12),leftoverDays=safeInt(opt(r.leftoverDays,0),'invalid_leftover_days',0,1);
  const needs=strSet(opt(r.equipment,[]),'recipe_equipment'),meals=strSet(r.meals,'recipe_meals');
  if([...meals].some(m=>!MEALS.includes(m)))fail('invalid_recipe');
  const itemList=dense(r.items,'invalid_recipe',15);
  if(!itemList.length)fail('invalid_recipe');
  const items=new Map();let blocked='';
  for(const rawItem of itemList){const item=snapshot(rawItem,ITEM_FIELDS,'invalid_recipe_item');const i=ingredients.get(item.ingredient);if(!i)fail('unknown_recipe_ingredient');if(items.has(i.id))fail('duplicate_recipe_ingredient');items.set(i.id,quantity(item,i));
   if(dislike.has(i.id))blocked=blocked||'dislike';
   if(allergy.size){if(i.allergens===null)blocked=blocked||'unknown_allergen';else if([...i.allergens].some(a=>allergy.has(a)))blocked=blocked||'allergen'}
  }
  if([...needs].some(x=>!equipment.has(x)))blocked=blocked||'equipment';
  if(blocked)exclusions.push({recipe:r.id,reason:blocked});else eligible.set(r.id,{id:r.id,servings,leftoverDays,meals,items});
 }
 const pantryInput=opt(input.pantry,[]);
 if(Array.isArray(pantryInput)&&pantryInput.length>60)fail('too_many_pantry_lots');
 const pantry=[];
 for(const rawLot of dense(pantryInput,'invalid_pantry',60)){
  const x=snapshot(rawLot,PANTRY_FIELDS,'invalid_pantry_lot');
  const i=ingredients.get(x.ingredient);if(!i)fail('unknown_pantry_ingredient');const expires=dateMs(x.expiresOn);
  pantry.push({ingredient:i.id,amount:quantity(x,i),expiresOn:x.expiresOn,expires});
 }
 const catalog=new Map(),unavailable=[];
 for(const store of stores.values()){
  safeInt(store.minimumPiasters,'invalid_minimum',0,100_000_000);safeInt(store.deliveryPiasters,'invalid_delivery',0,100_000_000);
  const offers=new Map(), seen=new Set();
  for(const rawOffer of dense(opt(store.offers,[]),'invalid_store_offers',100)){
   const x=snapshot(rawOffer,OFFER_FIELDS,'invalid_store_offer');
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
 return {asOf,asOfText:input.asOf,maxAge,people,budget,ingredients,eligible,slots,pantry,catalog,exclusions,unavailable,equipment,allowTwoStores:input.allowTwoStores===true};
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
 // A throwing proxy trap is malformed input with one stable code, never a
 // caller-visible arbitrary exception; our own stable codes pass through.
 let m;try{m=validModel(input)}catch(error){if(error&&error.code===error.message&&/^[a-z][a-z0-9_]*$/.test(error.code))throw error;fail('invalid_input')}
 const bySlot=m.slots.map(s=>[...m.eligible.values()].filter(r=>r.meals.has(s.meal)).sort((a,b)=>compareCodePoints(a.id,b.id)));
 const diagnostics={excludedRecipes:m.exclusions,unavailableOffers:m.unavailable,missingSlots:m.slots.filter((_,i)=>!bySlot[i].length).map(({date,meal})=>({date,meal})),missingIngredients:[],missingInputs:false,evaluatedMenus:0,splitNodes:0,searchComplete:true};
 const base={asOf:m.asOfText,budgetPiasters:m.budget,people:m.people,requestedSlots:m.slots.map(({date,meal})=>({date,meal})),diagnostics,syntheticOnly:true};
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
