// tasks 域 typed error 池。
// 容器语义 slug 化退役面：TasksFeatureNotFoundError / TasksProposalNotFoundError 随
// source_kind 对应表在场校验一并退役（slug = 通用执行容器弱引用，无容器主表可命中校验）；
// TaskNotFoundData 作用域字段 featureSlug → containerSlug。code 字面量沿用 contracts
// ERROR_CODES 词汇（跨 IPC 以 code 判别；类名/name 手写字面量）。
import type {
  AcNotMetData,
  TestEvidenceRequiredData,
} from '@dsh-forge/lib-api/errors'
import type { TaskRef } from '@dsh-forge/lib-api/dto/forge'
import type { TaskStatus } from '@dsh-forge/lib-api/labels'
import type { DiagEventPayload } from './types.js'

/** 校验面（Interface 10）：human = 八态 − 当前态；agent = 全部程序写入登记的边表；
 * tool = transition_task 工具面边矩阵（独立第三面）。
 * agent 面的写入点按「动作 + 目标」双键校验（state-machine.ts assertActionAllowed） */
export type TransitionFace = 'human' | 'agent' | 'tool'

/** ERR_INVALID_TRANSITION 附载 */
export interface InvalidTransitionData {
  readonly current: TaskStatus
  readonly to: TaskStatus
  readonly face: TransitionFace
  readonly allowed: readonly TaskStatus[]
  /** 动作标识——按「动作 + 目标」双键校验被拒时在场（allowed 即携带该动作的边的目标集） */
  readonly action?: string
}

export class InvalidTransitionError extends Error {
  readonly code = 'ERR_INVALID_TRANSITION' as const
  readonly data: InvalidTransitionData

  constructor(data: InvalidTransitionData) {
    const inProgressNote =
      data.face === 'tool' && data.current === 'in_progress'
        ? '（interrupted 仅经循环面——任务执行中，合法目标 suspended/interrupted 均须经循环面执行）'
        : ''
    const actionNote = data.action === undefined ? '' : `，动作 ${data.action}`
    super(
      `非法任务转移：${data.current} → ${data.to}（${data.face} 面${actionNote}）——合法目标 [${data.allowed.join(', ')}]${inProgressNote}`,
    )
    this.name = 'InvalidTransitionError'
    this.data = data
  }
}

export function isInvalidTransitionError(
  e: Error,
): e is InvalidTransitionError {
  return e instanceof InvalidTransitionError
}

/** ERR_TASK_NOT_FOUND 附载（uq_task_tasks_project_slug_local 查捞未命中） */
export interface TaskNotFoundData {
  readonly projectKey: string
  readonly taskRef?: TaskRef
  readonly taskId?: string
  /** 同容器前置/谱系解析的作用域（命中他容器同键任务亦按未命中拒——同容器边服务不变量） */
  readonly containerSlug?: string
}

export class TaskNotFoundError extends Error {
  readonly code = 'ERR_TASK_NOT_FOUND' as const
  readonly data: TaskNotFoundData

  constructor(data: TaskNotFoundData) {
    const where =
      data.taskRef !== undefined
        ? `${data.taskRef.slug}/${data.taskRef.localId}`
        : `id ${data.taskId ?? '?'}`
    super(
      `任务未命中：${where}（project ${data.projectKey}` +
        `${data.containerSlug === undefined ? '' : `，容器 ${data.containerSlug} 作用域`}）`,
    )
    this.name = 'TaskNotFoundError'
    this.data = data
  }
}

/** ERR_TASK_EXISTS 附载（定位键随冲突面：任务自然键 / manual 边复合键） */
export interface TaskExistsData {
  readonly projectKey: string
  readonly slug?: string
  readonly localId?: string
  readonly edge?: { readonly taskId: string; readonly prerequisiteId: string }
}

export class TaskExistsError extends Error {
  readonly code = 'ERR_TASK_EXISTS' as const
  readonly data: TaskExistsData

  constructor(data: TaskExistsData) {
    const where =
      data.edge !== undefined
        ? `边重复（${data.edge.taskId} ← ${data.edge.prerequisiteId}）`
        : `任务已存在：${data.slug ?? '?'}/${data.localId ?? '?'}`
    super(`${where}——UNIQUE 冲突（project ${data.projectKey}）`)
    this.name = 'TaskExistsError'
    this.data = data
  }
}

