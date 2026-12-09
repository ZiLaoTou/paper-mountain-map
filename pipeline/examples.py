"""Generate one free-to-read, versioned thought experiment per map."""
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
import gzip
import json
import sqlite3
from reason import ask, MODEL

ROOT = Path(__file__).resolve().parents[1]
PAIRS = {
    "all": (3, 8, "限制智能体的 KV 缓存后，如何判断它是否真的记住了任务约束？"),
    "neurips": (3, 7, "规划时能否根据置信度决定何时额外验证，降低错误操作率？"),
    "icml": (5, 6, "在固定推理预算下，怎样选择最值得延长的推理步骤？"),
    "iclr": (0, 5, "怎样检测智能体强化学习是否只学会了利用评测规则？"),
    "personal": (1, 3, "不保留用户原始对话，能否适应用户最近改变的偏好？"),
    "memory": (0, 5, "限定每次检索 512 个 token，智能体如何从失败中学会筛选记忆？"),
    "rl": (0, 1, "工具调用失败时，如何区分选错工具与参数错误的责任？"),
}
PROMPT = """为研究生设计一份中文双峰推演示例，结合两个研究方向和给定的真实论文标题，写一个可证伪假设、一个识别难点和三个不同的低成本实验。每个实验写清操作、自变量、对照组、指标和什么结果会反驳猜想。不要声称已验证，不推测论文结论，不输出引文、链接或人名。每个实验说明不超过110字。输出 {"steepest_ascent":"假设","why_empty":"难点","bridge_ideas":[{"title":"短标题","mechanism":"实验设计","expected_impact":"指标和反例"}]}。"""

def generate(item):
    key, (a,b,focus) = item
    with sqlite3.connect(ROOT / "data/atlas.sqlite3") as db:
        blob = db.execute("SELECT data FROM maps WHERE id=?", (key,)).fetchone()[0]
    data = json.loads(gzip.decompress(blob))
    titles = {p["id"]:p["title"] for p in data["papers"]}
    pair = [data["clusters"][i] for i in (a,b)]
    evidence = [{"方向":p["title_zh"],"论文":[titles[i] for i in p["representatives"][:6]]} for p in pair]
    result = ask(PROMPT, {"问题":focus, "方向":evidence}, ROOT/".cache"/"examples")
    assert len(result["bridge_ideas"]) == 3 and result["steepest_ascent"] and result["why_empty"]
    return dict(key=key, name=data["meta"]["name"], a=a,b=b, focus=focus, model=MODEL,
                peaks=[p["title_zh"] for p in pair], result=result)

if __name__ == "__main__":
    with ThreadPoolExecutor(3) as pool:
        examples = list(pool.map(generate, PAIRS.items()))
    target = ROOT/"web"/"src"/"examples.json"
    target.write_text(json.dumps(examples, ensure_ascii=False, indent=2) + "\n")
    print("Examples:", len(examples))
