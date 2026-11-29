---
title: 真机证据的时序前提——装载世代须晚于实现，重启后立即活体核新增动词
summary: >-
  真机证据可采的前提是宿主装载世代晚于实现提交（查安装日志时间对提交时间）；运行中会话不能自重启。处置：按版本记欠账；用户装新版重启后，主会话立即用活体工具面把新增动词各调一次——这是唯一覆盖服务层/渲染/schema
  三点的证据（判例 bug 25cc8ea4）。
keywords:
  - live-evidence
  - load-generation
  - version-double-check
  - host-restart
  - evidence-debt
id: live-evidence-requires-host-generation-after-implementation
status: unconfirmed
version_ts: '2026-11-29T03:06:14.800Z'
updated: '2026-11-29T03:06:14.800Z'
type: pitfalls
slug_hint: live-evidence-requires-host-generation-after-implementation
---
## 约束

真机证据可采的前提：官方宿主装载的插件世代**晚于**实现提交。核对方式 = 安装操作日志（`plugin-operations/operations.jsonl` 末次安装时间与版本）对实现提交时间；装载世代早于实现时，按版本双校验纪律不采任何取证——此时会话里的工具面还是旧版（新动词不存在、旧动词行为不变），「调了没报错」不是证据。

## 两个硬限制

- 运行中的会话不能自行重启宿主（那是自己所在的进程）；装新版后须由用户重启。
- 独立 `dsh --profile web` 在本机因 PATH 上的 dev 垫片起不来（bug 5f6506d8）。

## 处置径（本批两次实证）

1. 装载世代早于实现 → e2e 卡按「接受欠账」收口，取证结论（装载版本核查、工具面活体核对、活库 schema 只读核查）与补做条件写进结算。
2. 用户装新版并重启宿主后，主会话**立即用活体工具面**把新增/改动的动词各调一次——这是唯一覆盖「服务层→渲染→schema」三点的证据。判例：宿主换到 project 0.45.0 后，`get_bug` 不显示修订留痕的缺口（bug 25cc8ea4）就是在这一步发现的，服务层单测一直是绿的。
3. 再往后的修复（如 0.45.6 的 schema 补键）同样要等下一次装载才能真机复核——欠账按版本记，不按任务记。

- 来源容器：m2c（任务 1.1）、bug-ledger-post-registration-revision（任务 9.1、9.2）
- 关联条目：tool-face-three-point-alignment-service-render-schema、dsh-dev-connection
