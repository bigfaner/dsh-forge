// 单测 —— plugins/spec/host/collab/projection.ts（协作状态投影：定义与纯折叠）。
// 覆盖：按事件类型分支折叠（forge/spec 只覆盖 active/slug、交接事件并入集合并置未激活）、
// 无交接事件日志逐字段不变、slug 去重、非本域事件同引用门、畸形载荷防御、
// 定义形状（键/版本 3/状态与视图 schema 分开/视图 { active, slug, stage } 不含集合）、
// 无锚 stage 约束（slug null ⇒ stage null）、旧日志缺 stage 重放不丢锚、
// 注册缝 await 时序（替身 sessionProjections 仅装配于测试侧组合根）。
import { describe, expect, it } from 'vitest'
import { SPEC_HANDOFF_EVENT_TYPE } from '@dsh-forge/lib-api/dto/forge'
import {
  FORGE_SPEC_EVENT_TYPE,
  FORGE_SPEC_PROJECTION_KEY,
  FORGE_SPEC_STATE_VERSION,
  applyForgeSpecEvent,
  createForgeSpecProjectionDefinition,
  forgeSpecProjectionDefinition,
  initForgeSpecState,
  registerForgeSpecProjection,
  registerSpecEventVocabulary,
  SPEC_STAGE_LABELS,
  type ForgeSpecEventSlice,
  type ForgeSpecProjectionDefinition,
  type ForgeSpecState,
  type SessionProjectionsFace,
} from '../../host/collab/projection.js'

/** forge/spec 事件构造（载荷 = 完整变更后状态）。 */
const forgeSpecEvent = (
  data: ForgeSpecEventSlice['data'],
): ForgeSpecEventSlice => ({
  type: FORGE_SPEC_EVENT_TYPE,
  data,
})

/** 交接事件构造（载荷 { slug }——task-loop 写入）。 */
const handoffEvent = (
  data: ForgeSpecEventSlice['data'],
): ForgeSpecEventSlice => ({
  type: SPEC_HANDOFF_EVENT_TYPE,
  data,
})

const enter = (slug: string | null = null): ForgeSpecEventSlice =>
  forgeSpecEvent({ active: true, slug })
const exit = forgeSpecEvent({ active: false, slug: null })

describe('纯折叠 applyForgeSpecEvent', () => {
  it('空日志初始状态：未激活、无锚、无交接标记键', () => {
    expect(initForgeSpecState()).toEqual({
      active: false,
      slug: null,
      stage: null,
    })
    expect(Object.keys(initForgeSpecState())).toEqual([
      'active',
      'slug',
      'stage',
    ])
  })

  it('进入→落锚→退出：每条载荷为完整变更后状态，终态取最后一条', () => {
    let state = initForgeSpecState()
    state = applyForgeSpecEvent(
      state,
      forgeSpecEvent({ active: true, slug: null }),
    )
    expect(state).toEqual({ active: true, slug: null, stage: null })
    state = applyForgeSpecEvent(
      state,
      forgeSpecEvent({ active: true, slug: 'spec-review-and-design' }),
    )
    expect(state).toEqual({
      active: true,
      slug: 'spec-review-and-design',
      stage: null,
    })
    state = applyForgeSpecEvent(
      state,
      forgeSpecEvent({ active: false, slug: null }),
    )
    expect(state).toEqual({ active: false, slug: null, stage: null })
  })

  it('锚相同而阶段不同：状态对象引用变化（Object.is 门命中 → 投影视图重算），锚与交接集合不丢', () => {
    const anchored = applyForgeSpecEvent(
      applyForgeSpecEvent(initForgeSpecState(), enter('spec-a')),
      handoffEvent({ slug: 'spec-b' }),
    )
    const restaged = applyForgeSpecEvent(
      anchored,
      forgeSpecEvent({ active: true, slug: 'spec-a', stage: '待评审' }),
    )
    expect(Object.is(restaged, anchored)).toBe(false)
    expect(restaged).toEqual({
      active: true,
      slug: 'spec-a',
      stage: '待评审',
      handoffs: ['spec-b'],
    })
    // 阶段快照相同（三项全同的载荷）：仍重建对象——同态去重在写入侧（pending flush），折叠不比对
    const same = applyForgeSpecEvent(
      restaged,
      forgeSpecEvent({ active: true, slug: 'spec-a', stage: '待评审' }),
    )
    expect(Object.is(same, restaged)).toBe(false)
  })

  it('非本域事件返回同引用（Object.is 门——零下游工作）', () => {
    const state = initForgeSpecState()
    const next = applyForgeSpecEvent(state, {
      type: 'session/renamed',
      data: undefined,
    })
    expect(next).toBe(state)
  })

  it('载荷畸形（缺字段/错型/多字段/非对象）不抛，原样返回同引用', () => {
    const state = initForgeSpecState()
    const malformedJson: readonly string[] = [
      '{"active":"yes","slug":null}',
      '{"active":true}',
      '{"active":true,"slug":null,"stage":"草稿"}',
      '"oops"',
    ]
    const malformed: ForgeSpecEventSlice['data'][] = [
      ...malformedJson.map(
        (raw) => JSON.parse(raw) as ForgeSpecEventSlice['data'],
      ),
      undefined,
    ]
    const entered = applyForgeSpecEvent(state, enter('spec-a'))
    for (const data of malformed) {
      expect(applyForgeSpecEvent(state, forgeSpecEvent(data))).toBe(state)
      expect(applyForgeSpecEvent(entered, handoffEvent(data))).toBe(entered)
    }
  })
})

