---
title: 任务域数据与契约约定
summary: |-
  >-
    task-loop 自持 task-loop.db 六表 v2 终态的任务域契约：身份双轨（uuid + slug/local_id，容器 slug 化、project_key 前导列）；transitionTargets 单一纯函数三面（边表经 lib-status-machine 声明）；dispatchPrompt 构成契约（四段序、四枚封闭标签、digest 不入库）；dispatchTask 复合派发动词（挂起态/单活门控/halted 与 wait-timeout 终局）；worker 供给 = 专家白名单并集 + 全局拒绝集；交付档位 tiers 六值封闭集（lib/api/delivery-tiers）；ac-match 结算对齐投影与 review_task_ac 复核闭环。
keywords:
  - task
  - identity
  - dispatchPrompt
  - worker-matrix
  - schema
id: task-domain-conventions
status: unconfirmed
version_ts: '2026-12-06T09:44:17.548Z'
updated: '2026-12-06T09:44:17.548Z'
type: conventions
supersedes: '2026-11-05T14:45:04.590Z'
---
# 任务域数据与契约约定

> 任务域（task-loop 自持 task-loop.db + `plugins/task-loop` 面）的技术契约：身份双轨、状态转移纯函数、dispatchPrompt 构成、SQL 列名与存储纪律。六表实体与 DDL 正本 = `.forge/docs/proposals/plugin-task-loop/entities.md`。正本 = docs/conventions/task-domain.md。

## 身份与键

### TECH-task-001: 任务身份双轨

**Requirement**: tasks.id（uuid 代理主键）= FK / 前端 / RPC 引用锚，恒稳定（slug 改名零级联）；slug + local_id（UNIQUE 复合自然键）= agent 识别面；agent 面 tool 输入 = slug + local_id 两显式参；UI/RPC 面 = taskId；TaskSnapshot / TaskCard 恒含 {taskId, slug, localId}；slug 列 ≡ 容器 slug（task-loop 终态：容器语义 slug 化——source_kind/source_id 容器双列退役，任务容器 = slug 本身的通用执行容器，多态引用零 DB FK、引用完整性 = 服务不变量；行级归属键 project_key 为容器维度前导列）。

## 状态转移面

### TECH-task-002: transitionTargets 纯函数所见即所得

**Requirement**: transitionTargets(current, face) 单一纯函数三面——human = 八态 − 当前态（TaskStatus 八值 = 七值 + interrupted）；agent = 转移矩阵推导（claim/submit/reconcile 等动词与钩子拥有的边）；tool = transition_task 人工纠偏边矩阵（按 task-tools-transition spec 状态机图收窄，刻意不含 completed/in_progress 目标）。agent/tool 两面边表经 `@dsh-forge/lib-status-machine` defineStateMachine 声明（悬空 target 构建期 fail-fast）；human 面现算不入机器。库只回答合法性，域错误（ERR_INVALID_TRANSITION + data.allowed）与 reason 必带仍由任务域动词承担。UI 菜单与服务端同一纯函数，零漂移。

## 派发简报

### TECH-task-003: dispatchPrompt 构成契约

**Requirement**: 组成序 = 人格段（task-executor，无标签）→ `<constraints>` → `<task-context>` → `<type-policy>`；XML 标签集封闭于四枚（`<forge-pipeline>` 系统提示段 + 三块级标签），新增 = 契约面变更（G1 pin 锚定）；`<task-context>` = 键值行不加键级标签（容器即 slug——SOURCE 行退役；`<goal>` 包裹撤除）；digest = sha-256(全文) 前 12 hex；dispatchPrompt = executor 唯一差异化通道；不入库，record 只存 digest（全文本体 = dsh 子会话日志）。

## 存储纪律

### TECH-task-004: SQL 列名与存储纪律

**Requirement**: 列名保留字清剿；rel_path 统一正斜杠、悬空容忍；实际改动文件记录 = 结算 `evidence_json.files` 结构化键（files_created/files_modified 入参聚合）；全表 updated_at（基建表豁免）；库 schema 独立版本线（FORGE_DB_SCHEMA_VERSION）+ schema.sql ↔ MIGRATIONS 逐条 pin。

## 派发动词与 worker 供给

### TECH-task-005: dispatchTask 复合派发动词

**Requirement**: dispatcher 每轮调用 `dispatchTask(slug 必填——容器 = slug 本身)` 启动/续接/并入该容器的宿主派发循环；循环内 claim → 收窄组装 → in-process driver spawn → 结算随工具调用内联返回；会话级单活门控；升级点进入 awaiting-verdict 挂起态（载荷留存 registry、非终态），处置回流后幂等 re-entry 续跑（resume 显式）；终局收口两径：spawn 连败 ×3 → halted 终态、等待超时 → wait-timeout settlement；停止入口 = `stopTaskLoop` 工具 + `/stop-dag-tasks` 指令；dispatchPrompt 零进模型上下文、不入库只存 digest；池快照 {pending, inProgress, blocked, unmetPending} 附载；claimTask tool 退役（core API 保留，由派发循环/桥/回放消费）。

