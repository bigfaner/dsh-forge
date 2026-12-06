// 插件间事件契约 forge/spec-tiers-query（design §2 + 测试策略「lib/api/src/plugin-events.test.ts」）：
// 正常应答、三降级（无监听方 / 抛错 / 劣形）、现发不缓存、异步 serial 面（bug e7a96eb6——
// cordis emit 返回 void，取应答走 serial 异步；发射面须兼容 Promise 应答与 Promise reject）。
import { describe, expect, it, vi } from 'vitest'
import {
  SPEC_TIERS_QUERY_EVENT,
  emitSpecTiersQuery,
  onSpecTiersQuery,
  type PluginEventEmit,
  type PluginEventOn,
  type SpecTiersQueryPayload,
  type SpecTiersQueryResult,
} from './plugin-events.js'

const PAYLOAD = { projectKey: 'my-project', slug: 'delivery-tiers-unification' }

type FakeHandler = (payload: unknown) => unknown

/** 测试侧组合根：以事件字典假 emit（serial 同形——按序取最后一位监听方的应答，异步应答原样透传）替代 cordis ctx.serial */
function fakeEmit(
  handlers: FakeHandler[],
): PluginEventEmit & { events: string[] } {
  const events: string[] = []
  const emit = async (event: string, payload: unknown) => {
    events.push(event)
    let result: unknown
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
    const first = on.handlers[0]
    expect(first).toBeDefined()
    first?.(PAYLOAD)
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
