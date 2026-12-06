---
title: 任务管线业务规则
summary: |-
  >-
    任务域不变量全集：八态封闭状态机与转移纪律；依赖终态守卫与 fix 链语义（add_tasks fix_of 建卡、block_source 缺省 true、链深 ≤6）；就绪选择序与防双派发；中断恢复 = 幂等重入；每动词审计 append-only；发现面单向吸收与零迁移宪法；submitTask AC/gate 双门；worker 授权收窄（五动词、不自派 fix）；容器绑定派发（/run-dag-tasks 唯一入口、slug 单参）；拆解收尾复核（task-reviewer）与循环协作注入/登记两册/收尾评审编排（BIZ-016–019）。
keywords:
  - 状态机八态
  - fix-链
  - 防双派发
  - append-only-审计
  - worker-授权
  - 容器绑定派发
  - 收尾编排
id: task-pipeline-business-rules
status: unconfirmed
version_ts: '2026-12-06T09:47:12.243Z'
updated: '2026-12-06T09:47:12.243Z'
type: conventions
supersedes: '2026-11-29T15:53:38.471Z'
---
# 任务管线规则

> 任务域的域不变量：状态机纪律、派发与恢复、审计 append-only、面分治授权、发现面单向吸收、任务-会话挂接双源、拆解复核与循环收尾编排。正本 = docs/business-rules/task-pipeline.md。

## 拆解流程与循环协作（task-loop）

- **BIZ-task-016 拆解收尾复核**：to-tasks 全批建卡后收尾固定委派拆解复核专家 task-reviewer（输入 = forge_resolve_path 解析的 spec.md 绝对路径 + 容器 slug）；复核四面对照（对 spec 忠实度 / 判据自身矛盾 / 任务间冲突 / 可执行性）；阻断级（漏判据、判据改写、判据互斥、任务冲突、不可执行、夹带、承诺无承载）必须修订后才派发——修订只经 update_task，改后同一专家复审一轮；建议级自行斟酌。粒度上限：判据 >3 条或 scope 跨 ≥4 不相关目录建议再拆。软规矩不设硬门。
- **BIZ-task-017 协作规则逐回合注入与状态段分级**：循环运行中协作规则与循环状态每回合重算注入主 agent；状态分循环级组与任务级组，标准词汇、只写实际值（尖括号净化、渲染抛错走兜底）；注入全文变化随 `loop-injection` 事件记入 dispatch.jsonl。
- **BIZ-task-018 循环登记两册与接手规则**：活循环登记与等待处理登记双册；循环结束登记不撤销转等待处理（不参与启动门控）；发起会话挂起态 dispatch_task 带 resume=true 续跑、等待处理态重开；其它会话首次调用只认领不重开，再次调用即重开；确认清除经 stop_task_loop；循环状态以 `loop-state` 事件落容器 dispatch.jsonl，重启后逐容器重建。
- **BIZ-task-019 全部完成收尾编排与评审决断**：收尾一轮 = 评审（spec-reviewer / architecture-reviewer / code-reviewer 三实例独立评审互不看意见）→ 决断 → 非阻塞项（record_bug 登记）→ 阻塞项（add_tasks 建修复任务并 dispatch_task 重开，修复轮次无上限）→ 呈报；无阻塞项后依次复盘（retro-reviewer 一位）→ 沉淀（knowledge-curator）→ 收口（retro-done）；飞轮指标随全部完成写回登记。

## 状态机与转移

- **BIZ-task-001 状态机八态封闭**：八值封闭（CHECK；七值 + interrupted）；agent 面 = 转移矩阵推导（含 in_progress→interrupted 与反向）；人类通道 transitionTask from≠to 任意 + reason 必带；转移校验先于写、单事务全成全败。
- **BIZ-task-002 依赖终态守卫**：claimTask 前置满足集 = {completed, skipped}；未满足即拒绝（ERR_DEPENDENCIES_UNMET）；task_edges 无环；满足 = 读时派生（边持久不删）。
- **BIZ-task-003 fix 链语义**：executor 受阻 = submitTask blocked → in_progress→blocked；fix 链建卡（add_tasks 的 `fix_of`，`block_source` 缺省 true）单事务三件（fix 任务行 + 依赖边 + 源任务置 blocked，record verb='auto-block'）；fix 链深 ≤6（沿修复关系列上溯计算）；恢复钩子反查后继——fix 终态且源任务前置全满足 → blocked→pending（verb='auto-restore'）；依赖环拒绝并回报完整环路径。

## 派发与恢复

- **BIZ-task-004 就绪选择与防双派发**：仅扫 pending 池，序 = fix 优先（同轮就绪集内）→ 分支延续优先 → priority → 创建序；in_progress 幂等重入仅限显式 taskRef 或 links 已含本会话；分支延续优先不越过容器实现链阶段门。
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

> 注：旧文 `packages/core` / `packages/plugin-forge` 落点已随 packages/ 退役改指 `plugins/task-loop`；source_kind+source_slug 成对参数已退役（容器 slug 化，slug 单参）；BIZ-016–019 为 task-loop 收尾编排链新增登记。
