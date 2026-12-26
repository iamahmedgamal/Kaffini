import test from 'node:test';
import assert from 'node:assert/strict';
import {buildMealPlanText} from '../src/share-plan.mjs';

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
  assert.match(text,/السبت، 26 ديسمبر\n· فطار: فول \(2 حصة\)/);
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
