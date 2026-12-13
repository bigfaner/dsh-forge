// 单测 —— 挂起意图写入时点（spec-review-and-design 2.1）：
// 三条判据以等价入口 recordSpecIntent 覆盖（enter_spec 工具文件由 4.1 交付）——
//   1. 无开启回合：立即写入事件，applies = now；
//   2. 有开启回合：不写事件、记挂起意图，applies = next-step；
//   3. pre-step 被接受：挂起意图写入为事件。
// 替身日志（收集 append 调用）与替身回合边界仅在测试组合根注入。
// 落盘现查（spec-stage-in-collab-event）：事件 stage 为写入时点经 stageOf 现查的
// 快照，比对扩为 active/slug/stage 三项（交接失效判定在前）。
import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import {
  PendingSpecIntents,
  createSpecPreStepListener,
  discardPendingSpecIntent,
  flushPendingSpecIntent,
  recordSpecIntent,
  type ForgeSpecEventSink,
  type SpecIntentDeps,
  type SpecApplies,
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

/** 测试组合根：替身日志 + 替身回合边界 + 单槽挂起 + stageOf 替身（缺省恒 null）。 */
const assemble = (
  openTurnStartSeq: number | null,
): { deps: SpecIntentDeps; sink: FakeSink } => {
  const sink = new FakeSink()
  return {
    deps: {
      sink,
      agentsOf: () => fakeAgents(openTurnStartSeq),
      pending: new PendingSpecIntents(),
      stageOf: () => null,
    },
    sink,
  }
}

const enterWithSlug = (slug: string): ForgeSpecState => ({ active: true, slug })

describe('判据一：无开启回合 → 立即写入，applies = now', () => {
  it('无进行中回合时调用，事件立即落日志且 applies 为 now', () => {
    const { deps, sink } = assemble(null)
    const result = recordSpecIntent(deps, sessionOf(), enterWithSlug('spec-a'))
    expect(result.applies).toBe<SpecApplies>('now')
    expect(sink.appended).toEqual([
      { active: true, slug: 'spec-a', stage: null },
    ])
  })

  it('无锚进入：事件载荷 slug 为 null 仍立即写入（无锚 stage 恒 null）', () => {
    const { deps, sink } = assemble(null)
    const result = recordSpecIntent(deps, sessionOf(), {
      active: true,
      slug: null,
    })
    expect(result.applies).toBe('now')
    expect(sink.appended).toEqual([{ active: true, slug: null, stage: null }])
  })
})

describe('判据二：有开启回合 → 不写事件、记挂起，applies = next-step', () => {
  it('进行中回合时调用，日志零写入且意图入槽，applies 为 next-step', () => {
    const { deps, sink } = assemble(3)
    const session = sessionOf()
    const result = recordSpecIntent(deps, session, enterWithSlug('spec-a'))
    expect(result.applies).toBe<SpecApplies>('next-step')
    expect(sink.appended).toEqual([])
    expect(deps.pending.get(session)).toEqual({ active: true, slug: 'spec-a' })
  })

  it('单槽覆盖：后到的意图覆盖先前的（挂起意图只存 { active, slug }）', () => {
    const { deps } = assemble(7)
    const session = sessionOf()
    recordSpecIntent(deps, session, enterWithSlug('spec-a'))
    recordSpecIntent(deps, session, { active: false, slug: null })
    expect(deps.pending.get(session)).toEqual({ active: false, slug: null })
  })
})

describe('判据三：pre-step 被接受 → 挂起意图写入为事件', () => {
  it('next() 返回接受后，挂起意图落为事件且槽被清空', async () => {
    const { deps, sink } = assemble(3)
    const session = sessionOf()
    recordSpecIntent(deps, session, enterWithSlug('spec-a'))
    const listener = createSpecPreStepListener(deps)
    const decision = await listener(
      { agent: { session }, signal: new AbortController().signal },
      async () => ({ kind: 'accept' }),
    )
    expect(decision.kind).toBe('accept')
    expect(sink.appended).toEqual([
      { active: true, slug: 'spec-a', stage: null },
    ])
    expect(deps.pending.get(session)).toBeUndefined()
  })

  it('next() 返回拒绝：挂起保留、零写入，留给下一个被接受的 pre-step', async () => {
    const { deps, sink } = assemble(3)
    const session = sessionOf()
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
    const session = sessionOf()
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
      { agent: { session: sessionOf() }, signal: new AbortController().signal },
      async () => ({ kind: 'accept' }),
    )
    expect(decision.kind).toBe('accept')
    expect(sink.appended).toEqual([])
  })

  it('flush 直接调用：目标写入后槽清空；无挂起时零写入', () => {
    const { deps, sink } = assemble(3)
    const session = sessionOf()
    flushPendingSpecIntent(deps, session)
    expect(sink.appended).toEqual([])
    recordSpecIntent(deps, session, enterWithSlug('spec-a'))
    flushPendingSpecIntent(deps, session)
    expect(sink.appended).toEqual([
      { active: true, slug: 'spec-a', stage: null },
    ])
    expect(deps.pending.get(session)).toBeUndefined()
  })
})

