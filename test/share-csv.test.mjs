import test from 'node:test';
import assert from 'node:assert/strict';
import {buildShoppingListCsv, buildShoppingListText, shoppingListCsvFilename,
  SHARE_LIST_CSV_MAX_ROWS, SHARE_LIST_CSV_MAX_CHARS} from '../src/share-list.mjs';
import {buildMealPlanCsv, buildMealPlanText, mealPlanCsvFilename,
  SHARE_PLAN_CSV_MAX_ROWS, SHARE_PLAN_CSV_MAX_CHARS} from '../src/share-plan.mjs';

// Round 5 lane E: CSV export. The fictional disclaimer is a price_basis
// column on every data row; cells are spreadsheet-sanitized; caps drop
// middle rows but keep header, disclaimer and fictional totals.

const carts=[{store:'fixture_b',totalPiasters:15800,subtotalPiasters:13600,deliveryPiasters:2200,lines:[
  {ingredient:'bread',packs:1,packAmount:5,unit:'unit',costPiasters:1800,unused:1},
  {ingredient:'rice',packs:1,packAmount:1000,unit:'g',costPiasters:4600,unused:0},
  {ingredient:'eggs',packs:1,packAmount:30,unit:'unit',costPiasters:7200,unused:0},
]}];
const listOpts={carts,totalPiasters:15800,asOf:'2026-12-26',
  nameOf:id=>({bread:'عيش بلدي',rice:'أرز',eggs:'بيض'})[id],
  unitOf:u=>({unit:'وحدة',g:'جم'})[u],
  moneyOf:p=>(p/100).toFixed(2)+' ج.م'};
const plan=[
  {date:'2026-12-26',meal:'breakfast',recipe:'ful',servings:2,reusedServings:0},
  {date:'2026-12-27',meal:'lunch',recipe:'koshari',servings:2,reusedServings:2},
];
const planOpts={plan,totalPiasters:15800,budgetPiasters:18000,people:2,asOf:'2026-12-26',
  nameOf:id=>({ful:'فول',koshari:'كشري'})[id],
  mealOf:m=>({breakfast:'فطار',lunch:'غدا'})[m],
  dayOf:d=>d,moneyOf:p=>(p/100).toFixed(2)+' ج.م'};

const rowsOf=csv=>csv.replace(/^\uFEFF/,'').trimEnd().split('\r\n');
const dataRows=csv=>rowsOf(csv).slice(1);

test('arabic list csv: BOM, CRLF, disclaimer on every row, exact money',()=>{
  const csv=buildShoppingListCsv({...listOpts,lang:'ar',picked:new Set(['fixture_b:bread'])});
  assert.ok(csv.startsWith('\uFEFFنوع السطر,المتجر الافتراضي,الصنف,'));
  assert.ok(csv.endsWith('\r\n'));
  assert.doesNotMatch(csv.replaceAll('\r\n',''),/\n/);
  const rows=dataRows(csv);
  assert.equal(rows.length,7); // 3 items + subtotal + delivery + store_total + checkout
  for(const row of rows)
    assert.match(row,/أسعار افتراضية — مش أسعار سوق حقيقية \(تاريخ المثال: 2026-12-26\)$/);
  assert.match(rows[0],/^item,B,عيش بلدي,نعم,1,5,وحدة,1,1800,18\.00 ج\.م,/);
  assert.match(rows[1],/^item,B,أرز,لا,1,1000,جم,0,4600,46\.00 ج\.م,/);
  assert.match(rows[3],/^subtotal,B,قيمة المشتريات الافتراضية,,,,,,13600,136\.00 ج\.م,/);
  assert.match(rows[4],/^delivery,B,توصيل افتراضي,,,,,,2200,22\.00 ج\.م,/);
  assert.match(rows[5],/^store_total,B,إجمالي المتجر الافتراضي,,,,,,15800,158\.00 ج\.م,/);
  assert.match(rows[6],/^checkout_total,,إجمالي الشراء الافتراضي,,,,,,15800,158\.00 ج\.م,/);
});

test('english list csv is fully english with disclaimer on every row',()=>{
  const csv=buildShoppingListCsv({...listOpts,lang:'en',
    nameOf:id=>({bread:'Baladi bread',rice:'Rice',eggs:'Eggs'})[id],
    unitOf:u=>u,moneyOf:p=>(p/100).toFixed(2)+' EGP'});
  assert.match(csv,/^\uFEFFrow_type,fictional_store,item,ticked,packs,pack_amount,unit,surplus,fictional_cost_piasters,fictional_cost,price_basis\r\n/);
  for(const row of dataRows(csv))
    assert.match(row,/Fictional prices — not real market prices \(fixture date: 2026-12-26\)$/);
  assert.match(csv,/^item,B,Rice,no,1,1000,g,0,4600,46\.00 EGP,/m);
  assert.match(csv,/^checkout_total,,Fictional checkout total,,,,,,15800,158\.00 EGP,/m);
  assert.doesNotMatch(csv,/[\u0600-\u06FF]/);
});

