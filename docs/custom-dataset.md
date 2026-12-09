# 接入自己的论文

[返回首页](../README.md) · [重建流程](reproduction.md)

当前代码按三个会议和三个专题组织。要探索一组自选论文，改动最少的办法是从现有语料选取一个子集，在独立副本中替换一张专题图。接入新来源则需要修改采集、导出和界面。

## 示例：用已有语料研究记忆检索

先按[重建流程](reproduction.md)运行至 `topics.py`，保留同一终端中的 `run_dir`。以下命令只改本次缓存中的 `memory` 列表，将它缩小到标题或摘要出现 `retriev` 的论文。

```sh
python - "$run_dir" <<'PY'
import json, sys
from pathlib import Path
sys.path.insert(0, "pipeline")
from corpus import load, read

root = Path(sys.argv[1])
groups = read(root, "topics")
memory = set(groups["memory"])
selected = [
    p["id"] for p in load(root)
    if p["id"] in memory
    and "retriev" in (p["title"] + " " + p["abstract"]).lower()
]
print(len(memory), "->", len(selected))
if len(selected) < 12:
    raise SystemExit("样本过少，请放宽条件后再检查聚类。")
groups["memory"] = selected
(root / "topics.json").write_text(json.dumps(groups))
PY
```

在本次快照中，331 篇记忆论文有 164 篇匹配该词根。这里的 12 只是示例的初步检查。局部 PCA 要求每簇至少两篇，构建还会检查山口是否存在。检查聚类规模和对应峰名，更新 `corpus.py` 中的专题显示名和 `examples.py` 中的配对，再从 `build.py` 继续。再次运行 `topics.py` 会覆盖这次手动选择。

## 引入全新的数据源

1. 在 [fetch.py](../pipeline/fetch.py) 增加下载逻辑，或在本地读取已获授权的数据。按[统一字段](data-processing.md)写适配器，在 [corpus.py](../pipeline/corpus.py) 的 `load` 合并记录，确保 ID 唯一且有摘要。
2. 若加入新会议，更新 `VENUES`、`MAPS`、[前端会议字典与筛选](../web/src/main.js)、颜色图例和 [梯度分组](../pipeline/landscape.py)。当前梯度逻辑把 ICLR 与其余来源分成两组。
3. [导出器](../pipeline/export_static.py) 目前只接受与 ID 匹配的 OpenReview 论坛网址。其他来源需要单独的域名及路径校验，并同步调整详情页。不要将任意外部字符串直接拼进 HTML。
4. 每张新地图都需要一组示例，检查 [examples.py](../pipeline/examples.py) 和 [推演面板](../web/src/inference.js) 中的数量及映射。小样本需要单独核对聚类数和局部 PCA 条件。

**私有数据注意事项**　默认流程会将论文标题和摘要片段发送给外部模型，静态导出也会包含摘要。没有相应权限时，请停在本地数据整理阶段，先替换模型步骤和公开导出逻辑。
