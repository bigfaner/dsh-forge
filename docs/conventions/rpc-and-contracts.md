---
title: "RPC 与契约面约定"
domains: [rpc, contracts, channel, sqlite, service-injection, event, settings]
---

# RPC 与契约面约定

> 数据访问单门（SQLite 单句柄单写路径）、共享类型唯一源、IPC 通道族与 allowlist、Cordis 服务注入缝。

## 数据访问

### TECH-rpc-001: SQLite 句柄落点与单写路径

**Requirement**: SQLite 引擎 = Node 内置 `node:sqlite`（DatabaseSync，零原生模块依赖——1.40 自 better-sqlite3 迁移退役，better-sqlite3 形状兼容适配层在 `lib/db/src/sqlite.ts`），句柄唯一落点 = `@dsh-forge/lib-db`（`openDatabase` 单创建口，无域语义——中央 state.db 单句柄；M2 起每工作区 forge.db 多句柄经 `forge/workspace` store 惰性持有，openDatabase 参数化传入工作区迁移序列，独立版本线）；SQLite 写只经 core 服务（UI 与 plugin 同门，单一写入路径——M2 扩展为「每工作区库写只经 core 服务」）；打开时设 `journal_mode = WAL` + `foreign_keys = ON`；schema 经 `schema_meta` 前向迁移（单事务原子应用 DDL + 版本行，任一步失败整体回滚；旧应用打开新 schema 拒绝）；SQL 一律 prepared statements。
**Source**: feature/dsh-forge-p1-mvp TECH-005（tech-design §Architecture）+ feature/dsh-forge-m2-pipeline（tech-design §forge/workspace 子模块，drift 修订：单句柄 → 中央单句柄 + 每工作区惰性多句柄）

### TECH-rpc-006: 每工作区库惰性首开 + 失败隔离

**Requirement**: 每库每进程首次触达 ensureOpen（open + migrate + 开库结构健全性检查 = 版本门 + `PRAGMA foreign_key_check` + 表在场——恒轻量，不开库全库派生复检）；失败 → 该工作区标不可用（ERR_WORKSPACE_DB_UNAVAILABLE + 工作区 app_key_logs scope=tasks + 概览错误态），应用与其余库照常；存量库缺席 = 补建 + 发现面扫描（与注册径同构）；三层校验职责 = 写事务内增量断言（承重）· validateFeatureTasks 单 feature 子图 · 开库结构健全性。
**Source**: feature/dsh-forge-m2-pipeline TECH-002（tech-design §Overview 关键机制 2·§Interface 1·§交互二）

## 契约唯一源

### TECH-rpc-002: 共享类型唯一源（contracts）

