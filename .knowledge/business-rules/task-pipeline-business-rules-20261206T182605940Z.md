---
title: 任务管线业务规则
summary: >-
  任务域不变量全集：八态封闭状态机与转移纪律（agent 转移矩阵 / 双键校验 / 人类 transitionTask 逃生通道）；依赖终态守卫与 fix
  链语义（链深 ≤6）；就绪选择序与防双派发；中断恢复 = 幂等重入；每动词审计 append-only；发现面单向吸收与零迁移宪法；submitTask
  AC/gate 双门；worker 授权收窄（五动词、不自派 fix）；容器绑定派发（/run-dag-tasks
  唯一入口）；拆解收尾复核与循环收尾编排（BIZ-016–019）。本版随提交 5cb7387a 同步：BIZ-task-017
  改「状态指引随消息送达」口径（系统提示词静态化、通知/dispatch_task/task_stats 三径同一渲染入口、确认现状用
  task_stats）；BIZ-task-018 接手规则细化触碰语义（entitled 只回指引、首次只认领、已认领带 resume 才重开）与
  loop-state 事件重建。
keywords:
  - 状态机八态
  - 双键校验
  - fix-链
  - 防双派发
  - append-only-审计
  - worker-授权
  - 容器绑定派发
  - 收尾编排
  - 状态指引随消息送达
  - 三径同一渲染入口
  - 触碰语义
id: task-pipeline-business-rules
status: unconfirmed
version_ts: '2026-12-06T18:26:05.940Z'
updated: '2026-12-06T18:26:05.940Z'
type: conventions
supersedes: '2026-12-06T10:58:28.138Z'
slug_hint: task pipeline business rules
---
# 任务管线规则

> 任务域的域不变量：状态机纪律、派发与恢复、审计 append-only、面分治授权、发现面单向吸收、任务-会话挂接双源、拆解复核与循环收尾编排。正本 = docs/business-rules/task-pipeline.md（本版随提交 5cb7387a 同步 BIZ-task-017/018）。

## 拆解流程与循环协作（task-loop）

- **BIZ-task-016 拆解收尾复核**：to-tasks 全批建卡后收尾固定委派拆解复核专家 task-reviewer（输入 = forge_resolve_path 解析的 spec.md 绝对路径 + 容器 slug）；复核四面对照（对 spec 忠实度 / 判据自身矛盾 / 任务间冲突 / 可执行性）；阻断级（漏判据、判据改写、判据互斥、任务冲突、不可执行、夹带、承诺无承载）必须修订后才派发——修订只经 update_task，改后同一专家复审一轮；建议级自行斟酌。粒度上限：判据 >3 条或 scope 跨 ≥4 不相关目录建议再拆。软规矩不设硬门。
- **BIZ-task-017 协作规则逐回合注入与状态指引随消息送达**：系统提示词逐回合注入的只有协作规则等逐字节恒定文本（循环全程不变）；循环状态不进系统提示词，状态指引随消息送达——挂起（三种升级）与等待处理（三种结束）的相位切换经循环通知送达主会话，摘要在前、该相位状态指引全文在后；通知只投发起会话，投递失败发 warn、循环行为不变。通知、dispatch_task 响应、task_stats 响应三处指引出自同一渲染入口，按该循环在发送时点的登记与相位直接渲染，不按登记册反查；渲染抛错时通知照发并带兜底段（标题行 + 不可用提示），工具响应指引位置放同款兜底文本并发 warn。需确认循环现状时用 `task_stats` 查询取回指引（通知可能已滚出上下文）；以最新一条循环通知或工具响应为准。
- **BIZ-task-018 循环登记两册与接手规则**：活循环登记（运行中、挂起）与等待处理登记双册（进程内 Map）；循环因全部完成、等待超时、连续派发失败结束时登记不撤销，转入等待处理（awaiting-handling）；等待处理登记不参与「同容器至多一个活循环」与「同会话单活」启动门控。接手与触碰：挂起或等待处理态，已归属会话不带 `resume` 调 dispatch_task 只回指引不触碰循环，`resume=true` 才续跑或重开（重开先清等待处理登记再注册新循环）；未认领会话首次 dispatch_task 只认领不重开（进入接管集，响应带状态指引全文，带 `resume=true` 也仍只认领），已认领会话带 `resume=true` 再调才重开。`task_stats` 输出循环清单：挂起与等待处理的循环各带容器名与状态指引全文，无则空；查询只读。确认清除 = 发起或接管集会话经 `stop_task_loop` 移除等待处理登记。用户主动停止运行中的循环不进入等待处理。循环状态以 `loop-state` 事件追加容器 `dispatch.jsonl`（slug 放载荷 `contextSlug`），重启后据此逐容器重建，登记相位由 `verb` 推出。
- **BIZ-task-019 全部完成收尾编排与评审决断**：收尾一轮 = 评审（spec-reviewer / architecture-reviewer / code-reviewer 三实例独立评审互不看意见）→ 决断 → 非阻塞项（record_bug 登记）→ 阻塞项（add_tasks 建修复任务并 dispatch_task 重开，修复轮次只计数无上限）→ 呈报；无阻塞项后依次复盘（retro-reviewer 一位）→ 沉淀（knowledge-curator）→ 收口（retro-done）；飞轮指标随全部完成写回登记，越阈时复盘与沉淀照常完成并登记卷宗。

## 状态机与转移

