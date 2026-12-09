# 论文山脉 · Paper Mountain Map

把 **20,634 篇 AI 论文**放进七张交互式三维地图。点开一座山峰，找到一个方向的代表作。沿着山口走，看看哪些论文同时连接了两个方向。

![全领域地图中的 12 座研究山峰，左侧目录按各方向的论文数量排列](docs/images/mountains.jpg)

## 快速开始

准备好 Node.js 22、npm、Python 3.10+ 和 Make。仓库已包含地图数据和七组推演示例，浏览时无需 API Key。

```sh
git clone https://github.com/ZiLaoTou/paper-mountain-map.git
cd paper-mountain-map
make start
```

打开 [本地地图](http://127.0.0.1:8791/)。拖动旋转，滚轮缩放，右键拖动平移。

## 从哪里开始看？

| 想做什么 | 在地图上试一试 |
| --- | --- |
| 快速了解一个领域 | 左上角切到 **Agent Memory**，点开「高效检索架构」，从代表论文读起。 |
| 找两个方向的交集 | 选择「山口」，查看与两侧主题都相关的论文。山高表示论文密度，评分可在论文详情里查看。 |
| 找一篇具体论文 | 在左侧输入标题、作者、机构或 OpenReview ID，点开摘要和原文链接。 |
| 设计一个实验 | 打开 [双峰推演示例](http://127.0.0.1:8791/?map=memory&demo=1)，看看每次只能检索 512 个 token 时，如何测试智能体的记忆筛选策略。 |

自定义推演可 [使用自己的百炼密钥](docs/llm-analysis.md)。只有主动提交才会调用模型并消耗你的额度。

## 地图范围

**2026 年 12 月 9 日快照**覆盖 NeurIPS 2026 和 ICML 2026 主会录用论文，以及 ICLR 2027 至少有 3 份有效评分且均分 ≥ 3.0 的在审投稿。可浏览全领域、三个单会，或切换到 Personalization、Agent Memory、Agentic RL 三个专题。

[数据来源](docs/data-collection.md) · [山脉是怎么算出来的](docs/methodology.md) · [开发与复现](docs/architecture.md) · [接入自己的论文](docs/custom-dataset.md)
