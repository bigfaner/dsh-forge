// submitTask——任务域结算动词
// v1 列面适配）。actor 由通道推断：submitTask = tool 专属动词，submit 记录 actor 恒 'plugin-tool'。
//
// 模块②终态（entities.md §3.2）：结算写点 = 单事务两写——task_tasks 终态迁移 +
// task_settlements append 同一 db.transaction（拆条即 RED）；records 行 = 纯轨迹
// （verb/from_status/to_status——note 对 submit 载荷封闭），submit 全语义载荷归
// settlements.evidence_json 两形（success = {summary, gates, files, fields}；
// blocked = {reason 必填, gates?, files?, fields?}）；ac_results_json 单列同位快照
// （[{criterion, met, evidence?}] 逐字判据）；fix 链结算行 fix_root_id 事务内
// resolveFixRoot 解析（isFixTask 单源谓词 settle 消费点）。
// 派生失败拒写（projectKey 空）= fail-loud（ProjectKeyDerivationError；隔离区暂存已删——
// 。
//
// 单事务全成全败（Hard Rule）：行解析 → 输入面校验（blocked reason 必带 / success summary
// 必带 归类必带）→ 双门（gate 摘要门 → AC 证据门——均仅挂 success 结算）→ agent 面
// 矩阵先验（in_progress→completed|blocked + blocked→completed 直达）→ 转移 UPDATE →
// settlement append（同事务）→ submit 轨迹行 → 恢复钩子（completed 挂）；闭包尾部
// （提交后） 应答增补 + emitTasksChanged。
import type { SQLInputValue } from 'node:sqlite'
import { existsSync } from 'node:fs'
import { taskFilesUnion } from './files.js'
import {
  debtSpecViolationsOf,
  type DebtSpecViolation,
} from './evidence-debt-files.js'
import { alignSettledCriterion } from './ac-match.js'
import {
  decodeJson,
  STRING_ARRAY_SCHEMA,
  STRING_JSON_RECORD_SCHEMA,
} from './json-decode.js'
import { FACETS_KEY } from '../../contract-constants.js'
import { normalizeTiers } from '@dsh-forge/lib-api/delivery-tiers'
import { withTransaction } from '@dsh-forge/lib-db'
import type Database from '@dsh-forge/lib-db'
import { ProjectKeyDerivationError } from '@dsh-forge/lib-path'
import {
  createSettlementRepo,
  FixRootResolutionError,
  type RuntimeEvidence,
  type SettlementEvidence,
  type SettlementEvidenceBlocked,
  type SettlementEvidenceSuccess,
  type SettlementFields,
  type SettlementGates,
  type SettlementRepo,
} from '../../db/repositories/settlement-repo.js'
import {
  AcNotMetError,
  BlockClassificationRequiredError,
  DeliveryCommitRequiredError,
  FilesUnionMismatchError,
  EvidenceDebtCardAcRequiredError,
  EvidenceDebtCheckoutRootUnavailableError,
  EvidenceDebtNotE2eObservableError,
  EvidenceDebtSpecFileInvalidError,
  EvidenceDebtSpecNotE2eError,
  EvidenceTierNotInArtifactsError,
  FixTaskAcRequiredError,
  GateRerunMismatchError,
  ReasonRequiredError,
  RuntimeEvidenceRequiredError,
  SummaryRequiredError,
  TestEvidenceRequiredError,
  emitDiagOrFallback,
} from './errors.js'
import { resolveTaskRef, isFixTask, type TaskStorageRow } from './query.js'
import {
  SATISFYING_TASK_STATUSES,
  assertActionAllowed,
} from './state-machine.js'
import { runRestoreHook } from './transition.js'
import type {
  BugRecurrenceCandidate,
  TaskAcResult,
  TaskGateReport,
  TaskRecurrenceAdvisory,
  TaskRef,
  TasksVerbDeps,
} from './types.js'

/** 归类 kind 合法集（presence 校验——kind 非法同形拒绝；程序零语义判断） */
const BLOCK_CLASSIFICATION_KINDS = new Set([
  'new-problem',
  'same-family-recurrence',
])

/**
 * e2e 欠账 spec 形判定（以仓内既定划分为准：e2e 旅程 = Playwright
 * *.spec.ts（e2e/specs 执行树，suite 相对路径形如 specs/a.spec.ts 亦合法）；vitest
 * 单测为 *.test.ts（vitest.config.ts 各池 include 面），源码文件两者皆非。仅做路径
 * 形状判定，不触盘不猜目录语义）。
 */
