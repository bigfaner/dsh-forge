// stop_task_loop · 等待处理登记的确认清除（task-loop-end-of-loop-instruction 1.3——
// 发起会话或接管集会话指向等待处理的容器 = 清除登记，结果以工具响应反馈、不发消息；
// 其它会话越权拒绝。driver/registry 用 fake）。
import { describe, expect, it } from 'vitest'
import { createStopTaskLoopTool } from '../../host/tools/stop-task-loop.js'
import type { LoopDriver } from '../../host/loop/driver-face.js'
import {
  createLoopRegistry,
  type LoopAwaitingRegistry,
  type LoopRecord,
} from '../../host/loop/registry.js'
import { FORGE_PROGRESS_SCENARIO } from '../../host/progress/index.js'
import type { ForgePluginEvent } from '@dsh-forge/lib-api/dto/forge'
import type { TaskToolExecFace } from '../../host/tools/faces.js'

// ─────────────────────────── fake 面 ───────────────────────────

function awaitingRecordOf(o: {
  slug: string
  ownerSessionId: string
  takeover?: readonly string[]
}): LoopRecord {
  return {
    id: 'loop-awaiting',
    source: { slug: o.slug },
    ownerSessionId: o.ownerSessionId,
    projectId: 'pk',
    takeoverSessions: new Set<string>(o.takeover ?? []),
  }
}

/** 双册 fake 登记表（真实 createLoopRegistry——分两册语义与工具读面同源） */
function registryAwaiting(record: LoopRecord): LoopAwaitingRegistry {
  const registry = createLoopRegistry()
  registry.awaitHandling(record)
  return registry
}

function fakeDriver(
  overrides: Partial<Pick<LoopDriver, 'stopLoop'>> = {},
): LoopDriver {
  return {
    start: async () => ({ ok: true, loopId: 'loop-new' }),
    stop: async () => ({ ok: true, stopped: true, hadInFlight: false }),
    stopLoop: async () => ({ ok: true, stopped: true, hadInFlight: false }),
    pause: async () => ({
      ok: true,
      paused: true,
      taskKey: 't',
      taskStatus: 'suspended',
    }),
    activeOf: () => undefined,
    activeAll: () => [],
    resume: () => ({ ok: true, loopId: 'loop-1' }),
    dispose: () => {},
    ...overrides,
  }
}

const execOf = (sessionId: string): TaskToolExecFace => ({ sessionId })
const SLUG = 'alpha'

