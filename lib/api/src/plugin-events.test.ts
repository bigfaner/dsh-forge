// 插件间事件契约 forge/spec-tiers-query（design §2 + 测试策略「lib/api/src/plugin-events.test.ts」）：
// 正常应答、三降级（无监听方 / 抛错 / 劣形）、现发不缓存、异步 serial 面——
// cordis emit 返回 void，取应答走 serial 异步；发射面须兼容 Promise 应答与 Promise reject）。
import { describe, expect, it, vi } from 'vitest'
import {
  FORGE_LOOP_STARTED,
  FORGE_RETRO_DONE,
  FORGE_SPEC_ANCHOR_QUERY,
  FORGE_SPEC_LIST_QUERY,
  FORGE_SPEC_TRANSITIONED,
  FORGE_TASK_SETTLED,
  FORGE_TASK_SETTLEMENTS_QUERY,
  FORGE_TASK_CARDS_QUERY,
  SPEC_TIERS_QUERY_EVENT,
  emitForgeLoopStarted,
  emitForgeRetroDone,
  emitForgeSpecTransitioned,
  emitForgeTaskSettled,
  emitSpecTiersQuery,
  onForgeLoopStarted,
  onForgeRetroDone,
  onForgeSpecTransitioned,
  onForgeTaskCardsQuery,
  onForgeTaskSettled,
  onSpecTiersQuery,
  queryForgeSpecAnchor,
  queryForgeSpecList,
  queryForgeTaskCards,
  queryForgeTaskSettlements,
  type LoopStartedPayload,
  type PluginEventEmit,
  type PluginEventOn,
  type RetroDonePayload,
  type SpecAnchorSnapshot,
  type SpecStatus,
  type SpecTiersQueryPayload,
  type SpecTiersQueryResult,
  type SpecTransitionedPayload,
  type TaskSettledPayload,
  type WireValue,
} from './plugin-events.js'
import {
  FORGE_DIR_KEYS_DECLARED,
  FORGE_DIR_KEYS_REQUEST,
  FORGE_DIR_KEYS_WITHDRAWN,
  FORGE_EXPERT_LIST_QUERY,
  FORGE_EXPERT_PROFILE_QUERY,
  FORGE_EXPERT_ROOT_DECLARED,
  FORGE_EXPERT_ROOTS_REQUEST,
  FORGE_PLUGIN_PRESENCE_QUERY,
  FORGE_PROJECT_PORTS_QUERY,
  emitForgePluginPresenceQuery,
  onForgeDirKeysDeclared,
  onForgePluginPresenceQuery,
  queryForgeExpertList,
  queryForgeExpertProfile,
  queryForgeProjectPorts,
  type DirKeysDeclaredPayload,
  type PluginEventBail,
} from './plugin-events.js'
import type { DiagEventPayload } from './diag.js'
import type { ExpertProfile } from './expert-squad.js'
import { PROJECT_SEAM_KEYS } from './plugin-contracts.js'

const PAYLOAD = { projectKey: 'my-project', slug: 'delivery-tiers-unification' }

type FakeHandler = (payload: WireValue) => WireValue

/** 测试侧组合根：以事件字典假 emit（serial 同形——按序取最后一位监听方的应答，异步应答原样透传）替代 cordis ctx.serial */
function fakeEmit(
  handlers: FakeHandler[],
): PluginEventEmit & { events: string[] } {
  const events: string[] = []
  const emit = async (event: string, payload: WireValue) => {
    events.push(event)
    let result: WireValue
    for (const handler of handlers) result = await handler(payload)
    return result
  }
  return Object.assign(emit, { events })
}

/** 测试侧组合根：假 on，收集挂接的 handler，注销器可断言 */
function fakeOn(): PluginEventOn & {
  handlers: FakeHandler[]
  disposed: boolean[]
} {
  const handlers: FakeHandler[] = []
  const disposed: boolean[] = []
  const on: PluginEventOn = (event, handler) => {
    handlers.push(handler)
    disposed.push(false)
    const index = handlers.length - 1
    return () => {
      disposed[index] = true
    }
  }
  return Object.assign(on, { handlers, disposed })
}

describe('事件名与载荷契约', () => {
  it('SPEC_TIERS_QUERY_EVENT = forge/spec-tiers-query', () => {
    expect(SPEC_TIERS_QUERY_EVENT).toBe('forge/spec-tiers-query')
  })

  it('emit 携带 projectKey + slug 载荷、事件名常量发射（源码不出现字面量）', async () => {
    const emit = fakeEmit([() => ({ tiers: ['function'] })])
    await emitSpecTiersQuery(emit, PAYLOAD)
    expect(emit.events).toEqual([SPEC_TIERS_QUERY_EVENT])
  })
})