export function isE2eJourneySpecPath(spec: string): boolean {
  const normalized = spec.trim().replace(/\\/g, '/')
  return normalized.endsWith('.spec.ts')
}

/** 欠账卡身份判据（settle.ts createE2EeDebtTask 派生时写入的 context 键） */
const E2E_DEBT_SOURCE_KEY = 'E2E_DEBT_SOURCE'

function isE2eDebtCard(row: Pick<TaskStorageRow, 'context_json'>): boolean {
  if (row.context_json === null) return false
  const context = decodeJson(
    row.context_json,
    STRING_JSON_RECORD_SCHEMA,
    undefined,
    'context_json',
  )
  return context !== undefined && E2E_DEBT_SOURCE_KEY in context
}

/** 任务定义 tiers 解析（task_tasks.tiers 列 JSON 字符串数组——NULL/畸形 = undefined 零对照）。 */
function taskTiersOf(row: {
  readonly tiers: string | null
}): readonly string[] | undefined {
  if (row.tiers === null) return undefined
  return decodeJson(row.tiers, STRING_ARRAY_SCHEMA, undefined, 'tiers')
}

/** advisory 候选列表限幅（渐进式披露：候选 >5 条时 top-5 + 计数） */
const ADVISORY_LIST_LIMIT = 5

function candidateLineOf(c: BugRecurrenceCandidate): string {
  return (
    `- ${c.bugId} [${c.status ?? 'unknown'}] ${c.summary}` +
    ` | errorType=${c.errorType ?? '未归类'}` +
    ` | container=${c.containerSlug ?? '—'}` +
    ` | suspected=${c.suspectedLocation ?? '—'}` +
    ` | lastSeen=${c.lastSeenAt ?? '—'}` +
    ` | recurrenceOf=${c.recurrenceOf ?? '链根'}`
  )
}

function suspectedFamilyMessageOf(
  candidates: readonly BugRecurrenceCandidate[],
): string {
  const ordered = [...candidates].sort((a, b) =>
    (b.lastSeenAt ?? '').localeCompare(a.lastSeenAt ?? ''),
  )
  const top = ordered.slice(0, ADVISORY_LIST_LIMIT)
  const rest = ordered.slice(ADVISORY_LIST_LIMIT)
  const counts = new Map<string, number>()
  for (const c of rest) {
    const key = c.errorType ?? '未归类'
    counts.set(key, (counts.get(key) ?? 0) + 1)
  }
  const overflow =
    rest.length > 0
      ? `\n（其余 ${rest.length} 条按 errorType 计数：${[...counts.entries()].map(([type, n]) => `${type}×${n}`).join('、')}——经 getBug 深挖）`
      : ''
  return (
    `疑似同族：台账按本缝归属命中 ${candidates.length} 条 recurrence 候选（全史含 fixed；` +
    `甄别判据 = suspected 位置，自行甄别后经 getBug 深挖）：\n` +
    top.map(candidateLineOf).join('\n') +
    overflow +
    `——归类自报「新问题」，请主会话复核家族归属`
  )
}

/** 归类闸门应答增补推导（事务提交后——只读 face 消费点，fail-soft 降级不阻载） */
async function deriveRecurrenceAdvisories(
  deps: TasksVerbDeps,
  input: SubmitTaskInput,
): Promise<TaskRecurrenceAdvisory[]> {
  const classification = input.blockClassification
  if (input.result !== 'blocked' || classification === undefined) return []
  const advisories: TaskRecurrenceAdvisory[] = []
  if (classification.kind === 'same-family-recurrence') {
    advisories.push({
      kind: 'upgrade-hint',
      message:
        `归类=同族复发${classification.recurrenceOf !== undefined ? `（前驱 ${classification.recurrenceOf}）` : ''}` +
        `——不建议盲试 fix：建议先升级排查（家族共因判据实验清单）再开修；同缝 ≥2 时派发守卫将软拒绝`,
    })
  }
  const findCandidates = deps.findRecurrenceCandidates
  if (classification.kind === 'new-problem') {
    if (findCandidates === undefined) {
      emitDiagOrFallback(deps.onDiag, {
        level: 'info',
        event: 'recurrence-face-absent',
        message:
          `submitTask 归类交叉校验降级：findRecurrenceCandidates face 缺席` +
          `（${input.taskRef.slug}/${input.taskRef.localId}）——疑似同族警示机制惰性关停（核销装配面接线）`,
      })
    } else {
      try {
        const candidates = await findCandidates(input.projectKey, {
          slug: input.taskRef.slug,
          localId: input.taskRef.localId,
          files: input.files ?? [],
        })
        if (candidates.length > 0) {
          advisories.push({
            kind: 'suspected-family',
            message: suspectedFamilyMessageOf(candidates),
            candidates,
          })
        }
      } catch (cause) {
        emitDiagOrFallback(deps.onDiag, {
          level: 'warn',
          event: 'recurrence-face-error',
          message:
            `submitTask 归类交叉校验降级：台账候选检索故障（${input.taskRef.slug}/` +
            `${input.taskRef.localId}）——${cause instanceof Error ? cause.message : String(cause)}`,
        })
      }
    }
  }
  return advisories
}

