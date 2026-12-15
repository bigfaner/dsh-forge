// task_stats 循环清单字段（task-loop-status-off-system-prompt 2.4——输出增加 loops：
// 挂起与等待处理的循环，各带容器名 slug、相位 phase、指引全文 guidance；入参与既有
// 输出字段不变；查询只读——登记册逐字节不变；渲染抛错走共用入口兜底 + warn 告警）。
// driver 零触达；域读数走真实 domain-tasks 夹具（:memory:）。
import { describe, expect, it } from 'vitest'
import { createTaskStatsTool } from '../../host/tools/task-stats.js'
import {
  createLoopRegistry,
  type LoopAwaitingRegistry,
  type LoopRecord,
} from '../../host/loop/registry.js'
import { renderLoopGuidance } from '../../host/loop/injection.js'
import {
  createTasksHarness,
  seedTask,
  type TasksHarness,
} from '../domain-tasks/harness.js'
import type { ForgeDiagBase } from '../../host/faces.js'
import type { LoopEscalation } from '../../host/loop/driver-face.js'
import type { TaskSnapshot } from '../../host/domain/tasks/types.js'
import type { TaskToolExecFace } from '../../host/tools/faces.js'

const SLUG = 'alpha'

let h: TasksHarness

function harness(): TasksHarness {
  // 每用例独立 :memory: 库（惰性建——无域读数用例零库开销）
  return (h ??= createTasksHarness())
}

/** 挂起态活循环登记（record.suspended 在场即挂起态——与 dispatch-task.test 同款夹具） */
function suspendedRecordOf(slug: string): LoopRecord {
  const escalation = {
    kind: 'blocked-ask-user',
    ownerSessionId: 'owner',
    source: { slug },
    reason: '待裁决',
    history: [] as readonly string[],
    task: {
      taskId: 't-fake',
      slug,
      localId: '1.1',
      title: '样例',
      taskType: 'coding-fix',
      taskStatus: 'in_progress',
      breaking: false,
      complexity: 'medium',
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
    },
    taskKey: `${slug}/1.1`,
  } as LoopEscalation
  return {
    id: `loop-suspended-${slug}`,
    source: { slug },
    ownerSessionId: 'owner',
    projectId: 'pk',
    takeoverSessions: new Set<string>(),
    suspended: {
      escalation,
      since: 1000,
    },
  }
}

/** 等待处理登记（S4 全部完成——loopEnd 驱动场景体） */
function awaitingRecordOf(slug: string): LoopRecord {
  return {
    id: `loop-awaiting-${slug}`,
    source: { slug },
    ownerSessionId: 'owner',
    projectId: 'pk',
    takeoverSessions: new Set<string>(),
    progress: { completed: 2, pending: 0, blocked: 0 },
    loopEnd: 'finished-all',
  } as LoopRecord
}

function registryWith(
  seed: (registry: LoopAwaitingRegistry) => void,
): LoopAwaitingRegistry {
  const registry = createLoopRegistry()
  seed(registry)
  return registry
}

function toolOf(
  registry: LoopAwaitingRegistry,
  diag?: ForgeDiagBase[],
): ReturnType<typeof createTaskStatsTool> {
  harness()
  return createTaskStatsTool({
    verbDeps: h.verbDeps,
    resolveProjectKey: () => h.projectKey,
    ...(registry !== undefined ? { registry } : {}),
    ...(diag !== undefined
      ? {
          diag: (p) => {
            diag.push(p)
          },
        }
      : {}),
  })
}

async function executeLoops(
  tool: ReturnType<typeof createTaskStatsTool>,
  slug?: string,
): Promise<{ slug: string; phase: string; guidance: string }[]> {
  const exec = {} as TaskToolExecFace
  const r = (await (slug === undefined
    ? tool.execute({}, exec)
    : tool.execute({ slug }, exec))) as {
    loops: { slug: string; phase: string; guidance: string }[]
  }
  return r.loops
}

/** 登记册逐字节快照（只读断言——记录字段 + 接管集展开） */
function registrySnapshot(registry: LoopAwaitingRegistry) {
  const dump = (records: readonly LoopRecord[]) =>
    records.map((record) => ({
      ...record,
      takeoverSessions: [...record.takeoverSessions],
    }))
  return { live: dump(registry.all()), awaiting: dump(registry.awaitingAll()) }
}

