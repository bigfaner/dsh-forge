---
title: "任务管线规则"
domains: [task, state-machine, dispatch, audit, fix-chain, worker, ac-gate]
---

# 任务管线规则

> 任务域（每工作区任务库 forge.db）的域不变量：状态机纪律、派发与恢复、审计 append-only、面分治授权、发现面单向吸收、任务-会话挂接双源。

## 拆解流程（to-tasks）

### BIZ-task-016: 拆解收尾复核（建卡后、派发前）

**Rule**: `to-tasks` 全批建卡并过自查清单后，收尾固定委派拆解复核专家 `task-reviewer`（主会话经 expert-squad 的 delegate_expert 执行；输入 = 主会话先经 forge_resolve_path（spec.dir，入参 spec slug）解析的 spec.md 绝对路径 + 容器 slug，专家不自行解析目录）。复核四面对照整批任务卡：对 spec 的忠实度（无 spec 的拆解径跳过此面）、判据自身矛盾、任务间冲突、可执行性。结论两级：**阻断级**（穷举：漏判据、判据改写、判据互斥、任务冲突、不可执行、任务夹带 spec 没要求的内容、spec 方案的承诺无任务承载）必须修订后才进入派发——修订只经 update_task 改写，依赖边错误经其 `depends_on` 增删（`add` / `remove`）修正，改后交同一专家复审一轮，仍有阻断级问题或问题出在 spec 自身则停下呈给用户；**建议级**（其余意见，含粒度过大）由拆解 agent 自行斟酌。拆解粒度上限：一任务验收判据 >3 条或 `scope` 跨 ≥4 个互不相关的目录即建议再拆。复核为技能文档约束的软规矩，不设程序硬门、派发不被拦截。
**Context**: 拆解质量问题（漏承诺、夹带、判据改写）在派发前暴露，而非 worker 阻塞或验收时；spec 正本为忠实度唯一对照源。
**Source**: spec task-loop-decomposition-review（Goal #2——to-tasks 收尾复核步骤）

## 循环协作与状态注入（task-loop）

### BIZ-task-017: 协作规则逐回合注入与状态指引随消息送达

**Rule**: 系统提示词逐回合注入的只有协作规则等逐字节恒定文本（从循环开启到结束全文不变）；循环状态不进系统提示词，状态指引随消息送达。挂起（三种升级）与等待处理（三种结束）的相位切换经循环通知送达主会话：摘要在前，该相位的状态指引全文在后；通知只投发起会话，投递失败发 warn 告警、循环行为不变。通知、`dispatch_task` 响应、`task_stats` 响应三处指引出自同一渲染入口，按该循环在发送时点的登记与相位直接渲染，不按登记册反查；渲染抛错时通知照发并带兜底段（标题行 + 不可用提示），工具响应的指引位置放同款兜底文本，同时发 warn 告警。通知可能不在（上下文被压缩或主会话不确定循环现状），需确认循环现状时用 `task_stats` 查询取回指引；以最新一条循环通知或工具响应为准。
**Context**: 状态指引随对话滚出上下文即失效——指引随消息送达、每条通知自带当时的完整指引，结束消息只报结果。
**Source**: spec task-loop-end-of-loop-instruction（S1 协作规则 / 文本纪律 / 状态日志）

### BIZ-task-018: 循环登记两册与接手规则

**Rule**: 循环登记分两册：活循环登记（运行中、挂起）与等待处理登记，进程内 Map 双册。循环因全部完成、等待超时、连续派发失败结束时登记不撤销，转入等待处理（awaiting-handling）；等待处理登记不参与「同容器至多一个活循环」与「同会话单活」两个启动门控，按容器、按会话查活循环不返回它。接手与触碰：挂起或等待处理态，已归属会话（发起会话或接管集成员）不带 `resume` 调 `dispatch_task` 只回指引不触碰循环，`resume=true` 才续跑或重开（重开先清等待处理登记再注册新循环）；未认领会话首次 `dispatch_task` 只认领不重开（进入接管集，响应带状态指引全文，带 `resume=true` 也仍只认领），已认领会话带 `resume=true` 再调才重开。`task_stats` 输出含循环清单字段：挂起与等待处理的循环各带容器名与状态指引全文，无此类循环时为空；查询只读、不改动任何循环登记。确认清除 = 发起会话或接管集会话经 `stop_task_loop` 移除等待处理登记，结果以工具响应反馈、不发消息。用户主动停止运行中的循环不进入等待处理。循环状态以 `loop-state` 事件追加到容器 `dispatch.jsonl`（容器 slug 放载荷 `contextSlug`），重启后据此逐容器重建等待处理登记；登记相位由 `verb` 推出（startup=运行中 / suspend=挂起 / finish-all·timeout·halt=等待处理 / stop=已清除）。
**Context**: 循环结束不等于收工——登记保留处置入口，接管集让其它会话可接手而不双开循环；重建只读 dispatch.jsonl（会话日志的 forge/progress 事件不作来源）。
**Source**: spec task-loop-end-of-loop-instruction（登记的生命周期 / 接手规则 / 循环状态持久化）

