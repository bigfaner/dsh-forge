// 单测 —— 挂起意图的保留、覆盖与丢弃（spec-review-and-design 2.2）：
//   1. pre-step 被拒绝或中止但回合继续：挂起不写入，保留到下一个被接受的 pre-step；
//   2. 回合终止：尚未写入的挂起被丢弃，状态以日志为准；
//   3. 同一边界上先后挂起进入与退出：单槽后到覆盖，只有最后一个写入为事件；
//   4. 挂起之后写过交接事件：挂起的进入意图不再生效（spec-stage-handoff §四）。
// 判据中的 enter_spec / exit_spec 调用以 pending 模块导出的等价入口覆盖
// （工具文件由 4.1 与 5.1 交付）；替身日志与替身回合边界仅在测试组合根注入。
import { describe, expect, it } from 'vitest'
import {
  PendingSpecIntents,
  createSpecPreStepListener,
  discardPendingSpecIntent,
  recordSpecIntent,
  type ForgeSpecEventSink,
  type SpecIntentDeps,
} from '../../host/collab/pending.js'
import {
  FORGE_SPEC_EVENT_TYPE,
  type ForgeSpecState,
} from '../../host/collab/projection.js'

import type { Session } from '@deepseek-ai/dsh-session'
import { sessionOf, turnBoundaryFace } from '../support/index.js'

/** 替身日志：按序收集事件载荷，事后断言写入时点与内容。 */
class FakeSink implements ForgeSpecEventSink {
  readonly appended: ForgeSpecState[] = []
  append(
    _session: Session,
    type: typeof FORGE_SPEC_EVENT_TYPE,
    data: ForgeSpecState,
  ): void {
    expect(type).toBe('forge/spec')
    this.appended.push(data)
  }
}

/** 替身回合边界：openTurnStartSeq 非 null 即「有开启的回合」。 */
const fakeAgents = (openTurnStartSeq: number | null) =>
  turnBoundaryFace(openTurnStartSeq)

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
const exitCollab = (): ForgeSpecState => ({ active: false, slug: null })

/** 跑一轮 pre-step：signal 携带中止状态，next 决定被接受与否。 */
const runPreStep = (
  deps: SpecIntentDeps,
  session: Session,
  signal: AbortSignal,
  next: () => Promise<{ kind: string }>,
): Promise<{ kind: string }> =>
  createSpecPreStepListener(deps)({ agent: { session }, signal }, next)

describe('判据一：pre-step 被拒绝或中止但回合继续 → 挂起不写入，保留到下一个被接受的 pre-step', () => {
  it('被拒绝的 pre-step 不写入，随后被接受的 pre-step 补写挂起', async () => {
    const { deps, sink } = assemble(3)
    const session = sessionOf()
    recordSpecIntent(deps, session, enterWithSlug('spec-a'))
    await runPreStep(deps, session, new AbortController().signal, async () => ({
      kind: 'reject',
    }))
    expect(sink.appended).toEqual([])
    expect(deps.pending.get(session)).toEqual(enterWithSlug('spec-a'))
    await runPreStep(deps, session, new AbortController().signal, async () => ({
      kind: 'accept',
    }))
    expect(sink.appended).toEqual([{ ...enterWithSlug('spec-a'), stage: null }])
    expect(deps.pending.get(session)).toBeUndefined()
  })

  it('中止的 pre-step 不写入，回合继续时挂起原样保留', async () => {
    const { deps, sink } = assemble(3)
    const session = sessionOf()
    recordSpecIntent(deps, session, enterWithSlug('spec-a'))
    const controller = new AbortController()
    controller.abort()
    await runPreStep(deps, session, controller.signal, async () => ({
      kind: 'accept',
    }))
    expect(sink.appended).toEqual([])
    expect(deps.pending.get(session)).toEqual(enterWithSlug('spec-a'))
  })
})

describe('判据二：回合终止 → 尚未写入的挂起被丢弃，状态以日志为准', () => {
  it('丢弃后槽清空，后续被接受的 pre-step 零写入', () => {
    const { deps } = assemble(3)
    const session = sessionOf()
    recordSpecIntent(deps, session, enterWithSlug('spec-a'))
    discardPendingSpecIntent(deps, session)
    expect(deps.pending.get(session)).toBeUndefined()
  })

  it('边界已闭合的观察点丢弃残留挂起：pre-step 监听体入口清槽、零写入', async () => {
    const { deps, sink } = assemble(3)
    const session = sessionOf()
    recordSpecIntent(deps, session, enterWithSlug('spec-a'))
    // 回合终止后边界闭合（openTurnStartSeq = null），监听体观察点丢弃残留
    const closedTurn: SpecIntentDeps = {
      sink: deps.sink,
      agentsOf: () => fakeAgents(null),
      pending: deps.pending,
    }
    await createSpecPreStepListener(closedTurn)(
      { agent: { session }, signal: new AbortController().signal },
      async () => ({ kind: 'accept' }),
    )
    expect(deps.pending.get(session)).toBeUndefined()
    expect(sink.appended).toEqual([])
  })
})

