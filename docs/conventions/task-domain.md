---
title: "任务域数据与契约约定"
domains: [task, identity, transition-targets, dispatch-prompt, worker-matrix, schema, column-naming]
---

# 任务域数据与契约约定

> 任务域（task-loop 自持 task-loop.db + `plugins/task-loop` 面）的技术契约：身份双轨、状态转移纯函数、dispatchPrompt 构成、SQL 列名与存储纪律。六表实体与 DDL 正本 = `.forge/docs/proposals/plugin-task-loop/entities.md`。

## 身份与键

### TECH-task-001: 任务身份双轨

**Requirement**: tasks.id（uuid 代理主键）= FK / 前端 / RPC 引用锚，恒稳定（slug 改名零级联）；slug + local_id（UNIQUE 复合自然键）= agent 识别面（'slug/localId' 呈现；UNIQUE(slug, local_id) 查捞）；agent 面 tool 输入 = slug + local_id 两显式参（免拼接歧义），服务内解析后走 id 路径；UI/RPC 面 = taskId；TaskSnapshot / TaskCard 恒含 {taskId, slug, localId}（前端以 taskId 为 key、slug/localId 为显示）；slug 列 ≡ 容器 slug（task-loop 终态：容器语义 slug 化——source_kind/source_id 容器双列退役，任务容器 = slug 本身的通用执行容器，多态引用零 DB FK、引用完整性 = 服务不变量；行级归属键 project_key 为容器维度前导列，见 TECH-task-007 与 entities.md）。
**Source**: feature/dsh-forge-m2-pipeline TECH-005（tech-design §Interface 1·§关键技术决策·§Cross-Layer Data Map）

## 状态转移面

### TECH-task-002: transitionTargets 纯函数所见即所得

**Requirement**: 任务状态机三面共用 TaskStatus 八态、各有一张边表（`plugins/task-loop/host/domain/tasks/state-machine.ts` 单源）：
- **agent 面 = 全部由程序执行的状态写入**（动词、钩子、循环动作）。边表经 `@dsh-forge/lib-status-machine` defineStateMachine 声明，边元数据类型经类型参数 `M` 扩展为 `TaskEdgeMeta`（`actions` 挂在边上；标识取入口标识——域动词取函数名、工具取工具名、钩子取动作名）。agent 面没有零出边的状态：completed / skipped / rejected 各有一条经 rejectLanding / reviewTaskAc 转 interrupted 的出边，终态判定由 `TERMINAL_TASK_STATUSES` 等状态集常量承担，不依赖矩阵。
- **登记分两类**。校验性登记八个写入点（claimTask、submitTask、reconcileInterrupted、unblockTask、releaseClaimedTask、reviseAndRequeue、auto-block、auto-restore）：写入前经 `assertActionAllowed(current, to, action)` 按「动作 + 目标」双键校验——边存在且 `actions` 含该动作才放行，每条边只对声明了它的动作生效（并入新边不放宽任何写入点的来源态）；auto-block 对已 blocked 的源任务状态不变，不校验。标注性登记六处（driver.pause、onRecurrenceEscalation、restorePausedCards、interruptedize、rejectLanding、reviewTaskAc）：经 transitionTask 按 human 面校验目标，只描述写入事实，不参与双键。
- **tool 面** = transition_task 人工纠偏边矩阵（按 task-tools-transition spec 状态机图收窄，刻意不含 completed / in_progress 目标；in_progress 仅 suspended / interrupted，由工具交给循环面执行），每条边动作恒 transition_task。
- **human 面** = 八态 − 当前态，现算不入机器，不声明动作。
- **读面**：`transitionTargets(current, face)` 目标集——taskDetail.allowedTransitions 取 human 面，与服务端 transitionTask 先验同一纯函数，零漂移；`operationsFor(status)` = agent、tool 两面出边动作并集（去重；人工可达目标不并入）；`actionTargets` / `edgeActions`。
- **域错误不变**：ERR_INVALID_TRANSITION（InvalidTransitionError；双键被拒时带 `action`，`data.allowed` = 携带该动作的边的目标集），reason 必带仍由动词承担。
- **测试锚**：`tests/domain-tasks/state-machine-actions.test.ts`（逐边钉 ADR 逐边表、双键拒绝面、operationsFor、登记完整性）；`transition-face.test.ts` 钉 tool 面与 agent 面目标集。
**Source**: feature/dsh-forge-m2-pipeline TECH-006（tech-design §Interface 10·§关键技术决策）；S3 增补（proposal run-tasks-host-command——矩阵 +in_progress→interrupted / interrupted→in_progress 两边）；spec task-tools-transition（tool 面矩阵）；ADR `.forge/adr/2026-12-06-task-status-edge-metadata-agent-matrix.md`（登记全部程序写入与双键校验）

