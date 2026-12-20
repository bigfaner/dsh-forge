// 任务域服务装配壳。
// 职责 = 装配面稳定：动词与读面实现落位同域独立文件，方法面完整。deps = 共享单库连接 +
// 事件发射器 + 工作区根解析（详情 git 查找）。
import {
  addTask,
  batchAddTasks,
  validateBatchAddTasks,
  type AddTaskInput,
  type AddTaskResult,
  type BatchAddTasksInput,
  type BatchAddTasksResult,
  type BatchItemError,
} from './add.js'
import type {
  BugRecurrenceCandidate,
  DiagEventPayload,
  ExpertPersonaProfile,
  SessionTaskLinkCard,
  TaskCard,
  TaskSnapshot,
  TasksVerbDeps,
} from './types.js'
import {
  claimTask,
  releaseClaimedTask,
  type ClaimTaskInput,
  type ClaimTaskResult,
  type ReleaseClaimInput,
} from './claim.js'
import {
  taskDetail,
  type TaskDetail,
  type TaskDetailQuery,
  type TasksDetailDeps,
} from './detail.js'
import type { SQLInputValue } from 'node:sqlite'
import type { GitExecFile } from './git-lookup.js'
import {
  containerHasResumableTasks,
  listTasks,
  taskBoardFingerprint,
  taskGraph,
  taskSettlements,
  taskStats,
  type ContainerResumableQuery,
  type ListTasksQuery,
  type TaskGraph,
  type TaskGraphQuery,
  type TaskSettlementRow,
  type TaskSettlementsQuery,
  type TaskStats,
  type TaskStatsQuery,
} from './list.js'
import {
  createSettlementRepo,
  parseAcResults,
  type LatestSettlementRow,
  type SettlementEvidence,
  type SettlementRepo,
} from '../../db/repositories/settlement-repo.js'
import {
  aggregateAcSettlements,
  alignAcResultsToDefinition,
  alignSettledCriterion,
  hasProperPrefixPair,
  normalizeCriterion,
  parseAcCriteriaJson,
  type AcPrefixHit,
  type AcSettlementsAggregate,
} from './ac-match.js'
import {
  EVIDENCE_SOURCE_KEY,
  EVIDENCE_SOURCE_REVIEW,
} from '../../contract-constants.js'
import { emitDiagOrFallback } from './errors.js'
import {
  markE2eAttribution,
  type MarkE2eAttributionInput,
} from './mark-e2e-attribution.js'
import { queryTask, resolveTaskRef, type TaskStorageRow } from './query.js'
import {
  readUnsettledChain,
  type ReadUnsettledChainInput,
  type ReadUnsettledChainResult,
} from './read-unsettled-chain.js'
import {
  reconcileInterrupted,
  type ReconcileInterruptedInput,
  type ReconcileInterruptedResult,
} from './reconcile.js'
import {
  sessionLinks,
  type SessionLinksQuery,
  type SessionLinksDeps,
} from './session-links.js'
import { recordSpawn, type RecordSpawnInput } from './spawn.js'
import {
  submitTask,
  type SubmitTaskInput,
  type SubmitTaskResult,
} from './submit.js'
import { transitionTask, type TransitionTaskInput } from './transition.js'
import {
  unblockTask,
  type UnblockTaskInput,
  type UnblockTaskResult,
} from './unblock.js'
import { updateTask, type UpdateTaskInput } from './update.js'
import {
  validateFeatureTasks,
  type ValidateContainerTasksInput,
  type ValidateReport,
} from './validate.js'

