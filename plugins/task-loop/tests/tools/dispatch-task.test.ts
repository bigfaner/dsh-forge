// dispatch_task · 等待处理登记的认领与重开（task-loop-end-of-loop-instruction 1.3——
// 登记分两册：非发起会话首触只认领；发起会话/接管集成员再调重开。driver/registry 用 fake）。
import { describe, expect, it } from 'vitest'
import { createDispatchTaskTool } from '../../host/tools/dispatch-task.js'
import type { LoopDriver, LoopToolDeps } from '../../host/loop/driver-face.js'
import type { DispatchTaskToolDeps } from '../../host/tools/dispatch-task.js'
import type { ForgeDiagBase } from '../../host/faces.js'
import type { LoopEscalation } from '../../host/loop/driver-face.js'
import type {
  TaskSnapshot,
  TasksVerbDeps,
} from '../../host/domain/tasks/types.js'
import {
  createLoopRegistry,
  type LoopAwaitingRegistry,
  type LoopRecord,
} from '../../host/loop/registry.js'
import {
  renderInjection,
  renderLoopGuidance,
  resetLoopInjectionLog,
} from '../../host/loop/injection.js'
import { FORGE_PROGRESS_SCENARIO } from '../../host/progress/index.js'
import type { ForgePluginEvent } from '@dsh-forge/lib-api/dto/forge'
import type {
  TaskToolExecFace,
  TaskToolDefinitionFace,
} from '../../host/tools/faces.js'
import {
  chainNotHeadGuidance,
  chainPrevNotRetroDoneGuidance,
  chainRemovedFromChainGuidance,
  type ChainGateFace,
} from '../../host/schedule/chain.js'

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
  overrides: Partial<
    Pick<LoopDriver, 'start' | 'resume' | 'stop' | 'stopLoop' | 'pause'>
  > = {},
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

function toolDeps(
  registry: LoopAwaitingRegistry,
  driver: LoopDriver,
  events?: {
    readonly emit: (e: ForgePluginEvent) => void
    readonly remember?: (sessionId: string, dir: string) => void
  },
  containerDirOf?: (projectId: string) => string,
  chainGate?: ChainGateFace,
): DispatchTaskToolDeps {
  return {
    verbDeps: {} as TasksVerbDeps,
    resolveProjectKey: () => 'pk',
    loop: {
      driver,
      registry,
      ...(events !== undefined ? { events } : {}),
      ...(containerDirOf !== undefined ? { containerDirOf } : {}),
    },
    ...(chainGate !== undefined ? { chainGate } : {}),
  }
}

const execOf = (sessionId: string): TaskToolExecFace => ({ sessionId })
const SLUG = 'alpha'

/** renderInjection 单登记全链视图（认领响应同文口径的对照径——同会话刚入接管集即 entitled） */
function singleRecordView(
  record: LoopRecord,
): Pick<LoopAwaitingRegistry, 'all' | 'awaitingAll'> {
  return { all: () => [], awaitingAll: () => [record] }
}

