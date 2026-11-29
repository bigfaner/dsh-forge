---
title: 挂起循环 re-entry 复用旧 claim 快照，改型后须 pauseTask 重建 claim
summary: >-
  任务改型绕开守卫判别面后，dispatchTask resume 仍被旧理由拦截——挂起循环 re-entry 复用了挂起前的 claim 快照（旧
  taskType），守卫按快照而非库内现值判据。处置 = pauseTask 硬暂停挂起任务（丢弃在途快照、卡片回 pending）再
  resume，claim 重建后新快照生效。附带：agent 面结算必经 claim（suspended/pending→completed
  非法），claim 被另一机械闸门拦时形成双闸死锁，改型 + 快照重建是合规出路组合。（原始判例 coding-fix→gate 改型为历史口径——gate
  任务类型已退役；教训本体不变）
keywords:
  - 挂起循环
  - claim-快照
  - pausetask-重建
  - 双闸死锁
  - 改型绕行
id: suspended-loop-reentry-reuses-stale-claim-snapshot
status: unconfirmed
version_ts: '2026-11-29T15:54:17.443Z'
updated: '2026-11-29T15:54:17.443Z'
type: pitfalls
procedure: true
supersedes: '2026-11-05T00:00:00.000Z'
---
# 挂起循环 re-entry 复用旧 claim 快照

## 教训本体

任务改型后，`dispatchTask resume` 仍被旧理由拦截——挂起循环 re-entry 复用了挂起前的 claim 快照（含旧 taskType），守卫按快照而非库内现值判据。处置 = `pauseTask` 硬暂停挂起任务（丢弃在途快照、卡片回 pending）再 resume，claim 重建后新快照生效。

附带教训：agent 面结算必经 claim（suspended/pending→completed 非法），claim 被另一机械闸门拦时形成双闸死锁——改型 + 快照重建是合规出路组合。

## 历史口径注记

本教训的原始判例出自 coding-fix → gate 改型场景（`gate` 当时为任务类型词表成员）；**gate 任务类型现已退役、不在 `TASK_TYPES` 词表**，该改型先例属历史口径。教训本体（re-entry 快照复用、pauseTask 重建 claim）不受影响，任何改型场景均适用。