/** ERR_CYCLE_DETECTED 附载（完整环路径——'slug/localId' 复合自然键，首尾相接） */
export interface CycleDetectedPayload {
  readonly cycle: readonly string[]
}

export class CycleDetectedError extends Error {
  readonly code = 'ERR_CYCLE_DETECTED' as const
  readonly data: CycleDetectedPayload

  constructor(data: CycleDetectedPayload) {
    super(`检测到依赖环：${data.cycle.join(' → ')}`)
    this.name = 'CycleDetectedError'
    this.data = data
  }
}

/** ERR_CHAIN_DEPTH_EXCEEDED 附载（fix 链深 = fix_of_task_id 边数；新任务 = 源链长 + 1） */
export interface ChainDepthExceededData {
  readonly projectKey: string
  readonly containerSlug: string
  readonly chain: readonly string[]
  readonly depth: number
  readonly limit: number
}

export class ChainDepthExceededError extends Error {
  readonly code = 'ERR_CHAIN_DEPTH_EXCEEDED' as const
  readonly data: ChainDepthExceededData

  constructor(data: ChainDepthExceededData) {
    super(
      `fix 链深超限：新任务将处第 ${data.depth} 级（上限 ${data.limit}）——` +
        `链 ${data.chain.join(' → ')}，请人工介入（project ${data.projectKey}，容器 ${data.containerSlug}）`,
    )
    this.name = 'ChainDepthExceededError'
    this.data = data
  }
}

/** ERR_REASON_REQUIRED 附载（transitionTask/submitTask/unblockTask 空因同码跨动词） */
export interface TasksReasonRequiredData {
  readonly verb: 'transitionTask' | 'submitTask' | 'unblockTask'
}

export class ReasonRequiredError extends Error {
  readonly code = 'ERR_REASON_REQUIRED' as const
  readonly data: TasksReasonRequiredData

  constructor(data: TasksReasonRequiredData) {
    const detail =
      data.verb === 'submitTask'
        ? `blocked.reason — expected a non-empty string (required for result=blocked), got absent/empty; ` +
          `state the concrete blocker in blocked.reason and resubmit`
        : `reason — expected a non-empty string (required), got absent/empty; state the concrete reason and retry`
    super(`${data.verb}: ${detail}`)
    this.name = 'ReasonRequiredError'
    this.data = data
  }
}

/** ERR_DEPENDENCIES_UNMET 附载（claim 守卫前置未终态——data 带未满足清单） */
export interface DependenciesUnmetData {
  readonly unmet: readonly {
    slug: string
    localId: string
    taskStatus: TaskStatus
  }[]
}

export class DependenciesUnmetError extends Error {
  readonly code = 'ERR_DEPENDENCIES_UNMET' as const
  readonly data: DependenciesUnmetData

  constructor(data: DependenciesUnmetData) {
    super(
      `前置依赖未满足：${data.unmet.map((u) => `${u.slug}/${u.localId} ${u.taskStatus}`).join('; ')}` +
        `——满足集 {completed, skipped}`,
    )
    this.name = 'DependenciesUnmetError'
    this.data = data
  }
}

/** ERR_SUMMARY_REQUIRED 附载（success submit 空摘要） */
export interface TasksSummaryRequiredData {
  readonly verb: 'submitTask'
}

export class SummaryRequiredError extends Error {
  readonly code = 'ERR_SUMMARY_REQUIRED' as const
  readonly data: TasksSummaryRequiredData

  constructor(data: TasksSummaryRequiredData) {
    super(
      `${data.verb}: summary — expected a non-empty string (required for result=success), got absent/empty; ` +
        `give a one-line result sentence and resubmit`,
    )
    this.name = 'SummaryRequiredError'
    this.data = data
  }
}

/** ERR_TEST_EVIDENCE_REQUIRED（AC 任务 success 结算缺测试证据·data 带清单原样带回） */
export class TestEvidenceRequiredError extends Error {
  readonly code = 'ERR_TEST_EVIDENCE_REQUIRED' as const
  readonly data: TestEvidenceRequiredData

  constructor(data: TestEvidenceRequiredData) {
    super(
      `submitTask: gate.test — expected gate.test=true for tasks with acceptance criteria, got gate.test !== true; ` +
        `run the test gate until green, then resubmit with gate.test=true — acceptance criteria:\n` +
        `${data.acceptanceCriteria.map((ac) => `- ${ac}`).join('\n')}`,
    )
    this.name = 'TestEvidenceRequiredError'
    this.data = data
  }
}