describe('dispatch_task · 等待处理登记（认领与重开）', () => {
  it('非发起会话首触 = 只认领：登记保留、循环不启动、入接管集、响应含状态段全文', async () => {
    const record = awaitingRecordOf({ slug: SLUG, ownerSessionId: 'owner' })
    const registry = registryAwaiting(record)
    const starts: Parameters<LoopDriver['start']>[0][] = []
    const driver = fakeDriver({
      start: async (input) => {
        starts.push(input)
        return { ok: true as const, loopId: 'loop-new' }
      },
    })
    const tool = createDispatchTaskTool(toolDeps(registry, driver))
    const result = (await tool.execute({ slug: SLUG }, execOf('me'))) as {
      kind: string
      section: string
      slug: string
    }
    // 只认领：循环不启动
    expect(starts).toEqual([])
    // 登记保留
    expect(registry.awaitingBySlug(SLUG)?.id).toBe('loop-awaiting')
    expect(registry.all()).toEqual([])
    // 进入接管集
    expect(record.takeoverSessions.has('me')).toBe(true)
    // 响应含该场景注入的状态段全文（与下一回合注入同源——renderInjection 单段渲染闭包）
    expect(result.kind).toBe('claimed')
    expect(result.slug).toBe(SLUG)
    expect(result.section).toBe(renderInjection('me', singleRecordView(record)))
  })

  it('认领响应按登记场景选场景体（S4/S5/S6——loopEnd 驱动，与注入同文）', async () => {
    const cases: readonly {
      readonly loopEnd: string
      readonly titleWord: string
    }[] = [
      { loopEnd: 'finished-all', titleWord: '全部完成' },
      { loopEnd: 'timeout', titleWord: '超时' },
      { loopEnd: 'halted', titleWord: '连续失败' },
    ]
    for (const c of cases) {
      const record = {
        ...awaitingRecordOf({ slug: SLUG, ownerSessionId: 'owner' }),
        progress: { completed: 2, pending: 1, blocked: 1 },
        loopEnd: c.loopEnd,
      } as LoopRecord
      const registry = registryAwaiting(record)
      const tool = createDispatchTaskTool(toolDeps(registry, fakeDriver()))
      const result = (await tool.execute(
        { slug: SLUG },
        execOf(`claimer-${c.loopEnd}`),
      )) as { kind: string; section: string }
      expect(result.kind).toBe('claimed')
      expect(result.section).toContain(`【任务循环·${c.titleWord}】${SLUG}`)
      expect(result.section).toBe(
        renderInjection(`claimer-${c.loopEnd}`, singleRecordView(record)),
      )
    }
  })

  it('认领响应与 renderInjection 逐字同文（含尖括号净化；修复轮次只计数、不出现上限）', async () => {
    resetLoopInjectionLog()
    try {
      // S4 全部完成登记：specDoc 携尖括号实际值（净化闸门同径）+ 飞轮（修复轮次行在文）
      const record = {
        ...awaitingRecordOf({ slug: SLUG, ownerSessionId: 'owner' }),
        progress: { completed: 2, pending: 0, blocked: 0 },
        loopEnd: 'finished-all',
        specDoc: `Z:\\project\\dsh\\dsh-forge\\.forge\\specs\\${SLUG}\\<待写>.md`,
        flywheel: {
          passRate: 1,
          reworkRatio: 0,
          waveCount: 0,
          fixDensity: 0,
          threshold: 6,
          overThreshold: false,
          usedRounds: 1,
        },
      } as LoopRecord
      const registry = registryAwaiting(record)
      const tool = createDispatchTaskTool(toolDeps(registry, fakeDriver()))
      // 认领：响应段与全链注入逐字同文（含净化后的 <待写>）
      const claim = (await tool.execute({ slug: SLUG }, execOf('me'))) as {
        kind: string
        section: string
      }
      expect(claim.kind).toBe('claimed')
      expect(claim.section).toContain('- 修复轮次：已用 1')
      expect(claim.section).not.toContain('上限')
      expect(claim.section).not.toContain('<')
      expect(claim.section).toBe(renderInjection('me', registry))
      expect(claim.section).toBe(
        renderInjection('me', singleRecordView(record)),
      )
      // 新会话认领仍与全链注入逐字同文
      const claim2 = (await tool.execute({ slug: SLUG }, execOf('me-2'))) as {
        kind: string
        section: string
      }
      expect(claim2.kind).toBe('claimed')
      expect(claim2.section).toContain('- 修复轮次：已用 1')
      expect(claim2.section).not.toContain('上限')
      expect(claim2.section).toBe(renderInjection('me-2', registry))
    } finally {
      resetLoopInjectionLog()
    }
  })

  it('已认领的会话再次调用 = 重开循环：等待处理登记清除，登记表只有新循环的登记', async () => {
    const record = awaitingRecordOf({ slug: SLUG, ownerSessionId: 'owner' })
    const registry = registryAwaiting(record)
    const driver = fakeDriver({
      start: async (input) => {
        registry.removeAwaitingHandling(
          (input as { source: { slug: string } }).source.slug,
        ) // driver.start 语义：先清册再注册
        registry.register({ ...record, id: 'loop-new', ownerSessionId: 'me' })
        return { ok: true as const, loopId: 'loop-new' }
      },
    })
    const tool = createDispatchTaskTool(toolDeps(registry, driver))
    await tool.execute({ slug: SLUG }, execOf('me')) // 首触 = 认领
    expect(record.takeoverSessions.has('me')).toBe(true)
    const result = (await tool.execute(
      { slug: SLUG, resume: true },
      execOf('me'),
    )) as { kind: string; loopId: string }
    expect(result.kind).toBe('started')
    expect(result.loopId).toBe('loop-new')
    expect(registry.awaitingAll()).toEqual([]) // 旧登记已清除
    expect(registry.awaitingBySlug(SLUG)).toBeUndefined()
    expect(registry.all().map((r) => r.id)).toEqual(['loop-new']) // 登记表只有新循环的登记
  })

  it('接管集成员带 resume 调用 = 重开', async () => {
    const record = awaitingRecordOf({
      slug: SLUG,
      ownerSessionId: 'owner',
      takeover: ['claimer'],
    })
    const registry = registryAwaiting(record)
    const driver = fakeDriver()
    const tool = createDispatchTaskTool(toolDeps(registry, driver))
    const result = (await tool.execute(
      { slug: SLUG, resume: true },
      execOf('claimer'),
    )) as { kind: string }
    expect(result.kind).toBe('started')
  })

  it('认领时点追加 loop-state 事件（状态沿用上一条、接管会话入载荷、contextSlug = 容器）', async () => {
    const record = awaitingRecordOf({ slug: SLUG, ownerSessionId: 'owner' })
    const registry = registryAwaiting(record)
    const emitted: ForgePluginEvent[] = []
    const driver = fakeDriver()
    const tool = createDispatchTaskTool(
      toolDeps(registry, driver, { emit: (e) => emitted.push(e) }),
    )
    // driver 记忆注入「上一条」——非 driver 产登记 = 记忆缺席，回落确认清除词
    await tool.execute({ slug: SLUG }, execOf('me'))
    expect(emitted).toHaveLength(1)
    const envelope = emitted[0]!
    expect(envelope.type).toBe('loop-state')
    expect(envelope.slug).toBe(SLUG)
    expect(envelope.sessionId).toBe('me')
    const payload = envelope.payload as {
      verb: string
      scenario: string
      status: string
      ownerSessionId: string
      takeoverSessions: readonly string[]
      contextSlug: string
    }
    // 记忆缺席回落：stop/loop/stopped/completed
    expect(payload).toEqual({
      verb: 'stop',
      scenario: FORGE_PROGRESS_SCENARIO.loopStopped,
      status: 'completed',
      ownerSessionId: 'owner',
      takeoverSessions: ['me'],
      contextSlug: SLUG,
    })
    // driver 记的「上一条」被沿用（记忆在场径）：driver.test.ts loop-state 用例覆盖
    // lastLoopStateOf → loopStateForClaim 消费链——本处只锚工具发射面的取数入口在位
    const { loopStateForClaim } = await import('../../host/loop/driver.js')
    expect(loopStateForClaim(record)).toMatchObject({
      verb: 'stop',
      scenario: FORGE_PROGRESS_SCENARIO.loopStopped,
      status: 'completed',
    })
  })

  it('事件缝缺席 = 零发射 fail-soft（认领行为不回归）', async () => {
    const record = awaitingRecordOf({ slug: SLUG, ownerSessionId: 'owner' })
    const registry = registryAwaiting(record)
    const driver = fakeDriver()
    const tool = createDispatchTaskTool(toolDeps(registry, driver)) // loop.events 缺席
    const result = (await tool.execute({ slug: SLUG }, execOf('me'))) as {
      kind: string
    }
    expect(result.kind).toBe('claimed')
    expect(record.takeoverSessions.has('me')).toBe(true)
  })

  it('认领时点补记容器目录（events.remember(sessionId, containerDirOf(projectId))——loop-state 落盘归属前提）', async () => {
    const record = awaitingRecordOf({ slug: SLUG, ownerSessionId: 'owner' })
    const registry = registryAwaiting(record)
    const driver = fakeDriver()
    const remembered: string[] = []
    const tool = createDispatchTaskTool(
      toolDeps(
        registry,
        driver,
        {
          emit: () => {},
          remember: (id, dir) => remembered.push(`${id}|${dir}`),
        },
        (projectId) => `T:/containers/${projectId}`,
      ),
    )
    const result = (await tool.execute({ slug: SLUG }, execOf('me'))) as {
      kind: string
    }
    expect(result.kind).toBe('claimed')
    // 补记 = 认领会话 id × 登记绑定容器的目录（record.projectId = "pk"）
    expect(remembered).toEqual(['me|T:/containers/pk'])
  })

  it('目录缝缺席（remember/containerDirOf 缺一）= 零直记零行为变化', async () => {
    const record = awaitingRecordOf({ slug: SLUG, ownerSessionId: 'owner' })
    const registry = registryAwaiting(record)
    const driver = fakeDriver()
    // 只有 emit 无 remember：缺 remember
    const tool1 = createDispatchTaskTool(
      toolDeps(registry, driver, { emit: () => {} }),
    )
    expect(
      ((await tool1.execute({ slug: SLUG }, execOf('me'))) as { kind: string })
        .kind,
    ).toBe('claimed')
    // 只有 remember 无 containerDirOf：缺目录来源（用新登记表避免 entitled 短路）
    const registry2 = registryAwaiting(
      awaitingRecordOf({ slug: SLUG, ownerSessionId: 'owner' }),
    )
    const remembered: string[] = []
    const tool2 = createDispatchTaskTool(
      toolDeps(registry2, driver, {
        emit: () => {},
        remember: (id, dir) => remembered.push(`${id}|${dir}`),
      }),
    )
    expect(
      ((await tool2.execute({ slug: SLUG }, execOf('me'))) as { kind: string })
        .kind,
    ).toBe('claimed')
    expect(remembered).toEqual([])
  })
})