export interface TasksServiceDeps {
  /** task-loop.db 连接（openDomainDb.db——共享单库，project_key 归属谓词内建） */
  readonly db: TasksVerbDeps['db']
  /** 写后事件发射器（装配单例——写动词闭包尾部 emitTasksChanged） */
  readonly events: TasksVerbDeps['events']
  /** projectKey → 项目检出根（taskDetail actualFiles git 只读查找 cwd） */
  readonly resolveWsPath: (projectKey: string) => string
  /** projectKey → 项目检出根异步缝（生产真身 = resolveWsPathAsyncOf(ctx)；缺席 = 回落同步缝） */
  readonly resolveWsPathAsync?: (
    projectKey: string,
  ) => Promise<string | undefined>
  /** git 只读执行注入（缺席 = 生产 execFile） */
  readonly gitExec?: GitExecFile
  /** 续跑指针探测 + 效度比对（缺席 = 简报零 `<resume>` 段） */
  readonly resolveEvidencePointer?: TasksVerbDeps['resolveEvidencePointer']
  /** worker 任务目录锚点节渲染（缺席/空串 = persona 零追加） */
  readonly resolveWorkerContext?: TasksVerbDeps['resolveWorkerContext']
  /** 专家档案取用面（缺席 = persona 仅程序段；专家键只取任务 expert 列） */
  readonly resolveExpertProfile?: (
    expertKey?: string,
  ) => Promise<ExpertPersonaProfile | undefined>
  /** bug 台账 recurrence 候选只读检索（缺席 = 交叉校验降级跳过不阻载） */
  readonly findRecurrenceCandidates?: (
    projectKey: string,
    scope: {
      readonly slug: string
      readonly localId: string
      readonly files: readonly string[]
    },
  ) =>
    | Promise<readonly BugRecurrenceCandidate[]>
    | readonly BugRecurrenceCandidate[]
  /** 诊断发射缝（降级径留痕透传动词面；缺席 = 装配方按级兜底） */
  readonly onDiag?: (payload: Omit<DiagEventPayload, 'process'>) => void
  /** 结算质量门复跑核验缝（缺口五——透传动词面；缺席 = 机制未装配跳过） */
  readonly verifyGateClaim?: TasksVerbDeps['verifyGateClaim']
}

/** 复核动词单条结论（判据/met/evidence 必填；sources = 吸收的 worker 结算项原文——spec §2.3） */
export interface ReviewTaskAcItem {
  readonly criterion: string
  readonly met: boolean
  readonly evidence: string
  /** 该结论吸收的结算项原文清单（须为该任务最新结算中的结算项原文；覆盖闸对不可对齐项判定）。 */
  readonly sources?: readonly string[]
}

export interface ReviewTaskAcInput {
  readonly projectKey: string
  readonly taskRef: { readonly slug: string; readonly localId: string }
  readonly results: readonly ReviewTaskAcItem[]
  readonly note?: string
}

export interface ReviewTaskAcVerdict {
  readonly criterion: string
  readonly matched: 'definition' | 'settlement'
  readonly met: boolean
  readonly evidence: string
  /** 回执预演：该结论对齐到的任务定义判据原文（不可对齐 = null——ac-match 对齐函数单源）。 */
  readonly alignedTo: string | null
  /** 对齐方式：exact（归一化相等）/ prefix（前缀 ≥60%）/ none（不可对齐）。 */
  readonly alignment: 'exact' | 'prefix' | 'none'
  /** 该结论吸收的结算项原文（回执透传）。 */
  readonly sources: readonly string[]
}

export interface ReviewTaskAcResult {
  readonly taskId: string
  readonly accepted: true
  readonly results: readonly ReviewTaskAcVerdict[]
  /** 回执预演：未被任何结论对齐的任务定义判据原文清单。 */
  readonly unaligned: readonly string[]
  /** 覆盖闸吸收面：最新结算不可对齐项原文（全被 sources 覆盖后 = 空清单）。 */
  readonly absorbed: readonly string[]
  /** 追加结算回执：写入行 seq 与结算结果（全部达成 success 任一未达成 blocked）。 */
  readonly settlementSeq: number
  readonly result: 'success' | 'blocked'
  /**
   * 未达成派生的修复卡（spec §2.4——复用既有 fix 链 blockSource 径，不新造派生机制）；
   * 全部达成（result=success）或派生失败（fail-soft）时缺席。
   */
  readonly derivedFixTaskRef?: {
    readonly slug: string
    readonly localId: string
  }
  readonly note?: string
}

