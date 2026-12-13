// 单测 —— 折叠语义钉住（spec-review-and-design 1.2）：
// 进入事件 → active=true 且 slug 为入参值；退出事件 → active=false；
// 状态只取决于最后一条 forge/spec 事件——按事件序列重放的结果
// 与逐事件写入的结果一致；重复相同载荷幂等。
// 纯函数喂事件序列，零外部依赖、零替身。
import { describe, expect, it } from 'vitest'
import {
  FORGE_SPEC_EVENT_TYPE,
  applyForgeSpecEvent,
  forgeSpecProjectionDefinition,
  initForgeSpecState,
  type ForgeSpecEventSlice,
} from '../../host/collab/projection.js'

/** 本域事件构造（载荷 = 完整变更后状态）。 */
const forgeSpecEvent = (payload: {
  active: boolean
  slug: string | null
}): ForgeSpecEventSlice => ({
  type: FORGE_SPEC_EVENT_TYPE,
  data: payload,
})

/** 事件序列重放：空状态起折叠整个序列（官方 apply 逐事件契约的序列形态）。 */
const replay = (events: ForgeSpecEventSlice[]) =>
  events.reduce(applyForgeSpecEvent, initForgeSpecState())

describe('折叠语义：进入与退出', () => {
  it('进入事件写入后 active=true 且 slug 为入参值', () => {
    const state = applyForgeSpecEvent(
      initForgeSpecState(),
      forgeSpecEvent({ active: true, slug: 'spec-review-and-design' }),
    )
    expect(state).toEqual({
      active: true,
      slug: 'spec-review-and-design',
      stage: null,
    })
  })

  it('无锚进入：slug 为 null 仍 active=true', () => {
    const state = applyForgeSpecEvent(
      initForgeSpecState(),
      forgeSpecEvent({ active: true, slug: null }),
    )
    expect(state).toEqual({ active: true, slug: null, stage: null })
  })

  it('切换锚：后一条进入的 slug 覆盖前一条', () => {
    const state = replay([
      forgeSpecEvent({ active: true, slug: 'spec-a' }),
      forgeSpecEvent({ active: true, slug: 'spec-b' }),
    ])
    expect(state).toEqual({ active: true, slug: 'spec-b', stage: null })
  })

  it('退出事件写入后 active=false（slug 归 null）', () => {
    const state = replay([
      forgeSpecEvent({ active: true, slug: 'spec-a' }),
      forgeSpecEvent({ active: false, slug: null }),
    ])
    expect(state).toEqual({ active: false, slug: null, stage: null })
  })

  it('退出后再进入：状态回到 active=true 与新入参 slug', () => {
    const state = replay([
      forgeSpecEvent({ active: true, slug: 'spec-a' }),
      forgeSpecEvent({ active: false, slug: null }),
      forgeSpecEvent({ active: true, slug: 'spec-c' }),
    ])
    expect(state).toEqual({ active: true, slug: 'spec-c', stage: null })
  })
})

describe('折叠语义：多条事件取尾', () => {
  it('终态只取决于最后一条 forge/spec 事件', () => {
    const state = replay([
      forgeSpecEvent({ active: true, slug: 'spec-a' }),
      forgeSpecEvent({ active: false, slug: null }),
      forgeSpecEvent({ active: true, slug: 'spec-b' }),
      forgeSpecEvent({ active: false, slug: null }),
    ])
    expect(state).toEqual({ active: false, slug: null, stage: null })
  })

  it('中间事件不影响终态：仅尾部不同即终态不同', () => {
    const prefix = [
      forgeSpecEvent({ active: true, slug: 'spec-a' }),
      forgeSpecEvent({ active: false, slug: null }),
    ]
    expect(
      replay([...prefix, forgeSpecEvent({ active: true, slug: 'x' })]),
    ).toEqual({ active: true, slug: 'x', stage: null })
    expect(
      replay([...prefix, forgeSpecEvent({ active: true, slug: 'y' })]),
    ).toEqual({ active: true, slug: 'y', stage: null })
  })
})

describe('折叠语义：幂等与重放一致性', () => {
  it('重复相同载荷：终态不变（幂等）', () => {
    const once = replay([forgeSpecEvent({ active: true, slug: 'spec-a' })])
    const twice = replay([
      forgeSpecEvent({ active: true, slug: 'spec-a' }),
      forgeSpecEvent({ active: true, slug: 'spec-a' }),
    ])
    expect(twice).toEqual(once)
    expect(twice).toEqual({ active: true, slug: 'spec-a', stage: null })
  })

  it('重复退出载荷：终态不变（幂等）', () => {
    const once = replay([forgeSpecEvent({ active: false, slug: null })])
    const thrice = replay([
      forgeSpecEvent({ active: false, slug: null }),
      forgeSpecEvent({ active: false, slug: null }),
      forgeSpecEvent({ active: false, slug: null }),
    ])
    expect(thrice).toEqual(once)
    expect(thrice).toEqual({ active: false, slug: null, stage: null })
  })

  it('按事件序列重放的结果与逐事件写入的结果一致（重放 = 逐事件折叠）', () => {
    const events = [
      forgeSpecEvent({ active: true, slug: null }),
      forgeSpecEvent({ active: true, slug: 'spec-review-and-design' }),
      forgeSpecEvent({ active: true, slug: 'spec-review-and-design' }),
      forgeSpecEvent({ active: false, slug: null }),
      forgeSpecEvent({ active: true, slug: 'spec-b' }),
    ]

    // 逐事件写入：每步接收官方折叠单事件
    let stepwise = initForgeSpecState()
    for (const event of events)
      stepwise = forgeSpecProjectionDefinition.apply(stepwise, event)

    // 序列重放：reduce 同一折叠函数
    expect(replay(events)).toEqual(stepwise)
    expect(stepwise).toEqual({ active: true, slug: 'spec-b', stage: null })
  })

  it('重放对事件批切分不敏感：任意分组逐段折叠结果一致', () => {
    const events = [
      forgeSpecEvent({ active: true, slug: 'spec-a' }),
      forgeSpecEvent({ active: false, slug: null }),
      forgeSpecEvent({ active: true, slug: 'spec-b' }),
    ]
    const whole = replay(events)
    const tail = events[2]
    if (tail === undefined) throw new Error('events[2] missing')
    const chunked = applyForgeSpecEvent(replay(events.slice(0, 2)), tail)
    expect(chunked).toEqual(whole)
    expect(whole).toEqual({ active: true, slug: 'spec-b', stage: null })
  })
})
