import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {importSpinneysReference} from '../src/supermarket-offer-reference.mjs';
const input = JSON.parse(readFileSync(new URL('../data/spinneys-offer-reference-20261227.json', import.meta.url)));
const result = () => importSpinneysReference(structuredClone(input));
test('five exact observed prices preserve cents and denominators', () => {
  assert.deepEqual(result().rows.map(x => [x.candidateIngredientId,x.quantity,x.unit,x.pricePiasters,x.comparisonPiasters,x.weightedQuote]), [
    ['flour',1000,'g',2795,3995,false], ['cheese',200,'g',3190,3999,true], ['milk',1000,'ml',5625,5725,false],
    ['rice',5000,'g',18895,19900,false], ['pasta',400,'g',2595,2795,false],
  ]);
});
test('unknown area, validity, stock and form never qualify as planner or average', () => {
  for (const x of result().rows) {
    assert.equal(x.region,null); assert.equal(x.validFrom,null); assert.equal(x.validTo,null);
    assert.equal(x.stock,'unverified'); assert.equal(x.availability,'unverified');
    assert.equal(x.matchStatus,'needs_form_review'); assert.equal(x.eligibleForPlanner,false); assert.equal(x.eligibleForMarketAverage,false);
    assert.equal(x.priceKind,'seller_promotion_reference');
  }
});
test('exact unit rates without pack ambiguity or premature rounding', () => {
  assert.deepEqual(result().rows.map(x=>x.unitPriceRatio.numerator/x.unitPriceRatio.denominator), [27.95,159.5,56.25,37.79,64.875]);
});
for (const [name, change] of [
  ['foreign source', x => x.observations[0].sourceUrl='https://example.com/deals'],
  ['invalid date', x => x.observations[0].observedAtUtc='yesterday'],
  ['assumed area', x => x.observations[0].deliveryAreaLabel='Cairo'],
  ['weighted quantity changed', x => x.observations[0].cards[1].displayedPrices='31.90 EGP / 1 Kg 39.99 EGP / 1 Kg'],
  ['old comparison missing', x => x.observations[0].cards[0].displayedPrices='27.95 EGP'],
  ['old comparison below offer', x => x.observations[0].cards[0].displayedPrices='27.95 EGP 20.95 EGP'],
  ['duplicate card', x => x.observations[0].cards.push(x.observations[0].cards[0])],
  ['different title', x => x.observations[0].cards[0].title='Other flour'],
  ['wrong source for product', x => x.observations[0].cards.push(x.observations[1].cards[0])],
]) test('reject '+name, () => {const x=structuredClone(input);change(x);assert.throws(()=>importSpinneysReference(x));});
