// listTasks/taskStats/taskGraph——任务域读面列表族（任务 2.6；tech-design §Interface 1 读面
// 五法之列表族 + TaskCard 副行承重字段表逐项）。定位：业务（forge/tasks 子域）——只读
// prepared statements，零事务零事件（读面直读 Hard Rule：即时判据 = 单次重取见新值——
// 禁 watch/回流/快照同步，lint-imports 扫描器机械兜底）。
// M3 2.5 读面泛化：source 容器作用域 feature/proposal 双轨同形（resolveContainerScope
// 单源——成链撞键下 kind+source_id 判别）；taskStats 池快照派生 unmetPending 同 scope 口径。
//
// TaskCard 副行水化四件（Interface 1 承重字段表）：
//   · actualDurationMs（仅 completed——core 水化「首 claim → 末 submit 时差」；记录缺时间/
//     时差 ≤0 不显示——XhYm 格式化归 UI）；
//   · prerequisites（自然键 + 当前状态——TaskPrerequisiteSummary）；
//   · sessionCount（links ∪ records 双源去重会话数）；
//   · sourceTask（fix 链源自然键——fix 源标）。
//
// search = 服务端 core 过滤（中英双语——标题/自然键/复合键/类型/状态标签常量匹配；IME 安全
// = 前端仅更新内容区，归 3.5）。sort：active = 活跃度权重序（PRD「in_progress→blocked→
// pending→…→completed」——'…' 展开 = suspended→skipped→rejected，非终态尽前、completed
// 殿后）/ created = created_at 降序；组内同决（created 降序 + id 升序恒稳定决胜）。
//
// 四域互禁 import 彼此（Hard Rule）——small-domains/list-utils 不外溢，search 匹配与排序
// 域内单份同口径落位（行为 pin 于本域测试）。EQP 锚四枚（SC2 数据面——list.test 断言）：
// SQL_TASKS_BY_CONTAINER（→ idx_tasks_source_status·M3 2.5 kind 参数化双轨泛化）/
// SQL_STATS_BY_CONTAINER（chips 七态分布同索引）/ RECORDS_BY_TASK_SQL（query.ts →
// idx_records_task）/ LINKS_BY_SESSION_SQL（session-links.ts → idx_tsl_session）。
import type Database from '@dsh-forge/lib-db'
import { TASK_STATUSES, TASK_STATUS_LABELS, TASK_TYPE_LABELS, type TaskStatus, type TaskType } from '@dsh-forge/lib-api/labels'
import { type ContainerRef, type ListTasksQuery, type TaskCard, type TaskGraph, type TaskGraphEdge, type TaskGraphQuery, type TaskPrerequisiteSummary, type TaskRef, type TaskSettlementRow, type TaskSettlementsQuery, type TaskStats, type TaskStatsQuery } from '@dsh-forge/lib-api/dto/forge'
import type { ForgeWorkspaceStore } from '../workspace/store.js'
import { TASK_COLUMNS, type TaskStorageRow } from './query.js'
import { countGatedPending } from './phase-gate.js'

/** 读面装配依赖（service.ts 装配面结构传入——与 query.ts TasksQueryDeps 同形） */
export interface TasksListDeps {
  /** 每工作区任务库惰性句柄（projectId → ensureOpen） */
  readonly store: ForgeWorkspaceStore
}

/** EQP 锚 ①：容器作用域任务扫描（taskGraph.tasks 恒用；listTasks source 给定同基形）。
 *  M3 2.5 读面泛化：source_kind 参数化双轨（feature/proposal 同形——成链撞键下 kind 判别）；
 *  命中 idx_tasks_source_status（source_id 前缀）。 */
export const SQL_TASKS_BY_CONTAINER = `SELECT ${TASK_COLUMNS} FROM tasks WHERE source_kind = ? AND source_id = ?`

/** EQP 锚 ①b：容器作用域七态分布（taskStats scoped——chips 数据面）。
 *  (source_id, task_status) 索引前缀 + GROUP BY 覆盖——chips 查询同索引命中。 */
export const SQL_STATS_BY_CONTAINER = `SELECT task_status AS task_status, COUNT(*) AS n FROM tasks
  WHERE source_kind = ? AND source_id = ? GROUP BY task_status`

