"""Kaffini C Store bounded reference-only review. No scheduler, solver or write by default."""
import argparse, hashlib, html, json, re, time
from datetime import datetime, timezone, timedelta
from email.utils import parsedate_to_datetime
from urllib.request import Request, build_opener, HTTPRedirectHandler
from urllib.error import HTTPError
from html.parser import HTMLParser
from urllib.parse import urlsplit

ROOT='https://cstore-egy.com'
ROBOTS=ROOT+'/robots.txt'
ROBOTS_SHA='05300bfb17f5ab3c82e04935558938785d72d22488c36104d2bed8b75d30f001'
UA='Kaffini price-reference research/1.0'
BASE=ROOT+'/newcairo_store_en/home-bake/grocery/'
TARGETS=(
 dict(sku='86663',name='Al-Doha Rice 1 kg',url=BASE+'al-doha-rice-1-kg.html',ingredient='rice',form='dry Egyptian white rice',pack='1 kg',qty=1000,unit='g'),
 dict(sku='88178',name='Almarai Full Cream Milk 1.5 L',url=BASE+'1-5.html',ingredient='milk',form='plain full cream milk',pack='1.5 L',qty=1500,unit='ml'),
 dict(sku='87613',name='Crystal Sunflower Oil 700 ml',url=BASE+'crystal-sunflower-oil-700-m.html',ingredient='oil',form='sunflower cooking oil',pack='700 ml',qty=700,unit='ml'),
 dict(sku='86683',name='Al-Doha sugar 1 kg',url=BASE+'al-doha-sugar-1-kg.html',ingredient='sugar',form='dry white sugar',pack='1 kg',qty=1000,unit='g'),
)
class Refusal(ValueError): pass
class AccessStop(Refusal): pass
class NoRedirect(HTTPRedirectHandler):
 def redirect_request(self,*args,**kwargs): return None
class Fields(HTMLParser):
 def __init__(self):
  super().__init__(convert_charrefs=True);self.names=[];self.skus=[];self.price=[];self.currency=[];self.stock=[];self.capture=None
 def handle_starttag(self,tag,attrs):
  a=dict(attrs);prop=a.get('itemprop')
  if tag=='meta' and prop in ('price','priceCurrency'):
   (self.price if prop=='price' else self.currency).append(a.get('content'))
  if tag in ('span','div') and prop in ('name','sku'):self.capture=(tag,prop,[])
  if tag=='div' and 'stock' in (a.get('class') or '').split():
   self.stock.append((tuple(sorted((a.get('class') or '').split())),a.get('title')))
 def handle_data(self,data):
  if self.capture:self.capture[2].append(data)
 def handle_endtag(self,tag):
  if self.capture and self.capture[0]==tag:
   _,prop,d=self.capture;(self.names if prop=='name' else self.skus).append(' '.join(''.join(d).split()));self.capture=None

def parsed_http_date(value,now):
 try:
  d=parsedate_to_datetime(value).astimezone(timezone.utc)
 except (TypeError,ValueError,OverflowError,AttributeError):raise Refusal('missing/invalid HTTP date')
 if abs((now-d).total_seconds())>300:raise Refusal('stale/future HTTP response')
 return d

