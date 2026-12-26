/** Original, synthetic Egyptian-style menu and fictional price/stock examples. Not a real retailer or nutritional dataset. */
const item=(ingredient,amount,unit)=>({ingredient,amount,unit});
const ing=(id,ar,en,unit,allergens=[])=>({id,ar,en,unit,allergens});
export const INGREDIENTS=[
 ing('fava','فول مطبوخ','Cooked fava beans','g'),ing('bread','عيش بلدي','Baladi bread','unit',['wheat','gluten']),
 ing('tomato','طماطم','Tomatoes','g'),ing('oil','زيت','Oil','ml'),ing('egg','بيض','Eggs','unit',['egg']),
 ing('rice','أرز','Rice','g'),ing('lentils','عدس','Lentils','g'),ing('onion','بصل','Onions','g'),
 ing('potato','بطاطس','Potatoes','g'),ing('cheese','جبنة بيضا','White cheese','g',['milk']),
 ing('spice_mix','خلطة توابل غير محددة','Unspecified seasoning','g',null),
];
export const RECIPES=[
 {id:'fava_plate',ar:'طبق فول وطماطم',en:'Fava and tomato plate',meals:['breakfast','dinner'],equipment:['stove'],servings:2,leftoverDays:1,items:[item('fava',400,'g'),item('bread',2,'unit'),item('tomato',160,'g'),item('oil',15,'ml')]},
 {id:'eggs_plate',ar:'بيض بالطماطم',en:'Eggs and tomatoes',meals:['breakfast','dinner'],equipment:['stove'],servings:2,leftoverDays:0,items:[item('egg',4,'unit'),item('tomato',200,'g'),item('oil',15,'ml'),item('bread',2,'unit')]},
 {id:'rice_lentils',ar:'أرز بالعدس والبصل',en:'Rice with lentils and onions',meals:['lunch','dinner'],equipment:['stove'],servings:4,leftoverDays:1,items:[item('rice',200,'g'),item('lentils',200,'g'),item('onion',120,'g'),item('oil',20,'ml')]},
 {id:'potato_pan',ar:'بطاطس وطماطم في الطاسة',en:'Potato and tomato skillet',meals:['lunch','dinner'],equipment:['stove'],servings:3,leftoverDays:1,items:[item('potato',600,'g'),item('tomato',250,'g'),item('onion',100,'g'),item('oil',20,'ml')]},
 {id:'cheese_bread',ar:'عيش وجبنة وطماطم',en:'Bread, cheese and tomatoes',meals:['breakfast'],equipment:[],servings:2,leftoverDays:0,items:[item('cheese',160,'g'),item('bread',2,'unit'),item('tomato',150,'g')]},
 {id:'oven_potato',ar:'صينية بطاطس بسيطة',en:'Simple oven potatoes',meals:['lunch','dinner'],equipment:['oven'],servings:3,leftoverDays:1,items:[item('potato',650,'g'),item('onion',120,'g'),item('oil',20,'ml')]},
 {id:'seasoned_rice',ar:'أرز وعدس بخلطة غير محددة',en:'Rice and lentils with unspecified seasoning',meals:['lunch'],equipment:['stove'],servings:2,leftoverDays:1,items:[item('rice',180,'g'),item('lentils',150,'g'),item('onion',100,'g'),item('spice_mix',10,'g')]},
];
// Load-time self-check: a future fixture edit that duplicates an id or an
// Arabic/English name, references an unknown ingredient, mismatches a unit,
// or leaves the engine's ranges fails loudly here instead of silently
// changing every demo/test built on these fixtures. Exports are then
// deep-frozen so no caller can mutate the shared source for the next caller;
// demoInput always hands out structured clones.
{
 const bad=()=>{const error=new Error('fixture_invalid');error.code='fixture_invalid';throw error};
 const idOk=v=>typeof v==='string'&&/^[a-z][a-z0-9_-]{0,39}$/.test(v)&&!['__proto__','constructor','prototype'].includes(v);
 const nameKey=v=>v.normalize('NFKC').replace(/[\u0640\u064b-\u0652\u0670]/g,'').replace(/\s+/g,' ').trim().toLowerCase();
 const units=new Set(['g','ml','unit']),meals=new Set(['breakfast','lunch','dinner']);
 const byId=new Map();
 for(const [list,isIngredient] of [[INGREDIENTS,true],[RECIPES,false]]){
  const ids=new Set(),names={ar:new Set(),en:new Set()};
  for(const entry of list){
   if(!idOk(entry.id)||ids.has(entry.id))bad();ids.add(entry.id);
   for(const lang of ['ar','en']){
    if(typeof entry[lang]!=='string'||entry[lang].trim()!==entry[lang]||entry[lang].length>120||names[lang].has(nameKey(entry[lang])))bad();
    names[lang].add(nameKey(entry[lang]));
   }
   if(isIngredient){
    if(!units.has(entry.unit))bad();
    if(entry.allergens!==null&&(!Array.isArray(entry.allergens)||entry.allergens.some(a=>!idOk(a))||new Set(entry.allergens).size!==entry.allergens.length))bad();
    byId.set(entry.id,entry);
   }else{
    if(!Number.isSafeInteger(entry.servings)||entry.servings<1||entry.servings>12)bad();
    if(!Number.isSafeInteger(entry.leftoverDays)||entry.leftoverDays<0||entry.leftoverDays>1)bad();
    if(!Array.isArray(entry.meals)||!entry.meals.length||entry.meals.some(m=>!meals.has(m))||new Set(entry.meals).size!==entry.meals.length)bad();
    if(!Array.isArray(entry.equipment)||entry.equipment.some(e=>!idOk(e))||new Set(entry.equipment).size!==entry.equipment.length)bad();
    if(!Array.isArray(entry.items)||!entry.items.length||entry.items.length>50)bad();
    const seen=new Set();
    for(const entryItem of entry.items){
     const ingredient=byId.get(entryItem.ingredient);
     if(!ingredient||seen.has(entryItem.ingredient)||entryItem.unit!==ingredient.unit)bad();
     seen.add(entryItem.ingredient);
     if(typeof entryItem.amount!=='number'||!Number.isFinite(entryItem.amount)||entryItem.amount<=0||entryItem.amount>1_000_000)bad();
    }
   }
  }
 }
 const freeze=value=>{if(value&&typeof value==='object'){for(const child of Object.values(value))freeze(child);Object.freeze(value)}return value};
 freeze(INGREDIENTS);freeze(RECIPES);
}
const amounts={fava:[500,'g',2600],bread:[5,'unit',1500],tomato:[1000,'g',1700],oil:[750,'ml',6500],egg:[6,'unit',4200],rice:[1000,'g',3600],lentils:[500,'g',4200],onion:[1000,'g',1700],potato:[1000,'g',2200],cheese:[250,'g',3900],spice_mix:[50,'g',1200]};
const OVERRIDE_FIELDS=new Set(['asOf','maxPriceAgeDays','people','budgetPiasters','equipment','allergies','dislikes','allowTwoStores','ingredients','recipes','slots','pantry','stores']);
const FORBIDDEN_KEYS=new Set(['__proto__','constructor','prototype']);
/**
 * Overrides are a bounded, plain-data patch over known model fields only.
 * Unknown or prototype-pollution keys at any depth, functions/symbols/class
 * instances, and oversized structures are rejected with one stable code
 * instead of being spread into the model; accepted values are cloned so
 * neither side can mutate the other's data afterwards. Field-level meaning
 * (dates, ranges, references) stays the engine's job, unchanged.
 */
