# 论文从哪里来

[返回首页](../README.md) · [下一步，清洗与专题分类](data-processing.md)

下表按 2026 年 12 月 9 日留存的原始文件重新计数。前两行的输入单位为会议日程条目，同一篇论文可能有多个展示场次。最后一行的输入单位为投稿。

| 来源 | 原始条目 | 主轨筛选后 | 最终论文 |
| --- | ---: | ---: | ---: |
| [NeurIPS 2026](https://neurips.cc/Downloads/2026) | 9,274 | 8,010 条录用展示 | 7,893 |
| [ICML 2026](https://icml.cc/Downloads/2026) | 6,797 | 6,500 条录用展示 | 6,341 |
| [ICLR 2027](https://github.com/papercopilot/paperlists/blob/main/iclr/iclr2027.json) | 42,762 | 33,181 篇 Active 投稿 | 6,400 |

## 两个已公布结果的会议

[fetch.py](../pipeline/fetch.py) 为每个会议下载官网的 `orals-posters.json` 和 `abstracts.json`。前者提供展示场次、题目、作者、轨道与决定，后者以场次 ID 索引摘要。[corpus.py](../pipeline/corpus.py) 要求来源链接指向该年 Conference 主轨，且决定转成小写后以 `accept` 开头。去除重复展示后留下 14,234 篇。这个数字取决于公开日程的覆盖范围。

## ICLR 在审样本

读取 Paper Copilot 整理的 [OpenReview](https://openreview.net/group?id=ICLR.cc/2027/Conference) 评审快照。只保留 `track=main` 且 `status=Active` 的记录。按分号拆分 `rating`，只接受 1、2、3、4。33,070 篇有至少三份有效评分，其中 6,400 篇算术均分达到 3.0。脚本按有效评分条数计数，源文件没有在这一步提供可用于核对独立审稿人的身份信息。

例如 2、3、4 恰好入选，4、4 因评分不足三份被排除。该样本不能用来统计最终录用率。

## 下载行为

五个资源的精确地址见 [SOURCES](../pipeline/fetch.py)。下载先写入临时文件，验证 JSON 非空后再改名。已存在的文件会跳过。缓存目录名只是本地标签，无法指定上游历史版本。需要刷新时请用新目录。
