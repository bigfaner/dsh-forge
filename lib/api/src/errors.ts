// 错误码 typed 定义（P1 六码 tech-design §Error Handling「Error Types & Codes」表逐行对照；
// M2 扩池 15 新码——1.1，行序 = M2 表行序；M3 扩池 2 新码——Interface 6）。能力面/服务层抛
// typed error（code 字面量锚定
// 本 ERROR_CODES；类名/name 由 core 双域 errors.ts 手写字面量——本文件不持运行期名映射，
// fix-34 删死常量 ERROR_NAMES 后注释如实），RPC 边界序列化为 RpcErrorPayload，UI 按 code
// 映射状态（空态/错误条/横幅；未映射码 → 通用错误条兜底——永无裸 code 泄漏）。
// 定位铁律：纯常量与类型，零逻辑零依赖。
import type { TaskRef } from './dto/forge.js'
import type { TaskStatus } from './labels.js'

/** 错误码全集（1–6 行 = P1 面；7–21 行 = M2 面；行序 = Error Handling 表行序；
 *  行尾 → 类名 = 表 Name 列的文档性映射，core 双域 errors.ts 手写字面量，不消费本注释——
 *  fix-34 删死常量后承诺如实） */
export const ERROR_CODES = [
  // ── P1（中央库双域） ──
  'ERR_WORKSPACE_CREATE', // → WorkspaceCreateError：dsh create 失败（注册中止，无补偿需要）
  'ERR_PROJECT_WRITE', // → ProjectWriteError：③ 应用库写入失败（触发 ④ 补偿）
  'ERR_COMPENSATION', // → CompensationError：补偿调用失败——app_key_logs 记账 + 启动对账提示（不自动删）
  'ERR_ENTRY_NOT_FOUND', // → EntryNotFoundError：entryId 未命中（索引重建后 ID 漂移）
  'ERR_INDEX_STALE', // → IndexStaleError：索引缺失/过期提示（触发静默重建）
  'ERR_INVALID_KNOWLEDGE_DIR', // → InvalidKnowledgeDirError：知识目录不可达/非法
  // ── M2（forge 任务管线四域 + 工作区库） ──
  'ERR_TASK_NOT_FOUND', // → TaskNotFoundError：TaskRef(slug/local_id) 未命中（404）
  'ERR_INVALID_TRANSITION', // → InvalidTransitionError：from 不匹配 / 目标 ∉ transitionTargets / agent 面矩阵非法格（409）
  'ERR_DEPENDENCIES_UNMET', // → DependenciesUnmetError：claim 守卫前置未终态（409；data 带未满足清单）
  'ERR_CYCLE_DETECTED', // → CycleDetectedError：addTask 环（409；data 带完整环路径）
  'ERR_CHAIN_DEPTH_EXCEEDED', // → ChainDepthExceededError：fix 链 > 6（409）
  'ERR_REASON_REQUIRED', // → ReasonRequiredError：transition / blocked submit 空因（400）
  'ERR_SUMMARY_REQUIRED', // → SummaryRequiredError：success submit 空摘要（400）
  'ERR_TASK_EXISTS', // → TaskExistsError：UNIQUE(slug, local_id) 冲突（manual 边重复）（409）
  'ERR_FEATURE_NOT_FOUND', // → FeatureNotFoundError：featureSlug 解析未命中（404）
  'ERR_FEATURE_EXISTS', // → FeatureExistsError：registerFeature slug UNIQUE 冲突（409）
  'ERR_PROPOSAL_NOT_FOUND', // → ProposalNotFoundError：proposalId 未命中（404）
  'ERR_WORKSPACE_NOT_REGISTERED', // → WorkspaceNotRegisteredError：tool 面 cwd 无匹配项目（400）
  'ERR_WORKSPACE_DB_UNAVAILABLE', // → WorkspaceDbUnavailableError：惰性开库/迁移失败——工作区隔离态（503）
  'ERR_SUSPECTED_MOVE', // → SuspectedMoveError：注册碰撞同主体异 hash8（409；data 带手工指引）
  'ERR_DOC_PATH_INVALID', // → DocPathInvalidError：readDoc 路径越界（400）
  // ── M3（Interface 6：自举·模式预设） ──
  'ERR_TEST_EVIDENCE_REQUIRED', // → TestEvidenceRequiredError：submitTask AC 证据缺席·gate.test !== true（400；data 带 AC 清单）
  'ERR_SPAWN_FAILED', // → SpawnFailedError：driver spawn 异常——任务留 in_progress 幂等重入径（500）
  // ── worker-lean-execution S3（结构化提交机械门） ──
  'ERR_AC_NOT_MET', // → AcNotMetError：success ∧ acceptanceCriteria 任一 met=false（400；data 带未达清单）
  'ERR_AC_CRITERIA_MISMATCH', // → AcCriteriaMismatchError：AC 交叉校验——提交面 criterion 与 tasks.ac_json 定义侧条数/顺序/原文不符（400）
  'ERR_FILES_UNION_MISMATCH', // → FilesUnionMismatchError：files 与 {created, modified} 并存且 files ≠ created ∪ modified（400）
  // ── main-agent-task-tools（updateTask 锁定面） ──
  'ERR_TASK_LOCKED', // → TaskLockedError：六锁定态任务改写被拒（in_progress/interrupted/completed/skipped/rejected——409）
  'ERR_TASK_EDGE_ORIGIN_LOCKED', // → EdgeOriginLockedError：fix-chain/autoconfig 派生边结构性不可改（409；仅 manual 边可改写）
  // ── fix-bug（bug 域两写径——core small-domains/bugs.ts 字面锚定的 contracts 对账扩池；
  //    plugin-project 1.11 归拢锚：bug 域服务归拢 plugins/project host/bugs） ──
  'ERR_BUG_NOT_FOUND', // → BugNotFoundError：bugId 未命中（404）
  'ERR_BUG_SUMMARY_TOO_LONG', // → BugSummaryTooLongError：registerBug summary 超 50 字拒写（400）
  'ERR_BUG_ALREADY_RESOLVED', // → BugAlreadyResolvedError：终态再迁移拒绝（open→fixed｜unresolved 单向——409）
  'ERR_COMMIT_HASH_REQUIRED', // → CommitHashRequiredError：resolveBug(fixed) 缺 agent 捕获的 commit_hash（400）
  // ── plugin-project 1.11 归拢（host/bugs bugs 域弱引用 + 行级归属键闸门） ──
  'ERR_BUG_RECURRENCE_INVALID', // → BugRecurrenceInvalidError：recordBug recurrenceOf 弱引用格式非法（非 bug_id 形制）拒写（400；data 带原值）
  'ERR_BUG_PROJECT_KEY_REQUIRED', // → BugProjectKeyRequiredError：registerBug 行级归属键 project_key 派生失败拒写（I5——400；data 带 projectId）
  // ── bug-recurrence-chain（复发链挂链写径） ──
  'ERR_BUG_RECURRENCE_DANGLING', // → BugRecurrenceDanglingError：recordBug recurrenceOf 指向不存在的 bug_id 拒写（404；data 带 dangling bug_id）
  // ── bug-ledger-post-registration-revision（bug 0880892f——updateBug/close 写径三码回锚本表） ──
  'ERR_BUG_RECURRENCE_CYCLE', // → BugRecurrenceCycleError：updateBug recurrence_of 改向成环拒绝（写前预检同事务——409；data 带本条 bug_id 与改向目标）
  'ERR_BUG_CLOSE_KIND_REQUIRED', // → BugCloseKindRequiredError：resolveBug(closed) 缺 close_kind 或词表外值拒写（400；data 带原值）
  'ERR_BUG_DUPLICATE_OF_INVALID', // → BugDuplicateOfInvalidError：close_kind=duplicate 的 duplicate_of 约束拒写（缺席/自指/悬空/目标已 closed——400；data 带原值与违约类）
  // ── dispatch-loop-hardening 改进 5（调度权收敛——addTask caller 身份分流） ──
  'ERR_WORKER_ADDTASK_DENIED', // → WorkerAddTaskDeniedError：loopSourced spawn 的 worker 会话调 addTask 拒收（403；任务派生权限归主会话/循环处置层——正确动作 = submitTask result=blocked 如实结算）
  // ── session-binding-guarantee W2（host 能力缺席显式拒绝——fail-closed 收口） ──
  'ERR_WORKTREE_CAPABILITY_ABSENT', // → WorktreeCapabilityAbsentError：gitWorktree 能力缺席（60s 放弃）+ git 探针有锚——sessionCreate 入口显式拒绝（prompt 入口同因走 SessionSealedError 先例稳定 name 面）
  // ── bug 4a30b193（必绑重路由目标树活性守护——陈旧选中树/cwd 已删显式拒绝） ──
  'ERR_WORKTREE_TARGET_ABSENT', // → WorktreeTargetAbsentError：重路由目标树目录不在场（已被外部强制删除）——prompt 径显式拒绝不静默编排（data 带目标路径）
  // ── forge-verification-hardening 机械⑤（submitTask 强制域取证声明校验兜底） ──
  'ERR_RUNTIME_EVIDENCE_REQUIRED', // → RuntimeEvidenceRequiredError：强制域任务（声明运行期装配面）success 结算无真机取证证据亦无债务声明（400；data 带装配面清单）
  'ERR_RUNTIME_EVIDENCE_CONFLICT', // → RuntimeEvidenceConflictError：runtimeEvidence 与 evidenceDebt 并存——取证声明二选一口径歧义（400）
  // ── task-pause-primitive §2.1（addTask before 后继状态守卫） ──
  'ERR_BEFORE_SUCCESSOR_INVALID', // → BeforeSuccessorInvalidError：before 后继处不可挂边状态（409；in_progress 指路 pauseTask / interrupted 指 human 通道 / 终态指改选）
  // ── project-manual-order 1.1（patch.sortOrders 批量排序写面 typed 校验） ──
  'ERR_PROJECT_SORT_INVALID', // → ProjectSortOrderInvalidError：sortOrders 空 map / 含未注册项目 id / 非法值（非安全整数）——全量预检拒写零副作用（400；data 带缺失与非法清单）
  // ── bug 0a25720c 方案 A（addTask 建链守卫——blocked 源缺省 block_source 即拒） ──
  'ERR_BLOCK_SOURCE_REQUIRED', // → BlockSourceRequiredError：源任务已 blocked 而未带 block_source（disc 径不写等待边 = blocked 无解锁路径）——拒收并指路补 block_source=true 建 fix 链（409）
  // ── loop-recurrence-hardening T2（submitTask blocked 归类闸门） ──
  'ERR_BLOCK_CLASSIFICATION_REQUIRED', // → BlockClassificationRequiredError：blocked 结算缺根因归类 blockClassification（新问题/同族复发二选一必带；400；指引文案含字段形状）
  // ── loop-recurrence-hardening T3（同缝拦截 + 待建模软拒绝） ──
  'ERR_RECURRENCE_ESCALATION_REQUIRED', // → dispatch-core claim 守卫软拒绝：recurrence 链同缝计数 ≥2 的盲试 fix 派发拒绝并提示升级排查（「待建模」派生态现算，报告落卷后重派放行）
  // ── loop-recurrence-hardening T4（覆盖声明闸门——fix_approach 协议 + 锚有效性预检） ──
  'ERR_BUG_COVERAGE_DECLARATION_REQUIRED', // → BugCoverageDeclarationRequiredError：复发家族（recurrence_of 在场）resolveBug(fixed) 的 fix_approach 缺覆盖声明段/报告锚行——core 纯 DB 面 presence 拒写（400；data 带缺席段清单）
  'ERR_BUG_COVERAGE_ANCHOR_INVALID', // → plugin-forge resolveBug tool 锚有效性预检（旁挂侧文件 IO）：报告锚指向的卷宗正本不在场——失效经拒绝路径退回（400；data 带锚与解析路径）
  // ── forge-dirs-query-tool（目录口径代码化——双查询工具受控面拒绝） ──
  'ERR_DIR_PATH_INVALID', // → DirPathInvalidError：forgeDirs/forgeResolvePath 受控面拒绝——未知 dirKey/dest（拒绝并列举法集）或目的地 requires 缺参（400；data 带合法集）
  // ── loop-phase-gate B1（阶段门 + block_source 状态守卫三码） ──
  'ERR_PHASE_GATE_UNSETTLED', // → PhaseGateUnsettledError：claim fresh 径容器实现链阶段门未收口（409；data 带 unsettled 未终态 I 卡清单）
  'ERR_BLOCK_SOURCE_IN_PROGRESS', // → BlockSourceInProgressError：addTask block_source 对 in_progress 源（409；指路 pauseTask → addTask(blockSource) → resume）
  'ERR_BLOCK_SOURCE_TERMINAL', // → BlockSourceTerminalError：addTask block_source 对终态源（409；指路 disc 径或改选未终态源）
  // ── plugin-spec 1.4（spec 域 typed 错误码池——SpecError.code 字面量锚定本表；
  //    锚定理由：spec 六动词 tool 失败面经 format 单源 errorCodeOf 判别，码须入册） ──
  'ERR_SPEC_GOALS_EMPTY', // → SpecError：Spec 必含至少一个 Goal（Goal 删至零行拒写）/ Goal title 缺失（400）
  'ERR_SPEC_CRITERION_EMPTY', // → SpecError：Goal AC 判据文本缺失（400）
  'ERR_SPEC_TIERS_INVALID', // → SpecError：tiers 越界值（封闭四值 ui/api/pure-logic/docs 外——400）
  'ERR_SPEC_DUPLICATE_SLUG', // → SpecError：slug 重复（UNIQUE 冲突——409）
  'ERR_SPEC_DUPLICATE_DOC_PATH', // → SpecError：文档登记路径跨 spec 重复（409）
  'ERR_PROJECT_KEY_DERIVATION', // → ProjectKeyDerivationError（lib-path）：归属键 cwd 派生失败（400；task-loop/spec 共用——NOT NULL 无 default 服务层前置门）
  'ERR_SPEC_NOT_FOUND', // → SpecError：spec slug 未命中（404）
  'ERR_SPEC_ARCHIVED_FROZEN', // → SpecError：归档态冻结快照写面拒绝（409）
  'ERR_SPEC_ILLEGAL_TRANSITION', // → SpecError：状态机非法边（携 from/to；409）
  'ERR_SPEC_REJECT_NOTE_REQUIRED', // → SpecError：驳回（→draft）缺理由（400）
  'ERR_SPEC_ACTOR_INVALID', // → SpecError：动作者通道非法（accepted human-only 纪律锚；400）
  'ERR_SPEC_DOC_WRITE', // → SpecError：Spec 文档文件写盘失败（createSpec 同事务回滚零半态——500；data 带 relPath/projectKey）
  // ── plugin-spec 1.4（tool 入参防御收窄——args 原语 ToolArgsError 码锚；tool 失败面
  //    经 format 单源 errorCodeOf 判别，参数形状/词表违规以失败 DTO 回面不炸注册链） ──
  'ERR_TOOL_ARGS_INVALID', // → ToolArgsError：tool 入参形状/词表违规（执行点自证拒绝；400；message 带 tool 可读上下文）
  // ── plugin-spec-roadmaps 1.5–1.8（spec 目标域扩池——1.5 Goal 终审/复核 + 1.6 生命周期 +
  //    1.7 roadmap/milestone 服务域 + 1.8 include 封闭枚举；tool 失败面经 format 单源
  //    errorCodeOf 判别，码须入册） ──
  'ERR_SPEC_GOAL_ILLEGAL_TRANSITION', // → SpecError：Goal 终审非法边（携 from/to）
  'ERR_SPEC_GOAL_REJECT_NOTE_REQUIRED', // → SpecError：Goal 终审驳回缺理由（400）
  'ERR_SPEC_GOAL_NOT_FOUND', // → SpecError：goal 不存在或不属于该 spec（404）
  'ERR_SPEC_REVIEW_GAP_NOTE_REQUIRED', // → SpecError：复核 failed 缺 gap_note（400）
  'ERR_SPEC_REVIEW_GOAL_NOT_REVIEWING', // → SpecError：goal 未处 auto_reviewing 复核拒收（409）
  'ERR_SPEC_REVIEW_KIND_INVALID', // → SpecError：复核对象档非法（400）
  'ERR_SPEC_ROADMAP_UNKNOWN', // → SpecError：roadmap slug/id 未命中（404）
  'ERR_SPEC_ROADMAP_TERMINAL', // → SpecError：completed roadmap 禁追加 milestone（409）
  'ERR_SPEC_MILESTONE_UNKNOWN', // → SpecError：milestone id 未命中或不属于该 roadmap（404）
  'ERR_SPEC_MILESTONE_PROJECT_MISMATCH', // → SpecError：挂链 milestone 跨 project（409）
  'ERR_SPEC_MOVE_ANCHOR_INVALID', // → SpecError：move 锚点非法（互斥/缺席/自指）（400）
  'ERR_SPEC_AC_INVALID', // → SpecError：ac_json 条目结构非法（400）
  'ERR_SPEC_AC_ADDRESS_UNKNOWN', // → SpecError：milestone 条目 address 指向缺席（400）
  'ERR_SPEC_CONFIRM_NOT_ACHIEVED', // → SpecError：验收确认前置不满足（聚合派生未达成）（409）
  'ERR_SPEC_INCLUDE_UNKNOWN', // → SpecError：query 族 include 未知值（封闭枚举外——400）
  // ── knowledge-worktree-multi-checkout §3（覆写保护——多检出归属 typed 拒绝码） ──
  'ERR_KNOWLEDGE_DIRTY_WORKTREE', // → KnowledgeDirtyWorktreeError：主检出存在未提交改动拒绝覆写（409；git 不可用放行不走此码）
] as const

