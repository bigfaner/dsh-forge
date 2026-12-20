// claimTask——任务域派发动词
// 容器语义 slug 化改造）。定位：任务域。actor 由通道推断：claimTask = tool 专属动词，
// claim 记录 actor 恒 'plugin-tool'。
//
// slug 化改造面：
// · 容器限定 = project_key + slug 双列（source_kind 判别词退役）；
// · exclusivityGuard 目标投影（registry LoopSourceRef 键面）slug 化：{ slug, localId,
// taskStatus }——sourceKind 判别词退役；
// · PHASE_SUMMARY 相位机注入随 features 表退役摘除（数据源已断——code-design §简报差量）；
// · resolveWorkerContext 注入面 source 形 → slug 单键。
//
// 单事务全成全败（Hard Rule）：目标解析（显式 taskRef 盲选）→ 守卫（依赖全 ∈ {completed,
// skipped}）→ dispatchPrompt 合成（领取瞬间取数：BLOCKERS 快照）→ 转移（pending/blocked →
// in_progress，agent 面矩阵先验）或幂等重入 → claim 记录（dispatch_digest）→ links
// upsert-ignore；闭包尾部（提交后）emitTasksChanged。就绪选择仅扫 pending 池（Hard Rule）；
// 无就绪任务 → { task: null } Z1 出口信号（纯读零写入，不发射事件）。
import type { SQLInputValue } from 'node:sqlite'
import type Database from '@dsh-forge/lib-db'
import type { TaskStatus } from '@dsh-forge/lib-api/labels'
import { z } from 'zod'
import { withTransaction } from '@dsh-forge/lib-db'
import {
  decodeJson,
  STRING_ARRAY_SCHEMA,
  STRING_RECORD_SCHEMA,
  type JsonDecodeDiag,
} from './json-decode.js'
import {
  DependenciesUnmetError,
  InvalidTransitionError,
  TaskNotFoundError,
} from './errors.js'
import { composeDispatchPrompt } from './prompt/compose.js'
import {
  assertNoBareInterpolation,
  composePersona,
  composePersonaWithProfile,
} from './prompt/persona.js'
import { dispatchDigest } from './prompt/digest.js'
import {
  TASK_COLUMNS,
  resolveTaskById,
  resolveTaskRef,
  toTaskSnapshot,
  type TaskStorageRow,
} from './query.js'
import {
  SATISFYING_TASK_STATUSES,
  actionTargets,
  assertActionAllowed,
} from './state-machine.js'
import type {
  ContainerRef,
  TaskPrerequisiteSummary,
  TaskPriority,
  TaskRef,
  TasksVerbDeps,
  TestBaselineBrief,
} from './types.js'

export type { TasksVerbDeps }

/** id 直查（内部水化面——命中已由查询构造保证，未命中 = 漂移不可达） */
function taskById(
  db: Database.Database,
  taskId: string,
): TaskStorageRow | undefined {
  return db
    .prepare<
      SQLInputValue | undefined,
      TaskStorageRow
    >(`SELECT ${TASK_COLUMNS} FROM task_tasks WHERE id = ?`)
    .get(taskId)
}

/** 就绪判定谓词（守卫与就绪集共用同判定；导出单源——list.ts containerHasResumableTasks
 * 就绪 pending 支复用同一 SQL 文本，口径漂移在编译期单点收敛）——阶段门已退役
 * 就绪只判依赖边，验证类任务先后由拆解时
 * 生成的依赖边表达 */
export const READY_PREDICATE = `NOT EXISTS (
  SELECT 1 FROM task_edges e JOIN task_tasks p ON p.id = e.prerequisite_id
  WHERE e.task_id = t.id AND p.task_status NOT IN ('completed', 'skipped'))`

/** priority 线性序（P0 > P1 > P2 > 缺省——NULL 排末位） */
const PRIORITY_RANK = `CASE t.priority WHEN 'P0' THEN 0 WHEN 'P1' THEN 1 WHEN 'P2' THEN 2 ELSE 3 END`

/** fix 优先键（block_source 挂接的 fix 任务——isFixTask 单源谓词 SQL 面 = fix_of_task_id IS NOT NULL） */
const FIX_FIRST = `(CASE WHEN t.fix_of_task_id IS NOT NULL THEN 0 ELSE 1 END)`

