// M2 forge 四域 DTO 与方法签名（tech-design §Interface 1–5 逐项对照，不自行增删方法；
// 载荷映射键 = channels.ts 族常量键——三处一体的 DTO 侧落点）。字段形状依据
// design/schema.sql 七域表（SQLite INTEGER 0/1 → boolean，TEXT ISO-8601 → string，
// *_json 列 → 解码形）与 Cross-Layer Data Map。身份双轨（2026-10-06 用户裁决）：
// taskId = tasks.id（uuid 代理主键——FK/前端/RPC 引用锚，slug 改名零级联）；
// TaskRef = { slug; localId }（agent 自然键，UNIQUE(slug, local_id) 查捞）——
// TaskSnapshot/TaskCard/TaskDetail 恒含 { taskId, slug, localId }。
// M3（1.1）：容器双轨容器化改写（featureSlug 族 → source: ContainerRef 族——Interface 1）+
// mode 词汇 + tasks.mode 快照/ac_json 快照面 + main_session 砍除 + 提案域三新面
// （setProposalMode/listProposalDocs/supersededBy 谱系）+ forgeSettings 服务签名 +
// ForgePluginEvent 事件两层联合（Interface 3）。
// 定位铁律：纯类型与纯常量，零逻辑零依赖。
import type { ForgeEventChannel } from '../channels.js'
import type { ErrorCode, UnmetDependency } from '../errors.js'
import type {
  FeatureStatus,
  ProposalStatus,
  TaskStatus,
  TaskType,
} from '../labels.js'
import type { BugStatus } from './bugs.js'
import type {
  BugCard,
  BugCommitFile,
  BugCommitFilesQuery,
  BugFileDiffQuery,
  ListBugsQuery,
} from './bugs.js'
import type { ProjectService } from './project.js'

// ─────────────────────────── 词汇与枚举（schema 单源对齐） ───────────────────────────

/** 任务自然键（agent 面输入 = slug + localId 两显式参；dispatchPrompt TASK_ID 与界面展示 = 'slug/localId'） */
export interface TaskRef {
  /** 容器 slug（M3：feature 或 proposal 目录名；slug 列 ≡ 容器 slug——服务不变量 + validateFeatureTasks 断言） */
  slug: string
  /** 容器内局部键（混合分配 §6-35⑦：常规数值顺延 / fix-N·disc-N 动态前缀） */
  localId: string
}

/** M3 任务容器类型双值（tasks.source_kind CHECK 同词汇；容器 = feature 或 proposal） */
export const CONTAINER_KINDS = ['feature', 'proposal'] as const

export type ContainerKind = (typeof CONTAINER_KINDS)[number]

/**
 * 任务容器引用（M3 通用源头双列的 agent 面 DTO——Cross-Layer Data Map：
 * ContainerRef{kind,slug}（agent 面）/ sourceId（RPC 面））。kind 判别 + slug 承载；
 * 服务不变量：tasks.slug ≡ 解析出的容器 slug + source_id 必命中 kind 对应表
 * （多态引用无 DB FK——写入校验承载）。
 */
export interface ContainerRef {
  kind: ContainerKind
  /** 容器 slug（feature 目录名 / proposal slug——任务 slug 恒等值） */
  slug: string
}

/**
 * M3 模式词汇双值（proposals.mode CHECK expedition|blitz|NULL 与 tasks.mode 快照列共用；
 * 远征 = 全管线（提案→PRD→设计→任务分解）/ 突击 = 提案直挂任务直达）。
 * feature 容器恒 'expedition'（无列——成链门保证，裁决⑥）；tasks.mode = 创建时快照不回溯。
 */
export const MODES = ['expedition', 'blitz'] as const

export type Mode = (typeof MODES)[number]

/** tasks.priority CHECK 三值 */
export type TaskPriority = 'P0' | 'P1' | 'P2'

/** tasks.complexity CHECK 三值 */
export type TaskComplexity = 'low' | 'medium' | 'high'

/** task_records.verb 七值（TS 单源无 CHECK——§6-32③；append-only 行的动词面）。
 *  注：pauseTask 审计动词（task-pause-primitive）的词汇扩池随消费方任务落（timeline 标签穷举
 *  Record 同事务扩），本任务只落 PAUSE_TASK_TRANSITION 单源标签面。 */
export const TASK_RECORD_VERBS = [
  'add',
  'claim',
  'spawn',
  'submit',
  'transition',
  'updateTask',
  'auto-restore',
  'auto-block',
] as const

export type TaskRecordVerb = (typeof TASK_RECORD_VERBS)[number]

/**
 * pauseTask 转移边常量（task-pause-primitive §2——暂停原语的单一事实源标签面）：
 * 唯一合法转移 in_progress → suspended（agent 矩阵新边，仅 pauseTask / 循环恢复序列触发）；
 * reason 必带校验复用既有 ERR_REASON_REQUIRED（转移缘由空因拒绝——与 transitionTask 同语义），
 * 恢复批量转移 suspended → pending 由循环 resume 序以 'core' actor 调用（不入本常量面）。
 */
export const PAUSE_TASK_TRANSITION = {
  from: 'in_progress',
  to: 'suspended',
  verb: 'pause',
} as const

/** addTask before 参数后继状态守卫（task-pause-primitive §2.1——后继可挂边状态集）：
 *  pending/blocked/suspended 可挂；in_progress 显式拒绝并指路 pauseTask；interrupted 走 human 通道。 */
export const BEFORE_SUCCESSOR_ALLOWED_STATUSES = [
  'pending',
  'blocked',
  'suspended',
] as const

export type BeforeSuccessorAllowedStatus =
  (typeof BEFORE_SUCCESSOR_ALLOWED_STATUSES)[number]

/**
 * fix 链深上限（task-pause-primitive §2.2-3 单源收敛——原 core add.ts:70 与宿主
 * driver.ts TRIAGE_FIX_CHAIN_DEPTH_LIMIT 双常量漂移面收敛于此）。C6 用户裁决：≤6。
 */
export const FIX_CHAIN_DEPTH_LIMIT = 6

/**
 * task_records 循环来源标记列名（S3·R1——claim 记录持久痕迹的单点定义）：
 * claimTask 写入（ClaimTaskInput.loopSourced = true → 1）/ reconcileInterrupted 消费
 * （三重判据之②）；其余读面零感知——TaskRecordEntry 不投影本列。
 */
export const TASK_RECORD_LOOP_SOURCED = 'loop_sourced'

/** feature_records.verb 三值（TS 单源无 CHECK——M3 2.1；append-only 审计行的动词面）。
 *  三动词闭包伴随：register = registerFeature（含 2.2 成链内聚同事务调用）/
 *  transition = transitionFeature / doc-upsert = upsertFeatureDoc。 */
export const FEATURE_RECORD_VERBS = [
  'register',
  'transition',
  'doc-upsert',
] as const

export type FeatureRecordVerb = (typeof FEATURE_RECORD_VERBS)[number]

/** task_records.actor 三值（actor 由通道语境服务端推断——tool = 'plugin-tool'，RPC = 'ui'；输入面不收）。
 *  feature_records.actor 同词汇（schema CHECK 同三值——共享本类型单源）。 */
export type TaskActor = 'plugin-tool' | 'ui' | 'core'

/** task_edges.origin 三值（manual 人工声明 / fix-chain 派生链 / autoconfig 自动配置） */
export type TaskEdgeOrigin = 'manual' | 'fix-chain' | 'autoconfig'

/**
 * feature_documents.doc_kind 受控词汇（TS 单源无 CHECK——§6-23 行级开放：加类不加列，
 * 扩词汇 = 契约面变更）。目录约定七类 = docs/features/<slug>/ 下 prd·ui·design 三段文档。
 */
export const DOC_KINDS = [
  'prd-spec',
  'user-stories',
  'ui-functions',
  'tech-design',
  'er-diagram',
  'sql-schema',
  'page-map',
] as const

export type DocKind = (typeof DOC_KINDS)[number]

// ─────────────────────────── Interface 1：任务域（ctx.forgeTasks） ───────────────────────────

/** 质量门载荷（task_records.gate_json 同构：布尔四项 + coverage 小数） */
export interface TaskGateReport {
  compile: boolean
  fmt: boolean
  lint: boolean
  test: boolean
  /** 覆盖率小数（0–1；缺省 = 未度量） */
  coverage?: number
}

/**
 * AC 逐项核验结果（worker-lean-execution S3——task_records.ac_json 解码形，与 tasks.ac_json
 * 定义侧 string[] 镜像成对；criterion 与定义侧逐项对应——submit 交叉校验保镜像审计）。
 */
export interface TaskAcResult {
  /** 判据原文（= 定义侧 tasks.ac_json 同序同文项） */
  criterion: string
  /** 逐项核验结果（success ∧ 任一 false → 拒） */
  met: boolean
  /** 一行简要证明（用例/命令 + 结果；长输出落盘只带路径） */
  evidence?: string
}

/**
 * e2e 取证债声明（dispatch-loop-hardening 改进7——实现态部分结算）：success 结算携带 =
 * 实现+单测绿但真机 e2e 断言取证欠账，结算核据此自动生成独立 test-run 欠账任务
 * （依赖实现卡）——实现卡不再因取证欠账无限期 blocked。
 */
export interface TaskEvidenceDebt {
  /** 取证套件名（如 'e2e'） */
  suite: string
  /** 欠账断言覆盖的 spec 清单（正斜杠路径） */
  specs: string[]
  /** 欠账说明（缺什么取证、为何） */
  note?: string
}

/**
 * 真机取证证据声明（forge-verification-hardening 机械⑤——强制域结算证据路径）：success 结算
 * 携带 = 真机端到端取证已做（AGENTS 1.4 正本口径），与 evidenceDebt 二选一（并存 = 口径歧义拒）。
 */
export interface TaskRuntimeEvidence {
  /** 取证主交付面（最终消费者直接感知行为的运行面——多类交叉就高不就低选取） */
  face: string
  /** 取证工件清单（截图/日志/trace 路径——非空，留盘路径） */
  artifacts: string[]
  /** 取证方式与取证环境说明（可选） */
  note?: string
}

/**
 * 提交记录结构化字段（worker-lean-execution S3——task_records.record_fields_json 解码形；
 * keyDecisions/testsPassed/testsFailed/coverage/notes——从 summary 自由文本拆出的结构化面）。
 */
export interface TaskRecordFields {
  /** 关键决策（≤3 条独立数组） */
  keyDecisions?: string[]
  testsPassed?: number
  testsFailed?: number
  /** 覆盖率小数（0–1；与 gate.coverage 互补——口径同） */
  coverage?: number
  notes?: string
  /** e2e 取证债（改进7——实现态部分结算声明；读面经 TaskRecordEntry 投影） */
  evidenceDebt?: TaskEvidenceDebt
  /** 运行期装配面声明（机械⑤——强制域判定输入；缺省 = 未声明即豁免域） */
  runtimeSurface?: string[]
  /** 真机取证证据声明（机械⑤证据路径——与 evidenceDebt 二选一） */
  runtimeEvidence?: TaskRuntimeEvidence
  /** blocked 根因归类（T2——record_fields_json 解码形；旧行键缺席；triage 信号注入读面） */
  blockClassification?: TaskBlockClassification
}