export type { TasksVerbDeps }

/**
 * 交付档位结算门词表（design「交付档位统一」§4）：e2e 档 = 真机取证或欠账（机械门只判
 * 证据在场与否）；internal-api 档 = evidence.tiers.integration 非空；function 档 =
 * evidence.tiers.unit 非空；chore / docs 未声明不设门。门内不含任何测试文件名模式。
 */
const E2E_TIERS = ['ui', 'public-api'] as const

/** e2e 档判定（六值归一后判） */
function isE2eTier(tier: string): boolean {
  return (E2E_TIERS as readonly string[]).includes(tier)
}

/**
 * evidence_json 两形聚合（entities.md §3.2 evidence_json 终态）：
 * success = {summary, gates?, files?, fields?}；blocked = {reason 必填, gates?, files?, fields?}。
 * 改接注口径：actualFiles 级联 → files 键 / gates ∪ evidenceDebt → gates 键 /
 * 类型化卡片扩展（分组 files/扩展字段/取证声明/ 归类）→ fields 键。
 */
function buildEvidence(input: SubmitTaskInput): SettlementEvidence {
  const gates: SettlementGates | undefined =
    input.gate === undefined && input.evidenceDebt === undefined
      ? undefined
      : {
          ...input.gate,
          ...(input.evidenceDebt !== undefined
            ? { evidenceDebt: input.evidenceDebt }
            : {}),
        }
  const removedSet = new Set(input.filesRemoved ?? [])
  const files: readonly string[] | undefined =
    input.files ??
    (input.filesCreated !== undefined ||
    input.filesModified !== undefined ||
    input.filesRemoved !== undefined
      ? taskFilesUnion({
          created: input.filesCreated ?? [],
          modified: input.filesModified ?? [],
        }).filter((f) => !removedSet.has(f))
      : undefined)
  const fields: SettlementFields = {
    ...(input.filesCreated !== undefined
      ? { filesCreated: input.filesCreated }
      : {}),
    ...(input.filesModified !== undefined
      ? { filesModified: input.filesModified }
      : {}),
    ...(input.keyDecisions !== undefined
      ? { keyDecisions: input.keyDecisions }
      : {}),
    ...(input.testsPassed !== undefined
      ? { testsPassed: input.testsPassed }
      : {}),
    ...(input.testsFailed !== undefined
      ? { testsFailed: input.testsFailed }
      : {}),
    ...(input.coverage !== undefined ? { coverage: input.coverage } : {}),
    ...(input.notes !== undefined ? { notes: input.notes } : {}),
    ...(input.facets !== undefined ? { [FACETS_KEY]: input.facets } : {}),
    ...(input.runtimeEvidence !== undefined
      ? {
          // tiers 缺省的组落库归空（RuntimeEvidence 终态两组齐备）
          runtimeEvidence: {
            ...input.runtimeEvidence,
            tiers: {
              integration: input.runtimeEvidence.tiers?.integration ?? [],
              unit: input.runtimeEvidence.tiers?.unit ?? [],
            },
          },
        }
      : {}),
    ...(input.blockClassification !== undefined
      ? { blockClassification: input.blockClassification }
      : {}),
  }
  const hasFields = Object.keys(fields).length > 0
  if (input.result === 'blocked') {
    const evidence: SettlementEvidenceBlocked = {
      reason: input.reason as string,
      ...(gates !== undefined ? { gates } : {}),
      ...(files !== undefined ? { files } : {}),
      ...(hasFields ? { fields } : {}),
    }
    return evidence
  }
  const evidence: SettlementEvidenceSuccess = {
    summary: input.summary as string,
    ...(gates !== undefined ? { gates } : {}),
    ...(files !== undefined ? { files } : {}),
    ...(hasFields ? { fields } : {}),
  }
  return evidence
}

