---
title: 宿主单例语义的官方件必须外置——内联副本使就地注册落空
summary: >-
  插件 bundle 内联 @deepseek-ai/* 时，凡依赖「与宿主同一模块实例」的机械（KNOWN_SESSION_EVENT_TYPES
  词汇表就地 add、Service/Context 值导入等）会落到插件私有副本而静默失效；此类包必须加入 INLINE_EXEMPT 外置取宿主那份，并以
  dist 产物锚（外部 import 在场 + 零内联定义）机械锁死。
keywords:
  - plugin-bundle
  - inline-official
  - dsh-session
  - known_session_event_types
  - module-instance-split
  - 会话日志拒读
  - forge-progress
id: >-
  plugin-bundle-inline-official-dsh-session-known-session-event-types-module-instance-split-forge-progress
status: unconfirmed
version_ts: '2026-11-29T02:20:23.259Z'
updated: '2026-11-29T02:20:23.259Z'
type: lessons
procedure: true
---
# 宿主单例语义的官方件必须外置——内联副本使就地注册落空

## 结论

`scripts/plugin-bundle.mjs` 的 inline-official 位默认把 `@deepseek-ai/*` 内联进插件 dist（bug c48f2b6b）。**凡官方件的语义依赖「与宿主同一模块实例」时，内联即制造第二副本，插件对副本的一切就地修改宿主永远看不到，且 fail-soft 设计使其零信号。**

已知必须外置的三件（project / task-loop 型 `INLINE_EXEMPT`）：

| 包 | 单例语义 | 判例 |
|---|---|---|
| `@deepseek-ai/cordis` | Service/Context 值导入，peer providers 注入单例 | c48f2b6b |
| `@deepseek-ai/dsh-typert-protocol` | npm 件用字符串 `ctx.root`，官方宿主 inject 门控拦下 | d19122cc |
| `@deepseek-ai/dsh-session` | `KNOWN_SESSION_EVENT_TYPES` 词汇表——插件会话事件类型就地 add，宿主日志观察者按同一 Set 判定未知类型 | 6772ae40 |

## 症状族（识别口诀）

- 会话日志被整体拒读：`contains event type "forge/…" (seq N) unknown to this harness and not marked ignorable; refusing to interpret the log`（gateway/internal）。
- 写侧照常落盘（`session.append` 的信封无 ignorable 入口），读侧拒绝——「写得进、读不出」。
- 单测全绿：vitest 进程内只有一个 dsh-session 实例，注册与断言天然同源；只有打包安装形态才分裂。

## 修复配方

1. 该包加入 `plugins/<pkg>/scripts/bundle.config.mjs` 的 `INLINE_EXEMPT`（`residualExtern.allow` 同表复用，离手门自动放行）。
2. 回归锚三件缺一不可（源码 pin 测不出打包漂移）：
   - `INLINE_EXEMPT` 常量对包名与子路径均为真；
   - 共享 `cordisExempt` 的 `onResolve` 对该包返回 `undefined`（行为断言）；
   - **dist 产物锚**：`dist/host/index.js` 含 `from "@deepseek-ai/<pkg>"` 且不含该模块的内联定义（如 `KNOWN_SESSION_EVENT_TYPES = `）。
3. 词汇类注册必须在插件 apply 期同步调用（先于任何会话观测）——直迁/搬运代码时调用点与定义分离是高发丢失面（76224990 判例：定义与单测随迁、调用点未迁，测试自调即绿）。

## 真机取证口径

- 隔离宿主：`dsh --profile <isolated> --from-default-profile web --dump-config` 建克隆 → `dsh plugin --profile <isolated> add <tgz>`（`pnpm pack` 产物）→ `dsh --profile <isolated> --no-open --port <p>`。
- 判别读法：网关 `POST /api/session/projections`，信封 `{type:"client-request",rpcId,method:"session/projections",payload:{args:{request:{sessionId}}}}`（ChatView 打开会话所走的 observe 读；只读，不激活会话）。
- 必须 2×2：旧 bundle / 修后 bundle × 干净会话 / 含目标事件会话——只有「旧 + 毒化」失败才算证明修复有效且读路径确有校验。
- `session/create` 忽略传入的既有 sessionId（恒新建），不是打开既有会话的读法。
- task-loop 的 inject 名单含 `experts`：隔离 profile 不装 expert-squad 时 task-loop 恒 pending 不激活，其激活期代码不会执行。

## 边界

- 外置后插件依赖宿主提供该包解析路径；宿主缺该包即装载失败（现状 npm dsh / Desktop 均提供，第三方插件同形在役）。
- dev 宿主（profile.dev junction）另有一层 realpath 分裂风险（台账 0cf4df94），外置是否同样收敛该形态未在本轮取证。