describe('stop_task_loop · 等待处理登记确认清除', () => {
  it('发起会话指向等待处理的容器 = 清除登记：登记移除、不走驱动器（零消息）、结果 cleared', async () => {
    const record = awaitingRecordOf({ slug: SLUG, ownerSessionId: 'me' })
    const registry = registryAwaiting(record)
    const stopLoopCalls: Parameters<LoopDriver['stopLoop']>[0][] = []
    const driver = fakeDriver({
      stopLoop: async (input) => {
        stopLoopCalls.push(input)
        return { ok: true as const, stopped: true as const, hadInFlight: false }
      },
    })
    const tool = createStopTaskLoopTool({ loop: { driver, registry } })
    const result = (await tool.execute({ slug: SLUG }, execOf('me'))) as {
      kind: string
      slug: string
    }
    expect(result).toEqual({ kind: 'cleared', slug: SLUG })
    expect(registry.awaitingBySlug(SLUG)).toBeUndefined() // 登记表不再有该容器的登记
    expect(registry.awaitingAll()).toEqual([])
    expect(stopLoopCalls).toEqual([]) // 确认清除不走驱动器——结果以工具响应反馈、不发消息
  })

  it('接管集成员指向等待处理的容器 = 清除登记', async () => {
    const record = awaitingRecordOf({
      slug: SLUG,
      ownerSessionId: 'owner',
      takeover: ['claimer'],
    })
    const registry = registryAwaiting(record)
    const tool = createStopTaskLoopTool({
      loop: { driver: fakeDriver(), registry },
    })
    const result = (await tool.execute({ slug: SLUG }, execOf('claimer'))) as {
      kind: string
    }
    expect(result.kind).toBe('cleared')
    expect(registry.awaitingAll()).toEqual([])
  })

  it('其它会话 = 越权拒绝（点名归属会话），登记保留', async () => {
    const record = awaitingRecordOf({ slug: SLUG, ownerSessionId: 'owner' })
    const registry = registryAwaiting(record)
    const tool = createStopTaskLoopTool({
      loop: { driver: fakeDriver(), registry },
    })
    await expect(tool.execute({ slug: SLUG }, execOf('me'))).rejects.toThrow(
      /awaiting handling \(owner session owner\)/,
    )
    expect(registry.awaitingBySlug(SLUG)?.id).toBe('loop-awaiting') // 登记保留
  })

  it('活循环与等待处理登记皆无 = 无活循环自解释拒绝（既有行为不回归）', async () => {
    const tool = createStopTaskLoopTool({
      loop: { driver: fakeDriver(), registry: createLoopRegistry() },
    })
    await expect(tool.execute({ slug: SLUG }, execOf('me'))).rejects.toThrow(
      /no active dispatch loop/,
    )
    await expect(tool.execute({}, execOf('me'))).rejects.toThrow(
      /no active dispatch loop owned by this session/,
    )
  })

  it('确认清除时点追加 loop-state 事件（stop/loop/stopped/completed——接管会话集与 contextSlug 入载荷）', async () => {
    const record = awaitingRecordOf({
      slug: SLUG,
      ownerSessionId: 'me',
      takeover: ['claimer'],
    })
    const registry = registryAwaiting(record)
    const emitted: ForgePluginEvent[] = []
    const tool = createStopTaskLoopTool({
      loop: {
        driver: fakeDriver(),
        registry,
        events: { emit: (e) => emitted.push(e) },
      },
    })
    const result = (await tool.execute({ slug: SLUG }, execOf('me'))) as {
      kind: string
    }
    expect(result.kind).toBe('cleared')
    expect(emitted).toHaveLength(1)
    const envelope = emitted[0]!
    expect(envelope.type).toBe('loop-state')
    expect(envelope.slug).toBe(SLUG)
    expect(envelope.sessionId).toBe('me')
    expect(envelope.payload).toEqual({
      verb: 'stop',
      scenario: FORGE_PROGRESS_SCENARIO.loopStopped,
      status: 'completed',
      ownerSessionId: 'me',
      takeoverSessions: ['claimer'],
      contextSlug: SLUG,
    })
  })

  it('事件缝缺席 = 零发射 fail-soft（确认清除行为不回归）', async () => {
    const record = awaitingRecordOf({ slug: SLUG, ownerSessionId: 'me' })
    const registry = registryAwaiting(record)
    const tool = createStopTaskLoopTool({
      loop: { driver: fakeDriver(), registry },
    })
    const result = (await tool.execute({ slug: SLUG }, execOf('me'))) as {
      kind: string
    }
    expect(result).toEqual({ kind: 'cleared', slug: SLUG })
    expect(registry.awaitingAll()).toEqual([])
  })
})

// ─────────────────────────── 描述契约（task-loop-prompt-layering 1.2——逐字锚定 + 字数不增基线） ───────────────────────────

/** 描述正本快照（契约逐字锚定——文案改版须同步本常量并复审字数基线） */
const DESCRIPTION =
  "Stop a dispatch loop: cancels the in-flight worker (the task is marked interrupted and recovered by a later loop run), runs the unified end handling and delivers the end notice. Args: give slug to target that container's loop; omit it to stop the loop owned by THIS session. Scope: a RUNNING loop may only be stopped by its owner session; a SUSPENDED loop (awaiting verdict) may be stopped by ANY session (takeover support); a FINISHED loop awaiting handling may be confirmed-cleared (registration removed, no message) by its owner session or a takeover-set member. A stop request from a non-owner on a running loop is rejected naming the owner session; with no active loop at all the call is rejected with guidance on how to start one."

