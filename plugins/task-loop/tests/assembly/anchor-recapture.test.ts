// 链 owner 会话锚重捕获（bug 88e9b0d3——宿主重启后模块级 chainOwnerSession 回 undefined，
// 两处读缝失效：retro-done 钩子零判定（node-done 事件与节点收口通知都不发）/ stopChain 零停链）。
// 单元面（经正式装配入口 taskLoopPlugin——重捕获助手读模块级投影句柄与锚，单元语义
// 也在装配内验证）+ 装配面（模拟重启：新插件实例 + 既有会话投影 created 未结束 →
// owner 会话下一次触碰（record_impl_checkpoint）重捕获锚 → retro-done 写出 node-done，
// 节点收口通知发出）。
// 重捕获判据 = 「该会话自己的投影显示有开链」（state.open === true）——多会话各有各的
// 投影状态时不串链；锚已在 = 不覆盖（单链单锚）。
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import taskLoopPlugin, {
  captureChainOwnerSession,
  chainOwnerSessionOf,
  forgeScheduleProjectionHandleOf,
} from '../../host/index.js'
import {
  createLoopRegistry,
  type LoopRecord,
} from '../../host/loop/registry.js'
import { resetLoopInjectionLog } from '../../host/loop/injection.js'
import {
  initForgeScheduleState,
  type ForgeScheduleState,
} from '../../host/schedule/projection.js'
import type { ForgeScheduleNoticeMessage } from '../../host/schedule/chain.js'
import type { ForgeScheduleEventPayload } from '@dsh-forge/lib-api/dto/forge'
import type { SessionId } from '@deepseek-ai/dsh-session'
import type {
  ForgePromptSection,
  HostCtxFace,
  ProjectionSession,
} from '../../host/faces.js'
import type { TaskToolDefinitionFace } from '../../host/tools/faces.js'

/** 编排事件写面替身会话（append 载荷按 forge/schedule 载荷收窄——写点单源 schedule/projection.ts） */
interface RecaptureStubSession {
  readonly id: string
  readonly header: { cwd?: string; origin?: string }
  append(type: string, data: ForgeScheduleEventPayload): void
}

/** agents 注册表替身（只声明生产消费子面：registry.get → 带 followup 面的 agent） */
interface AgentsRegistryStub {
  get(
    id: SessionId,
  ):
    | { followup(message: ForgeScheduleNoticeMessage): void }
    | undefined
}

/** 投影句柄就绪等待（注册为 fire-and-forget promise——句柄经闭包变量承载） */
async function untilReady(cond: () => boolean): Promise<void> {
  for (let i = 0; i < 200 && !cond(); i += 1) {
    await new Promise((r) => setTimeout(r, 5))
  }
}

interface Harness {
  readonly dispose: () => void
  readonly registry: ReturnType<typeof createLoopRegistry>
  readonly appends: Array<{ type: string; data: ForgeScheduleEventPayload }>
  readonly session: RecaptureStubSession
  readonly registered: TaskToolDefinitionFace[]
  readonly sections: readonly ForgePromptSection[]
  /** 节点收口通知记录（agents 注册表桩的 agent.followup 接收面——装配级通知证据） */
  readonly followedUp: ForgeScheduleNoticeMessage[]
  setState(next: ForgeScheduleState): void
}

/**
 * 「宿主重启」组合根：锚先清空（captureChainOwnerSession(undefined)——重启后模块级
 * 变量回 undefined 的同义态），再以全新 taskLoopPlugin 实例装配（新 db/tasksHome），
 * 投影读缝桩只对 owner 会话返回给定状态（他会话 = 空日志初始态——不串链判据的负样本面）。
 */