/**
 * files_json v2 形制（worker-lean-execution S3——{created, modified} 分组消解双存储冗余；
 * 历史行旧扁平 string[] 读面归一——toTaskRecordEntry/actualFiles 双形制解码）。
 */
export interface TaskFilesPayload {
  created?: string[]
  modified?: string[]
}

/** tasks 行应用层形状（claim/transition 返回体；身份双轨恒含 taskId + slug + localId） */
export interface TaskSnapshot {
  /** uuid 代理主键（FK/前端/RPC 引用锚，恒稳定） */
  taskId: string
  slug: string
  localId: string
  /** 所属容器（M3 通用源头双列的行形状承载——feature 恒在；proposal = 突击直挂） */
  source: ContainerRef
  title: string
  /** 类型标签位（task-loop-expert-carried-tasks Goal #3）：有 expert 取 expert 键，无 expert 的旧任务取原 task_type 词表值 */
  taskType: string
  /**
   * 专家指派键（task_tasks.expert 列——专家档案键；NULL/空 = 旧任务键缺席，迁移不回填，
   * 派发走通用 worker 档）。
   */
  expert?: string
  taskStatus: TaskStatus
  /** 内容负载（Hard Rules/参照列表等自由文本，C11） */
  taskDesc?: string
  priority?: TaskPriority
  /** 如 '1-2h'（autoconfig 产出语义） */
  estimatedTime?: string
  /** --var 注入变量（vars_json 解码形） */
  vars?: Record<string, string>
  /** fix 链源（uuid 自引用，链深 ≤ 6；非 fix 任务缺省） */
  sourceTaskId?: string
  blockedReason?: string
  /** M3 创建时模式快照（容器 mode 的不可回溯快照；feature 容器恒 'expedition'；NULL = 键缺席） */
  mode?: Mode
  /** 验收清单（ac_json 解码形——submitTask AC 证据门判据；无 AC 任务键缺席） */
  acceptanceCriteria?: string[]
  breaking: boolean
  /** 覆盖率阈值小数；缺省 = 全局默认（三级优先） */
  coverage?: number
  complexity: TaskComplexity
  /** ISO-8601 */
  createdAt: string
  /** ISO-8601 */
  updatedAt: string
}

/** 前置摘要项（自然键 + 当前状态——列表副行「前置」与现状条「前置（键+当前状态）」共用） */
export interface TaskPrerequisiteSummary {
  slug: string
  localId: string
  taskStatus: TaskStatus
  /** 边来源（task-tools-card-query Goal #3——谁建的这条边；可选 = 读面逐步补选，仅 queryTask 前置节恒填） */
  origin?: 'manual' | 'fix-chain'
}

/**
 * 任务列表卡（概览任务子 tab 三视图共载体；副行承重字段：
 * 类型/优先级/实际耗时[completed]/前置摘要/挂接计数/fix 源标）。
 */
export interface TaskCard {
  taskId: string
  slug: string
  localId: string
  title: string
  /** 类型标签位（task-loop-expert-carried-tasks Goal #3）：有 expert 取 expert 键，无 expert 的旧任务取原 task_type 词表值 */
  taskType: string
  /** 专家指派键（task_tasks.expert 列；NULL/空 = 旧任务键缺席——迁移不回填）。 */
  expert?: string
  taskStatus: TaskStatus
  priority?: TaskPriority
  estimatedTime?: string
  /** 实际耗时毫秒（仅 completed；core 水化 = 首 claim → 末 submit 时差；缺时间/时差 ≤0 不显示——XhYm 格式化归 UI） */
  actualDurationMs?: number
  /** 前置摘要（自然键 + 当前状态） */
  prerequisites: TaskPrerequisiteSummary[]
  /** 挂接会话计数（links ∪ records 双源去重） */
  sessionCount: number
  /** fix 链源自然键（fix 源标；非 fix 任务缺省） */
  sourceTask?: TaskRef
  /**
   * 任务源（S2——run-tasks-host-command：无参 /run-dag-tasks 单查询枚举「尚有非终态任务的
   * 任务源」的 kind 判别面，feature + blitz 提案双轨）。可选 = 加性扩面（GUI/既有夹具零波及）；
   * core hydrateTaskCards（listTasks/taskGraph/taskDetail 三读面共用水化）恒填——
   * slug ≡ 容器 slug 服务不变量（任务 slug 恒等值），kind = 行 source_kind。
   */
  source?: ContainerRef
  /**
   * 所在容器的活循环标记（概览任务子 tab 容器下拉的缺省选中依据）：tasks.list 读面由
   * task-loop 水化——容器有活循环（含挂起中）时该容器每张卡携带；其余读面与无循环容器键缺席。
   */
  activeLoop?: ActiveLoopMark
}

/** 活循环标记（属主会话 + 挂起位——挂起中仍在活循环册） */
export interface ActiveLoopMark {
  /** 发起循环的会话 id */
  ownerSessionId: string
  /** 挂起中（等待裁决） */
  suspended: boolean
}

/** task_records 时间线项（append-only 行应用层形状；verb/from→to/reason/summary/gate/commit/digest） */
export interface TaskRecordEntry {
  verb: TaskRecordVerb
  fromStatus?: TaskStatus
  toStatus?: TaskStatus
  /** transition 与 blocked submit 必带（服务内校验） */
  reason?: string
  /** 执行摘要（keyDecisions 等自由文本） */
  summary?: string
  /** 实际改动文件清单（files_json 解码形·平铺并集——历史扁平行与新 {created,modified} 行两形制归一；正斜杠路径） */
  files?: string[]
  /** 新建文件分组（files_json v2 解码形——历史扁平行键缺席） */
  filesCreated?: string[]
  /** 修改文件分组（files_json v2 解码形——历史扁平行键缺席） */
  filesModified?: string[]
  /** AC 逐项核验结果（task_records.ac_json 解码形——与 tasks.ac_json 定义侧镜像成对；旧行键缺席） */
  acceptanceCriteria?: TaskAcResult[]
  /** 关键决策（record_fields_json 解码形——旧行键缺席；以下同族） */
  keyDecisions?: string[]
  testsPassed?: number
  testsFailed?: number
  /** 记录侧覆盖率小数（与 gate.coverage 互补） */
  coverage?: number
  notes?: string
  gate?: TaskGateReport
  commitHash?: string
  /** e2e 取证债（改进7——record_fields_json 解码形；旧行键缺席） */
  evidenceDebt?: TaskEvidenceDebt
  /** 运行期装配面声明（机械⑤——record_fields_json 解码形；旧行键缺席） */
  runtimeSurface?: string[]
  /** 真机取证证据声明（机械⑤证据路径——record_fields_json 解码形；旧行键缺席） */
  runtimeEvidence?: TaskRuntimeEvidence
  /** blocked 根因归类（T2——record_fields_json 解码形；旧行键缺席；triage 信号注入读面） */
  blockClassification?: TaskBlockClassification
  /** claim 简报指纹 sha-256 前 12 hex（全文 = dsh 子会话日志，§6-11） */
  digest?: string
  actor: TaskActor
  /**
   * claim = 派发会话 / submit·spawn = 执行会话（两形态混存，相异判勿前缀判型——S8；
   * spawn = worker 子会话诞生即记，claim 重入再派发时旧行保留、执行会话解析取最新行）
   */
  sessionId?: string
  /** ISO-8601 */
  createdAt: string
}

/** 挂接会话卡（sessionLinks：links ∪ records.session_id 双源分型——SC6③ 双源相异断言面） */
export interface SessionTaskLinkCard {
  taskId: string
  slug: string
  localId: string
  title: string
  taskStatus: TaskStatus
  sessionId: string
  /** link = task_session_links（派发会话，claim upsert-ignore 写）/ record = task_records.session_id（执行会话） */
  source: 'link' | 'record'
  /** 领取时间（ISO——task_session_links.created_at，claim 唯一写源；D34 ③ 加性可选读字段——record 源/旧读面缺省） */
  claimedAt?: string
}

/** 参考文档水化项（vars/taskDesc 声明锚点 → feature_documents ∪ proposals docRel 匹配；命中 = 链接态，未命中 = 置灰） */
export interface TaskDocRef {
  docRel: string
  /** true = 命中在册文档（链接态）；false = 置灰 */
  resolved: boolean
  /** 命中方标题（未命中缺省） */
  title?: string
}

/**
 * 任务容器水化摘要（M3 Interface 1：queryTask/taskDetail 增 container 水化——诊断两路消息
 * 数据源）。phase 仅 feature 容器（proposal 容器无相位域——derive 闭包按 source_kind 过滤）；
 * feature 容器 mode 恒 'expedition'，proposal 容器 = proposals.mode（NULL = 键缺席缺省占位）。
 */
export interface TaskContainerSummary {
  kind: ContainerKind
  slug: string
  title: string
  summary?: string
  mode?: Mode
  /** feature 相位（FeatureStatus 快照；proposal 容器键缺席） */
  phase?: FeatureStatus
}

/** 任务详情（抽屉载体；TaskCard 全量 + 深字段） */
export interface TaskDetail extends TaskCard {
  /** 容器水化（诊断消息数据源——Interface 1 taskDetail 增量） */
  container: TaskContainerSummary
  taskDesc?: string
  vars?: Record<string, string>
  /** 验收与覆盖率负载（覆盖率进度条；NULL = 全局默认） */
  coverage?: number
  complexity: TaskComplexity
  blockedReason?: string
  breaking: boolean
  /** ISO-8601 */
  createdAt: string
  /** ISO-8601 */
  updatedAt: string
  /** 执行时间线（按 record 自增序） */
  records: TaskRecordEntry[]
  /** 等我的人（后继摘要——恢复钩子反查面的读侧呈现） */
  waitingOnMe: TaskPrerequisiteSummary[]
  /** 挂接会话双源分型 */
  sessions: SessionTaskLinkCard[]
  /** 实际改动范围（files_json → commit 只读 git 查找回填；git 缺席/失败回退记录语——core 填） */
  actualFiles: string[]
  /** 人类面允许目标态（transitionTargets(current,'human') 同源纯函数——所见即所得零漂移） */
  allowedTransitions: TaskStatus[]
  /** 参考文档水化 */
  refs: TaskDocRef[]
}

/** validateFeatureTasks 违规类别（C8 五类检查——单 feature 子图口径） */
export type ViolationKind =
  | 'phase-invariant' // ① 派生不变量（feature_status ≡ derive(feature_documents, tasks)）
  | 'cycle' // ② 边集无环复核（写时增量校验的批量对照）
  | 'liveness' // ③ liveness 诊断（§6-8）
  | 'record-chain' // ④ 记录链完整性（in_progress 必有 claim / completed 必有 submit record）
  | 'topology' // ⑤ 拓扑可分层性（phase order 新形态）

/** 违规项 */
export interface Violation {
  kind: ViolationKind
  /** 人类可读描述（可断言可渲染） */
  message: string
  /** 涉事任务自然键（feature 级违规——如相位不变量——缺省） */
  taskRef?: TaskRef
}

/** validateFeatureTasks 返回体（一次只校验一个 feature 的任务子图——2026-10-06 用户裁决） */
export interface ValidateReport {
  violations: Violation[]
  checked: { featureSlug: string; tasks: number }
}