/**
 * resolveFixRoot——fix 链身份解析（appendSettlement 同事务内单次解析，entities.md §3.2②）：
 * 非 fix 任务 → NULL；fix 任务沿 fix_of_task_id 逐跳上溯至根任务，取触发派生的
 * 最新 blocked 结算行 id（ORDER BY created_at DESC, seq DESC）；根任务无 blocked 结算行
 * = 无锚链（disc 径不触源、pending 源 fix 径 auto-block 只写 records 行）→ 零链身份 NULL。
 * 环 前驱行缺席 = 数据漂移 fail-loud 拒写。
 * Root cause：曾把「无 blocked 结算行」当不变量违例拒写，但 disc 径与 pending 源 fix 径
 * 均合法到达——整改卡建得出结不了。
 */
export function resolveFixRoot(
  db: import('@dsh-forge/lib-db').Database,
  repo: SettlementRepo,
  task: Pick<TaskStorageRow, 'id' | 'fix_of_task_id'>,
): string | null {
  if (!isFixTask(task)) return null
  const byId = db.prepare<
    SQLInputValue | undefined,
    Pick<TaskStorageRow, 'id' | 'fix_of_task_id'>
  >(`SELECT id, fix_of_task_id FROM task_tasks WHERE id = ?`)
  let cur = task
  const visited = new Set<string>([task.id])
  while (cur.fix_of_task_id !== null) {
    const nextId = cur.fix_of_task_id
    if (visited.has(nextId)) {
      throw new FixRootResolutionError({
        taskId: task.id,
        reason: 'fix_of 链成环（数据漂移）',
      })
    }
    visited.add(nextId)
    const next = byId.get(nextId)
    if (next === undefined) {
      throw new FixRootResolutionError({
        taskId: task.id,
        reason: `前驱行缺席（${nextId}）`,
      })
    }
    cur = next
  }
  return repo.latestBlockedByTask(cur.id)?.id ?? null
}

export interface SubmitTaskInput {
  readonly projectKey: string
  readonly taskRef: TaskRef
  readonly result: 'success' | 'blocked'
  /** blocked 阻塞理由（必带——fix 链承接） */
  readonly reason?: string
  /** success 执行摘要（必带） */
  readonly summary?: string
  /** 根因归类（blocked 必带） */
  readonly blockClassification?: {
    readonly kind: 'new-problem' | 'same-family-recurrence'
    readonly recurrenceOf?: string
  }
  /** AC 核销快照（success；criterion 与定义侧逐字镜像 + met 全 true） */
  readonly acceptanceCriteria?: readonly TaskAcResult[]
  /** 数字摘要门（gate 类型任务 success 必带） */
  readonly gate?: TaskGateReport
  readonly files?: readonly string[]
  readonly filesCreated?: readonly string[]
  readonly filesModified?: readonly string[]
  /** files 分组第三组（工具入参 files.removed——落库 files 键 = created+modified 并集去掉 removed） */
  readonly filesRemoved?: readonly string[]
  readonly commitHash?: string
  readonly keyDecisions?: readonly string[]
  readonly testsPassed?: number
  readonly testsFailed?: number
  readonly coverage?: number
  readonly notes?: string
  readonly evidenceDebt?: {
    readonly suite: string
    readonly specs: readonly string[]
    readonly note?: string
  }
  /** 运行期装配面声明（submit_task 入参 facets 已退役——字段仅为快照基准输入保留，门判读不消费） */
  readonly facets?: readonly string[]
  readonly runtimeEvidence?: RuntimeEvidence
  /** 发起会话（审计归因——可缺省落 NULL） */
  readonly sessionId?: string
}

export interface SubmitTaskResult {
  readonly taskId: string
  readonly status: 'completed' | 'blocked'
  readonly restored: readonly TaskRef[]
  readonly recurrenceAdvisories?: readonly TaskRecurrenceAdvisory[]
}