describe('onSpecTiersQuery 类型化挂接', () => {
  it('handler 收到载荷并返回应答；注销器生效后不再收到', () => {
    const on = fakeOn()
    const handler = vi.fn<
      (payload: SpecTiersQueryPayload) => SpecTiersQueryResult
    >(() => ({ tiers: ['ui'] }))
    const dispose = onSpecTiersQuery(on, handler)

    expect(on.handlers).toHaveLength(1)
    expect(typeof on.handlers[0]).toBe('function')
    on.handlers[0]?.(PAYLOAD)
    expect(handler).toHaveBeenCalledWith(PAYLOAD)
    expect(on.disposed[0]).toBe(false)
    dispose()
    expect(on.disposed[0]).toBe(true)
  })
})

describe('emitSpecTiersQuery：正常应答与三降级', () => {
  it('良构应答原样透传 tiers', async () => {
    const result = await emitSpecTiersQuery(
      fakeEmit([() => ({ tiers: ['ui', 'function'] })]),
      PAYLOAD,
    )
    expect(result).toEqual({ tiers: ['ui', 'function'] })
  })

  it('异步应答（监听方返回 Promise）→ await 后良构透传（cordis serial 异步面——bug e7a96eb6）', async () => {
    const result = await emitSpecTiersQuery(
      fakeEmit([async () => ({ tiers: ['function'] })]),
      PAYLOAD,
    )
    expect(result).toEqual({ tiers: ['function'] })
  })

  it('无监听方（emit 返回 undefined）→ undefined，不抛', async () => {
    expect(await emitSpecTiersQuery(fakeEmit([]), PAYLOAD)).toBeUndefined()
  })

  it('监听方同步抛错 → undefined，不向上炸', async () => {
    const emit = fakeEmit([
      () => {
        throw new Error('listener exploded')
      },
    ])
    expect(await emitSpecTiersQuery(emit, PAYLOAD)).toBeUndefined()
  })

  it('监听方异步 reject（Promise 拒绝）→ undefined，不向上炸', async () => {
    const emit = fakeEmit([
      () => Promise.reject(new Error('listener rejected')),
    ])
    expect(await emitSpecTiersQuery(emit, PAYLOAD)).toBeUndefined()
  })

  it('劣形异步应答（Promise 兑现为劣形）→ undefined', async () => {
    expect(
      await emitSpecTiersQuery(
        fakeEmit([() => Promise.resolve('not-an-object')]),
        PAYLOAD,
      ),
    ).toBeUndefined()
  })

  it.each([
    ['非对象应答', 'not-an-object'],
    ['null 应答', null],
    ['缺 tiers', {}],
    ['tiers 非数组', { tiers: 'function' }],
    ['tiers 含词表外值', { tiers: ['function', 'facets'] }],
    ['tiers 含非字符串', { tiers: [42] }],
  ])('劣形应答：%s → undefined', async (_name, response) => {
    expect(
      await emitSpecTiersQuery(fakeEmit([() => response]), PAYLOAD),
    ).toBeUndefined()
  })
})

describe('现发不缓存', () => {
  it('连续两次查询各现发一次，handler 调用计数 = 2', async () => {
    const handler = vi.fn(() => ({ tiers: ['function'] }))
    const emit = fakeEmit([handler])
    await emitSpecTiersQuery(emit, PAYLOAD)
    await emitSpecTiersQuery(emit, PAYLOAD)
    expect(handler).toHaveBeenCalledTimes(2)
    expect(emit.events).toHaveLength(2)
  })
})

// ─────────────────────────── 六事件契约（plugin-interaction-contract §1.1） ───────────────────────────

describe('M1 事件名常量', () => {
  it.each([
    ['FORGE_LOOP_STARTED', FORGE_LOOP_STARTED, 'forge/loop-started'],
    ['FORGE_TASK_SETTLED', FORGE_TASK_SETTLED, 'forge/task-settled'],
    [
      'FORGE_SPEC_TRANSITIONED',
      FORGE_SPEC_TRANSITIONED,
      'forge/spec-transitioned',
    ],
    [
      'FORGE_TASK_SETTLEMENTS_QUERY',
      FORGE_TASK_SETTLEMENTS_QUERY,
      'forge/task-settlements-query',
    ],
    ['FORGE_SPEC_LIST_QUERY', FORGE_SPEC_LIST_QUERY, 'forge/spec-list-query'],
    [
      'FORGE_SPEC_ANCHOR_QUERY',
      FORGE_SPEC_ANCHOR_QUERY,
      'forge/spec-anchor-query',
    ],
  ])('%s = %s', (_name, actual, expected) => {
    expect(actual).toBe(expected)
  })
})

