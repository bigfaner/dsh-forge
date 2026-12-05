---
title: task-loop suspended 挡不住领取：循环续跑恢复成 pending，不跑只能 skipped
summary: >-
  task-loop transition_task 置 suspended（挂起）后，循环续跑会把它恢复成 pending
  并可被领取——挂起挡不住领取；要卡不被跑只能置 skipped。
keywords:
  - task-loop
  - transition_task
  - suspended
  - skipped
  - 挂起
  - 领取
  - 工具语义
id: task-loop-suspended-pending-skipped
status: unconfirmed
version_ts: '2026-12-05T15:23:19.997Z'
updated: '2026-12-05T15:23:19.997Z'
type: facts
candidate_of: forge-pluginization-three-domain-map
---
## 事实

task-loop 的 `transition_task` 把任务卡置为 `suspended`（挂起）后，循环续跑会把它恢复为 `pending` 并可被领取——**挂起挡不住领取**。要让一张卡在循环内不被跑，唯一口径是置为 `skipped`。

## 适用条件

- 需要在循环内临时隔离一张卡（如等待前置、人工复核、预期派生卡人工跳过）的场景。
- 想让卡永不在本循环跑的，用 `skipped`，不要用 `suspended`。

## 反例边界

- `suspended` 并非无效状态：它的语义是「暂离、续跑恢复」，若正是想要的暂离-恢复行为则照用。
- 跨循环的持久豁免不在本条范围（按退役/收口流程处理）。

## 来源锚点

- 容器 project-officialization-closing 主会话实测：suspended 卡在循环续跑被恢复为 pending 并被领取。
