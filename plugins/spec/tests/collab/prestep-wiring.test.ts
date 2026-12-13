// 单测 —— pre-step 监听的装配挂接（spec-review-and-design「挂起」条）：
// registerCollabTools 须把 createSpecPreStepListener 的产物挂到 ctx.on('agent/pre-step')——
// 挂起意图在被接受的边界写入、回合终止残留被丢弃；事件总线缺席时经诊断面留 warn、
// 装配不失败。注入替身 ctx（事件总线 / 工具缝 / 回合边界）与替身协作状态单源，
// 替身仅在测试组合根装配。
import { describe, expect, it } from 'vitest'
import type { Session } from '@deepseek-ai/dsh-session'
import {
  PendingSpecIntents,
  type SpecIntentDeps,
} from '../../host/collab/pending.js'
import {
  registerCollabTools,
  type CollabStateSource,
} from '../../host/index.js'
import { FORGE_SPEC_EVENT_TYPE } from '../../host/collab/projection.js'
import {
  createExecSession,
  turnBoundaryFace,
  type PluginEventHandler,
} from '../support/index.js'
import type { SpecHostContext } from '../../host/faces.js'

/** 官方总线挂接面消费切片（PluginEventHandler = Parameters<PluginEventOn>[1]）。 */
type PreStepListener = (
  input: { agent: { session: Session }; signal: AbortSignal },
  next: () => Promise<{ kind: string }>,
) => Promise<{ kind: string }>

/** 替身事件总线：收集 (event, listener) 挂接，退订器可查。 */
class FakeEventBus {
  readonly hooked: { event: string; listener: PluginEventHandler }[] = []
  readonly offCalled: string[] = []
  on(event: string, listener: PluginEventHandler): () => void {
    this.hooked.push({ event, listener })
    return () => {
      this.offCalled.push(event)
    }
  }
}

/** 测试组合根：替身 ctx（事件总线 + 工具缝 + 回合边界）+ 替身协作状态单源。 */
const assembleCtx = (
  openTurnStartSeq: number | null,
): {
  ctx: SpecHostContext
  events: FakeEventBus
  source: CollabStateSource
  diag: string[]
} => {
  const events = new FakeEventBus()
  const ctx: SpecHostContext = {
    tools: {
      register: () => () => {},
      get: () => undefined,
    },
    systemPrompt: { section: () => () => {} },
    workspaceRegistry: { list: () => [], get: () => undefined },
    agents: turnBoundaryFace(openTurnStartSeq),
    sessionProjections: {
      register: async () => ({
        stateOf: () => ({ active: false, slug: null }),
      }),
    },
    on: (event: string, listener: PluginEventHandler) =>
      events.on(event, listener),
  }
  const diag: string[] = []
  const source: CollabStateSource = {
    pending: new PendingSpecIntents(),
    stateOf: () => ({ active: false, slug: null }),
    loggedOf: () => ({ active: false, slug: null }),
  }
  return { ctx, events, source, diag }
}

const register = (
  ctx: SpecHostContext,
  source: CollabStateSource,
  diag: string[],
): ReturnType<typeof registerCollabTools> =>
  registerCollabTools(ctx, undefined, (line) => diag.push(line), source)

/** 取已挂接的 agent/pre-step 监听体（总线单载荷面 → pre-step 实参面收窄）。 */
const hookedListener = (events: FakeEventBus): PreStepListener => {
  const listener = events.hooked.find(
    (h) => h.event === 'agent/pre-step',
  )?.listener
  if (listener === undefined)
    throw new Error('agent/pre-step listener not hooked')
  return listener as PreStepListener
}

/** pre-step 监听体的最小入参形态（官方 waterfall 同构）。 */
const runListener = (
  listener: PreStepListener,
  session: Session,
  next: () => Promise<{ kind: string }>,
): Promise<{ kind: string }> =>
  listener({ agent: { session }, signal: new AbortController().signal }, next)

describe('装配后监听体已挂到 ctx.on（事件名与回调在场）', () => {
  it('agent/pre-step 事件挂接在场，回调为函数；dispose 退订', () => {
    const { ctx, events, source, diag } = assembleCtx(1)
    const result = register(ctx, source, diag)
    const hook = events.hooked.find((h) => h.event === 'agent/pre-step')
    expect(hook).toBeDefined()
    expect(typeof hook?.listener).toBe('function')
    expect(result.tools.length).toBe(2)
    result.dispose()
    expect(events.offCalled).toContain('agent/pre-step')
  })
})

describe('挂接点缺席（ctx.on 不可用）', () => {
  it('装配不失败、工具照常注册，经诊断面留 warn', () => {
    const { ctx, source, diag } = assembleCtx(1)
    const ctxNoBus: SpecHostContext = {
      ...ctx,
      on: undefined,
    }
    const result = register(ctxNoBus, source, diag)
    expect(result.tools.length).toBe(2)
    expect(diag.some((line) => line.includes('ctx.on 缺席'))).toBe(true)
  })
})

describe('回合进行中挂起的意图，在被接受的 pre-step 后写入为事件', () => {
  it('监听体 next() 返回接受后，挂起落为会话日志事件且槽清空', async () => {
    const { ctx, events, source } = assembleCtx(1)
    register(ctx, source, [])
    const session = createExecSession('spec-prestep-wiring')
    const intents: SpecIntentDeps['pending'] = source.pending
    intents.set(session, { active: true, slug: 'spec-a' })
    const decision = await runListener(
      hookedListener(events),
      session,
      async () => ({ kind: 'accept' }),
    )
    expect(decision.kind).toBe('accept')
    expect(
      session
        .snapshotEvents()
        .filter((e) => e.type === FORGE_SPEC_EVENT_TYPE)
        .map((e) => ({ type: e.type, data: e.data })),
    ).toEqual([
      {
        type: FORGE_SPEC_EVENT_TYPE,
        data: { active: true, slug: 'spec-a', stage: null },
      },
    ])
    expect(intents.get(session)).toBeUndefined()
  })
})

describe('回合终止后，槽内残留的挂起意图被丢弃', () => {
  it('边界已闭合（无开启回合）的观察点丢弃残留：清槽、零写入', async () => {
    const { ctx, events, source } = assembleCtx(null)
    register(ctx, source, [])
    const session = createExecSession('spec-prestep-wiring-closed')
    source.pending.set(session, { active: true, slug: 'spec-a' })
    await runListener(hookedListener(events), session, async () => ({
      kind: 'accept',
    }))
    expect(source.pending.get(session)).toBeUndefined()
    expect(
      session.snapshotEvents().filter((e) => e.type === FORGE_SPEC_EVENT_TYPE),
    ).toEqual([])
  })
})