/** ERR_AC_NOT_MET（success ∧ acceptanceCriteria 任一 met=false） */
export class AcNotMetError extends Error {
  readonly code = 'ERR_AC_NOT_MET' as const
  readonly data: AcNotMetData

  constructor(data: AcNotMetData) {
    super(
      `submitTask: ac_results[].met — expected true for every item, got ${data.unmet.length} item(s) met=false; ` +
        `collect per-item evidence for each unverified criterion and resubmit:\n` +
        data.unmet
          .map(
            (u) =>
              `- ${u.criterion}${u.evidence !== undefined ? `（证据：${u.evidence}）` : ''}`,
          )
          .join('\n'),
    )
    this.name = 'AcNotMetError'
    this.data = data
  }
}

/** ERR_AC_CRITERIA_MISMATCH（提交面 criterion 与定义侧镜像失配） */
export interface AcCriteriaMismatchData {
  readonly expected: readonly string[]
  readonly actual: readonly string[]
}

export class AcCriteriaMismatchError extends Error {
  readonly code = 'ERR_AC_CRITERIA_MISMATCH' as const
  readonly data: AcCriteriaMismatchData

  constructor(data: AcCriteriaMismatchData) {
    super(
      `submitTask AC 交叉校验失败：acceptanceCriteria[].criterion 须与任务定义侧逐项对应（条数与顺序一致、判据原文相同）——\n` +
        `定义侧：\n${data.expected.map((c) => `- ${c}`).join('\n')}\n` +
        `提交侧：\n${data.actual.map((c) => `- ${c}`).join('\n')}`,
    )
    this.name = 'AcCriteriaMismatchError'
    this.data = data
  }
}

/** ERR_AC_REQUIRED（建卡门——addTask/updateTask 零 AC 拒写；判据单源 = ac-predicate.ts） */
export interface AcceptanceCriteriaRequiredData {
  readonly verb: 'addTask' | 'updateTask'
  /** 谓词给出的不合格原因（「缺席或为空数组」/「第 N 条为空白」） */
  readonly reason: string
  /** updateTask 径携带被拒任务定位 */
  readonly taskRef?: TaskRef
}

export class AcceptanceCriteriaRequiredError extends Error {
  readonly code = 'ERR_AC_REQUIRED' as const
  readonly data: AcceptanceCriteriaRequiredData

  constructor(data: AcceptanceCriteriaRequiredData) {
    const where =
      data.verb === 'updateTask' && data.taskRef !== undefined
        ? ` for ${data.taskRef.slug}/${data.taskRef.localId}`
        : ''
    super(
      `${data.verb}${where}: acceptanceCriteria — expected a non-empty list of non-blank criteria ` +
        `(${data.reason}); a task without acceptance criteria cannot be created or updated — ` +
        `give at least one verifiable acceptance criterion`,
    )
    this.name = 'AcceptanceCriteriaRequiredError'
    this.data = data
  }
}

/** ERR_FIX_TASK_AC_REQUIRED（rescue fix 任务 success 零核销——②真实性门） */
export class FixTaskAcRequiredError extends Error {
  readonly code = 'ERR_FIX_TASK_AC_REQUIRED' as const

  constructor(data: { readonly verb: 'submitTask' }) {
    super(
      `${data.verb}: ac_results — expected a non-empty ac_results (per-criterion verification required for ` +
        `rescue fix tasks settling result=success — zero items = unverified), got 0; ` +
        `verify each criterion one-for-one and resubmit, or settle result=blocked to hand over via the fix chain`,
    )
    this.name = 'FixTaskAcRequiredError'
  }
}

/** ERR_DELIVERY_COMMIT_REQUIRED（success 结算申报了交付文件却不带 commit hash——
 * 结算真实性门：交付未提交即 completed，交付随工作区丢失或被后续任务夹带） */
export class DeliveryCommitRequiredError extends Error {
  readonly code = 'ERR_DELIVERY_COMMIT_REQUIRED' as const
  readonly data: { readonly files: readonly string[] }

  constructor(data: { readonly files: readonly string[] }) {
    super(
      `submitTask commit_hash — expected the commit containing the declared delivery files when settling ` +
        `result=success with files declared (created/modified), got none; files=${JSON.stringify(data.files)}; ` +
        `commit the declared files and resubmit with commit_hash (git rev-parse HEAD)`,
    )
    this.name = 'DeliveryCommitRequiredError'
    this.data = data
  }
}

