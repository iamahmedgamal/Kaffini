import test from 'node:test';
import assert from 'node:assert/strict';
import {buildShoppingListText} from '../src/share-list.mjs';

const carts=[{store:'fixture_b',totalPiasters:15800,subtotalPiasters:13600,deliveryPiasters:2200,lines:[
  {ingredient:'bread',packs:1,packAmount:5,unit:'unit',costPiasters:1800,unused:1},
  {ingredient:'rice',packs:1,packAmount:1000,unit:'g',costPiasters:4600,unused:0},
]}];
const opts={carts,totalPiasters:15800,asOf:'2026-12-26',
  nameOf:id=>({bread:'عيش بلدي',rice:'أرز'})[id],
  unitOf:u=>({unit:'وحدة',g:'جم'})[u],
  moneyOf:p=>(p/100).toFixed(2)+' ج.م'};

test('arabic shared list carries the fictional-price disclaimer and totals',()=>{
  const text=buildShoppingListText({...opts,lang:'ar'});
  assert.match(text,/أسعار افتراضية/);
  assert.match(text,/مش أسعار سوق حقيقية/);
  assert.match(text,/متجر افتراضي B — 158\.00 ج\.م/);
  assert.match(text,/عيش بلدي — هتشتري 1 × 5 وحدة · 18\.00 ج\.م · هيتبقى 1 وحدة/);
  assert.match(text,/الإجمالي: 158\.00 ج\.م/);
  assert.doesNotMatch(text,/هيتبقى 0/);
});

test('picked items are marked and unpicked are not',()=>{
  const text=buildShoppingListText({...opts,lang:'ar',picked:new Set(['fixture_b:bread'])});
  assert.match(text,/✓ عيش بلدي/);
  assert.match(text,/○ أرز/);
});

test('english shared list is fully english with disclaimer',()=>{
  const text=buildShoppingListText({...opts,lang:'en',
    nameOf:id=>({bread:'Baladi bread',rice:'Rice'})[id],
    unitOf:u=>({unit:'unit',g:'g'})[u],
    moneyOf:p=>(p/100).toFixed(2)+' EGP'});
  assert.match(text,/Fictional prices from an internal lab — not real market prices\./);
  assert.match(text,/Fictional store B — 158\.00 EGP/);
  assert.match(text,/Total: 158\.00 EGP/);
  assert.doesNotMatch(text,/[\u0600-\u06FF]/);
});

test('pantry-only plan shares a covered message, never a zero-price list',()=>{
  const text=buildShoppingListText({...opts,carts:[],totalPiasters:0,lang:'ar'});
  assert.match(text,/متغطية من الموجود/);
  assert.doesNotMatch(text,/الإجمالي/);
  assert.doesNotMatch(text,/0\.00/);
});