function checkedOverrides(overrides){
 const fail=()=>{const error=new TypeError('invalid_demo_overrides');error.code='invalid_demo_overrides';throw error};
 const prototype=overrides&&typeof overrides==='object'?Object.getPrototypeOf(overrides):undefined;
 if(!overrides||typeof overrides!=='object'||Array.isArray(overrides)||(prototype!==Object.prototype&&prototype!==null))fail();
 let nodes=0;
 const scan=(value,depth)=>{
  if(++nodes>20_000||depth>12)fail();
  if(value===null||value===undefined||typeof value==='boolean')return;
  if(typeof value==='number'){if(!Number.isFinite(value))fail();return}
  if(typeof value==='string'){if(value.length>10_000)fail();return}
  if(typeof value!=='object')fail();
  // Cycles terminate on the depth bound; shared references are cloned by structuredClone.
  if(Array.isArray(value)){
   if(value.length>10_000)fail();
   for(const key of Reflect.ownKeys(value))if(key!=='length'&&!/^(0|[1-9]\d*)$/.test(String(key)))fail();
   for(const child of value)scan(child,depth+1);
   return;
  }
  const childPrototype=Object.getPrototypeOf(value);
  if(childPrototype!==Object.prototype&&childPrototype!==null)fail();
  for(const key of Reflect.ownKeys(value)){
   if(typeof key!=='string'||FORBIDDEN_KEYS.has(key))fail();
   const descriptor=Object.getOwnPropertyDescriptor(value,key);
   if(!descriptor||!('value' in descriptor)||!descriptor.enumerable)fail();
   scan(descriptor.value,depth+1);
  }
 };
 for(const key of Reflect.ownKeys(overrides)){
  if(typeof key!=='string'||FORBIDDEN_KEYS.has(key)||!OVERRIDE_FIELDS.has(key))fail();
  const descriptor=Object.getOwnPropertyDescriptor(overrides,key);
  if(!descriptor||!('value' in descriptor)||!descriptor.enumerable)fail();
  scan(descriptor.value,1);
 }
 try{return structuredClone(overrides)}catch{fail()}
}
export function demoInput(overrides={}){
 const checked=checkedOverrides(overrides);
 const offer=(id,adjust=0)=>{let [packAmount,unit,pricePiasters]=amounts[id];return {ingredient:id,packAmount,unit,pricePiasters:pricePiasters+adjust,stockPacks:10,observedOn:'2026-12-26',validThrough:'2026-12-29'}};
 return {asOf:'2026-12-26',maxPriceAgeDays:3,people:2,budgetPiasters:18000,equipment:['stove','fridge'],allergies:[],dislikes:[],allowTwoStores:true,ingredients:structuredClone(INGREDIENTS),recipes:structuredClone(RECIPES),slots:[{date:'2026-12-26',meal:'breakfast'},{date:'2026-12-26',meal:'lunch'},{date:'2026-12-27',meal:'breakfast'},{date:'2026-12-27',meal:'lunch'}],pantry:[{ingredient:'rice',amount:300,unit:'g',expiresOn:'2026-12-27'},{ingredient:'oil',amount:100,unit:'ml',expiresOn:'2026-12-27'}],
 stores:[{id:'fixture_a',minimumPiasters:5000,deliveryPiasters:2500,offers:Object.keys(amounts).map(id=>offer(id,['rice','lentils'].includes(id)?-500:0))},{id:'fixture_b',minimumPiasters:3000,deliveryPiasters:2200,offers:Object.keys(amounts).map(id=>offer(id,['tomato','potato','fava'].includes(id)?-300:300))}],...checked};
}