/** ERR_FILES_UNION_MISMATCH（files 与 {created, modified} 并存且 files ≠ 并集） */
export interface FilesUnionMismatchData {
  readonly files: readonly string[]
  readonly created: readonly string[]
  readonly modified: readonly string[]
}

export class FilesUnionMismatchError extends Error {
  readonly code = 'ERR_FILES_UNION_MISMATCH' as const
  readonly data: FilesUnionMismatchData

  constructor(data: FilesUnionMismatchData) {
    super(
      `submitTask files 不一致：顶层 files 必须等于 created ∪ modified（消解双存储歧义）——` +
        `files=${JSON.stringify(data.files)} created=${JSON.stringify(data.created)} modified=${JSON.stringify(data.modified)}`,
    )
    this.name = 'FilesUnionMismatchError'
    this.data = data
  }
}

/** ERR_BEFORE_SUCCESSOR_INVALID（addTask before 后继状态守卫） */
export interface BeforeSuccessorInvalidData {
  readonly projectKey: string
  readonly taskRef: TaskRef
  readonly taskStatus: TaskStatus
  readonly action: 'pauseTask' | 'human' | 'terminal'
}

export class BeforeSuccessorInvalidError extends Error {
  readonly code = 'ERR_BEFORE_SUCCESSOR_INVALID' as const
  readonly data: BeforeSuccessorInvalidData

  constructor(data: BeforeSuccessorInvalidData) {
    const advice =
      data.action === 'pauseTask'
        ? '该任务 in_progress——先经 transition_task 将其转 suspended（to_status=suspended）再处置'
        : data.action === 'human'
          ? 'interrupted 任务不在 before 工具面——请走 human 通道（transitionTask）处置'
          : '后继已终态，插入无意义——请改选未终态后继'
    super(
      `before 后继不可挂边：${data.taskRef.slug}/${data.taskRef.localId} 当前 ${data.taskStatus}——${advice}` +
        `（project ${data.projectKey}）`,
    )
    this.name = 'BeforeSuccessorInvalidError'
    this.data = data
  }
}

/** ERR_RUNTIME_EVIDENCE_REQUIRED（逐档取证核对兜底门——多档为「且」，一条错误报齐未满足档位） */
export interface RuntimeEvidenceRequiredData {
  readonly faces: readonly string[]
}

export class RuntimeEvidenceRequiredError extends Error {
  readonly code = 'ERR_RUNTIME_EVIDENCE_REQUIRED' as const
  readonly data: RuntimeEvidenceRequiredData

  constructor(data: RuntimeEvidenceRequiredData) {
    super(
      `submitTask: evidence / evidence_debt — 未满足档位: [${data.faces.join(', ')}]；按档改法: ` +
        `internal-api → 补集成测试证据 / function → 补单元测试证据 / ui|public-api → 真机 evidence 或 evidence_debt` +
        `（集成/单元测试按项目测试文件规范声明，路径填 evidence.tiers.integration / evidence.tiers.unit 且须在 evidence.artifacts 中）`,
    )
    this.name = 'RuntimeEvidenceRequiredError'
    this.data = data
  }
}

/** ERR_EVIDENCE_TIER_NOT_IN_ARTIFACTS（结算门形状①——tiers 分组路径必须取自 artifacts） */
export interface EvidenceTierNotInArtifactsData {
  readonly paths: readonly string[]
  readonly artifacts: readonly string[]
}

export class EvidenceTierNotInArtifactsError extends Error {
  readonly code = 'ERR_EVIDENCE_TIER_NOT_IN_ARTIFACTS' as const
  readonly data: EvidenceTierNotInArtifactsData

  constructor(data: EvidenceTierNotInArtifactsData) {
    super(
      `submitTask: evidence.tiers — expected every evidence.tiers path to appear in evidence.artifacts, ` +
        `got path(s) not listed: [${data.paths.join(', ')}] not among artifacts [${data.artifacts.join(', ')}]; ` +
        `add the files to evidence.artifacts or drop them from evidence.tiers`,
    )
    this.name = 'EvidenceTierNotInArtifactsError'
    this.data = data
  }
}

/** ERR_EVIDENCE_DEBT_NOT_E2E_OBSERVABLE（欠账只对 ui / public-api 两档开放，其余档申报即拒） */
export interface EvidenceDebtNotE2eObservableData {
  readonly taskRef: TaskRef
  readonly faces: readonly string[]
}