## 派发简报

### TECH-task-003: dispatchPrompt 构成契约

**Requirement**: 组成序 = 人格段（task-executor，无标签）→ `<constraints>` → `<task-context>` → `<type-policy>`；XML 标签集封闭于四枚（`<forge-pipeline>` 系统提示段 + 三块级标签），新增 = 契约面变更（G1 pin 锚定）；`<task-context>` = 键值行不加键级标签（容器即 slug——SOURCE 行退役；`<goal>` 包裹撤除）；digest = sha-256(全文，含人格段与标签) 前 12 hex；dispatchPrompt = executor 唯一差异化通道（无 per-spawn 系统提示注入）；dispatchPrompt 不入库，record 只存 digest（全文本体 = dsh 子会话日志；三层存放追溯闭环见 conventions/event-logging.md TECH-event-001）。
**Source**: feature/dsh-forge-m2-pipeline TECH-007（tech-design §Interface 9·§关键技术决策）；task-loop 终态改写（容器 slug 化——SOURCE 行/`<goal>` 包裹退役 / plugins/task-loop/host/domain/tasks/prompt/compose.ts）

## 存储纪律

### TECH-task-004: SQL 列名与存储纪律

**Requirement**: 列名保留字清剿（task_key / task_type / task_status / task_desc / feature_status / proposal_status 等跨方言保留字列名禁用）；rel_path 统一正斜杠、悬空容忍（dangling 态）；实际改动文件记录 = 结算 `evidence_json.files` 结构化键（files_created/files_modified 入参聚合，非自由文本）；全表 updated_at（基建表豁免）；库 schema 独立版本线（FORGE_DB_SCHEMA_VERSION）+ schema.sql ↔ MIGRATIONS 逐条 pin。
**Source**: feature/dsh-forge-m2-pipeline TECH-008（tech-design §Data Models·§关键技术决策·§Cross-Layer Data Map）

## 派发动词与 worker 供给（M3 起）

### TECH-task-005: dispatchTask 复合派发动词

**Requirement**: dispatcher 每轮调用 `dispatchTask(slug 必填——schema 强制，缺失即拒绝，无池级盲选形态；容器 = slug 本身)` 启动/续接/并入该容器的宿主派发循环（与 `/run-dag-tasks` 指令同源同一循环核心——run-tasks 会话技能已退役）；循环内 claim（core API）→ 收窄组装 → in-process driver spawn → 结算随工具调用内联返回；会话级单活门控（同会话已有活循环即拒绝）；升级点（blocked 裁决/死锁/处置超限）进入 awaiting-verdict 挂起态（载荷留存 registry、不落 task_status、非终态），处置回流后幂等 re-entry 续跑（resume 显式）；终局收口两径：spawn 连败 ×3 → halted 终态（guard 按 LoopInstanceId 粘住，不挂起）、等待超时 → wait-timeout settlement 终局返回（registry 留存返回，非挂起态）；停止入口 = `stopTaskLoop` 工具 + `/stop-dag-tasks` 指令（运行中仅 owner 可停、挂起态任意会话可停）；dispatchPrompt 零进模型上下文（完整性 + token 双赢）；dispatchPrompt 不入库，record 只存 digest（全文本体 = dsh 子会话日志；三层存放追溯闭环见 conventions/event-logging.md TECH-event-001）；池快照 {pending, inProgress, blocked, unmetPending} 附载每次返回；claimTask tool 退役（core API 保留，由派发循环/桥/回放消费）。
**Source**: feature/dsh-forge-m3-bootstrap-presets TECH-001（tech-design §Interface 2 / packages/plugin-forge/src/tools/dispatch-task.ts）；dispatch-loop-hardening 改写（3b——容器必填/循环语义/挂起态/单活门控/stopTaskLoop / packages/plugin-forge/src/loop）；task-loop 终态改写（slug 单参容器绑定——source_kind/source_slug 退役 / plugins/task-loop/host/tools/dispatch-task.ts）