describe('flush 落盘前「不重复写」比对（官方 plan 模式 onBoundary 落盘前比对 loggedActive 同径）', () => {
  it('挂起目标与日志现状相同：不追加事件，槽清空', () => {
    const { deps, sink } = assemble(3)
    const session = sessionOf()
    recordSpecIntent(deps, session, enterWithSlug('spec-a'))
    const logged: ForgeSpecState[] = [{ active: true, slug: 'spec-a' }]
    const flushDeps: SpecIntentDeps = { ...deps, loggedOf: () => logged[0]! }
    flushPendingSpecIntent(flushDeps, session)
    expect(sink.appended).toEqual([])
    expect(deps.pending.get(session)).toBeUndefined()
  })

  it('挂起目标与日志现状不同（锚切换）：事件照常追加', () => {
    const { deps, sink } = assemble(3)
    const session = sessionOf()
    recordSpecIntent(deps, session, enterWithSlug('spec-a'))
    const flushDeps: SpecIntentDeps = {
      ...deps,
      loggedOf: () => ({ active: true, slug: 'spec-old' }),
    }
    flushPendingSpecIntent(flushDeps, session)
    expect(sink.appended).toEqual([
      { active: true, slug: 'spec-a', stage: null },
    ])
    expect(deps.pending.get(session)).toBeUndefined()
  })

  it('loggedOf 现读抛错（投影未就绪）：无法比对按需追加（fail-soft）', () => {
    const { deps, sink } = assemble(3)
    const session = sessionOf()
    recordSpecIntent(deps, session, enterWithSlug('spec-a'))
    const flushDeps: SpecIntentDeps = {
      ...deps,
      loggedOf: () => {
        throw new Error('projection not ready')
      },
    }
    flushPendingSpecIntent(flushDeps, session)
    expect(sink.appended).toEqual([
      { active: true, slug: 'spec-a', stage: null },
    ])
    expect(deps.pending.get(session)).toBeUndefined()
  })

  it('append 失败不清槽：失败写入留待下一个被接受的 pre-step 重试（官方同序）', () => {
    const { deps } = assemble(3)
    const session = sessionOf()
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

describe('落盘现查阶段（spec-stage-in-collab-event：stage 为落盘时点现查快照）', () => {
  /** 可变 stageOf 供现查替身换返回值。 */
  const assembleWithMutableStage = (
    openTurnStartSeq: number | null,
  ): {
    deps: SpecIntentDeps
    sink: FakeSink
    setStage: (stage: string | null) => void
  } => {
    const base = assemble(openTurnStartSeq)
    let stage: string | null = null
    const deps: SpecIntentDeps = { ...base.deps, stageOf: () => stage }
    return { deps, sink: base.sink, setStage: (s) => (stage = s) }
  }

  it('现查快照：挂起后改阶段再 flush，事件 stage 为 flush 时值（非挂起时值）', () => {
    const { deps, sink, setStage } = assembleWithMutableStage(3)
    const session = sessionOf()
    setStage('草稿')
    recordSpecIntent(deps, session, enterWithSlug('spec-a'))
    // flush 时点阶段已流转，日志仍是旧阶段——stage 不同即写，事件带现查值
    setStage('待评审')
    const flushDeps: SpecIntentDeps = {
      ...deps,
      loggedOf: () => ({ active: true, slug: 'spec-a', stage: '草稿' }),
    }
    flushPendingSpecIntent(flushDeps, session)
    expect(sink.appended).toEqual([
      { active: true, slug: 'spec-a', stage: '待评审' },
    ])
    expect(deps.pending.get(session)).toBeUndefined()
  })

  it('缝缺席：stageOf 未注入 → 事件 stage 为 null，比对按 null 进行', () => {
    const { deps, sink } = assemble(3)
    const session = sessionOf()
    // 缝缺席 + 日志为旧阶段 → stage 比对不等，照写（stage: null）
    recordSpecIntent(deps, session, enterWithSlug('spec-a'))
    const flushDeps: SpecIntentDeps = {
      sink: deps.sink,
      agentsOf: deps.agentsOf,
      pending: deps.pending,
      loggedOf: () => ({ active: true, slug: 'spec-a', stage: '草稿' }),
    }
    flushPendingSpecIntent(flushDeps, session)
    expect(sink.appended).toEqual([
      { active: true, slug: 'spec-a', stage: null },
    ])
    // 缝缺席 + 日志 stage 同为 null → 三项全同，不写
    const sessionB = sessionOf()
    recordSpecIntent(deps, sessionB, enterWithSlug('spec-a'))
    const flushDepsB: SpecIntentDeps = {
      sink: deps.sink,
      agentsOf: deps.agentsOf,
      pending: deps.pending,
      loggedOf: () => ({ active: true, slug: 'spec-a', stage: null }),
    }
    flushPendingSpecIntent(flushDepsB, sessionB)
    expect(sink.appended).toHaveLength(1)
    expect(deps.pending.get(sessionB)).toBeUndefined()
  })

  it('查不到：stageOf 返回 null → 事件 stage 为 null（slug 非空时合法），不拒写', () => {
    const { deps, sink } = assemble(3)
    const session = sessionOf()
    const noRow: SpecIntentDeps = {
      ...deps,
      stageOf: () => null,
      loggedOf: () => ({ active: true, slug: 'spec-a', stage: '草稿' }),
    }
    recordSpecIntent(noRow, session, enterWithSlug('spec-a'))
    flushPendingSpecIntent(noRow, session)
    expect(sink.appended).toEqual([
      { active: true, slug: 'spec-a', stage: null },
    ])
    expect(deps.pending.get(session)).toBeUndefined()
  })

  it('三项全同反例：active/slug/stage 皆同 → 零写入、槽清空', () => {
    const { deps, sink } = assembleWithMutableStage(3)
    const session = sessionOf()
    deps.pending.set(session, { active: true, slug: 'spec-a' })
    const same: SpecIntentDeps = {
      ...deps,
      stageOf: () => '待评审',
      loggedOf: () => ({ active: true, slug: 'spec-a', stage: '待评审' }),
    }
    flushPendingSpecIntent(same, session)
    expect(sink.appended).toEqual([])
    expect(deps.pending.get(session)).toBeUndefined()
  })

  it('正例三分：active 异 / slug 异 / 仅 stage 异，各自写入一次', () => {
    const stageOf = () => '待评审'
    const run = (logged: ForgeSpecState): ForgeSpecState => {
      const sink = new FakeSink()
      const session = sessionOf()
      const one: SpecIntentDeps = {
        sink,
        agentsOf: () => fakeAgents(3),
        pending: new PendingSpecIntents(),
        stageOf,
        loggedOf: () => logged,
      }
      recordSpecIntent(one, session, enterWithSlug('spec-a'))
      flushPendingSpecIntent(one, session)
      expect(sink.appended).toHaveLength(1)
      return sink.appended[0]!
    }
    // active 异：协作↔非协作
    expect(run({ active: false, slug: 'spec-a', stage: '待评审' })).toEqual({
      active: true,
      slug: 'spec-a',
      stage: '待评审',
    })
    // slug 异：锚切换
    expect(run({ active: true, slug: 'spec-old', stage: '待评审' })).toEqual({
      active: true,
      slug: 'spec-a',
      stage: '待评审',
    })
    // 仅 stage 异：锚不变、阶段流转（本 spec 要修的场景）
    expect(run({ active: true, slug: 'spec-a', stage: '草稿' })).toEqual({
      active: true,
      slug: 'spec-a',
      stage: '待评审',
    })
  })

  it('交接失效顺序回归：三项全同但挂起后写过交接事件 → 丢弃不写（判定在前）', () => {
    const sink = new FakeSink()
    let log: ForgeSpecState = {
      active: true,
      slug: 'spec-a',
      stage: '待评审',
      handoffs: ['spec-old'],
    }
    const deps: SpecIntentDeps = {
      sink,
      agentsOf: () => fakeAgents(3),
      pending: new PendingSpecIntents(),
      stageOf: () => '待评审',
      loggedOf: () => log,
    }
    const session = sessionOf()
    recordSpecIntent(deps, session, enterWithSlug('spec-a'))
    // 交接事件写入：交接标记集合离开基准（active/slug/stage 三项仍全同）
    log = { ...log, handoffs: [...log.handoffs!, 'spec-a'] }
    flushPendingSpecIntent(deps, session)
    expect(sink.appended).toEqual([])
    expect(deps.pending.get(session)).toBeUndefined()
  })

  it('复合例：交接失效与 stage 异同时成立 → 仍丢弃不写（交接失效判定优先）', () => {
    const sink = new FakeSink()
    let log: ForgeSpecState = {
      active: true,
      slug: 'spec-a',
      stage: '待评审',
      handoffs: ['spec-old'],
    }
    const deps: SpecIntentDeps = {
      sink,
      agentsOf: () => fakeAgents(3),
      pending: new PendingSpecIntents(),
      stageOf: () => '草稿',
      loggedOf: () => log,
    }
    const session = sessionOf()
    recordSpecIntent(deps, session, enterWithSlug('spec-a'))
    log = { ...log, handoffs: [...log.handoffs!, 'spec-a'] }
    flushPendingSpecIntent(deps, session)
    expect(sink.appended).toEqual([])
    expect(deps.pending.get(session)).toBeUndefined()
  })

  it('now 路径：无开启回合立即写入，事件 stage 为调用时点现查值', () => {
    const { deps, sink, setStage } = assembleWithMutableStage(null)
    setStage('草稿')
    recordSpecIntent(deps, sessionOf(), enterWithSlug('spec-a'))
    expect(sink.appended).toEqual([
      { active: true, slug: 'spec-a', stage: '草稿' },
    ])
    setStage('待评审')
    recordSpecIntent(deps, sessionOf(), enterWithSlug('spec-a'))
    expect(sink.appended[1]).toEqual({
      active: true,
      slug: 'spec-a',
      stage: '待评审',
    })
  })
})

describe('结构 pin：六个写入点接入阶段查询缝（exit-write-unique.test.ts 同型——读源码断言）', () => {
  /** 五个写入点经 recordSpecIntent / recordSpecExit 唯一写入入口间接接入；
   *  装配点 host/index.ts 直接引用 stageOf 缝（spec-stage-in-collab-event）。 */
  const here = dirname(fileURLToPath(import.meta.url))
  const seamSources = [
    'host/tools/enter-spec.ts',
    'host/tools/exit-spec.ts',
    'host/tools/transition-spec.ts',
    'host/tools/goal-tools.ts',
    'host/index.ts',
    'host/commands/forge-spec.ts',
  ]
  const readSource = (rel: string): string =>
    readFileSync(join(here, '../..', rel), 'utf8')

  it('六文件各含缝引用：直接引用 stageOf 缝，或经唯一写入入口间接接入', () => {
    for (const rel of seamSources) {
      expect(readSource(rel), `${rel} 未接入阶段查询缝`).toMatch(
        /stageOf|SpecStageLookup|recordSpecIntent|recordSpecExit/,
      )
    }
  })

  it('装配点 host/index.ts 直接引用 stageOf 缝（写入事件与比对共用同一构建）', () => {
    expect(readSource('host/index.ts')).toMatch(/stageOf/)
  })
})

describe('回合终止丢弃挂起', () => {
  it('discard 清槽：终止后槽内意图不存在，状态以日志为准', () => {
    const { deps, sink } = assemble(3)
    const session = sessionOf()
    recordSpecIntent(deps, session, enterWithSlug('spec-a'))
    discardPendingSpecIntent(deps, session)
    expect(deps.pending.get(session)).toBeUndefined()
    flushPendingSpecIntent(deps, session)
    expect(sink.appended).toEqual([])
  })
})
