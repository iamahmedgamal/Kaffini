// Offline, deliberately isolated offer evidence. Never imported by planner or price book.
const ROOT = 'https://www.spinneys-egypt.com';
const WEEK = ROOT + '/en/deals/week-deals';
const GROCERY = ROOT + '/en/category/grocery/deals';
const products = new Map([
  ['/en/product/rehana-fine-flour-1-kg-1kg', ['Rehana Flour Excellent - 1kg', WEEK, 'flour', 1000, 'g', false]],
  ['/en/product/domty-low-salt-cheese-by-weight', ['Domty Low Salt Cheese - Kg', WEEK, 'cheese', 200, 'g', true]],
  ['/en/product/al-marai-milk-half-cream-1-l', ['Almarai - Milk Half Cream - 1l', WEEK, 'milk', 1000, 'ml', false]],
  ['/en/product/al-saa-rice-5-kg-spinneys', ['Al Saa Rice - 5 Kg', GROCERY, 'rice', 5000, 'g', false]],
  ['/en/product/el-doha-elbow-pasta-400-gm-spinneys', ['Al Doha Elbow Pasta - 400 Gr', GROCERY, 'pasta', 400, 'g', false]],
]);
function assert(ok, message) { if (!ok) throw new Error(message); }
function money(value) {
  const [whole, fraction] = value.split('.');
  const count = Number(whole) * 100 + Number(fraction);
  assert(Number.isSafeInteger(count) && count > 0, 'Invalid price');
  return count;
}
export function importSpinneysReference(input) {
  assert(input?.schemaVersion === 'spinneys-manual-observation-v1' && Array.isArray(input.observations) && input.observations.length > 0, 'Invalid reference schema');
  const seen = new Set();
  const rows = [];
  for (const observation of input.observations) {
    const {sourceUrl, observedAtUtc, deliveryAreaLabel, cards} = observation;
    assert([WEEK, GROCERY].includes(sourceUrl), 'Unsupported source');
    const date = new Date(observedAtUtc);
    assert(Number.isFinite(date.getTime()) && date.toISOString() === observedAtUtc, 'Invalid observation timestamp');
    assert(deliveryAreaLabel === 'Select Area' && Array.isArray(cards) && cards.length > 0, 'Unverified region must remain explicitly unknown');
    for (const {title, productPath, displayedPrices} of cards) {
      const product = products.get(productPath);
      assert(product && product[0] === title && product[1] === sourceUrl && !seen.has(productPath), 'Unknown, mismatched or duplicate product');
      seen.add(productPath);
      const [, , candidateIngredientId, quantity, unit, weightedQuote] = product;
      const match = typeof displayedPrices === 'string' && displayedPrices.match(weightedQuote ?
        /^(\d{1,6}\.\d{2}) EGP \/ 0\.2 Kg (\d{1,6}\.\d{2}) EGP \/ 0\.2 Kg$/ :
        /^(\d{1,6}\.\d{2}) EGP (\d{1,6}\.\d{2}) EGP$/);
      assert(match, 'Unrecognized displayed prices or denominator');
      const pricePiasters = money(match[1]), comparisonPiasters = money(match[2]);
      assert(comparisonPiasters > pricePiasters, 'No supported promotion comparison');
      rows.push({
        seller: 'Spinneys Egypt', title, sourceUrl, productUrl: ROOT + productPath,
        observedAtUtc, observedDeliveryAreaLabel: deliveryAreaLabel, region: null,
        validFrom: null, validTo: null, stock: 'unverified', currency: 'EGP',
        quantity, unit, weightedQuote, pricePiasters, comparisonPiasters,
        // Ratio is an exact fraction in EGP per kg/l, not a checkout quote.
        unitPriceRatio: {numerator: pricePiasters * 10, denominator: quantity, unit: unit === 'g' ? 'kg' : 'l'},
        candidateIngredientId, matchStatus: 'needs_form_review',
        priceKind: 'seller_promotion_reference', availability: 'unverified',
        eligibleForPlanner: false, eligibleForMarketAverage: false,
      });
    }
  }
  return {schemaVersion: 'kaffini-seller-promotion-evidence-v1', rows};
}
