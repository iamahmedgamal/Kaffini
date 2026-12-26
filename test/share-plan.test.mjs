import test from 'node:test';
import assert from 'node:assert/strict';
import {buildMealPlanText, SHARE_PLAN_MAX_CHARS} from '../src/share-plan.mjs';

const plan=[
  {date:'2026-12-26',meal:'breakfast',recipe:'ful',servings:2,reusedServings:0},
  {date:'2026-12-26',meal:'lunch',recipe:'koshari',servings:2,reusedServings:0},
  {date:'2026-12-27',meal:'lunch',recipe:'koshari',servings:2,reusedServings:2},
];
const opts={plan,totalPiasters:15800,budgetPiasters:18000,people:2,asOf:'2026-12-26',
  nameOf:id=>({ful:'فول',koshari:'كشري'})[id],
  mealOf:m=>({breakfast:'فطار',lunch:'غدا'})[m],
  dayOf:d=>({'2026-12-26':'السبت، 26 ديسمبر','2026-12-27':'الأحد، 27 ديسمبر'})[d],
  moneyOf:p=>(p/100).toFixed(2)+' ج.م'};

test('arabic shared plan carries disclaimer, days, meals and totals',()=>{
  const text=buildMealPlanText({...opts,lang:'ar'});
  assert.match(text,/أسعار افتراضية/);
  assert.match(text,/مش خطة غذائية/);
  assert.match(text,/\*السبت، 26 ديسمبر\*\n· فطار: فول \(2 حصة\)/);
  assert.match(text,/الأحد، 27 ديسمبر/);
  assert.match(text,/حصة من طبخة سابقة \(افتراضي\)/);
  assert.match(text,/إجمالي الشراء الافتراضي: 158\.00 ج\.م/);
  assert.match(text,/الميزانية: 180\.00 ج\.م/);
});

test('english shared plan is fully english',()=>{
  const text=buildMealPlanText({...opts,lang:'en',
    nameOf:id=>({ful:'Ful',koshari:'Koshari'})[id],
    mealOf:m=>({breakfast:'Breakfast',lunch:'Lunch'})[m],
    dayOf:d=>({'2026-12-26':'Saturday, 26 December','2026-12-27':'Sunday, 27 December'})[d],
    moneyOf:p=>(p/100).toFixed(2)+' EGP'});
  assert.match(text,/Fictional prices from an internal lab/);
  assert.match(text,/not a nutrition plan/);
  assert.match(text,/modeled reused servings/);
  assert.match(text,/Fictional checkout total: 158\.00 EGP/);
  assert.match(text,/Budget: 180\.00 EGP/);
  assert.doesNotMatch(text,/[\u0600-\u06FF]/);
});

test('empty plan shares an honest no-plan line, no invented total',()=>{
  const text=buildMealPlanText({...opts,plan:[],totalPiasters:null,budgetPiasters:null,lang:'ar'});
  // The fictional warning travels even when there is no plan.
  assert.match(text,/أسعار افتراضية من تجربة داخلية — مش أسعار سوق حقيقية، ومش خطة غذائية\./);
  assert.match(text,/مفيش خطة وجبات قابلة للحساب/);
  assert.doesNotMatch(text,/إجمالي/);
});

test('english empty plan still carries the fictional warning',()=>{
  const text=buildMealPlanText({...opts,plan:[],totalPiasters:null,budgetPiasters:null,lang:'en',
    nameOf:id=>id,mealOf:m=>m,dayOf:d=>d,moneyOf:p=>(p/100).toFixed(2)+' EGP'});
  assert.match(text,/Fictional prices from an internal lab — not real market prices, and not a nutrition plan\./);
  assert.match(text,/No computable meal plan\./);
  assert.doesNotMatch(text,/total/i);
  assert.doesNotMatch(text,/[\u0600-\u06FF]/);
});

test('non-integer or negative total/budget are never printed',()=>{
  for(const bad of [15800.5,-100,NaN]){
    const text=buildMealPlanText({...opts,totalPiasters:bad,budgetPiasters:bad,lang:'ar'});
    assert.doesNotMatch(text,/إجمالي الشراء الافتراضي/);
    assert.doesNotMatch(text,/الميزانية/);
    assert.doesNotMatch(text,/NaN/);
  }
});

// ---- round 4 lane G: WhatsApp formatting, date header, reconciliation, safety ----

test('whatsapp formatting: bold title/days/total, date range and count header',()=>{
  const text=buildMealPlanText({...opts,lang:'ar'});
  assert.match(text,/^\*خطة وجبات كفّيني\*$/m);
  assert.match(text,/من 2026-12-26 إلى 2026-12-27 · 3 وجبات في يومان/);
  assert.match(text,/^\*الأحد، 27 ديسمبر\*$/m);
  assert.match(text,/^\*إجمالي الشراء الافتراضي: 158\.00 ج\.م\*$/m);
  assert.match(text,/المتبقي من الميزانية \(افتراضي\): 22\.00 ج\.م/);
  assert.match(text,/للفرد \(افتراضي\): 79\.00 ج\.م/);
});