/**
 * 前缀命中诊断发射缝（aligned-by-prefix——spec §2.1：非相等的前缀对齐发一条 info 事件，
 * 投影照常；经装配期注入 onDiag，禁直落 console，缝缺席静默降级）。
 */
function prefixDiagHook(
  deps: TasksServiceDeps,
  ref: { readonly slug?: string; readonly localId?: string } | undefined,
): ((hit: AcPrefixHit) => void) | undefined {
  const onDiag = deps.onDiag
  if (onDiag === undefined) return undefined
  return (hit) =>
    emitDiagOrFallback(onDiag, {
      level: 'info',
      event: 'aligned-by-prefix',
      message:
        'AC 前缀对齐命中（非相等）：结算项按前缀对齐任务定义判据——投影照常',
      ...(ref?.slug !== undefined ? { slug: ref.slug } : {}),
      ...(ref?.localId !== undefined ? { localId: ref.localId } : {}),
      criterion: hit.criterion,
      settledCriterion: hit.settledCriterion,
    })
}

/** 任务域服务面（动词/读面全接线——域内装配壳，宿主工具面经此消费） */
export function createTasksService(deps: TasksServiceDeps) {
  const verbDeps = buildTasksVerbDeps(deps)
  const detailDeps: TasksDetailDeps = {
    db: deps.db,
    resolveWsPath: deps.resolveWsPath,
    ...(deps.gitExec !== undefined ? { git: { execFile: deps.gitExec } } : {}),
  }
  const linksDeps: SessionLinksDeps = { db: deps.db }
  // 结算仓装配单例（无状态闭包——批量最新结算读面与动词面共用单库连接）
  const settlements = createSettlementRepo(deps.db)
  return {
    async addTask(input: AddTaskInput): Promise<AddTaskResult> {
      return addTask(verbDeps, input)
    },
    async batchAddTasks(
      input: BatchAddTasksInput,
    ): Promise<BatchAddTasksResult> {
      return batchAddTasks(verbDeps, input)
    },
    async validateBatchAddTasks(
      input: Pick<BatchAddTasksInput, 'projectKey' | 'slug' | 'tasks'>,
    ): Promise<BatchItemError[]> {
      return validateBatchAddTasks(verbDeps, input)
    },
    async claimTask(input: ClaimTaskInput): Promise<ClaimTaskResult> {
      return claimTask(verbDeps, input)
    },
    /**
     * spawn 未启动认领退回（dispatch-core spawnClaimed spawn 失败径消费）：
     * in_progress → pending 可重领；非 in_progress 行 no-op false。语义见 claim.releaseClaimedTask。
     */
    async releaseClaim(input: ReleaseClaimInput): Promise<boolean> {
      return releaseClaimedTask(verbDeps, input)
    },
    async submitTask(input: SubmitTaskInput): Promise<SubmitTaskResult> {
      return submitTask(verbDeps, input)
    },
    /**
     * review_task_ac 域动词（spec §2.3 t10——校验受理 + sources 覆盖闸 + 回执预演 + 追加落库）。
     * 语义分步见 reviewTaskAcVerb。
     */
    async reviewTaskAc(input: ReviewTaskAcInput): Promise<ReviewTaskAcResult> {
      return reviewTaskAcVerb(deps, verbDeps, settlements, input)
    },
    async unblockTask(input: UnblockTaskInput): Promise<UnblockTaskResult> {
      return unblockTask(verbDeps, input)
    },
    async recordSpawn(input: RecordSpawnInput): Promise<void> {
      return recordSpawn(verbDeps, input)
    },
    async markE2eAttribution(input: MarkE2eAttributionInput): Promise<void> {
      return markE2eAttribution(verbDeps, input)
    },
    async readUnsettledChain(
      input: ReadUnsettledChainInput,
    ): Promise<ReadUnsettledChainResult> {
      return readUnsettledChain(verbDeps, input)
    },
    async reconcileInterrupted(
      input: ReconcileInterruptedInput,
    ): Promise<ReconcileInterruptedResult> {
      return reconcileInterrupted(verbDeps, input)
    },
    async transitionTask(input: TransitionTaskInput): Promise<TaskSnapshot> {
      return transitionTask(verbDeps, input)
    },
    async updateTask(input: UpdateTaskInput): Promise<TaskSnapshot> {
      return updateTask(verbDeps, input)
    },
    ...taskReadFaces({ deps, verbDeps, detailDeps, linksDeps, settlements }),
  }
}

