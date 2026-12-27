"""All network injected; exact prior official digest seed is metadata only."""
import json, tempfile, unittest
from pathlib import Path
from test_wfp_refresh import fixture, meta, fetcher, w
import wfp_daily_check as d

class DailyTests(unittest.TestCase):
    def setUp(self):
        self.temp=tempfile.TemporaryDirectory(); self.addCleanup(self.temp.cleanup)
        self.root=Path(self.temp.name); self.cache=self.root/"cache.json"; self.output=self.root/"reference.json"
        self.calls=[]
    def run_with(self, raw, day="2026-12-27", metadata=None):
        def get(url,kind):
            self.calls.append(kind); return fetcher(raw,metadata)(url,kind)
        return d.daily_check(self.cache,self.output,day,get)
    def test_seed_unchanged_no_csv_or_output(self):
        md=json.loads(meta(b"unused")); md["result"]["resources"][0]["hash"]=d.SEED["resourceHash"]
        a=self.run_with(b"unused",metadata=json.dumps(md).encode())
        self.assertEqual((a["status"],a["ageDays"],a["referenceStatus"]),("unchanged_digest",73,"stale"))
        self.assertEqual(self.calls,["metadata"]); self.assertFalse(self.output.exists())
        self.assertEqual(self.run_with(b"unused")["status"],"already_attempted_today")
        self.assertEqual(self.calls,["metadata"])
    def test_changed_stale_no_reference_overwrite_and_future_skip(self):
        self.output.write_bytes(b"previous")
        raw=fixture("2026-11-01")
        self.assertEqual(self.run_with(raw)["status"],"new_stale_digest")
        self.assertEqual(self.output.read_bytes(),b"previous")
        self.assertEqual(self.run_with(raw,"2026-12-28")["status"],"unchanged_digest")
        self.assertEqual(self.calls,["metadata","csv","metadata"])
    def test_changed_current_dated_reference_and_age_recomputed(self):
        raw=fixture("2026-12-20")
        a=self.run_with(raw)
        self.assertEqual(a["status"],"new_dated_reference"); self.assertFalse(a["checkoutEligible"])
        before=self.output.read_bytes()
        b=self.run_with(raw,"2027-01-25")
        self.assertEqual(b["referenceStatus"],"stale")
        self.assertEqual(self.output.read_bytes(),before)
        self.assertEqual(self.calls,["metadata","csv","metadata"])
    def test_bad_hash_no_overwrite_no_same_day_retry(self):
        raw=fixture(); self.output.write_bytes(b"previous")
        with self.assertRaisesRegex(w.RefError,"hash-mismatch"):
            self.run_with(b"bad",metadata=meta(raw))
        self.assertEqual(self.output.read_bytes(),b"previous")
        self.assertEqual(json.loads(self.cache.read_text())["resourceHash"],d.SEED["resourceHash"])
        self.assertEqual(self.run_with(raw)["status"],"already_attempted_today")
        self.assertEqual(self.calls,["metadata","csv"])
    def test_bad_cache_fails_before_network(self):
        self.cache.write_text("{}")
        with self.assertRaises(w.RefError): self.run_with(fixture())
        self.assertEqual(self.calls,[])
    def test_same_path_refused_before_network(self):
        with self.assertRaises(w.RefError): d.daily_check(self.output,self.output,"2026-12-27")
    def test_regressed_observation_never_published(self):
        with self.assertRaisesRegex(w.RefError,"regression"): self.run_with(fixture("2026-10-14"))
        self.assertFalse(self.output.exists())
    def test_published_status_missing_corrupt_and_stale(self):
        raw=fixture()
        a=self.run_with(raw)
        self.assertEqual(a["publishedReference"]["status"],"dated_reference")
        self.assertEqual(a["publishedReference"]["rows"],17)
        b=self.run_with(raw,"2027-01-25")
        self.assertEqual(b["publishedReference"]["ageDays"],36)
        self.assertEqual(b["publishedReference"]["status"],"stale")
        self.output.unlink()
        c=self.run_with(raw,"2027-01-26")
        self.assertEqual(c["publishedReference"]["status"],"missing_reference")
        self.assertEqual(self.calls,["metadata","csv","metadata","metadata"])
        self.output.write_text("{}")
        self.assertEqual(d.published_status(self.output,"2027-01-26")["status"],"invalid_reference")
    def test_missing_output_not_misrepresented_as_available(self):
        raw=fixture()
        self.run_with(raw)
        self.output.unlink()
        same=self.run_with(raw)
        self.assertEqual(same["referenceStatus"],"dated_reference")
        self.assertEqual(same["publishedReference"]["status"],"missing_reference")
        self.assertEqual(self.calls,["metadata","csv"])
    def test_invalid_duplicate_or_checkout_flag_not_available(self):
        self.run_with(fixture())
        good=json.loads(self.output.read_text())
        bad=json.loads(json.dumps(good)); bad["rows"][0]["checkoutEligible"]=True
        self.output.write_text(json.dumps(bad))
        self.assertEqual(d.published_status(self.output,"2026-12-27")["status"],"invalid_reference")
        good["rows"].append(good["rows"][0]); self.output.write_text(json.dumps(good))
        self.assertEqual(d.published_status(self.output,"2026-12-27")["status"],"invalid_reference")
    def test_license_changed_fails_before_csv(self):
        raw=fixture()
        with self.assertRaises(w.RefError): self.run_with(raw,metadata=meta(raw,license_id="cc-by-nc"))
        self.assertEqual(self.calls,["metadata"])
if __name__=="__main__": unittest.main()