// ─────────────────────────── 等待处理态的触碰语义（2.3——挂起冻结守卫照搬：已归属不带 resume 只回指引） ───────────────────────────

describe('dispatch_task · 等待处理态触碰语义（2.3）', () => {
  it('未认领会话不带 resume = 只认领带指引（AC：响应携带状态指引全文）', async () => {
    resetLoopInjectionLog()
    try {
      const record = awaitingRecordOf({ slug: SLUG, ownerSessionId: 'owner' })
      const registry = registryAwaiting(record)
      const starts: Parameters<LoopDriver['start']>[0][] = []
      const driver = fakeDriver({
        start: async (input) => {
          starts.push(input)
          return { ok: true as const, loopId: 'loop-new' }
        },
      })
      const tool = createDispatchTaskTool(toolDeps(registry, driver))
      const result = (await tool.execute({ slug: SLUG }, execOf('me'))) as {
        kind: string
        section: string
        entitled?: boolean
      }
      expect(result.kind).toBe('claimed')
      expect(result.entitled).toBeUndefined() // 认领径（非已归属）
      expect(result.section).toBe(renderLoopGuidance(record, 'awaiting'))
      expect(starts).toEqual([])
    } finally {
      resetLoopInjectionLog()
    }
  })

  it('未认领会话带 resume = 仍只认领，循环不被重开（AC）', async () => {
    const record = awaitingRecordOf({ slug: SLUG, ownerSessionId: 'owner' })
    const registry = registryAwaiting(record)
    const starts: Parameters<LoopDriver['start']>[0][] = []
    const driver = fakeDriver({
      start: async (input) => {
        starts.push(input)
        return { ok: true as const, loopId: 'loop-new' }
      },
    })
    const tool = createDispatchTaskTool(toolDeps(registry, driver))
    const result = (await tool.execute(
      { slug: SLUG, resume: true },
      execOf('me'),
    )) as { kind: string; entitled?: boolean }
    expect(result.kind).toBe('claimed')
    expect(result.entitled).toBeUndefined()
    expect(starts).toEqual([])
    expect(registry.awaitingBySlug(SLUG)?.id).toBe('loop-awaiting') // 登记保留
  })

  it('已归属会话不带 resume = 带指引且不重开（AC：发起会话与接管集成员两形态）', async () => {
    resetLoopInjectionLog()
    try {
      for (const shape of [
        { ownerSessionId: 'me' },
        { ownerSessionId: 'owner', takeover: ['me'] },
      ]) {
        const record = awaitingRecordOf({ slug: SLUG, ...shape })
        const registry = registryAwaiting(record)
        const starts: Parameters<LoopDriver['start']>[0][] = []
        const driver = fakeDriver({
          start: async (input) => {
            starts.push(input)
            return { ok: true as const, loopId: 'loop-new' }
          },
        })
        const tool = createDispatchTaskTool(toolDeps(registry, driver))
        const result = (await tool.execute({ slug: SLUG }, execOf('me'))) as {
          kind: string
          section: string
          entitled?: boolean
        }
        expect(result.kind).toBe('claimed')
        expect(result.entitled).toBe(true) // 已归属触碰（2.3 守卫）
        expect(result.section).toBe(renderLoopGuidance(record, 'awaiting'))
        expect(starts).toEqual([]) // 不重开
        expect(registry.awaitingBySlug(SLUG)?.id).toBe('loop-awaiting') // 登记保留
      }
    } finally {
      resetLoopInjectionLog()
    }
  })

  it('已归属会话带 resume = 重开循环且不带指引（AC：发起会话与接管集成员两形态）', async () => {
    for (const shape of [
      { ownerSessionId: 'me' },
      { ownerSessionId: 'owner', takeover: ['me'] },
    ]) {
      const record = awaitingRecordOf({ slug: SLUG, ...shape })
      const registry = registryAwaiting(record)
      const starts: Parameters<LoopDriver['start']>[0][] = []
      const driver = fakeDriver({
        start: async (input) => {
          starts.push(input)
          registry.removeAwaitingHandling(SLUG)
          return { ok: true as const, loopId: 'loop-new' }
        },
      })
      const tool = createDispatchTaskTool(toolDeps(registry, driver))
      const result = (await tool.execute(
        { slug: SLUG, resume: true },
        execOf('me'),
      )) as { kind: string }
      expect(result.kind).toBe('started')
      expect(starts).toHaveLength(1)
      expect('section' in result).toBe(false)
      expect('entitled' in result).toBe(false)
    }
  })

  it('已归属触碰的响应渲染：指引行指名 resume: true 才重开（认领行带 resume=true）', async () => {
    resetLoopInjectionLog()
    try {
      const record = awaitingRecordOf({ slug: SLUG, ownerSessionId: 'me' })
      const registry = registryAwaiting(record)
      const tool = createDispatchTaskTool(toolDeps(registry, fakeDriver()))
      const result = (await tool.execute({ slug: SLUG }, execOf('me'))) as {
        kind: string
      }
      const text = tool.output
        .render({}, result as Parameters<typeof tool.output.render>[1])
        .map((p) => ('text' in p ? p.text : ''))
        .join('\n')
      expect(text).toContain("dispatch_task(slug='alpha', resume: true)")
      // 认领径指引句（对照）
      const registry2 = registryAwaiting(
        awaitingRecordOf({ slug: SLUG, ownerSessionId: 'owner' }),
      )
      const tool2 = createDispatchTaskTool(toolDeps(registry2, fakeDriver()))
      const claim = (await tool2.execute({ slug: SLUG }, execOf('me'))) as {
        kind: string
      }
      const text2 = tool2.output
        .render({}, claim as Parameters<typeof tool2.output.render>[1])
        .map((p) => ('text' in p ? p.text : ''))
        .join('\n')
      expect(text2).toContain("dispatch_task(slug='alpha', resume=true)")
      expect(text2).toContain('you have joined the takeover set')
    } finally {
      resetLoopInjectionLog()
    }
  })
})