export type ErrorCode = (typeof ERROR_CODES)[number]

/** RPC 边界错误序列化形状（Propagation Strategy：`{ code, message, data }`）。
 *  data = 结构化附载（workspaceId / projectId / 失败原因 / 处置结果等）；UI 按 code 映射状态。
 *  M2 三码持结构化 data 载荷（下方接口）；其余码 data 缺省或自由附载。
 *  causeStack = dev 生境（DSH_FORGE_DEV_PROFILE）专用：错误回包附原始栈（DevTools Network
 *  面板点开即得；app-observability 方案 6）——生产生境恒缺席（零税）。 */
export interface RpcErrorPayload {
  code: ErrorCode
  message: string
  data?: unknown
  causeStack?: string
}

/** ERR_DEPENDENCIES_UNMET data 载荷：claim 守卫前置未满足清单（自然键 + 当前状态） */
export interface UnmetDependency {
  slug: string
  localId: string
  taskStatus: TaskStatus
}

export interface DependenciesUnmetData {
  /** 未达终态 {completed, skipped} 的前置清单 */
  unmet: readonly UnmetDependency[]
}

/** ERR_CYCLE_DETECTED data 载荷：完整环路径（可达性 DFS 回报；db-schema B.5 形制
 *  「2.2 → T → 2.4 → 2.2」——有序节点列，首尾相接，节点 = 'slug/localId' 自然键复合呈现） */