function taskReadFaces(faces: {
  readonly deps: TasksServiceDeps
  readonly verbDeps: TasksVerbDeps
  readonly detailDeps: TasksDetailDeps
  readonly linksDeps: SessionLinksDeps
  readonly settlements: SettlementRepo
}) {
  const { deps, verbDeps, detailDeps, linksDeps, settlements } = faces
  return {
    async queryTask(input: QueryTaskServiceInput) {
      return queryTask(verbDeps, input)
    },
    async validateFeatureTasks(
      input: ValidateContainerTasksInput,
    ): Promise<ValidateReport> {
      return validateFeatureTasks({ db: deps.db }, input)
    },
    async listTasks(q: ListTasksQuery): Promise<TaskCard[]> {
      return listTasks(verbDeps, q)
    },
    async containerHasResumableTasks(
      q: ContainerResumableQuery,
    ): Promise<boolean> {
      return containerHasResumableTasks(verbDeps, q)
    },
    async taskStats(q: TaskStatsQuery): Promise<TaskStats> {
      return taskStats(verbDeps, q)
    },
    /** follow 板指纹（廉价变更判断行源——list.ts 单源；typert follow 未变 tick 零水化） */
    async boardFingerprint(q: TaskStatsQuery): Promise<string> {
      return taskBoardFingerprint(verbDeps, q)
    },
    async taskSettlements(
      q: TaskSettlementsQuery,
    ): Promise<TaskSettlementRow[]> {
      return taskSettlements(verbDeps, q)
    },
    async taskGraph(q: TaskGraphQuery): Promise<TaskGraph> {
      return taskGraph(verbDeps, q)
    },
    async taskDetail(q: TaskDetailQuery): Promise<TaskDetail> {
      return taskDetail(detailDeps, q)
    },
    async sessionLinks(q: SessionLinksQuery): Promise<SessionTaskLinkCard[]> {
      return sessionLinks(linksDeps, q)
    },
    /**
     * AC 结算聚合投影（聚合动词 matchAcSettlements——判据文本清单进、聚合 DTO 出，
     * 零跨域 id：判据文本是唯一对齐键）。语义见 matchAcSettlementsAggregate。
     */
    async matchAcSettlements(
      projectKey: string,
      criteria: readonly string[],
      containerSlugs?: readonly string[],
    ): Promise<AcSettlementsAggregate> {
      return matchAcSettlementsAggregate(
        deps,
        settlements,
        projectKey,
        criteria,
        containerSlugs,
      )
    },
    /**
     * 批量最新结算行读（typert forgeTasks DTO 聚合 AC 进度数据源——settlement-repo 单条 SQL
     * 透传）：acResults 输出 = 结算项对任务定义判据（ac_json）的对齐投影（与 spec 投影同一
     * ac-match 对齐函数——acProgressOf 计数即对齐后进度）；前缀命中同样发 aligned-by-prefix。
     */
    async latestSettlementsByTask(
      projectKey: string,
      slugs: readonly string[],
    ): Promise<LatestSettlementRow[]> {
      return latestSettlementsAligned(deps, settlements, projectKey, slugs)
    },
  }
}

