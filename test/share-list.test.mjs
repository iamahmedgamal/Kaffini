import test from 'node:test';
import assert from 'node:assert/strict';
import {buildShoppingListText} from '../src/share-list.mjs';

// Fixture arithmetic is exact: lines 1800+4600+7200 = subtotal 13600,
// subtotal + delivery 2200 = cart total = checkout total 15800.
const carts=[{store:'fixture_b',totalPiasters:15800,subtotalPiasters:13600,deliveryPiasters:2200,lines:[
  {ingredient:'bread',packs:1,packAmount:5,unit:'unit',costPiasters:1800,unused:1},
  {ingredient:'rice',packs:1,packAmount:1000,unit:'g',costPiasters:4600,unused:0},
  {ingredient:'eggs',packs:1,packAmount:30,unit:'unit',costPiasters:7200,unused:0},
]}];
const opts={carts,totalPiasters:15800,asOf:'2026-12-26',
  nameOf:id=>({bread:'عيش بلدي',rice:'أرز',eggs:'بيض'})[id],
  unitOf:u=>({unit:'وحدة',g:'جم'})[u],
  moneyOf:p=>(p/100).toFixed(2)+' ج.م'};

test('arabic shared list carries the fictional-price disclaimer and totals',()=>{
  const text=buildShoppingListText({...opts,lang:'ar'});
  assert.match(text,/أسعار افتراضية/);
  assert.match(text,/مش أسعار سوق حقيقية/);
  assert.match(text,/متجر افتراضي B — 158\.00 ج\.م/);
  assert.match(text,/عيش بلدي — هتشتري 1 × 5 وحدة · 18\.00 ج\.م · هيتبقى 1 وحدة/);
  assert.match(text,/بيض — هتشتري 1 × 30 وحدة · 72\.00 ج\.م/);
  assert.match(text,/قيمة المشتريات الافتراضية: 136\.00 ج\.م · توصيل افتراضي: 22\.00 ج\.م/);
  // Total carries the same fictional label as the shared plan, never a bare total.
  assert.match(text,/إجمالي الشراء الافتراضي: 158\.00 ج\.م/);
  assert.doesNotMatch(text,/^الإجمالي:/m);
  assert.doesNotMatch(text,/هيتبقى 0/);
});

test('fixture arithmetic sums exactly: lines = subtotal, +delivery = total',()=>{
  for(const cart of carts){
    assert.equal(cart.lines.reduce((s,l)=>s+l.costPiasters,0),cart.subtotalPiasters);
    assert.equal(cart.subtotalPiasters+cart.deliveryPiasters,cart.totalPiasters);
  }
  assert.equal(carts.reduce((s,c)=>s+c.totalPiasters,0),opts.totalPiasters);
});

test('picked items are marked and unpicked are not',()=>{
  const text=buildShoppingListText({...opts,lang:'ar',picked:new Set(['fixture_b:bread'])});
  assert.match(text,/✓ عيش بلدي/);
  assert.match(text,/○ أرز/);
  assert.match(text,/○ بيض/);
});

test('english shared list is fully english with disclaimer',()=>{
  const text=buildShoppingListText({...opts,lang:'en',
    nameOf:id=>({bread:'Baladi bread',rice:'Rice',eggs:'Eggs'})[id],
    unitOf:u=>({unit:'unit',g:'g'})[u],
    moneyOf:p=>(p/100).toFixed(2)+' EGP'});
  assert.match(text,/Fictional prices from an internal lab — not real market prices\./);
  assert.match(text,/Fictional store B — 158\.00 EGP/);
  assert.match(text,/Fictional basket subtotal: 136\.00 EGP · Fictional delivery: 22\.00 EGP/);
  assert.match(text,/Fictional checkout total: 158\.00 EGP/);
  assert.doesNotMatch(text,/^Total:/m);
  assert.doesNotMatch(text,/[\u0600-\u06FF]/);
});

test('pantry-only plan shares a covered message, never a zero-price list',()=>{
  const text=buildShoppingListText({...opts,carts:[],totalPiasters:0,lang:'ar'});
  // The fictional warning travels even when there is nothing to buy.
  assert.match(text,/أسعار افتراضية من تجربة داخلية — مش أسعار سوق حقيقية\./);
  assert.match(text,/متغطية من الموجود/);
  assert.doesNotMatch(text,/إجمالي/);
  assert.doesNotMatch(text,/0\.00/);
});

test('english pantry-only list still carries the fictional warning',()=>{
  const text=buildShoppingListText({...opts,carts:[],totalPiasters:0,lang:'en',
    nameOf:id=>id,unitOf:u=>u,moneyOf:p=>(p/100).toFixed(2)+' EGP'});
  assert.match(text,/Fictional prices from an internal lab — not real market prices\./);
  assert.match(text,/covered by your pantry/);
  assert.doesNotMatch(text,/total/i);
  assert.doesNotMatch(text,/[\u0600-\u06FF]/);
});

test('non-integer or negative totals are never printed',()=>{
  for(const bad of [15800.5,-100,NaN]){
    const text=buildShoppingListText({...opts,totalPiasters:bad,lang:'ar'});
    assert.doesNotMatch(text,/إجمالي الشراء الافتراضي/);
    assert.doesNotMatch(text,/NaN/);
  }
});