export interface CycleDetectedData {
  cycle: readonly string[]
}

/** ERR_SUSPECTED_MOVE data 载荷：注册碰撞手工指引（删孤儿目录或改回原名；UI 错误条 + 指引留场） */
export interface SuspectedMoveData {
  /** 同 flatten 主体·异 hash8 的既有（孤儿）目录 */
  existingDir: string
  /** 本次推导目录（拒绝发生在中央行落库之前——零副作用，未创建） */
  derivedDir: string
  /** 手工处置指引文案（认领对话框 = M3） */
  guidance: string
}

/** ERR_TEST_EVIDENCE_REQUIRED data 载荷：AC 证据缺席的验收清单（M3 Interface 6——
 *  submitTask gate.test !== true 时逐行带回，错误信息含 AC 清单） */
export interface TestEvidenceRequiredData {
  /** 判据 AC 清单（tasks.ac_json 解码形原样带回） */
  acceptanceCriteria: readonly string[]
}

// ── worker-lean-execution S3：结构化提交机械门 data 载荷 ──

/** ERR_AC_NOT_MET data 载荷：逐项未达清单（criterion + evidence 原样带回） */
export interface AcNotMetData {
  /** met=false 的核验项（同序投影） */
  unmet: readonly { criterion: string; evidence?: string }[]
}