test('csv quoting preserves commas/quotes; formula cells are neutralized',()=>{
  const evil=[{store:'fixture_b',totalPiasters:100,subtotalPiasters:100,deliveryPiasters:0,lines:[
    {ingredient:'a',packs:1,packAmount:1,unit:'g',costPiasters:100,unused:0}]}];
  for(const name of ['Rice, "basmati"','=SUM(A1:A9)','+2+2','-2+2','@SUM(A1)','|calc','%PATH%']){
    const csv=buildShoppingListCsv({...listOpts,carts:evil,totalPiasters:100,lang:'en',
      nameOf:()=>name,unitOf:u=>u,moneyOf:()=>'=cmd'});
    const item=dataRows(csv)[0];
    if(name.includes(',')) assert.match(item,/^item,B,"Rice, ""basmati""",no,/);
    else assert.ok(item.startsWith("item,B,'"+name+',no,'),item);
    // A hostile money string cannot become a formula either.
    assert.match(item,/,'=cmd,/);
    assert.doesNotMatch(csv,/^=|,,=/m);
  }
});

test('csv names cannot forge rows or smuggle bidi/control characters',()=>{
  const csv=buildShoppingListCsv({...listOpts,lang:'ar',asOf:'2026-12-26\r\ncheckout_total,,مزيف',
    nameOf:id=>id==='rice'?'أرز\r\ncheckout_total,,1\u202E\u061C\u0085':listOpts.nameOf(id)});
  assert.equal(dataRows(csv).length,7);
  assert.doesNotMatch(csv,/[\u202E\u061C\u0085]/);
  assert.match(csv,/item,B,\"أرز checkout_total,,1\",/);
  assert.equal(csv.match(/^checkout_total/gm).length,1);
});

test('empty carts csv: covered note with disclaimer, never a zero total',()=>{
  for(const lang of ['ar','en']){
    const csv=buildShoppingListCsv({...listOpts,carts:[],totalPiasters:0,lang,
      nameOf:id=>id,unitOf:u=>u,moneyOf:p=>String(p)});
    const rows=dataRows(csv);
    assert.equal(rows.length,1);
    assert.match(rows[0],/^note,,/);
    assert.match(rows[0],lang==='ar'?/أسعار افتراضية/: /Fictional prices/);
    assert.doesNotMatch(csv,/checkout_total/);
  }
});

test('invalid list money/packs are empty cells; mismatches are flagged',()=>{
  const bad=[{store:'fixture_b',totalPiasters:99900,subtotalPiasters:13000,deliveryPiasters:2200.5,
    lines:[{ingredient:'rice',packs:0,packAmount:NaN,unit:'g',costPiasters:4600,unused:-1}]}];
  const csv=buildShoppingListCsv({...listOpts,carts:bad,totalPiasters:15800,lang:'en',
    nameOf:id=>id,unitOf:u=>u,moneyOf:p=>(p/100).toFixed(2)+' EGP'});
  assert.match(csv,/^item,B,rice,no,,,,,4600,46\.00 EGP,/m);
  assert.doesNotMatch(csv,/NaN|undefined|^delivery/m);
  assert.match(csv,/^note,B,Note: the items do not add up/m);
  assert.match(csv,/^note,,Note: the fictional total does not equal/m);
  assert.match(csv,/^checkout_total,,Fictional checkout total,,,,,,15800,/m);
  for(const badTotal of [15800.5,-100,NaN])
    assert.doesNotMatch(buildShoppingListCsv({...listOpts,totalPiasters:badTotal,lang:'ar'}),
      /checkout_total/);
});

test('list csv caps: rows and chars bounded, omitted counted, total survives',()=>{
  const many=[{store:'fixture_b',totalPiasters:15800,subtotalPiasters:13600,deliveryPiasters:2200,
    lines:Array.from({length:2000},()=>({ingredient:'rice',packs:1,packAmount:1000,unit:'g',
      costPiasters:4600,unused:0}))}];
  const csv=buildShoppingListCsv({...listOpts,carts:many,lang:'ar'});
  const rows=dataRows(csv);
  assert.ok(rows.length<=SHARE_LIST_CSV_MAX_ROWS,`rows ${rows.length}`);
  assert.ok(csv.length<=SHARE_LIST_CSV_MAX_CHARS,`chars ${csv.length}`);
  // middle = 2000 items + subtotal + delivery + store_total + mismatch
  // note = 2004; kept middle rows + omitted must account for all of them
  // (the char cap may bind before the row cap).
  const omitted=Number(csv.match(/^omitted,,اتحذف (\d+) سطرًا عشان حد التصدير\.,/m)[1]);
  assert.equal((rows.length-2)+omitted,2004); // minus omitted + checkout rows
  assert.match(rows[rows.length-1],/^checkout_total,,إجمالي الشراء الافتراضي,,,,,,15800,/);
  for(const row of rows) assert.match(row,/أسعار افتراضية/);
  // Char cap binds before row cap when every name is at the length limit.
  const wide=buildShoppingListCsv({...listOpts,lang:'ar',
    carts:[{...many[0],lines:many[0].lines.slice(0,500)}],
    nameOf:()=>'أرز مصري طويل الاسم جدًا '.repeat(6).trim()});
  assert.ok(wide.length<=SHARE_LIST_CSV_MAX_CHARS,`chars ${wide.length}`);
  assert.match(wide,/^omitted,,/m);
  assert.match(wide,/^checkout_total,,إجمالي الشراء الافتراضي/m);
});

test('arabic plan csv: meals, summaries, disclaimer incl. nutrition on every row',()=>{
  const csv=buildMealPlanCsv({...planOpts,lang:'ar'});
  assert.ok(csv.startsWith('\uFEFFنوع السطر,التاريخ,اليوم,الوجبة,الوصفة,'));
  const rows=dataRows(csv);
  for(const row of rows)
    assert.match(row,/أسعار افتراضية — مش أسعار سوق حقيقية، ومش خطة غذائية \(تاريخ المثال: 2026-12-26\)$/);
  assert.match(rows[0],/^meal,2026-12-26,2026-12-26,فطار,فول,2,0,,,/);
  assert.match(rows[1],/^meal,2026-12-27,2026-12-27,غدا,كشري,2,2,,,/);
  assert.match(csv,/^note,,,,الأشخاص: 2,,,,,/m);
  assert.match(csv,/^checkout_total,,,,إجمالي الشراء الافتراضي,,,15800,158\.00 ج\.م,/m);
  assert.match(csv,/^budget,,,,الميزانية,,,18000,180\.00 ج\.م,/m);
  assert.match(csv,/^budget_left,,,,المتبقي من الميزانية \(افتراضي\),,,2200,22\.00 ج\.م,/m);
  assert.match(csv,/^per_person,,,,للفرد \(افتراضي\),,,7900,79\.00 ج\.م,/m);
});

test('english plan csv is fully english; over-budget and inexact split rules hold',()=>{
  const en={...planOpts,lang:'en',nameOf:id=>id,mealOf:m=>m,dayOf:d=>d,
    moneyOf:p=>(p/100).toFixed(2)+' EGP'};
  const csv=buildMealPlanCsv(en);
  assert.match(csv,/^\uFEFFrow_type,date,day,meal,recipe,servings,modeled_reused_servings,/);
  for(const row of dataRows(csv))
    assert.match(row,/"Fictional prices — not real market prices, and not a nutrition plan \(fixture date: 2026-12-26\)"$/);
  assert.doesNotMatch(csv,/[\u0600-\u06FF]/);
  const over=buildMealPlanCsv({...en,budgetPiasters:15000});
  assert.match(over,/^over_budget,,,,Over budget by \(fictional\),,,800,8\.00 EGP,/m);
  assert.doesNotMatch(over,/budget_left/);
  // 15800 / 3 does not divide: no rounded share may pose as exact.
  assert.doesNotMatch(buildMealPlanCsv({...en,people:3}),/per_person/);
  for(const bad of [15800.5,-100,NaN]){
    const badCsv=buildMealPlanCsv({...en,totalPiasters:bad,budgetPiasters:bad});
    assert.doesNotMatch(badCsv,/checkout_total|^budget,|NaN/m);
  }
});

test('empty plan csv and impossible reused servings stay honest',()=>{
  const empty=buildMealPlanCsv({...planOpts,plan:[],totalPiasters:null,budgetPiasters:null,lang:'ar'});
  assert.equal(dataRows(empty).length,2); // note + people
  assert.match(empty,/^note,,,,مفيش خطة وجبات قابلة للحساب\.,/m);
  assert.match(empty,/أسعار افتراضية/);
  assert.doesNotMatch(empty,/checkout_total/);
  const weird=buildMealPlanCsv({...planOpts,lang:'ar',plan:[
    {date:'2026-12-26',meal:'lunch',recipe:'koshari',servings:2,reusedServings:5},
    {date:'2026-12-26',meal:'lunch',recipe:'ful',servings:NaN,reusedServings:-1}]});
  assert.match(weird,/^meal,2026-12-26,2026-12-26,غدا,كشري,2,,,/m);
  assert.match(weird,/^meal,2026-12-26,2026-12-26,غدا,فول,,,,/m);
  assert.doesNotMatch(weird,/NaN/);
});

test('plan csv formula/quoting sanitization and caps keep totals',()=>{
  const csv=buildMealPlanCsv({...planOpts,lang:'en',nameOf:()=>'=SUM(A1:A9)',
    mealOf:()=>'Lunch, late',dayOf:()=>'@today',moneyOf:()=>'+cmd'});
  assert.match(csv,/^meal,2026-12-26,'@today,"Lunch, late",'=SUM\(A1:A9\),2,0,,,/m);
  assert.match(csv,/,'\+cmd,/);
  const many=Array.from({length:2000},(_,i)=>({date:'2026-12-26',meal:'lunch',
    recipe:'koshari',servings:2,reusedServings:0}));
  const capped=buildMealPlanCsv({...planOpts,plan:many,lang:'ar'});
  const rows=dataRows(capped);
  assert.ok(rows.length<=SHARE_PLAN_CSV_MAX_ROWS,`rows ${rows.length}`);
  assert.ok(capped.length<=SHARE_PLAN_CSV_MAX_CHARS,`chars ${capped.length}`);
  // tail = people + checkout + budget + budget_left + per_person (5);
  // kept meal rows + omitted must account for all 2000 meals (the char
  // cap may bind before the row cap).
  const omitted=Number(capped.match(/^omitted,,,,اتحذف (\d+) سطرًا عشان حد التصدير\.,/m)[1]);
  assert.equal(rows.filter(r=>r.startsWith('meal,')).length+omitted,2000);
  assert.match(rows[rows.length-1],/^per_person,,,,للفرد \(افتراضي\),,,7900,/);
  for(const row of rows) assert.match(row,/أسعار افتراضية/);
});

test('csv filenames carry fictional marker and only a real ISO date',()=>{
  assert.equal(shoppingListCsvFilename('2026-12-26'),
    'kaffini-shopping-list-fictional-2026-12-26.csv');
  assert.equal(mealPlanCsvFilename('2026-12-26'),
    'kaffini-meal-plan-fictional-2026-12-26.csv');
  for(const bad of ['', 'junk', '2026-13-40', '2026-12-26\n../evil', '../../etc/passwd']){
    assert.equal(shoppingListCsvFilename(bad),'kaffini-shopping-list-fictional.csv');
    assert.equal(mealPlanCsvFilename(bad),'kaffini-meal-plan-fictional.csv');
  }
});

test('csv builders are pure and deterministic on frozen input',()=>{
  const frozenCarts=Object.freeze(carts.map(c=>Object.freeze(
    {...c,lines:Object.freeze(c.lines.map(l=>Object.freeze({...l})))})));
  const frozenPlan=Object.freeze(plan.map(s=>Object.freeze({...s})));
  assert.equal(buildShoppingListCsv({...listOpts,carts:frozenCarts,lang:'ar'}),
    buildShoppingListCsv({...listOpts,carts:frozenCarts,lang:'ar'}));
  assert.equal(buildMealPlanCsv({...planOpts,plan:frozenPlan,lang:'ar'}),
    buildMealPlanCsv({...planOpts,plan:frozenPlan,lang:'ar'}));
});

test('text shares strip bidi marks, C1 controls and zero-width characters',()=>{
  const dirty='أرز\u200F\u061C\u0085\u200B\uFEFF';
  const list=buildShoppingListText({...listOpts,lang:'ar',
    nameOf:id=>id==='rice'?dirty:listOpts.nameOf(id)});
  assert.doesNotMatch(list,/[\u200F\u061C\u0085\u200B\uFEFF]/);
  assert.match(list,/☐ أرز —/);
  const planText=buildMealPlanText({...planOpts,lang:'ar',
    nameOf:id=>id==='ful'?'فول\u200E\u009F':planOpts.nameOf(id)});
  assert.doesNotMatch(planText,/[\u200E\u009F]/);
  assert.match(planText,/· فطار: فول \(2 حصة\)/);
});
