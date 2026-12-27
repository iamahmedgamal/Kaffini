#!/usr/bin/env python3
"""Fetch WFP HDX national retail reference, never retailer checkout data."""
import argparse
import csv
import datetime as dt
import hashlib
import io
import json
import os
from pathlib import Path
import re
import sys
import tempfile
from decimal import Decimal, InvalidOperation, ROUND_HALF_UP
from urllib.parse import urlsplit
from urllib.request import Request, build_opener, HTTPRedirectHandler

DATASET = "wfp-food-prices-for-egypt"
HOST = "data.humdata.org"
METADATA_URL = f"https://{HOST}/api/3/action/package_show?id={DATASET}"
SOURCE_URL = f"https://{HOST}/dataset/{DATASET}"
LICENSE_URL = "https://creativecommons.org/licenses/by/3.0/igo/"
MAX_METADATA = 2 * 1024 * 1024
MAX_CSV = 8 * 1024 * 1024
MAX_AGE = 30
MARKET = "Cairo (national average)"
# Exact source labels/units. Never infer cultivar, pack quantity or conversion.
MAPPING = {
    ("Rice","KG"): ("أرز","rice"),
    ("Wheat flour (unpacked, 72%)","KG"): ("دقيق قمح سائب 72%","flour"),
    ("Eggs (medium size)","1 piece"): ("بيض متوسط","egg"),
    ("Meat (buffalo)","KG"): ("لحم جاموسي",None),
    ("Meat (chicken, farm)","KG"): ("لحم دجاج مزارع",None),
    ("Cheese (local, Koreish)","KG"): ("جبنة قريش محلية",None),
    ("Milk (fresh)","KG"): ("لبن طازج",None),
    ("Oil (cotton)","800 G"): ("زيت قطن",None),
    ("Beans (fava, dry)","KG"): ("فول جاف",None),
    ("Beans (green)","KG"): ("فاصوليا خضراء",None),
    ("Beans (kidney)","KG"): ("فاصوليا حمراء (kidney)",None),
    ("Lentils","KG"): ("عدس","lentils"),
    ("Arugula","KG"): ("جرجير",None),
    ("Eggplants","KG"): ("باذنجان",None),
    ("Melons (cantaloupe)","KG"): ("كنتالوب",None),
    ("Onions","KG"): ("بصل","onion"),
    ("Tomatoes","KG"): ("طماطم","tomato"),
    ("Potatoes","KG"): ("بطاطس","potato"),
}
# Hints are navigation only, not equivalence to recipe form or an input to budget solver.
REQUIRED = {"date","admin1","admin2","market","commodity","unit","priceflag","pricetype","currency","price"}
class RefError(ValueError): pass

def date(value):
    if not isinstance(value,str) or not re.fullmatch(r"\d{4}-\d{2}-\d{2}",value):
        raise RefError("invalid-date")
    try: return dt.date.fromisoformat(value)
    except ValueError as exc: raise RefError("invalid-date") from exc

def allowed_url(url, kind):
    p = urlsplit(url)
    if p.scheme != "https" or p.netloc != HOST or p.fragment:
        raise RefError("unapproved-host")
    if kind == "metadata" and url != METADATA_URL:
        raise RefError("unapproved-metadata-url")
    if kind == "csv" and (p.query or not re.fullmatch(r"/dataset/230e991f-3438-4763-8044-e424b5a67bec/resource/[0-9a-f-]{36}/download/wfp_food_prices_egy\.csv",p.path)):
        raise RefError("unapproved-resource-path")
    return url

class HdxRedirect(HTTPRedirectHandler):
    def __init__(self, original, kind):
        self.original=original; self.kind=kind; self.used=False
    def redirect_request(self,req,fp,code,msg,headers,newurl):
        # HDX's ordinary Filestore delivery is one signed AWS redirect.
        if self.kind!="csv" or self.used or req.full_url!=self.original or code not in (302,303,307,308):
            raise RefError("unexpected-redirect")
        rid=urlsplit(self.original).path.split("/resource/")[1].split("/")[0]
        p=urlsplit(newurl)
        expected=f"/hdx-production-filestore/resources/{rid}/wfp_food_prices_egy.csv"
        if p.scheme!="https" or p.netloc!="s3.us-east-1.amazonaws.com" or p.path!=expected or p.fragment or not p.query:
            raise RefError("unapproved-filestore-redirect")
        self.used=True
        return super().redirect_request(req,fp,code,msg,headers,newurl)

