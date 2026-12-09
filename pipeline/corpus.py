"""Resolve official events to papers. Use only non-withdrawn ICLR main-track reviews."""
import json
from pathlib import Path
from urllib.parse import urlparse, parse_qs
from collections import Counter

VENUES = {"neurips": "NeurIPS 2026", "icml": "ICML 2026", "iclr": "ICLR 2027"}
TOPICS = {"personal": "Personalization", "memory": "Agent Memory", "rl": "Agentic RL"}
MAPS = {"all": "全领域", **VENUES, **TOPICS}

def read(directory, name):
    return json.loads((directory / (name + ".json")).read_bytes())

def accepted(directory, venue):
    events = read(directory, venue + "_program")["results"]
    abstracts = read(directory, venue + "_abstracts")
    group = VENUES[venue].split()[0] + ".cc/2026/Conference"
    papers = {}
    by_submission = {}
    for row in sorted(events, key=lambda r: r["eventtype"] == "Oral"):
        if row["sourceurl"] != "https://openreview.net/group?id=" + group:
            continue
        decision = (row["decision"] or "").lower()
        if not decision.startswith("accept"):
            continue
        url = row["paper_url"] or ""
        forum = parse_qs(urlparse(url).query).get("id", [None])[0]
        number = abs(int(row["sourceid"]))
        pid = forum or by_submission.get(number) or f"{venue}-{number}"
        by_submission[number] = pid
        if not forum:
            url = "https://" + venue + ".cc" + row["virtualsite_url"]
        if row["eventtype"] == "Oral" or "oral" in decision:
            level = "Oral"
        else:
            level = "Spotlight" if "spotlight" in decision else "Poster"
        abstract = (abstracts.get(str(row["id"])) or "").strip()
        if pid in papers:
            if level == "Oral":
                papers[pid]["level"] = level
            if not papers[pid]["abstract"]:
                papers[pid]["abstract"] = abstract
            continue
        authors = row["authors"] or []
        papers[pid] = dict(id=pid, title=row["name"].strip(), abstract=abstract, venue=venue,
                           level=level, url=url, area=row["topic"] or "",
                           authors=[a["fullname"] for a in authors if a.get("fullname")],
                           institutions=list(dict.fromkeys(a["institution"] for a in authors if a.get("institution"))))
    return list(papers.values())

def submissions(directory):
    papers = []
    for p in read(directory, "iclr"):
        if p["track"] != "main" or p["status"] != "Active":
            continue
        scores = [int(v) for v in p["rating"].split(";") if v in {"1","2","3","4"}]
        if len(scores) < 3 or sum(scores) < 3 * len(scores):
            continue
        papers.append(dict(id=p["id"], title=p["title"].strip(), abstract=p["abstract"].strip(),
                           url="https://openreview.net/forum?id=" + p["id"], area=p["primary_area"],
                           authors=[], institutions=[], venue="iclr", level="在审", ratings=scores))
    return papers

def load(directory):
    papers = accepted(directory, "neurips") + accepted(directory, "icml") + submissions(directory)
    assert len(set(p["id"] for p in papers)) == len(papers)
    return papers

if __name__ == "__main__":
    import sys
    papers = load(Path(sys.argv[1]))
    print(Counter((p["venue"],p["level"]) for p in papers))
    print("Missing abstracts",Counter(p["venue"] for p in papers if not p["abstract"]))
    print("Title duplicates",len(papers) - len(set(p["title"].lower() for p in papers)))
