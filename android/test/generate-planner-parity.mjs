import fs from 'node:fs';
import { demoInput } from '../../src/fixtures.mjs';
import { solveMealBudget } from '../../src/engine.mjs';
const base=demoInput();
const cases=[];
function add(id,input){cases.push({id,input,result:solveMealBudget(input)})}
add('base',base);
for(const people of [1,2,3,4,6,12])for(const budgetPiasters of [100,18000,50000])add('people-'+people+'-budget-'+budgetPiasters,demoInput({people,budgetPiasters}));
for(const equipment of [[],['stove'],['oven'],['fridge'],['stove','oven','fridge']])add('equipment-'+equipment.join('-'),demoInput({equipment}));
for(const allergies of [['milk'],['egg'],['fava'],['gluten'],['fish']])add('allergy-'+allergies[0],demoInput({allergies}));
for(const dislikes of [['rice'],['fava'],['tomato'],['bread']])add('dislike-'+dislikes[0],demoInput({dislikes}));
for(const pantry of [[],[{ingredient:'rice',amount:1000,unit:'g',expiresOn:'2026-12-27'}],[{ingredient:'oil',amount:500,unit:'ml',expiresOn:'2026-12-25'}]])add('pantry-'+cases.length,demoInput({pantry}));
for(const slots of [[base.slots[0]],base.slots.slice(0,2),[{date:'2026-12-26',meal:'dinner'},{date:'2026-12-27',meal:'dinner'}], [{date:'2026-12-26',meal:'breakfast'},{date:'2026-12-26',meal:'lunch'},{date:'2026-12-26',meal:'dinner'},{date:'2026-12-27',meal:'breakfast'},{date:'2026-12-27',meal:'lunch'},{date:'2026-12-27',meal:'dinner'}]])add('slots-'+cases.length,demoInput({slots}));
add('week-two-slots',demoInput({slots:[{date:'2026-12-26',meal:'breakfast'},{date:'2027-01-01',meal:'lunch'}]}));
add('week-six-slots',demoInput({slots:[{date:'2026-12-26',meal:'breakfast'},{date:'2026-12-27',meal:'lunch'},{date:'2026-12-28',meal:'dinner'},{date:'2026-12-29',meal:'breakfast'},{date:'2026-12-30',meal:'lunch'},{date:'2027-01-01',meal:'dinner'}]}));
add('no-prices',demoInput({stores:[]}));
add('single-only',demoInput({allowTwoStores:false}));
for(const change of ['expired','out-of-stock','unknown-stock','incomplete','minimum','stale','future']){
 const stores=structuredClone(base.stores);
 for(const s of stores)for(const o of s.offers){
  if(change==='expired'){o.validThrough='2026-12-25';o.observedOn='2026-12-24'}
  if(change==='out-of-stock')o.stockPacks=0;
  if(change==='unknown-stock')o.stockPacks=null;
  if(change==='incomplete')o.pricePiasters=null;
  if(change==='minimum')s.minimumPiasters=100000000;
  if(change==='stale')o.observedOn='2026-12-01';
  if(change==='future'){o.observedOn='2026-12-27';o.validThrough='2026-12-31'}
 }
 add(change,demoInput({stores}));
}
const date=i=>new Date(Date.UTC(2026,11,26+i)).toISOString().slice(0,10),week=Array.from({length:7},(_,i)=>['breakfast','lunch','dinner'].map(meal=>({date:date(i),meal}))).flat();
const weekly=over=>demoInput({slots:week,budgetPiasters:200000,...over});
add('weekly-beam-21',weekly());
const reorder=weekly();for(const key of ['recipes','ingredients','slots','stores','pantry'])reorder[key].reverse();for(const store of reorder.stores)store.offers.reverse();add('weekly-reordered',reorder);
add('weekly-budget-zero',weekly({budgetPiasters:0}));
add('weekly-no-prices',weekly({stores:[]}));
add('weekly-allergy',weekly({allergies:['milk']}));
add('weekly-large-household',weekly({people:12}));
add('weekly-one-store',weekly({allowTwoStores:false}));
add('weekly-no-fridge',weekly({equipment:['stove']}));
const exact=(over={})=>({asOf:date(0),people:2,budgetPiasters:5000,equipment:['stove'],ingredients:[{id:'rice',unit:'g',allergens:[]}],recipes:[{id:'plate',meals:['breakfast','lunch','dinner'],equipment:['stove'],servings:2,items:[{ingredient:'rice',amount:150,unit:'g'}]}],slots:week,pantry:[{ingredient:'rice',amount:500,unit:'g',expiresOn:date(0)}],stores:[{id:'shop',minimumPiasters:100,deliveryPiasters:500,offers:[{ingredient:'rice',unit:'g',packAmount:1000,stockPacks:10,pricePiasters:2000,observedOn:date(0),validThrough:date(0)}]}],...over});
add('weekly-exact-menu',exact());add('weekly-all-pantry',exact({pantry:[{ingredient:'rice',amount:3150,unit:'g',expiresOn:date(6)}],stores:[]}));
add('weekly-no-equipment',exact({equipment:[]}));add('weekly-unknown-allergen',exact({allergies:['milk'],ingredients:[{id:'rice',unit:'g',allergens:null}]}));
for(const patch of [{stockPacks:null},{observedOn:'2026-12-20'}]){const i=exact();Object.assign(i.stores[0].offers[0],patch);add('weekly-invalid-offer-'+cases.length,i)}
fs.writeFileSync(process.argv[2]||'android/planner-goldens.json',JSON.stringify(cases));
console.log('Generated',cases.length,'exact JS full-result parity goldens')