describe('三个告知事件（emit 分发）：发射与挂接', () => {
  const emitCases = [
    {
      name: 'loop-started',
      fire: (emit: PluginEventEmit) =>
        emitForgeLoopStarted(emit, {
          projectKey: 'my-project',
          containerSlug: 'auth-refactor',
          sessionId: 'session-1',
        }),
      payload: {
        projectKey: 'my-project',
        containerSlug: 'auth-refactor',
        sessionId: 'session-1',
      },
      event: FORGE_LOOP_STARTED,
    },
    {
      name: 'task-settled',
      fire: (emit: PluginEventEmit) =>
        emitForgeTaskSettled(emit, {
          projectKey: 'my-project',
          containerSlug: 'auth-refactor',
          taskLocalId: '1.2',
          result: 'success',
        }),
      payload: {
        projectKey: 'my-project',
        containerSlug: 'auth-refactor',
        taskLocalId: '1.2',
        result: 'success' as const,
      },
      event: FORGE_TASK_SETTLED,
    },
    {
      name: 'spec-transitioned',
      fire: (emit: PluginEventEmit) =>
        emitForgeSpecTransitioned(emit, {
          projectKey: 'my-project',
          specSlug: 'auth-refactor',
          from: 'approved',
          to: 'in_progress',
        }),
      payload: {
        projectKey: 'my-project',
        specSlug: 'auth-refactor',
        from: 'approved',
        to: 'in_progress',
      },
      event: FORGE_SPEC_TRANSITIONED,
    },
  ]

  it.each(emitCases)(
    '$name：载荷透传、事件名常量发射、返回 void',
    ({ fire, payload, event }) => {
      const handler = vi.fn()
      const on = fakeOn()
      on(event, handler)
      const emit = fakeEmit(on.handlers)
      const returned = fire(emit)
      expect(returned).toBeUndefined()
      expect(handler).toHaveBeenCalledWith(payload)
      expect(emit.events).toEqual([event])
    },
  )

  it.each(emitCases)(
    '$name：类型化挂接收载荷、注销器透传',
    ({ event, payload }) => {
      const on = fakeOn()
      const handler =
        vi.fn<
          (
            payload:
              | LoopStartedPayload
              | TaskSettledPayload
              | SpecTransitionedPayload,
          ) => void
        >()
      const attach = (): (() => void) => {
        if (event === FORGE_LOOP_STARTED)
          return onForgeLoopStarted(on, (p) => handler(p))
        if (event === FORGE_TASK_SETTLED)
          return onForgeTaskSettled(on, (p) => handler(p))
        return onForgeSpecTransitioned(on, (p) => handler(p))
      }
      const dispose = attach()

      expect(on.handlers).toHaveLength(1)
      on.handlers[0]?.(payload)
      expect(handler).toHaveBeenCalledWith(payload)
      expect(on.disposed[0]).toBe(false)
      dispose()
      expect(on.disposed[0]).toBe(true)
    },
  )
})

// ─────────────────────────── forge/retro-done（goal-auto-confirm-on-retro-done design §1） ───────────────────────────

describe('FORGE_RETRO_DONE 告知事件三件套', () => {
  it('事件名常量 = forge/retro-done', () => {
    expect(FORGE_RETRO_DONE).toBe('forge/retro-done')
  })

  it('emitForgeRetroDone：载荷透传、事件名常量发射、返回 void', () => {
    const handler = vi.fn()
    const on = fakeOn()
    on(FORGE_RETRO_DONE, handler)
    const emit = fakeEmit(on.handlers)
    const payload = { projectKey: 'my-project', containerSlug: 'auth-refactor' }
    const returned = emitForgeRetroDone(emit, payload)
    expect(returned).toBeUndefined()
    expect(handler).toHaveBeenCalledWith(payload)
    expect(emit.events).toEqual([FORGE_RETRO_DONE])
  })

  it('onForgeRetroDone：载荷类型化透传、注销器透传', () => {
    const on = fakeOn()
    const handler = vi.fn<(payload: RetroDonePayload) => void>()
    const payload = { projectKey: 'my-project', containerSlug: 'auth-refactor' }
    const dispose = onForgeRetroDone(on, (p) => handler(p))

    expect(on.handlers).toHaveLength(1)
    on.handlers[0]?.(payload)
    expect(handler).toHaveBeenCalledWith(payload)
    expect(on.disposed[0]).toBe(false)
    dispose()
    expect(on.disposed[0]).toBe(true)
  })
})

const AGGREGATE = {
  matches: [{ criterion: '测试通过', met: true, evidence: 'vitest 绿' }],
  unmatched: ['漂移判据'],
}