export class EvidenceDebtNotE2eObservableError extends Error {
  readonly code = 'ERR_EVIDENCE_DEBT_NOT_E2E_OBSERVABLE' as const
  readonly data: EvidenceDebtNotE2eObservableData

  constructor(data: EvidenceDebtNotE2eObservableData) {
    super(
      `submitTask: evidence_debt — expected evidence_debt only for cards with an e2e-observable tier ` +
        `(ui / public-api), got evidence_debt on ${data.taskRef.slug}/${data.taskRef.localId} whose definition ` +
        `tiers hit neither: [${data.faces.join(', ')}]; a debt card asserts through the real-machine path, which ` +
        `this deliverable does not expose — attach evidence instead (integration tests are declared per the ` +
        `project testing convention via evidence.tiers.integration)`,
    )
    this.name = 'EvidenceDebtNotE2eObservableError'
    this.data = data
  }
}

/** ERR_EVIDENCE_DEBT_SPEC_NOT_E2E（evidence_debt.specs 指向非 e2e 执行树拒写） */
export interface EvidenceDebtSpecNotE2eData {
  readonly specs: readonly string[]
}

export class EvidenceDebtSpecNotE2eError extends Error {
  readonly code = 'ERR_EVIDENCE_DEBT_SPEC_NOT_E2E' as const
  readonly data: EvidenceDebtSpecNotE2eData

  constructor(data: EvidenceDebtSpecNotE2eData) {
    super(
      `submitTask: evidence_debt.specs — expected every spec to be an e2e journey in the e2e execution tree ` +
        `(e2e/ directory, Playwright *.spec.ts), got non-e2e path(s): [${data.specs.join(', ')}]; ` +
        `a vitest unit-test or source file is not real-machine evidence — either settle with evidence ` +
        `(evidence.artifacts archived on disk) instead, or rewrite evidence_debt.specs to point at the ` +
        `e2e journey spec that covers the changed path`,
    )
    this.name = 'EvidenceDebtSpecNotE2eError'
    this.data = data
  }
}

/** ERR_EVIDENCE_DEBT_SPEC_FILE_INVALID（欠账申报逐文件盘面校验不过——存在性 + slug 段命中） */
export interface EvidenceDebtSpecFileInvalidData {
  readonly slug: string
  readonly violations: readonly import('./evidence-debt-files.js').DebtSpecViolation[]
}

export class EvidenceDebtSpecFileInvalidError extends Error {
  readonly code = 'ERR_EVIDENCE_DEBT_SPEC_FILE_INVALID' as const
  readonly data: EvidenceDebtSpecFileInvalidData

  constructor(data: EvidenceDebtSpecFileInvalidData) {
    const reasonLine = (
      v: EvidenceDebtSpecFileInvalidData['violations'][number],
    ): string =>
      v.reasons
        .map((r) =>
          r === 'missing'
            ? '文件不存在（按检出根解析）'
            : `路径段未命中容器 slug（${data.slug}）`,
        )
        .join('；')
    super(
      `submitTask: evidence_debt.specs — expected every declared spec to exist in the project checkout ` +
        `and contain the source container slug as a path segment (segment equality, not substring); ` +
        `rejected files:\n${data.violations.map((v) => `- ${v.spec}: ${reasonLine(v)}`).join('\n')}`,
    )
    this.name = 'EvidenceDebtSpecFileInvalidError'
    this.data = data
  }
}

/** ERR_EVIDENCE_DEBT_CHECKOUT_ROOT_UNAVAILABLE（项目检出根解析不出——欠账申报无法核验，拒写不放行） */
export interface EvidenceDebtCheckoutRootUnavailableData {
  readonly taskRef: TaskRef
  readonly specs: readonly string[]
}

export class EvidenceDebtCheckoutRootUnavailableError extends Error {
  readonly code = 'ERR_EVIDENCE_DEBT_CHECKOUT_ROOT_UNAVAILABLE' as const
  readonly data: EvidenceDebtCheckoutRootUnavailableData

  constructor(data: EvidenceDebtCheckoutRootUnavailableData) {
    super(
      `submitTask: evidence_debt.specs — project checkout root unavailable (assembly seam ` +
        `resolveCheckoutRoot absent or returned empty) for ${data.taskRef.slug}/${data.taskRef.localId}; ` +
        `declared specs [${data.specs.join(', ')}] cannot be verified on disk — settlement refused, ` +
        `no read-bypass fallback; fix the assembly wiring (resolveWsPathAsync / resolveWsPath) and resubmit`,
    )
    this.name = 'EvidenceDebtCheckoutRootUnavailableError'
    this.data = data
  }
}

