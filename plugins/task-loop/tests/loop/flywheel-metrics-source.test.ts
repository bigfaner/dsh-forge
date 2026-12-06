// 飞轮指标取数集成（loop-mechanics-followups 方案二 · tiers internal-api）：
// 纯函数单测（投影行直构）+ :memory: 真库投影查询 + 直写 dispatch.jsonl 挂起计数。
// 五组强制集成序列（test-strategy.md §三）：S1 全序列、二.3 重启续跑、二.7 挂起计数、
// 二.8 用户主动暂停排除、二.11 事件日志缺席。
import { appendFileSync, mkdirSync, mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createSettlementRepo } from '../../host/db/repositories/settlement-repo.js'
import { forgeLogFileOf } from '../../host/events/log-listener.js'
import {
  createFlywheelSource,
  flywheelRunCountsOf,
  pairRunsOf,
  type FlywheelRecordRow,
  type FlywheelSettlementRow,
} from '../../host/loop/flywheel-source.js'
import { FORGE_PROGRESS_SCENARIO } from '../../host/progress/index.js'
import {
  createTasksHarness,
  seedRecord,
  seedTask,
  type TasksHarness,
} from '../domain-tasks/harness.js'

const SLUG = 'feat-x'
const BASE_MS = Date.UTC(2026, 5, 1, 0, 0, 0) // 2026-06-01T00:00:00.000Z

/** 秒偏移时戳（序列表统一走秒刻度） */
const T = (seconds: number): string =>
  new Date(BASE_MS + seconds * 1000).toISOString()

/** 投影行直构（纯函数单测用——列名按 FlywheelRecordRow） */
function rec(o: {
  id: string
  taskId?: string
  verb: FlywheelRecordRow['verb']
  toStatus?: string | null
  note?: string | null
  actor?: string
  createdAt: string
}): FlywheelRecordRow {
  return {
    id: o.id,
    taskId: o.taskId ?? 't-1',
    verb: o.verb,
    toStatus: o.toStatus ?? null,
    note: o.note ?? null,
    actor: o.actor ?? 'core',
    createdAt: o.createdAt,
  }
}

const settle = (
  result: FlywheelSettlementRow['result'],
  createdAt: string,
): FlywheelSettlementRow => ({
  taskId: 't-1',
  result,
  createdAt,
})

