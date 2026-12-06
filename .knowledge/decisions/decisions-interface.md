---
title: 循环登记生命周期与下一步动作封闭值、场景词
summary: >-
  任务循环的登记生命周期与消息行动指引是封闭值域：登记分活循环册与等待处理册两册（终态三径转
  awaiting-handling，重开先清册，stop_task_loop 确认清除，认领入接管集）；「下一步动作」取封闭族
  四值之一；loop-state 事件的 verb/scenario/status 沿用 forge/progress 场景码词表，不另造状态词。
keywords:
  - 任务循环
  - 登记生命周期
  - awaiting-handling
  - 下一步动作
  - 封闭值
  - loop-state
  - 场景词
domainPath: docs/business-rules/
来源容器: task-loop-end-of-loop-instruction
来源任务: 收口同步（5.1），正本 docs/business-rules/task-pipeline.md BIZ-task-017~019
bug id: 无
id: decisions-interface
status: unconfirmed
type: decisions
version_ts: '2026-12-06T17:55:00.000Z'
---

# 循环登记生命周期与下一步动作封闭值、场景词

## 决策

1. **登记两册**：活循环登记（运行中、挂起）参与同容器独占与同会话单活两个启动门控；等待处理登记单独存放，两个门控不查它。循环因全部完成、等待超时、连续派发失败结束时登记转 awaiting-handling，不撤销；重开循环先清该容器等待处理登记再注册新循环；`stop_task_loop` 对等待处理登记为确认清除（发起会话或接管集会话可用，结果走工具响应、不发消息）。
2. **接手规则**：挂起或等待处理态，已归属会话（发起会话或接管集成员）不带 `resume` 调 `dispatch_task` 只回状态指引全文、不触碰循环，`resume=true` 才续跑或重开；未认领会话首次 `dispatch_task` 只认领不重开（入接管集、响应带状态指引全文，带 `resume=true` 也仍只认领），已认领会话带 `resume=true` 再调才重开。用户主动停止运行中的循环不进等待处理。
3. **下一步动作封闭族**（消息末行恰一行，非封闭值不可构造）：`无` / `按本消息下方的状态指引处理`（挂起与等待处理族——指引随循环通知与 `dispatch_task` / `task_stats` 响应送达，按最新一条通知或工具响应行动）/ `提示用户"<指令文本>"`（动作宾语在用户侧）/ `禁止任何行动——不得派发任务、重开循环或执行其它操作`（用户主动停止终局专属）。
4. **场景词单源**：`loop-state` 事件沿用 forge/progress 场景码词表（verb：startup / suspend / finish-all / timeout / halt / stop；scenario 见场景码单源表，含 `suspend/task-paused`），登记相位由 verb 推出（startup=运行中 / suspend=挂起 / finish-all·timeout·halt=等待处理 / stop=已清除），不另造状态词。容器 slug 放载荷 `contextSlug` 字段。

## 边界

- 两册均为进程内状态，重启后经 dispatch.jsonl 的 `loop-state` 事件重建（只读该事件流，会话日志不作来源）。
- 循环独占与接管集不跨宿主进程生效，由使用方保证不同时开多个宿主进程跑同一容器。

## 出处

spec task-loop-end-of-loop-instruction（登记的生命周期 / 接手规则 / 循环状态持久化 / 消息元数据）；正本 docs/business-rules/task-pipeline.md BIZ-task-017~019；机械源 plugins/task-loop/host/loop/registry.ts、notify/skeleton.ts。