**Requirement**: 跨工件类型与常量全部定义于 `@dsh-forge/lib-api`（按域子路径；旧同名壳包已退役）——RPC DTO、frontmatter 契约常量、错误码、IPC 通道名；两侧各自引包（防 schema 漂移）。定位铁律：纯类型与纯常量，零逻辑零依赖（「描述业务形状但不实现业务」）。
**Source**: feature/dsh-forge-p1-mvp TECH-006（tech-design §包间协作规则第 4 条 / lib/api/src/*.ts）

### TECH-rpc-003: IPC 通道族与 allowlist

**Requirement**: 产品 RPC 通道八族 + 事件单向推送：`forge:projects/*`（register/list/get/update/reconcile + M2 扩 deriveTaskStoreDir）、`forge:knowledge/*`（browse/listEntries/entryDetail/heat/sessionRecall——仅浏览面）、`forge:fs/*`（listDir——文件浏览器只读目录列举）、`forge:tasks/*`（transition/query/validateFeatureTasks/list/stats/graph/detail/sessionLinks——人类面 + 读面）、`forge:features/*`（register/transition/upsertDoc/list/listDocs——M3 扩 listDocs 分层文档读面）、`forge:settings/*`（M3 新族：get/set——forgeSettings 服务单门）、`forge:docs/*`（read/openExternal——后者 main 侧执行）+ `forge:events/*` 单向推送族（写后事件通知）；通道名常量归 contracts（`@dsh-forge/lib-api/channels` 唯一源）；调用面 = 插件 client 经 typert-transport 单通路访问插件 host 服务（进程间 transport 承载，无独立 IPC 边）；`search` / `readAbstract` 与 add/submit/createProposal/registerFeature/upsertFeatureDoc 走 agent 面插件 tool 不经 web RPC（双门分工；transitionProposal 为 agent tool 专属动词——RPC 双面随 M2-α proposals 通道退役；claim 已并入 dispatchTask——tool 专属）；dsh 自有面经 `__DSH_TRANSPORT__` carrier（M3 起 agentPreset.select 同载体）。
**Source**: feature/dsh-forge-p1-mvp TECH-007（tech-design §Interface 4 / lib/api/src/channels.ts）+ feature/dsh-forge-m2-pipeline（tech-design §Interface 7，drift 修订：三族 → 七族 + 事件）+ feature/dsh-forge-m3-bootstrap-presets（tech-design §Interface 4，drift 修订：七族 → 八族 + proposals/settings 扩族）

## 服务注入缝

### TECH-rpc-004: 服务 provide/inject 缝与 child 形态宿主

**Requirement**: core 以 `ctx.reflect.provide` 注册七服务（P1 双服务 `forgeProjects` / `forgeKnowledge` + M2 四域 `forgeTasks` / `forgeFeatures` / `forgeProposals` / `forgeDocs`——tasksHome 缺席时四域整体降级缺席，P1 行为零变化；M3 增 `forgeSettings`——settingsFile 缺席 = 降级缺席，六服务形制不动，且 cordis 4.0.4 无 '?' 可选 inject、可选消费不走 inject 声明）；插件 `inject` 名单只含官方服务（plugin-interaction-contract 三条硬规则之一——跨插件服务键不入名单，消费点现查）。现役各插件 host 声明：knowledge `inject: ['tools', 'systemPrompt', 'workspaceRegistry']`（数据通路 = Typert 命名空间 `forgeKnowledge`）；task-loop `inject: ['webServer', 'tools', 'systemPrompt', 'sessionProjections']`（forge.projects 与 experts 为跨插件服务键、已退出名单——forge.projects 经 `forge/project-ports-query` 查询事件现取，experts 档案经 `forge/expert-profile-query` 与 `forge/expert-list-query` 现取）；spec `inject: ['tools', 'systemPrompt', 'workspaceRegistry', 'sessionProjections', 'agents']`（forge.projects 已退出名单，identity 正源经 `forge/project-ports-query` 查询事件现取）；expert-squad `inject: ['connection', 'subagents', 'skills', 'agentPresets', 'systemPrompt']`；project `inject: ['workspaceRegistry', 'tools', 'systemPrompt']`；forge 捆绑壳无常量声明。ui 入口声明：forge `inject: []`；project `inject: ['slots', 'sidebarRightTabs', 'sidebarRight', 'workspaces', 'sessions', 'remote', 'locale', 'uiConversation']`（Typert namespace 边在 apply 期 ctx.inject 子 fiber 声明，不进主插件声明——声明自身 apply 产物 = 自锁死锁）；task-loop `inject: ['slots', 'remote', 'uiConversation', 'locale']`；spec `inject: ['slots', 'remote', 'remote.commands']`；expert-squad `inject: ['slots', 'configForms']`；knowledge `inject: ['slots', 'locale', 'remote']`（Typert namespace 边同 project——apply 期 ctx.inject 子 fiber 声明）。声明服务齐备才加载、零实现级 import（可独立发版前提）。现役宿主形态 = 插件装进官方 dsh（plugin-manager 安装通道），插件 client 经 typert-transport 单通路访问 host 服务，零自建宿主 boot 面；agent 工具派发与 worker spawn 通道在插件 host 进程内承载。
**Source**: feature/dsh-forge-p1-mvp TECH-008（tech-design §Overview 两条关键缝）+ feature/dsh-forge-m2-pipeline（tech-design §Interface 1-4·§提示词与技能资产，drift 修订：双服务 → 六服务 + 插件族）+ feature/dsh-forge-m3-bootstrap-presets（tech-design §Layer Placement·§组件图，drift 修订：六服务 → 七服务 + 两包 inject 面；进程形态现役重述 2026-12-07）

### TECH-rpc-005: 按域服务划分（MVC 落位）

**Requirement**: Model = core 按域服务（域内聚、读写一体、API 独立于前端保持稳定）；Controller = 两个薄面（RPC 通道族 = 人类面，tool 面 = agent 面，只做参数映射与路由）；View = 插件 client UI（`plugins/*/ui`，经官方 dsh 壳渲染）；跨域聚合（如 ov-head）由前端组合多域读完成，不设按视图命名的聚合服务（forgeOverview 方案否决——用户裁决 2026-10-06）。
**Source**: feature/dsh-forge-m2-pipeline TECH-001（tech-design §Overview MVC 落位·§Interfaces·§关键技术决策）

## 事件推送

### TECH-rpc-007: 写推送事件链

**Requirement**: 四域一切写动词（tasks 全动词 + registerFeature/transitionFeature/upsertFeatureDoc + createProposal/transitionProposal/setProposalMode——M3 扩 proposals 域 mode 正门）闭包尾部 emitTasksChanged(projectId)（同通道同载荷 {projectId}——概览三子 tab 统一刷新）；写后事件经容器事件推送通道送达客户端订阅面（typert-transport 承载，缺席静默降级——交互重取兜底），订阅侧重取合并窗口 50ms；「即时」判据 = 写入返回后单次重取即见新值 + 事件延迟 ≤500ms；桥事件信封（BridgeEventMessage）为产品自有协议扩展，零上游改动。
**Source**: feature/dsh-forge-m2-pipeline TECH-003（tech-design §Overview 关键机制 1·§Interface 6·§交互二）+ feature/dsh-forge-m3-bootstrap-presets（tech-design §Interface 1 写后事件覆盖面，drift 修订：+setProposalMode）

## 面路由

### TECH-rpc-008: tool 面 cwd 路由与 actor 通道推断

**Requirement**: tool 执行点 exec.agent.session.header.cwd → normalizeFsPath 匹配中央 projects.ws_path → projectId（无匹配 = ERR_WORKSPACE_NOT_REGISTERED）；UI RPC 侧显式带 projectId；actor 由通道推断（tool = 'plugin-tool' + exec ctx sessionId；RPC = 'ui'），输入面不收；cwd→projectId 数据缝 = 复用 knowledge bindingsFile 机制（host 维护 {wsPath, projectId} JSON，boot overlay 注入插件行 config，注册后增量刷新）——插件对 core 零实现级 import。
**Source**: feature/dsh-forge-m2-pipeline TECH-004（tech-design §Overview 关键机制 3·§Interface 8·§交互四）

## 设置单门（M3 起）

### TECH-rpc-009: forgeSettings 服务单门

**Requirement**: worker 默认 LLM 设置存储 = `{userData}/forge-settings.json`（路径经 boot overlay 注 core 行 config——bindingsFile 同型先例）；core 新供 `forgeSettings` 服务单点读写（get/set 单门——UI 设置分区经 RPC 与 dispatchTask 服务注入同门消费）；派发时实时读（改完即生效无重启）；settingsFile 缺席 = 服务降级缺席（六服务形制不动）；reasoning → agentOptions.effort 直映射；cordis 4.0.4 无 '?' 可选 inject——可选消费不走 inject 声明（缺席不阻载）。
**Source**: feature/dsh-forge-m3-bootstrap-presets TECH-007（tech-design §Interface 1·图 11·§关键技术决策）

### TECH-rpc-010: tool 面 schema additionalProperties 布尔形限制
**Requirement**: 插件工具面 schema（parameters 与 output.schema 全节点深走）additionalProperties 只许布尔形或缺席——宿主引擎子集校验器拒对象形（`{ type: ... }`），违例 = 插件注册即拒、新建会话（agent-preset/invalid）与 resume（gateway/internal）全炸；Record 形字段改闭集显式 properties（单源常量派生，如 TASK_STATUSES）+ `additionalProperties: false`。plugin.test.ts 宿主子集 walker 测试钉住（4a699518）。
**Scope**: [CROSS]
**Source**: /learn entry 2026-10-14

### TECH-rpc-011: tool 面 schema oneOf ≥2 元素——单成功支禁嵌 oneOf
**Requirement**: 插件工具面 schema（parameters 与 output.schema 全节点深走，含嵌套）任何 oneOf 必须是 ≥2 个 schema 的数组——宿主引擎子集校验器拒单元素 oneOf（报 `schema.oneOf[N].oneOf must be an array of at least two schemas`），违例同样 = 插件注册即拒、会话全炸；单一成功 DTO 的工具（如 stopTaskLoop 仅 'stopped' 支）成功 schema 直传 `withFailureVariant`（与 updateTask 等同形），勿沿用 dispatchTask 多分支的 `oneOf:[…]` 内嵌形制——内嵌仅在成功支本身 ≥2 变体时合法。plugin.test.ts 宿主子集 walker 已含 oneOf 基数规则（19f36dda）。
**Scope**: [CROSS]
**Source**: /learn entry 2026-10-18
