---
title: 复核类能力的读面前提：被判对象原文可达，条数不算
summary: >-
  复核/对账类能力承诺「逐字一致」前，须先核对读面能取到被判对象原文——只给条数的读面（如 query_task 旧渲染「N
  items」）撑不起逐字核对；由主会话转写原文的替代方案在转写方自己也读不到原文时同样落空。处置：query_task 逐条输出判据原文（只动渲染层）。
keywords:
  - task-loop
  - query_task
  - 拆解复核
  - 判据原文
  - 读面
  - task-reviewer
id: task-loop-query-task-task-reviewer
status: unconfirmed
version_ts: '2026-11-29T04:25:03.896Z'
updated: '2026-11-29T04:25:03.896Z'
type: conventions
---
## 现象

拆解后复核的核心承诺是「spec 的每条判据落到恰好一个任务，且逐字一致」。但复核方读任务卡只有两条路：`list_tasks`（轻量卡，不带判据）与 `query_task`（只渲染 `acceptanceCriteria: N items`）。判据原文在工具返回值里存在，渲染层被折成条数——复核方只能数条数，「判据改写」「漏判据」两类阻断问题无从判定。

## 判据

设计任何「复核/对账」类能力前，先核对读面能否取到被判对象的**原文**：

- 只给条数、摘要、哈希的读面，撑不起「逐字一致」类判据。
- 复核指令由主会话转写原文的替代方案，在主会话自己也读不到原文时同样落空——先确认转写方拿得到。

## 处置

`query_task` 的文本输出改为逐条输出判据原文，无判据时写明 0 条；只动渲染层，入参与返回类型不变。判据不适用时间线的「最近 50 行」截断。

## 溯源

- 来源容器：task-loop-decomposition-review
- 关联：spec `task-loop-decomposition-review` Goal #1 第 4 条判据
- 判例：本路线前四个 spec 的拆解复核均只能核条数，同一缺口重复出现四轮后才被识别为 spec 级问题