/** addTask 入参（fix 链走 sourceTask + blockSource：单事务同置源 blocked + auto-block 行 + 链深 ≤ FIX_CHAIN_DEPTH_LIMIT + 增量环校验）。
 *  M3 容器化（Interface 1）：featureSlug → source: ContainerRef——容器必须在场（服务不变量·
 *  多态引用无 DB FK，写入校验 source_id 必命中 kind 对应表）；tasks.mode = 容器 mode 创建时
 *  快照（feature 容器恒 'expedition'；proposal 容器取 proposals.mode·可 NULL——键缺席）。
 *  main_session 砍除（M3 裁决⑦：老 forge 形态约束残留·新形态零消费者）。
 *  loop-phase-gate 硬约束（设计 §1.1）：本 DTO 不含 e2e_attribution 标记字段（E2E_ATTRIBUTION_COLUMN
 *  列常量在 contracts labels.ts）——归因卡生成侧标记是机械事实，不可经 addTask 参数暴露；
 *  写入路径 = 归因卡生成点 addTask 返回后经任务存储句柄后置 UPDATE。 */
export interface AddTaskInput {
  projectId: string
  /** 任务容器（feature = 远征链分解 / proposal = 突击直挂） */
  source: ContainerRef
  title: string
  type: TaskType
  /** 专家键（expert 列写入；域动词不校验——必填与存在/启用校验只在 add_tasks/update_task 工具层） */
  expert?: string
  taskDesc?: string
  /** 验收清单（→ ac_json；submitTask AC 证据门判据——gate.test !== true 拒 ERR_TEST_EVIDENCE_REQUIRED） */
  acceptanceCriteria?: string[]
  priority?: TaskPriority
  estimatedTime?: string
  vars?: Record<string, string>
  /** 依赖的自然键 localId 清单（同容器前置声明——同容器边约束：task_edges 两端 source_id 相等） */
  dependsOn?: string[]
  /** 后继 localId 数组（task-pause-primitive §2.1 插入序：单事务建任务 + 给各后继置换补
   *  dependsOn 新边；后继状态守卫 BEFORE_SUCCESSOR_ALLOWED_STATUSES，in_progress 拒并指路 pauseTask） */
  before?: string[]
  /** fix 链源（--block-source 隐含谱系） */
  sourceTask?: TaskRef
  /** true = 源任务同事务置 blocked + 边（fix-N 分配） */
  blockSource?: boolean
  breaking?: boolean
  coverage?: number
  complexity?: TaskComplexity
}

/** addTask 返回体 */
export interface AddTaskResult {
  taskId: string
  slug: string
  localId: string
  /** 两级去重命中 = 任务级 fix 复用（既有行复用，零新建） */
  reused: boolean
  /** before 挂边命中的后继自然键清单（'slug/localId'——task-pause-primitive §2.1 插入序结果面；缺席 = 未携 before） */
  beforeSuccessors?: string[]
}

/**
 * updateTask 入参（主 agent 工具面新动词——宽字段面 partial 语义：给定的字段改写、未给字段不动）。
 * 定位口径同 queryTask/submitTask：TaskRef = slug + localId。状态门：pending/blocked/suspended
 * 可改（六锁定态拒——ERR_TASK_LOCKED）；dependsOn 改写仅作用于 manual 边（fix-chain/autoconfig
 * 派生边拒绝——ERR_TASK_EDGE_ORIGIN_LOCKED），复用 addTask 增量环校验拒环。
 */
export interface UpdateTaskInput {
  projectId: string
  /** 目标任务自然键（UNIQUE(slug, local_id) 查捞——未命中 ERR_TASK_NOT_FOUND） */
  taskRef: TaskRef
  title?: string
  type?: TaskType
  /** 专家键改写（校验同建卡口径——只在 update_task 工具层执行） */
  expert?: string
  priority?: TaskPriority
  estimatedTime?: string
  complexity?: TaskComplexity
  taskDesc?: string
  /** 验收清单（→ ac_json 整体覆写——submitTask AC 证据门判据随之更新） */
  acceptanceCriteria?: string[]
  /** --var 注入变量（vars_json 整体覆写） */
  vars?: Record<string, string>
  /** 依赖改写（manual 边整体置换：删旧 manual 边 → 增量环校验 → 插新 manual 边） */
  dependsOn?: string[]
  /**
   * manual 边增量追加（loop-phase-gate B1 白通道）：既有 manual/fix-chain/autoconfig 边一律不动
   * （零删除、锁边护栏不作用于此径）；元素 = 同容器前置 localId；重复追加幂等（INSERT OR IGNORE）。
   * 与 dependsOn 互斥——并存即输入契约拒绝（一次调用一个意图：整体置换 vs 增量追加语义歧义）。
   */
  dependsOnAppend?: string[]
}

/** updateTask 返回体（更新后任务快照——同 transitionTask 返回口径） */
export type UpdateTaskResult = TaskSnapshot

/**
 * claim 独占守卫目标（S1c 循环独占——claimTask 目标解析命中行投影给守卫判定）。
 */
export interface ClaimExclusivityTarget {
  sourceKind: ContainerKind
  slug: string
  localId: string
  taskStatus: TaskStatus
}

/**
 * 测试基线文档简报载荷（forge-test-boundary-gates 方案2——循环驱动器 claim 时对容器测试
 * 基线文档（proposals/<slug>/test-baseline.md 或 features/<slug>/test-baseline.md）做存在性
 * 检查后的两形态合成结果：在场 = 文档根锚定绝对路径 + 基线时点（文件 mtime——不解析文档
 * 内容）；缺席 = 兜底形态（文件缺席与 stat/IO 故障同形回落——fail-soft，检查故障不上抛）。
 * 缺席入参 = 机制关闭，简报零 TEST_BASELINE 行。
 */
export type TestBaselineBrief =
  | {
      readonly present: true
      readonly path: string
      readonly recordedAt?: string
    }
  | { readonly present: false }

/** claimTask 入参（M3 容器化：featureSlug? → source?: ContainerRef——容器限定盲选，缺省 = 全库） */
export interface ClaimTaskInput {
  projectId: string
  /** 显式重入（in_progress 幂等重入 = reclaimed；无 taskRef 盲选不领 in_progress——双 dispatcher 不双派发） */
  taskRef?: TaskRef
  /**
   * adopt 定向领取（S3——循环恢复径：接管任务源内既有 in_progress/interrupted 任务，
   * 忽略 session links——重启后主会话新 id 天然无 links，按 TaskRef 直查即接管语义；
   * 与 taskRef 互斥，在场时优先）。
   */
  adopt?: TaskRef
  /** 就绪选择限定容器（缺省 = 全库；dispatchPrompt 增容器语境行 SOURCE: feature|proposal slug） */
  source?: ContainerRef
  /** 派发会话（S8：exec.agent.session.id 可得；links upsert-ignore——宿主循环传主会话真实 id，GUI jump 零适配） */
  sessionId: string
  /**
   * 循环来源标记（S3——宿主循环领取 = true：claim 记录落持久痕迹
   * task_records.loop_sourced（TASK_RECORD_LOOP_SOURCED 单点定义），进程重启
   * reconcileInterrupted 判据；工具壳缺省 = 无标记——skill 路线幂等重入不受对账波及）。
   */
  loopSourced?: boolean
  /**
   * e2e 红灯基线清单（改进7——可选；循环入场前跑基线所得红灯 spec 路径，随 dispatchPrompt
   * E2E_BASELINE_RED 行递达 worker：基线红灯 ≠ 本任务回归，机械判定比对归因。
   * 缺席/空 = 机制关闭或基线全绿，简报零此行）。
   */
  e2eBaselineRedCases?: readonly string[]
  /**
   * 测试基线文档简报载荷（forge-test-boundary-gates 方案2——可选；循环驱动器 claim 时
   * 现查合成，随 dispatchPrompt TEST_BASELINE 行递达 worker：在场 = 路径 + 基线时点行，
   * 缺席 = 兜底行「无既有失败清单，遇失败默认按新回归上报」。缺席入参 = 机制关闭，
   * 简报零此行。IO 检查归驱动器侧——core 只收合成结果零 IO。）
   */
  testBaseline?: TestBaselineBrief
  /**
   * 效度比对检出根（disc 跟进——证据效度戳机械比对的当前效度域取数锚：worker/循环检出
   * worktree。缺席 = 当前效度域不可取 → 机制惰性不判（形态兼容））。
   */
  checkoutRoot?: string
  /**
   * 循环独占守卫（S1c——可选；外部 claim 传入，宿主循环自身的 loopSourced claim 不携带）。
   * 目标解析命中即判（单事务内、任何写入前）：放行 = 正常返回；拒绝 = 抛错（事务整体回滚
   * ——零状态残留）。claim 不上 RPC（Interface 7），回调形入参不外泄。
   * （方法签名形声明——契约层定位铁律「零逻辑」扫描面干净：纯类型声明，无逻辑载体词。）
   */
  exclusivityGuard?(target: ClaimExclusivityTarget): void
}

/** claimTask 返回体 */
export interface ClaimTaskResult {
  /** 无就绪任务 = null（Z1 出口信号——run-tasks 循环等待/收工判据；此时 dispatchPrompt='' digest=''） */
  task: TaskSnapshot | null
  /** 派发简报全文（人格段 + 三标签块；不入库——record 存 digest） */
  dispatchPrompt: string
  /** sha-256(dispatchPrompt) 前 12 hex */
  digest: string
  /** in_progress 幂等重入 = true（简报重合成，digest 新值） */
  reclaimed: boolean
  /** worker agent 级 persona（S2a 组成矩阵合成——spawn 链经 SubagentStartRequest.persona 落子会话 system 面；Z1 出口 = 空串） */
  persona: string
  /**
   * claim 链解析出的执行专家键（loop-card-task-context——任务变量 expert 路由单源，与
   * resolveExpertProfile 第二参同值；变量缺席/未用类型 = 缺省，程序段 persona 形态兼容）
   */
  expertKey?: string
}

/**
 * blocked 根因归类（T2 归类闸门——loop-recurrence-hardening 提案 §2.2）：worker 自报语义字段，
 * 程序只做 presence 校验与落库，永不判断归类真伪（2.7 职责切分）。
 */
export interface TaskBlockClassification {
  /** 归类：new-problem = 新问题｜same-family-recurrence = 同族复发 */
  kind: 'new-problem' | 'same-family-recurrence'
  /** 同族复发时建议携带：台账 recurrence 链前驱 bug_id（自报初判——链归属评审轮可纠） */
  recurrenceOf?: string
}

/**
 * 台账 recurrence 候选（T2 交叉校验——TasksVerbDeps 只读 face 返回形；tasks 域不 import
 * bugs 域，四域互禁不破）。chain = 候选所属复发链（链根 → 本条，'slug/localId' 不适用——
 * 呈现为 bug_id 链）。
 *
 * recurrence-signal-tiering 候选结构（core face 恒全量产出；字段 optional = 旧 face 消费方
 * 结构兼容——1.3 收紧）：终态过滤从 core 管线移除（全 fixed 链可产出候选，软动作全史视野），
 * 「链内有 open」下沉为消费侧触发分量（hasOpen）；计数 = 最长祖先径全边（fixed 段也计，
 * 分叉兄弟不计——不虚高）。八字段甄别口径（渐进式披露）：suspectedLocation 为甄别主判据，
 * containerSlug/lastSeenAt/recurrenceOf 判断家族新旧与链拓扑，减少逐条 getBug。
 */
