// updateTask——任务域主 agent 修改动词（core forge/tasks/update.ts 直迁——plugin-task-loop
// 1.7 内联 + v1 列面适配：brief/ac_json/context_json/scope_json 列名；相位域退役摘除）。
// 定位口径：TaskRef = slug + localId（三键查捞），返回更新后快照。
// 宽字段面 partial 语义：title/expert/priority/complexity/brief/acceptanceCriteria/scope/
// tiers/context/dependsOn 给定即改、未给不动（estimatedTime/coverageThreshold 入参声明保留、值不落库）。
// 状态门（统一判据：无 worker 持有 ∧ 未落结算审计）：pending/blocked/suspended 可改；其余拒。
// dependsOn 整体置换（工具层算好增删后的集合传入——task-tools-card-query Goal #3）：删全部
// 旧边 → 增量环校验（findPathThroughOutEdges 单源）→ 按存量 origin 重插（存活边保留原
// origin，新增边记 manual——「带派生边即拒」护栏退役，所有前置边一视同仁）。
// dependsOnAppend 增量白通道：保留（工具不再使用）、无锁边护栏、零删除、INSERT OR IGNORE
// 幂等、增量环校验共用；与 dependsOn 互斥。
// 审计：verb='updateTask' 行（actor='plugin-tool'）。blocked 卡改写后同事务补跑恢复判定。
import { withTransaction } from '@dsh-forge/lib-db'
import type Database from '@dsh-forge/lib-db'
import type { SQLInputValue } from 'node:sqlite'
import { normalizeTiers } from '@dsh-forge/lib-api/delivery-tiers'
import { acceptanceCriteriaIssue } from './ac-predicate.js'
import { findPathThroughOutEdges, naturalKeysByIds } from './add.js'
import {
  AcceptanceCriteriaRequiredError,
  CycleDetectedError,
  TaskLockedError,
  TaskNotFoundError,
} from './errors.js'
import { resolveTaskRef, toTaskSnapshot, type TaskStorageRow } from './query.js'
import { restoreBlockedWaiter } from './transition.js'
import type {
  TaskSnapshot,
  TaskStatus,
  TaskScope,
  TasksVerbDeps,
} from './types.js'

/** 可改状态门（无 worker 持有 ∧ 未落结算审计） */
const UPDATABLE_TASK_STATUSES: readonly TaskStatus[] = [
  'pending',
  'blocked',
  'suspended',
]

/** 同容器边解析的行键面（依赖前置定位最小形状） */
interface DepKeyRow {
  id: string
  slug: string
  local_id: string
}

export interface UpdateTaskInput {
  readonly projectKey: string
  readonly taskRef: { readonly slug: string; readonly localId: string }
  readonly title?: string
  /** 专家指派键改写（expert 列；存在/启用校验只在工具层——域动词零校验；type 参数已退役） */
  readonly expert?: string
  readonly priority?: 'P0' | 'P1' | 'P2'
  readonly estimatedTime?: string
  readonly complexity?: 'low' | 'medium' | 'high'
  readonly brief?: string
  readonly acceptanceCriteria?: readonly string[]
  readonly scope?: TaskScope
  readonly context?: Readonly<Record<string, string>>
  /** 交付档位声明（task_tasks.tiers 列 JSON 数组——取值校验在工具层，同建卡口径） */
  readonly tiers?: readonly string[]
  readonly coverageThreshold?: number
  /** 依赖前置整体置换（同容器 localId——工具层增量 add/remove 算出的终集；存活边保留原 origin） */
  readonly dependsOn?: readonly string[]
  /** manual 边增量追加（白通道）——与 dependsOn 互斥 */
  readonly dependsOnAppend?: readonly string[]
}

/** Interface 1 updateTask：宽字段 partial 改写 + 状态门 + dependsOn 护栏/环校验 + 审计 */
export async function updateTask(
  deps: TasksVerbDeps,
  input: UpdateTaskInput,
): Promise<TaskSnapshot> {
  const db = deps.db
  const now = new Date().toISOString()

  const snapshot = withTransaction(db, (): TaskSnapshot => {
    // ① 行解析（未命中 ERR_TASK_NOT_FOUND）
    const row = resolveTaskRef(db, input.projectKey, input.taskRef)

    // ② 状态门（同事务内、任何写入前——与 claimTask 串行化）
    if (
      !(UPDATABLE_TASK_STATUSES as readonly string[]).includes(row.task_status)
    ) {
      throw new TaskLockedError({
        projectKey: input.projectKey,
        taskRef: input.taskRef,
        taskStatus: row.task_status,
      })
    }

    // ②b AC 判据门（给定且不合格 → 拒带 taskRef；存量 0 AC 任务追加非空 AC 仍合法）
    if (input.acceptanceCriteria !== undefined) {
      const acIssue = acceptanceCriteriaIssue(input.acceptanceCriteria)
      if (acIssue !== undefined) {
        throw new AcceptanceCriteriaRequiredError({
          verb: 'updateTask',
          reason: acIssue,
          taskRef: input.taskRef,
        })
      }
    }

    // ③ 依赖段（两径分派——白通道）
    applyDependencyRewrite(db, row, input, now)

    // ④ 宽字段 partial UPDATE（给定即改、未给不动；updated_at 单点刷新）
    applyFieldUpdate(db, row, input, now)

    // ⑤ 审计行：updateTask（actor='plugin-tool'；无 from/to）；
    //    AC 变更同事务追加 verb='update-ac' 行（payload_json = 新版判据全文——diff 相邻行可得变更，
    //    entities.md §3.4 payload_json 写点 + code-design §2 AC 载荷终态）。
    db.prepare(
      `INSERT INTO task_records (task_id, verb, actor, created_at, updated_at)
       VALUES (?, 'updateTask', 'plugin-tool', ?, ?)`,
    ).run(row.id, now, now)
    if (input.acceptanceCriteria !== undefined) {
      db.prepare(
        `INSERT INTO task_records (task_id, verb, payload_json, actor, created_at, updated_at)
         VALUES (?, 'update-ac', ?, 'plugin-tool', ?, ?)`,
      ).run(row.id, JSON.stringify(input.acceptanceCriteria), now, now)
    }

    // ⑥ 快照（写后重读）
    return toTaskSnapshot(resolveTaskRef(db, input.projectKey, input.taskRef))
  })

  deps.events.emitTasksChanged(input.projectKey)
  return snapshot
}