describe('不含交接事件的日志：折叠结果与加集合之前逐字段相同', () => {
  it('任意 forge/spec 事件序列：状态只有 active、slug、stage 三个键（旧日志缺 stage 落 null）', () => {
    const sequences: ForgeSpecEventSlice[][] = [
      [enter('spec-a'), exit, enter('spec-b')],
      [
        enter(),
        enter('spec-a'),
        forgeSpecEvent({ active: true, slug: 'spec-a' }),
        exit,
        exit,
      ],
    ]
    for (const events of sequences) {
      const state = events.reduce(applyForgeSpecEvent, initForgeSpecState())
      expect(state).toEqual({
        active: state.active,
        slug: state.slug,
        stage: null,
      })
      expect(Object.keys(state).sort()).toEqual(['active', 'slug', 'stage'])
    }
  })
})

describe('无锚 stage 约束（schema refinement 单向）', () => {
  it('无锚时 stage 为 null 通过；slug 为 null 而 stage 非 null 被拒收；slug 非空而 stage 为 null 合法（查不到）', () => {
    const schema = forgeSpecProjectionDefinition.stateSchema
    expect(
      schema.safeParse({ active: true, slug: null, stage: null }).success,
    ).toBe(true)
    expect(
      schema.safeParse({ active: true, slug: null, stage: '草稿' }).success,
    ).toBe(false)
    expect(
      schema.safeParse({ active: true, slug: 'spec-a', stage: null }).success,
    ).toBe(true)
    // 旧日志形态：stage 字段整键缺席（可缺省）
    expect(schema.safeParse({ active: true, slug: 'spec-a' }).success).toBe(
      true,
    )
  })

  it('折叠路径同样拒收：无锚而 stage 非 null 的载荷按畸形防御，状态同引用', () => {
    const state = initForgeSpecState()
    expect(
      applyForgeSpecEvent(
        state,
        forgeSpecEvent({ active: true, slug: null, stage: '草稿' }),
      ),
    ).toBe(state)
  })

  it('新写入方载荷 { active, slug, stage } 折叠后 stage 保留', () => {
    const state = applyForgeSpecEvent(
      initForgeSpecState(),
      forgeSpecEvent({ active: true, slug: 'spec-a', stage: '待评审' }),
    )
    expect(state).toEqual({
      active: true,
      slug: 'spec-a',
      stage: '待评审',
    })
  })
})