export interface BugRecurrenceCandidate {
  bugId: string
  summary: string
  /** 候选所属复发链（时间正序，链根在前——呈现口径，与拦截计数分离） */
  chain: readonly string[]
  /**
   * 最长祖先径全边数（沿 recurrence_of 前驱回溯的边数，fixed/unresolved 段也计——
   * 取代 activeCount 活态口径；分叉兄弟径不计，同根多症状不虚高）。
   */
  fullEdgeCount?: number
  /** 链内有 open 成员（终态过滤移除后的独立触发分量——硬动作消费侧判据） */
  hasOpen?: boolean
  /** 本条 bug 当前状态（open/fixed/unresolved——全史视野下的候选状态标注） */
  status?: BugStatus
  /** 本条 errorType（缺席 = 登记时未归类） */
  errorType?: string
  /** 本条归属容器 slug（bugs.container_slug 列——归属过滤同一真源） */
  containerSlug?: string
  /** 本条 suspected 修复锚位置（甄别主判据——渐进式披露） */
  suspectedLocation?: string
  /** 本条最近活动时刻（updated_at——lastSeenAt 降序限幅基准） */
  lastSeenAt?: string
  /** 本条前驱指针（链拓扑判读；链根缺席） */
  recurrenceOf?: string
}

/**
 * errorType 聚合统计（recurrence-signal-tiering 聚合读法——investigate-bug 人工径 + triage
 * 量化判据双消费）：按 errorType 分组全史计数，lastSeenAt = 组内最新 updated_at。
 * 量化判据：total ≥ 3 ∧ open ≥ 1 = 「同族复发未根治」（escalate 佐证）。
 */
export interface BugErrorTypeAggregate {
  errorType: string
  total: number
  open: number
  fixed: number
  /** 组内最近 updated_at（ISO 时间戳） */
  lastSeenAt: string
}

/** T2 归类闸门应答增补（提示性负载——非拒绝；upgrade-hint = 同族复发升级提示，suspected-family = 疑似同族警示） */
export interface TaskRecurrenceAdvisory {
  kind: 'upgrade-hint' | 'suspected-family'
  message: string
  /** suspected-family 携带：命中的候选清单（含候选链） */
  candidates?: readonly BugRecurrenceCandidate[]
}

/** submitTask 入参（S3 结构化提交——老 forge record.json 形制回归） */
export interface SubmitTaskInput {
  projectId: string
  taskRef: TaskRef
  result: 'success' | 'blocked'
  /** blocked 必带（ERR_REASON_REQUIRED） */
  reason?: string
  /** success 必带（ERR_SUMMARY_REQUIRED）——一句话结果 */
  summary?: string
  /** 实际改动文件清单（正斜杠路径；缺省由 commit 只读查找回填；与分组并存时校验 files = created ∪ modified） */
  files?: string[]
  /** 新建文件分组（→ files_json v2 {created, modified}） */
  filesCreated?: string[]
  /** 修改文件分组（→ files_json v2 {created, modified}） */
  filesModified?: string[]
  /** AC 逐项核验结果（→ task_records.ac_json；criterion 与 tasks.ac_json 定义侧同序同文——交叉校验不符即拒；success ∧ 任一 met=false → 拒） */
  acceptanceCriteria?: TaskAcResult[]
  /** 结构化记录字段（→ record_fields_json） */
  keyDecisions?: string[]
  testsPassed?: number
  testsFailed?: number
  /** 记录侧覆盖率小数（与 gate.coverage 互补） */
  coverage?: number
  notes?: string
  gate?: TaskGateReport
  commitHash?: string
  /** e2e 取证债声明（改进7——success 专用：实现态部分结算，结算核自动生成欠账 test-run 任务） */
  evidenceDebt?: TaskEvidenceDebt
  /** 运行期装配面声明（机械⑤——强制域判定输入：交付物声明触达的运行面；清单外命中判据同入强制域） */
  runtimeSurface?: string[]
  /** 真机取证证据声明（机械⑤证据路径——与 evidenceDebt 二选一；强制域无此二者即拒） */
  runtimeEvidence?: TaskRuntimeEvidence
  /**
   * blocked 根因归类（T2 归类闸门——blocked 必带 ERR_BLOCK_CLASSIFICATION_REQUIRED；
   * → task_records.record_fields_json 结构化键 blockClassification，tasks 表零列改动）。
   */
  blockClassification?: TaskBlockClassification
  /** 执行会话（子会话——与 claim 的派发会话相异可判，SC6③） */
  sessionId: string
}

/** submitTask 返回体 */
export interface SubmitTaskResult {
  taskId: string
  status: TaskStatus
  /** 恢复钩子反查自动恢复的前置（前置全满足才 auto-restore；边不删） */
  restored: TaskRef[]
  /**
   * T2 归类闸门应答增补（提示性负载，非拒绝）：归类=同族复发 → upgrade-hint 升级提示；
   * 归类=新问题 ∧ scope 命中台账 recurrence 候选 → suspected-family「疑似同族」警示
   * （候选链在场，不硬拒——主会话裁决）。空/face 缺席 = 键缺席。
   */
  recurrenceAdvisories?: readonly TaskRecurrenceAdvisory[]
}

/** unblockTask 入参（blocked→pending 薄壳出口——仅 reason 一个裁决负载；零 gate/AC 结算面） */
export interface UnblockTaskInput {
  projectId: string
  taskRef: TaskRef
  /** 解除阻塞缘由（审计落 reason 列——必带，缺席/空白拒绝） */
  reason?: string
  /** 发起会话（审计归因——可缺省落 NULL） */
  sessionId?: string
}

/** unblockTask 返回体（submit 瘦身出参同形——零 restored：pending 不挂恢复钩子） */
export interface UnblockTaskResult {
  taskId: string
  status: 'pending'
}

/**
 * reconcileInterrupted 入参（S3——启动对账动词，implementation-blueprint §2/图 D）。
 * registryEmpty = 进程内循环登记表空判据（三重判据之③）：插件装配时点恒真（重启即空——
 * 图 D）；活循环在场 = false（在飞任务可能被活循环持有——不对账，零写入）。
 * source = 容器作用域（bug 6d98a275 循环启动径）：在场则只扫该容器（loop-start 时点他容器
 * 活循环可能在飞——全域扫描会误伤）；缺席 = 装配期全域径（登记表进程级恒空，行为同前）。
 */
export interface ReconcileInterruptedInput {
  projectId: string
  registryEmpty: boolean
  source?: { readonly kind: 'feature' | 'proposal'; readonly slug: string }
}

/** reconcileInterrupted 返回体（reconciled = 被真化 interrupted 的任务自然键——中断序 ascending） */
export interface ReconcileInterruptedResult {
  reconciled: TaskRef[]
  /**
   * 判定统计（bug 92d642c2 排查衍生——零命中不可判缺的可观测面）：inProgress = 判据①
   * 考察面行数（in_progress）；loopSourced = ①+② 命中数（最新 claim 行带循环来源标记）。
   * reconciled = loopSourced −（判据③ 短路）。缺席 = 旧实现兼容。
   */
  stats?: { readonly inProgress: number; readonly loopSourced: number }
}

/** transitionTask 入参（人工/机械共用转移面——UI/RPC 恒 taskId；提前校验 toStatus ∈ transitionTargets(current,'human')） */
export interface TransitionTaskInput {
  projectId: string
  taskId: string
  toStatus: TaskStatus
  /** 必带（→completed/skipped 同挂恢复钩子——与 submitTask 钩子同族，C3） */
  reason: string
  /** 审计 actor（缺省 'ui'——人类通道；循环自动化纠偏显式传 'core'，防机械纠偏误记人类通道） */
  actor?: TaskActor
}

/** queryTask 入参（agent 面——TaskRef 两显式参） */
export interface QueryTaskInput {
  projectId: string
  taskRef: TaskRef
  include?: {
    prerequisites?: boolean
    waitingOnMe?: boolean
    records?: boolean
    sessions?: boolean
  }
}

/** queryTask 返回体（未命中 → ERR_TASK_NOT_FOUND；四节按 include 门控；container 恒水化） */
export interface QueryTaskResult {
  task: TaskSnapshot
  /** 容器水化（诊断消息数据源——Interface 1 M3 增量） */
  container: TaskContainerSummary
  prerequisites?: TaskPrerequisiteSummary[]
  waitingOnMe?: TaskPrerequisiteSummary[]
  records?: TaskRecordEntry[]
  sessions?: SessionTaskLinkCard[]
}

/** validateFeatureTasks 入参（恒单 feature——批量语义归流程层） */
export interface ValidateFeatureTasksInput {
  projectId: string
  featureSlug: string
}

/** listTasks 查询（search = 服务端 core 过滤——中英双语标签常量匹配；IME 安全 = 前端仅更新内容区；
 *  M3 容器化：featureSlug? → source?: ContainerRef） */
export interface ListTasksQuery {
  projectId: string
  source?: ContainerRef
  /** 状态过滤 chips（空/缺省 = 全部） */
  statusFilter?: TaskStatus[]
  search?: string
  /**
   * active = 活跃优先 / created = 最新创建 / interrupted = 中断序（S3——updated_at 升序，
   * interrupted 行的 updated_at = 对账真化时刻；与 statusFilter:['interrupted'] 配对 =
   * 循环逐个恢复的「最早中断优先」数据面）
   */
  sort?: 'active' | 'created' | 'interrupted'
}

/** taskStats 查询（M3 容器化） */
export interface TaskStatsQuery {
  projectId: string
  source?: ContainerRef
}

/** taskStats 返回体（七态 chips 计数单源；0 计数禁用+淡化）。
 *  M3 增 unmetPending（pending ∧ 前置未全满足计数——单查询派生；dispatchTask 池快照数据源）。 */
export interface TaskStats {
  total: number
  byStatus: Record<TaskStatus, number>
  /** pending 且前置未全 ∈ {completed, skipped} 的任务数（池快照「等待」判据成分） */
  unmetPending: number
  /** pending 且被容器实现链阶段门持有（阶段门已退役——task-loop-expert-carried-tasks Goal #3；读数恒 0，字段为 UI/RPC 面兼容保留） */
  gatedPending: number
}

/** taskSettlements 查询（容器作用域 completed 任务结算面批量读——wave 快照聚合单批数据源） */
export interface TaskSettlementsQuery {
  projectId: string
  source: ContainerRef
}

/** taskSettlements 行（单 completed 任务的结算聚合——提交 hash 集 + fix 派生判别 + 取证债计数） */
export interface TaskSettlementRow {
  slug: string
  localId: string
  /** 类型标签位：有 expert 取 expert 键，无 expert 的旧任务取原 task_type 词表值 */
  taskType: string
  /** fix 链派生（source_task_id 在场——fixes_total 判别第二支） */
  fixDerived: boolean
  /** 该任务全部记录的非空 commit_hash（记录序保留——跨任务去重归消费面单源） */
  commitHashes: string[]
  /** 记录中 evidenceDebt 声明次数 */
  evidenceDebtCount: number
}