/**
 * active 排序活跃度权重（PRD 流程二「in_progress → blocked → pending → … → completed」——
 * '…' 展开 = suspended → skipped → rejected：活跃态尽前（处理中/受阻/待办/挂起），弃置态
 * 居中，completed 殿后（最不活跃））。S3 插入 interrupted（中断待恢复——恢复优先，居 blocked
 * 与 pending 之间；既有相对序不变）。
 */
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

/** 容器作用域双列（M3 2.5 读面泛化产物——readTaskRows/taskStats/taskGraph 同源消费） */
interface ContainerScope {
  readonly kind: 'feature' | 'proposal'
  readonly sourceId: string
}

/** 容器引用 → 作用域双列（按 kind 解析对应表 id；未命中 = undefined → 读面空结果，零 404）。
 *  M3 2.5 读面泛化：feature/proposal 双轨同形——成链撞键（同 slug 的 feature 与 proposal
 *  并存）下 kind + source_id 双列判别（claim 盲选 = kind+slug 直筛同判别口径；读面走
 *  source_id 解析——EQP 索引前缀锚 idx_tasks_source_status）。
 *  导出面（bug a587123e 收口）：readUnsettledChain 服务动词复用同一容器解析（零第二实现）。 */
export function resolveContainerScope(db: Database.Database, source: ContainerRef): ContainerScope | undefined {
  const table = source.kind === 'feature' ? 'features' : 'proposals'
  const id = db.prepare<unknown[], { id: string }>(`SELECT id FROM ${table} WHERE slug = ?`).get(source.slug)?.id
  return id === undefined ? undefined : { kind: source.kind, sourceId: id }
}

/** 行读取（source/statusFilter 动态 WHERE——一切占位参数化，prepared statements Hard Rule） */
function readTaskRows(db: Database.Database, q: ListTasksQuery): TaskStorageRow[] {
  const clauses: string[] = []
  const params: unknown[] = []
  if (q.source !== undefined) {
    const scope = resolveContainerScope(db, q.source)
    if (scope === undefined) return []
    clauses.push('source_kind = ?', 'source_id = ?')
    params.push(scope.kind, scope.sourceId)
  }
  if (q.statusFilter !== undefined && q.statusFilter.length > 0) {
    clauses.push(`task_status IN (${q.statusFilter.map(() => '?').join(', ')})`)
    params.push(...q.statusFilter)
  }
  const where = clauses.length === 0 ? '' : ` WHERE ${clauses.join(' AND ')}`
  return db.prepare<unknown[], TaskStorageRow>(`SELECT ${TASK_COLUMNS} FROM tasks${where}`).all(...params)
}

/** search 匹配键集（标题/自然键/复合键 + 类型/状态中英标签——标签常量 = contracts 单源） */
export function taskSearchKeys(card: {
  slug: string
  localId: string
  title: string
  taskType: TaskCard['taskType']
  taskStatus: TaskStatus
}): readonly string[] {
  return [
    card.title,
    card.slug,
    card.localId,
    `${card.slug}/${card.localId}`,
    // 类型标签位已放宽为 string（类型标签位口径——有 expert 取 expert 键）；词表外值回落原值
    TASK_TYPE_LABELS[card.taskType as TaskType]?.zh ?? card.taskType,
    TASK_TYPE_LABELS[card.taskType as TaskType]?.en ?? card.taskType,
    TASK_STATUS_LABELS[card.taskStatus].zh,
    TASK_STATUS_LABELS[card.taskStatus].en,
  ]
}

/** search 过滤（大小写不敏感子串；空/纯空白 = 全量放行——small-domains matchesSearch 同口径域内单份） */
function matchesTaskSearch(search: string | undefined, card: Parameters<typeof taskSearchKeys>[0]): boolean {
  const needle = (search ?? '').trim().toLowerCase()
  if (needle === '') return true
  return taskSearchKeys(card).some((h) => h.toLowerCase().includes(needle))
}

/** 行排序（active 活跃度权重 | created 创建降序 | interrupted 中断序（S3——updated_at 升序，
 *  interrupted 行 updated_at = 对账真化时刻；组内 id 升序恒稳定决胜） */
