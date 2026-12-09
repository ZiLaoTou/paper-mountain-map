# 开发与复现

[返回首页](../README.md) · [直接查看重建命令](reproduction.md)

浏览地图只需要仓库内的快照。采集和制图在维护者的机器上完成，浏览器按需加载结果。

```mermaid
flowchart TD
    A[会议日程与摘要] --> C[筛选、去重、统一字段]
    B[ICLR 评审快照] --> C
    C --> D[专题分类]
    C --> E[MiniLM 语义向量]
    D --> F[按地图选取论文]
    E --> F
    F --> G[聚类、投影、密度与山口]
    G --> H[模型生成解读]
    H --> I[(本地 SQLite)]
    I --> J[脱敏与分片]
    I --> K[生成七组示例]
    J --> L[浏览器与 Three.js]
    K --> L
```

| 问题 | 入口 |
| --- | --- |
| 哪些论文进入了样本？ | [数据来源和逐步计数](data-collection.md) |
| 同一篇论文能进入几张图？ | [字段、去重和专题标签](data-processing.md) |
| 山高、山口数字和箭头各表示什么？ | [制图原理](methodology.md) |
| 哪些操作会调用模型？ | [模型与隐私](llm-analysis.md) |
| 怎样从头生成快照？ | [重建、核验和故障排查](reproduction.md) |
| 怎样替换数据或新增专题？ | [自定义数据](custom-dataset.md) |

## 浏览器加载顺序

[main.js](../web/src/main.js) 并行读取 `index.bin` 和选中地图的文件。[terrain.js](../web/src/terrain.js) 把高度网格渲染成地形。打开论文详情时才会读取摘要分片。切换筛选条件只改变目录和标注，山体保持不变。

`?map=memory` 打开智能体记忆专题。添加 `&demo=1` 可直接打开推演示例，添加 `&paper=论坛ID` 可定位到图内论文。两者同时存在时优先展示示例。
