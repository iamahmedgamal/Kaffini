"""Synthetic data unless WFP_TEST_CSV points to the verified public file."""
import csv, hashlib, io, json, os, sys, tempfile, unittest
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/"scripts"))
import wfp_refresh as w
RESOURCE_ID="561cea27-29af-40b8-bf3f-633c734cecb2"
URL=f"https://{w.HOST}/dataset/230e991f-3438-4763-8044-e424b5a67bec/resource/{RESOURCE_ID}/download/wfp_food_prices_egy.csv"
HEADERS=["date","admin1","admin2","market","commodity","unit","priceflag","pricetype","currency","price"]
def fixture(day="2026-12-20",extra=(),replace=None):
    rows=[[day,"Cairo","Abdin",w.MARKET,c,u,"actual","Retail","EGP","12.34"] for c,u in list(w.MAPPING)[:17]]
    if replace: rows[0]=replace
    out=io.StringIO(); cw=csv.writer(out);cw.writerow(HEADERS);cw.writerows(rows+list(extra))
    return out.getvalue().encode()
def meta(raw,**kw):
    p={"name":w.DATASET,"id":"230e991f-3438-4763-8044-e424b5a67bec","state":"active","private":False,"license_id":"cc-by-igo","organization":{"name":"wfp"},"resources":[{"id":RESOURCE_ID,"format":"CSV","url":URL,"hash":hashlib.md5(raw).hexdigest()}]}
    p.update(kw)
    return json.dumps({"success":True,"result":p}).encode()
def fetcher(raw,metadata=None):
    return lambda url,kind: (metadata or meta(raw)) if kind=="metadata" else raw