describe('判据三：同一边界上先后挂起进入与退出 → 单槽覆盖，只有最后一个写入为事件', () => {
  it('先挂起进入、再挂起退出，被接受的 pre-step 只写退出事件', async () => {
    const { deps, sink } = assemble(3)
    const session = sessionOf()
    recordSpecIntent(deps, session, enterWithSlug('spec-a'))
    recordSpecIntent(deps, session, exitCollab())
    expect(deps.pending.get(session)).toEqual(exitCollab())
    await runPreStep(deps, session, new AbortController().signal, async () => ({
      kind: 'accept',
    }))
    expect(sink.appended).toEqual([{ ...exitCollab(), stage: null }])
  })

  it('先挂起退出、再挂起进入，被接受的 pre-step 只写进入事件', async () => {
    const { deps, sink } = assemble(3)
    const session = sessionOf()
    recordSpecIntent(deps, session, exitCollab())
    recordSpecIntent(deps, session, enterWithSlug('spec-b'))
    await runPreStep(deps, session, new AbortController().signal, async () => ({
      kind: 'accept',
    }))
    expect(sink.appended).toEqual([{ ...enterWithSlug('spec-b'), stage: null }])
  })

  it('拒绝边界之后发生覆盖：拒绝保留的是最新意图，接受时只写它', async () => {
    const { deps, sink } = assemble(3)
    const session = sessionOf()
    recordSpecIntent(deps, session, enterWithSlug('spec-a'))
    await runPreStep(deps, session, new AbortController().signal, async () => ({
      kind: 'reject',
    }))
    recordSpecIntent(deps, session, exitCollab())
    await runPreStep(deps, session, new AbortController().signal, async () => ({
      kind: 'accept',
    }))
    expect(sink.appended).toEqual([{ ...exitCollab(), stage: null }])
  })
})

describe('判据四：挂起之后写过交接事件 → 挂起的进入意图不再生效', () => {
  /** 日志折叠态的可变读面（模拟 task-loop 直写交接事件后投影的变化）。 */
  interface LoggedBox {
    current: ForgeSpecState
  }

  /** 测试组合根：替身日志 + 替身回合边界 + 可变日志折叠态。 */
  const assembleWithLog = (
    openTurnStartSeq: number | null,
  ): { deps: SpecIntentDeps; sink: FakeSink; log: LoggedBox } => {
    const sink = new FakeSink()
    const log: LoggedBox = {
      current: { active: true, slug: 'spec-a', handoffs: ['spec-old'] },
    }
    const deps: SpecIntentDeps = {
      sink,
      agentsOf: () => fakeAgents(openTurnStartSeq),
      pending: new PendingSpecIntents(),
      loggedOf: () => log.current,
    }
    return { deps, sink, log }
  }

  /** 交接事件写入后的日志折叠态：协作置为未激活，交接标记集合多一个 slug。 */
  const handoffWritten = (log: LoggedBox): void => {
    log.current = {
      active: false,
      slug: 'spec-a',
      handoffs: [...(log.current.handoffs ?? []), 'spec-a'],
    }
  }

  it('进入意图挂起后写了交接事件：被接受的 pre-step 丢弃意图，零写入', async () => {
    const { deps, sink, log } = assembleWithLog(3)
    const session = sessionOf()
    recordSpecIntent(deps, session, enterWithSlug('spec-b'))
    handoffWritten(log)
    await runPreStep(deps, session, new AbortController().signal, async () => ({
      kind: 'accept',
    }))
    expect(sink.appended).toEqual([])
    expect(deps.pending.get(session)).toBeUndefined()
  })

  it('交接事件在意图挂起之前：意图照常生效', async () => {
    const { deps, sink, log } = assembleWithLog(3)
    const session = sessionOf()
    handoffWritten(log)
    recordSpecIntent(deps, session, enterWithSlug('spec-b'))
    await runPreStep(deps, session, new AbortController().signal, async () => ({
      kind: 'accept',
    }))
    expect(sink.appended).toEqual([{ ...enterWithSlug('spec-b'), stage: null }])
  })

  it('挂起时读不到日志（无基准）：不做交接失效判定，按需追加', async () => {
    const { deps, sink } = assemble(3)
    const session = sessionOf()
    recordSpecIntent(deps, session, enterWithSlug('spec-b'))
    const withLog: SpecIntentDeps = {
      ...deps,
      loggedOf: () => ({ active: false, slug: null, handoffs: ['spec-a'] }),
    }
    await runPreStep(
      withLog,
      session,
      new AbortController().signal,
      async () => ({ kind: 'accept' }),
    )
    expect(sink.appended).toEqual([{ ...enterWithSlug('spec-b'), stage: null }])
  })
})