describe('queryForgeTaskSettlements（serial 查询——统一 T | undefined 降级）', () => {
  it('良构聚合应答原样透传', async () => {
    const result = await queryForgeTaskSettlements(
      fakeEmit([() => AGGREGATE]),
      { projectKey: 'my-project', criteria: ['测试通过'] },
    )
    expect(result).toEqual(AGGREGATE)
  })

  it('containerSlugs 可选载荷透传（容器限域）', async () => {
    const handler = vi.fn(() => AGGREGATE)
    const emit = fakeEmit([handler])
    await queryForgeTaskSettlements(emit, {
      projectKey: 'my-project',
      criteria: ['测试通过'],
      containerSlugs: ['auth-refactor'],
    })
    expect(handler).toHaveBeenCalledWith({
      projectKey: 'my-project',
      criteria: ['测试通过'],
      containerSlugs: ['auth-refactor'],
    })
    expect(emit.events).toEqual([FORGE_TASK_SETTLEMENTS_QUERY])
  })

  it('无监听方（undefined）→ undefined，不抛', async () => {
    expect(
      await queryForgeTaskSettlements(fakeEmit([]), {
        projectKey: 'my-project',
        criteria: [],
      }),
    ).toBeUndefined()
  })

  it('监听方抛错 → undefined + diag warn 留痕一次', async () => {
    const diag = vi.fn<(payload: DiagEventPayload) => void>()
    const emit = fakeEmit([
      () => {
        throw new Error('provider exploded')
      },
    ])
    const result = await queryForgeTaskSettlements(
      emit,
      { projectKey: 'my-project', criteria: [] },
      diag,
    )
    expect(result).toBeUndefined()
    expect(diag).toHaveBeenCalledTimes(1)
    expect(diag.mock.calls[0]?.[0]).toMatchObject({
      level: 'warn',
      event: FORGE_TASK_SETTLEMENTS_QUERY,
      message: expect.stringContaining('provider exploded'),
    })
  })

  it('监听方 reject → undefined，diag 缺席也不抛', async () => {
    const emit = fakeEmit([() => Promise.reject(new Error('rejected'))])
    expect(
      await queryForgeTaskSettlements(emit, {
        projectKey: 'my-project',
        criteria: [],
      }),
    ).toBeUndefined()
  })

  it('diag 缺席时抛错同样降级 undefined，不向上炸', async () => {
    const emit = fakeEmit([
      () => {
        throw new Error('boom')
      },
    ])
    expect(
      await queryForgeTaskSettlements(emit, {
        projectKey: 'my-project',
        criteria: [],
      }),
    ).toBeUndefined()
  })
})

describe('queryForgeSpecList（serial 查询）', () => {
  const rows = [
    { slug: 'auth-refactor', status: 'approved' as const },
    { slug: 'ui-polish', status: 'in_progress' as const },
  ]

  it('带 status 的行清单原样透传', async () => {
    const result = await queryForgeSpecList(fakeEmit([() => rows]), {
      cwd: 'C:/proj',
      statusFilter: ['approved', 'in_progress'],
    })
    expect(result).toEqual(rows)
  })

  it('[] 是合法空答复，与 undefined 严格区分（serial 空数组终止分发即有效）', async () => {
    const result = await queryForgeSpecList(fakeEmit([() => []]), {
      cwd: 'C:/proj',
    })
    expect(Array.isArray(result)).toBe(true)
  })

  it('无监听方 → undefined；statusFilter 可选透传', async () => {
    const handler = vi.fn(() => undefined)
    const emit = fakeEmit([handler])
    expect(await queryForgeSpecList(emit, { cwd: 'C:/proj' })).toBeUndefined()
    expect(handler).toHaveBeenCalledWith({ cwd: 'C:/proj' })
    expect(emit.events).toEqual([FORGE_SPEC_LIST_QUERY])
  })

  it('监听方抛错 → undefined，不向上炸', async () => {
    const emit = fakeEmit([
      () => {
        throw new Error('spec absent')
      },
    ])
    expect(await queryForgeSpecList(emit, { cwd: 'C:/proj' })).toBeUndefined()
  })
})

describe('queryForgeSpecAnchor（serial 查询）', () => {
  const snapshot: SpecAnchorSnapshot = {
    specStatus: 'in_progress',
    milestone: { title: 'M1', seq: 1, roadmapTitle: '交互契约' },
    enteredAt: '2026-12-07T00:00:00.000Z',
  }

  it('锚快照原样透传；事件名常量发射', async () => {
    const emit = fakeEmit([() => snapshot])
    const result = await queryForgeSpecAnchor(emit, {
      cwd: 'C:/proj',
      slug: 'auth-refactor',
    })
    expect(result).toEqual(snapshot)
    expect(emit.events).toEqual([FORGE_SPEC_ANCHOR_QUERY])
  })

  it('锚失效（监听方返回 undefined）→ undefined', async () => {
    expect(
      await queryForgeSpecAnchor(fakeEmit([() => undefined]), {
        cwd: 'C:/proj',
        slug: 'no-such-spec',
      }),
    ).toBeUndefined()
  })

  it('监听方抛错 → undefined，不向上炸', async () => {
    const emit = fakeEmit([
      () => {
        throw new Error('db locked')
      },
    ])
    expect(
      await queryForgeSpecAnchor(emit, { cwd: 'C:/proj', slug: 'x' }),
    ).toBeUndefined()
  })
})

