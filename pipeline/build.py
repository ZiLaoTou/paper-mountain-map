"""Build and atomically publish seven independent landscapes and a shared paper index."""
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
import gzip
import json
import sqlite3
import sys
from threadpoolctl import threadpool_limits
from corpus import MAPS, load, read
from embed import encode
from landscape import build
from reason import MODEL, ask

PROMPT = """根据各组按语义代表性选取的论文题目和各会议数量，为研究地图写简洁具体的中文解读。每个聚类给出不同的中文短名（4至9个字，可保留LLM等缩写），一条共性研究问题，一段不超过85字的技术路线分析。针对输入的每个山口给出一个具体可验证的交叉问题和一句包含对照组、指标的实验方案。不得杜撰论文结论、时间趋势、共引、分数或声称某领域无人研究。ICLR 为高分在审样本。返回 {"headline":"两句概括本图代表研究问题","clusters":{"0":{"title":"中文短名","question":"具体问题","summary":"技术路线"}},"passes":{"p0-1":{"question":"研究假设","experiment":"验证实验"}}}。保持输入的全部组编号和山口编号。"""

def analyze(key, data, directory):
    titles = {p["id"]:p["title"] for p in data["papers"]}
    payload = {"map":MAPS[key], "clusters":{str(c["id"]):dict(counts=c["sources"],
                titles=[titles[i] for i in c["representatives"][:9]]) for c in data["clusters"]},
               "passes":{p["id"]:[p["from_cluster"],p["to_cluster"]] for p in data["passes"]}}
    result = ask(PROMPT,payload,directory/"responses")
    data["meta"].update(name=MAPS[key],model=MODEL,headline=result["headline"])
    for c in data["clusters"]:
        label = result["clusters"][str(c["id"])]
        c.update(title_zh=label["title"],question=label["question"],summary=label["summary"])
    for p in data["passes"]:
        report = result["passes"].get(p["id"])
        if not report:
            pair = [data["clusters"][i]["title_zh"] for i in payload["passes"][p["id"]]]
            report = ask('根据两侧主题及论文标题，提出一个待验证交叉假设和一个含指标与对照的实验。中文 JSON {"question":"研究问题","experiment":"实验方案"}',
                         [pair,[titles[i] for i in p["papers"]]],directory/"responses")
        p.update(question=report["question"],experiment=report["experiment"])
    print(key,len(titles),[c["title_zh"] for c in data["clusters"]],len(data["passes"]),flush=True)
    return data

def pack(obj):
    return gzip.compress(json.dumps(obj,ensure_ascii=False,allow_nan=False,separators=(",",":")).encode(),compresslevel=5,mtime=0)

def publish(path, papers, maps, topics):
    path.parent.mkdir(exist_ok=True,parents=True)
    temp = path.with_suffix(".tmp")
    with sqlite3.connect(temp) as db:
        db.executescript("""
        DROP TABLE IF EXISTS papers;
        DROP TABLE IF EXISTS maps;
        CREATE TABLE papers (id TEXT PRIMARY KEY, details BLOB);
        CREATE TABLE maps (id TEXT PRIMARY KEY, data BLOB);
        """)
        for p in papers:
            p["topics"] = [k for k,ids in topics.items() if p["id"] in ids]
        db.executemany("INSERT INTO papers VALUES (?,?)",((p["id"],pack(p)) for p in papers))
        for data in maps:
            db.execute("INSERT INTO maps VALUES (?,?)",(data["meta"]["key"],pack(data)))
        db.execute("INSERT INTO maps VALUES (?,?)",("index",pack([m["meta"] for m in maps])))
    db.close()
    temp.replace(path)

def main(directory,path):
    papers = load(directory)
    topics = {k:set(v) for k,v in read(directory,"topics").items()}
    vectors = encode(papers,directory)
    assert all(p["abstract"] for p in papers)
    jobs = []
    with threadpool_limits(limits=1), ThreadPoolExecutor(3) as pool:
        for key in MAPS:
            ids = [i for i,p in enumerate(papers) if key=="all" or p["venue"]==key or p["id"] in topics.get(key,())]
            data = build(key,[papers[i] for i in ids],vectors[ids])
            assert data["passes"] and sum(c["total_papers"] for c in data["clusters"])==len(ids)
            joined = {p["id"]:p for p in data["papers"]}
            for i in ids:
                paper = papers[i]
                joined[paper["id"]].update(authors=paper["authors"],institutions=paper["institutions"])
            jobs.append(pool.submit(analyze,key,data,directory))
    publish(path,papers,[job.result() for job in jobs],topics)

if __name__=="__main__":
    main(Path(sys.argv[1]),Path(sys.argv[2]))
