"""Export an allowlisted public snapshot. Drop contact information from paper metadata."""
import gzip
import json
from pathlib import Path
import re
import sqlite3
from collections import defaultdict

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "web" / "public" / "atlas"
EMAIL = re.compile(r"[\w.+-]+@[\w.-]+\.[a-zA-Z]{2,}")
SECRET = re.compile(r"(?i)(?<![a-z0-9])(?:sk-[a-z0-9_-]{16,}|gh[pousr]_[a-z0-9]{20,}|github_pat_[a-z0-9_]{20,}|-----BEGIN [A-Z ]*PRIVATE KEY|/Users/|/home/)")
DETAILS = ("id","url","authors","institutions","ratings","topics","abstract")
INDEX = ("id","title","venue","level","ratings","cluster_id","px","py","pz","authors","institutions")

def keep(row, fields):
    return {k:row[k] for k in fields if k in row}

def write(name, obj):
    raw = json.dumps(obj,ensure_ascii=False,separators=(",",":"))
    raw = EMAIL.sub("[contact removed]", raw)
    raw = re.sub(r"\{[^{}]{1,90}\}@[\w.-]+\.[a-zA-Z]{2,}", "[contact removed]", raw)
    if SECRET.search(raw):
        raise ValueError("Sensitive pattern found in " + name)
    json.loads(raw)
    (OUT / (name+".bin")).write_bytes(gzip.compress(raw.encode(),compresslevel=8,mtime=0))

def export():
    OUT.mkdir(exist_ok=True, parents=True)
    shards = defaultdict(dict)
    db = sqlite3.connect((ROOT/"data"/"atlas.sqlite3").as_uri()+"?mode=ro",uri=True)
    for pid, blob in db.execute("SELECT id,details FROM papers"):
        p = json.loads(gzip.decompress(blob))
        if not re.fullmatch(r"[a-zA-Z0-9_-]+",pid) or p["url"] != "https://openreview.net/forum?id="+pid:
            raise ValueError("Unrecognized paper link")
        shards[sum(map(ord,pid))%128][pid] = keep(p, DETAILS)
    for number, rows in shards.items():
        write(f"papers-{number}",rows)
    for key, blob in db.execute("SELECT id,data FROM maps"):
        data = json.loads(gzip.decompress(blob))
        if key!="index":
            data["papers"] = [keep(p,INDEX) for p in data["papers"]]
        write(key,data)
    db.close()
    print("Exported",sum(map(len,shards.values())),"papers in",len(shards),"shards")

if __name__ == "__main__":
    export()