describe('plugin-contracts 五缝键名单源', () => {
  it('PROJECT_SEAM_KEYS 五键同值（inject 名单契约测试对账锚）', () => {
    expect(PROJECT_SEAM_KEYS).toEqual({
      projects: 'forge.projects',
      worktrees: 'forge.worktrees',
      projectResolution: 'forge.projectResolution',
      bugs: 'forge.bugs',
      dirFacts: 'forge.dirFacts',
    })
  })
})

// ─────────────────────────── 九事件契约（plugin-interaction-contract-m2） ───────────────────────────

describe('M2 事件名常量', () => {
  it.each([
    [
      'FORGE_PROJECT_PORTS_QUERY',
      FORGE_PROJECT_PORTS_QUERY,
      'forge/project-ports-query',
    ],
    [
      'FORGE_EXPERT_ROOT_DECLARED',
      FORGE_EXPERT_ROOT_DECLARED,
      'forge/expert-root-declared',
    ],
    [
      'FORGE_EXPERT_ROOTS_REQUEST',
      FORGE_EXPERT_ROOTS_REQUEST,
      'forge/expert-roots-request',
    ],
    [
      'FORGE_EXPERT_PROFILE_QUERY',
      FORGE_EXPERT_PROFILE_QUERY,
      'forge/expert-profile-query',
    ],
    [
      'FORGE_EXPERT_LIST_QUERY',
      FORGE_EXPERT_LIST_QUERY,
      'forge/expert-list-query',
    ],
    [
      'FORGE_DIR_KEYS_DECLARED',
      FORGE_DIR_KEYS_DECLARED,
      'forge/dir-keys-declared',
    ],
    [
      'FORGE_DIR_KEYS_REQUEST',
      FORGE_DIR_KEYS_REQUEST,
      'forge/dir-keys-request',
    ],
    [
      'FORGE_DIR_KEYS_WITHDRAWN',
      FORGE_DIR_KEYS_WITHDRAWN,
      'forge/dir-keys-withdrawn',
    ],
    [
      'FORGE_PLUGIN_PRESENCE_QUERY',
      FORGE_PLUGIN_PRESENCE_QUERY,
      'forge/plugin-presence-query',
    ],
  ])('%s = %s', (_name, actual, expected) => {
    expect(actual).toBe(expected)
  })
})

describe('queryForgeProjectPorts（serial 查询——统一降级口径钉测）', () => {
  it('五缝端口快照原样透传；事件名常量发射', async () => {
    const snapshot = { 'forge.projects': { listProjects: () => [] } }
    const emit = fakeEmit([() => snapshot])
    const result = await queryForgeProjectPorts(emit)
    expect(result).toEqual(snapshot)
    expect(emit.events).toEqual([FORGE_PROJECT_PORTS_QUERY])
  })

  it('无应答（project 缺席，emit 返回 undefined）→ undefined，不抛', async () => {
    expect(await queryForgeProjectPorts(fakeEmit([]))).toBeUndefined()
  })

  it('监听方抛错 → undefined + diag warn 留痕一次', async () => {
    const diag = vi.fn<(payload: DiagEventPayload) => void>()
    const emit = fakeEmit([
      () => {
        throw new Error('project exploded')
      },
    ])
    expect(await queryForgeProjectPorts(emit, diag)).toBeUndefined()
    expect(diag.mock.calls[0]?.[0]).toMatchObject({
      level: 'warn',
      event: FORGE_PROJECT_PORTS_QUERY,
    })
  })
})

describe('queryForgeExpertProfile（serial 查询——四形态降级口径）', () => {
  const profile: ExpertProfile = {
    name: '核心逻辑工匠',
    title: '核心逻辑工匠',
    description: '核心逻辑域专家',
    personaMd: '# persona',
    tools: [],
    skills: [],
  }

  it('正常档案对象原样透传', async () => {
    const result = await queryForgeExpertProfile(fakeEmit([() => profile]), {
      key: 'core-logic',
    })
    expect(result).toEqual(profile)
  })

  it.each([
    ['键不存在', { miss: 'not-found' }],
    ['键已禁用', { miss: 'disabled' }],
  ])('miss 档：%s → 判别对象透传（不是 undefined）', async (_name, miss) => {
    expect(
      await queryForgeExpertProfile(fakeEmit([() => miss]), { key: 'x' }),
    ).toEqual(miss)
  })

  it('无应答（专家池未装载）→ undefined，不抛', async () => {
    expect(
      await queryForgeExpertProfile(fakeEmit([]), { key: 'x' }),
    ).toBeUndefined()
  })
})