// ─────────────────────────── 挂起循环认领（1.9——触碰守卫的有意修订：追加一条 loop-state） ───────────────────────────

/** 挂起态活循环登记（真实 createLoopRegistry 活循环册——record.suspended 在场即挂起态） */
function registrySuspended(record: LoopRecord): LoopAwaitingRegistry {
  const registry = createLoopRegistry()
  registry.register(record)
  return registry
}

function suspendedRecordOf(o: {
  slug: string
  ownerSessionId: string
  takeover?: readonly string[]
}): LoopRecord {
  const escalation = {
    kind: 'blocked-ask-user',
    ownerSessionId: o.ownerSessionId,
    source: { slug: o.slug },
    reason: '待裁决',
    history: [] as readonly string[],
    task: {
      taskId: 't-fake',
      slug: o.slug,
      localId: '1.1',
      title: '样例',
      taskType: 'coding-fix',
      taskStatus: 'in_progress',
      breaking: false,
      complexity: 'medium',
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
    },
    taskKey: `${o.slug}/1.1`,
  } as LoopEscalation
  return {
    id: 'loop-suspended',
    source: { slug: o.slug },
    ownerSessionId: o.ownerSessionId,
    projectId: 'pk',
    takeoverSessions: new Set<string>(o.takeover ?? []),
    suspended: {
      escalation,
      since: 1000,
    },
  }
}

describe('dispatch_task · 挂起循环认领（loop-state 追加——1.9 守卫修订）', () => {
  it('非 owner 首触挂起循环 = 认领：追加恰一条 loop-state 事件（接管会话入载荷），不改任务与循环状态', async () => {
    const record = suspendedRecordOf({ slug: SLUG, ownerSessionId: 'owner' })
    const registry = registrySuspended(record)
    const emitted: ForgePluginEvent[] = []
    const resumes: Parameters<LoopDriver['resume']>[0][] = []
    const driver = fakeDriver({
      resume: (input) => {
        resumes.push(input)
        return { ok: true as const, loopId: 'loop-suspended' }
      },
    })
    const tool = createDispatchTaskTool(
      toolDeps(registry, driver, { emit: (e) => emitted.push(e) }),
    )
    const result = (await tool.execute({ slug: SLUG }, execOf('me'))) as {
      kind: string
      resumed: boolean
    }
    // 只认领：循环保持挂起（resume 冻结守卫不变——driver.resume 零触达）
    expect(result.kind).toBe('suspended')
    expect(result.resumed).toBe(false)
    expect(resumes).toEqual([])
    expect(record.suspended).toBeDefined()
    // 入接管集 + 追加恰一条 loop-state 事件（接管会话入载荷）
    expect(record.takeoverSessions.has('me')).toBe(true)
    expect(emitted).toHaveLength(1)
    const envelope = emitted[0]!
    expect(envelope.type).toBe('loop-state')
    expect(envelope.slug).toBe(SLUG)
    expect(envelope.sessionId).toBe('me')
    const payload = envelope.payload as {
      ownerSessionId: string
      takeoverSessions: readonly string[]
      contextSlug: string
    }
    expect(payload.ownerSessionId).toBe('owner')
    expect(payload.takeoverSessions).toEqual(['me'])
    expect(payload.contextSlug).toBe(SLUG)
  })

  it('已认领会话再触 = 零新增事件（认领只发生在首触——事件不随触碰重复追加）', async () => {
    const record = suspendedRecordOf({
      slug: SLUG,
      ownerSessionId: 'owner',
      takeover: ['me'],
    })
    const registry = registrySuspended(record)
    const emitted: ForgePluginEvent[] = []
    const tool = createDispatchTaskTool(
      toolDeps(registry, fakeDriver(), { emit: (e) => emitted.push(e) }),
    )
    await tool.execute({ slug: SLUG }, execOf('me'))
    expect(emitted).toHaveLength(0)
  })

  it('owner 触碰 = 零事件（守卫既有口径不变——认领只对非 owner 首触）', async () => {
    const record = suspendedRecordOf({ slug: SLUG, ownerSessionId: 'me' })
    const registry = registrySuspended(record)
    const emitted: ForgePluginEvent[] = []
    const tool = createDispatchTaskTool(
      toolDeps(registry, fakeDriver(), { emit: (e) => emitted.push(e) }),
    )
    await tool.execute({ slug: SLUG }, execOf('me'))
    expect(emitted).toHaveLength(0)
    expect(record.takeoverSessions.has('me')).toBe(false)
  })

  it('认领时点补记容器目录（events.remember(sessionId, containerDirOf(projectId))——同等待处理认领口径）', async () => {
    const record = suspendedRecordOf({ slug: SLUG, ownerSessionId: 'owner' })
    const registry = registrySuspended(record)
    const remembered: string[] = []
    const tool = createDispatchTaskTool(
      toolDeps(
        registry,
        fakeDriver(),
        {
          emit: () => {},
          remember: (id, dir) => remembered.push(`${id}|${dir}`),
        },
        (projectId) => `T:/containers/${projectId}`,
      ),
    )
    await tool.execute({ slug: SLUG }, execOf('me'))
    expect(remembered).toEqual(['me|T:/containers/pk'])
  })
})