async function restartHarness(state: ForgeScheduleState): Promise<Harness> {
  captureChainOwnerSession(undefined) // 模拟重启：锚丢失
  const registry = createLoopRegistry()
  const appends: Array<{ type: string; data: ForgeScheduleEventPayload }> = []
  const session: RecaptureStubSession = {
    id: 'sess-owner',
    header: { cwd: 'Z:\\project\\anchor-recapture-demo' },
    append: (type, data) => {
      appends.push({ type, data })
    },
  }
  const registered: TaskToolDefinitionFace[] = []
  const sections: ForgePromptSection[] = []
  const followedUp: ForgeScheduleNoticeMessage[] = []
  let current = state
  const ctx: HostCtxFace = {
    reflect: {
      provide(): void {},
    },
    get(name: string): AgentsRegistryStub | undefined {
      // agents 注册表桩：只有 owner 会话有活根（followup 接收面）；其余键与他会话缺席
      if (name !== 'agents') return undefined
      return {
        get: (id: SessionId) =>
          id === session.id
            ? {
                followup: (message: ForgeScheduleNoticeMessage) => {
                  followedUp.push(message)
                },
              }
            : undefined,
      }
    },
    plugin(): void {},
    emit(): void {},
    inject(
      _deps: readonly string[],
      _cb: Parameters<NonNullable<HostCtxFace['inject']>>[1],
    ): void {},
    systemPrompt: {
      section: (s: ForgePromptSection) => {
        sections.push(s)
        return () => {}
      },
    },
    sessionProjections: {
      register: async (_definition: ProjectionSession) => ({
        stateOf: (s: ProjectionSession): ForgeScheduleState =>
          s === session ? current : initForgeScheduleState(),
      }),
    },
    tools: {
      register: (definition: TaskToolDefinitionFace) => {
        registered.push(definition)
        return () => {}
      },
    },
  }
  const dispose = taskLoopPlugin(ctx, {
    home: mkdtempSync(join(tmpdir(), 'tl-anchor-home-')),
    dbFile: ':memory:',
    tasksHome: mkdtempSync(join(tmpdir(), 'tl-anchor-')),
    registry,
    diag: () => {},
  })
  await untilReady(() => forgeScheduleProjectionHandleOf() !== undefined)
  expect(forgeScheduleProjectionHandleOf()).toBeDefined()
  return {
    dispose,
    registry,
    appends,
    session,
    registered,
    sections,
    followedUp,
    setState: (next: ForgeScheduleState) => {
      current = next
    },
  }
}