async function matchAcSettlementsAggregate(
  deps: TasksServiceDeps,
  settlements: SettlementRepo,
  projectKey: string,
  criteria: readonly string[],
  containerSlugs?: readonly string[],
): Promise<AcSettlementsAggregate> {
  // 容器限域：containerSlugs 在场 → 只聚合这些容器（task_tasks.slug）的
  // 任务结算——跨容器同文本判据不再串 met；缺席 = 旧口径全容器聚合（向后兼容）。
  const scoped = containerSlugs !== undefined
  if (scoped && containerSlugs.length === 0) {
    return {
      matches: criteria.map((criterion) => ({
        criterion,
        met: false,
        taskRefs: [],
      })),
      unmatched: [...criteria],
    }
  }
  const rows = deps.db
    .prepare<
      SQLInputValue | undefined,
      { id: string; slug: string; local_id: string; ac_json: string | null }
    >(`SELECT id, slug, local_id, ac_json FROM task_tasks WHERE project_key = ?${scoped ? ` AND slug IN (${containerSlugs.map(() => '?').join(', ')})` : ''} ORDER BY slug, local_id`)
    .all(...(scoped ? [projectKey, ...containerSlugs] : [projectKey]))
  const slugs = [...new Set(rows.map((r) => r.slug))]
  const latest = settlements.latestSettlementsByTask(projectKey, slugs)
  const acByTask = new Map(
    latest.map((r) => [
      r.task_id,
      parseAcResults(r.ac_results_json, deps.onDiag),
    ]),
  )
  return aggregateAcSettlements(
    criteria,
    rows.map((r) => ({
      taskRef: { slug: r.slug, localId: r.local_id },
      // 对齐目标 = 任务定义判据（ac_json）；NULL 定义回退聚合入参判据清单（ac-match 单点兜底）
      ...(r.ac_json !== null
        ? {
            definitionCriteria: parseAcCriteriaJson(r.ac_json, deps.onDiag),
          }
        : {}),
      acResults: acByTask.get(r.id) ?? [],
    })),
    { onPrefixAlign: (hit) => prefixDiagHook(deps, hit.taskRef)?.(hit) },
  )
}

function latestSettlementsAligned(
  deps: TasksServiceDeps,
  settlements: SettlementRepo,
  projectKey: string,
  slugs: readonly string[],
): LatestSettlementRow[] {
  const defsById = new Map(
    deps.db
      .prepare<
        SQLInputValue | undefined,
        {
          id: string
          slug: string
          local_id: string
          ac_json: string | null
        }
      >(
        `SELECT id, slug, local_id, ac_json FROM task_tasks WHERE project_key = ?`,
      )
      .all(projectKey)
      .map((r) => [r.id, r] as const),
  )
  return settlements.latestSettlementsByTask(projectKey, slugs).map((row) => {
    const task = defsById.get(row.task_id)
    const definition =
      task !== undefined ? parseAcCriteriaJson(task.ac_json, deps.onDiag) : []
    return {
      taskId: row.task_id,
      result: row.result,
      acResults: alignAcResultsToDefinition(
        definition,
        parseAcResults(row.ac_results_json, deps.onDiag),
        task !== undefined
          ? prefixDiagHook(deps, {
              slug: task.slug,
              localId: task.local_id,
            })
          : undefined,
      ),
      commitHash: row.commit_hash,
    }
  })
}

interface QueryTaskServiceInput {
  readonly projectKey: string
  readonly taskRef: { readonly slug: string; readonly localId: string }
  readonly include?: {
    readonly prerequisites?: boolean
    readonly waitingOnMe?: boolean
    readonly records?: boolean
    readonly sessions?: boolean
  }
}

function buildTasksVerbDeps(deps: TasksServiceDeps): TasksVerbDeps {
  return {
    db: deps.db,
    events: deps.events,
    ...(deps.resolveEvidencePointer !== undefined
      ? { resolveEvidencePointer: deps.resolveEvidencePointer }
      : {}),
    ...(deps.resolveWorkerContext !== undefined
      ? { resolveWorkerContext: deps.resolveWorkerContext }
      : {}),
    ...(deps.resolveExpertProfile !== undefined
      ? { resolveExpertProfile: deps.resolveExpertProfile }
      : {}),
    ...(deps.findRecurrenceCandidates !== undefined
      ? { findRecurrenceCandidates: deps.findRecurrenceCandidates }
      : {}),
    ...(deps.onDiag !== undefined ? { onDiag: deps.onDiag } : {}),
    ...(deps.verifyGateClaim !== undefined
      ? { verifyGateClaim: deps.verifyGateClaim }
      : {}),
    ...(deps.resolveWsPathAsync !== undefined
      ? { resolveWsPathAsync: deps.resolveWsPathAsync }
      : {}),
    resolveCheckoutRoot: async (
      projectKey: string,
    ): Promise<string | undefined> =>
      (await deps.resolveWsPathAsync?.(projectKey)) ??
      (deps.resolveWsPath(projectKey) || undefined),
  }
}