## 循环收尾与评审（task-loop）

### BIZ-task-019: 全部完成收尾编排与评审决断

**Rule**: 循环全部完成即转等待处理，收尾编排逐行写入「全部完成」注入（行序即顺序，消息只报结果、下一步动作取封闭族值）。一轮 = 评审 → 决断 → 非阻塞项 → 阻塞项 → 呈报：评审组三面交叉——spec-reviewer（目标面）、architecture-reviewer（结构面）、code-reviewer（范围面）各派一实例独立评审、彼此不看对方意见（专家团缺席改派子代理，职责不变），主会话汇总三份结论后决断——阻塞项 = 验收判据未满足、规格目标未达成、破坏架构分层，其余为非阻塞项；非阻塞项用 record_bug 逐条登记、不建修复任务；阻塞项用 add_tasks 建修复任务（brief 写评审结论与复现步骤，acceptance_criteria 写通过条件）并 dispatch_task 重开循环、本轮到此为止（修复轮次只计数、无上限，程序不据此拦截）；验收结论呈报用户，规格与 Goal 的确认由用户决定。无阻塞项后才依次复盘（委派 retro-reviewer 一位，输入 = 三份评审结论、注入各行、消息中的复盘材料）→ 沉淀（委派 knowledge-curator）→ 收口（落 retro-done），前一步完成才进下一步。飞轮指标（一次通过率、返工增量比、修正波次、fix 密度）、阈值与越阈判定随全部完成写回登记；越阈时复盘与沉淀照常完成并登记卷宗。
**Context**: 多视角由三份独立评审结论提供，复盘只委派一位；做法与规则在各专家档案，注入只写谁做什么、先后顺序。
**Source**: spec task-loop-end-of-loop-instruction（S4 收尾编排 / 固定内容与动态信息的分工 / 修复轮次与配置）

## 状态机与转移

### BIZ-task-001: 状态机八态封闭与转移纪律

**Rule**: tasks 任务状态八值封闭（CHECK 约束；S3 起七值 + interrupted——进程重启对账真化的非终态）；状态机三面各有一张边表——agent 面 = 全部由程序执行的状态写入并逐边声明动作（agent 面没有零出边的状态：completed / skipped / rejected 各有一条经 rejectLanding / reviewTaskAc 转 interrupted 的出边，终态判定由状态集常量承担）；八个写入点（claimTask、submitTask、reconcileInterrupted、unblockTask、releaseClaimedTask、reviseAndRequeue、auto-block、auto-restore）写入前按「动作 + 目标」双键校验，每条边只对声明了它的动作生效；经 transitionTask 的六处程序写入（driver.pause、onRecurrenceEscalation、restorePausedCards、interruptedize、rejectLanding、reviewTaskAc）按 human 面校验目标；tool 面 = transition_task 人工纠偏边集；人类通道 transitionTask from≠to 任意 + reason 必带（空因拒绝留场）；转移校验先于写、单事务全成全败。
**Context**: 机器校验面与人类逃生通道分治；并入新边不得放宽既有写入点的来源态（SC7 单测锚 + state-machine-actions 逐边 pin）。细则正本 = conventions/task-domain.md TECH-task-002。
**Source**: feature/dsh-forge-m2-pipeline BIZ-001（prd-spec §In Scope ① / tech-design §Interface 1·10）；S3 增补（proposal run-tasks-host-command SC3/R6——reconcileInterrupted 启动对账）；ADR `.forge/adr/2026-12-06-task-status-edge-metadata-agent-matrix.md`（登记全部程序写入与双键校验）

### BIZ-task-002: 依赖终态守卫

**Rule**: claimTask 前置满足集 = {completed, skipped}（终态集封闭）；未满足即拒绝（ERR_DEPENDENCIES_UNMET，data 带未满足清单）；task_edges 无环。
**Context**: 派发只在依赖全部到终态后发生；满足 = 读时派生（边持久不删），守卫与恢复钩子共用同一满足语义。
**Source**: feature/dsh-forge-m2-pipeline BIZ-002（prd-spec §In Scope ①·§Goals SC7 / tech-design §Interface 1）

