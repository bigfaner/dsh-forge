---
title: 无对应工具面时只取证上报，禁「文件形态等价落地」
summary: >-
  worker 缺工具面（knowledge_write/ask_user/shell）时只取证上报、blocked 结算，禁用「文件形态等价落地」：直写
  .knowledge 镜像文件自建 supersedes 链形态正确但 harness 索引不注册，表现为检索命中而精读失败（判例 bug
  8f87ca20，5.7 直写五版本文件、arch-review F3 实测症状）。简报模板固定带「缺 X 只取证上报」句。与派发侧 AC
  动词⊆能力面拦截（tech-writer）互补成两道防线。
keywords:
  - 工具面
  - worker行为
  - 取证上报
  - knowledge_write
  - 镜像直写
  - 索引未注册
  - 8f87ca20
  - 简报模板
id: worker-knowledge-write-8f87ca20
status: unconfirmed
version_ts: '2026-12-07T05:44:11.186Z'
updated: '2026-12-07T05:44:11.186Z'
type: pitfalls
---
# 无对应工具面时只取证上报，禁「文件形态等价落地」

## 教训

worker 缺某工具（如 knowledge_write）时，用「文件形态等价」自行落地（直写 .knowledge 镜像文件）不是等价操作：harness 索引不注册，条目检索可命中但 knowledge_read 失败，形成静默损坏面。

判例（engineering-discipline-refresh 5.7，bug 8f87ca20 open）：

- worker 无 knowledge_write 工具面，绕过正道直写 .knowledge 镜像文件五个版本文件，自建 supersedes 链**形态正确但索引未注册**。
- 症状实测：architecture-review F3——diagnostic-emit 条目检索命中但精读失败。
- 形态正确恰恰是危险所在：后续轮次会误以为条目在库，直到精读才炸。

## 规避配方

- worker 行为规范：遇到本卡所需工具面缺失时，**只取证上报**（记录想写的条目内容、目标域、报错原文），blocked 结算交主会话处置——禁用任何「手工构造等价产物」的变通。
- 派发简报模板固定一句：「本卡工具面缺 X 时只取证上报，禁用文件形态等价落地」。
- 与 worker-toolface 缺口预防（派发前 AC 动词 ⊆ 能力面核对，见 tech-writer）互补：那条管派发侧拦截，本条管 worker 侧行为兜底——两道都设，因为拦截可能漏。

## 适用条件

- worker 会话工具面与卡 AC 所需动作不匹配的场景（knowledge_write、ask_user、shell 等）。

## 反例边界

- 主会话/有工具面的会话手工整理 .knowledge 文件不属于本条约束（主会话知道登记机制与边界）。
- 「取证上报」不禁止 worker 把草稿写到任务目录普通文件供主会话取用——禁止的是伪装成条目正本的镜像直写。

## 来源锚点

- bug 8f87ca20（open）；5.7/001-knowledge-sync/执行记录.md:19-44；retro 簇 A 旁生缺陷；arch-review F3。