### TECH-task-006: worker 供给收窄（专家白名单并集 + 全局拒绝 + 默认 LLM）

**Requirement**: toolFilter 携带者 = 派发循环 in-process spawn（dispatchTask 专面——模型面调用参数不可达）；worker 工具白名单按被指派专家收窄（task-loop-expert-carried-tasks——类型 → 族收窄矩阵已退役）：expert 档 = 专家档案 `tools` ∪ 管线必备集（submit_task、todo_write，加 project bugs 服务在场现查并入的 record_bug/resolve_bug/get_bug/list_bugs——缺席剔除 + warn 留痕），再与宿主已注册工具名求交，档案无 tools 时白名单只剩管线必备集；generic 档（专家键缺席/档案缺席或禁用/experts 服务缺席，均 emit 诊断）= 管线必备集 ∪ 执行基础集（read/write/edit/glob/grep/pwsh/bash）；deny = 全局拒绝集 + forge 闭环名单（全局拒绝集 = 上游组合实面实名十员 ask_user_question / delegation 族五员 subagent_fork·list_agents·send_message·interrupt_agent·workflow / goal 三件套 create_goal·get_goal·update_goal / present——族代称入表会因 driver restrict() 未知名 loud 校验拆一切 spawn，fix-1/drift #10；todo_write 已解禁；spawn provider 的 `subagent` 惰性注册刻意不入表）；工具名→族映射表保留为收窄语义族（名表逐名核对入 pin——上游组合演进 → pin 红 → 随迁；core/plugin/web 禁重复定义）；派发人格段 = 被指派专家档案人设 + 程序段（恒定核心纪律 + 复杂度保底门），不含类型策略段——Coding/Testing 纪律在专家档案人设内、测试分层纪律在 task-loop 插件的 forge:test-discipline 段（主/子同一文本）；skill 面 = 组合继承目录（catalog 行级常驻、内容按需加载——无任务类型差异化加载；测试链纪律由 `test-run` 任务挂接的 `experts/test-runner.md` 档案承载）；agentOptions = 专家档案 provider+model 成对路由优先，未配置回退父会话继承（见 rpc-and-contracts.md TECH-rpc-009）。
**Source**: feature/dsh-forge-m3-bootstrap-presets TECH-002（tech-design §Interface 2·图 4 / lib/api/src/worker-matrix.ts）；dispatch-loop-hardening 改写（改进 5 addTask 身份分流 / 全局拒绝集十员——worker-lean-execution S5 迁移）；task-loop-expert-carried-tasks 改写（类型 → 族映射与族矩阵退役——专家档案 tools ∪ 管线必备集并集公式，lib/api/src/worker-matrix.ts / plugins/task-loop/host/dispatch-core/assemble.ts）

## 任务库 schema（task-loop 终态）

### TECH-task-007: task-loop.db 六表 v2 终态

