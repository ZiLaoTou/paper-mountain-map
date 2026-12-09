"""High-recall text preselection, then multi-label relevance review."""
from concurrent.futures import ThreadPoolExecutor
import json
from pathlib import Path
import re
import sys
from corpus import load, TOPICS
from reason import ask

RULES = {
    "personal": r"personali[sz]|user[- ](?:specific|adaptive|model|preferenc|profil|histor|behavior|simulat|feedback|representations?)|individual preferenc|recommender system|sequential recommendation|recommendation model|preference heterogeneity|tailor.{0,18}user",
    "memory": r"(?:memor(?:y|ies)|remember|recollect|experience replay|persistent context|long[- ]term interaction)",
    "rl": r"reinforcement learning|\bRL\b|\bGRPO\b|policy optimi[sz]ation|policy gradient|reward shaping|agentic reward|verifiable reward|reward model",
}
AGENT = r"\bagents?\b|agentic|tool[- ](?:use|calling|integrat)|web navigation|multi[- ]turn|computer use|multiagent|tool[- ]augmented|interactive reasoning|environment feedback"
PROMPT = """你是机器学习论文分类员。按主要研究问题多标签判断，宁缺毋滥。每条由序号、标题、摘要片段组成。
personal 指面向用户或个人偏好的个性化生成、用户建模、定制推荐、个性化智能体。排除普通偏好对齐、联邦客户端局部优化、医学或纯图像主体定制。
memory 指智能体跨步骤、会话或任务写入、检索、压缩、利用或评估情景、语义、程序或用户记忆。排除 GPU 存储、纯 KV cache、无智能体的长文本和一般经验回放。
rl 指明确用强化学习或奖励反馈训练或评估多步交互的智能体，包括工具调用、规划、导航、协作、多轮语言与具身动作。排除纯单轮数学推理、纯理论、无交互奖励学习及仅在背景提及。
仅有视频、图像理解，普通大模型强化微调、算法推理、客户端个性化或用 memory 节约显存的文章都排除。可以一篇多选。逐篇核查，每个命中的专题都必须有具体的依据短语（最多15字）。按输入给的整数序号输出 {"personal":{"序号":"依据"},"memory":{"序号":"依据"},"rl":{"序号":"依据"}}。空类用 {}。"""

def candidates(papers):
    rows = []
    for i,p in enumerate(papers):
        text = (p["title"] + ". " + p["abstract"]).lower()
        agent = re.search(AGENT, text)
        relevant = re.search(RULES["personal"], text)
        if agent or "llm" in text or "language model" in text:
            relevant = relevant or re.search(RULES["memory"], text)
        if agent:
            relevant = relevant or re.search(RULES["rl"], text, re.I)
        if relevant:
            part = text[max(0,relevant.start()-85):relevant.end()+115]
            rows.append([i,p["title"],p["abstract"][:380],part])
    return rows

def on_topic(key, paper):
    text = paper["title"] + " " + paper["abstract"]
    if not re.search(RULES[key], text, re.I):
        return False
    # Require explicit support for the defining concept in the full text.
    anchors = {
        "personal": r"\busers?\b|recommend(?:ation|er)|personaliz(?:ed|ation) (?:LLM|agent|language|preference|assistant)|individual preferences?|persona[s]?\b",
        "memory": r"\bagents?\b|agentic|assistant|long[- ]term memory|conversational memory|multi[- ]session|personal memory|dialogue memory",
        "rl": r"agentic|multi[- ]turn|language agents?|LLM[- ]based agents?|LLM agents?|tool[- ](?:use|calling|integrat|augmented)|web (?:navigation|agent)|GUI agent|computer[- ]use|coding agent|search agent|reasoning agent|deep research|interactive reasoning|(?:language model|LLM).{0,100}(?:environment|interaction|agent)|(?:agent|interactive).{0,100}(?:language model|LLM)",
    }
    return bool(re.search(anchors[key], text, re.I))

def classify(directory, sample=False):
    papers = load(directory)
    rows = candidates(papers)
    print("Candidates",len(rows),flush=True)
    groups = {topic: [] for topic in TOPICS}
    def batch(block):
        numbered = [[j,*row[1:]] for j,row in enumerate(block)]
        result = ask(PROMPT,numbered,directory / "responses")
        labels = {k:[] for k in TOPICS}
        for k in TOPICS:
            for j in sorted(set(map(int, result[k]))):
                if not 0 <= j < len(block):
                    continue
                p = papers[block[j][0]]
                if on_topic(k, p):
                    labels[k].append(p["id"])
        return labels
    if sample:
        print(batch(rows[:40]))
        return
    with ThreadPoolExecutor(4) as pool:
        for n,labels in enumerate(pool.map(batch,[rows[i:i+24] for i in range(0,len(rows),24)])):
            for key,indices in labels.items():
                groups[key].extend(indices)
            if n % 10 == 0:
                print(n,{k:len(v) for k,v in groups.items()},flush=True)
    print({k:len(v) for k,v in groups.items()})
    (directory / "topics.json").write_text(json.dumps(groups))

if __name__ == "__main__":
    classify(Path(sys.argv[1]), "--sample" in sys.argv)