### BIZ-task-003: fix 链语义

**Rule**: executor 受阻 = submitTask result=blocked（reason 必带）→ 任务 in_progress→blocked；fix 链建卡（add_tasks 的 `fix_of`，`block_source` 缺省 true）单事务三件（fix 任务行 + 依赖边 + 源任务置 blocked，record verb='auto-block'）——三者原子无半成品；fix 链深 ≤6（沿修复关系列上溯计算，超限拒绝并提示人工介入）；恢复钩子反查后继——fix 终态（completed/skipped）且源任务前置全满足 → blocked→pending（record verb='auto-restore'，边保留不删）；依赖环构造拒绝并回报完整环路径（ERR_CYCLE_DETECTED）。
**Context**: 单点失败不断链：自动建修复任务、自动恢复原任务，人工只在链深超限时介入。
**Source**: feature/dsh-forge-m2-pipeline BIZ-003（prd-spec §Flow Description 流程一 5-6 / tech-design §动词内聚不变量）

## 派发与恢复

### BIZ-task-004: 就绪选择与防双派发

**Rule**: 就绪选择仅扫 pending 池，序 = block_source 挂接 fix 优先（仅同轮就绪集内比较——不跨轮饿死）→ 分支延续优先 → priority → 创建序；in_progress 幂等重入仅限显式 taskRef 或 links 已含本会话——无 taskRef 的盲选不领 in_progress（双 dispatcher 并发不双派发）；就绪选择只判依赖边（前置全 ∈ {completed, skipped}）——容器实现链阶段门已退役（task-loop-expert-carried-tasks Goal #3）：验证类任务先后由拆解时生成的依赖边表达，运行期补建的实现类任务不约束已有验证类任务。
**Context**: 并发与重入域收敛：claim 语义在多会话并发下保持单执行者；fix 与旁支叶子同轮就绪时 fix 先领，防 fix 滞留堵塞下游整链（dispatch-loop-hardening 改进 2）；验证时序约束由依赖边承载（阶段门退役——已接受的降级）。
**Source**: feature/dsh-forge-m2-pipeline BIZ-004（tech-design §Interface 1 动词内聚不变量）+ dispatch-loop-hardening 改进 2（claim 排序键）+ proposal loop-phase-gate §6-35⑧（decisions #12 收窄——原台账 `.forge/docs/proposals/run-tasks-host-command/decisions.md` 已随过程文档治理退役，历史锚 c7279135）

### BIZ-task-005: 中断恢复 = 幂等重入

**Rule**: executor 会话中断（record 缺失）→ dispatcher 外环再 claimTask 同一任务 = 无状态转移（仍 in_progress）、返回按当前状态重新合成的 dispatchPrompt（digest 新值）；恢复出口 = dispatcher 外环（record 缺失 → 按当前状态重派），产品不内建恢复机制。
**Context**: 中断只损失时间不损失状态，无需人工清理。
**Source**: feature/dsh-forge-m2-pipeline BIZ-005（prd-spec §Flow Description 流程一 7 / user-stories Story 4）

## 审计与派生

### BIZ-task-006: 每动词审计 append-only

**Rule**: 每次写动词一行审计记录（task_records）；append-only 双触发器机械防线（UPDATE/DELETE 即 ABORT）；claim 记派发会话 id + 挂接行、submit 记执行会话 id；success submit 摘要必带、blocked submit 原因必带。
**Context**: 「每次写自动审计」是状态层可信的基础；改删审计被数据库层机械拒绝。
**Source**: feature/dsh-forge-m2-pipeline BIZ-007（prd-spec §Goals SC7·§Data Requirements / tech-design §Data Models）

### BIZ-task-007: feature 相位 = 推导机派生快照

**Rule**: feature 相位不由人写——upsertFeatureDoc / addTask / claimTask / submit 钩子 / transitionTask / auto-restore 触发器闭包内聚重算（单调只进）；写事务内增量断言承重漂移防护 + validateFeatureTasks 一次只校验一个 feature 的任务子图（五类检查：派生不变量 / 无环 / liveness / 记录链完整性 / 拓扑可分层）。
**Context**: 相位是派生值不是输入值；批量校验语义移交流程层（发现面逐 feature 送校），动词面恒单 feature。
**Source**: feature/dsh-forge-m2-pipeline BIZ-008（prd-spec §In Scope ①·§Monitoring Requirements / tech-design §Interface 1）