/**
 * Interface 1 submitTask：executor 结算（转移 + submit 记录轨迹行 + 恢复钩子）。
 * result=success → in_progress→completed | blocked→completed（verdict restore 直达）；
 * result=blocked → in_progress→blocked（reason 必带——fix 链承接）。
 */
export async function submitTask(
  deps: TasksVerbDeps,
  input: SubmitTaskInput,
): Promise<SubmitTaskResult> {
  const db = deps.db
  const now = new Date().toISOString()

  // ⓪ 归属键派生失败拒写（cwd 推导不出 project_key）——纯拒写 fail-loud，不静默不暂存。
  if (input.projectKey.trim() === '') throw new ProjectKeyDerivationError()

  const repo = createSettlementRepo(db)

  // ⓪' 欠账声明门盘面校验（Spec 方案一）：success ∧ evidenceDebt 在场时，检出根解析与
  // 逐文件违规收集在事务开启前 await 完成（await 不能进同步事务闭包）；结果暂存，
  // 事务闭包内按暂存结果抛错——先形状后盘面，拒写零落库语义不变。
  // 检出根解析不出（缝缺席或返回空）= fail-loud 拒写，不读盘降级。
  const debtState = await resolveEvidenceDebtState(deps, input)

  // ⓪'' 结算质量门机械校验（缺口五——声明与实测不符即拒写零落库）：success ∧ 声明
  // gate.test=true ∧ 证据声明测试路径在场 → 循环侧复跑（verifyGateClaim 注入缝；
  // 缺席 = 机制未装配跳过）。复跑由循环进程执行——声明不可伪造。
  const gateTestPaths = [
    ...(input.runtimeEvidence?.tiers?.integration ?? []),
    ...(input.runtimeEvidence?.tiers?.unit ?? []),
  ]
  if (
    input.result === 'success' &&
    input.gate?.test === true &&
    gateTestPaths.length > 0 &&
    deps.verifyGateClaim !== undefined
  ) {
    const verdict = await deps.verifyGateClaim({
      projectKey: input.projectKey,
      taskRef: input.taskRef,
      testPaths: gateTestPaths,
    })
    if (!verdict.ok) {
      throw new GateRerunMismatchError({
        message: verdict.message ?? 'gate rerun failed（诊断缺席）',
      })
    }
  }

  const result = withTransaction(db, (): SubmitTaskResult => {
    // ① 行解析（agent 面 TaskRef 三键查捞）
    const row = resolveTaskRef(db, input.projectKey, input.taskRef)

    // ② 输入面校验（先于转移校验）+ ②f files 一致性 + ②f' 交付提交门
    assertSettlementInput(db, deps, row, input, debtState)

    // ③ 双键校验（动作 submitTask：in_progress → completed|blocked；blocked→completed 直达）
    const toStatus = input.result === 'success' ? 'completed' : 'blocked'
    assertActionAllowed(row.task_status, toStatus, 'submitTask')

    return settleInTransaction(db, repo, input, row, toStatus, now)
  })

  // 事务提交后：归类闸门应答增补（fail-soft 不阻载）+ emitTasksChanged
  const advisories = await deriveRecurrenceAdvisories(deps, input)
  deps.events.emitTasksChanged(input.projectKey)
  return advisories.length > 0
    ? { ...result, recurrenceAdvisories: advisories }
    : result
}

/** ⓪' 欠账声明盘面校验（事务开启前 await——await 不能进同步事务闭包） */
interface EvidenceDebtGateState {
  readonly unavailable: boolean
  readonly violations: readonly DebtSpecViolation[]
}

async function resolveEvidenceDebtState(
  deps: TasksVerbDeps,
  input: SubmitTaskInput,
): Promise<EvidenceDebtGateState> {
  if (!(input.result === 'success' && input.evidenceDebt !== undefined)) {
    return { unavailable: false, violations: [] }
  }
  const checkoutRoot = await deps.resolveCheckoutRoot?.(input.projectKey)
  if (checkoutRoot === undefined || checkoutRoot.trim() === '') {
    return { unavailable: true, violations: [] }
  }
  return {
    unavailable: false,
    violations: debtSpecViolationsOf({
      specs: input.evidenceDebt.specs,
      slug: input.taskRef.slug,
      root: checkoutRoot,
      exists: (absPath) => existsSync(absPath),
    }),
  }
}

