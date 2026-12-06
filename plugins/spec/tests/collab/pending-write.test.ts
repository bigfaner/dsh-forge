// 单测 —— 挂起意图写入时点（spec-review-and-design 2.1）：
// 三条判据以等价入口 recordSpecIntent 覆盖（enter_spec 工具文件由 4.1 交付）——
//   1. 无开启回合：立即写入事件，applies = now；
//   2. 有开启回合：不写事件、记挂起意图，applies = next-step；
//   3. pre-step 被接受：挂起意图写入为事件。
// 替身日志（收集 append 调用）与替身回合边界仅在测试组合根注入。
import { describe, expect, it } from 'vitest'
import {
  FORGE_SPEC_EVENT_TYPE,
  PendingSpecIntents,
  createSpecPreStepListener,
  discardPendingSpecIntent,
  flushPendingSpecIntent,
  recordSpecIntent,
  type ForgeSpecEventSink,
  type SpecIntentDeps,
  type SpecApplies,
} from '../../host/collab/pending.js'
import type { ForgeSpecState } from '../../host/collab/projection.js'

/** 替身日志：按序收集事件载荷，事后断言写入时点与内容。 */
class FakeSink implements ForgeSpecEventSink {
  readonly appended: ForgeSpecState[] = []
  append(
    _session: object,
    type: typeof FORGE_SPEC_EVENT_TYPE,
    data: ForgeSpecState,
  ): void {
    expect(type).toBe('forge/spec')
    this.appended.push(data)
  }
}

/** 替身回合边界：openTurnStartSeq 非 null 即「有开启的回合」。 */
const fakeAgents = (openTurnStartSeq: number | null) => ({
  turnBoundaryOf: () => ({ openTurnStartSeq }),
})

/** 测试组合根：替身日志 + 替身回合边界 + 单槽挂起。 */
const assemble = (
  openTurnStartSeq: number | null,
): { deps: SpecIntentDeps; sink: FakeSink } => {
  const sink = new FakeSink()
  return {
    deps: {
      sink,
      agentsOf: () => fakeAgents(openTurnStartSeq),
      pending: new PendingSpecIntents(),
    },
    sink,
  }
}

const enterWithSlug = (slug: string): ForgeSpecState => ({ active: true, slug })

describe('判据一：无开启回合 → 立即写入，applies = now', () => {
  it('无进行中回合时调用，事件立即落日志且 applies 为 now', () => {
    const { deps, sink } = assemble(null)
    const result = recordSpecIntent(deps, {}, enterWithSlug('spec-a'))
    expect(result.applies).toBe<SpecApplies>('now')
    expect(sink.appended).toEqual([{ active: true, slug: 'spec-a' }])
  })

  it('无锚进入：事件载荷 slug 为 null 仍立即写入', () => {
    const { deps, sink } = assemble(null)
    const result = recordSpecIntent(deps, {}, { active: true, slug: null })
    expect(result.applies).toBe('now')
    expect(sink.appended).toEqual([{ active: true, slug: null }])
  })
})

describe('判据二：有开启回合 → 不写事件、记挂起，applies = next-step', () => {
  it('进行中回合时调用，日志零写入且意图入槽，applies 为 next-step', () => {
    const { deps, sink } = assemble(3)
    const session = {}
    const result = recordSpecIntent(deps, session, enterWithSlug('spec-a'))
    expect(result.applies).toBe<SpecApplies>('next-step')
    expect(sink.appended).toEqual([])
    expect(deps.pending.get(session)).toEqual({ active: true, slug: 'spec-a' })
  })

  it('单槽覆盖：后到的意图覆盖先前的', () => {
    const { deps } = assemble(7)
    const session = {}
    recordSpecIntent(deps, session, enterWithSlug('spec-a'))
    recordSpecIntent(deps, session, { active: false, slug: null })
    expect(deps.pending.get(session)).toEqual({ active: false, slug: null })
  })
})