/** 字数基线 = 1.1 改动前快照（commit 4728e586^）——只降不升 */
const DESCRIPTION_WORD_BASELINE = 138

describe('stop_task_loop · 描述契约（task-loop-prompt-layering 1.2）', () => {
  it('描述逐字锚定（契约正本 = 本测试常量）', () => {
    const tool = createStopTaskLoopTool({
      loop: { driver: fakeDriver(), registry: createLoopRegistry() },
    })
    expect(tool.description).toBe(DESCRIPTION)
  })

  it('描述字数相对 1.1 改动前快照不增加（基线 138 词）', () => {
    const tool = createStopTaskLoopTool({
      loop: { driver: fakeDriver(), registry: createLoopRegistry() },
    })
    const wordCount = (tool.description ?? '').trim().split(/\s+/).length
    expect(wordCount).toBeLessThanOrEqual(DESCRIPTION_WORD_BASELINE)
  })

  it('守卫拒绝消息逐字锚定（等待处理越权——自解释指引对照改动前快照不变）', async () => {
    const registry = registryAwaiting(
      awaitingRecordOf({ slug: SLUG, ownerSessionId: 'owner' }),
    )
    const tool = createStopTaskLoopTool({
      loop: { driver: fakeDriver(), registry },
    })
    let message = ''
    try {
      await tool.execute({ slug: SLUG }, execOf('me'))
    } catch (e) {
      message = (e as Error).message
    }
    expect(message).toBe(
      [
        'stop rejected: the finished loop for alpha is awaiting handling (owner session owner) — only the owner session or a takeover-set member may clear the registration',
        '- call dispatch_task(slug) first to join the takeover set (claim only — the registration stays), then clear it with stop_task_loop',
      ].join('\n'),
    )
  })

  it('守卫拒绝消息逐字锚定（运行中非 owner——自解释指引对照改动前快照不变）', async () => {
    const driver = fakeDriver({
      stopLoop: async () => ({
        ok: false as const,
        code: 'forbidden' as const,
        suspended: false,
        ownerSessionId: 'owner',
      }),
    })
    const registry = createLoopRegistry()
    registry.register({
      id: 'loop-active',
      source: { slug: SLUG },
      ownerSessionId: 'owner',
      projectId: 'pk',
      takeoverSessions: new Set<string>(),
    })
    const tool = createStopTaskLoopTool({ loop: { driver, registry } })
    let message = ''
    try {
      await tool.execute({ slug: SLUG }, execOf('me'))
    } catch (e) {
      message = (e as Error).message
    }
    expect(message).toBe(
      [
        'stop rejected: the dispatch loop for alpha is RUNNING and owned by session owner — only the owner session may stop a running loop',
        '- a SUSPENDED loop (awaiting verdict) may be stopped by any session — this one is running; observe it with queryTask/taskStats instead',
        '- have the owner session stop it (stop_task_loop or /stop-dag-tasks), or wait for it to settle',
      ].join('\n'),
    )
  })

  it('无活循环拒绝消息逐字锚定（自解释启动入口对照改动前快照不变）', async () => {
    const tool = createStopTaskLoopTool({
      loop: { driver: fakeDriver(), registry: createLoopRegistry() },
    })
    let withSlug = ''
    let withoutSlug = ''
    try {
      await tool.execute({ slug: SLUG }, execOf('me'))
    } catch (e) {
      withSlug = (e as Error).message
    }
    try {
      await tool.execute({}, execOf('me'))
    } catch (e) {
      withoutSlug = (e as Error).message
    }
    expect(withSlug).toBe(
      'stop rejected: there is no active dispatch loop for alpha — loops end on their own when the container settles; start one with dispatch_task(slug) or /run-dag-tasks <slug>',
    )
    expect(withoutSlug).toBe(
      'stop rejected: there is no active dispatch loop owned by this session — loops end on their own when the container settles; start one with dispatch_task(slug) or /run-dag-tasks <slug>',
    )
  })
})