/**
 * review_task_ac 域动词（spec §2.3 t10——校验受理 + sources 覆盖闸 + 回执预演 + 追加落库）：
 * ① 每条结论的判据归一化后须等于该任务定义判据之一或该任务任一历史结算项判据（ac-match
 * normalizeCriterion 同源单点），否则拒收并列出可用定义判据；met/evidence 必填再断言。
 * ② sources 覆盖闸：results 各条 sources 并集须覆盖该任务最新结算中全部不可对齐项
 * （按 ac-match alignSettledCriterion 同一对齐函数判定，互为前缀禁用同规则），
 * 否则拒收并列出未覆盖项；sources 每条须为最新结算中的结算项原文（归一化相等）。
 * ③ 回执预演：每条结论经对齐函数算出对齐到哪条任务定义判据（exact/prefix/none）+
 * 仍未对齐的定义判据清单，写进出参回执。
 * ④ 追加落库：appendSettlement 唯一写径追加一条结算记录，原记录保留；evidence_json 增
 * source=review 字段（EVIDENCE_SOURCE_KEY 契约常量单源）；commit_hash 为空；全部达成
 * result=success，任一未达成 result=blocked。
 */
async function reviewTaskAcVerb(
  deps: TasksServiceDeps,
  verbDeps: TasksVerbDeps,
  settlements: SettlementRepo,
  input: ReviewTaskAcInput,
): Promise<ReviewTaskAcResult> {
  const row = resolveTaskRef(deps.db, input.projectKey, input.taskRef)
  const definition: readonly string[] = parseAcCriteriaJson(
    row.ac_json,
    deps.onDiag,
  )
  const sourceByKey = reviewSourceIndex(deps, settlements, row.id, definition)
  const allowPrefix = !hasProperPrefixPair(definition)
  const results = input.results.map((r, verdictIndex) =>
    mapReviewVerdict(
      input,
      r,
      definition,
      sourceByKey,
      allowPrefix,
      verdictIndex,
    ),
  )
  const unalignable = assertReviewSourcesCoverage(
    deps,
    settlements,
    row.id,
    definition,
    allowPrefix,
    results,
  )

  // 追加落库（appendSettlement 唯一写径——原记录保留；零表结构改动，来源落 evidence_json）
  const reviewResult: 'success' | 'blocked' = results.every((r) => r.met)
    ? 'success'
    : 'blocked'
  const unmet = results.filter((r) => !r.met).map((r) => r.criterion)
  const evidence: SettlementEvidence =
    reviewResult === 'success'
      ? {
          summary: input.note ?? `复核 ${results.length} 条结论全部达成`,
          [EVIDENCE_SOURCE_KEY]: EVIDENCE_SOURCE_REVIEW,
        }
      : {
          reason: input.note ?? `复核未达成：${unmet.join('；')}`,
          [EVIDENCE_SOURCE_KEY]: EVIDENCE_SOURCE_REVIEW,
        }
  const appended = settlements.appendSettlement({
    taskId: row.id,
    result: reviewResult,
    acResults: results.map((r) => ({
      criterion: r.criterion,
      met: r.met,
      evidence: r.evidence,
    })),
    evidence,
  })
  deps.events.emitTasksChanged(input.projectKey)
  const derivedFixTaskRef =
    reviewResult === 'blocked'
      ? await deriveReviewFixCard(deps, verbDeps, input, row, unmet, results)
      : undefined
  const alignedKeys = new Set(
    results
      .map((r) => r.alignedTo)
      .filter((c): c is string => c !== null)
      .map(normalizeCriterion),
  )
  const unaligned = definition.filter(
    (c) => !alignedKeys.has(normalizeCriterion(c)),
  )
  return {
    taskId: row.id,
    accepted: true,
    results,
    unaligned,
    absorbed: unalignable.map((it) => it.criterion),
    settlementSeq: appended.seq,
    result: reviewResult,
    ...(derivedFixTaskRef !== undefined ? { derivedFixTaskRef } : {}),
    ...(input.note !== undefined ? { note: input.note } : {}),
  }
}

