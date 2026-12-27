#!/usr/bin/env python3
"""Opt-in once-a-day metadata check; no scheduler or live-price feed."""
import argparse
import datetime as dt
import json
from pathlib import Path
import re
import sys
import wfp_refresh as w

# Exact previously hash-verified WFP CSV, not a new observation or inferred price.
SEED = {"resourceHash":"c8f13179e7c01bd1800deec7eff3f2c1",
        "observationDate":"2026-10-15","checkedOn":None}
HASH = re.compile(r"(?:[0-9a-f]{32}|[0-9a-f]{64})")
def state_read(cache, today):
    if not cache.exists():
        return dict(SEED)
    state = json.loads(cache.read_text(encoding="utf-8"))
    if not isinstance(state,dict) or set(state)!=set(SEED):
        raise w.RefError("unrecognized-probe-state")
    if not isinstance(state["resourceHash"],str) or not HASH.fullmatch(state["resourceHash"]):
        raise w.RefError("invalid-probe-digest")
    if w.date(state["observationDate"])>today or (
            state["checkedOn"] is not None and w.date(state["checkedOn"])>today):
        raise w.RefError("future-probe-state")
    return state

def published_status(output, as_of):
    """Describe actual retained output, separately from latest source digest.

    No row is promoted to a quote or planner input. Validate the shape before
    reporting an available reference. Do not trust a stored age/status.
    """
    empty={"status":"missing_reference","observationDate":None,"ageDays":None,"rows":0,"checkoutEligible":False}
    try:
        doc=json.loads(Path(output).read_text(encoding="utf-8"))
    except FileNotFoundError:
        return empty
    except (OSError, ValueError):
        return {**empty,"status":"invalid_reference"}
    try:
        if doc["schemaVersion"]!=1 or doc["checkoutEligible"] is not False or doc["coverage"]!="national_average_only":
            raise ValueError()
        src=doc["source"]
        if (src["publisher"],src["url"],src["license"],src["licenseUrl"])!=("World Food Programme (WFP)",w.SOURCE_URL,"CC BY-IGO",w.LICENSE_URL):
            raise ValueError()
        if not re.fullmatch(r"[0-9a-f]{64}",src["sha256"]):
            raise ValueError()
        day=doc["observationDate"]
        age=(w.date(as_of)-w.date(day)).days
        if age<0 or not isinstance(doc["rows"],list) or len(doc["rows"])<12:
            raise ValueError()
        seen=set()
        for row in doc["rows"]:
            key=(row["commodity"],row["unit"])
            if key not in w.MAPPING or key in seen:
                raise ValueError()
            if (row["date"],row["market"],row["currency"],row["priceType"],row["priceFlag"],row["sourceType"],row["checkoutEligible"])!=(day,w.MARKET,"EGP","Retail","actual","market_aggregate_reference",False):
                raise ValueError()
            if row["checkoutEligible"] is not False or type(row["pricePiasters"]) is not int or row["pricePiasters"]<=0:
                raise ValueError()
            seen.add(key)
        return {**empty,"status":"stale" if age>w.MAX_AGE else "dated_reference","observationDate":day,"ageDays":age,"rows":len(seen)}
    except (KeyError,TypeError,ValueError):
        return {**empty,"status":"invalid_reference"}

def daily_check(cache, output, as_of, fetcher=w.fetch):
    cache, output = Path(cache), Path(output)
    if cache.resolve()==output.resolve():
        raise w.RefError("probe-cache-must-differ-from-reference")
    today = w.date(as_of)
    state = state_read(cache,today)
    def report(status):
        age = (today-w.date(state["observationDate"])).days
        return {"status":status,"observationDate":state["observationDate"],"ageDays":age,
                "referenceStatus":"stale" if age>w.MAX_AGE else "dated_reference",
                "checkoutEligible":False,"resourceHash":state["resourceHash"],
                "publishedReference":published_status(output,as_of)}
    if state["checkedOn"]==as_of:
        return report("already_attempted_today")
    # Persist before network. Any error/crash consumes that UTC day's attempt;
    # a sequential scheduler may try again tomorrow, never immediately.
    state["checkedOn"]=as_of
    w.atomic_json(cache,state)
    meta=w.resource_from_metadata(fetcher(w.METADATA_URL,"metadata"))
    advertised=meta.get("resourceHash")
    if not isinstance(advertised,str) or not HASH.fullmatch(advertised.lower()):
        raise w.RefError("missing-or-invalid-advertised-digest")
    advertised=advertised.lower()
    if advertised==state["resourceHash"]:
        return report("unchanged_digest")
    result=w.parse_reference(fetcher(meta["resourceUrl"],"csv"),meta,as_of)
    if result["observationDate"]<state["observationDate"]:
        raise w.RefError("probe-observation-date-regression")
    if result["status"]!="stale":
        w.publish_reference(output,result)
    state.update(resourceHash=advertised,observationDate=result["observationDate"])
    w.atomic_json(cache,state)
    return report("new_stale_digest" if result["status"]=="stale" else "new_dated_reference")

def main():
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument("--cache",type=Path,required=True,help="Private persistent state; not the price output")
    p.add_argument("--output",type=Path,required=True,help="Separate WFP reference output")
    args=p.parse_args()
    try:
        print(json.dumps(daily_check(args.cache,args.output,str(dt.datetime.now(dt.timezone.utc).date()))))
        return 0
    except Exception as exc:
        today=str(dt.datetime.now(dt.timezone.utc).date())
        print(json.dumps({"status":"source_check_failed","checkoutEligible":False,
                          "publishedReference":published_status(args.output,today)}))
        print("WFP daily check failed: "+(str(exc) if isinstance(exc,w.RefError) else type(exc).__name__),file=sys.stderr)
        return 1
if __name__=="__main__": raise SystemExit(main())
