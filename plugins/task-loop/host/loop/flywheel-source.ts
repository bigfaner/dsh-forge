// 飞轮指标取数模块（loop-mechanics-followups 方案二）：结算/认领/终态记录的按运行配对
// 投影查询 + 配对与口径纯函数 + dispatch.jsonl 等待处置挂起事件计数。
// 分层：SQL 投影（createFlywheelSource 闭包，db 注入）→ 纯函数（pairRunsOf / flywheelRunCountsOf，
// 零 IO）→ 挂起计数（复用 events/log-listener.ts 既有读面，零新读盘机械）。
// 口径单源（勿散写）：宿主重启中断判别键 = note='进程重启' ∧ actor='core'（reconcile.ts 落行 shape）；
// 用户主动暂停场景码 = FORGE_PROGRESS_SCENARIO.suspendTaskPaused。
import { existsSync, statSync } from 'node:fs'
import type Database from '@dsh-forge/lib-db'
import type { ForgePluginEvent } from '@dsh-forge/lib-api/dto/forge'
import { forgeLogFileOf, readForgeEventLog } from '../events/log-listener.js'
import { FORGE_PROGRESS_SCENARIO } from '../progress/index.js'

/** 投影行（SQL 直出形状——纯函数只吃这两类行；id 为同毫秒时戳 tiebreaker） */
export interface FlywheelRecordRow {
  readonly id: string
  readonly taskId: string
  readonly verb: 'claim' | 'submit' | 'transition'
  readonly toStatus: string | null
  readonly note: string | null
  readonly actor: string
  readonly createdAt: string // ISO 时戳（列存原样）
}
export interface FlywheelSettlementRow {
  readonly taskId: string
  readonly result: 'success' | 'blocked'
  readonly createdAt: string
}

/** 一次运行（配对产物）：claim 起，首个非重启终态记录止（重启中断不断开） */
export interface FlywheelRunSpan {
  readonly taskId: string
  readonly startedAt: string
  readonly endedAt: string // 终态记录时戳
  readonly endKind: 'settlement' | 'interrupt'
}

/** 运行口径聚合（一次通过 / 返工比输入） */
export interface FlywheelRunCounts {
  readonly settledCount: number // 有 ≥1 条结算行的任务数
  readonly firstPassCount: number // 首次结算即 success ∧ 首次成功前无非重启中断
  readonly reworkMs: number // 各任务首次成功之前结束的运行耗时和
  readonly totalMs: number // 全部运行耗时和
}

/** 宿主重启中断判别键（与 reconcile.ts 落行 shape 单源——勿散写） */
const isHostRestartInterrupt = (row: FlywheelRecordRow): boolean =>
  row.verb === 'transition' &&
  row.toStatus === 'interrupted' &&
  row.note === '进程重启' &&
  row.actor === 'core'

/** 时戳差（ISO 列存原样 → ms） */
const elapsedMsOf = (run: FlywheelRunSpan): number =>
  Date.parse(run.endedAt) - Date.parse(run.startedAt)

/**
 * 纯函数①：按 taskId 分组、(createdAt, id) 升序线性扫描配对。
 * - claim 且无开放运行 → 开运行；已有开放运行的 claim（防御性）忽略；
 * - submit → 关运行（endKind=settlement，成败由结算行判定）；
 * - 非重启 interrupted → 关运行（endKind=interrupt）；
 * - 宿主重启中断（判别键见上）→ 不关运行（同一次运行延续）；
 * - 直到行尾仍开放的运行无终态时戳，不产出。
 */
export function pairRunsOf(
  records: readonly FlywheelRecordRow[],
): readonly FlywheelRunSpan[] {
  const ordered = [...records].sort((a, b) =>
    a.createdAt === b.createdAt
      ? a.id < b.id
        ? -1
        : 1
      : a.createdAt < b.createdAt
        ? -1
        : 1,
  )
  const runs: FlywheelRunSpan[] = []
  const openByTask = new Map<string, { startedAt: string }>()
  for (const row of ordered) {
    const open = openByTask.get(row.taskId)
    if (row.verb === 'claim') {
      if (open === undefined)
        openByTask.set(row.taskId, { startedAt: row.createdAt })
      continue
    }
    if (open === undefined) continue // 无认领的终态行（防御性）不配对
    if (isHostRestartInterrupt(row)) continue // 重启延续——运行不关
    const closes =
      row.verb === 'submit' ||
      (row.verb === 'transition' && row.toStatus === 'interrupted')
    if (!closes) continue
    openByTask.delete(row.taskId)
    runs.push({
      taskId: row.taskId,
      startedAt: open.startedAt,
      endedAt: row.createdAt,
      endKind: row.verb === 'submit' ? 'settlement' : 'interrupt',
    })
  }
  return runs
}

/** 首次成功时点（无 → undefined）；settlements 按时戳升序取最早 success */
function firstSuccessAtOf(
  settlements: readonly FlywheelSettlementRow[],
): string | undefined {
  return [...settlements]
    .sort((a, b) => (a.createdAt < b.createdAt ? -1 : 1))
    .find((s) => s.result === 'success')?.createdAt
}

/**
 * 纯函数②：首次成功判定 + 一次通过 / 返工耗时口径。
 * - 一次通过：首次结算即 success ∧ 首次成功时点之前无非重启中断结点的运行；
 * - 返工分子：结束时点严格早于首次成功时点的运行耗时和（首次成功那次运行是交付不是返工）；
 *   任务无任何成功结算时，其全部运行都属首次成功之前（成功未到达，全程皆返工）。
 */