describe('旧日志全量重放（事件不含 stage）', () => {
  /** 旧写入方真实形状：forge/spec 载荷只写 { active, slug }。 */
  const legacyEnter = (slug: string | null): ForgeSpecEventSlice =>
    forgeSpecEvent({ active: true, slug })
  const legacyExit: ForgeSpecEventSlice = forgeSpecEvent({
    active: false,
    slug: null,
  })

  it('enter→锚定→handoff→exit→重进 全链重放：锚与交接标记不丢，collab 态 stage 落 null', () => {
    const events: ForgeSpecEventSlice[] = [
      legacyEnter(null),
      legacyEnter('spec-a'),
      handoffEvent({ slug: 'spec-a' }),
      legacyExit,
      legacyEnter('spec-b'),
      handoffEvent({ slug: 'spec-b' }),
      handoffEvent({ slug: 'spec-b' }),
    ]
    let state = initForgeSpecState()
    for (const event of events) state = applyForgeSpecEvent(state, event)
    expect(state.active).toBe(false)
    expect(state.slug).toBe('spec-b')
    expect(state.stage).toBeNull()
    expect(state.handoffs).toEqual(['spec-a', 'spec-b'])
    // 非本域事件同引用门不回退
    const idle = applyForgeSpecEvent(state, {
      type: 'session/renamed',
      data: undefined,
    })
    expect(idle).toBe(state)
  })

  it('缺 stage 的旧事件不拒收不抛：折叠态 stage 落 null', () => {
    const state = applyForgeSpecEvent(
      initForgeSpecState(),
      legacyEnter('spec-a'),
    )
    expect(state).toEqual({
      active: true,
      slug: 'spec-a',
      stage: null,
    })
  })
})

describe('交接事件折叠', () => {
  it('协作中遇交接：slug 并入交接标记集合，active 置 false，stage 原样保留', () => {
    const state = applyForgeSpecEvent(
      applyForgeSpecEvent(initForgeSpecState(), enter('spec-a')),
      handoffEvent({ slug: 'spec-a' }),
    )
    expect(state).toEqual({
      active: false,
      slug: 'spec-a',
      stage: null,
      handoffs: ['spec-a'],
    })
  })

  it('含 stage 快照的状态遇交接：折叠保留原 stage（不丢键不置 null）', () => {
    const anchored = applyForgeSpecEvent(
      initForgeSpecState(),
      forgeSpecEvent({ active: true, slug: 'spec-a', stage: '待评审' }),
    )
    expect(anchored.stage).toBe('待评审')
    const handed = applyForgeSpecEvent(
      anchored,
      handoffEvent({ slug: 'spec-a' }),
    )
    expect(handed).toEqual({
      active: false,
      slug: 'spec-a',
      stage: '待评审',
      handoffs: ['spec-a'],
    })
  })

  it('非协作会话遇交接：同样并入集合（写入方不以协作状态为门）', () => {
    const state = applyForgeSpecEvent(
      initForgeSpecState(),
      handoffEvent({ slug: 'spec-a' }),
    )
    expect(state).toEqual({
      active: false,
      slug: null,
      stage: null,
      handoffs: ['spec-a'],
    })
  })

  it('交接后遇 forge/spec 事件：只覆盖 active 与 slug，交接标记集合不变', () => {
    const handed = applyForgeSpecEvent(
      applyForgeSpecEvent(initForgeSpecState(), enter('spec-a')),
      handoffEvent({ slug: 'spec-a' }),
    )
    const reentered = applyForgeSpecEvent(handed, enter('spec-b'))
    expect(reentered).toEqual({
      active: true,
      slug: 'spec-b',
      stage: null,
      handoffs: ['spec-a'],
    })
    const exited = applyForgeSpecEvent(reentered, exit)
    expect(exited).toEqual({
      active: false,
      slug: null,
      stage: null,
      handoffs: ['spec-a'],
    })
  })

  it('交接标记按 slug 去重：不同 slug 依写入序追加，同一 slug 重复只记一次', () => {
    let state = initForgeSpecState()
    state = applyForgeSpecEvent(state, handoffEvent({ slug: 'spec-b' }))
    state = applyForgeSpecEvent(state, handoffEvent({ slug: 'spec-a' }))
    state = applyForgeSpecEvent(state, enter('spec-c'))
    state = applyForgeSpecEvent(state, handoffEvent({ slug: 'spec-b' }))
    expect(state.handoffs).toEqual(['spec-b', 'spec-a'])
    expect(state.active).toBe(false)
  })

  it('重复交接同一 slug 且已未激活：状态返回同引用（无变化不触发重发）', () => {
    const once = applyForgeSpecEvent(
      initForgeSpecState(),
      handoffEvent({ slug: 'spec-a' }),
    )
    expect(applyForgeSpecEvent(once, handoffEvent({ slug: 'spec-a' }))).toBe(
      once,
    )
  })
})