/** Z1 出口（无就绪任务——纯读零变更；dispatchPrompt/persona 空串、reclaimed=false） */
function noReadyExit(): ClaimTaskResult {
  return {
    task: null,
    dispatchPrompt: '',
    persona: '',
    digest: '',
    reclaimed: false,
  }
}

/** claim 入参（slug 化终态——source 容器限定单键 slug） */
export interface ClaimTaskInput {
  readonly projectKey: string
  readonly sessionId: string
  /** 盲选容器限定（缺席 = 全库就绪池；在场 = 仅该容器——slug 单键） */
  readonly source?: ContainerRef
  /** 显式自然键领取 */
  readonly taskRef?: TaskRef
  /** adopt 定向领取（循环恢复径——接管既有 in_progress/interrupted，忽略 links） */
  readonly adopt?: TaskRef
  /** 循环来源标记（claim 记录持久痕迹） */
  readonly loopSourced?: boolean
  /** 效度比对检出根（缺席 = 机制惰性不判） */
  readonly checkoutRoot?: string
  /** 循环独占守卫（registry LoopSourceRef slug 化键面：{ slug, localId, taskStatus }） */
  readonly exclusivityGuard?: (target: {
    readonly slug: string
    readonly localId: string
    readonly taskStatus: TaskStatus
  }) => void
  /**
   * 跨容器/跨 spec 硬前置门（缺口三——目标解析后、转移事务前异步现查；抛错 = 整体拒绝
   * 零状态残留，任务保持 pending）。核验逻辑归 spec-gate.ts 单源；本面只透传目标上下文。
   */
  readonly specGate?: (target: {
    readonly slug: string
    readonly localId: string
    readonly context: Readonly<Record<string, string>>
  }) => Promise<void>
  /** e2e 红灯基线清单（循环入场基线门——领取瞬间传入） */
  readonly e2eBaselineRedCases?: readonly string[]
  /** 测试基线两形态载荷（驱动器 claim 时现查合成） */
  readonly testBaseline?: TestBaselineBrief
}

export interface ClaimTaskResult {
  readonly task: ReturnType<typeof toTaskSnapshot> | null
  readonly dispatchPrompt: string
  readonly persona: string
  readonly digest: string
  readonly reclaimed: boolean
  readonly expertKey?: string
}

/**
 * 盲选重入解析（C1）：本会话 links 已挂接的 in_progress 任务（最新挂接优先）；缺席 →
 * undefined（盲选不领他会话 in_progress——双 dispatcher 不双派发）。source 在场 = 容器限定
 * （project_key + slug 双列）——仅回领同容器挂接行。
 */
function latestInProgressBySession(
  db: Database.Database,
  projectKey: string,
  sessionId: string,
  source: ContainerRef | undefined,
): TaskStorageRow | undefined {
  const linked = db
    .prepare<
      SQLInputValue | undefined,
      { task_id: string }
    >(`SELECT task_id FROM task_session_links WHERE session_id = ? ORDER BY created_at DESC, id DESC`)
    .all(sessionId)
  for (const { task_id } of linked) {
    const row = taskById(db, task_id)
    if (row?.task_status !== 'in_progress') continue
    if (row.project_key !== projectKey) continue
    if (source !== undefined && row.slug !== source.slug) continue
    return row
  }
  return undefined
}

/**
 * 就绪选择：①分支延续——范围内最近满足任务的就绪 pending 直接后继（多后继时 fix 优先；
 * 阶段门退役——不再按类型排除验证类）；
 * ②无延续 → 就绪 pending 池按 fix 优先 → priority → 创建序。
 * 仅扫 pending 池（Hard Rule）；scope = project_key + slug 容器限定；缺席 = 全库。
 */