function reviewSourceIndex(
  deps: TasksServiceDeps,
  settlements: SettlementRepo,
  taskId: string,
  definition: readonly string[],
): Map<string, 'definition' | 'settlement'> {
  const sourceByKey = new Map<string, 'definition' | 'settlement'>()
  definition.forEach((c) => {
    const k = normalizeCriterion(c)
    if (k !== '') sourceByKey.set(k, 'definition')
  })
  for (const sr of settlements.listByTask(taskId)) {
    for (const ar of parseAcResults(sr.ac_results_json, deps.onDiag)) {
      const k = normalizeCriterion(
        typeof ar.criterion === 'string' ? ar.criterion : '',
      )
      if (k !== '' && !sourceByKey.has(k)) sourceByKey.set(k, 'settlement')
    }
  }
  return sourceByKey
}

function mapReviewVerdict(
  input: ReviewTaskAcInput,
  r: ReviewTaskAcItem,
  definition: readonly string[],
  sourceByKey: ReadonlyMap<string, 'definition' | 'settlement'>,
  allowPrefix: boolean,
  verdictIndex: number,
): ReviewTaskAcVerdict {
  if (typeof r.met !== 'boolean') {
    throw new Error(
      `met must be a boolean, got ${String(r.met)} — met and evidence are both required per result item`,
    )
  }
  if (typeof r.evidence !== 'string' || r.evidence === '') {
    throw new Error(
      'evidence must be a non-empty string — met and evidence are both required per result item',
    )
  }
  const sources =
    r.sources === undefined
      ? []
      : r.sources.map((s) => {
          if (typeof s !== 'string' || normalizeCriterion(s) === '') {
            throw new Error(
              `sources must be non-empty settlement item texts, got ${JSON.stringify(s)}`,
            )
          }
          return s
        })
  const k = normalizeCriterion(r.criterion)
  const matched = k === '' ? undefined : sourceByKey.get(k)
  if (matched === undefined) {
    const available = definition.map((c, i) => `[${i + 1}] ${c}`).join(' | ')
    throw new Error(
      `criterion not recognized: '${r.criterion}' matches neither a task definition criterion ` +
        `nor any historical settlement item of this task; available definition criteria: ${available || '(none)'}`,
    )
  }
  // 回执预演：结论 → 任务定义判据的对齐面（同一对齐函数——exact / prefix / none）
  const aligned = alignSettledCriterion(r.criterion, definition, verdictIndex, {
    allowPrefix,
  })
  const alignedTo = aligned === null ? null : definition[aligned]!
  const alignment =
    aligned === null
      ? ('none' as const)
      : k === normalizeCriterion(alignedTo!)
        ? ('exact' as const)
        : ('prefix' as const)
  return {
    criterion: r.criterion,
    matched,
    met: r.met,
    evidence: r.evidence,
    alignedTo,
    alignment,
    sources,
  }
}

/** ② sources 覆盖闸：最新结算行（排序锚末位）的不可对齐项必须被 sources 并集全覆盖。
 * 返回最新结算的不可对齐项清单（回执 absorbed 面）。 */
