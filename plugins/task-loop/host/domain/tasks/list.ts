// listTasks/taskStats/taskGraph/taskSettlements——任务域读面列表族（core forge/tasks/list.ts
// + 容器语义 slug 化改造）。
// slug 化改造面：ContainerScope 双列（kind+source_id）→ project_key + slug 双列；TaskCard
// 任务源判别面 source{kind,slug} → containerSlug（run-dag 判别词退役）；taskSettlements
// 读源 = task_settlements（success 结算 commit_hash——settlements 单源化前向兼容）。
// search = 服务端过滤（中英双语）；sort：active 活跃度权重序 / created 创建降序。
import type Database from '@dsh-forge/lib-db'
import type { SQLInputValue } from 'node:sqlite'
import { z } from 'zod'
import {
  decodeJson,
  JSON_VALUE_SCHEMA,
  STRING_ARRAY_SCHEMA,
} from './json-decode.js'
import {
  TASK_STATUSES,
  TASK_STATUS_LABELS,
  TASK_TYPE_LABELS,
  type TaskStatus,
  type TaskType,
} from '@dsh-forge/lib-api/labels'
import { TASK_COLUMNS, taskTypeLabelOf, type TaskStorageRow } from './query.js'
import { READY_PREDICATE } from './claim.js'
import { countGatedPending } from './phase-gate.js'
import type {
  ContainerRef,
  TaskCard,
  TaskEdgeOrigin,
  TaskPrerequisiteSummary,
  TaskRef,
  TasksVerbDeps,
} from './types.js'

/** EQP 锚 ①：容器作用域任务扫描（project_key + slug 双列——idx_task_tasks_container 前缀） */
export const SQL_TASKS_BY_CONTAINER = `SELECT ${TASK_COLUMNS} FROM task_tasks WHERE project_key = ? AND slug = ?`

/** evidence_json 欠账声明两落点形（顶层 evidenceDebt / fields.evidenceDebt）。 */
const EVIDENCE_DEBT_SCHEMA = z.object({
  evidenceDebt: JSON_VALUE_SCHEMA.optional(),
  fields: z.object({ evidenceDebt: JSON_VALUE_SCHEMA.optional() }).optional(),
})

/** EQP 锚 ①b：容器作用域八态分布（chips 数据面） */
export const SQL_STATS_BY_CONTAINER = `SELECT task_status AS task_status, COUNT(*) AS n FROM task_tasks
  WHERE project_key = ? AND slug = ? GROUP BY task_status`

/** 循环来源判据 SQL 片段（单源导出——readTaskRows 的 latestClaimLoopSourced 键与
 * containerHasResumableTasks 循环来源挂起支读同一文本；无 claim 行 最新 claim 无
 * 循环标记 = 手工挂起，不命中）：最新一条 claim 记录带循环来源标记（loop_sourced=1）。
 * 语义约束：消费查询的外层 task_tasks 须以别名 t 引用（片段经 t.id 关联外层行）。 */
export const SQL_LATEST_CLAIM_LOOP_SOURCED = `(SELECT r.loop_sourced FROM task_records r
  WHERE r.task_id = t.id AND r.verb = 'claim'
  ORDER BY r.created_at DESC, r.id DESC LIMIT 1) = 1`

/** 循环来源判据查询键（ListTasksQuery 字段名单源——driver.ts restorePausedCards 经同键
 * 消费同一判据片段，读面侧由 readTaskRows 展开为 SQL_LATEST_CLAIM_LOOP_SOURCED） */
export const LATEST_CLAIM_LOOP_SOURCED_KEY = 'latestClaimLoopSourced' as const

/** active 排序活跃度权重（in_progress → blocked → interrupted → pending → suspended →
 * skipped → rejected → completed） */
export const ACTIVE_STATUS_WEIGHT: Readonly<Record<TaskStatus, number>> = {
  in_progress: 0,
  blocked: 1,
  interrupted: 2,
  pending: 3,
  suspended: 4,
  skipped: 5,
  rejected: 6,
  completed: 7,
}