def fetch(url,kind):
    allowed_url(url,kind)
    limit = MAX_METADATA if kind=="metadata" else MAX_CSV
    mime = {"application/json"} if kind=="metadata" else {"text/csv","application/csv","application/octet-stream","text/plain"}
    req = Request(url, headers={"User-Agent":"Kaffini-WFP-reference/1.0 (public CKAN data)", "Accept":"application/json" if kind=="metadata" else "text/csv"})
    redirect=HdxRedirect(url,kind)
    with build_opener(redirect).open(req,timeout=25) as res:
        if res.status != 200 or (res.geturl()!=url and not redirect.used) or res.headers.get_content_type() not in mime:
            raise RefError("unexpected-http-response")
        length=res.headers.get("Content-Length")
        if length is not None and (not length.isdigit() or int(length)>limit):
            raise RefError("oversize-response")
        body=res.read(limit+1)
    if not body or len(body)>limit: raise RefError("empty-or-oversize-response")
    if length is not None and len(body)!=int(length): raise RefError("truncated-response")
    return body

def resource_from_metadata(raw):
    doc=json.loads(raw)
    if doc.get("success") is not True or not isinstance(doc.get("result"),dict):
        raise RefError("ckan-package-show-failed")
    p=doc["result"]
    if p.get("name")!=DATASET or p.get("id")!="230e991f-3438-4763-8044-e424b5a67bec" or p.get("private") is not False or p.get("state")!="active":
        raise RefError("unexpected-dataset")
    if p.get("license_id")!="cc-by-igo":
        raise RefError("unknown-or-changed-license")
    org=p.get("organization") or {}
    if org.get("name")!="wfp":
        raise RefError("unexpected-publisher")
    choices=[r for r in p.get("resources",[]) if str(r.get("format","")).lower()=="csv"
             and re.fullmatch(r"wfp_food_prices_egy\.csv",urlsplit(str(r.get("url",""))).path.rsplit("/",1)[-1],re.I)]
    if len(choices)!=1: raise RefError("ambiguous-or-missing-egypt-csv")
    r=choices[0]
    url=allowed_url(r["url"],"csv")
    rid=r.get("id")
    if not isinstance(rid,str) or not re.fullmatch(r"[0-9a-f-]{36}",rid) or f"/resource/{rid}/" not in url:
        raise RefError("resource-identity-mismatch")
    return {"resourceUrl":url,"resourceId":rid,"datasetId":p.get("id"),"metadataModified":p.get("metadata_modified"),"resourceModified":r.get("last_modified"),"resourceHash":r.get("hash") or None}

def digest(raw,metadata):
    if len(raw)>MAX_CSV: raise RefError("oversize-csv")
    actual=hashlib.sha256(raw).hexdigest()
    advertised=metadata.get("resourceHash")
    if advertised is None: raise RefError("missing-advertised-hash")
    if advertised is not None:
        if not isinstance(advertised,str) or not re.fullmatch(r"(?:[0-9a-fA-F]{32}|[0-9a-fA-F]{64})",advertised):
            raise RefError("unknown-advertised-hash")
        computed=actual if len(advertised)==64 else hashlib.md5(raw).hexdigest()
        if computed!=advertised.lower(): raise RefError("resource-hash-mismatch")
    return actual