## 面分治（授权）

### BIZ-task-008: 人类通道与 agent 通道面分治

**Rule**: transitionTask / transitionFeature = 人类逃生通道（UI 直调 RPC，不封装 tool——插件 0 注册，代码审计断言；M3 起 transitionFeature 维持收窄不进 tool 面）；addTask / submitTask / createProposal / registerFeature / upsertFeatureDoc / validateFeatureTasks = agent tool 面（M3 拆两包分置：核心六 tool 含 dispatchTask；spec 三 tool）；transitionProposal = agent tool 面（评审发生在 agent 会话时技能代笔——RPC 双面随 M2-α proposals 通道退役）；claimTask tool 已退役并入 dispatchTask 复合动词（M3——core API 保留，由 dispatchTask/桥/回放消费；dispatchTask = dispatcher 专用，worker 面不含）；actor 由通道语境服务端推断（tool = 'plugin-tool' + exec ctx sessionId；RPC = 'ui'），输入面不收（防越权标注）。
**Context**: 两个薄 Controller 汇于同一 core 动词门（单一写入路径的准确表述 = 面分治）；SC7 断言面；M3 drift 修订（tech-design §Interface 4·drift 记账 1/2）。
**Source**: feature/dsh-forge-m2-pipeline BIZ-009（prd-spec §In Scope ①② / tech-design §Interface 7-8·§交互四）+ feature/dsh-forge-m3-bootstrap-presets（tech-design §Interface 4，drift 修订）

## 发现面与数据吸收

### BIZ-task-009: 发现面单向吸收

**Rule**: 注册 / 首次打开只读扫描按目录约定建行——docs/features/<slug>/ → features 行 + feature_documents 全类文档索引、docs/proposals/<slug>/proposal.md → proposals 行；manifest frontmatter 初值单向阀门（吸收后 DB 为 SoT，外部改动不回流）；行此后稳定（悬空 ≠ 缺行）；显式刷新不做（用户裁决）；逐目录隔离容错（非 UTF-8 / frontmatter 畸形 / 非法目录名 → 跳过该文件 + 工作区 app_key_logs warn，不阻断整体）。
**Context**: SC4 数据来源 = 真实发现链（S9① 实证）；无种子数据、无迁移。
**Source**: feature/dsh-forge-m2-pipeline BIZ-010（prd-spec §In Scope ①·§Data Requirements·DF003 / tech-design §交互三）

### BIZ-task-010: 零迁移宪法（任务域实例）

**Rule**: 无批量/命令式旧仓任务迁移工具与旧→新同步路径（代码审计）；发现面单向吸收白名单 = 旧线 manifest 的 title/status + 文档索引三字段（显式清单豁免）；旧仓任务文件原地未被改动（断言）。
**Context**: 宪法裁决（SC8）：新旧并行直至旧线自然废弃，迁移会把旧结构缺陷带入新线。
**Source**: feature/dsh-forge-m2-pipeline BIZ-011（prd-spec §Goals SC8·§Data Requirements）

## 挂接

### BIZ-task-011: 任务-会话挂接双数据源

**Rule**: 派发会话 = task_session_links（claim upsert-ignore 唯一写源，UNIQUE(task_id, session_id)）；执行会话 = task_records.session_id（submit 记）；两侧展示分别与库一致（双数据源分别断言）；会话 id 两形态混存，相异判勿前缀判型。
**Context**: 执行痕迹可追溯——哪个任务在哪个会话里做过（S8 实证子会话 id 可得且与主会话相异可判）。
**Source**: feature/dsh-forge-m2-pipeline BIZ-012（prd-spec §Goals SC6③·§Flow Description 流程四 / tech-design §Data Models）

## 提交门与 feature 域审计（M3 起）

### BIZ-task-012: submitTask AC 证据门

**Rule**: 带 AC 任务（ac_json 非空）submit 时 gate.test !== true → 拒绝（ERR_TEST_EVIDENCE_REQUIRED，错误信息逐行含 AC 清单）；通过后转移 + 结算（evidence_json.gates 摘要 + commit_hash）；提交定式 = submit 记录含 commit_hash 且提交信息符合 Conventional Commits（配置 AGENTS.md 时从其约定、缺省回退模型常识——两态分别断言）。
**Context**: 自举开发的每一步都有质检环（db-schema §6-24/§6-31 兑付）。
**Source**: feature/dsh-forge-m3-bootstrap-presets BIZ-007（prd-spec §Goals SC7·§Flow Description 流程四 6 / tech-design §Interface 1·图 8）