- **BIZ-task-001 状态机八态封闭与转移纪律**：八值封闭（CHECK；七值 + interrupted）；状态机三面各有一张边表——agent 面 = 全部由程序执行的状态写入并逐边声明动作（没有零出边的状态：completed / skipped / rejected 各有一条经 rejectLanding / reviewTaskAc 转 interrupted 的出边，终态判定由状态集常量承担）；八个写入点（claimTask、submitTask、reconcileInterrupted、unblockTask、releaseClaimedTask、reviseAndRequeue、auto-block、auto-restore）写入前按「动作 + 目标」双键校验，每条边只对声明了它的动作生效（并入新边不放宽既有写入点的来源态）；经 transitionTask 的六处程序写入按 human 面校验目标；tool 面 = transition_task 人工纠偏边集；人类通道 transitionTask from≠to 任意 + reason 必带；转移校验先于写、单事务全成全败。细则正本 = conventions/task-domain.md TECH-task-002。
- **BIZ-task-002 依赖终态守卫**：claimTask 前置满足集 = {completed, skipped}；未满足即拒绝（ERR_DEPENDENCIES_UNMET）；task_edges 无环；满足 = 读时派生（边持久不删）。
- **BIZ-task-003 fix 链语义**：executor 受阻 = submitTask blocked → in_progress→blocked；fix 链建卡（add_tasks 的 `fix_of`，`block_source` 缺省 true）单事务三件（fix 任务行 + 依赖边 + 源任务置 blocked，record verb='auto-block'）；fix 链深 ≤6（沿修复关系列上溯计算）；恢复钩子反查后继——fix 终态且源任务前置全满足 → blocked→pending（verb='auto-restore'）；依赖环拒绝并回报完整环路径。

## 派发与恢复

- **BIZ-task-004 就绪选择与防双派发**：仅扫 pending 池，序 = fix 优先（仅同轮就绪集内比较）→ 分支延续优先 → priority → 创建序；in_progress 幂等重入仅限显式 taskRef 或 links 已含本会话；分支延续优先不越过容器实现链阶段门。
- **BIZ-task-005 中断恢复 = 幂等重入**：record 缺失 → 外环再 claimTask 同一任务无状态转移、按当前状态重新合成 dispatchPrompt（digest 新值）；恢复出口 = dispatcher 外环，产品不内建恢复机制。

## 审计与派生

- **BIZ-task-006 每动词审计 append-only**：每次写动词一行审计记录（task_records）；append-only 双触发器机械防线；claim 记派发会话 id、submit 记执行会话 id；success 摘要必带、blocked 原因必带。
- **BIZ-task-007 feature 相位 = 推导机派生快照**：相位不由人写——各动词钩子闭包内聚重算（单调只进）；写事务内增量断言承重 + validateFeatureTasks 单 feature 子图校验。
- **BIZ-task-009 发现面单向吸收**：注册/首次打开只读扫描按目录约定建行；manifest frontmatter 初值单向阀门（吸收后 DB 为 SoT）；行此后稳定（悬空 ≠ 缺行）；逐目录隔离容错不阻断整体。
- **BIZ-task-010 零迁移宪法**：无批量旧仓迁移工具与旧→新同步路径；发现面白名单 = 旧线 manifest title/status + 文档索引三字段。

## 挂接与提交门

- **BIZ-task-011 任务-会话挂接双数据源**：派发会话 = task_session_links（claim upsert-ignore 唯一写源）；执行会话 = task_records.session_id；会话 id 两形态混存，相异判勿前缀判型。
- **BIZ-task-012 submitTask AC/gate 双门**：带 AC 任务 gate.test !== true → 拒绝（ERR_TEST_EVIDENCE_REQUIRED，逐行含 AC 清单）；gate 任务缺数字摘要 → 拒绝（ERR_GATE_SUMMARY_REQUIRED）。
- **BIZ-task-013 feature 域每动词审计伴随**（feature_records，与 task_records 同构 append-only）。

## worker 授权与派发纪律

- **BIZ-task-014 worker 授权收窄与逃生通道**：全局拒绝交互/委派/目标/呈现四语义族（实名表见 conventions/task-domain.md TECH-task-006）；forge 工具面 = WORKER_FORGE_TOOLS 五动词；addTask 按 caller 身份分流——loopSourced spawn 的 worker 会话拒收；worker blocked 结算只如实提交，不自派 fix——后继 fix 任务由 triage 阶梯/主会话经 add_tasks `fix_of` 建卡；skill 不拒。
- **BIZ-task-015 派发按 DAG 就绪序——容器绑定认领**：dispatchTask 就绪选择机械序；`/run-dag-tasks <容器 slug>` 绑定容器只派该容器（dispatchTask 携带 slug 必填——schema 强制；事件归属由 source_slug 兼任——无独立归属参数）；容器内无单任务直接执行入口；停止入口 = stopTaskLoop 工具 + /stop-dag-tasks。协议正本按提示层分工约定逐条引用——派发循环协议 = 本文档（BIZ-task-003/014）；triage 处置模板 = `plugins/task-loop/host/triage/prompt.ts`；协作规则 = `plugins/task-loop/host/loop/injection.ts` 模板常量。

> 注：旧文 `packages/core` / `packages/plugin-forge` 落点已随 packages/ 退役改指 `plugins/task-loop`；source_kind+source_slug 成对参数已退役（容器 slug 化，slug 单参）；BIZ-016–019 为 task-loop 收尾编排链新增登记。本版（2026-12-06，随 5cb7387a）同步：BIZ-task-017 改为「状态指引随消息送达」口径（系统提示词静态化、三径同一渲染入口、task_stats 兜底查询取代 query_task 措辞）；BIZ-task-018 接手规则细化为触碰语义（entitled 不触碰、认领不带 resume 只认领、已认领带 resume 才重开）与 loop-state 事件重建细则。