// ─────────────────────────── 编排两道门（forge-schedule-command §4——测试策略第 4 类） ───────────────────────────

/** 门面桩：同步判定（签名收窄后门面不再返回 Promise），按脚本回放判定（记录调用现场） */
function fakeGate(
  script:
    | { ok: true }
    | {
        ok: false
        code: 'not-head' | 'prev-not-retro-done' | 'removed-from-chain'
        message: string
        guidance: readonly string[]
      } = { ok: true },
): ChainGateFace & { readonly calls: Parameters<ChainGateFace>[0][] } {
  const calls: Parameters<ChainGateFace>[0][] = []
  const gate = (input: Parameters<ChainGateFace>[0]) => {
    calls.push(input)
    return script
  }
  return Object.assign(gate, { calls })
}

describe('dispatch_task · 编排两道门（forge-schedule-command）', () => {
  it('有活跃编排：链头容器的新 start 放行（门过 → driver.start 触达）', async () => {
    const starts: Parameters<LoopDriver['start']>[0][] = []
    const driver = fakeDriver({
      start: async (input) => {
        starts.push(input)
        return { ok: true as const, loopId: 'loop-new' }
      },
    })
    const gate = fakeGate({ ok: true })
    const tool = createDispatchTaskTool(
      toolDeps(createLoopRegistry(), driver, undefined, undefined, gate),
    )
    const result = (await tool.execute({ slug: SLUG }, execOf('me'))) as {
      kind: string
    }
    expect(result.kind).toBe('started')
    expect(starts).toHaveLength(1)
    // 门消费现场：会话锚 / 会话 id / 项目键 / 容器 slug 入参齐备
    expect(gate.calls).toEqual([
      { session: undefined, sessionId: 'me', projectKey: 'pk', slug: SLUG },
    ])
  })

  it('有活跃编排：非链头容器拒，回执指明当前链头与门① guidance（含 stop 指引）；循环零启动', async () => {
    const starts: Parameters<LoopDriver['start']>[0][] = []
    const driver = fakeDriver({
      start: async (input) => {
        starts.push(input)
        return { ok: true as const, loopId: 'loop-new' }
      },
    })
    const gate = fakeGate({
      ok: false,
      code: 'not-head',
      message: '派发拒绝：beta 不是当前编排链头（链头 alpha）',
      guidance: [chainNotHeadGuidance('alpha')],
    })
    const tool = createDispatchTaskTool(
      toolDeps(createLoopRegistry(), driver, undefined, undefined, gate),
    )
    let message = ''
    try {
      await tool.execute({ slug: 'beta' }, execOf('me'))
    } catch (e) {
      message = (e as Error).message
    }
    expect(message).toBe(
      [
        '派发拒绝：beta 不是当前编排链头（链头 alpha）',
        `- ${chainNotHeadGuidance('alpha')}`,
      ].join('\n'),
    )
    expect(chainNotHeadGuidance('alpha')).toContain(
      '/forge-schedule stop 后重新建链',
    )
    expect(starts).toEqual([])
  })

  it('已移出编排的容器拒，回执指出移出编排并指名当前链头（removed-from-chain guidance 逐字）', async () => {
    const starts: Parameters<LoopDriver['start']>[0][] = []
    const driver = fakeDriver({
      start: async (input) => {
        starts.push(input)
        return { ok: true as const, loopId: 'loop-new' }
      },
    })
    const gate = fakeGate({
      ok: false,
      code: 'removed-from-chain',
      message: '派发拒绝：beta 已移出编排',
      guidance: [chainRemovedFromChainGuidance('alpha')],
    })
    const tool = createDispatchTaskTool(
      toolDeps(createLoopRegistry(), driver, undefined, undefined, gate),
    )
    let message = ''
    try {
      await tool.execute({ slug: 'beta' }, execOf('me'))
    } catch (e) {
      message = (e as Error).message
    }
    expect(message).toBe(
      [
        '派发拒绝：beta 已移出编排',
        `- ${chainRemovedFromChainGuidance('alpha')}`,
      ].join('\n'),
    )
    expect(starts).toEqual([])
  })

  it('上一节点尚未收口拒，回执说明上一节点尚未收口（门② guidance 逐字——不再提检查点）', async () => {
    const gate = fakeGate({
      ok: false,
      code: 'prev-not-retro-done',
      message: '派发拒绝：上一节点 alpha 尚未收口，下一节点 beta 尚不能启动',
      guidance: [chainPrevNotRetroDoneGuidance('alpha')],
    })
    const tool = createDispatchTaskTool(
      toolDeps(createLoopRegistry(), fakeDriver(), undefined, undefined, gate),
    )
    let message = ''
    try {
      await tool.execute({ slug: 'beta' }, execOf('me'))
    } catch (e) {
      message = (e as Error).message
    }
    expect(message).toContain(
      '上一节点 alpha 尚未收口——收口三段完成后编排会自动推进',
    )
    expect(message).not.toContain('检查点')
  })

  it('chainGate 缺席 = 门关闭（行为零变化——无活跃编排语义直启）', async () => {
    const starts: Parameters<LoopDriver['start']>[0][] = []
    const driver = fakeDriver({
      start: async (input) => {
        starts.push(input)
        return { ok: true as const, loopId: 'loop-new' }
      },
    })
    const tool = createDispatchTaskTool(toolDeps(createLoopRegistry(), driver))
    expect(
      ((await tool.execute({ slug: SLUG }, execOf('me'))) as { kind: string })
        .kind,
    ).toBe('started')
  })

  it('等待处理登记重开（entitled）不经门——承重用例 3：门必拒脚本下仍放行重开', async () => {
    const record = awaitingRecordOf({ slug: SLUG, ownerSessionId: 'me' })
    const registry = registryAwaiting(record)
    const starts: Parameters<LoopDriver['start']>[0][] = []
    const driver = fakeDriver({
      start: async (input) => {
        starts.push(input)
        return { ok: true as const, loopId: 'loop-new' }
      },
    })
    const gate = fakeGate({
      ok: false,
      code: 'not-head',
      message: '拒',
      guidance: ['拒'],
    })
    const tool = createDispatchTaskTool(
      toolDeps(registry, driver, undefined, undefined, gate),
    )
    const result = (await tool.execute(
      { slug: SLUG, resume: true },
      execOf('me'),
    )) as { kind: string }
    expect(result.kind).toBe('started')
    expect(starts).toHaveLength(1)
    expect(gate.calls).toEqual([]) // 门零消费——重开径在门之前放行
  })

  it('挂起循环 resume 续接不经门——承重用例 3：挂起径在门之前放行', async () => {
    const record = suspendedRecordOf({ slug: SLUG, ownerSessionId: 'me' })
    const registry = registrySuspended(record)
    const resumes: Parameters<LoopDriver['resume']>[0][] = []
    const driver = fakeDriver({
      resume: (input) => {
        resumes.push(input)
        return { ok: true as const, loopId: 'loop-suspended' }
      },
    })
    const gate = fakeGate({
      ok: false,
      code: 'not-head',
      message: '拒',
      guidance: ['拒'],
    })
    const tool = createDispatchTaskTool(
      toolDeps(registry, driver, undefined, undefined, gate),
    )
    const result = (await tool.execute(
      { slug: SLUG, resume: true },
      execOf('me'),
    )) as { kind: string; resumed: boolean }
    expect(result.kind).toBe('suspended')
    expect(result.resumed).toBe(true)
    expect(resumes).toHaveLength(1)
    expect(gate.calls).toEqual([])
  })

  it('owner-active（一会话一循环守卫）拒绝不进任何循环终态——不计入连续派发失败（承重用例 2）', async () => {
    const registry = createLoopRegistry()
    const terminalCalls: string[] = []
    const driver = fakeDriver({
      start: async () => ({
        ok: false as const,
        code: 'owner-active',
        activeSource: { slug: SLUG },
        activeOwnerSessionId: 'me',
        suspended: false,
        message: 'owner session already runs a loop',
        guidance: ['stop it first'],
      }),
      stopLoop: async () => {
        terminalCalls.push('stopLoop')
        return { ok: true as const, stopped: true, hadInFlight: false }
      },
      stop: async () => {
        terminalCalls.push('stop')
        return { ok: true as const, stopped: true, hadInFlight: false }
      },
    })
    const tool = createDispatchTaskTool(toolDeps(registry, driver))
    let message = ''
    try {
      await tool.execute({ slug: SLUG }, execOf('me'))
    } catch (e) {
      message = (e as Error).message
    }
    expect(message).toContain('owner session already runs a loop')
    // 守卫拒绝 = 一次 start 拒绝返回：不触任何终态/停链路径，登记表零变化
    expect(terminalCalls).toEqual([])
    expect(registry.all()).toEqual([])
    expect(registry.awaitingAll()).toEqual([])
  })
})