/** 行读取（slug/statusFilter 动态 WHERE——一切占位参数化） */
function readTaskRows(
  db: Database.Database,
  projectKey: string,
  q: {
    slug?: string
    statusFilter?: readonly TaskStatus[]
    [LATEST_CLAIM_LOOP_SOURCED_KEY]?: boolean
  },
): TaskStorageRow[] {
  const clauses: string[] = ['project_key = ?']
  const params: SQLInputValue[] = [projectKey]
  if (q.slug !== undefined) {
    clauses.push('slug = ?')
    params.push(q.slug)
  }
  if (q.statusFilter !== undefined && q.statusFilter.length > 0) {
    clauses.push(`task_status IN (${q.statusFilter.map(() => '?').join(', ')})`)
    params.push(...q.statusFilter)
  }
  // 循环来源判据（Spec「登记的生命周期」——reconcile.ts / default-assembly.ts 同谓词读形）：
  // 最新一条 claim 记录带循环来源标记（loop_sourced=1）；无 claim 行 = 手工挂起，不命中。
  if (q.latestClaimLoopSourced === true) {
    clauses.push(SQL_LATEST_CLAIM_LOOP_SOURCED)
  }
  return db
    .prepare<
      SQLInputValue | undefined,
      TaskStorageRow
    >(`SELECT ${TASK_COLUMNS} FROM task_tasks t WHERE ${clauses.join(' AND ')}`)
    .all(...params)
}

/** search 匹配键集（标题/自然键/复合键 + 类型/状态中英标签 + 类型/状态原始码——标签与码
 * 均为 contracts 单源；界面副行直出原始类型码，码不可搜即「可见词搜不到」） */
export function taskSearchKeys(card: {
  slug: string
  localId: string
  title: string
  taskType: string
  taskStatus: TaskStatus
}): readonly string[] {
  return [
    card.title,
    card.slug,
    card.localId,
    `${card.slug}/${card.localId}`,
    card.taskType,
    card.taskStatus,
    // 类型标签位为 string（有 expert 取 expert 键）——词表外值回落原值
    TASK_TYPE_LABELS[card.taskType as TaskType]?.zh ?? card.taskType,
    TASK_TYPE_LABELS[card.taskType as TaskType]?.en ?? card.taskType,
    TASK_STATUS_LABELS[card.taskStatus].zh,
    TASK_STATUS_LABELS[card.taskStatus].en,
  ]
}

/** search 过滤（大小写不敏感子串；空/纯空白 = 全量放行） */
function matchesTaskSearch(
  search: string | undefined,
  card: Parameters<typeof taskSearchKeys>[0],
): boolean {
  const needle = (search ?? '').trim().toLowerCase()
  if (needle === '') return true
  return taskSearchKeys(card).some((h) => h.toLowerCase().includes(needle))
}

/** 行排序（active 活跃度权重 | created 创建降序 | interrupted 中断序） */
function sortTaskRows(
  rows: readonly TaskStorageRow[],
  sort: 'active' | 'created' | 'interrupted',
): TaskStorageRow[] {
  const byCreatedDesc = (a: TaskStorageRow, b: TaskStorageRow): number => {
    if (a.created_at !== b.created_at)
      return a.created_at < b.created_at ? 1 : -1
    return a.id < b.id ? -1 : a.id > b.id ? 1 : 0
  }
  const copy = [...rows]
  if (sort === 'created') return copy.sort(byCreatedDesc)
  if (sort === 'interrupted') {
    return copy.sort((a, b) => {
      if (a.updated_at !== b.updated_at)
        return a.updated_at < b.updated_at ? -1 : 1
      return a.id < b.id ? -1 : a.id > b.id ? 1 : 0
    })
  }
  return copy.sort((a, b) => {
    const wa = ACTIVE_STATUS_WEIGHT[a.task_status]
    const wb = ACTIVE_STATUS_WEIGHT[b.task_status]
    if (wa !== wb) return wa - wb
    return byCreatedDesc(a, b)
  })
}

/** 首 claim → 末 submit 时差（毫秒；记录缺时间/时差 ≤0/非有限 → undefined） */
function durationMs(
  firstClaim: string | null,
  lastSubmit: string | null,
): number | undefined {
  if (firstClaim === null || lastSubmit === null) return undefined
  const ms = new Date(lastSubmit).getTime() - new Date(firstClaim).getTime()
  return Number.isFinite(ms) && ms > 0 ? ms : undefined
}

const IN_CLAUSE_CHUNK_SIZE = 500