function selectReadyTask(
  db: Database.Database,
  projectKey: string,
  source: ContainerRef | undefined,
): TaskStorageRow | undefined {
  const scope = source === undefined ? '' : ` AND t.slug = ?`
  const scopeArgs = source === undefined ? [] : [source.slug]

  // ① 分支延续锚点：最近满足任务（同 scope）
  const anchor = db
    .prepare<SQLInputValue | undefined, { id: string }>(
      `SELECT id FROM task_tasks t WHERE t.project_key = ? AND t.task_status IN ('completed', 'skipped')${scope}
       ORDER BY t.updated_at DESC, t.id DESC LIMIT 1`,
    )
    .get(projectKey, ...scopeArgs)
  if (anchor !== undefined) {
    const successor = db
      .prepare<SQLInputValue | undefined, { id: string }>(
        `SELECT t.id FROM task_edges e JOIN task_tasks t ON t.id = e.task_id
         WHERE e.prerequisite_id = ? AND t.task_status = 'pending'
           AND ${READY_PREDICATE}
         ORDER BY ${FIX_FIRST}, ${PRIORITY_RANK}, t.created_at, t.id LIMIT 1`,
      )
      .get(anchor.id)
    if (successor !== undefined) return taskById(db, successor.id)
  }

  // ② 就绪池：fix 优先 → priority → 创建序
  const ready = db
    .prepare<SQLInputValue | undefined, { id: string }>(
      `SELECT t.id FROM task_tasks t WHERE t.project_key = ? AND t.task_status = 'pending'${scope} AND ${READY_PREDICATE}
       ORDER BY ${FIX_FIRST}, ${PRIORITY_RANK}, t.created_at, t.id LIMIT 1`,
    )
    .get(projectKey, ...scopeArgs)
  if (ready !== undefined) return taskById(db, ready.id)

  return undefined
}

/** 前置快照（守卫判定 + BLOCKERS 注入同源——领取瞬间取数） */
function readPrerequisiteSnapshot(
  db: Database.Database,
  taskId: string,
): TaskPrerequisiteSummary[] {
  return db
    .prepare<SQLInputValue | undefined, TaskPrerequisiteSummary>(
      `SELECT t.slug AS slug, t.local_id AS localId, t.task_status AS taskStatus
       FROM task_edges e JOIN task_tasks t ON t.id = e.prerequisite_id
       WHERE e.task_id = ? ORDER BY t.slug, t.local_id`,
    )
    .all(taskId)
}

/** 源 → 本任务 origin='fix-chain' 等待边在场判定（同缝拦截判据第二支——claim 径快照附载） */
function hasFixChainEdge(db: Database.Database, taskId: string): boolean {
  return (
    db
      .prepare(
        `SELECT 1 FROM task_edges WHERE task_id = ? AND origin = 'fix-chain' LIMIT 1`,
      )
      .get(taskId) !== undefined
  )
}

/**
 * claim 守卫（依赖终态守卫）：前置全 ∈ {completed, skipped} 才放行；未满足 →
 * ERR_DEPENDENCIES_UNMET。适用一切 claim 路径（含幂等重入）。
 */
function assertDependenciesMet(
  prereqs: readonly TaskPrerequisiteSummary[],
): void {
  const unmet = prereqs.filter(
    (p) =>
      !(SATISFYING_TASK_STATUSES as readonly string[]).includes(p.taskStatus),
  )
  if (unmet.length > 0) throw new DependenciesUnmetError({ unmet })
}

