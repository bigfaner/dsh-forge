---
title: 插件可移植性：装配缝归属插件域
summary: |-
  >-
    插件包装配缝（编排逻辑、与官方机械缝合面）归属插件自身，插件面向一切 dsh 规范应用；宿主只做 wiring（通道注册/service provide/Face 注入）；依赖方向单向；装配缝留宿主 = 可移植性漂移面；现状先例 = plugins/project host/worktrees 自含装配缝 + 根级 plugins/* 各包 host/index.ts 自含。
keywords:
  - plugin
  - portability
  - 装配缝
  - wiring
  - face
id: plugin-portability-conventions
status: unconfirmed
version_ts: '2026-12-06T09:42:13.119Z'
updated: '2026-12-06T09:42:13.119Z'
type: facts
supersedes: '2026-11-05T15:10:00.000Z'
---
# 插件可移植性：装配缝归属插件域（用户裁决 2026-10）

## 裁决

插件包（根级 `plugins/*`，如 `@dsh-forge/task-loop`、`@dsh-forge/project`）的**装配缝属于插件自身，不属于任何宿主应用**。插件面向一切满足 dsh 规范的应用，不只服务 dsh-forge 本项目。

## 目标分层

- **插件自含**：域实现 + 与官方机械缝合的编排逻辑（预铸采纳、发送拦截方法 wrap、必绑 guard、双建互斥）+ 扩展点契约，全部落插件包。
- **宿主只做 wiring**：channel 注册、cordis service provide、把官方句柄以结构化窄面（Face 接口）注入插件。宿主不含插件编排逻辑。
- **依赖方向单向**：插件不 import 宿主；宿主不 import 插件业务逻辑（仅类型与能力服务面）。

## 判据

1. 装配缝若留在宿主（如 host ipc 文件内的编排函数体），即为可移植性漂移面——收敛方向 = 下沉对应插件包，宿主只留注册行。
2. 官方机械约束（`official-mechanics-interception.md`）在插件内同样生效：预铸走 adopt 正门、拦截用方法 wrap、单写者铁律——插件在别的宿主装配后行为等价。
3. 插件包的公开面（Face 类型 + 扩展点 + 能力服务名）即对外契约：改动需视为契约变更评审。

## 现状

- `plugins/project`：worktree 域实现自含于插件包（`host/worktrees/`——ops / session-attach / seal-guard / healing / 扩展点契约），装配缝编排同在插件包内，宿主只做插件行注行与服务 wiring——本裁决的现行先例。
- 根级 `plugins/*`（task-loop / spec / knowledge / expert-squad 等）：装配缝自含于插件包（`plugins/<pkg>/host/index.ts`），宿主只做 wiring。

> 注：apps/ 与 packages/ 退役后，插件面只依赖 `lib/*` 基座（`@dsh-forge/lib-*`）与官方包——旧文中的 `packages/plugins/*` 路径与 `apps/host/src/ipc/worktree-rpc.ts` wiring 先例已随拓扑退役，现状如上。