describe('判据三：pre-step 被接受 → 挂起意图写入为事件', () => {
  it('next() 返回接受后，挂起意图落为事件且槽被清空', async () => {
    const { deps, sink } = assemble(3)
    const session = {}
    recordSpecIntent(deps, session, enterWithSlug('spec-a'))
    const listener = createSpecPreStepListener(deps)
    const decision = await listener(
      { agent: { session }, signal: new AbortController().signal },
      async () => ({ kind: 'accept' }),
    )
    expect(decision.kind).toBe('accept')
    expect(sink.appended).toEqual([{ active: true, slug: 'spec-a' }])
    expect(deps.pending.get(session)).toBeUndefined()
  })

  it('next() 返回拒绝：挂起保留、零写入，留给下一个被接受的 pre-step', async () => {
    const { deps, sink } = assemble(3)
    const session = {}
    recordSpecIntent(deps, session, enterWithSlug('spec-a'))
    const listener = createSpecPreStepListener(deps)
    await listener(
      { agent: { session }, signal: new AbortController().signal },
      async () => ({ kind: 'reject' }),
    )
    expect(sink.appended).toEqual([])
    expect(deps.pending.get(session)).toEqual({ active: true, slug: 'spec-a' })
  })

  it('信号已中止：挂起保留、零写入', async () => {
    const { deps, sink } = assemble(3)
    const session = {}
    recordSpecIntent(deps, session, enterWithSlug('spec-a'))
    const controller = new AbortController()
    controller.abort()
    const listener = createSpecPreStepListener(deps)
    await listener(
      { agent: { session }, signal: controller.signal },
      async () => ({ kind: 'accept' }),
    )
    expect(sink.appended).toEqual([])
    expect(deps.pending.get(session)).toEqual({ active: true, slug: 'spec-a' })
  })

  it('无挂起时被接受的 pre-step 为空操作：不写任何事件', async () => {
    const { deps, sink } = assemble(3)
    const listener = createSpecPreStepListener(deps)
    const decision = await listener(
      { agent: { session: {} }, signal: new AbortController().signal },
      async () => ({ kind: 'accept' }),
    )
    expect(decision.kind).toBe('accept')
    expect(sink.appended).toEqual([])
  })

  it('flush 直接调用：目标写入后槽清空；无挂起时零写入', () => {
    const { deps, sink } = assemble(3)
    const session = {}
    flushPendingSpecIntent(deps, session)
    expect(sink.appended).toEqual([])
    recordSpecIntent(deps, session, enterWithSlug('spec-a'))
    flushPendingSpecIntent(deps, session)
    expect(sink.appended).toEqual([{ active: true, slug: 'spec-a' }])
    expect(deps.pending.get(session)).toBeUndefined()
  })
})

describe('flush 落盘前「不重复写」比对（官方 plan 模式 onBoundary 落盘前比对 loggedActive 同径）', () => {
  it('挂起目标与日志现状相同：不追加事件，槽清空', () => {
    const { deps, sink } = assemble(3)
    const session = {}
    recordSpecIntent(deps, session, enterWithSlug('spec-a'))
    const logged: ForgeSpecState[] = [{ active: true, slug: 'spec-a' }]
    const flushDeps: SpecIntentDeps = { ...deps, loggedOf: () => logged[0]! }
    flushPendingSpecIntent(flushDeps, session)
    expect(sink.appended).toEqual([])
    expect(deps.pending.get(session)).toBeUndefined()
  })

  it('挂起目标与日志现状不同（锚切换）：事件照常追加', () => {
    const { deps, sink } = assemble(3)
    const session = {}
    recordSpecIntent(deps, session, enterWithSlug('spec-a'))
    const flushDeps: SpecIntentDeps = {
      ...deps,
      loggedOf: () => ({ active: true, slug: 'spec-old' }),
    }
    flushPendingSpecIntent(flushDeps, session)
    expect(sink.appended).toEqual([{ active: true, slug: 'spec-a' }])
    expect(deps.pending.get(session)).toBeUndefined()
  })

  it('loggedOf 现读抛错（投影未就绪）：无法比对按需追加（fail-soft）', () => {
    const { deps, sink } = assemble(3)
    const session = {}
    recordSpecIntent(deps, session, enterWithSlug('spec-a'))
    const flushDeps: SpecIntentDeps = {
      ...deps,
      loggedOf: () => {
        throw new Error('projection not ready')
      },
    }
    flushPendingSpecIntent(flushDeps, session)
    expect(sink.appended).toEqual([{ active: true, slug: 'spec-a' }])
    expect(deps.pending.get(session)).toBeUndefined()
  })

  it('append 失败不清槽：失败写入留待下一个被接受的 pre-step 重试（官方同序）', () => {
    const { deps } = assemble(3)
    const session = {}
    recordSpecIntent(deps, session, enterWithSlug('spec-a'))
    const flushDeps: SpecIntentDeps = {
      ...deps,
      sink: {
        append: () => {
          throw new Error('log write failed')
        },
      },
    }
    expect(() => flushPendingSpecIntent(flushDeps, session)).toThrow(
      'log write failed',
    )
    expect(deps.pending.get(session)).toEqual({ active: true, slug: 'spec-a' })
  })
})

describe('回合终止丢弃挂起', () => {
  it('discard 清槽：终止后槽内意图不存在，状态以日志为准', () => {
    const { deps, sink } = assemble(3)
    const session = {}
    recordSpecIntent(deps, session, enterWithSlug('spec-a'))
    discardPendingSpecIntent(deps, session)
    expect(deps.pending.get(session)).toBeUndefined()
    flushPendingSpecIntent(deps, session)
    expect(sink.appended).toEqual([])
  })
})