describe('task_stats 循环清单（2.4）', () => {
  it('有挂起循环：loops 列出该循环（slug/phase=suspended/guidance=挂起指引全文）', async () => {
    const record = suspendedRecordOf(SLUG)
    const tool = toolOf(registryWith((r) => r.register(record)))
    const loops = await executeLoops(tool)
    expect(loops).toHaveLength(1)
    expect(loops[0]!.slug).toBe(SLUG)
    expect(loops[0]!.phase).toBe('suspended')
    expect(loops[0]!.guidance).toBe(renderLoopGuidance(record, 'suspended'))
    expect(loops[0]!.guidance).toContain(`【任务循环·挂起】${SLUG}`)
  })

  it('有等待处理循环：loops 列出该循环（phase=awaiting/guidance=场景体全文，与共用入口同文）', async () => {
    const record = awaitingRecordOf(SLUG)
    const tool = toolOf(registryWith((r) => r.awaitHandling(record)))
    const loops = await executeLoops(tool)
    expect(loops).toHaveLength(1)
    expect(loops[0]!.slug).toBe(SLUG)
    expect(loops[0]!.phase).toBe('awaiting')
    expect(loops[0]!.guidance).toBe(renderLoopGuidance(record, 'awaiting'))
    expect(loops[0]!.guidance).toContain(`【任务循环·全部完成】${SLUG}`)
  })

  it('挂起与等待处理都有：两条都列出（运行中循环不列）', async () => {
    const suspended = suspendedRecordOf('s1')
    const awaiting = awaitingRecordOf('a1')
    const running = {
      ...suspendedRecordOf('r1'),
      id: 'loop-running',
      suspended: undefined,
    }
    const tool = toolOf(
      registryWith((r) => {
        r.register(suspended)
        r.register(running as LoopRecord)
        r.awaitHandling(awaiting)
      }),
    )
    const loops = await executeLoops(tool)
    expect(loops.map((l) => [l.slug, l.phase])).toEqual([
      ['s1', 'suspended'],
      ['a1', 'awaiting'],
    ])
  })

  it('带 slug 时循环清单随容器收窄（bug e07ab73f）：只列该容器的挂起 / 等待处理循环，别的容器不出现', async () => {
    const mine = awaitingRecordOf(SLUG)
    const tool = toolOf(
      registryWith((r) => {
        r.register(suspendedRecordOf('other-a'))
        r.awaitHandling(awaitingRecordOf('other-b'))
        r.awaitHandling(mine)
      }),
    )
    const loops = await executeLoops(tool, SLUG)
    expect(loops.map((l) => [l.slug, l.phase])).toEqual([[SLUG, 'awaiting']])
    expect(loops[0]!.guidance).toBe(renderLoopGuidance(mine, 'awaiting'))
  })

  it('带 slug 时该容器没有循环：loops 为空数组（全项目仍有别的容器的循环）', async () => {
    const tool = toolOf(
      registryWith((r) => r.awaitHandling(awaitingRecordOf('other-b'))),
    )
    expect(await executeLoops(tool, SLUG)).toEqual([])
    // 不带 slug 仍为项目级清单
    expect((await executeLoops(tool)).map((l) => l.slug)).toEqual(['other-b'])
  })

  it('没有挂起与等待处理循环：loops 为空数组', async () => {
    const running = {
      ...suspendedRecordOf(SLUG),
      id: 'loop-running',
      suspended: undefined,
    }
    const tool = toolOf(
      registryWith((r) => {
        r.register(running as LoopRecord)
      }),
    )
    expect(await executeLoops(tool)).toEqual([])
  })

  it('既有输出字段不变：total/byStatus/unmetPending/gatedPending 照旧（seed 一任务 total=1）', async () => {
    seedTask(harness(), SLUG, '1')
    const tool = toolOf(registryWith(() => {}))
    const r = (await tool.execute({}, {} as TaskToolExecFace)) as {
      total: number
      byStatus: Record<string, number>
      unmetPending: number
      gatedPending: number
      loops: { slug: string }[]
    }
    expect(r.total).toBe(1)
    expect(r.byStatus).toBeDefined()
    expect(Object.keys(r.byStatus)).toHaveLength(8)
    expect(r.unmetPending).toBe(0)
    expect(r.gatedPending).toBe(0)
    expect(r.loops).toEqual([])
    // 入参 schema 不变：顶层属性恰为 slug（可选）
    expect(
      Object.keys(tool.parameters.properties as Record<string, object>),
    ).toEqual(['slug'])
  })

  it('查询只读：调用前后登记册逐字节不变', async () => {
    const suspended = suspendedRecordOf('s1')
    const awaiting = awaitingRecordOf('a1')
    const registry = registryWith((r) => {
      r.register(suspended)
      r.awaitHandling(awaiting)
    })
    const before = registrySnapshot(registry)
    await executeLoops(toolOf(registry))
    expect(registrySnapshot(registry)).toEqual(before)
    expect(suspended.takeoverSessions.size).toBe(0)
    expect(awaiting.takeoverSessions.size).toBe(0)
  })

  it('指引渲染抛错：该位置为兜底文本 + loop-injection-fallback warn 告警（与 2.2 同款）', async () => {
    // S2 体读 escalation.task 触发抛错 → 兜底文本
    const base = suspendedRecordOf(SLUG)
    const escalation = { ...base.suspended!.escalation }
    ;(escalation as { task?: TaskSnapshot }).task = undefined
    const record: LoopRecord = {
      ...base,
      suspended: { escalation, since: base.suspended!.since },
    }
    const diag: ForgeDiagBase[] = []
    const tool = toolOf(
      registryWith((r) => r.register(record)),
      diag,
    )
    const loops = await executeLoops(tool)
    expect(loops[0]!.guidance).toBe(
      `【任务循环·挂起】${SLUG}\n状态详情不可用，用 query_task 查询`,
    )
    const warn = diag.find((p) => p.event === 'loop-injection-fallback')
    expect(warn?.level).toBe('warn')
  })
})