describe('pairRunsOf + flywheelRunCountsOf（纯函数·投影行直构）', () => {
  it('S1：普通中断关运行，重启中断延续——运行②耗时 = 首次 claim 到最终终态', () => {
    const records = [
      rec({ id: 'r1', verb: 'claim', createdAt: T(0) }),
      rec({
        id: 'r2',
        verb: 'transition',
        toStatus: 'interrupted',
        note: '循环主动中断',
        createdAt: T(2),
      }),
      rec({ id: 'r3', verb: 'claim', createdAt: T(3) }),
      rec({
        id: 'r4',
        verb: 'transition',
        toStatus: 'interrupted',
        note: '进程重启',
        actor: 'core',
        createdAt: T(5),
      }),
      rec({ id: 'r5', verb: 'claim', createdAt: T(6) }),
      rec({
        id: 'r6',
        verb: 'submit',
        toStatus: 'completed',
        createdAt: T(11),
      }),
    ]
    const runs = pairRunsOf(records)
    expect(runs).toEqual([
      { taskId: 't-1', startedAt: T(0), endedAt: T(2), endKind: 'interrupt' },
      { taskId: 't-1', startedAt: T(3), endedAt: T(11), endKind: 'settlement' },
    ])
    const counts = flywheelRunCountsOf({
      settlements: [settle('success', T(11))],
      runs,
    })
    // 返工分子不含首次成功那次运行（architecture §2.2 规则 7 已裁决）→ 只含运行① = 2s
    expect(counts).toEqual({
      settledCount: 1,
      firstPassCount: 0,
      reworkMs: 2_000,
      totalMs: 10_000,
    })
  })

  it('二.1：首次结算 blocked、其后 success——不计一次通过，分母含它', () => {
    const runs = pairRunsOf([
      rec({ id: 'r1', verb: 'claim', createdAt: T(0) }),
      rec({ id: 'r2', verb: 'submit', createdAt: T(2) }),
    ])
    const counts = flywheelRunCountsOf({
      settlements: [settle('blocked', T(2)), settle('success', T(9))],
      runs,
    })
    expect(counts).toEqual({
      settledCount: 1,
      firstPassCount: 0,
      reworkMs: 2_000,
      totalMs: 2_000,
    })
  })

  it('二.3：首次成功前只有重启中断——仍计一次通过', () => {
    const runs = pairRunsOf([
      rec({ id: 'r1', verb: 'claim', createdAt: T(0) }),
      rec({
        id: 'r2',
        verb: 'transition',
        toStatus: 'interrupted',
        note: '进程重启',
        actor: 'core',
        createdAt: T(1),
      }),
      rec({ id: 'r3', verb: 'claim', createdAt: T(2) }),
      rec({ id: 'r4', verb: 'submit', toStatus: 'completed', createdAt: T(4) }),
    ])
    expect(runs).toEqual([
      { taskId: 't-1', startedAt: T(0), endedAt: T(4), endKind: 'settlement' },
    ])
    const counts = flywheelRunCountsOf({
      settlements: [settle('success', T(4))],
      runs,
    })
    expect(counts).toEqual({
      settledCount: 1,
      firstPassCount: 1,
      reworkMs: 0,
      totalMs: 4_000,
    })
  })

  it('二.5：单次运行耗时 = claim 到终态的时间戳差', () => {
    const runs = pairRunsOf([
      rec({ id: 'r1', verb: 'claim', createdAt: T(7) }),
      rec({ id: 'r2', verb: 'submit', createdAt: T(13) }),
    ])
    expect(runs).toEqual([
      { taskId: 't-1', startedAt: T(7), endedAt: T(13), endKind: 'settlement' },
    ])
  })

  it('多任务分组：干净任务与返工任务混算（二.4 形）', () => {
    const records: FlywheelRecordRow[] = [
      rec({ id: 'a1', taskId: 't-a', verb: 'claim', createdAt: T(0) }),
      rec({
        id: 'a2',
        taskId: 't-a',
        verb: 'submit',
        toStatus: 'completed',
        createdAt: T(4),
      }),
      rec({ id: 'b1', taskId: 't-b', verb: 'claim', createdAt: T(0) }),
      rec({
        id: 'b2',
        taskId: 't-b',
        verb: 'transition',
        toStatus: 'interrupted',
        createdAt: T(2),
      }),
      rec({ id: 'b3', taskId: 't-b', verb: 'claim', createdAt: T(3) }),
      rec({
        id: 'b4',
        taskId: 't-b',
        verb: 'submit',
        toStatus: 'completed',
        createdAt: T(11),
      }),
    ]
    const runs = pairRunsOf(records)
    const settlements: FlywheelSettlementRow[] = [
      { taskId: 't-a', result: 'success', createdAt: T(4) },
      { taskId: 't-b', result: 'success', createdAt: T(11) },
    ]
    const counts = flywheelRunCountsOf({ settlements, runs })
    expect(counts).toEqual({
      settledCount: 2,
      firstPassCount: 1,
      reworkMs: 2_000,
      totalMs: 14_000,
    })
  })

  it('首次结算 blocked 不计一次通过；返工分子不含首次成功那次运行', () => {
    const runs = pairRunsOf([
      rec({ id: 'r1', verb: 'claim', createdAt: T(0) }),
      rec({ id: 'r2', verb: 'submit', toStatus: 'blocked', createdAt: T(2) }),
      rec({ id: 'r3', verb: 'claim', createdAt: T(3) }),
      rec({ id: 'r4', verb: 'submit', toStatus: 'completed', createdAt: T(5) }),
    ])
    const counts = flywheelRunCountsOf({
      settlements: [settle('blocked', T(2)), settle('success', T(5))],
      runs,
    })
    // 首次结算为 blocked → 不计一次通过（AC 二.1）；分子只含 blocked 那次运行 = 2s
    expect(counts).toEqual({
      settledCount: 1,
      firstPassCount: 0,
      reworkMs: 2_000,
      totalMs: 4_000,
    })
  })
})