function rowsByTaskIdChunks<R>(
  db: Database.Database,
  sqlOfPlaceholders: (placeholders: string) => string,
  taskIds: readonly string[],
): R[] {
  const out: R[] = []
  for (let i = 0; i < taskIds.length; i += IN_CLAUSE_CHUNK_SIZE) {
    const chunk = taskIds.slice(i, i + IN_CLAUSE_CHUNK_SIZE)
    const placeholders = chunk.map(() => '?').join(', ')
    out.push(
      ...db
        .prepare<SQLInputValue | undefined, R>(sqlOfPlaceholders(placeholders))
        .all(...chunk),
    )
  }
  return out
}

/**
 * TaskCard 副行水化（单源单份——listTasks/taskGraph/taskDetail 三面共用；行序保持）。
 * 聚合读（task_id IN 请求行集限定，空行集零 SQL，超上限分块）：耗时（claim/submit 聚合
 * → 仅 completed）/ 前置摘要 挂接计数（双源 UNION 去重）/ fix 源自然键（fix_of_task_id → TaskRef）。
 *
 * 可选字段缺省 = 键缺席而非键在场值 undefined（toTaskSnapshot 同口径）：list_tasks tool 把
 * TaskCard 原样作为输出值返回，dsh harness 输出边界对显式 undefined 属性值判
 * 「value is not lossless JSON」拒绝整个工具结果。
 */
export function hydrateTaskCards(
  db: Database.Database,
  rows: readonly TaskStorageRow[],
): TaskCard[] {
  const taskIds = rows.map((r) => r.id)
  if (taskIds.length === 0) return []
  const durations = new Map<string, number>()
  for (const r of rowsByTaskIdChunks<{
    task_id: string
    first_claim: string | null
    last_submit: string | null
  }>(
    db,
    (inIds) => `SELECT task_id,
       MIN(CASE WHEN verb = 'claim' THEN created_at END) AS first_claim,
       MAX(CASE WHEN verb = 'submit' THEN created_at END) AS last_submit
     FROM task_records WHERE verb IN ('claim', 'submit') AND task_id IN (${inIds})
     GROUP BY task_id`,
    taskIds,
  )) {
    const ms = durationMs(r.first_claim, r.last_submit)
    if (ms !== undefined) durations.set(r.task_id, ms)
  }

  const prerequisites = new Map<string, TaskPrerequisiteSummary[]>()
  for (const r of rowsByTaskIdChunks<{
    task_id: string
    slug: string
    local_id: string
    task_status: TaskStatus
  }>(
    db,
    (
      inIds,
    ) => `SELECT e.task_id AS task_id, t.slug AS slug, t.local_id AS local_id, t.task_status AS task_status
     FROM task_edges e JOIN task_tasks t ON t.id = e.prerequisite_id
     WHERE e.task_id IN (${inIds})
     ORDER BY e.task_id, t.slug, t.local_id`,
    taskIds,
  )) {
    const list = prerequisites.get(r.task_id)
    if (list === undefined)
      prerequisites.set(r.task_id, [
        { slug: r.slug, localId: r.local_id, taskStatus: r.task_status },
      ])
    else
      list.push({
        slug: r.slug,
        localId: r.local_id,
        taskStatus: r.task_status,
      })
  }

  const sessionCounts = new Map<string, number>()
  const sessionIds = new Map<string, string[]>()
  for (const r of rowsByTaskIdChunks<{ task_id: string; session_id: string }>(
    db,
    (inIds) => `SELECT task_id, session_id FROM (
       SELECT task_id, session_id FROM task_session_links
       UNION
       SELECT task_id, session_id FROM task_records WHERE session_id IS NOT NULL
     ) WHERE session_id IS NOT NULL AND task_id IN (${inIds})
     GROUP BY task_id, session_id
     ORDER BY task_id, session_id`,
    taskIds,
  )) {
    const count = sessionCounts.get(r.task_id) ?? 0
    sessionCounts.set(r.task_id, count + 1)
    const ids = sessionIds.get(r.task_id)
    if (ids === undefined) sessionIds.set(r.task_id, [r.session_id])
    else ids.push(r.session_id)
  }

  const sourceRefs = new Map<string, TaskRef>()
  const sourceIds = [
    ...new Set(
      rows
        .map((r) => r.fix_of_task_id)
        .filter((id): id is string => id !== null),
    ),
  ]
  if (sourceIds.length > 0) {
    const placeholders = sourceIds.map(() => '?').join(', ')
    for (const r of db
      .prepare<
        SQLInputValue | undefined,
        { id: string; slug: string; local_id: string }
      >(`SELECT id, slug, local_id FROM task_tasks WHERE id IN (${placeholders})`)
      .all(...sourceIds)) {
      sourceRefs.set(r.id, { slug: r.slug, localId: r.local_id })
    }
  }

  return rows.map((row) => {
    // 畸形 ac_json 解码失败 = 键缺席（lossless 口径同 toTaskSnapshot——显式 undefined 拒）
    const acceptanceCriteria =
      row.ac_json !== null
        ? decodeJson(row.ac_json, STRING_ARRAY_SCHEMA, undefined, 'ac_json')
        : undefined
    return {
      taskId: row.id,
      slug: row.slug,
      localId: row.local_id,
      title: row.title,
      // 类型标签位：有 expert 取 expert 键，旧任务取原类型值
      taskType: taskTypeLabelOf(row),
      ...(row.expert !== null && row.expert !== ''
        ? { expert: row.expert }
        : {}),
      taskStatus: row.task_status,
      ...(row.priority !== null
        ? { priority: row.priority as TaskCard['priority'] }
        : {}),
      ...(row.task_status === 'completed' && durations.has(row.id)
        ? { actualDurationMs: durations.get(row.id) }
        : {}),
      prerequisites: prerequisites.get(row.id) ?? [],
      sessionCount: sessionCounts.get(row.id) ?? 0,
      ...(acceptanceCriteria !== undefined ? { acceptanceCriteria } : {}),
      ...(sessionIds.has(row.id) ? { sessionIds: sessionIds.get(row.id) } : {}),
      ...(row.fix_of_task_id !== null && sourceRefs.has(row.fix_of_task_id)
        ? { sourceTask: sourceRefs.get(row.fix_of_task_id) }
        : {}),
      // run-dag 判别面终态（slug 容器——source_kind 判别词退役）
      containerSlug: row.slug,
    }
  })
}