/** Interface 1 claimTask：守卫 + 就绪选择 + dispatchPrompt 合成 + links + 幂等重入 */
export async function claimTask(
  deps: TasksVerbDeps,
  input: ClaimTaskInput,
): Promise<ClaimTaskResult> {
  const db = deps.db
  const now = new Date().toISOString()

  // 事务外纯读段（档案取用纯读不落事务窗口：单连接 BEGIN IMMEDIATE 之前完成）。
  // ① 目标解析：adopt 定向领取 显式 taskRef 盲选 = 本会话 in_progress 重入 → 就绪选择
  // （阶段门已退役——fresh-claim 容器门守卫与 gate 弹性兜底领取随门退役，
  //
  let row: TaskStorageRow | undefined
  if (input.adopt !== undefined) {
    row = resolveTaskRef(db, input.projectKey, input.adopt)
  } else if (input.taskRef !== undefined) {
    row = resolveTaskRef(db, input.projectKey, input.taskRef)
  } else {
    row =
      latestInProgressBySession(
        db,
        input.projectKey,
        input.sessionId,
        input.source,
      ) ?? selectReadyTask(db, input.projectKey, input.source)
  }
  if (row === undefined) return noReadyExit() // Z1 出口（纯读零变更，不发射事件）
  const target: TaskStorageRow = row

  // ①¼ 跨 spec 硬前置门（缺口三——一切写入之前；抛错 = 整体拒绝零状态残留）：
  // context 的 spec_gate 声明逐条核验，未达简报要求的状态即拒（不领取 + 留诊断）。
  if (input.specGate !== undefined) {
    const context =
      target.context_json !== null
        ? (decodeJson(
            target.context_json,
            STRING_RECORD_SCHEMA,
            deps.onDiag,
            'context_json',
          ) ?? {})
        : {}
    await input.specGate({
      slug: target.slug,
      localId: target.local_id,
      context,
    })
  }

  // ①½ 循环独占守卫（slug 化键面；宿主循环自身的 loopSourced claim 不携带）：
  // 目标解析命中即判，位于一切写入之前。守卫抛错 = 整体拒绝零状态残留。
  input.exclusivityGuard?.({
    slug: target.slug,
    localId: target.local_id,
    taskStatus: target.task_status,
  })

  // ② 守卫（一切路径——含重入：前置回归即拒）
  const prereqs = readPrerequisiteSnapshot(db, target.id)
  assertDependenciesMet(prereqs)

  // ③ dispatchPrompt 合成 + ③b worker persona 合成（事务外纯读——领取瞬间取数）
  const { dispatchPrompt, digest } = composeClaimPrompt(
    deps,
    db,
    target,
    prereqs,
    input,
  )
  const { persona, expertKey } = await composeClaimPersona(deps, input, target)

  const result = claimInTransaction(
    db,
    deps,
    target,
    input,
    dispatchPrompt,
    digest,
    persona,
    expertKey,
    now,
  )

  if (result.task !== null) deps.events.emitTasksChanged(input.projectKey)
  return result
}

/** ③ dispatchPrompt 合成（领取瞬间取数——BLOCKERS 快照 + 任务规格内嵌 + CONTEXT 行；
 * PHASE_SUMMARY 行随相位机退役摘除） */
function composeClaimPrompt(
  deps: TasksVerbDeps,
  db: Database.Database,
  target: TaskStorageRow,
  prereqs: TaskPrerequisiteSummary[],
  input: ClaimTaskInput,
): { dispatchPrompt: string; digest: string } {
  const sourceRow =
    target.fix_of_task_id === null
      ? undefined
      : taskById(db, target.fix_of_task_id)
  const sourceRef =
    sourceRow === undefined
      ? undefined
      : { slug: sourceRow.slug, localId: sourceRow.local_id }
  const evidenceState = deps.resolveEvidencePointer?.(
    input.projectKey,
    target.slug,
    target.local_id,
    input.checkoutRoot,
  )
  const dispatchPrompt = composeDispatchPrompt({
    slug: target.slug,
    localId: target.local_id,
    title: target.title,
    ...(target.brief !== null ? { brief: target.brief } : {}),
    ...(target.ac_json !== null
      ? {
          acceptanceCriteria:
            decodeJson(
              target.ac_json,
              STRING_ARRAY_SCHEMA,
              deps.onDiag,
              'ac_json',
            ) ?? [],
        }
      : {}),
    ...(target.scope_json !== null
      ? { scope: safeParseScope(target.scope_json, deps.onDiag) }
      : {}),
    ...(target.context_json !== null
      ? {
          context:
            decodeJson(
              target.context_json,
              STRING_RECORD_SCHEMA,
              deps.onDiag,
              'context_json',
            ) ?? {},
        }
      : {}),
    taskType: target.task_type,
    priority: (target.priority as TaskPriority | null) ?? undefined,
    ...(target.tiers !== null
      ? {
          tiers:
            decodeJson(
              target.tiers,
              STRING_ARRAY_SCHEMA,
              deps.onDiag,
              'tiers',
            ) ?? [],
        }
      : {}),
    blockers: prereqs.length > 0 ? prereqs : undefined,
    sourceTask: sourceRef,
    ...(evidenceState !== undefined
      ? {
          evidencePointer: evidenceState.pointer,
          evidenceStale: evidenceState.stale,
        }
      : {}),
    ...(input.e2eBaselineRedCases !== undefined
      ? { e2eBaselineRedCases: input.e2eBaselineRedCases }
      : {}),
    ...(input.testBaseline !== undefined
      ? { testBaseline: input.testBaseline }
      : {}),
  })
  return { dispatchPrompt, digest: dispatchDigest(dispatchPrompt) }
}

