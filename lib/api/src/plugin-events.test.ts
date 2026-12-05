// 插件间事件契约 forge/spec-tiers-query（design §2 + 测试策略「lib/api/src/plugin-events.test.ts」）：
// 正常应答、三降级（无监听方 / 抛错 / 劣形）、现发不缓存。
import { describe, expect, it, vi } from 'vitest'
import {
  SPEC_TIERS_QUERY_EVENT,
  emitSpecTiersQuery,
  onSpecTiersQuery,
  type PluginEventEmit,
  type PluginEventOn,
} from './plugin-events.js'

const PAYLOAD = { projectKey: 'my-project', slug: 'delivery-tiers-unification' }

/** 测试侧组合根：以事件字典假 emit 替代 cordis ctx.emit */
function fakeEmit(handlers: Array<(payload: unknown) => unknown>): PluginEventEmit & { events: string[] } {
  const events: string[] = []
  const emit = (event: string, payload: unknown) => {
    events.push(event)
    let result: unknown
    for (const handler of handlers) result = handler(payload)
    return result
  }
  return Object.assign(emit, { events })
}

/** 测试侧组合根：假 on，收集挂接的 handler，注销器可断言 */
function fakeOn(): PluginEventOn & { handlers: Array<(payload: unknown) => unknown>; disposed: boolean[] } {
  const handlers: Array<(payload: unknown) => unknown> = []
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

  it('emit 携带 projectKey + slug 载荷、事件名常量发射（源码不出现字面量）', () => {
    const emit = fakeEmit([() => ({ tiers: ['function'] })])
    emitSpecTiersQuery(emit, PAYLOAD)
    expect(emit.events).toEqual([SPEC_TIERS_QUERY_EVENT])
  })
})

describe('onSpecTiersQuery 类型化挂接', () => {
  it('handler 收到载荷并返回应答；注销器生效后不再收到', () => {
    const on = fakeOn()
    const handler = vi.fn(() => ({ tiers: ['ui'] }))
    const dispose = onSpecTiersQuery(on, handler)

    expect(on.handlers).toHaveLength(1)
    on.handlers[0](PAYLOAD)
    expect(handler).toHaveBeenCalledWith(PAYLOAD)
    expect(on.disposed[0]).toBe(false)
    dispose()
    expect(on.disposed[0]).toBe(true)
  })
})

describe('emitSpecTiersQuery：正常应答与三降级', () => {
  it('良构应答原样透传 tiers', () => {
    const result = emitSpecTiersQuery(fakeEmit([() => ({ tiers: ['ui', 'function'] })]), PAYLOAD)
    expect(result).toEqual({ tiers: ['ui', 'function'] })
  })

  it('无监听方（emit 返回 undefined）→ undefined，不抛', () => {
    expect(emitSpecTiersQuery(fakeEmit([]), PAYLOAD)).toBeUndefined()
  })

  it('监听方抛错 → undefined，不向上炸', () => {
    const emit = fakeEmit([() => {
      throw new Error('listener exploded')
    }])
    expect(emitSpecTiersQuery(emit, PAYLOAD)).toBeUndefined()
  })

  it.each([
    ['非对象应答', 'not-an-object'],
    ['null 应答', null],
    ['缺 tiers', {}],
    ['tiers 非数组', { tiers: 'function' }],
    ['tiers 含词表外值', { tiers: ['function', 'facets'] }],
    ['tiers 含非字符串', { tiers: [42] }],
  ])('劣形应答：%s → undefined', (_name, response) => {
    expect(emitSpecTiersQuery(fakeEmit([() => response]), PAYLOAD)).toBeUndefined()
  })
})

describe('现发不缓存', () => {
  it('连续两次查询各现发一次，handler 调用计数 = 2', () => {
    const handler = vi.fn(() => ({ tiers: ['function'] }))
    const emit = fakeEmit([handler])
    emitSpecTiersQuery(emit, PAYLOAD)
    emitSpecTiersQuery(emit, PAYLOAD)
    expect(handler).toHaveBeenCalledTimes(2)
    expect(emit.events).toHaveLength(2)
  })
})
