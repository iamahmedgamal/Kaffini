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
// marks (incl. Arabic tashkeel/tatweel), zero-width/bidi/soft-hyphen,
// variation-selector, tag and Arabic-letter-mark characters (all default
// ignorables with no token meaning), or separator spelling ('tree nuts', 'tree__nuts', 'tree.nuts',
// '_milk_', 'ｍｉｌｋ', 'milk\u200b' all mean the catalog token). A token with
// any other punctuation (e.g. 'milk/egg') is malformed in strSet below,
// never a declaration that silently matches nothing.
const token=value=>value.normalize('NFKD')
 .replace(/[\u0300-\u036f\u00ad\u061c\u0640\u064b-\u065f\u0670\u06d6-\u06ed\u180e\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufe00-\ufe0f\ufeff\u{e0001}\u{e0020}-\u{e007f}\u{e0100}-\u{e01ef}]/gu,'')
 .trim().toLowerCase().replace(/[\s\-_.]+/g,'_').replace(/^_+|_+$/g,'');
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
 if(Math.abs(quantity-Math.round(quantity))>1e-7||(amount>0&&Math.round(quantity)===0))fail('fractional_canonical_quantity');
 return {amount:safeInt(Math.round(quantity),'invalid_quantity',0,1_000_000_000),unit:canonical};
}
export function egpToPiasters(egp){if(typeof egp!=='number'||!Number.isFinite(egp)||egp<0)fail('invalid_money');const x=egp*100;if(Math.abs(x-Math.round(x))>1e-6||(egp>0&&Math.round(x)===0))fail('fractional_piaster');return safeInt(Math.round(x),'invalid_money',0,100_000_000)}
// Integer-string formatting: (p/100).toFixed(2) is off by a piaster for large safe integers.
export function formatEgp(p){const s=String(safeInt(p,'invalid_money')).padStart(3,'0');return s.slice(0,-2)+'.'+s.slice(-2)}
function idCheck(id){if(typeof id!=='string'||! /^[a-z][a-z0-9_-]{0,39}$/.test(id))fail('invalid_id');return id}
function uniqueBy(items,label,max,fields){const list=dense(items,'invalid_'+label+'s',max);const m=new Map();for(const raw of list){const x=snapshot(raw,fields,'invalid_'+label+'s');const k=idCheck(x.id);if(m.has(k))fail('duplicate_'+label+'_id');m.set(k,x)}return m}
// Dense-checked, bounded, duplicate-free token set: some/map would skip holes
// in sparse arrays and fail open (allergens:[,] read as "known, none"), and a
// repeated token after normalization is malformed data, as in the catalog.
function strSet(values,label,max=30){const list=dense(values,'invalid_'+label,max);const out=new Set();for(const x of list){if(typeof x!=='string'||x.length>64)fail('invalid_'+label);const t=token(x);if(!/^[\p{L}\p{N}]+(_[\p{L}\p{N}]+)*$/u.test(t)||out.has(t))fail('invalid_'+label);out.add(t)}return out}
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
 const slotList=dense(input.slots,'invalid_slots',21);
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
  const items=new Map();const blocked=new Set();
  for(const rawItem of itemList){const item=snapshot(rawItem,ITEM_FIELDS,'invalid_recipe_item');const i=ingredients.get(item.ingredient);if(!i)fail('unknown_recipe_ingredient');if(items.has(i.id))fail('duplicate_recipe_ingredient');items.set(i.id,quantity(item,i));
   // Dislikes are tokens, ids may contain '-': compare in token form so
   // 'olive-oil', 'olive_oil' and 'olive oil' all exclude id 'olive-oil'.
   if(dislike.has(token(i.id)))blocked.add('dislike');
   if(allergy.size){if(i.allergens===null)blocked.add('unknown_allergen');else if([...i.allergens].some(a=>allergy.has(a)))blocked.add('allergen')}
  }
  if([...needs].some(x=>!equipment.has(x)))blocked.add('equipment');
  // Fixed reason priority, never item order: reversing a recipe's items
  // must not flip the reported exclusion reason (determinism invariant).
  const reason=['allergen','unknown_allergen','dislike','equipment'].find(x=>blocked.has(x));
  if(reason)exclusions.push({recipe:r.id,reason});else eligible.set(r.id,{id:r.id,servings,leftoverDays,meals,items});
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
  const minimumPiasters=safeInt(store.minimumPiasters,'invalid_minimum',0,100_000_000),deliveryPiasters=safeInt(store.deliveryPiasters,'invalid_delivery',0,100_000_000);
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
  catalog.set(store.id,{id:store.id,minimumPiasters,deliveryPiasters,offers,seen});
 }
 pantry.sort((a,b)=>a.expires-b.expires||compareCodePoints(a.ingredient,b.ingredient)||a.amount-b.amount);
 exclusions.sort((a,b)=>compareCodePoints(a.recipe,b.recipe));
 unavailable.sort((a,b)=>compareCodePoints(a.store,b.store)||compareCodePoints(a.ingredient,b.ingredient)||compareCodePoints(a.reason,b.reason));
 return {asOf,asOfText:input.asOf,maxAge,people,budget,ingredients,sortedIngredientIds:[...ingredients.keys()].sort(compareCodePoints),eligible,slots,pantry,catalog,stores:[...catalog.values()].sort((a,b)=>compareCodePoints(a.id,b.id)),exclusions,unavailable,equipment,allowTwoStores:input.allowTwoStores===true};
}
const add=(m,k,n)=>m.set(k,(m.get(k)||0)+n);
function prepareNeed(model,choices){
 // Pantry lots arrive expiry-sorted and slots are chronological, so a lot
 // that is expired or exhausted at one slot stays unusable: a per-ingredient
 // cursor skips it forever instead of rescanning every lot at every slot.
 const lots=new Map();for(const x of model.pantry){const lot={...x};if(lots.has(lot.ingredient))lots.get(lot.ingredient).list.push(lot);else lots.set(lot.ingredient,{list:[lot],index:0})}const leftovers=[],shopping=new Map(),pantryUsed=new Map(),plan=[];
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
    const entry=lots.get(ingredient);
    while(entry&&amount>0&&entry.index<entry.list.length){
     const lot=entry.list[entry.index];
     if(lot.expires<slot.ts||lot.amount<=0){entry.index++;continue}
     const used=Math.min(amount,lot.amount);lot.amount-=used;amount-=used;add(pantryUsed,ingredient,used);
     if(lot.amount===0)entry.index++;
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
 // Exactness invariant: packs<=stockPacks<=100_000 and price<=100_000_000,
 // so a line costs <=1e13 piasters and <=40 lines (the ingredient cap)
 // sum to <=4e14, far inside the safe-integer range; cart/suffix sums and
 // rank differences are therefore exact, never rounded floats.
 const cost=packs*item.pricePiasters;if(!Number.isSafeInteger(cost))return null;
 return {...item,need,packs,bought:packs*item.packAmount,unused:packs*item.packAmount-need,costPiasters:cost};
}
function cart(store,lines,subtotal=sum(lines.map(x=>x.costPiasters))){
 if(!lines.length||subtotal<store.minimumPiasters||!Number.isSafeInteger(subtotal)||!Number.isSafeInteger(subtotal+store.deliveryPiasters))return null;
 return {store:store.id,lines,subtotalPiasters:subtotal,deliveryPiasters:store.deliveryPiasters,minimumPiasters:store.minimumPiasters,totalPiasters:subtotal+store.deliveryPiasters};
}
function optimizeCarts(model,shopping,counter){
 // Shopping keys in the model's pre-sorted ingredient order: no per-menu sort.
 const items=[];for(const id of model.sortedIngredientIds)if(shopping.has(id))items.push([id,shopping.get(id)]);
 const stores=model.stores;
 if(!items.length)return {single:{totalPiasters:0,carts:[]},split:null};
 // Price every store/item pair once per menu; the single-store pass and
 // every two-store pair reuse this matrix instead of repricing each pair.
 // Line objects are shared internally and copied only when a candidate is
 // published (see snapshot in evaluate), so sharing cannot leak mutation.
 const matrix=stores.map(store=>items.map(([id,q])=>offerLine(store,id,q)));
 let single=null,split=null;
 const lower=(a,b)=>!a||b.totalPiasters<a.totalPiasters?b:a;
 for(let s=0;s<stores.length;s++){const lines=matrix[s];if(lines.some(x=>!x))continue;const c=cart(stores[s],lines);if(c)single=lower(single,{totalPiasters:c.totalPiasters,carts:[c]});}
 if(model.allowTwoStores){
  for(let a=0;a<stores.length;a++)for(let b=a+1;b<stores.length;b++){
   const A=stores[a],B=stores[b],options=items.map((_,i)=>[matrix[a][i],matrix[b][i]]);
   if(options.some(x=>!x[0]&&!x[1]))continue;
   // Branch and bound: suffix[i] is the cheapest possible cost of the
   // remaining items, and a valid split always pays both deliveries, so
   // partial+suffix+deliveries lower-bounds every completion. Pruning at
   // >= the best split found keeps the first-found minimum (ties included)
   // while collapsing the 2^items walk. Children are visited cheaper-store
   // first (the earlier store on a price tie), so the first leaf is the
   // per-item-cheapest assignment and a strong incumbent prunes the rest;
   // the published tie assignment is therefore the first optimum in that
   // deterministic order, independent of input ordering.
   const suffix=new Array(options.length+1).fill(0);
   for(let i=options.length-1;i>=0;i--)suffix[i]=suffix[i+1]+Math.min(options[i][0]?.costPiasters??Infinity,options[i][1]?.costPiasters??Infinity);
   const left=[],right=[];
   function walk(i,leftCost,rightCost){
    if(counter.limited)return;
    if(++counter.nodes>250_000){counter.limited=true;return}
    if(split&&leftCost+rightCost+suffix[i]+A.deliveryPiasters+B.deliveryPiasters>=split.totalPiasters)return;
    if(i===options.length){const c=cart(A,[...left],leftCost),d=cart(B,[...right],rightCost);if(c&&d)split=lower(split,{totalPiasters:c.totalPiasters+d.totalPiasters,carts:[c,d]});return}
    const [x,y]=options[i];
    // Cheaper side first, spelled out: this is the hot loop and must not
    // allocate an order array or closures per node.
    if(!y||(x&&x.costPiasters<=y.costPiasters)){
     if(x){left.push(x);walk(i+1,leftCost+x.costPiasters,rightCost);left.pop()}
     if(y&&!counter.limited){right.push(y);walk(i+1,leftCost,rightCost+y.costPiasters);right.pop()}
    }else{
     right.push(y);walk(i+1,leftCost,rightCost+y.costPiasters);right.pop();
     if(x&&!counter.limited){left.push(x);walk(i+1,leftCost+x.costPiasters,rightCost);left.pop()}
    }
   }
   walk(0,0,0);if(counter.limited)return {single,split};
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
 const unknownOfferIds=new Set(m.unavailable.filter(x=>unknownOfferReasons.has(x.reason)).map(x=>x.ingredient));
 const missingInputByIngredient=new Map([...m.ingredients.keys()].map(id=>[id,!m.catalog.size||m.stores.some(s=>!s.seen.has(id))||unknownOfferIds.has(id)]));
 function evaluate(choices){
  if(diagnostics.evaluatedMenus>=20_000){counter.limited=true;return}
  diagnostics.evaluatedMenus++;
  const p=prepareNeed(m,choices);const priced=optimizeCarts(m,p.shopping,counter);
  // Rank on a light view first and deep-copy only a candidate that will
  // actually be published; most evaluated menus never reach the top list.
  const light=pricedPart=>({totalPiasters:pricedPart.totalPiasters,plan:choices.map(r=>({recipe:r.id})),carts:pricedPart.carts});
  const byIngredient=map=>m.sortedIngredientIds.filter(id=>map.has(id)).map(id=>({ingredient:id,amount:map.get(id),unit:m.ingredients.get(id).unit}));
  let details=null;
  // Each published candidate owns its nested objects: mutating best must not corrupt
  // bestSingle/bestSplit/alternatives that happen to describe the same menu.
  const snapshot=(pricedPart,extra={})=>{details??={plan:p.plan,pantryUsed:byIngredient(p.pantryUsed),shoppingNeeds:byIngredient(p.shopping),leftoverServings:p.leftoverServings};return {plan:details.plan.map(x=>({...x})),pantryUsed:details.pantryUsed.map(x=>({...x})),shoppingNeeds:details.shoppingNeeds.map(x=>({...x})),leftoverServings:details.leftoverServings,totalPiasters:pricedPart.totalPiasters,carts:pricedPart.carts.map(c=>({...c,lines:c.lines.map(l=>({...l}))})),...extra}};
  if(priced.single&&(!bestSingle||rank(light(priced.single),bestSingle)<0))bestSingle=snapshot(priced.single);
  if(priced.split&&(!bestSplit||rank(light(priced.split),bestSplit)<0))bestSplit=snapshot(priced.split);
  const best=priced.single&&priced.split?(priced.single.totalPiasters<=priced.split.totalPiasters?priced.single:priced.split):priced.single||priced.split;
  if(best&&(top.length<3||rank(light(best),top[top.length-1])<0))recordTop(top,snapshot(best,{comparison:{singlePiasters:priced.single?.totalPiasters??null,twoStorePiasters:priced.split?.totalPiasters??null}}));
  else for(const [id,q] of p.shopping){
   if(![...m.catalog.values()].some(s=>offerLine(s,id,q)))missingIngredients.add(id);
   if(missingInputByIngredient.get(id))missingInputs=true;
  }
 }
 function menus(i,choices){if(counter.limited)return;if(i===bySlot.length){evaluate(choices);return}for(const r of bySlot[i]){choices.push(r);menus(i+1,choices);choices.pop();if(counter.limited)break}}
 // Keep historical exact enumeration for <=6 slots. For larger menus,
 // enumerate small spaces exactly; a deterministic width-48 beam only ranks
 // prefixes, then prices complete menus using the original checkout engine.
 // Pruning is NOT proof that an omitted menu is more expensive or impossible.
 const menuSpace=bySlot.reduce((n,rows)=>Math.min(20_001,n*rows.length),1);
 const bounded=m.slots.length>6&&menuSpace>20_000;
 if(bounded){
  diagnostics.searchMode='bounded_beam';diagnostics.beamWidth=48;diagnostics.rankedPrefixes=0;
  let beam=[{choices:[],ids:[],missing:0,cost:0,variety:0}];
  for(const rows of bySlot){const next=[];
   for(const existing of beam)for(const recipe of rows){
    const choices=[...existing.choices,recipe],ids=[...existing.ids,recipe.id];
    const {shopping}=prepareNeed(m,choices);let missing=0,cost=0;
    for(const [id,amount] of shopping){let cheapest=Infinity;for(const store of m.stores){const line=offerLine(store,id,amount);if(line)cheapest=Math.min(cheapest,line.costPiasters)}if(cheapest===Infinity)missing++;else cost+=cheapest}
    next.push({choices,ids,missing,cost,variety:new Set(ids).size});diagnostics.rankedPrefixes++;
   }
   next.sort((a,b)=>a.missing-b.missing||a.cost-b.cost||b.variety-a.variety||compareSequences(a.ids,b.ids));beam=next.slice(0,48);
  }
  for(const entry of beam){evaluate(entry.choices);if(counter.limited)break}
 }else menus(0,[]);
 diagnostics.splitNodes=counter.nodes;diagnostics.searchComplete=!counter.limited&&!bounded;diagnostics.missingIngredients=[...missingIngredients].sort(compareCodePoints);diagnostics.missingInputs=missingInputs;
 const best=top[0]??null,alternatives=top.slice(1),minimumFeasiblePiasters=diagnostics.searchComplete?best?.totalPiasters??null:null;
 if(bounded){diagnostics.candidateWithinBudget=best!==null&&best.totalPiasters<=m.budget;return finish('search_limited',diagnostics.candidateWithinBudget?'feasible':'not_computable',best,bestSingle,bestSplit,alternatives,null,null,['no_proven_minimum','change_meal_scope_only_by_choice'])}
 if(counter.limited)return finish('search_limited','not_computable',best,bestSingle,bestSplit,alternatives,null,null,['reduce_meal_scope','no_proven_minimum']);
 if(!best)return finish('no_priced_plan',missingInputs?'not_computable':'infeasible',null,bestSingle,bestSplit,alternatives,null,null,['verify_prices_stock_and_minimums','change_equipment_or_meal_scope','never_relax_allergy']);
 const extra=Math.max(0,best.totalPiasters-m.budget);
 return finish(extra?'over_budget':'within_budget',extra?'infeasible':'feasible',best,bestSingle,bestSplit,alternatives,minimumFeasiblePiasters,extra,extra?['increase_budget_by_gap','provide_verified_pantry_or_reduce_meal_scope','never_relax_allergy']:[]);
}