/** ③b worker persona 合成（档案人格段 + 程序段；档案 fail-loud 抛错带任务身份锚 data.taskRef）。
 * 专家键只取任务 expert 列（context.expert 路由
 * 与类型映射退役：带 context.expert 的旧任务按无 expert 处理，派发走通用 worker 档）；
 * 专家缺席/禁用/服务缺席 = 程序段 persona 兜底（派发路由按通用 worker 档裁定）。 */
async function composeClaimPersona(
  deps: TasksVerbDeps,
  input: ClaimTaskInput,
  target: TaskStorageRow,
): Promise<{ persona: string; expertKey: string | undefined }> {
  const complexity = (target.complexity ?? 'medium') as Parameters<
    typeof composePersona
  >[0]
  try {
    const expertKey =
      target.expert !== null && target.expert !== '' ? target.expert : undefined
    let profile:
      | Awaited<ReturnType<NonNullable<TasksVerbDeps['resolveExpertProfile']>>>
      | undefined
    try {
      profile =
        expertKey === undefined
          ? undefined
          : await deps.resolveExpertProfile?.(expertKey)
    } catch {
      // 专家键指向缺席/禁用档案 = 派发面降级语义，claim 不阻断：
      // 程序段 persona 兜底（派发路由按通用 worker 档裁定）
      profile = undefined
    }
    const resolvedExpertKey = profile?.expertKey ?? expertKey
    const persona =
      profile === undefined
        ? composePersona(complexity)
        : composePersonaWithProfile(profile, complexity)
    const workerContext = await deps.resolveWorkerContext?.(
      input.projectKey,
      { slug: target.slug },
      target.local_id,
    )
    const personaWithAnchors =
      workerContext !== undefined && workerContext !== ''
        ? `${persona}\n\n${workerContext}`
        : persona
    assertNoBareInterpolation(personaWithAnchors, 'claim:personaWithAnchors')
    return { persona: personaWithAnchors, expertKey: resolvedExpertKey }
  } catch (cause) {
    throw Object.assign(
      cause instanceof Error ? cause : new Error(String(cause)),
      {
        data: {
          phase: 'claim-persona',
          taskRef: { slug: target.slug, localId: target.local_id },
          taskTitle: target.title,
        },
      },
    )
  }
}