describe('createFlywheelSource（:memory: 真库 + 直写 dispatch.jsonl）', () => {
  let h: TasksHarness

  beforeEach(() => {
    h = createTasksHarness()
  })
  afterEach(() => {
    h.dispose()
  })

  /** 直写 dispatch.jsonl（{containerDir}/{slug}/dispatch.jsonl 每行一个事件信封） */
  function writeDispatchLog(
    containerDir: string,
    lines: Array<{ type: string; verb: string; scenario: string }>,
  ): string {
    const file = forgeLogFileOf(containerDir, SLUG)
    mkdirSync(dirname(file), { recursive: true })
    for (const line of lines) {
      appendFileSync(
        file,
        `${JSON.stringify({ ts: 1, sessionId: 's', slug: SLUG, type: line.type, payload: { verb: line.verb, scenario: line.scenario, status: 'blocked' } })}\n`,
        'utf8',
      )
    }
    return file
  }

  const tempContainerDir = (): string =>
    mkdtempSync(join(tmpdir(), 'flywheel-source-'))

  it('S1 全序列（真库）：按运行配对 + 重启中断不断流（二.2 + 二.6）', () => {
    const id = seedTask(h, SLUG, '1')
    seedRecord(h, id, { verb: 'claim', createdAt: T(0) })
    seedRecord(h, id, {
      verb: 'transition',
      from: 'in_progress',
      to: 'interrupted',
      note: '循环主动中断',
      actor: 'core',
      createdAt: T(2),
    })
    seedRecord(h, id, { verb: 'claim', createdAt: T(3) })
    seedRecord(h, id, {
      verb: 'transition',
      from: 'in_progress',
      to: 'interrupted',
      note: '进程重启',
      actor: 'core',
      createdAt: T(5),
    })
    seedRecord(h, id, { verb: 'claim', createdAt: T(6) })
    seedRecord(h, id, { verb: 'submit', to: 'completed', createdAt: T(11) })
    createSettlementRepo(h.db).appendSettlement({
      taskId: id,
      result: 'success',
      acResults: [],
      evidence: { summary: '收口' },
      createdAt: T(11),
    })

    const source = createFlywheelSource(h.db)
    const records = source.recordRows(h.projectKey, SLUG)
    const settlements = source.settlementRows(h.projectKey, SLUG)
    expect(records).toHaveLength(6)
    expect(settlements).toEqual([
      { taskId: id, result: 'success', createdAt: T(11) },
    ])

    const counts = flywheelRunCountsOf({
      settlements,
      runs: pairRunsOf(records),
    })
    expect(counts).toEqual({
      settledCount: 1,
      firstPassCount: 0,
      reworkMs: 2_000,
      totalMs: 10_000,
    })
  })

  it('二.3 重启续跑序列（真库）：note 过滤落在真库行上', () => {
    const id = seedTask(h, SLUG, '1')
    seedRecord(h, id, { verb: 'claim', createdAt: T(0) })
    seedRecord(h, id, {
      verb: 'transition',
      from: 'in_progress',
      to: 'interrupted',
      note: '进程重启',
      actor: 'core',
      createdAt: T(1),
    })
    seedRecord(h, id, { verb: 'claim', createdAt: T(2) })
    seedRecord(h, id, { verb: 'submit', to: 'completed', createdAt: T(4) })
    createSettlementRepo(h.db).appendSettlement({
      taskId: id,
      result: 'success',
      acResults: [],
      evidence: { summary: '重启后成功' },
      createdAt: T(4),
    })

    const source = createFlywheelSource(h.db)
    const counts = flywheelRunCountsOf({
      settlements: source.settlementRows(h.projectKey, SLUG),
      runs: pairRunsOf(source.recordRows(h.projectKey, SLUG)),
    })
    expect(counts).toEqual({
      settledCount: 1,
      firstPassCount: 1,
      reworkMs: 0,
      totalMs: 4_000,
    })
  })

  it('投影 SQL 按 project_key + slug 限定：他容器/他项目行不入投影', () => {
    const mine = seedTask(h, SLUG, '1')
    seedRecord(h, mine, { verb: 'claim', createdAt: T(0) })
    const otherSlug = seedTask(h, 'other', '1')
    seedRecord(h, otherSlug, { verb: 'claim', createdAt: T(0) })
    const otherProject = seedTask(h, SLUG, '2', { createdAt: T(0) })
    h.db
      .prepare(
        `UPDATE task_tasks SET project_key = 'other-project' WHERE id = ?`,
      )
      .run(otherProject)
    seedRecord(h, otherProject, { verb: 'claim', createdAt: T(0) })

    const source = createFlywheelSource(h.db)
    expect(source.recordRows(h.projectKey, SLUG).map((r) => r.taskId)).toEqual([
      mine,
    ])
    expect(source.settlementRows(h.projectKey, SLUG)).toEqual([])
  })

  it('二.7 挂起计数：3 条等待处置 suspend + 1 条非 suspend → 3', () => {
    const dir = tempContainerDir()
    writeDispatchLog(dir, [
      {
        type: 'loop-state',
        verb: 'suspend',
        scenario: FORGE_PROGRESS_SCENARIO.loopBlockedPool,
      },
      {
        type: 'loop-state',
        verb: 'suspend',
        scenario: FORGE_PROGRESS_SCENARIO.blockedAskUser,
      },
      {
        type: 'loop-state',
        verb: 'suspend',
        scenario: FORGE_PROGRESS_SCENARIO.suspendRecurrenceEscalation,
      },
      {
        type: 'loop-state',
        verb: 'startup',
        scenario: FORGE_PROGRESS_SCENARIO.startupFromScratch,
      },
    ])
    expect(
      createFlywheelSource(h.db).suspendEventCount({
        containerDir: dir,
        slug: SLUG,
      }),
    ).toBe(3)
  })

  it('二.8 用户主动暂停的挂起事件不计入修正波次', () => {
    const dir = tempContainerDir()
    writeDispatchLog(dir, [
      {
        type: 'loop-state',
        verb: 'suspend',
        scenario: FORGE_PROGRESS_SCENARIO.loopBlockedPool,
      },
      {
        type: 'loop-state',
        verb: 'suspend',
        scenario: FORGE_PROGRESS_SCENARIO.blockedAskUser,
      },
      {
        type: 'loop-state',
        verb: 'suspend',
        scenario: FORGE_PROGRESS_SCENARIO.suspendTaskPaused,
      },
      {
        type: 'loop-state',
        verb: 'startup',
        scenario: FORGE_PROGRESS_SCENARIO.startupFromScratch,
      },
    ])
    expect(
      createFlywheelSource(h.db).suspendEventCount({
        containerDir: dir,
        slug: SLUG,
      }),
    ).toBe(2)
  })

  it('二.11 事件日志缺席：修正波次 0，不抛错', () => {
    const dir = tempContainerDir() // 无 dispatch.jsonl
    expect(
      createFlywheelSource(h.db).suspendEventCount({
        containerDir: dir,
        slug: SLUG,
      }),
    ).toBe(0)
  })

  it('在场但读失败：diag warn + 0（诊断经注入缝）', () => {
    const dir = tempContainerDir()
    const file = forgeLogFileOf(dir, SLUG)
    mkdirSync(file, { recursive: true }) // dispatch.jsonl 位置放目录 → 读必失败
    const warns: string[] = []
    const count = createFlywheelSource(h.db).suspendEventCount({
      containerDir: dir,
      slug: SLUG,
      diag: (line, level) => {
        if (level === 'warn') warns.push(line)
      },
    })
    expect(count).toBe(0)
    expect(warns).toHaveLength(1)
    expect(warns[0]).toContain('dispatch.jsonl')
  })
})