describe('投影定义', () => {
  it('键 forgeSpec、stateVersion 3、summary 为 false', () => {
    expect(FORGE_SPEC_PROJECTION_KEY).toBe('forgeSpec')
    expect(FORGE_SPEC_STATE_VERSION).toBe(3)
    expect(forgeSpecProjectionDefinition.key).toBe('forgeSpec')
    expect(forgeSpecProjectionDefinition.stateVersion).toBe(3)
    expect(forgeSpecProjectionDefinition.wire?.summary).toBe(false)
  })

  it('状态 schema 接受初始态与带集合态；strict 拒绝未知字段', () => {
    const schema = forgeSpecProjectionDefinition.stateSchema
    expect(schema.safeParse(initForgeSpecState()).success).toBe(true)
    expect(
      schema.safeParse({ active: false, slug: null, handoffs: ['spec-a'] })
        .success,
    ).toBe(true)
    expect(
      schema.safeParse({ ...initForgeSpecState(), foo: 'bar' }).success,
    ).toBe(false)
    expect(Object.keys(schema.shape).sort()).toEqual([
      'active',
      'handoffs',
      'slug',
      'stage',
    ])
  })

  it('客户端视图 schema 与状态 schema 分开：{ active, slug, stage }，拒绝交接标记集合', () => {
    const viewSchema = forgeSpecProjectionDefinition.wire?.viewSchema
    expect(Object.keys(viewSchema!.shape).sort()).toEqual([
      'active',
      'slug',
      'stage',
    ])
    expect(
      viewSchema!.safeParse({ active: true, slug: 'spec-a', stage: '已批准' })
        .success,
    ).toBe(true)
    expect(
      viewSchema!.safeParse({
        active: true,
        slug: 'spec-a',
        stage: '已批准',
        handoffs: ['spec-a'],
      }).success,
    ).toBe(false)
  })

  it('视图：stage 取自阶段查询缝按 slug 现查；无锚 / 查不到 / 缝缺席为 null；集合不下发', () => {
    const stages: Record<string, string> = { 'spec-a': '已批准' }
    const seen: string[] = []
    const { wire } = createForgeSpecProjectionDefinition((slug) => {
      seen.push(slug)
      return stages[slug] ?? null
    })
    const anchored: ForgeSpecState = {
      active: true,
      slug: 'spec-a',
      handoffs: ['spec-a'],
    }
    expect(wire.view(anchored)).toEqual({
      active: true,
      slug: 'spec-a',
      stage: '已批准',
    })
    expect(Object.keys(wire.view(anchored))).not.toContain('handoffs')
    expect(wire.view({ ...anchored, slug: 'spec-missing' })).toEqual({
      active: true,
      slug: 'spec-missing',
      stage: null,
    })
    expect(wire.view(initForgeSpecState())).toEqual({
      active: false,
      slug: null,
      stage: null,
    })
    expect(seen).toEqual(['spec-a', 'spec-a', 'spec-missing'])
    expect(forgeSpecProjectionDefinition.wire?.view(anchored)).toEqual({
      active: true,
      slug: 'spec-a',
      stage: null,
    })
  })
})