describe('queryForgeExpertList（serial 查询——[] 合法口径）', () => {
  it('清单原样透传', async () => {
    const rows = [{ key: 'core-logic', title: '核心逻辑工匠' }]
    expect(await queryForgeExpertList(fakeEmit([() => rows]))).toEqual(rows)
  })

  it('[] 是合法空清单，与 undefined（无应答）严格区分', async () => {
    const result = await queryForgeExpertList(fakeEmit([() => []]))
    expect(Array.isArray(result)).toBe(true)
    expect(await queryForgeExpertList(fakeEmit([]))).toBeUndefined()
  })
})

describe('emitForgePluginPresenceQuery（bail 同步——应答对象形态钉测）', () => {
  it('{ present: true } 应答 → true（bail 面同步调用、事件名常量发射）', () => {
    const events: string[] = []
    const bail: PluginEventBail = (event) => {
      events.push(event)
      return { present: true }
    }
    expect(emitForgePluginPresenceQuery(bail, { plugin: 'spec' })).toBe(true)
    expect(events).toEqual([FORGE_PLUGIN_PRESENCE_QUERY])
  })

  it.each([
    ['无应答（无人监听）', undefined],
    ['裸布尔 false', false],
    ['劣形对象', { present: false }],
    ['非对象', 'yes'],
  ])('%s → false（等同缺席，不抛）', (_name, answer) => {
    const bail: PluginEventBail = () => answer
    expect(emitForgePluginPresenceQuery(bail, { plugin: 'x' })).toBe(false)
  })

  it('监听方抛错 → false（同步捕获，守卫段无需 try）', () => {
    const bail: PluginEventBail = () => {
      throw new Error('bus exploded')
    }
    expect(emitForgePluginPresenceQuery(bail, { plugin: 'x' })).toBe(false)
  })
})

// ─────────────────────────── querySerial 降级留痕与良构谓词（bugs ffed5bb0 / 96f9bbc5） ───────────────────────────

describe('querySerial 空应答留痕与良构谓词（经 queryForgeSpecList 面钉测）', () => {
  const input = { cwd: 'C:/proj' }

  it('无监听 emit（应答 undefined）→ undefined + diag warn 一条，文案中性（不含「无监听方」）且含事件名', async () => {
    const diag = vi.fn<(payload: DiagEventPayload) => void>()
    const emit = fakeEmit([])
    const result = await queryForgeSpecList(emit, input, diag)
    expect(result).toBeUndefined()
    expect(diag).toHaveBeenCalledTimes(1)
    const payload = diag.mock.calls[0]![0]
    expect(payload.level).toBe('warn')
    expect(payload.event).toBe(FORGE_SPEC_LIST_QUERY)
    expect(payload.message).toContain(FORGE_SPEC_LIST_QUERY)
    expect(payload.message).not.toContain('无监听方')
  })

  it.each([
    ['false 应答', false],
    ['null 应答', null],
  ])(
    '%s → 与空应答同归降级：undefined + 同一中性 warn',
    async (_name, answer) => {
      const diag = vi.fn<(payload: DiagEventPayload) => void>()
      const result = await queryForgeSpecList(
        fakeEmit([() => answer]),
        input,
        diag,
      )
      expect(result).toBeUndefined()
      expect(diag).toHaveBeenCalledTimes(1)
      const payload = diag.mock.calls[0]![0]
      expect(payload.message).not.toContain('无监听方')
    },
  )

  it('应答非 undefined 且未过良构谓词 → undefined + diag warn 带原因', async () => {
    const diag = vi.fn<(payload: DiagEventPayload) => void>()
    const emit = fakeEmit([() => ({ nope: true })])
    const result = await queryForgeSpecList(emit, input, diag, (response) =>
      Array.isArray(response) ? true : '应答不是行数组',
    )
    expect(result).toBeUndefined()
    expect(diag).toHaveBeenCalledTimes(1)
    const payload = diag.mock.calls[0]![0]
    expect(payload.level).toBe('warn')
    expect(payload.event).toBe(FORGE_SPEC_LIST_QUERY)
    expect(payload.message).toContain('应答不是行数组')
  })

  it('应答过良构谓词 → 原样透传，零诊断', async () => {
    const diag = vi.fn<(payload: DiagEventPayload) => void>()
    const rows = [{ slug: 'a', status: 'approved' as const }]
    const result = await queryForgeSpecList(
      fakeEmit([() => rows]),
      input,
      diag,
      (response) => (Array.isArray(response) ? true : '应答不是行数组'),
    )
    expect(result).toEqual(rows)
    expect(diag).not.toHaveBeenCalled()
  })

  it('默认谓词接入后劣形应答归入降级（事件谓词由 1.2 默认传入——bug 96f9bbc5）', async () => {
    const diag = vi.fn<(payload: DiagEventPayload) => void>()
    const result = await queryForgeSpecList(
      fakeEmit([() => ({ unexpected: 'shape' })]),
      input,
      diag,
    )
    expect(result).toBeUndefined()
    expect(diag).toHaveBeenCalledTimes(1)
  })
})