function assertReviewSourcesCoverage(
  deps: TasksServiceDeps,
  settlements: SettlementRepo,
  taskId: string,
  definition: readonly string[],
  allowPrefix: boolean,
  results: readonly ReviewTaskAcVerdict[],
): ReturnType<typeof parseAcResults> {
  const history = settlements.listByTask(taskId)
  const latest = history[history.length - 1]
  const latestItems =
    latest !== undefined
      ? parseAcResults(latest.ac_results_json, deps.onDiag)
      : []
  const unalignable = latestItems.filter(
    (it, i) =>
      typeof it.criterion === 'string' &&
      alignSettledCriterion(it.criterion, definition, i, {
        allowPrefix,
      }) === null,
  )
  const settlementTexts = new Set(
    latestItems.map((it) =>
      normalizeCriterion(typeof it.criterion === 'string' ? it.criterion : ''),
    ),
  )
  const absorbedKeys = new Set<string>()
  for (const r of results) {
    for (const s of r.sources) {
      if (!settlementTexts.has(normalizeCriterion(s))) {
        throw new Error(
          `source '${s}' is not a settlement item of this task's latest settlement — sources must quote the ` +
            `absorbed worker settlement item text verbatim (normalization tolerates whitespace/full-width drift only)`,
        )
      }
      absorbedKeys.add(normalizeCriterion(s))
    }
  }
  const uncovered = unalignable.filter(
    (it) => !absorbedKeys.has(normalizeCriterion(it.criterion)),
  )
  if (uncovered.length > 0) {
    throw new Error(
      `sources coverage gate failed: the union of results[].sources must cover every unalignable item of ` +
        `this task's latest settlement (judged by the same alignment function); uncovered items: ` +
        `${uncovered.map((it) => `'${it.criterion}'`).join(', ')}`,
    )
  }
  return unalignable
}

/** 未达成派生修复卡（spec §2.4——复用既有 fix 链 blockSource 径，不新造派生机制）：
 * 复核对象通常已 success 结算（completed 终态）——先走既有人工纠偏边 completed→interrupted
 * 真化（settle.ts rejectLanding 同径），再经 addTask(sourceTask + blockSource=true) 挂等待边
 * 并同事务锁源置 blocked；fix 完成即恢复源任务并重派（现有 fix 链行为零改动）。修复卡简报
 * 携带未达成判据与复核证据（spec §2.4）。派生失败 fail-soft：diag warn 留痕，不回滚已落
 * 复核行（复核结论本身已定案——修复卡缺席由主会话按回执裁决）。 */
async function deriveReviewFixCard(
  deps: TasksServiceDeps,
  verbDeps: TasksVerbDeps,
  input: ReviewTaskAcInput,
  row: TaskStorageRow,
  unmet: readonly string[],
  results: readonly ReviewTaskAcVerdict[],
): Promise<{ slug: string; localId: string } | undefined> {
  try {
    if (
      (['completed', 'skipped', 'rejected'] as readonly string[]).includes(
        row.task_status,
      )
    ) {
      await transitionTask(verbDeps, {
        projectKey: input.projectKey,
        taskId: row.id,
        toStatus: 'interrupted',
        reason: `AC 复核未达成：${unmet.join('；')}`,
        actor: 'core', // 循环自动化纠偏——审计归因 core（rejectLanding 同口径）
      })
    }
    const fix = await addTask(verbDeps, {
      projectKey: input.projectKey,
      slug: input.taskRef.slug,
      title: `Fix: ${row.title}`,
      type: 'coding-fix',
      brief: [
        `任务 ${input.taskRef.slug}/${input.taskRef.localId} 经主会话 AC 复核未达成，派生修复卡（现有 fix 链——修复完成源任务自动恢复并重派）。`,
        ...results
          .filter((r) => !r.met)
          .map(
            (r) => `- 未达成判据：${r.criterion}\n  复核证据：${r.evidence}`,
          ),
        ...(input.note !== undefined ? [`复核备注：${input.note}`] : []),
      ].join('\n'),
      acceptanceCriteria: unmet, // 未达成判据即派生修复卡的 AC（域层 AC 门要求）
      sourceTask: {
        slug: input.taskRef.slug,
        localId: input.taskRef.localId,
      },
      blockSource: true,
    })
    return { slug: fix.slug, localId: fix.localId }
  } catch (cause) {
    emitDiagOrFallback(deps.onDiag, {
      level: 'warn',
      event: 'review-task-ac',
      message:
        `review_task_ac: fix card derivation failed for ${input.taskRef.slug}/${input.taskRef.localId}: ` +
        `${cause instanceof Error ? cause.message : String(cause)}`,
    })
    return undefined
  }
}

export type TasksService = ReturnType<typeof createTasksService>