def parse_reference(raw,metadata,as_of):
    today=date(as_of)
    sha=digest(raw,metadata)
    reader=csv.DictReader(io.StringIO(raw.decode("utf-8-sig",errors="strict"),newline=""),strict=True)
    fields=reader.fieldnames or []
    if not REQUIRED.issubset(fields) or len(fields)!=len(set(fields)): raise RefError("unexpected-csv-schema")
    eligible=[]
    for i,r in enumerate(reader):
        if i>=100_000: raise RefError("too-many-rows")
        if None in r or any(v is None for v in r.values()): raise RefError("malformed-csv-row")
        # Official optional HXL tag row only directly below header.
        if i==0 and r["date"].startswith("#date"): continue
        if (r["priceflag"],r["pricetype"],r["currency"],r["market"]) != ("actual","Retail","EGP",MARKET): continue
        if r["admin1"]!="Cairo" or r["admin2"]!="Abdin": raise RefError("unexpected-national-average-location")
        observed=date(r["date"])
        if observed>today: raise RefError("future-observation")
        commodity,unit=r["commodity"],r["unit"]
        try:
            price=Decimal(r["price"])
            if not price.is_finite() or price<=0 or price>Decimal("1000000"): raise RefError("invalid-price")
            piasters=int((price*100).quantize(Decimal("1"),rounding=ROUND_HALF_UP))
        except InvalidOperation as exc: raise RefError("invalid-price") from exc
        if piasters<=0: raise RefError("invalid-price")
        eligible.append((observed,commodity,unit,piasters))
    if not eligible: raise RefError("no-actual-egp-national-retail-rows")
    latest=max(x[0] for x in eligible)
    rows={}
    unknown=[]
    for observed,commodity,unit,piasters in eligible:
        if observed!=latest: continue
        key=(commodity,unit)
        if key not in MAPPING:
            if any(k[0]==commodity for k in MAPPING): raise RefError("unknown-unit-for-mapped-commodity")
            unknown.append({"commodity":commodity,"unit":unit})
            continue
        ar,hint=MAPPING[key]
        item={"commodity":commodity,"ar":ar,"unit":unit,"pricePiasters":piasters,"date":str(latest),"market":MARKET,"currency":"EGP","priceType":"Retail","priceFlag":"actual","sourceType":"market_aggregate_reference","checkoutEligible":False,"catalogueHint":hint}
        if key in rows and rows[key]!=item: raise RefError("conflicting-latest-rows")
        rows[key]=item
    if len(rows)<12: raise RefError("insufficient-latest-mapped-coverage")
    age=(today-latest).days
    return {"schemaVersion":1,"source":{"publisher":"World Food Programme (WFP)","url":SOURCE_URL,"license":"CC BY-IGO","licenseUrl":LICENSE_URL,"retrievedOn":as_of,**metadata,"sha256":sha},"observationDate":str(latest),"ageDays":age,"status":"stale" if age>MAX_AGE else "dated_reference","coverage":"national_average_only","checkoutEligible":False,"rows":[rows[k] for k in sorted(rows)],"unmappedLatest":sorted({(x["commodity"],x["unit"]) for x in unknown}),"eligibleHistoryRows":len(eligible)}

def refresh(output,as_of,fetcher=fetch):
    meta=resource_from_metadata(fetcher(METADATA_URL,"metadata"))
    result=parse_reference(fetcher(meta["resourceUrl"],"csv"),meta,as_of)
    return publish_reference(output,result)

def publish_reference(output,result):
    if result["status"]=="stale":
        raise RefError(f"stale-observation:{result['observationDate']} age={result['ageDays']}d; preserved last reference")
    output=Path(output)
    if output.exists():
        previous=json.loads(output.read_text(encoding="utf-8"))
        if previous.get("schemaVersion")!=1 or previous.get("checkoutEligible") is not False or previous.get("coverage")!="national_average_only":
            raise RefError("refusing-to-replace-unrecognized-output")
        if date(previous["observationDate"])>date(result["observationDate"]): raise RefError("observation-date-regression")
        # Equal row counts cannot hide a lost previously published commodity/unit.
        old_keys={(r["commodity"],r["unit"]) for r in previous.get("rows",[])}
        new_keys={(r["commodity"],r["unit"]) for r in result["rows"]}
        if len(result["rows"])<len(previous.get("rows",[])) or not old_keys.issubset(new_keys):
            raise RefError("mapped-coverage-regression")
    atomic_json(output,result)
    return result

def atomic_json(output,result):
    output=Path(output)
    output.parent.mkdir(parents=True,exist_ok=True)
    fd,tmp=tempfile.mkstemp(prefix=".wfp-",suffix=".tmp",dir=output.parent)
    try:
        with os.fdopen(fd,"w",encoding="utf-8") as f:
            json.dump(result,f,ensure_ascii=False,indent=2); f.write("\n"); f.flush(); os.fsync(f.fileno())
        os.replace(tmp,output)
    finally:
        if os.path.exists(tmp): os.unlink(tmp)


def main():
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument("--output",type=Path,default=Path(__file__).resolve().parent.parent/"data/wfp-market-reference.json")
    args=p.parse_args()
    try:
        today=str(dt.datetime.now(dt.timezone.utc).date())
        result=refresh(args.output,today)
        print(json.dumps({"status":result["status"],"observationDate":result["observationDate"],"ageDays":result["ageDays"],"rows":len(result["rows"]),"sha256":result["source"]["sha256"],"checkoutEligible":False}))
        return 0
    except Exception as exc:
        print(f"WFP refresh failed; no reference replaced: {exc if isinstance(exc, RefError) else type(exc).__name__}",file=sys.stderr)
        return 1

if __name__=="__main__": raise SystemExit(main())