class Tests(unittest.TestCase):
    def parse(self,raw,as_of="2026-12-27"):
        return w.parse_reference(raw,w.resource_from_metadata(meta(raw)),as_of)
    def test_fresh(self):
        d=self.parse(fixture())
        self.assertEqual((d["status"],d["ageDays"],len(d["rows"])),("dated_reference",7,17))
        self.assertFalse(d["checkoutEligible"])
        self.assertTrue(all(not x["checkoutEligible"] and x["pricePiasters"]==1234 for x in d["rows"]))
        self.assertEqual(next(x["unit"] for x in d["rows"] if x["commodity"]=="Oil (cotton)"),"800 G")
    def test_wrong_license_publisher(self):
        raw=fixture()
        for patch in ({"license_id":"cc-by-nc"},{"organization":{"name":"other"}},{"private":True},{"id":"bad"}):
            with self.assertRaises(w.RefError): w.resource_from_metadata(meta(raw,**patch))
    def test_host_and_path(self):
        for url in ("http://data.humdata.org/a.csv","https://data.humdata.org.evil.test/a.csv","https://data.humdata.org/api/x.csv","https://data.humdata.org/dataset/x/resource/y/download/a.csv?x=1"):
            with self.assertRaises(w.RefError): w.allowed_url(url,"csv")
    def test_redirect_boundary(self):
        from urllib.request import Request
        for u in ("https://s3.us-east-1.amazonaws.com/other/file.csv?x=1","https://evil.test/hdx-production-filestore/resources/"+RESOURCE_ID+"/wfp_food_prices_egy.csv?x=1","https://s3.us-east-1.amazonaws.com/hdx-production-filestore/resources/"+RESOURCE_ID+"/wfp_food_prices_egy.csv"):
            with self.assertRaises(w.RefError): w.HdxRedirect(URL,"csv").redirect_request(Request(URL),None,302,"",{},u)
        good="https://s3.us-east-1.amazonaws.com/hdx-production-filestore/resources/"+RESOURCE_ID+"/wfp_food_prices_egy.csv?signature=fictional"
        handler=w.HdxRedirect(URL,"csv"); self.assertEqual(handler.redirect_request(Request(URL),None,302,"",{},good).full_url,good)
        with self.assertRaises(w.RefError): handler.redirect_request(Request(URL),None,302,"",{},good)
    def test_hash_failure(self):
        raw=fixture()
        with self.assertRaises(w.RefError): w.parse_reference(raw,{"resourceHash":"a"*32},"2026-12-27")
        with self.assertRaises(w.RefError): w.parse_reference(raw,{},"2026-12-27")
    def test_stale_preserves_existing(self):
        with tempfile.TemporaryDirectory() as t:
            p=Path(t)/"reference.json"; p.write_bytes(b"previous bytes")
            with self.assertRaisesRegex(w.RefError,"stale-observation"): w.refresh(p,"2026-12-27",fetcher(fixture("2026-10-15")))
            self.assertEqual(p.read_bytes(),b"previous bytes")
    def test_invalid_empty_preserves_existing(self):
        with tempfile.TemporaryDirectory() as t:
            p=Path(t)/"reference.json"; p.write_bytes(b"previous")
            with self.assertRaises(w.RefError): w.refresh(p,"2026-12-27",fetcher(b"invalid"))
            self.assertEqual(p.read_bytes(),b"previous")
    def test_future_and_invalid_unit(self):
        with self.assertRaisesRegex(w.RefError,"future-observation"): self.parse(fixture("2026-12-28"))
        row=["2026-12-20","Cairo","Abdin",w.MARKET,"Rice","LB","actual","Retail","EGP","12"]
        with self.assertRaisesRegex(w.RefError,"unknown-unit"): self.parse(fixture(extra=[row]))
    def test_conflicting_duplicate(self):
        row=["2026-12-20","Cairo","Abdin",w.MARKET,"Rice","KG","actual","Retail","EGP","13"]
        with self.assertRaisesRegex(w.RefError,"conflicting"): self.parse(fixture(extra=[row]))
    def test_only_latest_actual_national(self):
        extras=[["2026-12-25","Cairo","Abdin",w.MARKET,"Rice","KG","forecast","Retail","EGP","900"],
                ["2026-12-26","Cairo","Abdin",w.MARKET,"Rice","KG","actual","Wholesale","EGP","900"],
                ["2026-12-27","","","National Average","Rice","KG","actual","Retail","EGP","900"]]
        self.assertEqual(self.parse(fixture(extra=extras))["observationDate"],"2026-12-20")
    def test_rollback_refused(self):
        with tempfile.TemporaryDirectory() as t:
            p=Path(t)/"reference.json"
            w.refresh(p,"2026-12-27",fetcher(fixture()))
            before=p.read_bytes()
            with self.assertRaisesRegex(w.RefError,"regression"): w.refresh(p,"2026-12-27",fetcher(fixture("2026-12-19")))
            self.assertEqual(p.read_bytes(),before)
    def test_same_count_different_coverage_refused(self):
        with tempfile.TemporaryDirectory() as t:
            p=Path(t)/"reference.json"
            w.refresh(p,"2026-12-27",fetcher(fixture()))
            before=p.read_bytes()
            commodity,unit=list(w.MAPPING)[17]
            replacement=["2026-12-20","Cairo","Abdin",w.MARKET,commodity,unit,"actual","Retail","EGP","12.34"]
            with self.assertRaisesRegex(w.RefError,"mapped-coverage-regression"):
                w.refresh(p,"2026-12-27",fetcher(fixture(replace=replacement)))
            self.assertEqual(p.read_bytes(),before)
    def test_official_current_file(self):
        path=os.environ.get("WFP_TEST_CSV")
        if not path: self.skipTest("Optional official snapshot not bundled")
        raw=Path(path).read_bytes()
        self.assertEqual(hashlib.sha256(raw).hexdigest(),"547fabeee30ddd37ae6f6b2ccbb817f00b712c05a2aeaf025a667c4f5bdd9e1a")
        d=w.parse_reference(raw,{"resourceHash":"c8f13179e7c01bd1800deec7eff3f2c1"},"2026-12-27")
        self.assertEqual((d["observationDate"],d["ageDays"],d["status"],len(d["rows"]),d["eligibleHistoryRows"]),("2026-10-15",73,"stale",17,1112))
        self.assertEqual(next(x["pricePiasters"] for x in d["rows"] if x["commodity"]=="Rice"),2970)
if __name__=="__main__": unittest.main()