/** ERR_EVIDENCE_DEBT_CARD_AC_REQUIRED（欠账卡无验收判据不得结算 success） */
export interface EvidenceDebtCardAcRequiredData {
  readonly taskRef: TaskRef
}

export class EvidenceDebtCardAcRequiredError extends Error {
  readonly code = 'ERR_EVIDENCE_DEBT_CARD_AC_REQUIRED' as const
  readonly data: EvidenceDebtCardAcRequiredData

  constructor(data: EvidenceDebtCardAcRequiredData) {
    super(
      `submitTask: acceptance criteria — e2e debt card ${data.taskRef.slug}/${data.taskRef.localId} ` +
        `(context E2E_DEBT_SOURCE present) has no acceptance criteria, so a success settlement cannot be ` +
        `verified against anything; settle result=blocked instead, or first update the card to carry a ` +
        `real-machine acceptance criterion (run the path under test in the official host and archive forensic artifacts), ` +
        `then resubmit with matching ac_results`,
    )
    this.name = 'EvidenceDebtCardAcRequiredError'
    this.data = data
  }
}

/** ERR_TASK_LOCKED（updateTask 状态门） */
export interface TaskLockedData {
  readonly projectKey: string
  readonly taskRef: TaskRef
  readonly taskStatus: TaskStatus
}

export class TaskLockedError extends Error {
  readonly code = 'ERR_TASK_LOCKED' as const
  readonly data: TaskLockedData

  constructor(data: TaskLockedData) {
    super(
      `任务处锁定态 ${data.taskStatus}，不可改写（仅 pending/blocked/suspended 可改）——` +
        `${data.taskRef.slug}/${data.taskRef.localId}（project ${data.projectKey}）`,
    )
    this.name = 'TaskLockedError'
    this.data = data
  }
}

/** ERR_BLOCK_SOURCE_REQUIRED（blocked 源 + block_source 缺省） */
export interface BlockSourceRequiredData {
  readonly projectKey: string
  readonly taskRef: TaskRef
  readonly taskStatus: 'blocked'
}

export class BlockSourceRequiredError extends Error {
  readonly code = 'ERR_BLOCK_SOURCE_REQUIRED' as const
  readonly data: BlockSourceRequiredData

  constructor(data: BlockSourceRequiredData) {
    super(
      `源任务已 blocked：${data.taskRef.slug}/${data.taskRef.localId}——不带 block_source 的派生（disc 径）` +
        `不会建等待边，fix 完成无法恢复源。请补 block_source=true 建 fix 链（等待边 + auto-block；` +
        `fix 完成即恢复源）`,
    )
    this.name = 'BlockSourceRequiredError'
    this.data = data
  }
}

/** ERR_BLOCK_CLASSIFICATION_REQUIRED（blocked 结算根因归类闸门） */
export interface BlockClassificationRequiredData {
  readonly verb: 'submitTask'
}

export class BlockClassificationRequiredError extends Error {
  readonly code = 'ERR_BLOCK_CLASSIFICATION_REQUIRED' as const
  readonly data: BlockClassificationRequiredData

  constructor(data: BlockClassificationRequiredData) {
    super(
      `${data.verb}: blocked.kind — expected result=blocked to carry blocked.kind ` +
        `(root-cause classification), got no blocked.kind; ` +
        `set blocked.kind — same-family recurrence additionally carries blocked.recurrence_of ` +
        `with the ledger recurrence-chain predecessor bug_id`,
    )
    this.name = 'BlockClassificationRequiredError'
    this.data = data
  }
}

/** ERR_PHASE_GATE_UNSETTLED（claim fresh 径容器实现链阶段门未收口） */
export interface PhaseGateUnsettledData {
  readonly projectKey: string
  readonly taskRef: TaskRef
  readonly containerSlug: string
  readonly unsettled: readonly {
    slug: string
    localId: string
    taskStatus: TaskStatus
  }[]
}

export class PhaseGateUnsettledError extends Error {
  readonly code = 'ERR_PHASE_GATE_UNSETTLED' as const
  readonly data: PhaseGateUnsettledData

