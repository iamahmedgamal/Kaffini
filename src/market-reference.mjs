// WFP public HDX observations only; not a named retailer, package, stock or checkout.
export const WFP_REFERENCE_SOURCE=Object.freeze({publisher:'World Food Programme (WFP)',url:'https://data.humdata.org/dataset/wfp-food-prices-for-egypt',license:'CC BY-IGO',licenseUrl:'https://creativecommons.org/licenses/by/3.0/igo/',retrievedOn:'2026-12-27'});
// Published row titles and literal units preserved. No conversions from raw to
// cooked, whole chicken to boneless, fresh milk mass to volume, or dry beans
// to drained cooked. Explicitly do not feed this collection into checkout.
const date='2026-10-15', market='Cairo (national average)';
export const WFP_EGYPT_REFERENCE=Object.freeze([
 ['Rice','أرز','KG',2970],['Wheat flour (unpacked, 72%)','دقيق قمح سائب 72%','KG',2420],['Eggs (medium size)','بيض متوسط','1 piece',440],['Meat (buffalo)','لحم جاموسي','KG',30430],['Meat (chicken, farm)','لحم دجاج مزارع','KG',8750],['Cheese (local, Koreish)','جبنة قريش محلية','KG',10140],['Milk (fresh)','لبن طازج','KG',3640],['Oil (cotton)','زيت قطن','800 G',6640],['Beans (fava, dry)','فول جاف','KG',5830],['Beans (green)','فاصوليا خضراء','KG',4200],['Beans (kidney)','فاصوليا حمراء (kidney)','KG',7760],['Lentils','عدس','KG',6690],['Arugula','جرجير','KG',1500],['Eggplants','باذنجان','KG',1400],['Melons (cantaloupe)','كنتالوب','KG',3170],['Onions','بصل','KG',2000],['Tomatoes','طماطم','KG',2170],
].map(([commodity,ar,unit,pricePiasters])=>Object.freeze({commodity,ar,unit,pricePiasters,date,market,currency:'EGP',priceType:'Retail',priceFlag:'actual',sourceType:'market_aggregate_reference',checkoutEligible:false})));
export function assessWfpReference(asOf){
 if(typeof asOf!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(asOf)||!Number.isFinite(Date.parse(asOf))||new Date(Date.parse(asOf)).toISOString().slice(0,10)!==asOf)throw TypeError('invalid_reference_date');
 const ageDays=(Date.parse(asOf)-Date.parse(date))/86400000;
 return {source:WFP_REFERENCE_SOURCE,rows:ageDays<0?[]:WFP_EGYPT_REFERENCE,ageDays,status:ageDays<0?'future':ageDays>30?'stale':'dated_reference',checkoutEligible:false,coverage:'national_average_only'};
}