export interface ListTasksQuery {
  readonly projectKey: string
  /** 容器限定（缺席 = 全库） */
  readonly slug?: string
  readonly statusFilter?: readonly TaskStatus[]
  /** 循环来源判据（true = 仅最新 claim 记录 loop_sourced=1 的任务——循环启动恢复读面；
   * 键名与 driver.ts restorePausedCards 共用 LATEST_CLAIM_LOOP_SOURCED_KEY 单源） */
  readonly [LATEST_CLAIM_LOOP_SOURCED_KEY]?: boolean
  readonly search?: string
  readonly sort?: 'active' | 'created' | 'interrupted'
}

/** Interface 1 listTasks：search 中英过滤 + sort + TaskCard 副行水化 */
export async function listTasks(
  deps: TasksVerbDeps,
  q: ListTasksQuery,
): Promise<TaskCard[]> {
  const db = deps.db
  const rows = readTaskRows(db, q.projectKey, q)
  const matched =
    q.search === undefined
      ? rows
      : rows.filter((r) =>
          matchesTaskSearch(q.search, {
            slug: r.slug,
            localId: r.local_id,
            title: r.title,
            taskType: taskTypeLabelOf(r),
            taskStatus: r.task_status,
          }),
        )
  return hydrateTaskCards(db, sortTaskRows(matched, q.sort ?? 'active'))
}

export interface TaskStats {
  readonly total: number
  readonly byStatus: Record<TaskStatus, number>
  readonly unmetPending: number
  readonly gatedPending: number
}

export interface TaskStatsQuery {
  readonly projectKey: string
  readonly slug?: string
}

/**
 * follow 板指纹（廉价变更判断行源——tasks 基行 + 子表标量摘要单查询）：指纹相同 ⇒
 * TaskCardDto/TaskStats 相同（基行覆盖卡基字段与 ac_json；子表计数+时间戳覆盖
 * 耗时/前置/会话/结算四类副行与 stats 输入）。未变 tick 据此跳过全量水化与全板比对。
 */
export async function taskBoardFingerprint(
  deps: TasksVerbDeps,
  q: TaskStatsQuery,
): Promise<string> {
  const rows = readTaskRows(deps.db, q.projectKey, q)
  const childDigest = deps.db
    .prepare<
      SQLInputValue | undefined,
      {
        edges: string
        records: string
        sessions: string
        settlements: string
      }
    >(
      `SELECT
         (SELECT COUNT(*) || ':' || COALESCE(MAX(created_at), '') || ':' || COALESCE(MAX(updated_at), '') FROM task_edges) AS edges,
         (SELECT COUNT(*) || ':' || COALESCE(MAX(created_at), '') FROM task_records) AS records,
         (SELECT COUNT(*) || ':' || COALESCE(MAX(created_at), '') FROM task_session_links) AS sessions,
         (SELECT COUNT(*) || ':' || COALESCE(MAX(created_at), '') FROM task_settlements) AS settlements`,
    )
    .get()
  return JSON.stringify([rows, childDigest])
}