  constructor(data: PhaseGateUnsettledData) {
    super(
      `容器实现链阶段门未收口：${data.taskRef.slug}/${data.taskRef.localId} 需待容器实现链全部终态 ` +
        `（completed/skipped）后方可领取——链上未终态：\n` +
        `${data.unsettled.map((u) => `- ${u.slug}/${u.localId} ${u.taskStatus}`).join('\n')}\n` +
        `等待容器实现链收口；链卡死时走处置阶梯（transition_task/人工）` +
        `（project ${data.projectKey}，container ${data.containerSlug}）`,
    )
    this.name = 'PhaseGateUnsettledError'
    this.data = data
  }
}

/** ERR_BLOCK_SOURCE_IN_PROGRESS（block_source 对在飞源） */
export interface BlockSourceInProgressData {
  readonly projectKey: string
  readonly taskRef: TaskRef
  readonly taskStatus: 'in_progress'
}

export class BlockSourceInProgressError extends Error {
  readonly code = 'ERR_BLOCK_SOURCE_IN_PROGRESS' as const
  readonly data: BlockSourceInProgressData

  constructor(data: BlockSourceInProgressData) {
    super(
      `block_source 源任务正在执行：${data.taskRef.slug}/${data.taskRef.localId} 当前 in_progress——` +
        `先 transition_task(源任务, to_status=suspended) → 经 add_tasks 以 fix_of（block_source 为 true）建修复任务 → resume（project ${data.projectKey}）`,
    )
    this.name = 'BlockSourceInProgressError'
    this.data = data
  }
}

/** ERR_BLOCK_SOURCE_TERMINAL（block_source 对终态源） */
export interface BlockSourceTerminalData {
  readonly projectKey: string
  readonly taskRef: TaskRef
  readonly taskStatus: 'completed' | 'skipped' | 'rejected'
}

export class BlockSourceTerminalError extends Error {
  readonly code = 'ERR_BLOCK_SOURCE_TERMINAL' as const
  readonly data: BlockSourceTerminalData

  constructor(data: BlockSourceTerminalData) {
    super(
      `block_source 源任务已终态：${data.taskRef.slug}/${data.taskRef.localId} 当前 ${data.taskStatus}——` +
        `源已终态，改用 disc 径（不携 blockSource）或改选未终态源（project ${data.projectKey}）`,
    )
    this.name = 'BlockSourceTerminalError'
    this.data = data
  }
}

// ───────── plugin-task-loop 新增：batchAddTasks 批量校验拒绝面 + ERR_CONTAINER_SLUG_INVALID ─────────

/** addTask/batchAddTasks 容器 slug 形制拒绝（409）：裸 `fix-%` 前缀 slug——fix 判别单源化
 * （圆桌处方 5：fix 身份由 fix_of_task_id 列承载，slug 前缀冒用即身份歧义）。 */
export interface ContainerSlugInvalidData {
  readonly projectKey: string
  readonly slug: string
}

export class ContainerSlugInvalidError extends Error {
  readonly code = 'ERR_CONTAINER_SLUG_INVALID' as const
  readonly data: ContainerSlugInvalidData

  constructor(data: ContainerSlugInvalidData) {
    super(
      `容器 slug 形制非法：'${data.slug}'——裸 fix-% 前缀 slug 拒收（fix 判别单源 = fix_of_task_id 列，` +
        `slug 前缀冒用即身份歧义；project ${data.projectKey}）`,
    )
    this.name = 'ContainerSlugInvalidError'
    this.data = data
  }
}

/** batchAddTasks dry-run 收集制校验单项错误（{index, field, code, message, fixHint}） */
export interface BatchItemError {
  readonly index: number
  readonly field: string
  readonly code: string
  readonly message: string
  readonly fixHint: string
}

/** ERR_BATCH_INVALID（400/409 聚合信封——收集制校验失败，零落库） */
export interface BatchInvalidData {
  readonly projectKey: string
  readonly slug: string
  readonly errors: readonly BatchItemError[]
}

export class BatchInvalidError extends Error {
  readonly code = 'ERR_BATCH_INVALID' as const
  readonly data: BatchInvalidData

  constructor(data: BatchInvalidData) {
    super(
      `batchAddTasks 批量校验失败（${data.errors.length} 处——收集制全量回报，零落库）：\n` +
        data.errors
          .map(
            (e) =>
              `- [#${e.index}] ${e.field} ${e.code}: ${e.message}（${e.fixHint}）`,
          )
          .join('\n'),
    )
    this.name = 'BatchInvalidError'
    this.data = data
  }
}