describe('六查询顶层形状谓词默认接入（劣形降级——bug 96f9bbc5 修复面）', () => {
  it.each([
    {
      name: 'task-settlements：非对象应答',
      query: () =>
        queryForgeTaskSettlements(fakeEmit([() => 'not-an-object']), {
          projectKey: 'p',
          criteria: [],
        }),
    },
    {
      name: 'task-settlements：缺 matches',
      query: () =>
        queryForgeTaskSettlements(fakeEmit([() => ({ unmatched: [] })]), {
          projectKey: 'p',
          criteria: [],
        }),
    },
    {
      name: 'task-settlements：unmatched 非数组',
      query: () =>
        queryForgeTaskSettlements(
          fakeEmit([() => ({ matches: [], unmatched: 'x' })]),
          { projectKey: 'p', criteria: [] },
        ),
    },
    {
      name: 'spec-list：非数组应答',
      query: () =>
        queryForgeSpecList(fakeEmit([() => ({ nope: true })]), {
          cwd: 'C:/proj',
        }),
    },
    {
      name: 'spec-anchor：非对象应答',
      query: () =>
        queryForgeSpecAnchor(fakeEmit([() => 42]), {
          cwd: 'C:/proj',
          slug: 'x',
        }),
    },
    {
      name: 'spec-anchor：缺 enteredAt',
      query: () =>
        queryForgeSpecAnchor(
          fakeEmit([() => ({ specStatus: 'approved', milestone: null })]),
          { cwd: 'C:/proj', slug: 'x' },
        ),
    },
    {
      name: 'spec-anchor：specStatus 非字符串',
      query: () =>
        queryForgeSpecAnchor(
          fakeEmit([
            () => ({ specStatus: 7, milestone: null, enteredAt: 't' }),
          ]),
          { cwd: 'C:/proj', slug: 'x' },
        ),
    },
    {
      name: 'project-ports：非对象应答',
      query: () => queryForgeProjectPorts(fakeEmit([() => 'ports'])),
    },
    {
      name: 'expert-profile：非对象应答',
      query: () =>
        queryForgeExpertProfile(fakeEmit([() => 'profile']), { key: 'x' }),
    },
    {
      name: 'expert-profile：miss 值域外',
      query: () =>
        queryForgeExpertProfile(fakeEmit([() => ({ miss: 'other' })]), {
          key: 'x',
        }),
    },
    {
      name: 'expert-list：非数组应答',
      query: () => queryForgeExpertList(fakeEmit([() => ({ rows: [] })])),
    },
  ])('$name → undefined 降级', async ({ query }) => {
    expect(await query()).toBeUndefined()
  })

  it('task-settlements 良构聚合（顶层形状）原样透传', async () => {
    const result = await queryForgeTaskSettlements(
      fakeEmit([() => AGGREGATE]),
      { projectKey: 'p', criteria: [] },
    )
    expect(result).toEqual(AGGREGATE)
  })

  it('spec-anchor 良构快照原样透传', async () => {
    const snapshot = {
      specStatus: 'in_progress',
      milestone: null,
      enteredAt: '2026-12-08T00:00:00.000Z',
    }
    const result = await queryForgeSpecAnchor(fakeEmit([() => snapshot]), {
      cwd: 'C:/proj',
      slug: 'x',
    })
    expect(result).toEqual(snapshot)
  })

  it('project-ports 空键对象是合法顶层形状（五缝全缺席）', async () => {
    expect(await queryForgeProjectPorts(fakeEmit([() => ({})]))).toEqual({})
  })

  it('expert-profile miss 档判别对象透传', async () => {
    expect(
      await queryForgeExpertProfile(fakeEmit([() => ({ miss: 'not-found' })]), {
        key: 'x',
      }),
    ).toEqual({ miss: 'not-found' })
  })

  it.each([
    [
      'spec-list 空数组',
      () => queryForgeSpecList(fakeEmit([() => []]), { cwd: 'C:/proj' }),
    ],
    ['expert-list 空数组', () => queryForgeExpertList(fakeEmit([() => []]))],
  ])('%s 判为合法应答（不降级）', async (_name, query) => {
    const result = await query()
    expect(Array.isArray(result)).toBe(true)
  })
})

// ─────────────────────────── SpecStatus 值域 pin（spec-discard-and-delete design §1.2） ───────────────────────────