test('english header and reconciliation mirror the arabic',()=>{
  const text=buildMealPlanText({...opts,lang:'en',
    nameOf:id=>({ful:'Ful',koshari:'Koshari'})[id],
    mealOf:m=>({breakfast:'Breakfast',lunch:'Lunch'})[m],
    dayOf:d=>d,moneyOf:p=>(p/100).toFixed(2)+' EGP'});
  assert.match(text,/2026-12-26 to 2026-12-27 · 3 meals over 2 days/);
  assert.match(text,/Left from budget \(fictional\): 22\.00 EGP/);
  assert.match(text,/Per person \(fictional\): 79\.00 EGP/);
  assert.doesNotMatch(text,/[\u0600-\u06FF]/);
});

test('over-budget is stated plainly; inexact per-person split is omitted',()=>{
  const over=buildMealPlanText({...opts,lang:'ar',budgetPiasters:15000});
  assert.match(over,/فوق الميزانية بمقدار \(افتراضي\): 8\.00 ج\.م/);
  assert.doesNotMatch(over,/المتبقي/);
  // 15800 / 3 does not divide: no rounded share may pose as exact.
  const inexact=buildMealPlanText({...opts,lang:'ar',people:3});
  assert.doesNotMatch(inexact,/للفرد/);
  assert.doesNotMatch(buildMealPlanText({...opts,lang:'ar',people:1}),/للفرد/);
});

test('single day, single meal header uses singular forms',()=>{
  const text=buildMealPlanText({...opts,lang:'ar',plan:[plan[0]]});
  assert.match(text,/وجبة واحدة في يوم واحد/);
  assert.doesNotMatch(text,/من 2026/);
  const en=buildMealPlanText({...opts,lang:'en',plan:[plan[0]],
    nameOf:id=>id,mealOf:m=>m,dayOf:d=>d,moneyOf:p=>(p/100).toFixed(2)+' EGP'});
  assert.match(en,/1 meal over 1 day/);
  assert.match(en,/\(2 servings\)/);
});

test('invalid servings and impossible reused counts are omitted',()=>{
  const weird=[
    {date:'2026-12-26',meal:'lunch',recipe:'koshari',servings:NaN,reusedServings:0},
    {date:'2026-12-26',meal:'dinner',recipe:'ful',servings:2,reusedServings:5},
  ];
  const text=buildMealPlanText({...opts,lang:'ar',plan:weird,
    mealOf:m=>({lunch:'غدا',dinner:'عشا'})[m]});
  assert.match(text,/· غدا: كشري$/m);
  assert.match(text,/· عشا: فول \(2 حصة\)$/m);
  assert.doesNotMatch(text,/NaN|طبخة سابقة/);
});

test('names cannot inject lines or whatsapp markdown',()=>{
  const text=buildMealPlanText({...opts,lang:'ar',asOf:'2026-12-26\n*مزيف*',
    nameOf:id=>id==='ful'?'فول\n*إجمالي الشراء الافتراضي: 1.00 ج.م*':opts.nameOf(id)});
  assert.doesNotMatch(text,/^\*إجمالي الشراء الافتراضي: 1\.00/m);
  assert.equal(text.match(/^\*إجمالي الشراء الافتراضي:/gm).length,1);
  assert.match(text,/تاريخ المثال: 2026-12-26 مزيف/);
  assert.match(buildMealPlanText({...opts,lang:'ar',nameOf:()=>{throw new Error('x')}}),/ful/);
});

test('long plan truncates the middle but keeps disclaimer, total and budget',()=>{
  const many=Array.from({length:300},(_,i)=>({
    date:'2026-12-'+String(10+(i%18)).padStart(2,'0'),meal:'lunch',recipe:'koshari',
    servings:2,reusedServings:0}));
  const text=buildMealPlanText({...opts,lang:'ar',plan:many,
    nameOf:()=>'كشري مصري طويل الاسم '.repeat(4).trim(),dayOf:d=>d});
  assert.ok(text.length<=SHARE_PLAN_MAX_CHARS,`length ${text.length}`);
  assert.match(text,/أسعار افتراضية من تجربة داخلية — مش أسعار سوق حقيقية، ومش خطة غذائية\./);
  assert.match(text,/300 وجبة في 18 يومًا/);
  assert.match(text,/…اتحذف \d+ سطرًا عشان طول الرسالة\./);
  assert.match(text,/\*إجمالي الشراء الافتراضي: 158\.00 ج\.م\*/);
  assert.match(text,/الميزانية: 180\.00 ج\.م/);
});

test('empty plan has no date-range or count header',()=>{
  const text=buildMealPlanText({...opts,plan:[],totalPiasters:null,budgetPiasters:null,lang:'ar'});
  assert.doesNotMatch(text,/وجبات في|من 2026|المتبقي|للفرد/);
});