/** ② 输入面校验链（先形状后盘面；校验顺序 = spec.md 声明序，拒写零落库） */
function assertSettlementInput(
  db: Database.Database,
  deps: TasksVerbDeps,
  row: TaskStorageRow,
  input: SubmitTaskInput,
  debtState: EvidenceDebtGateState,
): void {
  if (input.result === 'blocked' && (input.reason ?? '').trim() === '') {
    throw new ReasonRequiredError({ verb: 'submitTask' })
  }
  if (input.result === 'blocked') {
    const kind = input.blockClassification?.kind
    if (kind === undefined || !BLOCK_CLASSIFICATION_KINDS.has(kind)) {
      throw new BlockClassificationRequiredError({ verb: 'submitTask' })
    }
  }
  if (input.result === 'success' && (input.summary ?? '').trim() === '') {
    throw new SummaryRequiredError({ verb: 'submitTask' })
  }
  // ②a''' 结算门形状①（design「交付档位统一」§4——校验顺序第一层）：evidence 形状
  // （artifacts 盘上在场由工具层先行核验）——tiers 缺省的组视为空；tiers 内路径必须
  // 出现在 artifacts 中，违反报 ERR_EVIDENCE_TIER_NOT_IN_ARTIFACTS。
  if (input.result === 'success' && input.runtimeEvidence !== undefined) {
    const listed = new Set(input.runtimeEvidence.artifacts)
    const outside = [
      ...(input.runtimeEvidence.tiers?.integration ?? []),
      ...(input.runtimeEvidence.tiers?.unit ?? []),
    ].filter((p) => !listed.has(p))
    if (outside.length > 0) {
      throw new EvidenceTierNotInArtifactsError({
        paths: outside,
        artifacts: input.runtimeEvidence.artifacts,
      })
    }
  }
  // ②a' evidence_debt spec 形门（欠账申报不得以 vitest 单测/源码文件充当
  // 待验证 spec；success 结算入参校验，拒写不落库）。校验顺序②：e2e 档无 evidence 时
  // 校验 evidence_debt。
  if (input.result === 'success' && input.evidenceDebt !== undefined) {
    const notE2e = input.evidenceDebt.specs.filter(
      (s) => !isE2eJourneySpecPath(s),
    )
    if (notE2e.length > 0) {
      throw new EvidenceDebtSpecNotE2eError({ specs: notE2e })
    }
  }
  // ②a'' 欠账开放档门（design §4——欠账只对 ui / public-api 两档开放，其余档申报即拒）：
  // 卡声明了档位且不含任何 e2e 档 → 拒；未声明（NULL 存量卡）不设门。
  // Spec 顺序不变量：本门先于一切盘面校验（spec「校验发生在档位合规之后」）——
  // 档位不合规的申报永远以本门错误码报出，即使检出根缝同时缺席也不被抢先。
  const definitionTiers = normalizeTiers(taskTiersOf(row) ?? [])
  if (
    input.result === 'success' &&
    input.evidenceDebt !== undefined &&
    definitionTiers.length > 0 &&
    !definitionTiers.some(isE2eTier)
  ) {
    throw new EvidenceDebtNotE2eObservableError({
      taskRef: input.taskRef,
      faces: definitionTiers,
    })
  }
  // ②b gate 摘要门已退役：质量门任务不再有
  // 旧 task_type='gate' 的任务以 success 结算同样不再要求带 gate（已接受的放宽）。
  if (input.result === 'success') {
    assertAcClosureGates(db, deps, row, input, definitionTiers)
  }
  // ②a'' 欠账申报文件盘面门（⓪' 暂存结果，档位合规之后才生效——spec：②a'' 开放档
  // 门与 ②g 逐档核对同属档位合规，本门排在两者之后）：检出根不可得或任一 spec 校验
  // 不过即拒（逐文件收集制一条报齐；只读校验，不改测试文件）。
  if (input.result === 'success' && input.evidenceDebt !== undefined) {
    if (debtState.unavailable) {
      throw new EvidenceDebtCheckoutRootUnavailableError({
        taskRef: input.taskRef,
        specs: input.evidenceDebt.specs,
      })
    }
    if (debtState.violations.length > 0) {
      throw new EvidenceDebtSpecFileInvalidError({
        slug: input.taskRef.slug,
        violations: debtState.violations,
      })
    }
  }
  assertFilesConsistency(input)
  assertDeliveryCommit(input)
}