**Requirement**: task-loop 自持 task-loop.db，新线 v1 DDL 单事务落地六表终态（task_tasks / task_settlements / task_checkpoints / task_edges / task_session_links / task_records）——容器语义 slug 化：行级归属键 project_key（cwd 纯函数派生）为持容器键表的前导列，附属表经 task_id FK 传导归属；代理键统一纯 UUID（六表零 AUTOINCREMENT，排序/单调性锚 = created_at + seq）；task_tasks 自带验收判据 ac_json（task 唯一承接面，零 goal 概念——goalId 族退役）+ fix_of_task_id（fix 判别单源）+ tiers（交付档位声明 JSON 数组，可空 = 本 spec 落地前存量卡）+ scope_json/context_json；v2 迁移删除 estimated_time/breaking/coverage_threshold 三列（读取面取值恒定：TaskCard/TaskSnapshot/TaskDetail 的 estimatedTime 与 coverage 键缺席、breaking 恒 false；AddTaskInput/UpdateTaskInput 对应声明保留、入参值不落库）；结算单源 = task_settlements（append-only 双触发器；ac_results_json 单列核销快照 + evidence_json 两形证据载荷——submitTask 入参终态 = ac_results 单数组，facets 入参退役——强制域判定读 task_tasks.tiers 列，旧 ac_criteria/ac_met/ac_evidence 三平行数组与 runtime_surface/runtime_face 均退役）；task_records = 动词流水（note/payload_json，submit 载荷对 settlements 封闭）；BLOCKERS 权威来源 = 最新 blocked 结算行 evidence_json.reason；schema.sql ↔ MIGRATIONS 逐条 pin（版本上限 2）。实体与 DDL 正本 = `.forge/docs/proposals/plugin-task-loop/entities.md`。
**Source**: feature/dsh-forge-m3-bootstrap-presets TECH-003（tech-design §Data Models·差异总表）；task-loop 终态改写（plugin-task-loop 提案——六表 v1 单源 / plugins/task-loop/host/db/migrations/version-1.ts）；task-tools-card-query（v2 迁移 + facets 列 / submit_task facets 入参退役）

### TECH-task-008: agent 工具面任务 CRUD 入参终态

**Requirement**: 建卡单入口 add_tasks（slug + tasks[]，1..n 单事务全过才落库——add_task/batch_add_tasks 合并退役）；入参退役字段零回流（estimated_time/breaking/coverage_threshold/source_task_*/before 全下架，估时/破坏性标记/覆盖率期望写 `brief` 正文；block_source 仅以 fix_of.block_source 在场）；依赖声明两形——add_tasks 的 depends_on 为 string[] 整体声明、update_task 的 depends_on 为 {add, remove} 增量调整（工具层求差、域动词整体置换、存活边保留原 origin），depends_on_append 退役；查询收口——query_task 只留 slug/local_id（前置/后继/时间线/会话四节恒返回，渲染截最近 50 行附总行数提示），list_tasks 留 slug/search/status（sort 退役恒活跃优先）；交付档位 tiers 在建卡/改卡必填非空——档位词表正本 = `lib/api/src/delivery-tiers.ts`（`DELIVERY_TIERS` 六值封闭集，字段名 `tiers` 与 spec 同名，`facets` 一名退役）：`ui`（界面交互，原型走查，e2e 黑盒驱动）/ `public-api`（边界外接口，契约文档，e2e 黑盒调用偏契约测试）/ `internal-api`（边界内接口，集成测试进程内组装真实模块）/ `function`（替身可全验实现含类型声明、schema 与提示词，白盒单测）/ `chore`（行为中性工程事务，质量门与逐条判据）/ `docs`（给人读的说明，质量门与逐条判据）——含义三要素（交付物/交付做法/验证方式）以 `DELIVERY_TIER_MEANINGS` 为准；存量旧值（facets 十五值与 spec 旧四值）读取时经 `legacyTierToDeliveryTier` 换算不迁移库（历史结算行 `evidence_json` 的 `facets` 键不改写、读面原样容忍），任务卡随列改名迁移一次性换算落库，写入侧经 `normalizeTiers` 同口径保序去重；submit_task 结算侧零 facets 入参。
**Source**: spec task-tools-card-query（.forge/specs/task-tools-card-query/spec.md / plugins/task-loop/host/tools/）

## AC 结算投影与复核

### TECH-task-009: AC 结算对齐投影与漂移告警（ac-match 单源）