/** Interface 1 taskStats：total + 八态分布 + unmetPending + gatedPending（零计数态含 0 键） */
export async function taskStats(
  deps: TasksVerbDeps,
  q: TaskStatsQuery,
): Promise<TaskStats> {
  const db = deps.db
  const byStatus = Object.fromEntries(
    TASK_STATUSES.map((s) => [s, 0]),
  ) as Record<TaskStatus, number>
  const scope = q.slug === undefined ? undefined : { slug: q.slug }
  const rows = db
    .prepare<
      SQLInputValue | undefined,
      { task_status: TaskStatus; n: number }
    >(scope === undefined ? `SELECT task_status AS task_status, COUNT(*) AS n FROM task_tasks WHERE project_key = ? GROUP BY task_status` : SQL_STATS_BY_CONTAINER)
    .all(...(scope === undefined ? [q.projectKey] : [q.projectKey, q.slug]))
  let total = 0
  for (const r of rows) {
    if (r.task_status in byStatus) byStatus[r.task_status] = r.n
    total += r.n
  }
  const unmetPending = countUnmetPending(db, q.projectKey, scope)
  const gatedPending = countGatedPending(db, q.projectKey, scope)
  return { total, byStatus, unmetPending, gatedPending }
}

/** unmetPending 计数（pending 且存在未终态前置——EXISTS 半连接单查询；scope 可选） */
function countUnmetPending(
  db: Database.Database,
  projectKey: string,
  scope: { slug: string } | undefined,
): number {
  const scopeSql = scope === undefined ? '' : ` AND t.slug = ?`
  const args = scope === undefined ? [projectKey] : [projectKey, scope.slug]
  const row = db
    .prepare<SQLInputValue | undefined, { n: number }>(
      `SELECT COUNT(*) AS n FROM task_tasks t
       WHERE t.project_key = ? AND t.task_status = 'pending'${scopeSql}
         AND EXISTS (
           SELECT 1 FROM task_edges e JOIN task_tasks p ON p.id = e.prerequisite_id
           WHERE e.task_id = t.id AND p.task_status NOT IN ('completed', 'skipped')
         )`,
    )
    .get(...args)
  return row?.n ?? 0
}

export interface ContainerResumableQuery {
  readonly projectKey: string
  readonly slug: string
}

/**
 * 容器可续跑判定（/forge-schedule 实现中候选准入——单点函数，schedule 域只消费布尔）：
 * 单条 SQL 三支 EXISTS 任一命中即真——① 就绪 pending（READY_PREDICATE 单源，claim 就绪
 * 选择读同一常量）；② 已中断（runRound 每轮定向领取对象）；③ 循环来源挂起（最新 claim 行
 * loop_sourced=1——SQL_LATEST_CLAIM_LOOP_SOURCED 同源片段，restorePausedCards 恢复判据
 * 经 latestClaimLoopSourced 键读同一片段）。白名单三支天然排除被阻塞 手工挂起 未就绪
 * pending 进行中孤儿——不可续跑容器不进候选（编排链承诺续跑，不承诺处置阻塞）。
 */
export async function containerHasResumableTasks(
  deps: TasksVerbDeps,
  q: ContainerResumableQuery,
): Promise<boolean> {
  const row = deps.db
    .prepare<SQLInputValue | undefined, { n: number }>(
      `SELECT EXISTS (
         SELECT 1 FROM task_tasks t WHERE t.project_key = ? AND t.slug = ?
           AND (
             (t.task_status = 'pending' AND ${READY_PREDICATE})
             OR t.task_status = 'interrupted'
             OR (t.task_status = 'suspended' AND ${SQL_LATEST_CLAIM_LOOP_SOURCED})
           )
       ) AS n`,
    )
    .get(q.projectKey, q.slug)
  return (row?.n ?? 0) === 1
}

export interface TaskSettlementRow {
  readonly slug: string
  readonly localId: string
  /** 类型标签位：有 expert 取 expert 键，无 expert 的旧任务取原 task_type 词表值 */
  readonly taskType: string
  readonly fixDerived: boolean
  readonly commitHashes: string[]
  readonly evidenceDebtCount: number
}