// ─────────────────────────── 描述契约（task-loop-prompt-layering 1.2——逐字锚定 + 字数不增基线） ───────────────────────────

/** 描述正本快照（契约逐字锚定——文案改版须同步本常量并复审字数基线） */
const DESCRIPTION =
  'Start or re-enter the dispatch loop for ONE container — slug is REQUIRED (no pool-wide mode). Claims ready tasks, spawns in-process workers, settles them, keeps going until no-task; notices arrive as messages — no job channel (no run_in_background/job_output/job_kill). A session runs at most one loop at a time. A suspended loop stays frozen; responses always carry the suspension summary; only resume: true re-enters (idempotent re-entry). A finished loop awaiting handling (finished-all/timeout/halt): a first call from a session that is neither the owner nor in the takeover set only CLAIMS it (registration kept, no loop started, the response carries the status section in full); an owner/takeover-set call reopens only with resume: true, otherwise the section only.'

/** 字数基线 = 1.1 改动前快照（commit 4728e586^）——只降不升 */
const DESCRIPTION_WORD_BASELINE = 140

describe('dispatch_task · 描述契约（task-loop-prompt-layering 1.2）', () => {
  it('描述逐字锚定（契约正本 = 本测试常量）', () => {
    const tool = createDispatchTaskTool(
      toolDeps(createLoopRegistry(), fakeDriver()),
    )
    expect(tool.description).toBe(DESCRIPTION)
  })

  it('描述字数相对 1.1 改动前快照不增加（基线 140 词）', () => {
    const tool = createDispatchTaskTool(
      toolDeps(createLoopRegistry(), fakeDriver()),
    )
    const wordCount = (tool.description ?? '').trim().split(/\s+/).length
    expect(wordCount).toBeLessThanOrEqual(DESCRIPTION_WORD_BASELINE)
  })

  it('守卫拒绝消息逐字锚定（他人活循环——自解释指引对照改动前快照不变）', async () => {
    const registry = createLoopRegistry()

    registry.register({
      id: 'loop-active',
      source: { slug: SLUG },
      ownerSessionId: 'owner',
      projectId: 'pk',
      takeoverSessions: new Set<string>(),
    })
    const tool = createDispatchTaskTool(toolDeps(registry, fakeDriver()))
    let message = ''
    try {
      await tool.execute({ slug: SLUG }, execOf('me'))
    } catch (e) {
      message = (e as Error).message
    }
    expect(message).toBe(
      [
        'dispatch rejected: task source alpha is owned by an active dispatch loop (loop loop-active, owner session owner) — exclusive until the loop settles',
        '- this source is owned by an active dispatch loop — do not become a second dispatcher for it (the loop claims, spawns and settles every task of the source itself)',
        '- to take over, stop the loop first: stop_task_loop tool or /stop-dag-tasks in the session that started it (a suspended loop may be stopped by any session)',
        '- observation stays available: read the source state (queryTask / GUI task tab) instead of dispatching into it',
      ].join('\n'),
    )
  })
})