function claimInTransaction(
  db: Database.Database,
  deps: TasksVerbDeps,
  target: TaskStorageRow,
  input: ClaimTaskInput,
  dispatchPrompt: string,
  digest: string,
  persona: string,
  expertKey: string | undefined,
  now: string,
): ClaimTaskResult {
  return withTransaction(db, (): ClaimTaskResult => {
    // ④ 转移或幂等重入（判定与 UPDATE 基于事务体内重读的当前态——TOCTOU 防线）
    const current = taskById(db, target.id)
    if (current === undefined) {
      throw new TaskNotFoundError({
        projectKey: input.projectKey,
        taskId: target.id,
      })
    }
    const drifted = current.task_status !== target.task_status
    const reclaimed = current.task_status === 'in_progress'
    if (!reclaimed) {
      // 双键校验（动作 claimTask 登记在 pending / blocked / interrupted → in_progress）
      assertActionAllowed(current.task_status, 'in_progress', 'claimTask')
      const changed = db
        .prepare(
          `UPDATE task_tasks SET task_status = 'in_progress', updated_at = ? WHERE id = ? AND task_status = ?`,
        )
        .run(now, current.id, current.task_status)
      if (changed.changes === 0) {
        throw new InvalidTransitionError({
          current: current.task_status,
          to: 'in_progress',
          face: 'agent',
          allowed: actionTargets(current.task_status, 'claimTask'),
          action: 'claimTask',
        })
      }
    } else if (drifted && input.adopt === undefined) {
      // 快照漂移入 in_progress：他会话并发领走（TOCTOU）——非 adopt 径拒绝
      throw new InvalidTransitionError({
        current: 'in_progress',
        to: 'in_progress',
        face: 'agent',
        allowed: actionTargets('in_progress', 'claimTask'),
        action: 'claimTask',
      })
    }

    // ⑤ claim 记录（digest 落库——全文不入库；loop_sourced 循环来源标记）
    db.prepare(
      `INSERT INTO task_records (task_id, verb, from_status, to_status, dispatch_digest, loop_sourced, actor, session_id,
         created_at, updated_at)
       VALUES (?, 'claim', ?, ?, ?, ?, 'plugin-tool', ?, ?, ?)`,
    ).run(
      target.id,
      reclaimed ? null : current.task_status,
      reclaimed ? null : 'in_progress',
      digest,
      input.loopSourced === true ? 1 : 0,
      input.sessionId,
      now,
      now,
    )

    // ⑥ links upsert-ignore（claim = 唯一写源）
    db.prepare(
      `INSERT OR IGNORE INTO task_session_links (task_id, session_id, created_at, updated_at)
       VALUES (?, ?, ?, ?)`,
    ).run(target.id, input.sessionId, now, now)

    // ⑦ 快照（fresh claim 写后重读；重入行原样）；fix-chain 等待边标志随 claim 径附载
    // （同缝拦截判据第二支）
    const snapshot = toTaskSnapshot(
      reclaimed ? current : resolveTaskById(db, input.projectKey, target.id),
      deps.onDiag,
    )
    const fixChainEdge = hasFixChainEdge(db, target.id)
    return {
      task: fixChainEdge ? { ...snapshot, hasFixChainEdge: true } : snapshot,
      dispatchPrompt,
      persona,
      digest,
      reclaimed,
      ...(expertKey !== undefined ? { expertKey } : {}),
    }
  })
}

/** spawn 未启动释放入参（认领退回） */
export interface ReleaseClaimInput {
  readonly projectKey: string
  readonly sessionId: string
  readonly taskRef: TaskRef
  /** 释放原因（transition 记录 note——指向性留痕） */
  readonly reason: string
}

/**
 * releaseClaimedTask——spawn 未启动认领退回（第二半）：claim 成功后 spawn 失败
 * （worker 未真正启动）时把 in_progress 认领退回 pending 可重领，避免循环 halt 后任务悬死。
 * in_progress → pending 登记于 agent 面边表（动作 releaseClaimedTask），写入前经双键校验。
 * 仅 in_progress 行生效（幂等：已推进 interrupted/completed 等 = no-op false 零写入零事件，
 * 「worker 已启动后异常退出」的既有处理径不受影响）。转移 + transition 记录（note = reason）
 * 单事务；释放后 emitTasksChanged。
 */
export async function releaseClaimedTask(
  deps: TasksVerbDeps,
  input: ReleaseClaimInput,
): Promise<boolean> {
  const db = deps.db
  const now = new Date().toISOString()
  const released = withTransaction(db, (): boolean => {
    const row = resolveTaskRef(db, input.projectKey, input.taskRef)
    if (row.task_status !== 'in_progress') return false
    assertActionAllowed(row.task_status, 'pending', 'releaseClaimedTask')
    const changed = db
      .prepare(
        `UPDATE task_tasks SET task_status = 'pending', updated_at = ? WHERE id = ? AND task_status = 'in_progress'`,
      )
      .run(now, row.id)
    if (changed.changes === 0) return false
    db.prepare(
      `INSERT INTO task_records (task_id, verb, from_status, to_status, note, actor, session_id, created_at, updated_at)
       VALUES (?, 'transition', 'in_progress', 'pending', ?, 'core', ?, ?, ?)`,
    ).run(row.id, input.reason, input.sessionId, now, now)
    return true
  })
  if (released) deps.events.emitTasksChanged(input.projectKey)
  return released
}

const TASK_SCOPE_MAP_SCHEMA = z.record(z.string(), z.array(z.string()))

function safeParseScope(
  raw: string,
  onDiag?: JsonDecodeDiag,
): Record<string, readonly string[]> | undefined {
  return decodeJson(raw, TASK_SCOPE_MAP_SCHEMA, onDiag, 'scope_json')
}
