import test from 'node:test';
import assert from 'node:assert/strict';
import {FPMA,inspectFpmaCatalog,parseFpmaReference,assessFpmaResearchCatalog} from '../src/fpma-reference.mjs';
const id='11111111-1111-4111-8111-111111111111';
const raw={uuid:id,iso3_country_code:'EGY',country_name:'Egypt',market_name:'National Average',market_type:'Retail',market_info:'Average for markets located in urban areas of the country.',source:523,source_name:FPMA.originalSource,source_url:FPMA.originalSourceUrl,price_type:'RETAIL',currency:'EGP',commodity_name:'Tomatoes',commodity_info:'',measure_unit_label:'Kg',conversion_factor:1,periodicity:[{period:'monthly',start_date:'2020-01-01',end_date:'2026-10-01'}]};
const values={uuid:id,datapoints:[{price_value:12.34,conversion_factor:1,date:'2026-10-01',periodicity:'monthly'}]};
const clone=x=>structuredClone(x);
test('synthetic valid source reference is always isolated from checkout and planner; October month is stale on Dec28',()=>{
 const x=parseFpmaReference(raw,values,'2026-12-28');
 assert.equal(x.valuePiasters,1234);assert.equal(x.observationMonth,'2026-10');
 assert.equal(x.ageDaysSinceMonthEnd,58);assert.equal(x.freshness,'stale_reference');
 assert.equal(x.checkoutEligible,false);assert.equal(x.plannerEligible,false);assert.equal(x.rightsStatus,'third_party_rights_pending');assert.equal(x.seller,null);assert.equal(x.stock,null);
});
test('freshness boundary is based on END of month, never pretends current exact shopping date',()=>{
 assert.equal(parseFpmaReference(raw,values,'2026-11-30').freshness,'dated_reference');
 assert.equal(parseFpmaReference(raw,values,'2026-12-01').freshness,'stale_reference');
 assert.throws(()=>parseFpmaReference(raw,values,'2026-10-15'),/future_or_incomplete_month/);
 assert.throws(()=>parseFpmaReference(raw,values,'2026-02-30'),/invalid_date/);
});
test('reject wrong market, source, country, currency, commodity, variant and unit',()=>{
 for(const patch of [{market_info:'Cairo'}, {source:0},{iso3_country_code:'USA'}, {currency:'USD'}, {price_type:'WHOLESALE'},{commodity_name:'Oil'},{commodity_info:'unverified'}, {measure_unit_label:'Liter'}, {conversion_factor:0.1}]) assert.throws(()=>parseFpmaReference({...raw,...patch},values,'2026-12-28'));
});
test('reject wrong series, duplicate/missing month, metadata regression, nonmonthly, wrong unit factor and invalid literal EGP',()=>{
 const p=values.datapoints[0];
 for(const x of [{uuid:'other',datapoints:[p]},{uuid:id,datapoints:[p,p]},{uuid:id,datapoints:[{...p,date:'2026-09-01'}]},{uuid:id,datapoints:[p,{...p,date:'2026-11-01'}]},{uuid:id,datapoints:[{...p,periodicity:'daily'}]},{uuid:id,datapoints:[{...p,conversion_factor:2}]},...['12.34',0,-1,0.001,Infinity,NaN].map(price_value=>({uuid:id,datapoints:[{...p,price_value}]}))]) assert.throws(()=>parseFpmaReference(raw,x,'2026-12-28'));
});
test('preserves literal units, never converts whole chicken or eggs to kilogram',()=>{
 let s={...raw,commodity_name:'Chicken',commodity_info:'Slaughtered',measure_unit_label:'1 unit',conversion_factor:null};
 let v=clone(values);v.datapoints[0].conversion_factor=null;
 assert.equal(parseFpmaReference(s,v,'2026-12-28').unit,'1 unit');
 assert.throws(()=>parseFpmaReference({...s,measure_unit_label:'Kg'},v,'2026-12-28'));
});
test('catalog requires 16 known unique series, rejects pagination and truncation',()=>{
 assert.throws(()=>inspectFpmaCatalog({count:1,next:null,results:[raw]}),/incomplete/);
 assert.throws(()=>inspectFpmaCatalog({count:16,next:null,results:Array(16).fill(raw)}),/duplicate/);
});
test('complete synthetic catalog produces only research rows, all missing points remain named issues',()=>{
 const rows=[['Sugar','Kg',''],['Cottonseed oil','Liter',''],['Wheat','Kg','Wheat grain'],['Rice (packaged)','Kg',''],['Oranges (Navel)','Kg',''],['Onions','Kg',''],['Milk','Liter','Fresh'],['Rice (unpackaged)','Kg',''],['Chicken','1 unit','Slaughtered'],['Wheat (flour)','Kg',''],['Potatoes','Kg',''],['Tomatoes','Kg',''],['Beef meat','Kg',''],['Bananas','Kg','Small size'],['Eggs','1 unit','Medium size'],['Fish (Tilapia)','Kg','']].map(([commodity_name,measure_unit_label,commodity_info],i)=>({...raw,uuid:`11111111-1111-4111-8111-${String(i+1).padStart(12,'0')}`,commodity_name,measure_unit_label,commodity_info,conversion_factor:measure_unit_label==='Kg'?1:null}));
 const catalog={count:16,next:null,results:rows};assert.equal(inspectFpmaCatalog(catalog).length,16);
 const s=rows[0];const result=assessFpmaResearchCatalog({catalog,asOf:'2026-12-28',valuesByUuid:{[s.uuid]:{...values,uuid:s.uuid}}});
 assert.equal(result.rows.length,1);assert.equal(result.issues.length,15);assert.equal(result.checkoutEligible,false);assert.equal(result.plannerEligible,false);assert.equal(result.status,'research_only_not_publishable');
});