// ─────────────────── 挂起摘要 · 共用渲染径（2.2——P3 模板退役） ───────────────────

describe('dispatch_task · 挂起摘要走共用渲染入口（2.2）', () => {
  it('挂起期间任意会话不带 resume：summary 为指引全文（逐字等于 renderLoopGuidance 同径产物）且循环仍挂起', async () => {
    resetLoopInjectionLog()
    try {
      for (const sessionId of ['me', 'owner']) {
        const record = suspendedRecordOf({
          slug: SLUG,
          ownerSessionId: 'owner',
        })
        const registry = registrySuspended(record)
        const resumes: Parameters<LoopDriver['resume']>[0][] = []
        const driver = fakeDriver({
          resume: (input) => {
            resumes.push(input)
            return { ok: true as const, loopId: 'loop-suspended' }
          },
        })
        const tool = createDispatchTaskTool(toolDeps(registry, driver))
        const result = (await tool.execute(
          { slug: SLUG },
          execOf(sessionId),
        )) as { kind: string; summary: string; resumed: boolean }
        expect(result.kind).toBe('suspended')
        expect(result.resumed).toBe(false)
        // 指引全文 = 共用渲染入口同径产物（不再经 P3 模板）
        expect(result.summary).toBe(renderLoopGuidance(record, 'suspended'))
        expect(result.summary).toContain(`【任务循环·挂起】${SLUG}`)
        expect(result.summary).toContain('- 处置：用 rescue-task-loop 技能')
        // 循环保持挂起：resume 零触达、登记 suspending 态不动
        expect(resumes).toEqual([])
        expect(record.suspended).toBeDefined()
      }
    } finally {
      resetLoopInjectionLog()
    }
  })

  it('挂起响应不再使用 P3 模板：summary 不含 P3 文案（【任务循环挂起】标题与挂起信息组退场）', async () => {
    const record = suspendedRecordOf({ slug: SLUG, ownerSessionId: 'owner' })
    const tool = createDispatchTaskTool(
      toolDeps(registrySuspended(record), fakeDriver()),
    )
    const result = (await tool.execute({ slug: SLUG }, execOf('me'))) as {
      summary: string
    }
    expect(result.summary).not.toContain('【任务循环挂起】')
    expect(result.summary).not.toContain('**挂起信息**')
    expect(result.summary).not.toContain('**复核要求**')
  })

  it('启动（无登记新开循环）：响应不携带状态指引（零 summary / section 键，渲染文本无指引块）', async () => {
    const driver = fakeDriver()
    const tool = createDispatchTaskTool(toolDeps(createLoopRegistry(), driver))
    const result = (await tool.execute({ slug: SLUG }, execOf('me'))) as {
      kind: string
    }
    expect(result.kind).toBe('started')
    expect('summary' in result).toBe(false)
    expect('section' in result).toBe(false)
    const text = tool.output
      .render({}, result as Parameters<typeof tool.output.render>[1])
      .map((p) => ('text' in p ? p.text : ''))
      .join('\n')
    expect(text).not.toContain('任务循环·')
    expect(text).not.toContain('【任务循环挂起】')
  })

  it('运行中摘要（owner 重调活循环）：响应不携带状态指引', async () => {
    const registry = createLoopRegistry()
    registry.register({
      id: 'loop-run',
      source: { slug: SLUG },
      ownerSessionId: 'me',
      projectId: 'pk',
      takeoverSessions: new Set<string>(),
    })
    const tool = createDispatchTaskTool(toolDeps(registry, fakeDriver()))
    const result = (await tool.execute({ slug: SLUG }, execOf('me'))) as {
      kind: string
    }
    expect(result.kind).toBe('running')
    expect('summary' in result).toBe(false)
    expect('section' in result).toBe(false)
    const text = tool.output
      .render({}, result as Parameters<typeof tool.output.render>[1])
      .map((p) => ('text' in p ? p.text : ''))
      .join('\n')
    expect(text).not.toContain('任务循环·')
  })

  it('重开（等待处理登记 entitled 带 resume 再调）：响应为 started、不携带状态指引', async () => {
    const record = awaitingRecordOf({ slug: SLUG, ownerSessionId: 'me' })
    const registry = registryAwaiting(record)
    const tool = createDispatchTaskTool(toolDeps(registry, fakeDriver()))
    await tool.execute({ slug: SLUG }, execOf('me')) // 首触认领
    const result = (await tool.execute(
      { slug: SLUG, resume: true },
      execOf('me'),
    )) as { kind: string }
    expect(result.kind).toBe('started')
    expect('summary' in result).toBe(false)
    expect('section' in result).toBe(false)
  })

  it('渲染抛错：该位置为兜底文本 + loop-injection-fallback warn 告警（diag 缝在场）', async () => {
    const base = suspendedRecordOf({ slug: SLUG, ownerSessionId: 'owner' })
    const escalation = { ...base.suspended!.escalation }
    ;(escalation as { task?: TaskSnapshot }).task = undefined
    const record: LoopRecord = {
      ...base,
      suspended: { escalation, since: base.suspended!.since },
    }
    const registry = registrySuspended(record)
    const diagPayloads: ForgeDiagBase[] = []
    const tool = createDispatchTaskTool({
      ...toolDeps(registry, fakeDriver()),
      loop: {
        ...toolDeps(registry, fakeDriver()).loop,
        diag: (p) => diagPayloads.push(p),
      },
    })
    const result = (await tool.execute({ slug: SLUG }, execOf('me'))) as {
      kind: string
      summary: string
    }
    expect(result.summary).toBe(
      `【任务循环·挂起】${SLUG}\n状态详情不可用，用 query_task 查询`,
    )
    const warns = diagPayloads as {
      level: string
      event: string
      message: string
    }[]
    expect(
      warns.some(
        (p) =>
          p.level === 'warn' &&
          p.event === 'loop-injection-fallback' &&
          p.message.includes(SLUG),
      ),
    ).toBe(true)
  })
})