/** ERR_AC_CRITERIA_MISMATCH data 载荷：定义侧 vs 提交侧 criterion 镜像失配 */
export interface AcCriteriaMismatchData {
  /** tasks.ac_json 定义侧清单（同序） */
  expected: readonly string[]
  /** 提交面 acceptanceCriteria[].criterion 清单（同序） */
  actual: readonly string[]
}

/** ERR_FILES_UNION_MISMATCH data 载荷：files ≠ created ∪ modified 失配三方原样带回 */
export interface FilesUnionMismatchData {
  files: readonly string[]
  created: readonly string[]
  modified: readonly string[]
}

/** ERR_BUG_RECURRENCE_INVALID data 载荷：弱引用格式非法的 recurrenceOf 原值（trim 后） */
export interface BugRecurrenceInvalidData {
  recurrenceOf: string
}

/** ERR_BUG_PROJECT_KEY_REQUIRED data 载荷：归属键派生失败的项目 id（I5 拒写零副作用） */
export interface BugProjectKeyRequiredData {
  projectId: string
}

/** ERR_BUG_RECURRENCE_DANGLING data 载荷：悬空前驱引用（挂链拒写零副作用） */
export interface BugRecurrenceDanglingData {
  /** 指向不存在 bug 的 recurrenceOf 值 */
  recurrenceOf: string
}