/** 行组装可变形（TaskSettlementRow readonly 面的组装载体） */
interface MutableSettlementRow {
  slug: string
  localId: string
  taskType: string
  fixDerived: boolean
  commitHashes: string[]
  evidenceDebtCount: number
}

export interface TaskSettlementsQuery {
  readonly projectKey: string
  readonly slug: string
}

/**
 * taskSettlements——容器 completed 任务结算面批量读（wave 快照单批数据源）：
 * 读源 = task_settlements（success 结算 commit_hash；fix 派生判别 = fix_of_task_id；
 * evidenceDebt 计数 = evidence_json.fields.evidenceDebt）。跨任务 commit 去重与
 * fixes/commits/evidenceDebts 计数口径单源落消费面。
 */
export async function taskSettlements(
  deps: TasksVerbDeps,
  q: TaskSettlementsQuery,
): Promise<TaskSettlementRow[]> {
  const db = deps.db
  const rows = db
    .prepare<
      SQLInputValue | undefined,
      {
        slug: string
        local_id: string
        task_type: string
        expert: string | null
        fix_of_task_id: string | null
        commit_hash: string | null
        evidence_json: string | null
      }
    >(
      `SELECT t.slug AS slug, t.local_id AS local_id, t.task_type AS task_type,
         t.expert AS expert, t.fix_of_task_id AS fix_of_task_id, s.commit_hash AS commit_hash, s.evidence_json AS evidence_json
       FROM task_tasks t LEFT JOIN task_settlements s ON s.task_id = t.id AND s.result = 'success'
       WHERE t.project_key = ? AND t.slug = ? AND t.task_status = 'completed'
       ORDER BY t.created_at, t.id, s.created_at, s.seq`,
    )
    .all(q.projectKey, q.slug)
  const byTask = new Map<string, MutableSettlementRow>()
  for (const r of rows) {
    let row = byTask.get(r.local_id)
    if (row === undefined) {
      row = {
        slug: r.slug,
        localId: r.local_id,
        taskType: taskTypeLabelOf(r),
        fixDerived: r.fix_of_task_id !== null,
        commitHashes: [],
        evidenceDebtCount: 0,
      }
      byTask.set(r.local_id, row)
    }
    if (
      r.commit_hash !== null &&
      r.commit_hash !== '' &&
      !row.commitHashes.includes(r.commit_hash)
    ) {
      row.commitHashes.push(r.commit_hash)
    }
    if (r.evidence_json !== null) {
      const evidence = decodeJson(
        r.evidence_json,
        EVIDENCE_DEBT_SCHEMA,
        undefined,
        'evidence_json',
      )
      const debt = evidence?.evidenceDebt ?? evidence?.fields?.evidenceDebt
      if (debt !== undefined) row.evidenceDebtCount += 1
    }
  }
  return [...byTask.values()]
}

export interface TaskGraphEdge {
  readonly taskId: string
  readonly prerequisiteId: string
  readonly origin: TaskEdgeOrigin
}

export interface TaskGraphQuery {
  readonly projectKey: string
  readonly slug: string
}

export interface TaskGraph {
  readonly tasks: TaskCard[]
  readonly edges: TaskGraphEdge[]
}

/** Interface 1 taskGraph：容器子图（TaskCard 全量水化 + 边三元组——DAG/泳道渲染源） */
export async function taskGraph(
  deps: TasksVerbDeps,
  q: TaskGraphQuery,
): Promise<TaskGraph> {
  const db = deps.db
  const rows = db
    .prepare<SQLInputValue | undefined, TaskStorageRow>(SQL_TASKS_BY_CONTAINER)
    .all(q.projectKey, q.slug)
  const tasks = hydrateTaskCards(db, sortTaskRows(rows, 'created'))
  const edges = db
    .prepare<SQLInputValue | undefined, TaskGraphEdge>(
      `SELECT e.task_id AS taskId, e.prerequisite_id AS prerequisiteId, e.origin AS origin
       FROM task_edges e JOIN task_tasks t ON t.id = e.task_id
       WHERE t.project_key = ? AND t.slug = ? ORDER BY e.task_id, e.prerequisite_id`,
    )
    .all(q.projectKey, q.slug)
  return { tasks, edges }
}

export type { ContainerRef }