function sortTaskRows(rows: readonly TaskStorageRow[], sort: 'active' | 'created' | 'interrupted'): TaskStorageRow[] {
  const byCreatedDesc = (a: TaskStorageRow, b: TaskStorageRow): number => {
    if (a.created_at !== b.created_at) return a.created_at < b.created_at ? 1 : -1
    return a.id < b.id ? -1 : a.id > b.id ? 1 : 0
  }
  const copy = [...rows]
  if (sort === 'created') return copy.sort(byCreatedDesc)
  if (sort === 'interrupted') {
    // 中断序（S3 恢复数据面）：updated_at 升序 = 最早中断优先（循环逐个领取恢复的取数序）
    return copy.sort((a, b) => {
      if (a.updated_at !== b.updated_at) return a.updated_at < b.updated_at ? -1 : 1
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

/** 首 claim → 末 submit 时差（毫秒；记录缺时间/时差 ≤0/非有限 → undefined 不显示） */
function durationMs(firstClaim: string | null, lastSubmit: string | null): number | undefined {
  if (firstClaim === null || lastSubmit === null) return undefined
  const ms = new Date(lastSubmit).getTime() - new Date(firstClaim).getTime()
  return Number.isFinite(ms) && ms > 0 ? ms : undefined
}

/**
 * TaskCard 副行水化（单源单份——listTasks/taskGraph/taskDetail 三面共用；行序保持）。
 * 聚合读（全表 GROUP BY，SC2 @500 直读预算内——无 IN 动态表）：
 *   耗时（claim/submit 聚合 → 仅 completed 附着）/ 前置摘要 / 挂接计数（双源 UNION 去重）/
 *   fix 源自然键（source_task_id → TaskRef）。
 */
export function hydrateTaskCards(db: Database.Database, rows: readonly TaskStorageRow[]): TaskCard[] {
  const durations = new Map<string, number>()
  for (const r of db
    .prepare<unknown[], { task_id: string; first_claim: string | null; last_submit: string | null }>(
      `SELECT task_id,
         MIN(CASE WHEN verb = 'claim' THEN created_at END) AS first_claim,
         MAX(CASE WHEN verb = 'submit' THEN created_at END) AS last_submit
       FROM task_records WHERE verb IN ('claim', 'submit') GROUP BY task_id`,
    )
    .all()) {
    const ms = durationMs(r.first_claim, r.last_submit)
    if (ms !== undefined) durations.set(r.task_id, ms)
  }

  const prerequisites = new Map<string, TaskPrerequisiteSummary[]>()
  for (const r of db
    .prepare<unknown[], { task_id: string; slug: string; local_id: string; task_status: TaskStatus }>(
      `SELECT e.task_id AS task_id, t.slug AS slug, t.local_id AS local_id, t.task_status AS task_status
       FROM task_edges e JOIN tasks t ON t.id = e.prerequisite_id
       ORDER BY e.task_id, t.slug, t.local_id`,
    )
    .all()) {
    const list = prerequisites.get(r.task_id)
    if (list === undefined) prerequisites.set(r.task_id, [{ slug: r.slug, localId: r.local_id, taskStatus: r.task_status }])
    else list.push({ slug: r.slug, localId: r.local_id, taskStatus: r.task_status })
  }

  const sessionCounts = new Map(
    db
      .prepare<unknown[], { task_id: string; n: number }>(
        `SELECT task_id, COUNT(*) AS n FROM (
           SELECT task_id, session_id FROM task_session_links
           UNION
           SELECT task_id, session_id FROM task_records WHERE session_id IS NOT NULL
         ) GROUP BY task_id`,
      )
      .all()
      .map((r) => [r.task_id, r.n] as const),
  )

  const sourceRefs = new Map<string, TaskRef>()
  const sourceIds = [...new Set(rows.map((r) => r.source_task_id).filter((id): id is string => id !== null))]
  if (sourceIds.length > 0) {
    const placeholders = sourceIds.map(() => '?').join(', ')
    for (const r of db
      .prepare<unknown[], { id: string; slug: string; local_id: string }>(
        `SELECT id, slug, local_id FROM tasks WHERE id IN (${placeholders})`,
      )
      .all(...sourceIds)) {
      sourceRefs.set(r.id, { slug: r.slug, localId: r.local_id })
    }
  }

  // 行映射 `?? undefined` 留任（RPC/prompt-input 面口径——提案 tool-row-lossless-json-fix
  // 逐点处置）：TaskCard 消费方 = GUI RPC（forge:tasks/list——Electron 结构化克隆对
  // undefined 宽容）与 dispatchTask 内部 fix 链反查（→ dispatch prompt 文本）；注册 tool
  // 面无 listTasks（FORGE_TOOL_NAMES 六员不透传 TaskCard），显式 undefined 键在此无害。
  return rows.map((row) => ({
    taskId: row.id,
    slug: row.slug,
    localId: row.local_id,
    title: row.title,
    taskType: row.task_type,
    taskStatus: row.task_status,
    priority: (row.priority as TaskCard['priority']) ?? undefined,
    estimatedTime: row.estimated_time ?? undefined,
    actualDurationMs: row.task_status === 'completed' ? durations.get(row.id) : undefined,
    prerequisites: prerequisites.get(row.id) ?? [],
    sessionCount: sessionCounts.get(row.id) ?? 0,
    sourceTask: row.source_task_id !== null ? sourceRefs.get(row.source_task_id) : undefined,
    // S2 任务源判别面（无参 /run-dag-tasks 单查询枚举——kind = 行 source_kind；slug ≡ 容器 slug
    // 服务不变量——query.ts TaskSnapshot.source 同款映射口径）
    source: { kind: row.source_kind, slug: row.slug },
  }))
}

/** Interface 1 listTasks：search 中英过滤 + sort + TaskCard 副行水化 */
export async function listTasks(deps: TasksListDeps, q: ListTasksQuery): Promise<TaskCard[]> {
  const db = deps.store.ensureOpen(q.projectId)
  const rows = readTaskRows(db, q)
  const matched =
    q.search === undefined
      ? rows
      : rows.filter((r) =>
          matchesTaskSearch(q.search, {
            slug: r.slug,
            localId: r.local_id,
            title: r.title,
            taskType: r.task_type,
            taskStatus: r.task_status,
          }),
        )
  return hydrateTaskCards(db, sortTaskRows(matched, q.sort ?? 'active'))
}

/** Interface 1 taskStats：total + 七态分布 + unmetPending（零计数态含 0 键——chips 禁用+淡化数据源）。
 *  M3 2.5 读面泛化：source 容器双轨（feature/proposal 同形）；未命中容器 → 全零（读面零 404）。 */
export async function taskStats(deps: TasksListDeps, q: TaskStatsQuery): Promise<TaskStats> {
  const db = deps.store.ensureOpen(q.projectId)
  const byStatus = Object.fromEntries(TASK_STATUSES.map((s) => [s, 0])) as Record<TaskStatus, number>
  const scope = q.source === undefined ? undefined : resolveContainerScope(db, q.source)
  if (q.source !== undefined && scope === undefined) {
    return { total: 0, byStatus, unmetPending: 0, gatedPending: 0 }
  }
  const rows = db
    .prepare<unknown[], { task_status: TaskStatus; n: number }>(
      scope === undefined
        ? `SELECT task_status AS task_status, COUNT(*) AS n FROM tasks GROUP BY task_status`
        : SQL_STATS_BY_CONTAINER,
    )
    .all(...(scope === undefined ? [] : [scope.kind, scope.sourceId]))
  let total = 0
  for (const r of rows) {
    if (r.task_status in byStatus) byStatus[r.task_status] = r.n
    total += r.n
  }
  // M3 池快照派生（Interface 1：pending ∧ 前置未全 ∈ {completed, skipped} 计数——单查询派生；
  // dispatchTask 池快照数据源，与 byStatus 同 scope 口径）
  const unmetPending = countUnmetPending(db, scope)
  // gatedPending = pending ∧ GATE_SQL 命中（loop-phase-gate §1.4）——phase-gate.countGatedPending
  // 同源计数（谓词复用 GATE_SQL 零复制），与 byStatus/unmetPending 同 scope 口径
  const gatedPending = countGatedPending(db, scope)
  return { total, byStatus, unmetPending, gatedPending }
}

/** unmetPending 计数（pending 且存在未终态前置——EXISTS 半连接单查询；scope 可选） */
function countUnmetPending(db: Database.Database, scope: ContainerScope | undefined): number {
  const scopeSql = scope === undefined ? '' : ` AND t.source_kind = ? AND t.source_id = ?`
  const args = scope === undefined ? [] : [scope.kind, scope.sourceId]
  const row = db
    .prepare<unknown[], { n: number }>(
      `SELECT COUNT(*) AS n FROM tasks t
       WHERE t.task_status = 'pending'${scopeSql}
         AND EXISTS (
           SELECT 1 FROM task_edges e JOIN tasks p ON p.id = e.prerequisite_id
           WHERE e.task_id = t.id AND p.task_status NOT IN ('completed', 'skipped')
         )`,
    )
    .get(...args)
  return row?.n ?? 0
}

/**
 * taskSettlements——容器 completed 任务结算面批量读（机械④ wave 快照单批数据源）：
 * 单查询 JOIN task_records 聚合每 completed 任务的 commit hash 集（非空、记录序）/
 * fix 派生判别（source_task_id 在场）/ evidenceDebt 声明计数。跨任务 commit 去重与
 * fixes/commits/evidenceDebts 计数口径单源落消费面（settle.computeWaveSnapshot）。
 */
export async function taskSettlements(deps: TasksListDeps, q: TaskSettlementsQuery): Promise<TaskSettlementRow[]> {
  const db = deps.store.ensureOpen(q.projectId)
  const scope = resolveContainerScope(db, q.source)
  if (scope === undefined) return [] // 未命中容器 → 空集（读面零 404 同口径）
  const rows = db
    .prepare<
      unknown[],
      {
        slug: string
        local_id: string
        task_type: TaskType
        source_task_id: string | null
        commit_hash: string | null
        record_fields_json: string | null
      }
    >(
      `SELECT t.slug AS slug, t.local_id AS local_id, t.task_type AS task_type,
         t.source_task_id AS source_task_id, r.commit_hash AS commit_hash, r.record_fields_json AS record_fields_json
       FROM tasks t LEFT JOIN task_records r ON r.task_id = t.id
       WHERE t.source_kind = ? AND t.source_id = ? AND t.task_status = 'completed'
       ORDER BY t.id, r.id`,
    )
    .all(scope.kind, scope.sourceId)
  const byTask = new Map<string, TaskSettlementRow>()
  for (const r of rows) {
    let row = byTask.get(r.local_id)
    if (row === undefined) {
      row = {
        slug: r.slug,
        localId: r.local_id,
        taskType: r.task_type,
        fixDerived: r.source_task_id !== null,
        commitHashes: [],
        evidenceDebtCount: 0,
      }
      byTask.set(r.local_id, row)
    }
    if (r.commit_hash !== null && r.commit_hash !== '') row.commitHashes.push(r.commit_hash)
    if (r.record_fields_json !== null) {
      try {
        const fields = JSON.parse(r.record_fields_json) as { evidenceDebt?: unknown }
        if (fields.evidenceDebt !== undefined) row.evidenceDebtCount += 1
      } catch {
        // 畸形 record_fields = 计 0（降级不炸读面——decodeRecordFiles 同口径）
      }
    }
  }
  return [...byTask.values()]
}

/** Interface 1 taskGraph：容器子图（TaskCard 全量水化 + 边三元组——DAG/泳道渲染源）。
 *  M3 2.5 读面泛化：source 容器双轨同形（feature/proposal——直挂提案子图）；未命中 → 空图。 */
export async function taskGraph(deps: TasksListDeps, q: TaskGraphQuery): Promise<TaskGraph> {
  const db = deps.store.ensureOpen(q.projectId)
  const scope = resolveContainerScope(db, q.source)
  if (scope === undefined) return { tasks: [], edges: [] }
  const rows = db.prepare<unknown[], TaskStorageRow>(SQL_TASKS_BY_CONTAINER).all(scope.kind, scope.sourceId)
  const tasks = hydrateTaskCards(db, sortTaskRows(rows, 'created')) // created 降序——渲染稳定序
  const edges = db
    .prepare<unknown[], TaskGraphEdge>(
      `SELECT e.task_id AS taskId, e.prerequisite_id AS prerequisiteId, e.origin AS origin
       FROM task_edges e JOIN tasks t ON t.id = e.task_id
       WHERE t.source_kind = ? AND t.source_id = ? ORDER BY e.task_id, e.prerequisite_id`,
    )
    .all(scope.kind, scope.sourceId)
  return { tasks, edges }
}