### BIZ-task-013: feature 域每动词审计伴随（feature_records）

**Rule**: feature 域全部动词（registerFeature / transitionFeature / upsertFeatureDoc / 成链内聚）每次写入伴随 feature_records 审计行（verb = 事件名 TS 单源、actor 三值 CHECK = plugin-tool/ui/core、前后态）；append-only 双触发器机械防线（UPDATE/DELETE 直接 ABORT）——与 task_records 同构。
**Context**: 「每次写自动审计」扩展到 feature 域（SC6 表断言对象）。
**Source**: feature/dsh-forge-m3-bootstrap-presets BIZ-008（prd-spec §In Scope ③·§Data Requirements DF005 / tech-design §Data Models）

## worker 授权与派发纪律（M3 起）

### BIZ-task-014: worker 授权收窄与逃生通道

**Rule**: 一切 worker 全局拒绝交互/委派/目标/呈现四语义族（ask-user / delegation / goal / present——实名表见 conventions/task-domain.md TECH-task-006；todo_write 解禁）；worker 的 forge 工具面 = WORKER_FORGE_TOOLS 五动词（submitTask + addTask + recordBug/resolveBug 两 bug 写径 + getBug 链上下文读径；claimTask/queryTask/dispatchTask/stopTaskLoop/listBugs 不入 worker 面）；addTask 按 caller 身份分流——loopSourced spawn 的 worker 会话拒收（响应自解释：任务派生权在主会话与循环 triage 层）；worker blocked 结算只如实提交（原因 + 证据），不自派 fix——后继 fix 任务由 triage 阶梯/主会话派生（add_tasks 的 `fix_of` 建卡）；skill 不拒（组合继承目录按需加载）。
**Context**: worker 既能干活又不越权（不问用户、不自派任务）；调度权收敛三权分立——循环机械执行、编排层规划、用户终裁（dispatch-loop-hardening 改进 5）；受阻上报径 = blocked 结算留痕，修复任务派生时延为零（同一结算序列内）。
**Source**: feature/dsh-forge-m3-bootstrap-presets BIZ-009（prd-spec §In Scope ①·§Flow Description 流程四 5 / prd-user-stories Story 5）；dispatch-loop-hardening 改写（改进 5——addTask 身份分流 / worker 不自派 fix；bug-recurrence-chain——WORKER_FORGE_TOOLS 五动词）

### BIZ-task-015: 派发按 DAG 就绪序——容器绑定认领（source 限定），无单任务直接执行入口

**Rule**: 任务派发只支持按 DAG 依赖顺序领取就绪任务（dispatchTask 就绪选择机械序——含 fix 优先键，见 BIZ-task-004）；**`/run-dag-tasks <任务源 slug>` 绑定容器只派该容器**（宿主派发循环唯一入口——dispatchTask 携带 slug 必填参数（容器 = slug 本身）——schema 强制缺失即拒绝，claim 限定该容器就绪池 + 会话重入仅同容器 in_progress + 无任务事件归属随 slug；用户裁决 2026-10-08 同日改判）；容器内无指定单个任务直接执行的入口（UI 与 tool 面同语义）；停止入口 = `stopTaskLoop` 工具 + `/stop-dag-tasks` 指令（运行中仅 owner 可停、挂起态任意会话可停，被拒场景自解释）。
**Context**: 消灭跳序执行旁路（DAG 序不变）；容器绑定消灭跨容器误领（事件归属由 source_slug 兼任——无独立归属参数）；派发入口两途（GUI 派发按钮 / 会话内 `/run-dag-tasks` 指令）汇入同一宿主派发循环——run-tasks 会话技能已退役（dispatch-loop-hardening 3a），正本按提示层分工约定（`docs/conventions/prompt-layer-division.md`）的循环协议正本归属表逐条引用——派发循环协议（给人看）= 本文档（BIZ-task-003 fix 链 / BIZ-task-014 worker 授权）；triage 处置模板 = `plugins/task-loop/host/triage/prompt.ts`；协作规则 = `plugins/task-loop/host/loop/injection.ts` 的模板常量；循环状态与收尾编排 = 前序 Spec 的场景总表（契约测试逐字锚定）。
**Source**: feature/dsh-forge-m3-bootstrap-presets BIZ-010（prd-spec §In Scope ②·§Flow Description 流程四 1 / prd-user-stories Story 4A）；改判 = proposal/dispatch-container-scoped-claim（2026-10-08，core M3 2.4 容器限定盲选管道接线）
