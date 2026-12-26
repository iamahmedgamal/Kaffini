/**
 * Original, synthetic Egyptian-style menu with fictional price/stock
 * examples. Not a real retailer, market-price, or nutritional dataset:
 * every store id is `fixture_*`, every price/stock/date below was invented
 * for this lab, and nothing here may be presented as observed market data.
 *
 * Ingredient ids shared with the expanded catalog (`src/catalog-data.mjs`)
 * deliberately carry the catalog's exact Arabic/English names, unit, and
 * allergen declaration. The web layer merges fixture names over catalog
 * names for search/display, so a shorter fixture name (plain «أرز» for dry
 * white rice) or a weaker allergen declaration (`[]` for fava, `[]`
 * instead of unknown `null` for unspecified oil) would silently make
 * catalog recipes unfindable by their catalog terms and let declared
 * allergies slip past the priced demo. `spice_mix` is the one fixture-only
 * ingredient: an unspecified seasoning whose allergens are unknown
 * (`null`), kept so the unknown-allergen path stays exercised.
 */
const item=(ingredient,amount,unit)=>({ingredient,amount,unit});
const ing=(id,ar,en,unit,allergens=[])=>({id,ar,en,unit,allergens});
export const INGREDIENTS=[
 ing('fava','فول مطبوخ ومصفّى','Cooked drained fava beans','g',['fava']),ing('bread','عيش بلدي','Baladi bread','unit',['wheat','gluten']),
 ing('tomato','طماطم','Tomatoes','g'),ing('oil','زيت نباتي (النوع غير محدد)','Vegetable oil (type not specified)','ml',null),ing('egg','بيض','Eggs','unit',['egg']),
 ing('rice','أرز أبيض جاف','Dry white rice','g'),ing('lentils','عدس بني جاف','Dry brown lentils','g'),ing('onion','بصل','Onions','g'),
 ing('potato','بطاطس','Potatoes','g'),ing('cheese','جبنة بيضا سادة','Plain white cheese','g',['milk']),
 ing('spice_mix','خلطة توابل غير محددة','Unspecified seasoning','g',null),
];
export const RECIPES=[
 {id:'fava_plate',ar:'طبق فول وطماطم',en:'Fava and tomato plate',meals:['breakfast','dinner'],equipment:['stove'],servings:2,leftoverDays:1,items:[item('fava',400,'g'),item('bread',2,'unit'),item('tomato',160,'g'),item('oil',15,'ml')]},
 {id:'eggs_plate',ar:'بيض بالطماطم',en:'Eggs and tomatoes',meals:['breakfast','dinner'],equipment:['stove'],servings:2,leftoverDays:0,items:[item('egg',4,'unit'),item('tomato',200,'g'),item('oil',15,'ml'),item('bread',2,'unit')]},
 {id:'rice_lentils',ar:'أرز بالعدس والبصل',en:'Rice with lentils and onions',meals:['lunch','dinner'],equipment:['stove'],servings:4,leftoverDays:1,items:[item('rice',200,'g'),item('lentils',200,'g'),item('onion',120,'g'),item('oil',20,'ml')]},
 {id:'potato_pan',ar:'بطاطس وطماطم في الطاسة',en:'Potato and tomato skillet',meals:['lunch','dinner'],equipment:['stove'],servings:3,leftoverDays:1,items:[item('potato',600,'g'),item('tomato',250,'g'),item('onion',100,'g'),item('oil',20,'ml')]},
 {id:'cheese_bread',ar:'عيش وجبنة وطماطم',en:'Bread, cheese and tomatoes',meals:['breakfast'],equipment:[],servings:2,leftoverDays:0,items:[item('cheese',160,'g'),item('bread',2,'unit'),item('tomato',150,'g')]},
 {id:'oven_potato',ar:'صينية بطاطس بسيطة',en:'Simple oven potatoes',meals:['lunch','dinner'],equipment:['oven'],servings:3,leftoverDays:1,items:[item('potato',650,'g'),item('onion',120,'g'),item('oil',20,'ml')]},
 // Dry amounts are per batch: 70g rice + 60g lentils per serving, and at
 // most 2g of unspecified seasoning per serving (was 90/75/5g, which no
 // home batch would use and which dwarfed the 50/50g rice_lentils batch).
 {id:'seasoned_rice',ar:'أرز وعدس بخلطة غير محددة',en:'Rice and lentils with unspecified seasoning',meals:['lunch'],equipment:['stove'],servings:2,leftoverDays:1,items:[item('rice',140,'g'),item('lentils',120,'g'),item('onion',80,'g'),item('spice_mix',4,'g')]},
];
const DEMO_AS_OF='2026-12-26',DEMO_MAX_PRICE_AGE_DAYS=3;
const DEMO_SLOTS=[{date:'2026-12-26',meal:'breakfast'},{date:'2026-12-26',meal:'lunch'},{date:'2026-12-27',meal:'breakfast'},{date:'2026-12-27',meal:'lunch'}];
const DEMO_PANTRY=[{ingredient:'rice',amount:300,unit:'g',expiresOn:'2026-12-27'},{ingredient:'oil',amount:100,unit:'ml',expiresOn:'2026-12-27'}];
/**
 * Two invented stores. Prices are round invented piasters (not observed
 * market prices); neither store is cheapest for everything, so the
 * single-vs-two-store comparison stays meaningful. Pack sizes, stock, and
 * observation/validity dates vary per offer instead of one uniform
 * 10-packs/same-day row repeated 22 times, while every offer stays fresh
 * at DEMO_AS_OF (age <= DEMO_MAX_PRICE_AGE_DAYS) and valid through the
 * last demo slot, so the default demo is always priced. Stale, future,
 * out-of-stock, and minimum-blocked offers live in
 * `data/synthetic-fixtures.json` cases, not in the default demo.
 */