describe('SpecStatus 值域 pin（七态镜像）', () => {
  // 数组元素逐位穷举联合：联合缺值则编译红，声明序即状态序（discarded 排 completed 之后）
  const ALL_SPEC_STATUSES: readonly SpecStatus[] = [
    'draft',
    'awaiting_approval',
    'approved',
    'in_progress',
    'awaiting_acceptance',
    'completed',
    'discarded',
  ]

  it('值域 = 七态且声明序中 discarded 排在 completed 之后', () => {
    expect(ALL_SPEC_STATUSES).toHaveLength(7)
    expect(ALL_SPEC_STATUSES).toEqual([
      'draft',
      'awaiting_approval',
      'approved',
      'in_progress',
      'awaiting_acceptance',
      'completed',
      'discarded',
    ])
  })

  it('statusFilter 载荷接受 discarded（forge/spec-list-query 词表扩值可用）', async () => {
    const result = await queryForgeSpecList(fakeEmit([() => []]), {
      cwd: 'C:/proj',
      statusFilter: ['discarded'],
    })
    expect(Array.isArray(result)).toBe(true)
  })
})

describe('on* 类型化挂接（M2 族抽检——载荷透传与注销器）', () => {
  it('onForgeDirKeysDeclared：声明载荷类型化透传、注销器生效', () => {
    const on = fakeOn()
    const payload: DirKeysDeclaredPayload = {
      declarer: 'knowledge',
      entries: {
        'knowledge.data': {
          description: '知识库根',
          deps: ['dshHome'],
          resolve: (deps) => `${deps.dshHome}/knowledge`,
        },
      },
    }
    const dispose = onForgeDirKeysDeclared(on, () => undefined)
    expect(on.handlers).toHaveLength(1)
    on.handlers[0]?.(payload)
    expect(dispose())
    expect(on.disposed[0]).toBe(true)
  })

  it('onForgePluginPresenceQuery：handler 应答原样透传', () => {
    const on = fakeOn()
    onForgePluginPresenceQuery(on, () => ({ present: true }))
    expect(on.handlers[0]?.({ plugin: 'spec' })).toEqual({ present: true })
  })
})

describe('FORGE_TASK_CARDS_QUERY 契约（spec 删除守卫取数——forgeTasks 服务键退役后的查询事件径）', () => {
  const CARDS = [
    { taskId: 't1', slug: 'auth-refactor', localId: '1.1' },
    { taskId: 't2', slug: 'auth-refactor', localId: '1.2' },
  ]

  it('事件名常量 = forge/task-cards-query（单源——插件侧不出现字面量）', () => {
    expect(FORGE_TASK_CARDS_QUERY).toBe('forge/task-cards-query')
  })

  it('良构行数组应答原样透传（[] 是合法零卡答复）', async () => {
    expect(
      await queryForgeTaskCards(fakeEmit([() => CARDS]), {
        projectKey: 'my-project',
        slug: 'auth-refactor',
      }),
    ).toEqual(CARDS)
    expect(
      await queryForgeTaskCards(fakeEmit([() => []]), {
        projectKey: 'my-project',
        slug: 'empty-container',
      }),
    ).toEqual([])
  })

  it('入参 { projectKey, slug } 原样透传、事件名经常量发射', async () => {
    const handler = vi.fn(() => CARDS)
    const emit = fakeEmit([handler])
    const input = { projectKey: 'my-project', slug: 'auth-refactor' }
    await queryForgeTaskCards(emit, input)
    expect(handler).toHaveBeenCalledWith(input)
    expect(emit.events).toEqual([FORGE_TASK_CARDS_QUERY])
  })

  it('无监听方 / 监听方抛错 → undefined（统一降级口径）', async () => {
    expect(
      await queryForgeTaskCards(fakeEmit([]), {
        projectKey: 'my-project',
        slug: 'auth-refactor',
      }),
    ).toBeUndefined()
    const emit = fakeEmit([
      () => {
        throw new Error('provider exploded')
      },
    ])
    expect(
      await queryForgeTaskCards(emit, {
        projectKey: 'my-project',
        slug: 'auth-refactor',
      }),
    ).toBeUndefined()
  })

  it('劣形应答（非行数组）→ 默认良构谓词降级 undefined', async () => {
    expect(
      await queryForgeTaskCards(fakeEmit([() => 'not-an-array']), {
        projectKey: 'my-project',
        slug: 'auth-refactor',
      }),
    ).toBeUndefined()
    expect(
      await queryForgeTaskCards(fakeEmit([() => ({ cards: CARDS })]), {
        projectKey: 'my-project',
        slug: 'auth-refactor',
      }),
    ).toBeUndefined()
  })

  it('onForgeTaskCardsQuery：载荷类型化透传、注销器透传', () => {
    const on = fakeOn()
    const input = { projectKey: 'my-project', slug: 'auth-refactor' }
    const dispose = onForgeTaskCardsQuery(on, (q) => {
      expect(q).toEqual(input)
      return []
    })
    expect(on.handlers).toHaveLength(1)
    expect(on.handlers[0]?.(input)).toEqual([])
    expect(on.disposed[0]).toBe(false)
    dispose()
    expect(on.disposed[0]).toBe(true)
  })
})