/** taskGraph 查询（M3 容器化：容器子图） */
export interface TaskGraphQuery {
  projectId: string
  source: ContainerRef
}

/** taskGraph 边（等待方 → 前置方；边持久不删——满足 = 读时派生） */
export interface TaskGraphEdge {
  taskId: string
  prerequisiteId: string
  origin: TaskEdgeOrigin
}

/** taskGraph 返回体（DAG/泳道渲染源） */
export interface TaskGraph {
  tasks: TaskCard[]
  edges: TaskGraphEdge[]
}

/** taskDetail 查询（UI/RPC 面恒 taskId） */
export interface TaskDetailQuery {
  projectId: string
  taskId: string
}

/** sessionLinks 查询（挂接 pill——sessionId → 单库解析：sessions → workspaces → path） */
export interface SessionLinksQuery {
  projectId: string
  sessionId: string
}

/** recordSpawn 入参（dispatchTask spawn 成功即记——执行会话事实诞生即入库） */
export interface RecordSpawnInput {
  projectId: string
  /** 任务 id（tasks.id 主键——claim 返回快照携带） */
  taskId: string
  /** worker 执行子会话 id（spawn 句柄对账锚——持久化单源） */
  sessionId: string
}

/** markE2eAttribution 入参（loop-phase-gate §2.9——归因卡生成侧标记写面） */
export interface MarkE2eAttributionInput {
  projectId: string
  /** 容器 slug（≡ 任务 slug 服务不变量） */
  slug: string
  /** addTask 返回的自然键 localId（生成点用返回体回填——不重解析） */
  localId: string
}

/** readUnsettledChain 入参（loop-phase-gate 评审收口——容器实现链未终态 I 卡清单读面；链集合判据单点在 core） */
export interface ReadUnsettledChainInput {
  projectId: string
  /** 容器引用（feature/proposal 双轨同形） */
  source: ContainerRef
}

/** readUnsettledChain 出参（载荷 = UnmetDependency 同形——PhaseGateUnsettledData.unsettled 一致口径） */
export interface ReadUnsettledChainResult {
  unsettled: readonly UnmetDependency[]
}

/** Interface 1：core · forge 任务域服务面（ctx.forgeTasks） */
export interface ForgeTasksService {
  /** tasks 行 + edges 行 + records 行单事务全成全败（增量环校验 + 两级去重 + 相位重算） */
  addTask(input: AddTaskInput): Promise<AddTaskResult>
  /** 守卫（依赖全 ∈ {completed, skipped}）+ 就绪选择（分支延续优先 → priority → 创建序）+ links + dispatchPrompt 合成 */
  claimTask(input: ClaimTaskInput): Promise<ClaimTaskResult>
  /**
   * spawn 审计（dispatchTask spawn 成功即记——verb='spawn'，from/to 空，actor='plugin-tool'，
   * session_id = worker 执行子会话 id）：执行会话事实的库侧单源（此前 submit 才首次落——
   * 进行中任务无执行会话行，⟞ 打开链只能账本父反查启发式）。零状态效应（不转移不重算相位）；
   * 未命中 ERR_TASK_NOT_FOUND。agent 面专用（dispatchTask 内部径），不入 RPC/tool 面。
   */
  recordSpawn(input: RecordSpawnInput): Promise<void>
  /**
   * E2E 归因卡生成侧标记（loop-phase-gate §2.9——CE-6 方案 A 写入径）：归因卡生成点
   * （plugin-forge issueAttributionCard）addTask 返回后调用——后置 UPDATE tasks.e2e_attribution = 1
   * （单点写；标记不经 addTask 参数暴露——硬约束见 AddTaskInput）。未命中 fail-loud
   * （ERR_TASK_NOT_FOUND——归因卡无标记等于无豁免）；幂等重写无害。必选面（bug 834d975d
   * 收口）：生成侧调用零可选链——面缺席 fail-loud（TypeError），不做形态兼容跳过。
   */
  markE2eAttribution(input: MarkE2eAttributionInput): Promise<void>
  /**
   * 容器实现链未终态非 fix 卡清单只读读面（bug a587123e 收口——链集合判据单点）：判据 =
   * local_id 非 fix-/disc- 前缀 ∧ 状态非终态（类型维度已退役——task-loop-expert-carried-tasks
   * Goal #3）。消费方（plugin-forge loop suspend 载荷）零第二实现、载荷零复制。
   */
  readUnsettledChain(
    input: ReadUnsettledChainInput,
  ): Promise<ReadUnsettledChainResult>
  /** 转移 + record(files/gate/commit) + 恢复钩子反查 + 相位重算 */
  submitTask(input: SubmitTaskInput): Promise<SubmitTaskResult>
  /** blocked→pending 出口（blocked-verdict-restore-primitive：转移 + 'unblock' 审计行 + 相位重算；不挂恢复钩子） */
  unblockTask(input: UnblockTaskInput): Promise<UnblockTaskResult>
  /**
   * 启动对账（S3 新动词——三重收敛判据：in_progress ∧ 最新 claim 记录带循环来源标记
   * ∧ 登记表空 → interrupted + transition 记录（reason=进程重启，actor='core'）；
   * skill 路线（记录无标记）不命中——幂等重入语义不变）。
   */
  reconcileInterrupted(
    input: ReconcileInterruptedInput,
  ): Promise<ReconcileInterruptedResult>
  /** 人类纠偏面（提前校验 + 与 submitTask 同族恢复钩子） */
  transitionTask(input: TransitionTaskInput): Promise<TaskSnapshot>
  /** 主 agent 修改面（宽字段 partial + 状态门 + dependsOn 增量环校验 + manual 边护栏 + updateTask 审计） */
  updateTask(input: UpdateTaskInput): Promise<UpdateTaskResult>
  /** agent 查询面（四节按 include 门控） */
  queryTask(input: QueryTaskInput): Promise<QueryTaskResult>
  /** 只读校验：单 feature 子图五类检查（发现面吸收对新入库 feature 逐个送校） */
  validateFeatureTasks(
    input: ValidateFeatureTasksInput,
  ): Promise<ValidateReport>
  /** 列表（search 中英双语标签匹配；副行承重字段水化） */
  listTasks(q: ListTasksQuery): Promise<TaskCard[]>
  /** 七态计数 */
  taskStats(q: TaskStatsQuery): Promise<TaskStats>
  /** 容器 completed 任务结算面批量读（wave 快照单批数据源——单查询聚合，替代逐任务 queryTask） */
  taskSettlements(q: TaskSettlementsQuery): Promise<TaskSettlementRow[]>
  /** feature 任务图（DAG/泳道） */
  taskGraph(q: TaskGraphQuery): Promise<TaskGraph>
  /** 任务详情（allowedTransitions/actualFiles/refs 水化） */
  taskDetail(q: TaskDetailQuery): Promise<TaskDetail>
  /** 挂接双源分型卡（links ∪ records.session_id） */
  sessionLinks(q: SessionLinksQuery): Promise<SessionTaskLinkCard[]>
  /**
   * 证据效度戳写侧（disc 跟进——结算时点机械落戳：任务证据位 resume.md 在盘才写
   * resume.validity.json sidecar（HEAD commit + 基线签名——重领时与当前效度域机械比对，
   * 漂移 = 证据 stale 强制重跑）。fail-soft 零抛；缺省 = 机制关闭（形态兼容）。
   */
  stampEvidenceValidity?(input: {
    projectId: string
    slug: string
    localId: string
    checkoutRoot: string
  }): void
}

// ─────────────────────────── Interface 2：feature 域（ctx.forgeFeatures） ───────────────────────────

/** registerFeature 入参 */
export interface RegisterFeatureInput {
  projectId: string
  /** 目录名自然键（UNIQUE；实践不可变） */
  slug: string
  title: string
  summary?: string
  /** 来源谱系（发现面扫描按 slug 回填；缺省 = 无提案来源） */
  proposalId?: string
}

/** transitionFeature 入参（人类纠偏面；reason 必带；非终态 → archived 放开——弃案与完成案同可收纳） */
export interface TransitionFeatureInput {
  projectId: string
  featureId: string
  toStatus: FeatureStatus
  reason: string
}

/** upsertFeatureDoc 入参（单事务内聚相位推进——登记即推进 §6-28：单调只进，技能无显式推相位面） */
export interface UpsertFeatureDocInput {
  projectId: string
  featureSlug: string
  docKind: DocKind
  /** 相对 forge_dir，正斜杠；可悬空（SC-branch 容错） */
  relPath: string
  summary?: string
}

/** listFeatures 查询 */
export interface ListFeaturesQuery {
  projectId: string
  search?: string
  sort?: 'active' | 'created'
}

/** listFeatureDocs 查询（fix-2：feature_documents 列举读面——概览 feature 子 tab 文档行数据源；
 *  行归属过滤归 UI（featureId 分组呈现），无 search 面） */
export interface ListFeatureDocsQuery {
  projectId: string
}

/** features 行应用层形状 */
export interface FeatureRow {
  featureId: string
  slug: string
  title: string
  featureStatus: FeatureStatus
  /** 一句话摘要（未来注入 agent 上下文） */
  summary?: string
  /** 来源谱系身份 FK（uuid） */
  proposalId?: string
  /** ISO-8601 */
  createdAt: string
  /** ISO-8601 */
  updatedAt: string
}

/** feature_documents 行应用层形状 */
export interface FeatureDocumentRow {
  featureId: string
  docKind: DocKind
  /** 相对 forge_dir，正斜杠；悬空容忍 */
  relPath: string
  summary?: string
  /** ISO-8601 */
  createdAt: string
  /** ISO-8601 */
  updatedAt: string
}

/** feature 列表卡（feature 子 tab 父行：任务七态分布 + 文档统计 + 谱系） */
export interface FeatureCard extends FeatureRow {
  /** 任务七态分布（概览 chips 与任务子 tab 同源口径） */
  byStatus: Record<TaskStatus, number>
  /** 文档统计（feature_documents 行数） */
  docCount: number
  /** 谱系水化（来源提案 slug；无提案来源缺省） */
  proposalSlug?: string
}

/** Interface 2：core · forge feature 域服务面（ctx.forgeFeatures） */
export interface ForgeFeaturesService {
  /** slug UNIQUE 冲突 → ERR_FEATURE_EXISTS */
  registerFeature(input: RegisterFeatureInput): Promise<FeatureRow>
  /** from≠to 校验同源（复用 ERR_INVALID_TRANSITION） */
  transitionFeature(input: TransitionFeatureInput): Promise<FeatureRow>
  /** 登记即推进（slug→id 服务内解析；doc_kind→phase 映射单调只进） */
  upsertFeatureDoc(input: UpsertFeatureDocInput): Promise<FeatureDocumentRow>
  /** 含七态分布/文档统计/谱系 */
  listFeatures(q: ListFeaturesQuery): Promise<FeatureCard[]>
  /** feature_documents 列举读面（fix-2：文档行浏览源；纯读零事件） */
  listFeatureDocs(q: ListFeatureDocsQuery): Promise<FeatureDocumentRow[]>
}

// ─────────────────────────── Interface 3：提案域（ctx.forgeProposals） ───────────────────────────