/** ②c-②g AC 证据门族（仅挂 success 结算——blocked submit 不经） */
function assertAcClosureGates(
  db: Database.Database,
  deps: TasksVerbDeps,
  row: TaskStorageRow,
  input: SubmitTaskInput,
  definitionTiers: readonly string[],
): void {
  const acceptanceCriteria =
    row.ac_json !== null
      ? (decodeJson(row.ac_json, STRING_ARRAY_SCHEMA, deps.onDiag, 'ac_json') ??
        [])
      : []

  // ②c'' 欠账卡验收判据门（无验收判据的欠账卡不得结算 success：
  // 没有可判定判据 = 任何运行都可伪清；有判据时走既有 AC 证据门逐项核销）
  if (isE2eDebtCard(row) && acceptanceCriteria.length === 0) {
    throw new EvidenceDebtCardAcRequiredError({ taskRef: input.taskRef })
  }

  // ②c' rescue fix 核销门（②——结算证据真实性门）：fix 任务 success 零核销
  // （ac_results 缺席/空数组）= 未核销拒写——rescue 轮必须逐条核验（或 blocked 收口）。
  // Root cause：定义侧 0 判据的 fix 卡，工具层要求 ac_results 恰 0 项，本门
  // 却要求非空——结构上无法 success 结算。定义侧有判据才要求核销；0 判据（建卡门之前的
  // 存量卡，新卡已被 ERR_AC_REQUIRED 拦下）放行并留痕。
  if (
    isFixTask(row) &&
    acceptanceCriteria.length > 0 &&
    (input.acceptanceCriteria?.length ?? 0) === 0
  ) {
    throw new FixTaskAcRequiredError({ verb: 'submitTask' })
  }
  if (isFixTask(row) && acceptanceCriteria.length === 0) {
    emitDiagOrFallback(deps.onDiag, {
      level: 'warn',
      event: 'fix-task-ac-undefined',
      message:
        `submitTask fix 任务定义侧 0 判据（建卡门之前的存量卡），无可核销项，按 success 结算放行：` +
        `${input.taskRef.slug}/${input.taskRef.localId}`,
    })
  }

  // ②d AC 交叉 warn 门（双 warn 机械门①——与投影同源的 ac-match 对齐函数判定：
  // 仅存在不可对齐的结算项才 warn；可对齐的文本差异（句末标点丢失、前缀 ≥60%）不告警；
  // 不拒写；fix 任务跳过同前）。
  if (
    input.acceptanceCriteria !== undefined &&
    row.ac_json !== null &&
    !isFixTask(row)
  ) {
    const unaligned = input.acceptanceCriteria
      .map((ac) => ac.criterion)
      .filter(
        (criterion, i) =>
          alignSettledCriterion(criterion, acceptanceCriteria, i) === null,
      )
    if (unaligned.length > 0) {
      emitDiagOrFallback(deps.onDiag, {
        level: 'warn',
        event: 'ac-criteria-drift',
        message:
          `submitTask 存在不可对齐的结算项（与投影同源 ac-match 对齐函数判定——不可对齐才告警，不拒写）：` +
          `${input.taskRef.slug}/${input.taskRef.localId} ` +
          `unaligned=${JSON.stringify(unaligned)} definitionCriteria=${JSON.stringify(acceptanceCriteria)}`,
      })
    }
  }

  // ②e AC 逐项闭环门：success ∧ 任一 met=false → 拒
  if (input.acceptanceCriteria !== undefined) {
    const unmet = input.acceptanceCriteria
      .filter((ac) => ac.met !== true)
      .map((ac) =>
        ac.evidence !== undefined
          ? { criterion: ac.criterion, evidence: ac.evidence }
          : { criterion: ac.criterion },
      )
    if (unmet.length > 0) {
      throw new AcNotMetError({ unmet })
    }
  }

  // AC 证据门：ac_json 非空 ∧ gate.test !== true → 拒；空清单 = 无 AC 任务直通
  if (acceptanceCriteria.length > 0 && input.gate?.test !== true) {
    throw new TestEvidenceRequiredError({ acceptanceCriteria })
  }

  // ②g 结算门逐档核对（design「交付档位统一」§4——校验顺序第三层，多档为「且」）：
  // ui / public-api → evidence 或 evidence_debt 在场即满足（机械门只判证据在场与否，
  // 不判证据内容）；internal-api → evidence.tiers.integration 非空；function →
  // evidence.tiers.unit 非空；chore / docs 档位为空不设门。逐档收集未满足档位，
  // 一条错误报齐。evidence 与 evidence_debt 可并存（debt 覆盖 e2e 档）。
  const ev = input.runtimeEvidence
  const unmetTiers = definitionTiers.filter((tier) => {
    if (isE2eTier(tier))
      return ev === undefined && input.evidenceDebt === undefined
    if (tier === 'internal-api')
      return !(ev !== undefined && (ev.tiers?.integration?.length ?? 0) > 0)
    if (tier === 'function')
      return !(ev !== undefined && (ev.tiers?.unit?.length ?? 0) > 0)
    return false
  })
  if (unmetTiers.length > 0) {
    throw new RuntimeEvidenceRequiredError({ faces: unmetTiers })
  }
}