const offer=(ingredient,packAmount,unit,pricePiasters,stockPacks,observedOn,validThrough)=>({ingredient,packAmount,unit,pricePiasters,stockPacks,observedOn,validThrough});
const STORE_FIXTURES=[
 {id:'fixture_a',minimumPiasters:5000,deliveryPiasters:2500,offers:[
  offer('fava',500,'g',2600,6,'2026-12-25','2026-12-28'),offer('bread',5,'unit',1500,8,'2026-12-24','2026-12-28'),
  offer('tomato',1000,'g',1700,5,'2026-12-25','2026-12-29'),offer('oil',750,'ml',6500,4,'2026-12-24','2026-12-29'),
  offer('egg',6,'unit',4200,7,'2026-12-25','2026-12-28'),offer('rice',1000,'g',3100,9,'2026-12-24','2026-12-29'),
  offer('lentils',500,'g',3700,5,'2026-12-25','2026-12-29'),offer('onion',1000,'g',1700,6,'2026-12-24','2026-12-28'),
  offer('potato',1000,'g',2200,7,'2026-12-25','2026-12-28'),offer('cheese',250,'g',3900,4,'2026-12-24','2026-12-28'),
  offer('spice_mix',50,'g',1200,6,'2026-12-25','2026-12-29'),
 ]},
 {id:'fixture_b',minimumPiasters:3000,deliveryPiasters:2200,offers:[
  offer('fava',500,'g',2300,5,'2026-12-26','2026-12-29'),offer('bread',5,'unit',1800,7,'2026-12-25','2026-12-29'),
  offer('tomato',1000,'g',1400,9,'2026-12-26','2026-12-30'),offer('oil',750,'ml',6800,3,'2026-12-25','2026-12-30'),
  // Larger egg tray and seasoning pack than fixture_a: pack-size variety
  // with a bulk unit price for eggs, a worse unit price for seasoning.
  offer('egg',10,'unit',7200,6,'2026-12-26','2026-12-29'),offer('rice',1000,'g',3900,4,'2026-12-25','2026-12-30'),
  offer('lentils',500,'g',4500,3,'2026-12-26','2026-12-30'),offer('onion',1000,'g',2000,8,'2026-12-25','2026-12-29'),
  offer('potato',1000,'g',1900,6,'2026-12-26','2026-12-29'),offer('cheese',250,'g',4200,5,'2026-12-25','2026-12-29'),
  offer('spice_mix',100,'g',2700,4,'2026-12-26','2026-12-30'),
 ]},
];
// Load-time self-check: a future fixture edit that duplicates an id or an
// Arabic/English name, references an unknown ingredient, mismatches a unit,
// leaves the engine's ranges, or makes the default demo unpriced (stale,
// expired, out-of-stock, or missing offers; expired pantry; past slots)
// fails loudly here instead of silently changing every demo/test built on
// these fixtures. Exports are then deep-frozen so no caller can mutate the
// shared source for the next caller; demoInput always hands out clones.
{
 const bad=()=>{const error=new Error('fixture_invalid');error.code='fixture_invalid';throw error};
 const idOk=v=>typeof v==='string'&&/^[a-z][a-z0-9_-]{0,39}$/.test(v)&&!['__proto__','constructor','prototype'].includes(v);
 // Fold exactly the distinctions recipe search folds (diacritics, hamza
 // forms, ة/ه, ى/ي, ؤ/و, ئ/ي), so two names search cannot tell apart are
 // rejected as duplicates instead of shadowing each other in results.
 const nameKey=v=>v.normalize('NFKC').replace(/[\u0640\u064b-\u0652\u0670]/g,'').replace(/[إأآٱ]/g,'ا').replace(/ة/g,'ه').replace(/ى/g,'ي').replace(/ؤ/g,'و').replace(/ئ/g,'ي').replace(/\s+/g,' ').trim().toLowerCase();
 const units=new Set(['g','ml','unit']),meals=new Set(['breakfast','lunch','dinner']);
 // Closed vocabularies: a typo'd allergen/equipment token would otherwise
 // silently never match a declared allergy or an available appliance.
 const allergenVocab=new Set(['fava','wheat','gluten','egg','milk','sesame','fish','peanut','soy','tree_nut','shellfish','mustard','celery','sulfites','lupin']);
 const equipmentVocab=new Set(['stove','oven','fridge','food_thermometer']);
 // Per-serving sanity ceilings catch 10x amount typos without dictating
 // recipes: no fixture serving needs >500g, >60ml, or >6 units of one item.
 const perServingCeiling={g:500,ml:60,unit:6};
 const dateOk=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&new Date(v+'T00:00:00Z').toISOString().slice(0,10)===v;
 const dayMs=86_400_000,ms=v=>Date.parse(v+'T00:00:00Z');
 const byId=new Map();
 for(const [list,isIngredient] of [[INGREDIENTS,true],[RECIPES,false]]){
  const ids=new Set(),names={ar:new Set(),en:new Set()};
  for(const entry of list){
   if(!idOk(entry.id)||ids.has(entry.id))bad();ids.add(entry.id);
   for(const lang of ['ar','en']){
    const name=entry[lang];
    if(typeof name!=='string'||name.trim()!==name||/\s{2,}|[\u0000-\u001f\u007f]/.test(name)||name.length>120||names[lang].has(nameKey(name)))bad();
    // Arabic names must be searchable Arabic, English names Latin: a
    // swapped or transliteration-only field breaks one language's search.
    if(lang==='ar'?!/[\u0627-\u064a]/.test(name):!/[A-Za-z]/.test(name))bad();
    names[lang].add(nameKey(name));
   }
   if(isIngredient){
    if(!units.has(entry.unit))bad();
    if(entry.allergens!==null&&(!Array.isArray(entry.allergens)||entry.allergens.some(a=>!allergenVocab.has(a))||new Set(entry.allergens).size!==entry.allergens.length))bad();
    byId.set(entry.id,entry);
   }else{
    if(!Number.isSafeInteger(entry.servings)||entry.servings<1||entry.servings>12)bad();
    if(!Number.isSafeInteger(entry.leftoverDays)||entry.leftoverDays<0||entry.leftoverDays>1)bad();
    if(!Array.isArray(entry.meals)||!entry.meals.length||entry.meals.some(m=>!meals.has(m))||new Set(entry.meals).size!==entry.meals.length)bad();
    if(!Array.isArray(entry.equipment)||entry.equipment.some(e=>!equipmentVocab.has(e))||new Set(entry.equipment).size!==entry.equipment.length)bad();
    if(!Array.isArray(entry.items)||!entry.items.length||entry.items.length>50)bad();
    const seen=new Set();
    for(const entryItem of entry.items){
     const ingredient=byId.get(entryItem.ingredient);
     if(!ingredient||seen.has(entryItem.ingredient)||entryItem.unit!==ingredient.unit)bad();
     seen.add(entryItem.ingredient);
     if(typeof entryItem.amount!=='number'||!Number.isFinite(entryItem.amount)||entryItem.amount<=0||entryItem.amount>1_000_000)bad();
     if(entryItem.amount/entry.servings>perServingCeiling[entryItem.unit])bad();
    }
   }
  }
 }
 // Every ingredient must be used by some recipe and offered by every demo
 // store: an orphan ingredient is unsearchable dead data, and a missing
 // offer would quietly make the default demo not computable.
 const used=new Set(RECIPES.flatMap(r=>r.items.map(i=>i.ingredient)));
 if(INGREDIENTS.some(i=>!used.has(i.id)))bad();
 if(!dateOk(DEMO_AS_OF)||!Number.isSafeInteger(DEMO_MAX_PRICE_AGE_DAYS)||DEMO_MAX_PRICE_AGE_DAYS<0||DEMO_MAX_PRICE_AGE_DAYS>30)bad();
 const slotKeys=new Set();let lastSlotDateSeen='';
 for(const slot of DEMO_SLOTS){
  const key=slot.date+'|'+slot.meal;
  if(!dateOk(slot.date)||slot.date<DEMO_AS_OF||slot.date<lastSlotDateSeen||!meals.has(slot.meal)||slotKeys.has(key))bad();
  slotKeys.add(key);lastSlotDateSeen=slot.date;
 }
 const pantrySeen=new Set();
 for(const lot of DEMO_PANTRY){
  const ingredient=byId.get(lot.ingredient);
  if(!ingredient||pantrySeen.has(lot.ingredient)||lot.unit!==ingredient.unit)bad();
  pantrySeen.add(lot.ingredient);
  if(typeof lot.amount!=='number'||!Number.isFinite(lot.amount)||lot.amount<=0||!dateOk(lot.expiresOn)||lot.expiresOn<DEMO_AS_OF)bad();
 }
 const lastSlotDate=DEMO_SLOTS.at(-1).date,storeIds=new Set();
 for(const store of STORE_FIXTURES){
  // Fictional labelling is structural: demo stores may only ever be
  // fixture_* ids, never anything that reads as a real retailer.
  if(!/^fixture_[a-z]$/.test(store.id)||storeIds.has(store.id))bad();storeIds.add(store.id);
  if(!Number.isSafeInteger(store.minimumPiasters)||store.minimumPiasters<=0||!Number.isSafeInteger(store.deliveryPiasters)||store.deliveryPiasters<0)bad();
  if(!Array.isArray(store.offers)||store.offers.length!==INGREDIENTS.length)bad();
  const offered=new Set();
  for(const entryOffer of store.offers){
   const ingredient=byId.get(entryOffer.ingredient);
   if(!ingredient||offered.has(entryOffer.ingredient)||entryOffer.unit!==ingredient.unit)bad();
   offered.add(entryOffer.ingredient);
   if(typeof entryOffer.packAmount!=='number'||!Number.isFinite(entryOffer.packAmount)||entryOffer.packAmount<=0)bad();
   if(entryOffer.unit==='unit'&&!Number.isSafeInteger(entryOffer.packAmount))bad();
   if(!Number.isSafeInteger(entryOffer.pricePiasters)||entryOffer.pricePiasters<=0)bad();
   if(!Number.isSafeInteger(entryOffer.stockPacks)||entryOffer.stockPacks<1)bad();
   if(!dateOk(entryOffer.observedOn)||!dateOk(entryOffer.validThrough))bad();
   if(entryOffer.observedOn>DEMO_AS_OF||ms(DEMO_AS_OF)-ms(entryOffer.observedOn)>DEMO_MAX_PRICE_AGE_DAYS*dayMs)bad();
   if(entryOffer.validThrough<lastSlotDate||entryOffer.validThrough<entryOffer.observedOn)bad();
  }
 }
 const freeze=value=>{if(value&&typeof value==='object'){for(const child of Object.values(value))freeze(child);Object.freeze(value)}return value};
 freeze(INGREDIENTS);freeze(RECIPES);freeze(DEMO_SLOTS);freeze(DEMO_PANTRY);freeze(STORE_FIXTURES);
}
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
 return {asOf:DEMO_AS_OF,maxPriceAgeDays:DEMO_MAX_PRICE_AGE_DAYS,people:2,budgetPiasters:18000,equipment:['stove','fridge'],allergies:[],dislikes:[],allowTwoStores:true,ingredients:structuredClone(INGREDIENTS),recipes:structuredClone(RECIPES),slots:structuredClone(DEMO_SLOTS),pantry:structuredClone(DEMO_PANTRY),stores:structuredClone(STORE_FIXTURES),...checked};
}
