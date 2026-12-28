// Isolated research adapter. Never import from checkout, pricebook, UI, or Worker.
// FAO FPMA contains CAPMAS national *urban-market averages*; no seller, stock,
// packaging equivalence, actual daily retail quote, or local geography.
export const FPMA = Object.freeze({
  catalogUrl: 'https://fpma.fao.org/giews/v4/global/price_module/api/v1/FpmaSerieDomestic/?iso3_country_code=EGY&limit=30',
  valuesBase: 'https://fpma.fao.org/giews/v4/global/price_module/api/v1/FpmaSeriePrice/',
  publisher: 'FAO FPMA',
  originalSource: 'Central Agency for Public Mobilization and Statistics (CAPMAS)',
  originalSourceUrl: 'https://www.capmas.gov.eg/',
  termsUrl: 'https://www.fao.org/contact-us/terms/db-terms-of-use/en/',
  geographicCoverage: 'Egypt national urban-market average',
  referenceOnly: true, checkoutEligible: false, plannerEligible: false,
  rightsStatus: 'third_party_rights_pending',
});
// Literal commodity/variant/unit tuples as documented in current series metadata.
// No conversion to recipe ingredient, retail package, whole chicken kilogram, etc.
const allowed = new Map([
 ['Sugar','Kg'], ['Cottonseed oil','Liter'], ['Wheat','Kg'], ['Rice (packaged)','Kg'],
 ['Oranges (Navel)','Kg'], ['Onions','Kg'], ['Milk','Liter'], ['Rice (unpackaged)','Kg'],
 ['Chicken','1 unit'], ['Wheat (flour)','Kg'], ['Potatoes','Kg'], ['Tomatoes','Kg'],
 ['Beef meat','Kg'], ['Bananas','Kg'], ['Eggs','1 unit'], ['Fish (Tilapia)','Kg'],
]);
const variant = new Map([['Wheat','Wheat grain'], ['Milk','Fresh'], ['Chicken','Slaughtered'], ['Bananas','Small size'], ['Eggs','Medium size']]);
const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
const DAY = 86400000, maxAge = 30;
function isoDay(s) {
 if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s) || !Number.isFinite(Date.parse(s)) || new Date(Date.parse(s)).toISOString().slice(0,10)!==s) throw new TypeError('invalid_date');
 return Date.parse(s);
}
function monthStart(s) { const d = isoDay(s); if (!s.endsWith('-01')) throw new TypeError('not_month_start'); return d; }
function monthEnd(s) {
 monthStart(s); const [y,m]=s.split('-').map(Number);
 return new Date(Date.UTC(y,m,0)).toISOString().slice(0,10);
}
function assert(ok, reason) { if (!ok) throw new TypeError(reason); }
function inspectSeries(s) {
 assert(s && uuid.test(s.uuid??''), 'invalid_series_uuid');
 assert(s.iso3_country_code==='EGY' && s.country_name==='Egypt','not_egypt');
 assert(s.market_name==='National Average' && s.market_type==='Retail' && s.market_info==='Average for markets located in urban areas of the country.','unexpected_market_geography');
 assert(s.source===523 && s.source_name===FPMA.originalSource && s.source_url===FPMA.originalSourceUrl,'unexpected_source');
 assert(s.price_type==='RETAIL' && s.currency==='EGP','wrong_currency_or_price_type');
 assert(allowed.get(s.commodity_name)===s.measure_unit_label,'unknown_commodity_or_unit');
 assert(s.commodity_info===(variant.get(s.commodity_name)??''),'wrong_commodity_variant');
 assert(s.conversion_factor===(s.measure_unit_label==='Kg'?1:null),'unexpected_conversion_factor');
 assert(Array.isArray(s.periodicity) && s.periodicity.length===1 && s.periodicity[0].period==='monthly','not_monthly');
 const p=s.periodicity[0];
 assert(monthStart(p.start_date)<=monthStart(p.end_date),'invalid_period_range');
 return {s,period:p.end_date};
}
// A malformed/partial catalog is not a successful smaller update.
export function inspectFpmaCatalog(doc) {
 assert(doc && Array.isArray(doc.results) && doc.count===doc.results.length && doc.count===allowed.size && doc.next===null,'incomplete_or_changed_catalog');
 const seen=new Set(), ids=new Set();
 const entries=doc.results.map(x=>{
  const y=inspectSeries(x), name=y.s.commodity_name;
  assert(!seen.has(name) && !ids.has(y.s.uuid),'duplicate_catalog_series');
  seen.add(name);ids.add(y.s.uuid);
  return {uuid:y.s.uuid,commodity:name,unit:y.s.measure_unit_label,detail:y.s.commodity_info,month:y.period};
 });
 return entries.sort((a,b)=>a.commodity.localeCompare(b.commodity));
}
export function parseFpmaReference(series, values, asOf) {
 const {s,period}=inspectSeries(series);
 const now=isoDay(asOf), end=isoDay(monthEnd(period)); 
 assert(end<=now,'future_or_incomplete_month');
 assert(values && values.uuid===s.uuid && Array.isArray(values.datapoints),'wrong_series_values');
 // Metadata end point has to be the exact one and date advertised, not an
 // older point; never silently map or average duplicates. Nonmonthly points
 // are not valid evidence for this adapter.
 const current=values.datapoints.filter(x=>x?.periodicity==='monthly' && x.date===period);
 assert(current.length===1,'missing_or_duplicate_month');
 const newer=values.datapoints.filter(x=>x?.periodicity==='monthly' && typeof x.date==='string' && isoDay(x.date)>isoDay(period));
 assert(newer.length===0,'metadata_value_date_mismatch');
 const point=current[0];
 assert(point.conversion_factor===s.conversion_factor,'unexpected_value_conversion_factor');
 const v=point.price_value, p=Math.round(v*100);
 assert(typeof v==='number' && Number.isFinite(v) && Number.isSafeInteger(p) && p>0 && Math.abs(v*100-p)<1e-7,'invalid_literal_egp_price');
 const ageDaysSinceMonthEnd=(now-end)/DAY;
 return Object.freeze({
  source:FPMA, seriesUuid:s.uuid, commodity:s.commodity_name, commodityVariant:s.commodity_info,
  currency:'EGP', unit:s.measure_unit_label, valuePiasters:p,
  observationMonth:period.slice(0,7), monthEnd:monthEnd(period), asOf,
  ageDaysSinceMonthEnd, freshness:ageDaysSinceMonthEnd>maxAge?'stale_reference':'dated_reference',
  sourceType:'monthly_market_aggregate_reference', seller:null, stock:null,
  geographicCoverage:FPMA.geographicCoverage, sourceUrl:FPMA.valuesBase+s.uuid+'/',
  rightsStatus:FPMA.rightsStatus, referenceOnly:true, checkoutEligible:false, plannerEligible:false,
 });
}
// No function outputs a cart/pricebook feed. This explicitly keeps all stale,
// future, malformed and pending-rights material off the live-price path.
export function assessFpmaResearchCatalog({catalog,valuesByUuid,asOf}) {
 const refs=inspectFpmaCatalog(catalog);
 const rows=[], issues=[];
 for(const meta of refs){
  const s=catalog.results.find(r=>r.uuid===meta.uuid);
  try { rows.push(parseFpmaReference(s, valuesByUuid?.[s.uuid],asOf)); }
  catch(e) { issues.push({commodity:meta.commodity,reason:e.message}); }
 }
 return {rows,issues,status:'research_only_not_publishable',referenceOnly:true,checkoutEligible:false,plannerEligible:false,rightsStatus:FPMA.rightsStatus};
}