// ── bug-ledger-post-registration-revision：updateBug/close 写径 data 载荷 ──

/** ERR_BUG_RECURRENCE_CYCLE data 载荷：updateBug 改向将成环的本条 bug_id 与改向目标原值 */
export interface BugRecurrenceCycleData {
  bugId: string
  recurrenceOf: string
}

/** ERR_BUG_CLOSE_KIND_REQUIRED data 载荷：closed 携带的非法/缺席 closeKind 原值 */
export interface BugCloseKindRequiredData {
  closeKind?: string
}

/** ERR_BUG_DUPLICATE_OF_INVALID data 载荷：close_kind=duplicate 的 duplicate_of 违约原值与违约类 */
export interface BugDuplicateOfInvalidData {
  duplicateOf: string
  reason: 'missing' | 'self' | 'dangling' | 'target-closed'
}

// ── loop-recurrence-hardening T4：覆盖声明闸门 data 载荷 ──

/** ERR_BUG_COVERAGE_DECLARATION_REQUIRED data 载荷：协议缺席段清单（declaration=覆盖声明段、anchor=报告锚行） */
export interface BugCoverageDeclarationRequiredData {
  /** 被拒回填的 bug */
  bugId: string
  /** 缺席段清单（protocol 段枚举——两段独立 presence 判定） */
  missing: readonly ('declaration' | 'anchor')[]
}