**Requirement**: 结算项 → 任务定义判据（task_tasks.ac_json）的对齐 = ac-match.ts 单源纯函数（`normalizeCriterion` / `alignSettledCriterion` / `hasProperPrefixPair` / `alignAcResultsToDefinition` / `aggregateAcSettlements`），规则登记 `CriterionAlignmentRule` 只作定位锚（shared/contract-constants.ts）、语义以函数实现为正本。对齐规则按序：① 归一化（trim + 全半角折叠 FF01–FF5E / U+3000）后相等 → 对齐；② 否则互为前缀且短边 ≥ 长边归一化长度的 60%（含等于）→ 对齐——多判据同时可对齐取前缀最长者，并列取下标与该结算项在 ac_results 中下标相同者；③ 归一化后为空的结算项不可对齐；④ 互为前缀禁用——判据集内存在一条是另一条真前缀的两条时，该任务整体只走相等对齐（任务级，不跨任务联动）。投影聚合 OR 语义（对齐到同一判据的结算项任一 met=true 即 met；不可对齐项不产生行）；非相等的前缀对齐发 `aligned-by-prefix` info 诊断事件（投影照常）。`ac-criteria-drift` 告警判定 = 调用同一对齐函数后存在不可对齐项才 warn——可对齐的文本差异（句末标点丢失、前缀 ≥60%）不告警；不拒写；fix 任务与判据缺席（结算或定义任一侧）跳过。任务查询读面（acProgressOf / latestSettlement.unmatchedSettled）与 spec 投影（matchAcSettlements）共用同一函数。
**Source**: spec ac-projection-alignment-and-review §2.1·§2.2（.forge/specs/ac-projection-alignment-and-review/spec.md / plugins/task-loop/host/domain/tasks/ac-match.ts / submit.ts / query.ts）

### TECH-task-010: 主会话复核动词 review_task_ac 与修复闭环

**Requirement**: `review_task_ac` 仅主会话可用（worker 面不注入 + execute 面 workerSourceTasks 在册即拒双保险；装配面入 worker deny）。每条结论 criterion/met/evidence 必填；判据校验 = 归一化后等于该任务定义判据之一或该任务任一历史结算项，否则拒收（纯任务域，零 spec 感知）；sources 覆盖闸 = 各条 sources 并集须覆盖该任务最新结算中全部不可对齐项（同一 ac-match 对齐函数判定，sources 逐条须为最新结算项原文），否则拒收。回执预演每条结论的对齐面（exact/prefix/none）与仍未对齐的定义判据。落库 = appendSettlement 追加一条结算记录（原记录保留、append-only 双触发器不变），`evidence_json.source = "review"`（EVIDENCE_SOURCE_KEY 契约常量单源），commit_hash 为空；全部达成 result=success、任一未达成 result=blocked。指标排除：review 来源行不计入一次通过率（firstPassRate）与修正波（reworkRatio 波点判定 `isReviewSourceRow` 跳过）。修复闭环：复核任一未达成 → 复用既有 fix 链 blockSource 径派生修复卡（type=coding-fix，简报带未达成判据与复核证据）并阻塞源任务 → 修复完成源任务恢复重派 → worker 新结算行成为最新行（投影以最新行为准，复核行同理）。派生失败 fail-soft（diag warn 留痕，不回滚已落复核行）。
**Source**: spec ac-projection-alignment-and-review §2.3·§2.4（plugins/task-loop/host/domain/tasks/service.ts reviewTaskAc / tools/review-task-ac.ts / dispatch-core/settle.ts / domain/checkpoints/metrics.ts）

### TECH-task-011: 循环收口「AC 对账」节与评审材料面

**Requirement**: 循环结束 finished-all 分支的收口代码评审指示恒附「AC 对账」节——任务域三列：任务号｜结算原文｜任务定义原文（取各已完成任务最新结算中不可对齐项，ac-match 对齐函数单源判定；无可对账项注明「无」）；spec AC 对照不在其列，由主会话用 query_spec 现查。同分支附「评审材料面」节 = 与复盘指示「零、事实材料」同源（renderRetroMaterials 产物逐行复用——运行目录、dispatch.jsonl、各任务目录绝对路径），注明结算信息不在其中、须读任务查询；指示明文要求主会话委派评审时把材料面与 AC 对账节写进任务简报。其余结束分支（blocked-residue / spawn-failure / wait-timeout）不附两节。
**Source**: spec ac-projection-alignment-and-review §2.2（plugins/task-loop/host/loop/injection.ts renderAcReconciliation / renderReviewMaterials / driver.ts）