// ─────────────────────────── 不变项守卫（2.8——三条「不变」AC 断言） ───────────────────────────

describe('dispatch_task · 不变项守卫（2.8）', () => {
  it('不变 AC：挂起循环被非发起会话带 resume=true 续跑的行为保持现状——re-entry 被接受、幂等续接不重开、接管集写点与摘要在场', async () => {
    const record = suspendedRecordOf({ slug: SLUG, ownerSessionId: 'owner' })
    const registry = registrySuspended(record)
    const resumes: { loopId: string }[] = []
    const driver = fakeDriver({
      resume: (input) => {
        resumes.push(input as { loopId: string })
        return { ok: true as const, loopId: 'loop-suspended' }
      },
    })
    const tool = createDispatchTaskTool(toolDeps(registry, driver))
    const result = (await tool.execute(
      { slug: SLUG, resume: true },
      execOf('me'),
    )) as {
      kind: string
      resumed: boolean
      summary: string
      takenOver: boolean
      resumeRejectedCode?: string
    }
    expect(result.kind).toBe('suspended')
    expect(result.resumed).toBe(true) // 续跑被接受（幂等续接）
    expect(result.resumeRejectedCode).toBeUndefined()
    expect(resumes).toEqual([{ loopId: 'loop-suspended' }]) // driver.resume 触达一次
    expect(result.takenOver).toBe(true) // 非发起会话首触入接管集（1.9 既有口径不变）
    expect(result.summary).toContain(`【任务循环·挂起】${SLUG}`) // 摘要照带
    expect(record.suspended).toBeDefined() // 幂等续接不重开：挂起态登记不动
  })

  it('不变 AC：无会话身份 = 自解释拒绝（文案与退出行为不变）', async () => {
    const tool = createDispatchTaskTool(
      toolDeps(createLoopRegistry(), fakeDriver()),
    )
    let message = ''
    try {
      await tool.execute({ slug: SLUG }, {} as TaskToolExecFace)
    } catch (e) {
      message = (e as Error).message
    }
    expect(message).toBe(
      'dispatch_task: no session identity in tool execution context — dispatch_task requires a sessionId (ToolRunContext) to attribute the loop owner',
    )
  })

  it('不变 AC：容器名为空 = 自解释拒绝（文案与退出行为不变）', async () => {
    const tool = createDispatchTaskTool(
      toolDeps(createLoopRegistry(), fakeDriver()),
    )
    let message = ''
    try {
      await tool.execute({ slug: '' }, execOf('me'))
    } catch (e) {
      message = (e as Error).message
    }
    expect(message).toBe(
      'dispatch_task: slug is required (container slug) — dispatch_task has no pool-wide mode; it starts/re-enters the dispatch loop of exactly one container',
    )
  })
})

// ─────────────────────────── 不变快照（2.8——list_tasks / query_task / stop_task_loop 入参与输出不变） ───────────────────────────

import { createListTasksTool } from '../../host/tools/list-tasks.js'
import { createQueryTaskTool } from '../../host/tools/query-task.js'
import { createStopTaskLoopTool } from '../../host/tools/stop-task-loop.js'

/** 输出顶层键集合（withFailureVariantSpec 顶层 oneOf = 成功支 + 失败支；成功支内还可能再嵌
 *  oneOf（如 stop_task_loop 两态）——递归收集 properties 键并集，排序后比对） */
function outputTopKeysOf(tool: {
  output: TaskToolDefinitionFace['output']
}): readonly string[] {
  const keys = new Set<string>()
  const collect = (
    schema: TaskToolDefinitionFace['output']['schema'],
  ): void => {
    const s = schema as {
      properties?: Record<string, TaskToolDefinitionFace['output']['schema']>
      oneOf?: readonly TaskToolDefinitionFace['output']['schema'][]
    }
    for (const key of Object.keys(s.properties ?? {})) keys.add(key)
    for (const branch of s.oneOf ?? []) collect(branch)
  }
  collect(tool.output.schema)
  return [...keys].sort()
}

/** 入参名集合（defineTool 已把作者方言编译为 JSON Schema——properties 键集，排序后比对） */
function paramKeysOf(tool: {
  parameters: TaskToolDefinitionFace['parameters']
}): readonly string[] {
  const params = tool.parameters as {
    properties?: Record<string, object>
  }
  return Object.keys(params.properties ?? params).sort()
}

describe('task-loop 工具 · 入参与输出不变快照（2.8——list_tasks / query_task / stop_task_loop）', () => {
  const verbDeps = {} as TasksVerbDeps
  const cases: readonly {
    readonly name: string
    readonly tool: () => ReturnType<typeof createQueryTaskTool>
    readonly params: readonly string[]
    readonly output: readonly string[]
  }[] = [
    {
      name: 'list_tasks',
      tool: () =>
        createListTasksTool({ verbDeps, resolveProjectKey: () => 'k' }),
      params: ['search', 'slug', 'status'],
      output: ['cards', 'code', 'message', 'ok', 'violations'],
    },
    {
      name: 'query_task',
      tool: () =>
        createQueryTaskTool({ verbDeps, resolveProjectKey: () => 'k' }),
      params: ['local_id', 'slug'],
      output: [
        'code',
        'container',
        'latestSettlement',
        'message',
        'ok',
        'prerequisites',
        'records',
        'sessions',
        'task',
        'violations',
        'waitingOnMe',
      ],
    },
    {
      name: 'stop_task_loop',
      tool: () => createStopTaskLoopTool({ loop: {} as LoopToolDeps }),
      params: ['slug'],
      output: [
        'code',
        'hadInFlight',
        'kind',
        'message',
        'ok',
        'slug',
        'violations',
      ],
    },
  ]
  for (const c of cases) {
    it(`${c.name}：入参名集合与输出顶层键集合与改动前一致（快照断言）`, () => {
      const tool = c.tool()
      expect(paramKeysOf(tool), `${c.name} 入参名集合`).toEqual(c.params)
      expect(outputTopKeysOf(tool), `${c.name} 输出顶层键集合`).toEqual(
        c.output,
      )
    })
  }
})