/** ERR_BUG_COVERAGE_ANCHOR_INVALID data 载荷：登记的锚字符串 + 解析后的绝对路径（卷宗正本不在场） */
export interface BugCoverageAnchorInvalidData {
  /** 被拒回填的 bug */
  bugId: string
  /** fix_approach anchor: 行登记的锚字符串原样 */
  anchor: string
  /** 预检解析后的绝对路径（相对锚经项目根 wsPath 解析） */
  resolved: string
}

// ── forge-verification-hardening 机械⑤：submitTask 强制域取证声明校验兜底 data 载荷 ──

/** ERR_BEFORE_SUCCESSOR_INVALID data 载荷：before 后继不可挂边（task-pause-primitive §2.1——
 *  哪个后继什么态 + 结构化下一步处置：in_progress → pauseTask 先暂停；interrupted → human
 *  通道；completed/skipped/rejected → terminal 改选未终态后继） */
export interface BeforeSuccessorInvalidData {
  readonly projectId: string
  readonly taskRef: TaskRef
  readonly taskStatus: TaskStatus
  readonly action: 'pauseTask' | 'human' | 'terminal'
}

/** ERR_RUNTIME_EVIDENCE_REQUIRED data 载荷：强制域判定的运行期装配面声明清单（原样带回） */
export interface RuntimeEvidenceRequiredData {
  /** 提交面 runtimeSurface 声明（强制域判据输入——就高不就低判定后的面清单） */
  faces: readonly string[]
}

// ── loop-phase-gate B1：阶段门 + block_source 状态守卫 data 载荷 ──

/** ERR_PHASE_GATE_UNSETTLED data 载荷：fresh-claim 容器阶段门未收口（链上未终态 I 卡清单——agent 可据以推进） */
export interface PhaseGateUnsettledData {
  readonly projectId: string
  readonly taskRef: TaskRef
  /** 被门任务的容器 slug（feature | proposal） */
  readonly containerSlug: string
  /** 链上未终态 I 卡清单（自然键 + 当前状态； unsettled = 链集合 I 且状态 ∉ {completed, skipped}） */
  readonly unsettled: readonly UnmetDependency[]
}

/** ERR_BLOCK_SOURCE_IN_PROGRESS data 载荷：block_source 对在飞源（taskStatus 恒 'in_progress'） */
export interface BlockSourceInProgressData {
  readonly projectId: string
  readonly taskRef: TaskRef
  readonly taskStatus: 'in_progress'
}

/** ERR_BLOCK_SOURCE_TERMINAL data 载荷：block_source 对终态源（completed | skipped | rejected） */
export interface BlockSourceTerminalData {
  readonly projectId: string
  readonly taskRef: TaskRef
  readonly taskStatus: TaskStatus
}