/** createProposal 入参（tool 专属——写动词不上 RPC；M3 增 mode 由创建技能透传溯源） */
export interface CreateProposalInput {
  projectId: string
  slug: string
  title: string
  /** proposal.md 相对 forge_dir（SC4 浏览锚点）；缺省 = 未挂文档 */
  relPath?: string
  status?: ProposalStatus
  /** 模式溯源（远征/突击；缺省 = NULL 占位——成链门按 NULL 边界处理） */
  mode?: Mode
  /** 承接链左列（飞轮改进链父提案 id；缺省 = 无承接。FK 校验指向存在提案） */
  parentProposalId?: string
}

/** transitionProposal 入参（M3 双面：tool + RPC（UF-1 人工裁决）——M2「tool 专属」纪律 drift 修订；
 *  裁决写 decided_at；toStatus='superseded' 必带 supersededBy） */
export interface TransitionProposalInput {
  projectId: string
  proposalId: string
  toStatus: ProposalStatus
  /** superseded 必带（目标提案 id 在场校验 → 写 proposals.superseded_by——UF-1 取代链数据面） */
  supersededBy?: string
  /** 承接链左列（飞轮改进链父提案 id；提供即写，缺席 = 保留既有。FK 校验指向存在提案） */
  parentProposalId?: string
}

/** transitionProposal 返回体（行 + 成链水化——toStatus=accepted ∧ mode='expedition' ∧ 无同链
 *  feature 时单事务内聚 registerFeature，返回 chained；mode='blitz'|NULL 不成链） */
export type TransitionProposalResult = ProposalRow & { chained?: FeatureRow }

/** setProposalMode 入参（M3 新·律三唯一正门·UI 专属 RPC——agent tool 面无模式改写动词（SC6 契约断言）） */
export interface SetProposalModeInput {
  projectId: string
  proposalId: string
  mode: Mode
  /** 说明必填（人工变更溯源——快照不回溯明示的审计面） */
  reason: string
}

/** listProposalDocs 查询（UF-1 提案文档区读——目录扫描·零状态零写径，文件系统为事实源） */
export interface ListProposalDocsQuery {
  projectId: string
  slug: string
}

/** 提案文档行（只读扫描 docs/proposals/<slug>/ 全部 .md——发现面同族；
 *  frontmatter 可选初值，fileName/relPath 恒有） */
export interface ProposalDocRow {
  fileName: string
  /** 相对 forge_dir，正斜杠 */
  relPath: string
  /** frontmatter 可选初值（缺席 = 键缺省） */
  title?: string
  status?: string
}

/** listProposals 查询 */
export interface ListProposalsQuery {
  projectId: string
  search?: string
  sort?: 'active' | 'created'
}

/** listDerivedProposals 查询（机械②承接链自联结读面——递归闭包） */
export interface ListDerivedProposalsQuery {
  projectId: string
  /** 承接链根提案 id */
  proposalId: string
}

/** proposals 行应用层形状（身份与名称分离——slug 可改名，关联走 id）。
 *  M3 增 mode（CHECK expedition|blitz|NULL——扫描吸收旧行 = NULL 缺省占位）与
 *  supersededBy（自引用 FK——取代链谱系）。 */
export interface ProposalRow {
  proposalId: string
  slug: string
  title: string
  proposalStatus: ProposalStatus
  /** 相对 forge_dir，正斜杠；悬空容忍 */
  relPath?: string
  author?: string
  /** 裁决时刻（→ accepted/rejected 写；打回/superseded 不改写） */
  decidedAt?: string
  /** 模式溯源（NULL = 键缺席缺省占位；人工变更走 setProposalMode 唯一正门） */
  mode?: Mode
  /** 取代链目标提案 id（superseded 转移写入；UF-1 谱系右列数据面） */
  supersededBy?: string
  /** 承接链左列（飞轮改进链父提案 id；NULL = 键缺席 = 无承接） */
  parentProposalId?: string
  /** ISO-8601 */
  createdAt: string
  /** ISO-8601 */
  updatedAt: string
}

/** 提案列表卡（提案子 tab 父行 = 行全量 + M3 taskCount（JOIN tasks 按 source_id 分组——
 *  容器 pill「有任务的提案」判据 + 提案谱系联读）；展开元数据由行字段+文档读承载） */
export type ProposalCard = ProposalRow & {
  /** 容器下任务数（成链 feature 同 slug 任务并入同计——容器维度口径） */
  taskCount: number
}

/** Interface 3：core · forge 提案域服务面（ctx.forgeProposals——M3 五法） */
export interface ForgeProposalsService {
  /** tool 写动词（M3 起不上 RPC 的仍仅 createProposal/addTask/submitTask 族） */
  createProposal(input: CreateProposalInput): Promise<ProposalRow>
  /**
   * 裁决转移（→ accepted/rejected 写 decided_at；M3 双面：tool + RPC）。
   * 成链分叉内聚（单事务）：accepted ∧ mode='expedition' ∧ 无同链 feature →
   * registerFeature（同名 slug/title/summary 继承/proposalId）+ feature_records(register)
   * → 返回 chained；mode='blitz'|NULL → 不成链（NULL 边界：先 setProposalMode）。
   */
  transitionProposal(
    input: TransitionProposalInput,
  ): Promise<TransitionProposalResult>
  /** 模式改写唯一正门（单事务只写 proposals.mode——tasks.mode 快照永不触碰；UI 专属） */
  setProposalMode(input: SetProposalModeInput): Promise<ProposalRow>
  listProposals(q: ListProposalsQuery): Promise<ProposalCard[]>
  /** 承接链自联结读面（机械②）：给定提案 id 递归查出其派生的全部改进提案（传递闭包，恒不含自身） */
  listDerivedProposals(q: ListDerivedProposalsQuery): Promise<ProposalRow[]>
  /** 提案文档区只读扫描（评审缺口#1 处置——零状态零写径） */
  listProposalDocs(q: ListProposalDocsQuery): Promise<ProposalDocRow[]>
}

// ─────────────────────────── Interface 4：工作区文档读域（ctx.forgeDocs） ───────────────────────────

/** read 入参 */
export interface ReadDocRequest {
  projectId: string
  /** 文档相对键（feature_documents ∪ proposals 的 rel_path；路径守卫：resolve 后必须 startsWith(canonical(forge_dir))——越界 ERR_DOC_PATH_INVALID） */
  docRel: string
}

/** read 返回体（悬空容忍：rel_path 可悬空——dangling 态只读缺省渲染） */
export interface DocContent {
  title?: string
  summary?: string
  /** markdown 全文（mermaid 段经文档 tab 分段渲染——md 段 MarkdownDoc / mermaid 段懒加载） */
  content: string
  /** resolve 后规范绝对路径（守卫通过者；悬空 = 库内 rel_path 原值） */
  canonicalPath: string
  /** true = 文件不在场（SC-branch：占位面，非错误） */
  dangling: boolean
}

/** Interface 4：core · forge 文档读域服务面（ctx.forgeDocs——纯读） */
export interface ForgeDocsService {
  read(q: ReadDocRequest): Promise<DocContent>
}

// ─────────────────────────── Interface 1（M3）：设置域（ctx.forgeSettings，provide ×1） ───────────────────────────

/** worker 推理档位四值（'default' = 默认值——不下发 effort，落 provider/模型自带默认档；
 * 其余三值 → agentOptions.reasoningEffort 直映射——设置三段与上游请求字段一对一。
 * 档位兼容 = 模型目录能力面（不同 provider/model 支持集不同）：设置侧按目录过滤可选值，
 * 派发侧目录已知且不支持时回落默认值——「无法兼容就不设置」） */
export const REASONING_LEVELS = ['default', 'low', 'medium', 'high'] as const

export type ReasoningLevel = (typeof REASONING_LEVELS)[number]

/** 可显式下发的推理档位（'default' 之外——workerAgentOptionsOf 输出面词汇） */
export type ReasoningEffortLevel = Exclude<ReasoningLevel, 'default'>

/**
 * worker 默认 LLM 三项。
 * @deprecated expert-squad-default-routing 起 forgeSettings.worker 硬切退役——机械读取径
 * 已删除（路由主权归 expert-squad 插件 Config：defaultAgentOptions / experts 条目）；类型
 * 面保留仅为旧 patch 残值反序列化兼容，存量配置静默失效（用户已裁硬切，不迁移）。
 */
export interface WorkerSettings {
  provider: string
  model: string
  reasoning: ReasoningLevel
}

/** 远程审批（手机远程）段——mobile-remote-approval fix-3 重启生效形态：开关写产品自有
 *  配置（官方 remote.settings 无 webserver 可写命名空间且拒绝运行期 rebind），宿主装配期
 *  （boot overlay webserver 行覆写）读之决定全卡绑定暴露，下次启动生效 */
export interface RemoteApprovalSettings {
  enabled: boolean
}

/** worktree 段——跨分支风险确认「不再提示」持久化（用户级一票：勾选确认后全项目
 *  的首条消息编排不再弹跨分支确认框，直通编排） */
export interface WorktreeSettings {
  crossBranchRiskDismissed?: boolean
}

/** 飞轮修正波次阈值默认值（机械⑦：修正波次 ≥ 阈值视为流程级 Blocker 强制 M5 复盘；
 *  settings 键缺席 = 默认值生效；无 UI，暂经文件/服务面配置） */
export const FLYWHEEL_REVIEW_WAVE_THRESHOLD_DEFAULT = 6

/** flywheel 段——飞轮修正波次阈值（机械③复盘派生时指标越阈判定的注入配置源）+
 *  评审自动修正轮数（reviewAutoFixRounds：settings 键缺席 = 默认 1；无 UI，暂经文件/服务面配置） */
export interface FlywheelSettings {
  reviewWaveThreshold?: number
  reviewAutoFixRounds?: number
}

/** reviewAutoFixRounds 默认值：未配置时取 1 */
export const FLYWHEEL_REVIEW_AUTO_FIX_ROUNDS_DEFAULT = 1

/** experts 段（类型职责迁移终态——task-loop-expert-carried-tasks Goal #3）：任务类型键退役，
 *  仅 triage 键目（处置代理非任务类型，专键覆盖其档案取用；缺键 = 预设 triage-analyst 生效）。 */
export interface ExpertsSettings {
  /** 覆盖映射（Partial——只列要改指的键；值 = ctx.experts 取用服务的专家键名） */
  mapping?: Partial<Record<'triage', string>>
}

/** forgeSettings.get 返回体（worker 段已退役：路由组装改经 experts 服务——见 WorkerSettings
 *  deprecated 注记；存储 = {userData}/forge-settings.json，路径经 boot overlay 注 core 行 config） */
export interface ForgeSettings {
  /** @deprecated 硬切退役（expert-squad-default-routing）——机械不再读取，残值静默失效 */
  worker?: WorkerSettings
  remoteApproval?: RemoteApprovalSettings
  worktree?: WorktreeSettings
  flywheel?: FlywheelSettings
  experts?: ExpertsSettings
}

/** forgeSettings.set 入参（分节覆写——只覆写携带的节、保留其余（core 读-改-写）；
 *  至少携带一节） */
