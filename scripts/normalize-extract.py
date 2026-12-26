import json,glob,re,datetime,collections,os
base=datetime.date(2026,12,27)
out=[]
def age_date(days):
 return str(base-datetime.timedelta(days=int(days))) if days is not None else None
for f in sorted(glob.glob(os.path.expanduser('~/workspace/kaffini-price-extract/*.json'))):
 d=json.load(open(f)); rows=d if isinstance(d,list) else next((d[k] for k in ('items','entries','prices') if isinstance(d.get(k),list)),[])
 for r in rows:
  seller=r.get('seller') or r.get('retailer') or r.get('source') or ''
  price=r.get('price_egp',r.get('price'))
  if price is None: continue
  if 'stale_currency_unverified' in str(r): continue
  obs=r.get('price_date') or r.get('observed_on') or r.get('observed_date')
  # amazon-noon.json carries no crawl age; ages from its worker report
  CRAWL={('Amazon.eg','rice'):309,('Amazon.eg','pasta'):232,('Amazon.eg','flour'):232,('Amazon.eg','cooking_oil'):225,('Amazon.eg','sugar'):246,('Amazon.eg','fava_beans'):356,('Amazon.eg','milk'):348,('Amazon.eg','tea'):244,('Amazon.eg','salt'):337,
   ('Noon Egypt','rice'):14,('Noon Egypt','pasta'):18,('Noon Egypt','flour'):3,('Noon Egypt','cooking_oil'):3,('Noon Egypt','sugar'):26,('Noon Egypt','tea'):14,
   ('Noon Minutes Egypt','lentils'):20,('Noon Minutes Egypt','fava_beans'):20,('Noon Minutes Egypt','eggs'):13,('Noon Minutes Egypt','milk'):2,('Noon Minutes Egypt','chicken'):3,('Noon Minutes Egypt','minced_meat'):32,('Noon Minutes Egypt','onion'):3,('Noon Minutes Egypt','potato'):3,('Noon Minutes Egypt','tomato'):3,('Noon Minutes Egypt','bread'):31,('Noon Minutes Egypt','cheese'):31}
  ing=r.get('ingredient') or r.get('ingredient_key')
  if (seller,ing) in CRAWL: obs=age_date(CRAWL[(seller,ing)])
  if r.get('last_crawl_days_ago') is not None: obs=age_date(r['last_crawl_days_ago'])
  m=re.search(r'(\d+)\s*day',r.get('crawl_note','') or '')
  if m: obs=age_date(m.group(1))
  if not obs:
   m=re.search(r'(2026-\d\d-\d\d)',str(r.get('price_date_or_crawl','')))
   obs=m.group(1) if m else '2026-12-27'
  out.append({'seller':seller,'ingredient':r.get('ingredient') or r.get('ingredient_key'),
   'productName':r.get('product_name') or r.get('product_name_as_seen') or r.get('name'),
   'priceEgp':price,'pack':r.get('pack') or r.get('pack_as_seen'),
   'sourceUrl':r.get('source_url') or r.get('url'),
   'sourceType':r.get('source_type') or 'public_search_index',
   'observedAt':obs,'validFrom':r.get('valid_from'),'validTo':r.get('valid_to'),
   'note':r.get('note','') or '','extractedAt':'2026-12-27'})
seen=set(); ded=[]
for r in out:
 k=(r['seller'],r['ingredient'],r['productName'],r['priceEgp'],r['sourceUrl'])
 if k not in seen: seen.add(k); ded.append(r)
doc={'generatedAt':'2026-12-27','method':'Indirect extraction from public seller/comparison/flyer pages via search-indexed text; no login, captcha or paywall bypass; no images/descriptions copied. Prices are snapshots: always show seller + observedAt. Rows older than 30 days or past validTo are stale-demoted by src/price-extract.mjs, never shown as live. Where no extracted price exists Kaffini keeps labelled fictional prices.',
 'counts':dict(collections.Counter(r['seller'] for r in ded)),'prices':ded}
root=os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
open(os.path.join(root,'data/extracted-prices.json'),'w').write(json.dumps(doc,ensure_ascii=False,indent=1))
print(len(ded)); print(doc['counts'])
