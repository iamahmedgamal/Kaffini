import unittest
from datetime import datetime, timezone, timedelta
from email.utils import format_datetime
import sys
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'scripts'))
from cstore_reference_check import *
NOW=datetime(2026,12,28,13,18,tzinfo=timezone.utc)
def fixture(t,price='46',currency='EGP',stock='In stock',branch='New Cairo'):
 return f'<small>Delivering from</small><b>{branch} ▾</b><span itemprop="name">{t["name"]}</span><div itemprop="sku">{t["sku"]}</div><meta itemprop="price" content="{price}"><meta itemprop="priceCurrency" content="{currency}"><div class="stock available" title="{stock}"><span>{stock}</span></div>'
def parse(b,t=TARGETS[0],**kwargs):
 return parse_listing(b,t,**dict(url=t['url'],http_date=format_datetime(NOW),observed=NOW)|kwargs)
class Review(unittest.TestCase):
 def test_exact_facts(self):
  for t in TARGETS:
   r=parse(fixture(t),t);self.assertEqual((r['sku'],r['packAmount'],r['packUnit'],r['priceEgp']), (t['sku'],t['qty'],t['unit'],46));self.assertEqual(r['listingAvailability'],'listed-in-stock');self.assertEqual(r['availability'],'unknown');self.assertIsNone(r['retailerUpdatedAt'])
 def test_refuse_identity_currency_stock_branch_and_duplicate(self):
  t=TARGETS[0];good=fixture(t)
  for b in [good.replace('1 kg','2 kg'),good.replace('86663','86664'),fixture(t,currency='USD'),fixture(t,stock='Out of stock'),fixture(t,branch='Haram'),fixture(t,price='0'),fixture(t,price='46-55'),good+'<meta itemprop="price" content="50">']:
   with self.assertRaises(Refusal):parse(b)
 def test_refuse_stale_or_unknown_time_url_mime(self):
  b=fixture(TARGETS[0])
  for kw in [dict(age='301'),dict(http_date=''),dict(http_date=format_datetime(NOW-timedelta(minutes=6))),dict(url=ROOT+'/checkout/'),dict(content_type='application/json')]:
   with self.assertRaises(Refusal):parse(b,**kw)
 def test_reference_expiry(self):
  r=parse(fixture(TARGETS[0]));self.assertEqual(status(r,NOW),'dated-reference');self.assertEqual(status(r,NOW+timedelta(hours=25)),'stale-reference');self.assertEqual(status(r,NOW-timedelta(seconds=1)),'unknown')
 def test_robots_change_stops_before_product(self):
  calls=[]
  def get(u,limit):calls.append(u);return b'changed',{},NOW
  with self.assertRaises(AccessStop):run(get,sleep=lambda _:None)
  self.assertEqual(calls,[ROBOTS])
if __name__=='__main__':unittest.main()