def parse_listing(body,target,*,url,http_date,observed,age=None,content_type='text/html'):
 if target not in TARGETS or url!=target['url'] or len(body)>2_000_000:raise Refusal('unreviewed URL or response size')
 if not content_type.lower().startswith('text/html'):raise Refusal('non-HTML')
 if age is not None and (not str(age).isdigit() or int(age)>300):raise Refusal('stale cache')
 served=parsed_http_date(http_date,observed)
 if not re.search(r'<small>\s*Delivering from\s*</small>\s*<b>\s*New Cairo\s*▾\s*</b>',body,re.I):raise Refusal('branch not verified')
 if re.search(r'<title[^>]*>\s*(?:Just a moment|Access denied|Please verify|Captcha)',body,re.I):raise AccessStop('access challenge')
 p=Fields();p.feed(body)
 if p.names!=[target['name']] or p.skus!=[target['sku']]:raise Refusal('product identity or pack mismatch')
 if p.stock!=[(('available','stock'),'In stock')]:raise Refusal('stock not explicitly listed in stock')
 if p.currency!=['EGP'] or len(p.price)!=1 or not isinstance(p.price[0],str) or not re.fullmatch(r'[0-9]{1,5}(?:\.[0-9]{1,2})?',p.price[0]):raise Refusal('ambiguous money or currency')
 from decimal import Decimal
 price=Decimal(p.price[0])
 if not 0<price<=Decimal('5000'):raise Refusal('invalid price')
 iso=lambda d:d.isoformat().replace('+00:00','Z')
 return dict(seller='C Store Egypt — New Cairo',branch='New Cairo',sku=target['sku'],ingredient=target['ingredient'],form=target['form'],productName=target['name'],pack=target['pack'],packAmount=target['qty'],packUnit=target['unit'],priceEgp=float(price),currency='EGP',sourceUrl=url,sourceType='public_store_listing_reference',observedAt=observed.date().isoformat(),observedAtUtc=iso(observed),httpResponseDateUtc=iso(served),retailerUpdatedAt=None,referenceExpiresAtUtc=iso(observed+timedelta(hours=24)),listingAvailability='listed-in-stock',availability='unknown',validFrom=None,validTo=None,note='Online listed pack price; not guaranteed stock, delivery or checkout price. Recipe mapping remains review-only.',extractedAt=observed.date().isoformat())

def status(row,now):
 try:
  seen=datetime.fromisoformat(row['observedAtUtc'].replace('Z','+00:00'));expires=datetime.fromisoformat(row['referenceExpiresAtUtc'].replace('Z','+00:00'))
  if expires!=seen+timedelta(hours=24) or seen>now:return 'unknown'
  return 'dated-reference' if now<=expires else 'stale-reference'
 except (ValueError,KeyError,TypeError,AttributeError):return 'unknown'

def run(get=None,sleep=time.sleep):
 """Read only reviewed robots and four fixed product URLs. No retries/redirects."""
 if get is None:
  opener=build_opener(NoRedirect)
  def get(url,limit):
   if url not in (ROBOTS,*(x['url'] for x in TARGETS)):raise AccessStop('URL outside reviewed allowlist')
   try:
    with opener.open(Request(url,headers={'User-Agent':UA,'Accept':'text/plain,text/html;q=0.9'}),timeout=20) as response:
     if response.status!=200 or response.url!=url:raise AccessStop('HTTP response mismatch')
     raw=response.read(limit+1)
     if len(raw)>limit:raise AccessStop('response limit')
     return raw,dict(response.headers.items()),datetime.now(timezone.utc)
   except (HTTPError,OSError) as e:raise AccessStop('HTTP/network refusal; no retry') from e
 raw,headers,now=get(ROBOTS,10000)
 if hashlib.sha256(raw).hexdigest()!=ROBOTS_SHA:raise AccessStop('robots policy changed or missing; manual review required')
 rows=[];errors=[]
 for target in TARGETS:
  sleep(5)
  try:
   raw,h,now=get(target['url'],2_000_000);h={k.lower():v for k,v in h.items()}
   rows.append(parse_listing(raw.decode('utf-8','strict'),target,url=target['url'],http_date=h.get('date'),observed=now,age=h.get('age'),content_type=h.get('content-type','')))
  except AccessStop:
   errors.append(dict(sku=target['sku'],reason='access stopped; no further requests'));break
  except (Refusal,UnicodeError) as e:errors.append(dict(sku=target['sku'],reason=str(e)))
 return dict(schema='kaffini-store-reference-review-1',source='C Store Egypt',branch='New Cairo',reviewOnly=True,automaticPublication=False,prices=rows,errors=errors)
if __name__=='__main__':
 parser=argparse.ArgumentParser(description=__doc__);parser.add_argument('--reviewed-one-shot',action='store_true');args=parser.parse_args()
 if not args.reviewed_one_shot:parser.error('explicit one-shot review flag required; scheduler not enabled')
 try:print(json.dumps(run(),ensure_ascii=False,indent=2))
 except AccessStop as e:print(json.dumps(dict(reviewOnly=True,prices=[],errors=[str(e)])));raise SystemExit(1)
