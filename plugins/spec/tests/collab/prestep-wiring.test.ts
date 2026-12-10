// 单测 —— pre-step 监听的装配挂接（spec-review-and-design「挂起」条）：
// registerCollabTools 须把 createSpecPreStepListener 的产物挂到 ctx.on('agent/pre-step')——
// 挂起意图在被接受的边界写入、回合终止残留被丢弃；事件总线缺席时经诊断面留 warn、
// 装配不失败。注入替身 ctx（事件总线 / 工具缝 / 回合边界）与替身协作状态单源，
// 替身仅在测试组合根装配。
import { describe, expect, it } from 'vitest'
import {
  PendingSpecIntents,
  type SpecIntentDeps,
} from '../../host/collab/pending.js'
import {
  registerCollabTools,
  type CollabStateSource,
} from '../../host/index.js'
import type { ForgeSpecState } from '../../host/collab/projection.js'

/** 替身事件总线：收集 (event, listener) 挂接，退订器可查。 */
class FakeEventBus {
  readonly hooked: {
    event: string
    listener: (...args: unknown[]) => unknown
  }[] = []
  readonly offCalled: string[] = []
  on(event: string, listener: (...args: unknown[]) => unknown): () => void {
    this.hooked.push({ event, listener })
    return () => {
      this.offCalled.push(event)
    }
  }
}

/** 替身会话：收集 session.append 调用（sink 切片的真实消费面）。 */
class FakeSession {
  readonly appended: { type: string; data: ForgeSpecState }[] = []
  append(type: string, data: ForgeSpecState): void {
    this.appended.push({ type, data })
  }
}

/** 测试组合根：替身 ctx（事件总线 + 工具缝 + 回合边界）+ 替身协作状态单源。 */
const assembleCtx = (
  openTurnStartSeq: number | null,
): {
  ctx: Record<string, unknown>
  events: FakeEventBus
  source: CollabStateSource
  diag: string[]
} => {
  const events = new FakeEventBus()
  const ctx: Record<string, unknown> = {
    tools: {
      register: (_definition: unknown) => () => {},
    },
    agents: { turnBoundaryOf: () => ({ openTurnStartSeq }) },
    on: (event: string, listener: (...args: unknown[]) => unknown) =>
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
  ctx: Record<string, unknown>,
  source: CollabStateSource,
  diag: string[],
): ReturnType<typeof registerCollabTools> =>
  registerCollabTools(ctx, undefined, (line) => diag.push(line), source)

/** 取已挂接的 agent/pre-step 监听体。 */
const hookedListener = (
  events: FakeEventBus,
): ((...args: unknown[]) => unknown) | undefined =>
  events.hooked.find((h) => h.event === 'agent/pre-step')?.listener

/** pre-step 监听体的最小入参形态（官方 waterfall 同构）。 */
const runListener = (
  listener: ((...args: unknown[]) => unknown) | undefined,
  session: object,
  next: () => Promise<{ kind: string }>,
): Promise<{ kind: string }> =>
  (
    listener as (
      input: { agent: { session: object }; signal: AbortSignal },
      next: typeof next,
    ) => Promise<{ kind: string }>
  )({ agent: { session }, signal: new AbortController().signal }, next)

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
    const ctxNoBus: Record<string, unknown> = {
      tools: ctx.tools,
      agents: ctx.agents,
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
    const session = new FakeSession()
    const intents: SpecIntentDeps['pending'] = source.pending
    intents.set(session, { active: true, slug: 'spec-a' })
    const decision = await runListener(
      hookedListener(events),
      session,
      async () => ({ kind: 'accept' }),
    )
    expect(decision.kind).toBe('accept')
    expect(session.appended).toEqual([
      {
        type: 'forge/spec',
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
    const session = new FakeSession()
    source.pending.set(session, { active: true, slug: 'spec-a' })
    await runListener(hookedListener(events), session, async () => ({
      kind: 'accept',
    }))
    expect(source.pending.get(session)).toBeUndefined()
    expect(session.appended).toEqual([])
  })
})