### TECH-task-006: worker 供给收窄（专家白名单并集 + 全局拒绝 + 默认 LLM）

**Requirement**: toolFilter 携带者 = 派发循环 in-process spawn；worker 工具白名单按被指派专家收窄（类型 → 族收窄矩阵已退役）：expert 档 = 专家档案 `tools` ∪ 管线必备集（submit_task、todo_write，加 project bugs 服务在场现查并入的 record_bug/resolve_bug/get_bug/list_bugs——缺席剔除 + warn 留痕），再与宿主已注册工具名求交；generic 档（专家键/档案/experts 服务缺席，均 emit 诊断）= 管线必备集 ∪ 执行基础集；deny = 全局拒绝集 + forge 闭环名单（全局拒绝集 = 上游组合实面实名十员 ask_user_question / delegation 五员 / goal 三件套 / present——族代称入表会因 driver restrict() 未知名 loud 校验拆一切 spawn）；派发人格段 = 专家档案人设 + 程序段，测试分层纪律在 task-loop 插件 forge:test-discipline 段；agentOptions = 专家档案 provider+model 成对路由优先，未配置回退父会话继承。

## 任务库 schema（task-loop 终态）

### TECH-task-007: task-loop.db 六表 v2 终态

**Requirement**: task-loop 自持 task-loop.db，六表终态（task_tasks / task_settlements / task_checkpoints / task_edges / task_session_links / task_records）——容器语义 slug 化（project_key 前导列）；代理键统一纯 UUID（零 AUTOINCREMENT，排序锚 = created_at + seq）；task_tasks 自带 ac_json（零 goal 概念）+ fix_of_task_id + tiers（交付档位 JSON 数组）+ scope_json/context_json；v2 迁移删除 estimated_time/breaking/coverage_threshold 三列；结算单源 = task_settlements（append-only 双触发器；ac_results_json 单列 + evidence_json 两形证据载荷——submitTask 入参终态 = ac_results 单数组）；BLOCKERS 权威来源 = 最新 blocked 结算行 evidence_json.reason；schema.sql ↔ MIGRATIONS 逐条 pin（版本上限 2）。

### TECH-task-008: agent 工具面任务 CRUD 入参终态

**Requirement**: 建卡单入口 add_tasks（slug + tasks[]，1..n 单事务全过才落库）；入参退役字段零回流；依赖声明两形（add_tasks 整体 string[]、update_task 增量 {add, remove}）；查询收口（query_task 留 slug/local_id，list_tasks 留 slug/search/status）；交付档位 tiers 建卡/改卡必填非空——档位词表正本 = `lib/api/src/delivery-tiers.ts`（`DELIVERY_TIERS` 六值封闭集：ui / public-api / internal-api / function / chore / docs）；存量旧值经 `legacyTierToDeliveryTier` 换算不迁移库；写入侧 `normalizeTiers` 同口径保序去重。

## AC 结算投影与复核

### TECH-task-009: AC 结算对齐投影与漂移告警（ac-match 单源）

**Requirement**: 结算项 → 任务定义判据（ac_json）的对齐 = ac-match.ts 单源纯函数；规则按序：①归一化（trim + 全半角折叠）后相等；②互为前缀且短边 ≥ 长边归一化长度的 60%（并列取结算项下标相同者）；③归一化后为空不可对齐；④互为前缀禁用（存在真前缀对则任务整体只走相等对齐）。聚合 OR 语义；非相等前缀对齐发 info 诊断；`ac-criteria-drift` 告警 = 存在不可对齐项才 warn、不拒写。任务查询读面与 spec 投影共用同一函数。

### TECH-task-010: 主会话复核动词 review_task_ac 与修复闭环

**Requirement**: `review_task_ac` 仅主会话可用（worker 面不注入 + execute 面 workerSourceTasks 在册即拒双保险）；每条结论 criterion/met/evidence 必填；判据校验 = 归一化后等于该任务定义判据之一或任一历史结算项；sources 覆盖闸 = 并集须覆盖最新结算全部不可对齐项。落库 = appendSettlement 追加（`evidence_json.source = "review"`，commit_hash 空）；指标排除 review 来源行。修复闭环：复核任一未达成 → fix 链派生修复卡（type=coding-fix）并阻塞源任务 → 修复完成恢复重派。派生失败 fail-soft（diag warn 留痕）。

### TECH-task-011: 循环收口「AC 对账」节与评审材料面

**Requirement**: 循环结束 finished-all 分支收口评审指示恒附「AC 对账」节（任务号｜结算原文｜任务定义原文，ac-match 单源判定）与「评审材料面」节（renderRetroMaterials 产物逐行复用）；其余结束分支不附两节。

> 注：旧文 `packages/core/src/forge/tasks` / `packages/contracts/src/worker-matrix.ts` / `packages/plugin-forge` 落点已随 packages/ 退役改指 `plugins/task-loop` / `lib/api`；每工作区 forge.db 形态被 task-loop 自持 task-loop.db 取代。
