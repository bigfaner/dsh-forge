---
title: 进程间通信与契约面约定
summary: >-
  数据访问单门（node:sqlite + lib/db openDatabase 单创建口、WAL+prepared
  statements、每工作区库惰性首开+失败隔离）；共享类型唯一源 @dsh-forge/lib-api 按域子路径；通道八族 allowlist +
  forge:events/* 单向推送族（调用面 = 插件 client 经 typert-transport 单通路访问插件 host 服务，dsh
  自有面走 __DSH_TRANSPORT__ carrier）；core 七服务 reflect.provide + 插件族 faces.ts
  结构化最小面（现役宿主形态 = 插件装进官方 dsh plugin-manager 通道）；事件推送 emitTasksChanged 经
  transport 承载缺席静默降级；tool 面 schema additionalProperties 布尔形与 oneOf ≥2 元素两条宿主校验。
keywords:
  - rpc
  - contracts
  - channel
  - sqlite
  - service-injection
id: rpc-and-contracts-conventions
status: unconfirmed
version_ts: '2026-12-07T04:46:19.519Z'
updated: '2026-12-07T04:46:19.519Z'
type: facts
supersedes: '2026-12-06T09:43:39.583Z'
---
# RPC 与契约面约定

> 数据访问单门（SQLite 单句柄单写路径）、共享类型唯一源、通道族与 allowlist、Cordis 服务注入缝。正本 = docs/conventions/rpc-and-contracts.md。

## 数据访问

### TECH-rpc-001: SQLite 句柄落点与单写路径

**Requirement**: SQLite 引擎 = Node 内置 `node:sqlite`（DatabaseSync，零原生模块依赖——自 better-sqlite3 迁移退役，形状兼容适配层在 `lib/db/src/sqlite.ts`），句柄唯一落点 = `@dsh-forge/lib-db`（`openDatabase` 单创建口，无域语义——中央 state.db 单句柄；每工作区库多句柄经 workspace store 惰性持有，openDatabase 参数化传入工作区迁移序列，独立版本线）；SQLite 写只经 core 服务（UI 与 plugin 同门，单一写入路径）；打开时设 `journal_mode = WAL` + `foreign_keys = ON`；schema 经 `schema_meta` 前向迁移（单事务原子应用，任一步失败整体回滚）；SQL 一律 prepared statements。

### TECH-rpc-006: 每工作区库惰性首开 + 失败隔离

**Requirement**: 每库每进程首次触达 ensureOpen（open + migrate + 开库结构健全性检查 = 版本门 + `PRAGMA foreign_key_check` + 表在场——恒轻量）；失败 → 该工作区标不可用（ERR_WORKSPACE_DB_UNAVAILABLE + app_key_logs + 概览错误态），应用与其余库照常；存量库缺席 = 补建 + 发现面扫描；三层校验职责 = 写事务内增量断言（承重）· validateFeatureTasks 单 feature 子图 · 开库结构健全性。

## 契约唯一源

### TECH-rpc-002: 共享类型唯一源（lib/api）

**Requirement**: 跨工件类型与常量全部定义于 `@dsh-forge/lib-api`（按域子路径；旧同名壳包已退役）——RPC DTO、frontmatter 契约常量、错误码、通道名；两侧各自引包（防 schema 漂移）。定位铁律：纯类型与纯常量，零逻辑零依赖。

### TECH-rpc-003: 通道族与 allowlist

**Requirement**: 产品 RPC 通道八族 + 事件单向推送族：`forge:projects/*`、`forge:knowledge/*`（仅浏览面）、`forge:fs/*`（listDir 只读）、`forge:tasks/*`、`forge:features/*`、`forge:settings/*`（get/set 单门）、`forge:docs/*`（read/openExternal——后者 main 侧执行）+ `forge:events/*` 单向推送族（写后事件通知）；通道名常量归 contracts（`@dsh-forge/lib-api/channels` 唯一源），allowlist 唯一源校验、未知通道拒绝；调用面 = 插件 client 经 typert-transport 单通路访问插件 host 服务（进程间 transport 承载，无独立 IPC 边）；`search`/`readAbstract` 与 add/submit/createProposal/registerFeature/upsertFeatureDoc 走 agent 面插件 tool 不经 web RPC（双门分工；transitionProposal 为 agent tool 专属动词——RPC 双面随 M2-α proposals 通道退役；claim 已并入 dispatchTask——tool 专属）；dsh 自有面经 `__DSH_TRANSPORT__` carrier（carrier 归官方连接层，产品通道不走 carrier；M3 起 agentPreset.select 同载体）。

## 服务注入缝

### TECH-rpc-004: 服务 provide/inject 缝

**Requirement**: core 以 `ctx.reflect.provide` 注册七服务（`forgeProjects`/`forgeKnowledge`/`forgeTasks`/`forgeFeatures`/`forgeProposals`/`forgeDocs`/`forgeSettings`——tasksHome/settingsFile 缺席时对应域降级缺席；cordis 4.0.4 无 '?' 可选 inject，可选消费不走 inject 声明）；插件族对 core 面依赖 = 服务接口类型唯一（knowledge 插件 `inject: ['tools','systemPrompt','connection','workspaceRegistry']`；task-loop 插件 `inject: ['webServer','forge.projects','tools','experts']`；spec 插件 `inject: ['tools','systemPrompt','workspaceRegistry','forge.projects']`——faces.ts 结构化最小面），声明服务齐备才加载、零实现级 import（可独立发版前提）。现役宿主形态 = 插件装进官方 dsh（plugin-manager 安装通道），插件 client 经 typert-transport 单通路访问 host 服务，零自建宿主 boot 面；agent 工具派发与 worker spawn 通道在插件 host 进程内承载。

### TECH-rpc-005: 按域服务划分（MVC 落位）

**Requirement**: Model = core 按域服务（域内聚、读写一体、API 独立于前端保持稳定）；Controller = 两个薄面（RPC 通道族 = 人类面，tool 面 = agent 面，只做参数映射与路由）；View = 插件 client UI（`plugins/*/ui`，经官方 dsh 壳渲染）；跨域聚合由前端组合多域读完成，不设按视图命名的聚合服务（forgeOverview 方案否决——用户裁决 2026-10-06）。

## 事件推送

### TECH-rpc-007: 写推送事件链

**Requirement**: 四域一切写动词闭包尾部 emitTasksChanged(projectId)（同通道同载荷 {projectId}——概览三子 tab 统一刷新）；写后事件经容器事件推送通道送达客户端订阅面（typert-transport 承载，缺席静默降级——交互重取兜底），订阅侧重取合并窗口 50ms；「即时」判据 = 写入返回后单次重取即见新值 + 事件延迟 ≤500ms；桥事件信封（BridgeEventMessage）为产品自有协议扩展，零上游改动。

## 面路由

### TECH-rpc-008: tool 面 cwd 路由与 actor 通道推断

**Requirement**: tool 执行点 exec.agent.session.header.cwd → normalizeFsPath 匹配中央 projects.ws_path → projectId（无匹配 = ERR_WORKSPACE_NOT_REGISTERED）；UI RPC 侧显式带 projectId；actor 由通道推断（tool = 'plugin-tool'；RPC = 'ui'），输入面不收；cwd→projectId 数据缝 = 复用 knowledge bindingsFile 机制——插件对 core 零实现级 import。

## 设置单门

### TECH-rpc-009: forgeSettings 服务单门

**Requirement**: worker 默认 LLM 设置存储 = `{userData}/forge-settings.json`；core 供 `forgeSettings` 服务单点读写（get/set 单门）；派发时实时读（改完即生效无重启）；settingsFile 缺席 = 服务降级缺席；reasoning → agentOptions.effort 直映射。

## tool 面 schema 两条（宿主引擎子集校验器）

### TECH-rpc-010: additionalProperties 布尔形限制

**Requirement**: 插件工具面 schema（parameters 与 output.schema 全节点深走）additionalProperties 只许布尔形或缺席——宿主引擎拒对象形，违例 = 插件注册即拒、会话全炸；Record 形字段改闭集显式 properties + `additionalProperties: false`。plugin.test.ts 宿主子集 walker 钉住（4a699518）。

### TECH-rpc-011: oneOf ≥2 元素——单成功支禁嵌 oneOf

**Requirement**: 任何 oneOf 必须是 ≥2 个 schema 的数组——拒单元素 oneOf（违例同样注册即拒、会话全炸）；单一成功 DTO 的工具成功 schema 直传 `withFailureVariant`，勿内嵌 oneOf——内嵌仅在成功支本身 ≥2 变体时合法。walker 已含基数规则（19f36dda）。

> 注：旧文 `packages/contracts` / `packages/core` 落点已随 packages/ 退役改指 `lib/api` / `lib/db`；IPC/preload 通道与 child 形态宿主描述已按现役进程形态重述（插件 client 经 typert-transport 单通路访问 host 服务，进程形态现役重述 2026-12-07）。
