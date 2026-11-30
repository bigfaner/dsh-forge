// 单测 —— plugins/spec/host/collab/projection.ts（协作状态投影：定义与纯折叠）。
// 覆盖：折叠事件序列（终态取最后一条）、完整状态载荷、非本域事件同引用门、
// 畸形载荷防御、定义形状（键/版本/wire 客户端视图 { active, slug }、summary false/状态无阶段字段）、注册缝 await 时序
// （替身 sessionProjections 仅装配于测试侧组合根）。
import { describe, expect, it } from 'vitest'
import {
  FORGE_SPEC_EVENT_TYPE,
  FORGE_SPEC_PROJECTION_KEY,
  FORGE_SPEC_STATE_VERSION,
  applyForgeSpecEvent,
  forgeSpecProjectionDefinition,
  initForgeSpecState,
  registerForgeSpecProjection,
  type ForgeSpecEventSlice,
} from '../../host/collab/projection.js'

/** 本域事件构造（载荷 = 完整变更后状态）。 */
const forgeSpecEvent = (data: unknown): ForgeSpecEventSlice => ({ type: FORGE_SPEC_EVENT_TYPE, data })

describe('纯折叠 applyForgeSpecEvent', () => {
  it('空日志初始状态：未激活、无锚', () => {
    expect(initForgeSpecState()).toEqual({ active: false, slug: null })
  })

  it('进入→落锚→退出：每条载荷为完整变更后状态，终态取最后一条', () => {
    let state = initForgeSpecState()
    state = applyForgeSpecEvent(state, forgeSpecEvent({ active: true, slug: null }))
    expect(state).toEqual({ active: true, slug: null })
    state = applyForgeSpecEvent(state, forgeSpecEvent({ active: true, slug: 'spec-review-and-design' }))
    expect(state).toEqual({ active: true, slug: 'spec-review-and-design' })
    state = applyForgeSpecEvent(state, forgeSpecEvent({ active: false, slug: null }))
    expect(state).toEqual({ active: false, slug: null })
  })

  it('非本域事件返回同引用（Object.is 门——零下游工作）', () => {
    const state = initForgeSpecState()
    const next = applyForgeSpecEvent(state, { type: 'session/renamed', data: { title: 'x' } })
    expect(next).toBe(state)
  })

  it('载荷畸形（缺字段/错型/多字段/非对象）不抛，原样返回同引用', () => {
    const state = initForgeSpecState()
    const malformed: unknown[] = [
      { active: 'yes', slug: null },
      { active: true },
      { active: true, slug: 'x', stage: 'draft' },
      'oops',
      undefined,
    ]
    for (const data of malformed) {
      expect(applyForgeSpecEvent(state, forgeSpecEvent(data))).toBe(state)
    }
  })
})

describe('投影定义 forgeSpecProjectionDefinition', () => {
  it('键 forgeSpec、stateVersion 1；wire 客户端视图 { active, slug }、summary 为 false', () => {
    expect(FORGE_SPEC_PROJECTION_KEY).toBe('forgeSpec')
    expect(forgeSpecProjectionDefinition.key).toBe('forgeSpec')
    expect(FORGE_SPEC_STATE_VERSION).toBe(1)
    expect(forgeSpecProjectionDefinition.stateVersion).toBe(1)
    const wire = forgeSpecProjectionDefinition.wire
    expect(wire).toBeDefined()
    expect(Object.keys(wire!.viewSchema.shape).sort()).toEqual(['active', 'slug'])
    expect(wire!.viewSchema.safeParse({ active: true, slug: 'spec-review-and-design' }).success).toBe(true)
    expect(wire!.viewSchema.safeParse({ active: true, slug: 'x', stage: 'draft' }).success).toBe(false)
    expect(wire!.view(initForgeSpecState())).toEqual({ active: false, slug: null })
    expect(wire!.view({ active: true, slug: 'spec-review-and-design' })).toEqual({ active: true, slug: 'spec-review-and-design' })
    expect(wire!.summary).toBe(false)
  })

  it('状态 schema 接受初始状态；strict 拒绝阶段类多余字段（状态不含阶段字段）', () => {
    expect(forgeSpecProjectionDefinition.stateSchema.safeParse(initForgeSpecState()).success).toBe(true)
    const withStage = { ...initForgeSpecState(), stage: 'draft' }
    expect(forgeSpecProjectionDefinition.stateSchema.safeParse(withStage).success).toBe(false)
    expect(Object.keys(forgeSpecProjectionDefinition.stateSchema.shape).sort()).toEqual(['active', 'slug'])
  })
})

describe('注册缝 registerForgeSpecProjection', () => {
  it('透传定义对象；await 后返回就绪 stateOf 句柄', async () => {
    const captured: unknown[] = []
    const face = {
      register(definition: unknown) {
        captured.push(definition)
        return Promise.resolve({ stateOf: () => initForgeSpecState() })
      },
    }
    const handle = await registerForgeSpecProjection(face)
    expect(captured).toEqual([forgeSpecProjectionDefinition])
    expect(handle.stateOf({})).toEqual({ active: false, slug: null })
  })
})