export interface SetForgeSettingsInput {
  /** @deprecated 硬切退役（expert-squad-default-routing）——机械不再读取，勿写入新值 */
  worker?: WorkerSettings
  remoteApproval?: RemoteApprovalSettings
  worktree?: WorktreeSettings
  flywheel?: FlywheelSettings
  experts?: ExpertsSettings
}

/** Interface 1（M3）：core · forge 设置域服务面（ctx.forgeSettings——单写者 = core，
 *  UI 设置分区（RPC）与 dispatchTask（服务注入）同门消费；改完即生效无重启） */
export interface ForgeSettingsService {
  get(): Promise<ForgeSettings>
  set(input: SetForgeSettingsInput): Promise<void>
}

/** Interface 1（fix-bug）：core · forge bug 域服务面（ctx.forgeBugs——listBugs/commitFiles/
 *  fileDiff 为 RPC 读面；recordBug/resolveBug 两写径 = agent tool 专属，恒不上 RPC——
 *  channels.ts 面分治纪律）。commitFiles/fileDiff = fixed 证据的变更内容读面（只读 git
 *  show——主仓 cwd 跨 worktree 同对象库）。 */
export interface ForgeBugsService {
  listBugs(q: ListBugsQuery): Promise<BugCard[]>
  commitFiles(q: BugCommitFilesQuery): Promise<BugCommitFile[]>
  fileDiff(q: BugFileDiffQuery): Promise<{ diff: string }>
}

// ─────────────────────────── Interface 5：项目域扩展（ctx.forgeProjects，P1 五法不动） ───────────────────────────

/** deriveTaskStoreDir 入参（注册表单预检位——纯读；workspaceDir 为 canonical 化后路径） */
export interface DeriveTaskStoreDirRequest {
  workspaceDir: string
}

/** deriveTaskStoreDir 返回体（{tasksHome}/{flatten}@{hash8} 单源——SC2 位置单源） */
export interface DeriveTaskStoreDirResult {
  dir: string
}

/** Interface 5：ctx.forgeProjects M2 形状（P1 五法不动 + 派生行第六法；
 *  碰撞三态 = 本动词表单预检位 + 注册闭包复检，ERR_SUSPECTED_MOVE 在中央行落库之前抛出——零副作用） */
export interface ProjectServiceM2 extends ProjectService {
  deriveTaskStoreDir(
    q: DeriveTaskStoreDirRequest,
  ): Promise<DeriveTaskStoreDirResult>
}

// ─────────────────────────── Interface 6：桥事件信封（产品自有协议，零上游改动） ───────────────────────────

/** forge:events/tasks-changed 载荷（四域一切写动词闭包尾部 emitTasksChanged——同通道同载荷） */
export interface TasksChangedEvent {
  readonly projectId: string
}

/**
 * 桥事件信封（子 → 主单向推送：core 写动词闭包尾部 process.send 防护发送——direct 形态
 * IPC 缺席静默降级；run.ts child.on('message') event 分支 → DshHostHandle.onEvent →
 * main webContents.send → renderer 订阅重取，延迟上限 500ms）。
 * channel/payload 只读——扩消息变体 = 契约面变更（随 FORGE_EVENT_CHANNELS 同步）。
 */
export interface BridgeEventMessage {
  readonly type: 'event'
  readonly channel: ForgeEventChannel
  readonly payload: TasksChangedEvent
}

// ─────────────────────────── Interface 3（M3）：事件两层抽象 + 业务日志（产品自建总线） ───────────────────────────

/** task-claimed 载荷（claim 落定；dispatchDigest = task_records.claim 行双记指纹） */
export interface TaskClaimedPayload {
  /** 'slug/localId' 复合自然键（与 task_records 追溯键同口径） */
  taskKey: string
  /** 类型标签位（类型退役——有 expert 取 expert 键，无 expert 的旧任务取原 task_type 词表值） */
  taskType: string
  /** 容器模式快照（NULL = 键缺席） */
  mode?: Mode
  /** sha-256(dispatchPrompt) 前 12 hex（三层存放之指纹层） */
  dispatchDigest: string
}

/** task-spawned 载荷（driver spawn 落定——workerSessionId = 对账锚） */
export interface TaskSpawnedPayload {
  taskKey: string
  /** worker 子会话 id（追溯三键闭环：taskKey → digest → workerSessionId → 会话日志全文） */
  workerSessionId: string
  /** 收窄后的工具面（专家档案白名单 ∪ 管线必备集 + 全局拒绝集派生——类型矩阵已退役） */
  toolFilter: readonly string[]
  model: string
}

/** task-progress phase 词表（Phase 1 closed set——dispatchTask 自知里程碑 claimed → spawned → running → settled:reading → done:success | done:blocked，零新依赖） */
export type TaskProgressPhase =
  | 'claimed'
  | 'spawned'
  | 'running'
  | 'settled:reading'
  | 'done:success'
  | 'done:blocked'

/**
 * task-progress 载荷（两通道分工的留档通道：log 通道管实时看[内存态、无容器语义]，本事件经
 * 总线落 logs/<slug>.jsonl 耐久留档——信封带 slug 按容器归档；ts 双写使行载荷自含可读）。
 */
export interface TaskProgressPayload {
  /** 'slug/localId' 复合自然键（与 task-claimed 同口径） */
  taskKey: string
  phase: TaskProgressPhase
  /** epoch 毫秒（信封 ts 同值双写——jsonl 行脱离信封自含） */
  ts: number
}

/** task-submitted 载荷（worker 结算——AC gate 后） */
export interface TaskSubmittedPayload {
  taskKey: string
  outcome: 'success' | 'blocked'
  /** blocked 必带 */
  reason?: string
  commitHash?: string
}

/** task-worker-done 载荷（dispatcher 视角收工） */
export interface TaskWorkerDonePayload {
  taskKey: string
  workerSessionId: string
  outcome: 'success' | 'blocked'
  /** 执行时长毫秒 */
  durationMs: number
}

/** no-ready-task 载荷（Z1 收工信号——无任务字段，只记会话与语境） */
export interface NoReadyTaskPayload {
  /** 无任务事件归属语境（= 容器限定认领的 source_slug——context_slug 入参已退役；归属判定：事件带任务 → 任务容器 slug；无任务 → contextSlug） */
  contextSlug?: string
}

/** triage 决策封闭四动作（triage/decision.ts 解析器值域同源——越权动作在解析期拒；
 *  escalate = 上浮主会话（原 ask-user 改名——语义为上浮，非工具、不预设问用户）） */
export type TriageDecisionAction =
  | 'add-fix'
  | 'wait-external'
  | 'escalate'
  | 'split-remainder'

/** triage-decided 载荷（triage-progress-row 处置台账——新决策产出点，执行前） */
export interface TriageDecidedPayload {
  taskKey: string
  /** 处置尝试序号（1 起——上限 3 次/任务） */
  attempt: number
  /** 决策动作（封闭四动作） */
  action: TriageDecisionAction
  /** 决策理由（模型 note——复盘事实源） */
  note?: string
  /** 输入摘要（阻塞原因 + 处置历史） */
  inputDigest?: string
  /**
   * 处置子会话 id（回溯直达处置会话；缺席 = spawn 失败——台账行照记，失败径由
   * triage-outcome 的 failureReason 承载）
   */
  workerSessionId?: string
  /** 处置专家键（缺省 = 'triage-analyst'；缺席 = 程序段 persona 形态兼容） */
  expertKey?: string
}

/** triage-outcome 载荷（triage-progress-row 处置台账——执行回执，挂每次执行尝试点） */
export interface TriageOutcomePayload {
  taskKey: string
  attempt: number
  /** 执行结果（封闭四动作落地 + 失败径——escalate/wait-external 的 outcome = 上浮/记录等待动作本身） */
  outcome: TriageDecisionAction | 'failed'
  /**
   * 决策缓存重放标记（重放径不发 triage-decided、仅发 outcome——缺席 = 非重放，本次执行有
   * 同 attempt 的 decided 行在先）
   */
  replayed?: boolean
  /** 处置子会话 id（缺席 = spawn 失败） */
  workerSessionId?: string
  /** 处置专家键（缺席 = 程序段 persona 形态兼容） */
  expertKey?: string
  /** add-fix 径——「决策 → fix 任务 id」边（fix 任务最终结算由其自身任务事件同流可溯） */
  fixTaskKey?: string
  /** split-remainder 径——拆分后继任务键 */
  splitTaskKey?: string
  /** 失败原因（outcome='failed' 必带——重试失败径必发，复盘事实源关键组成） */
  failureReason?: string
}

/**
 * loop-state 载荷（循环状态持久化——追加进容器 dispatch.jsonl 的循环状态事件；
 * 重建径据此取最后一条恢复等待处理的登记）。verb/scenario/status 词表沿用
 * forge/progress 事件（插件侧单源表——lib 不复制值域，开放 string）。
 */
export interface LoopStatePayload {
  /** 循环动词（startup/suspend/finish-all/timeout/halt/stop——forge/progress verb 词表子集） */
  verb: string
  /** 场景码（{major}/{minor}——forge/progress scenario 词表，取值见写入时点表） */
  scenario: string
  /** 结果状态（running/completed/blocked/interrupted——forge/progress status 词表） */
  status: string
  /** 发起会话 id（循环 owner——重建时登记的归属会话） */
  ownerSessionId: string
  /** 接管会话集（认领时点的快照——重建时一并恢复） */
  takeoverSessions: readonly string[]
  /** 容器 slug（写者归属判定来源之一） */
  contextSlug: string
}

/**
 * loop-injection 载荷（状态日志——主 agent 实际看到的注入全文追加进容器 dispatch.jsonl；
 * 某会话渲染出的注入文本与上一次记录不同时记一条，文本未变不重复记，全文不截断）。
 */
export interface LoopInjectionPayload {
  /** 注入全文（不截断——渲染出口产出的最终文本） */
  text: string
  /** 渲染会话 id */
  sessionId: string
  /** 容器 slug（写者归属判定来源之一——取该会话首段命中登记的容器） */
  contextSlug: string
}

/**
 * loop-rebuild 载荷（状态日志——启动重建逐容器一条追加进容器 dispatch.jsonl）。
 */
export interface LoopRebuildPayload {
  /** 最后一条 loop-state 的 verb（容器无 loop-state 事件 = 空串） */
  verb: string
  /** 最后一条 loop-state 的 scenario（容器无 loop-state 事件 = 空串） */
  scenario: string
  /** 是否重建为等待处理的登记 */
  rebuilt: boolean
  /** 容器 slug（写者归属判定来源之一） */
  contextSlug: string
}

/**
 * loop-injection-fallback 载荷（状态日志——状态段渲染抛错走兜底时追加进容器
 * dispatch.jsonl；同时发 warn 诊断告警，含容器、会话与错误原文）。
 */
export interface LoopInjectionFallbackPayload {
  /** 渲染会话 id */
  sessionId: string
  /** 错误原文 */
  error: string
  /** 容器 slug（写者归属判定来源之一） */
  contextSlug: string
}

/**
 * loop-injection-sanitize 载荷（状态日志——实际值中的尖括号被净化时追加进容器
 * dispatch.jsonl；同时发 warn 诊断告警，含容器与被净化的行）。
 */