export function flywheelRunCountsOf(input: {
  readonly settlements: readonly FlywheelSettlementRow[]
  readonly runs: readonly FlywheelRunSpan[]
}): FlywheelRunCounts {
  const runsByTask = new Map<string, FlywheelRunSpan[]>()
  for (const run of input.runs) {
    const list = runsByTask.get(run.taskId)
    if (list === undefined) runsByTask.set(run.taskId, [run])
    else list.push(run)
  }
  const settlementsByTask = new Map<string, FlywheelSettlementRow[]>()
  for (const s of input.settlements) {
    const list = settlementsByTask.get(s.taskId)
    if (list === undefined) settlementsByTask.set(s.taskId, [s])
    else list.push(s)
  }

  let settledCount = 0
  let firstPassCount = 0
  let reworkMs = 0
  let totalMs = 0
  for (const [taskId, settlements] of settlementsByTask) {
    settledCount++
    const firstSettlement = [...settlements].sort((a, b) =>
      a.createdAt < b.createdAt ? -1 : 1,
    )[0]
    const firstSuccessAt = firstSuccessAtOf(settlements)
    const runs = runsByTask.get(taskId) ?? []
    if (firstSettlement?.result === 'success' && firstSuccessAt !== undefined) {
      const interruptedBefore = runs.some(
        (r) => r.endKind === 'interrupt' && r.endedAt < firstSuccessAt,
      )
      if (!interruptedBefore) firstPassCount++
    }
    const beforeFirstSuccess = runs.filter((r) =>
      firstSuccessAt === undefined ? true : r.endedAt < firstSuccessAt,
    )
    reworkMs += beforeFirstSuccess.reduce((sum, r) => sum + elapsedMsOf(r), 0)
  }
  totalMs = input.runs.reduce((sum, r) => sum + elapsedMsOf(r), 0)
  return { settledCount, firstPassCount, reworkMs, totalMs }
}

/** 取数面（装配闭包——driver 与重建径共用单例；db 经构造注入，测试指 :memory: 真库） */
export function createFlywheelSource(db: Database): {
  readonly recordRows: (
    projectKey: string,
    slug: string,
  ) => readonly FlywheelRecordRow[]
  readonly settlementRows: (
    projectKey: string,
    slug: string,
  ) => readonly FlywheelSettlementRow[]
  /** dispatch.jsonl 等待处置类挂起事件计数；文件缺席 = 0；在场但读失败 = diag 告警 + 0 */
  readonly suspendEventCount: (input: {
    readonly containerDir: string
    readonly slug: string
    readonly diag?: (line: string, level?: 'warn') => void
  }) => number
} {
  const recordStatement = db.prepare(
    `SELECT r.id, r.task_id, r.verb, r.to_status, r.note, r.actor, r.created_at
     FROM task_records r
     JOIN task_tasks t ON t.id = r.task_id
     WHERE t.project_key = ? AND t.slug = ?
       AND r.verb IN ('claim', 'submit', 'transition')
     ORDER BY r.task_id, r.created_at, r.id`,
  )
  const settlementStatement = db.prepare(
    `SELECT s.task_id, s.result, s.created_at
     FROM task_settlements s
     JOIN task_tasks t ON t.id = s.task_id
     WHERE t.project_key = ? AND t.slug = ?
     ORDER BY s.task_id, s.created_at, s.seq`,
  )
  return {
    recordRows(projectKey, slug) {
      return recordStatement.all(projectKey, slug).map((r) => {
        const row = r as {
          id: string
          task_id: string
          verb: FlywheelRecordRow['verb']
          to_status: string | null
          note: string | null
          actor: string
          created_at: string
        }
        return {
          id: row.id,
          taskId: row.task_id,
          verb: row.verb,
          toStatus: row.to_status,
          note: row.note,
          actor: row.actor,
          createdAt: row.created_at,
        }
      })
    },
    settlementRows(projectKey, slug) {
      return settlementStatement.all(projectKey, slug).map((r) => {
        const row = r as {
          task_id: string
          result: FlywheelSettlementRow['result']
          created_at: string
        }
        return {
          taskId: row.task_id,
          result: row.result,
          createdAt: row.created_at,
        }
      })
    },
    /** 等待处置类挂起事件计数（用户主动暂停场景排除）。缺席 = 0（AC 事件日志缺席口径）；
     *  在场但读失败 → diag warn + 0（禁直落 console——诊断经注入缝）。 */
    suspendEventCount({ containerDir, slug, diag }) {
      const file = forgeLogFileOf(containerDir, slug)
      if (!existsSync(file)) return 0
      // readForgeEventLog 把一切读错吞成空数组、不可分辨——先判文件形态把「在场但读不了」
      // （dispatch.jsonl 位置非普通文件）从「缺席」里分出来告警，再交既有读面。
      let readable = true
      try {
        readable = statSync(file).isFile()
      } catch {
        readable = false
      }
      if (!readable) {
        diag?.(
          `[task-loop] dispatch.jsonl 不可读（修正波次计 0）: ${file}`,
          'warn',
        )
        return 0
      }
      let events: ForgePluginEvent[]
      try {
        events = readForgeEventLog(file)
      } catch (cause) {
        diag?.(
          `[task-loop] dispatch.jsonl 读失败（修正波次计 0）: ${file}: ${cause instanceof Error ? cause.message : String(cause)}`,
          'warn',
        )
        return 0
      }
      return events.filter((event) => {
        if (event.type !== 'loop-state') return false
        const payload = event.payload as { verb?: unknown; scenario?: unknown }
        return (
          payload.verb === 'suspend' &&
          payload.scenario !== FORGE_PROGRESS_SCENARIO.suspendTaskPaused
        )
      }).length
    },
  }
}