describe('视图 stage 现查：stage 快照只作重算触发器，不作 Chip 数据源', () => {
  it('同一 state、stageOf 可变：改返回值后重算，view.stage 随之变化；事件快照 stage 不进数据源', () => {
    let current: string | null = '草稿'
    const stageOf = (slug: string): string | null =>
      slug === 'spec-a' ? current : null
    const { wire } = createForgeSpecProjectionDefinition(stageOf)
    // 同一 state 对象：事件快照写成一个不同的值，view 仍等于 stageOf 现查值
    const state: ForgeSpecState = {
      active: true,
      slug: 'spec-a',
      stage: '已废弃',
    }
    expect(wire.view(state)).toEqual({
      active: true,
      slug: 'spec-a',
      stage: '草稿',
    })
    current = '待评审'
    expect(wire.view(state)).toEqual({
      active: true,
      slug: 'spec-a',
      stage: '待评审',
    })
  })
})

describe('注册缝 registerForgeSpecProjection', () => {
  it('透传定义对象；await 后返回就绪 stateOf 句柄', async () => {
    const captured: ForgeSpecProjectionDefinition[] = []
    const face: SessionProjectionsFace = {
      register(definition: ForgeSpecProjectionDefinition) {
        captured.push(definition)
        return Promise.resolve({ stateOf: () => initForgeSpecState() })
      },
    }
    const handle = await registerForgeSpecProjection(face)
    expect(captured).toHaveLength(1)
    const definition = captured[0]!
    expect(definition.key).toBe(FORGE_SPEC_PROJECTION_KEY)
    expect(definition.stateVersion).toBe(FORGE_SPEC_STATE_VERSION)
    expect(definition.apply).toBe(applyForgeSpecEvent)
    expect(handle.stateOf(undefined)).toEqual({
      active: false,
      slug: null,
      stage: null,
    })
  })

  it('阶段查询缝随注册进入视图闭包', async () => {
    let registered:
      | ReturnType<typeof createForgeSpecProjectionDefinition>
      | undefined
    const face: SessionProjectionsFace = {
      register(definition: ForgeSpecProjectionDefinition) {
        registered = definition
        return Promise.resolve({ stateOf: () => initForgeSpecState() })
      },
    }
    await registerForgeSpecProjection(face, (slug) => `${slug} 阶段`)
    expect(registered?.wire.view({ active: true, slug: 'spec-a' })).toEqual({
      active: true,
      slug: 'spec-a',
      stage: 'spec-a 阶段',
    })
  })
})

describe('读侧词汇注册 registerSpecEventVocabulary', () => {
  it('forge/spec 与 forge/spec-handoff 登入官方 KNOWN_SESSION_EVENT_TYPES（先撤出模拟未注册进程；幂等）', async () => {
    const { KNOWN_SESSION_EVENT_TYPES } = await import(
      '@deepseek-ai/dsh-session'
    )
    for (const type of [FORGE_SPEC_EVENT_TYPE, SPEC_HANDOFF_EVENT_TYPE])
      (KNOWN_SESSION_EVENT_TYPES as Set<string>).delete(type)
    expect(KNOWN_SESSION_EVENT_TYPES.has(FORGE_SPEC_EVENT_TYPE)).toBe(false)
    registerSpecEventVocabulary()
    registerSpecEventVocabulary()
    expect(KNOWN_SESSION_EVENT_TYPES.has(FORGE_SPEC_EVENT_TYPE)).toBe(true)
    expect(KNOWN_SESSION_EVENT_TYPES.has(SPEC_HANDOFF_EVENT_TYPE)).toBe(true)
  })
})

describe('阶段名表 SPEC_STAGE_LABELS', () => {
  it('SpecStatus 七态逐一有中文阶段名，与 prompt-sections 阶段标题一致', () => {
    expect(SPEC_STAGE_LABELS).toEqual({
      draft: '草稿',
      awaiting_approval: '待评审',
      approved: '已批准',
      in_progress: '实现中',
      awaiting_acceptance: '待验收',
      completed: '已完成',
      discarded: '已废弃',
    })
  })
})