export interface LoopInjectionSanitizePayload {
  /** 被净化的行（净化告警正文——残留占位符定位与净化结果说明） */
  line: string
  /** 容器 slug（写者归属判定来源之一） */
  contextSlug: string
}

/** tool-error 载荷（forge tool 面 typed error） */
export interface ToolErrorPayload {
  verb: string
  code: ErrorCode
  message: string
}

/** proposal-created 载荷（…verb 级按需扩——初集七事件之一） */
export interface ProposalCreatedPayload {
  proposalId: string
  /** 创建时模式溯源（缺省 = 键缺席占位） */
  mode?: Mode
}

/**
 * 事件信封（一切事件共有——两层抽象的外层）：事件必从某会话发出，信封恒有 sessionId；
 * slug = 归属容器 slug（任务容器 / contextSlug / '_pool' 兜底——监听器归属判定的单源）。
 */
export interface ForgePluginEventEnvelope {
  /** epoch 毫秒 */
  ts: number
  sessionId: string
  slug: string
}

/** 事件判别联合内型（type 判别 + 载荷——exhaustive；verb 级按需扩零迁移；triage-progress-row 顺延两台账事件） */
export type ForgePluginEventVariant =
  | { type: 'task-claimed'; payload: TaskClaimedPayload }
  | { type: 'task-spawned'; payload: TaskSpawnedPayload }
  | { type: 'task-progress'; payload: TaskProgressPayload }
  | { type: 'task-submitted'; payload: TaskSubmittedPayload }
  | { type: 'task-worker-done'; payload: TaskWorkerDonePayload }
  | { type: 'no-ready-task'; payload: NoReadyTaskPayload }
  | { type: 'tool-error'; payload: ToolErrorPayload }
  | { type: 'proposal-created'; payload: ProposalCreatedPayload }
  | { type: 'triage-decided'; payload: TriageDecidedPayload }
  | { type: 'triage-outcome'; payload: TriageOutcomePayload }
  | { type: 'loop-state'; payload: LoopStatePayload }
  | { type: 'loop-injection'; payload: LoopInjectionPayload }
  | { type: 'loop-rebuild'; payload: LoopRebuildPayload }
  | { type: 'loop-injection-fallback'; payload: LoopInjectionFallbackPayload }
  | { type: 'loop-injection-sanitize'; payload: LoopInjectionSanitizePayload }

/** ForgePluginEvent = 信封 × 事件内型（两层抽象；判别字段 = type——exhaustive switch 锚） */
export type ForgePluginEvent = ForgePluginEventEnvelope &
  ForgePluginEventVariant

/** 事件类型全集（初集八事件 + triage-progress-row 两台账事件——监听器落盘 logs/{slug}.jsonl 的行 type 值域） */
export const FORGE_PLUGIN_EVENT_TYPES = [
  'task-claimed',
  'task-spawned',
  'task-progress',
  'task-submitted',
  'task-worker-done',
  'no-ready-task',
  'tool-error',
  'proposal-created',
  'triage-decided',
  'triage-outcome',
  'loop-state',
  'loop-injection',
  'loop-rebuild',
  'loop-injection-fallback',
  'loop-injection-sanitize',
] as const

export type ForgePluginEventType = (typeof FORGE_PLUGIN_EVENT_TYPES)[number]

/**
 * spec → 任务循环交接事件的类型名（会话事件——写入方 task-loop，折叠识别方 spec 插件；
 * 与 'forge/progress'、'forge/spec' 同族）。不并入 FORGE_PLUGIN_EVENT_TYPES：那是
 * logs/{slug}.jsonl 台账行的 type 值域，会话事件是另一个值域。与官方会话事件类型的
 * 声明合并在插件侧做。
 */
export const SPEC_HANDOFF_EVENT_TYPE = 'forge/spec-handoff' as const

/** 交接事件载荷（spec 由已批准转入实现中时写入；slug = 转入实现中的 spec） */
export interface SpecHandoffEventPayload {
  readonly slug: string
}

/**
 * forge/schedule 编排事件的类型名（会话事件——写入方 task-loop，折叠识别方 task-loop
 * 投影 forgeSchedule；与 'forge/progress'、'forge/spec-handoff' 同族）。不并入
 * FORGE_PLUGIN_EVENT_TYPES：那是 logs/{slug}.jsonl 台账行的 type 值域，会话事件是
 * 另一个值域。与官方会话事件类型的声明合并在插件侧做。
 */
export const FORGE_SCHEDULE_EVENT_TYPE = 'forge/schedule' as const

/**
 * 编排事件载荷（链被创建 / 节点收口 / 清单更新 / 被停止时写入 owner 会话日志）——按
 * action 判别联合：created 与 updated 的 slugs 至少一项（min(1)——空清单视同非本域
 * 事件，投影层忽略）；node-done 携带单个收口节点 slug；stopped 的 slugs 保持宽松
 * （历史链读回兼容）。reason 仅 stopped 携带，值域：timeout | halted |
 * restart-unresumable | loop-stopped-by-user | schedule-stopped-by-command |
 * chain-completed。
 */
export interface ForgeScheduleCreatedEventPayload {
  readonly action: 'created'
  readonly chainId: string
  readonly slugs: readonly [string, ...string[]]
}

export interface ForgeScheduleNodeDoneEventPayload {
  readonly action: 'node-done'
  readonly chainId: string
  readonly slug: string
}

export interface ForgeScheduleUpdatedEventPayload {
  readonly action: 'updated'
  readonly chainId: string
  readonly slugs: readonly [string, ...string[]]
}

export interface ForgeScheduleStoppedEventPayload {
  readonly action: 'stopped'
  readonly chainId: string
  readonly slugs: readonly string[]
  readonly reason?: string
}

export type ForgeScheduleEventPayload =
  | ForgeScheduleCreatedEventPayload
  | ForgeScheduleNodeDoneEventPayload
  | ForgeScheduleUpdatedEventPayload
  | ForgeScheduleStoppedEventPayload

// ─────────────────────────── RPC 负载映射（键 = channels.ts 族常量键） ───────────────────────────

/** forge:tasks/* 请求负载（键 = TASKS_CHANNELS 键；写动词 add/claim/submit 不在此面——tool 专属） */
export interface TasksChannelRequests {
  transition: TransitionTaskInput
  query: QueryTaskInput
  validateFeatureTasks: ValidateFeatureTasksInput
  list: ListTasksQuery
  stats: TaskStatsQuery
  graph: TaskGraphQuery
  detail: TaskDetailQuery
  sessionLinks: SessionLinksQuery
}

/** forge:tasks/* 响应负载（键 = TASKS_CHANNELS 键） */
export interface TasksChannelResponses {
  transition: TaskSnapshot
  query: QueryTaskResult
  validateFeatureTasks: ValidateReport
  list: TaskCard[]
  stats: TaskStats
  graph: TaskGraph
  detail: TaskDetail
  sessionLinks: SessionTaskLinkCard[]
}

/** forge:features/* 请求负载（键 = FEATURES_CHANNELS 键） */
export interface FeaturesChannelRequests {
  register: RegisterFeatureInput
  transition: TransitionFeatureInput
  upsertDoc: UpsertFeatureDocInput
  list: ListFeaturesQuery
  listDocs: ListFeatureDocsQuery
}

/** forge:features/* 响应负载（键 = FEATURES_CHANNELS 键） */
export interface FeaturesChannelResponses {
  register: FeatureRow
  transition: FeatureRow
  upsertDoc: FeatureDocumentRow
  list: FeatureCard[]
  listDocs: FeatureDocumentRow[]
}

/** forge:settings/* 请求负载（键 = SETTINGS_CHANNELS 键——get 无参） */
export interface SettingsChannelRequests {
  get: void
  set: SetForgeSettingsInput
}

/** forge:settings/* 响应负载（键 = SETTINGS_CHANNELS 键——set 触发即忘，失败经 RpcErr 信封） */
export interface SettingsChannelResponses {
  get: ForgeSettings
  set: void
}

/** forge:docs/* 请求负载（键 = DOCS_CHANNELS 键；openExternal 主侧执行——先经桥校验路径在册） */
export interface DocsChannelRequests {
  read: ReadDocRequest
  openExternal: ReadDocRequest
}

/** forge:docs/* 响应负载（键 = DOCS_CHANNELS 键；openExternal = 触发即忘——失败经 RpcErr 信封） */
export interface DocsChannelResponses {
  read: DocContent
  openExternal: void
}

// ─────────────────────────── Interface 7（mobile-remote-approval）：远程受限面（forge:remote/*） ───────────────────────────

/** forge:remote/progress 查询（复用既有只读口径：statusFilter 透传 listTasks；排序恒 active——远程受限视图首屏 = 活跃优先） */
export interface RemoteProgressQuery {
  projectId: string
  /** 状态过滤 chips（空/缺省 = 全部） */
  statusFilter?: TaskStatus[]
}

/** forge:remote/progress 返回体（同层直读——TaskCard[] + 七态计数，零本地副本） */
export interface RemoteProgressSnapshot {
  tasks: TaskCard[]
  stats: TaskStats
}

/** 审批决策词汇（受限视图两动作；语义映射归官方 user-approval 面——allowed-once / rejected） */
export const REMOTE_APPROVAL_DECISIONS = ['allow', 'reject'] as const

export type RemoteApprovalDecision = (typeof REMOTE_APPROVAL_DECISIONS)[number]

/** forge:remote/approval 入参（审批动作转发——requestId = 官方 ApprovalRequestId 原样透传，产品不自持审批状态） */
export interface RemoteApprovalDecisionInput {
  /** 官方审批请求 id（user-approval ApprovalRequestId） */
  requestId: string
  decision: RemoteApprovalDecision
  /** 决策说明（可选，转审计 reason） */
  reason?: string
}

/** forge:remote/approval 返回体（forwarded=false = 官方审批面缺席/未接线——fail-soft，remote.session 先例同型） */
export interface RemoteApprovalForwardResult {
  forwarded: boolean
  /** forwarded=false 时携带缺席原因词（'unavailable'） */
  reason?: 'unavailable'
}

/** forge:remote/disconnect 返回体（revoked=false = 会话撤销缝缺席——fail-soft，boot 旧 child 同型） */
export interface RemoteDisconnectResult {
  revoked: boolean
}

/** forge:remote/* 请求负载（键 = REMOTE_CHANNELS 键） */
export interface RemoteChannelRequests {
  progress: RemoteProgressQuery
  approval: RemoteApprovalDecisionInput
  disconnect: null
}

/** forge:remote/* 响应负载（键 = REMOTE_CHANNELS 键） */
export interface RemoteChannelResponses {
  progress: RemoteProgressSnapshot
  approval: RemoteApprovalForwardResult
  disconnect: RemoteDisconnectResult
}

/** forge:projects/deriveTaskStoreDir 负载映射（P1 五法负载映射在 dto/rpc.ts；M2 扩族键单列——键 = PROJECTS_M2_CHANNELS 键） */
export interface ProjectsM2ChannelRequests {
  deriveTaskStoreDir: DeriveTaskStoreDirRequest
}

/** forge:projects/deriveTaskStoreDir 响应负载 */
export interface ProjectsM2ChannelResponses {
  deriveTaskStoreDir: DeriveTaskStoreDirResult
}