/** ②f files 一致性校验：顶层 files 与分组并存时 files 必须等于并集去掉 removed（有序集相等） */
function assertFilesConsistency(input: SubmitTaskInput): void {
  if (
    input.filesCreated === undefined &&
    input.filesModified === undefined &&
    input.filesRemoved === undefined
  ) {
    return
  }
  const created = input.filesCreated ?? []
  const modified = input.filesModified ?? []
  const removed = new Set(input.filesRemoved ?? [])
  if (input.files === undefined) return
  const union = taskFilesUnion({ created, modified }).filter(
    (f) => !removed.has(f),
  )
  const same =
    union.length === input.files.length &&
    union.every((f, i) => f === input.files?.[i])
  if (!same) {
    throw new FilesUnionMismatchError({
      files: input.files,
      created,
      modified,
    })
  }
}

/** ②f' 交付提交门（结算面不把「交付已提交」作为成功条件，worker 改完不提交
 * 也 completed，交付停在工作区被后续任务夹带或丢失）：success ∧ 申报了 created/modified
 * 文件 ∧ commit_hash 缺席 → 拒。零文件申报（纯核对/分析类任务）不设门。 */
function assertDeliveryCommit(input: SubmitTaskInput): void {
  if (
    input.result === 'success' &&
    input.commitHash === undefined &&
    [...(input.filesCreated ?? []), ...(input.filesModified ?? [])].length > 0
  ) {
    throw new DeliveryCommitRequiredError({
      files: [...(input.filesCreated ?? []), ...(input.filesModified ?? [])],
    })
  }
}

/** ⑤ 单事务两写：任务终态迁移 + settlement append（同 db.transaction——拆条即 RED）；
 * fix 链身份事务内 resolveFixRoot 解析；records 行 = 纯轨迹（submit 载荷列封闭，
 * 全语义载荷归 evidence_json 两形）。⑥ 恢复钩子（completed 挂——反查后继 blocked 且前置
 * 全满足 → auto-restore，边不删；blocked submit 不挂）。 */
function settleInTransaction(
  db: Database.Database,
  repo: SettlementRepo,
  input: SubmitTaskInput,
  row: TaskStorageRow,
  toStatus: 'completed' | 'blocked',
  now: string,
): SubmitTaskResult {
  const fixRootId = resolveFixRoot(db, repo, row)
  db.prepare(
    `UPDATE task_tasks SET task_status = ?, updated_at = ? WHERE id = ?`,
  ).run(toStatus, now, row.id)
  repo.appendSettlement({
    taskId: row.id,
    result: input.result,
    acResults: input.acceptanceCriteria ?? [],
    ...(input.commitHash !== undefined ? { commitHash: input.commitHash } : {}),
    evidence: buildEvidence(input),
    fixRootId,
    createdAt: now,
  })
  db.prepare(
    `INSERT INTO task_records (task_id, verb, from_status, to_status, note, actor, session_id, created_at, updated_at)
     VALUES (?, 'submit', ?, ?, NULL, 'plugin-tool', ?, ?, ?)`,
  ).run(row.id, row.task_status, toStatus, input.sessionId ?? null, now, now)

  const restored = (SATISFYING_TASK_STATUSES as readonly string[]).includes(
    toStatus,
  )
    ? runRestoreHook(db, { satisfiedTaskId: row.id, now })
    : []

  return { taskId: row.id, status: toStatus, restored }
}
