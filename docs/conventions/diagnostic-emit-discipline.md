---
title: "诊断发射口径统一"
domains: [conventions, observability]
---

# 诊断发射口径统一（禁直落 console）

> 宿主侧包（plugins 主进程、lib、git-worktree 等）的一切诊断输出——失败降级、fail-soft 吞没告警、成功里程碑——必须经 cordis `diag/log` 事件域发射，由 forge bundle 自带的落盘器持久化（JSONL 落盘可查）；禁止新增直落 `console.warn` / `console.error` 的诊断站点。复发背景：存量 ~72 处 console 直落站点不进统一订阅面，评审后整批迁移（proposal diag-face-consolidation）。

## 规则

| 面 | 要求 |
|---|---|
| 发射 | 装配期注入诊断发射面，`ctx.emit(DIAG_EVENT, payload)` 类型化发射；`DIAG_EVENT` / `DiagEventPayload` 自 `lib/diag` 类型单源 import，禁止裸字符串 `'diag/log'` 与 `as unknown as {emit}` 强转 |
| process | 每站点按宿主进程位填 `process`（core / task-loop / git-worktree = `child`，expert-squad 主进程 = `main`）——漏填则跨进程 trace 链归属错 |
| 兜底 | 发射面缺席统一按级分流：error→`console.error`、其余→`console.warn`（expert-squad index.ts 口径）；不采用「缺席 = 零 emit」 |
| 分级 | 失败路径 / 降级 = `warn`，关键降级（防线失能等）= `error`，成功里程碑 = `info`；新错误源 = 新增 emit 点，订阅侧零改动 |
| event | 功能域前缀命名（如 `job-tree`、`worktree-create`、`loop-finish`）；payload 就地携带可得字段（projectId / slug / taskKey / traceId） |
| 静默 | 禁以「fail-soft 吞掉」为由静默失败——吞没处必须有对应诊断站点或注释化豁免理由 |
| 订阅 | `diag/log` 的订阅者 = forge bundle 自带的落盘器（`@dsh-forge/lib-diag` 的 `attachDiagAppender`，`plugins/forge/host` 在 apply 期挂接）：warn 及以上写 `<forge home>/logs/diag-YYYYMMDD.jsonl`（按日滚动、保留 7 天、单文件 50MB 截断）。官方 dsh 各代际均不消费该事件域——自建宿主层退役后若无人挂接，全部诊断即死信且零信号，故订阅者归 forge 自有、不依赖宿主 |

## 判定纪律

- **发射侧拿不到订阅者数量**（cordis `emit` 同步分发且返回 void）：诊断是否落盘只能靠订阅者在场保证，不能靠「有人听才发」。
- **fail-soft 跳过点必须逐环留痕**：降级路径上每一处 `return` 都要有对应诊断并写明缺的是哪一环（判例：进度链三处静默 return 使 Desktop 宿主下通知丢失且无法归因，bug d77b961f）。

## 豁免面（不适用）

- client 束（`*/src-client`、`*/src/client`、`*/web`、`plugins/*/ui`）：无宿主事件总线，保留 console。

## 判据（正反例）

- ✅ 插件装配期注入 `diag: (payload) => ctx.emit(DIAG_EVENT, {...payload, process: 'child'})`，消费点 fail-soft catch 内走该面。
- ✅ face 缺席兜底 `typeof emit === 'function' ? emit(...) : console.warn(...)`（按级分流）。
- ❌ 新增 `console.warn('forge xxx failed: ...')` 直落站点。
- ❌ `ctx.emit('diag/log', …)` 裸字符串或类型强转。
- ❌ catch 块空吞且无诊断站点、无豁免注释。

## 交付要求

- 改动触及诊断输出时，`console.warn|error` grep 审计宿主侧无新增站点（client 束豁免面除外）。
- 成功里程碑与失败路径成对考量：只补失败不补成功 = 回放不了完成态。
