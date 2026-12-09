# 重建论文快照

[返回首页](../README.md) · [数据流程](architecture.md)

只想浏览现有地图时，在仓库根目录执行 `make start` 即可。以下流程会下载数据、调用模型并替换本地快照。建议在独立的工作副本运行。

## 准备环境

使用 Node.js 22、npm、Python 3.10+ 和 Make。准备可调用 qwen3.8-flash 的北京地域百炼凭据，通过终端环境或密钥管理器提供 `BAILIAN_API_KEY`。不要将值填进源码、前端变量或命令历史。

```sh
python3 -m venv .venv
source .venv/bin/activate
python -m pip install -r requirements.txt
npm --prefix web ci
```

## 分阶段运行

```sh
run_dir=".cache/$(date +%Y%m%d-%H%M%S)"
python pipeline/fetch.py "$run_dir"
python pipeline/corpus.py "$run_dir"
python pipeline/topics.py "$run_dir"
python pipeline/build.py "$run_dir" data/atlas.sqlite3
make snapshot
```

1. 下载后先看 `corpus.py` 输出的分类统计、缺失摘要和重名数量。缺失摘要会阻止构建，重名需要结合论坛 ID 判断。
2. 专题筛选和地图解读会调用模型。可先用 `python pipeline/topics.py "$run_dir" --sample` 检查前 40 条候选，该命令不会生成完整专题文件。
3. 首次编码会加载 MiniLM。可用 `ATLAS_ENCODER` 指向已下载的模型目录。向量缓存按文本计算指纹，替换编码器时请换用新缓存目录。
4. 导出前会验证论坛链接。若上游缺少论坛 ID，先核对并修复来源映射。检查 [examples.py](../pipeline/examples.py) 的 `PAIRS`，按本次聚类结果调整峰编号和示例问题，再生成示例。

```sh
python pipeline/examples.py
npm --prefix web run build
make start
```

## 如何验收

- 对照 [本次采集统计](data-collection.md) 核查新样本差异。三个会议图的篇数之和应等于全领域图，三个专题允许重叠。
- 分别打开七张图，抽查原文链接、匿名信息、代表作和山口，验证每组示例对应当前的山峰。日期、会议名和筛选说明需要同步更新。
- 发布前查看 `git status --short` 和待提交文件。仅分享已检查的快照和示例，原始数据库、缓存、环境文件与密钥留在本机。

**复现边界**　仓库里的静态文件保留了本次显示结果。从头运行会读取上游当前文件。模型输出、依赖版本和原始数据变化都可能改变结果。新建同名日期目录无法恢复历史数据。