/** ERR_TIERS_OUTSIDE_SPEC 附载（add_tasks 子集门——spec tiers 非空且任务档位越出其中；
 * message 单源：列 spec tiers 与越界档位——design §4「add_tasks 子集门」） */
export interface TiersOutsideSpecData {
  readonly specTiers: readonly string[]
  readonly offending: readonly string[]
}

export class TiersOutsideSpecError extends Error {
  readonly code = 'ERR_TIERS_OUTSIDE_SPEC' as const
  readonly data: TiersOutsideSpecData

  constructor(data: TiersOutsideSpecData) {
    super(
      `任务档位越出 spec 词表——spec tiers: [${data.specTiers.join(', ')}]，越界档位: [${data.offending.join(', ')}]`,
    )
    this.name = 'TiersOutsideSpecError'
    this.data = data
  }
}

export interface SpecGateUnmetData {
  readonly unmet: readonly {
    specSlug: string
    requiredStatus: string
    actualStatus: string
  }[]
  /** 触发门调用的任务身份（容器 slug + localId——挂起载荷不丢任务身份；装配面缺席时可选） */
  readonly taskRef?: { readonly slug: string; readonly localId: string }
}

export interface SpecGateStatusInvalidData {
  readonly specSlug: string
  readonly requiredStatus: string
}

/** spec_gate 声明的 requiredStatus 越出 spec 状态词表（typo = 输入错误信号，fail-loud 而非永不满足） */
export class SpecGateStatusInvalidError extends Error {
  readonly code = 'ERR_SPEC_GATE_STATUS_INVALID' as const
  readonly data: SpecGateStatusInvalidData

  constructor(data: SpecGateStatusInvalidData) {
    super(
      `spec 前置门 requiredStatus 越出 spec 状态词表（add_tasks context 解析期拒绝）：` +
        `spec=${data.specSlug} requiredStatus=${data.requiredStatus}` +
        `——合法值域见 SpecStatus 七态（draft/awaiting_approval/approved/in_progress/awaiting_acceptance/completed/discarded）`,
    )
    this.name = 'SpecGateStatusInvalidError'
    this.data = data
  }
}

export class SpecGateUnmetError extends Error {
  readonly code = 'ERR_SPEC_GATE_UNMET' as const
  readonly data: SpecGateUnmetData

  constructor(data: SpecGateUnmetData) {
    super(
      `前置 spec 门未满足（claim 拒绝——任务保持 pending）：` +
        data.unmet
          .map(
            (u) =>
              `${u.specSlug} required=${u.requiredStatus} actual=${u.actualStatus}`,
          )
          .join('; ') +
        `——等 spec 状态达到声明值后重新领取（诊断 = 各对 required/actual）`,
    )
    this.name = 'SpecGateUnmetError'
    this.data = data
  }
}

export interface GateRerunMismatchData {
  readonly message: string
}

export class GateRerunMismatchError extends Error {
  readonly code = 'ERR_GATE_RERUN_MISMATCH' as const
  readonly data: GateRerunMismatchData

  constructor(data: GateRerunMismatchData) {
    super(
      `结算质量门声明与复跑实测不符（submitTask 拒写——零落库）：` +
        `worker 声明 gate.test=true，循环侧复跑声明的证据测试路径实测非绿。\n` +
        `复跑失败摘录：\n${data.message}\n` +
        `——修红后携带 gate.test=true 重新结算，或以 result=blocked 如实上报`,
    )
    this.name = 'GateRerunMismatchError'
    this.data = data
  }
}

/** better-sqlite3 UNIQUE/PK 违例判据（code + 消息定位表——两级去重的存储级拒绝面） */
export function isUniqueViolation(cause: Error, tableHint: string): boolean {
  const code = 'code' in cause ? cause.code : undefined
  return (
    (code === 'SQLITE_CONSTRAINT_UNIQUE' ||
      code === 'SQLITE_CONSTRAINT_PRIMARYKEY') &&
    cause.message.includes(tableHint)
  )
}

/** 诊断兜底发射（emitDiagOrFallback——缝缺席时经 deps.onDiag 注入面留痕；无缝则静默降级
 * 宿主装配面兜底纪律：本域零直落 console）。 */
export function emitDiagOrFallback(
  onDiag: ((payload: DiagEventPayload) => void) | undefined,
  payload: DiagEventPayload,
): void {
  onDiag?.(payload)
}