function applyDependencyRewrite(
  db: Database.Database,
  row: TaskStorageRow,
  input: UpdateTaskInput,
  now: string,
): void {
  if (input.dependsOn !== undefined && input.dependsOnAppend !== undefined) {
    throw new Error(
      'dependsOn 与 dependsOnAppend 并存：一次调用一个意图（整体置换 vs 增量追加语义歧义——输入契约违例）',
    )
  }
  const appendList = input.dependsOnAppend
  if (input.dependsOn === undefined && appendList === undefined) return
  const dependsOnList = input.dependsOn ?? (appendList as string[])

  // ③-b 前置解析（同容器三键查捞）
  const depends: DepKeyRow[] = []
  for (const localId of dependsOnList) {
    const dep = db
      .prepare<
        SQLInputValue | undefined,
        DepKeyRow
      >(`SELECT id, slug, local_id FROM task_tasks WHERE project_key = ? AND slug = ? AND local_id = ?`)
      .get(row.project_key, row.slug, localId)
    if (dep === undefined) {
      throw new TaskNotFoundError({
        projectKey: input.projectKey,
        taskRef: { slug: row.slug, localId },
        containerSlug: row.slug,
      })
    }
    depends.push(dep)
  }

  // ③-c 整体置换删边（仅整体改写径）：先记存量 origin（存活边保留原 origin），再删全部旧边
  const priorOrigins = new Map<string, 'manual' | 'fix-chain' | 'autoconfig'>()
  if (appendList === undefined) {
    for (const e of db
      .prepare<
        SQLInputValue | undefined,
        {
          prerequisite_id: string
          origin: 'manual' | 'fix-chain' | 'autoconfig'
        }
      >(`SELECT prerequisite_id, origin FROM task_edges WHERE task_id = ?`)
      .all(row.id)) {
      priorOrigins.set(e.prerequisite_id, e.origin)
    }
    db.prepare(`DELETE FROM task_edges WHERE task_id = ?`).run(row.id)
  }

  // ③-d 增量环校验（findPathThroughOutEdges 单源；两径共用）
  for (const d of depends) {
    const hopPath =
      d.id === row.id ? [d.id] : findPathThroughOutEdges(db, d.id, row.id)
    if (hopPath !== null) {
      const keys = naturalKeysByIds(db, [row.id, ...hopPath])
      const rowKey = keys.get(row.id) ?? `${row.slug}/${row.local_id}`
      throw new CycleDetectedError({
        cycle: [rowKey, ...hopPath.map((id) => keys.get(id) ?? id)],
      })
    }
  }

  // ③-e 插边（改写径：存活边按存量 origin 重插、新增边记 manual；append 径 INSERT OR IGNORE 幂等 + 恒 manual）
  const insertEdge = db.prepare(
    appendList === undefined
      ? `INSERT INTO task_edges (task_id, prerequisite_id, origin, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?)`
      : `INSERT OR IGNORE INTO task_edges (task_id, prerequisite_id, origin, created_at, updated_at)
         VALUES (?, ?, 'manual', ?, ?)`,
  )
  for (const dep of depends) {
    if (appendList === undefined) {
      insertEdge.run(
        row.id,
        dep.id,
        priorOrigins.get(dep.id) ?? 'manual',
        now,
        now,
      )
    } else {
      insertEdge.run(row.id, dep.id, now, now)
    }
  }

  // ③-f 恢复钩子补跑（blocked 卡补边后前置全满足即恢复 pending；非 blocked 卡不动）
  if (row.task_status === 'blocked') {
    restoreBlockedWaiter(db, row.id, now)
  }
}

function applyFieldUpdate(
  db: Database.Database,
  row: TaskStorageRow,
  input: UpdateTaskInput,
  now: string,
): void {
  const sets: string[] = []
  const args: SQLInputValue[] = []
  if (input.title !== undefined) {
    sets.push('title = ?')
    args.push(input.title)
  }
  if (input.expert !== undefined) {
    sets.push('expert = ?')
    args.push(input.expert)
  }
  if (input.priority !== undefined) {
    sets.push('priority = ?')
    args.push(input.priority)
  }
  if (input.complexity !== undefined) {
    sets.push('complexity = ?')
    args.push(input.complexity)
  }
  if (input.brief !== undefined) {
    sets.push('brief = ?')
    args.push(input.brief)
  }
  if (input.acceptanceCriteria !== undefined) {
    sets.push('ac_json = ?')
    args.push(JSON.stringify(input.acceptanceCriteria))
  }
  if (input.scope !== undefined) {
    sets.push('scope_json = ?')
    args.push(JSON.stringify(input.scope))
  }
  if (input.tiers !== undefined) {
    sets.push('tiers = ?')
    args.push(JSON.stringify(normalizeTiers(input.tiers)))
  }
  if (input.context !== undefined) {
    sets.push('context_json = ?')
    args.push(JSON.stringify(input.context))
  }
  sets.push('updated_at = ?')
  args.push(now, row.id)
  db.prepare(`UPDATE task_tasks SET ${sets.join(', ')} WHERE id = ?`).run(
    ...args,
  )
}