describe('链 owner 会话锚重捕获（bug 88e9b0d3）', () => {
  beforeEach(() => {
    resetLoopInjectionLog()
  })
  afterEach(() => {
    resetLoopInjectionLog()
  })

  it('锚丢失 + 会话投影有开链 → record_impl_checkpoint 触碰重捕获锚，retro-done 写出 node-done', async () => {
    const h = await restartHarness({
      chainId: 'chain-1',
      slugs: ['alpha', 'beta'],
      done: [],
      open: true,
    })
    try {
      expect(chainOwnerSessionOf()).toBeUndefined() // 重启后锚缺席
      const record = h.registered.find(
        (t) => t.name === 'record_impl_checkpoint',
      )
      expect(record).toBeDefined()
      await record!.execute(
        { slug: 'alpha', mark: 'retro-done' },
        { agent: { session: h.session } },
      )
      // 重捕获发生（判据 = 本会话投影 open）
      expect(chainOwnerSessionOf()).toBe(h.session)
      // retro-done 判定钩子经重捕获的锚写出 node-done（且后续节点未全收口，不写 stopped）
      expect(h.appends).toContainEqual({
        type: 'forge/schedule',
        data: { action: 'node-done', chainId: 'chain-1', slug: 'alpha' },
      })
      expect(
        h.appends.some((a) => a.data.action === 'stopped'),
      ).toBe(false)
    } finally {
      h.dispose()
    }
  })

  it('会话投影无开链 → 不捕获、行为不变（零编排事件、锚保持缺席）', async () => {
    const h = await restartHarness({
      chainId: 'chain-2',
      slugs: ['alpha'],
      done: [],
      open: false,
    })
    try {
      const record = h.registered.find(
        (t) => t.name === 'record_impl_checkpoint',
      )!
      await record.execute(
        { slug: 'alpha', mark: 'retro-done' },
        { agent: { session: h.session } },
      )
      expect(chainOwnerSessionOf()).toBeUndefined()
      expect(h.appends).toEqual([])
    } finally {
      h.dispose()
    }
  })

  it('锚已在（单链单锚）→ 不覆盖既有锚', async () => {
    const h = await restartHarness({
      chainId: 'chain-3',
      slugs: ['alpha'],
      done: [],
      open: true,
    })
    try {
      const other = { id: 'sess-other', header: {}, append: () => {} }
      captureChainOwnerSession(other)
      const record = h.registered.find(
        (t) => t.name === 'record_impl_checkpoint',
      )!
      await record.execute(
        { slug: 'alpha', mark: 'retro-done' },
        { agent: { session: h.session } },
      )
      expect(chainOwnerSessionOf()).toBe(other)
    } finally {
      h.dispose()
    }
  })

  it('装配级 · 模拟重启全链：锚丢失；owner 会话触碰后 node-done 写出且节点收口通知发出（指名下一节点）', async () => {
    const h = await restartHarness({
      chainId: 'chain-9',
      slugs: ['alpha-node', 'next-node'],
      done: [],
      open: true,
    })
    try {
      // 既有链头容器循环已收口（finished-all 等待处理登记——重启前遗留态）
      const record: LoopRecord & { readonly loopEnd: string } = {
        id: 'loop-1',
        ownerSessionId: 'sess-owner',
        source: { slug: 'alpha-node' },
        projectId: 'proj-1',
        takeoverSessions: new Set<string>(),
        loopEnd: 'finished-all',
        progress: { completed: 1, pending: 0, blocked: 0 },
      }
      h.registry.register(record)
      h.registry.awaitHandling(record)
      const section = h.sections.find((s) => s.name === 'forge:task-loop')
      expect(section).toBeDefined()
      // 锚缺席（bug 症状——重启后模块级锚回 undefined）
      expect(chainOwnerSessionOf()).toBeUndefined()
      expect(h.appends).toEqual([])
      expect(h.followedUp).toEqual([])
      // owner 会话下一次触碰（记 retro-done）→ 重捕获锚 + node-done + 节点收口通知
      const recordTool = h.registered.find(
        (t) => t.name === 'record_impl_checkpoint',
      )!
      await recordTool.execute(
        { slug: 'alpha-node', mark: 'retro-done' },
        { agent: { session: h.session } },
      )
      expect(h.appends).toContainEqual({
        type: 'forge/schedule',
        data: { action: 'node-done', chainId: 'chain-9', slug: 'alpha-node' },
      })
      // 通知经 agents 注册表（装配期现查）送达 owner 会话：接力指令在可执行的时点送达
      expect(h.followedUp).toHaveLength(1)
      expect(h.followedUp[0]!.source).toEqual({
        kind: 'forge-schedule',
        chainId: 'chain-9',
        form: 'notice',
        summary: '编排链节点已收口：alpha-node → 下一节点 next-node',
      })
      expect(h.followedUp[0]!.content[0]!.text).toContain(
        '立即对下一节点 next-node 执行 dispatch_task',
      )
    } finally {
      h.dispose()
    }
  })

  it('他会话触碰（其投影无开链）→ 不捕获该会话（不串链）', async () => {
    const h = await restartHarness({
      chainId: 'chain-4',
      slugs: ['alpha'],
      done: [],
      open: true,
    })
    try {
      const stranger = {
        id: 'sess-stranger',
        header: { cwd: 'Z:\\project\\anchor-recapture-demo' },
        append: () => {},
      }
      const record = h.registered.find(
        (t) => t.name === 'record_impl_checkpoint',
      )!
      await record.execute(
        { slug: 'alpha', mark: 'retro-done' },
        { agent: { session: stranger } },
      )
      expect(chainOwnerSessionOf()).toBeUndefined()
    } finally {
      h.dispose()
    }
  })
})
