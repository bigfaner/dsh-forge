import { describe, expect, it, vi } from 'vitest'
import { acquireDetailLayer, subscribeDetailLayers } from './layer-stack.js'

describe('DetailLayer 层栈', () => {
  it('acquire 入栈、hasLayerBelow 按 opens 顺序判定、release 出栈', () => {
    const bottom = acquireDetailLayer()
    expect(bottom.hasLayerBelow()).toBe(false)
    const middle = acquireDetailLayer()
    const top = acquireDetailLayer()
    expect(middle.hasLayerBelow()).toBe(true)
    expect(top.hasLayerBelow()).toBe(true)
    top.release()
    middle.release()
    expect(bottom.hasLayerBelow()).toBe(false)
    bottom.release()
  })

  it('release 幂等：重复 release 不再通知且不破坏栈序', () => {
    const first = acquireDetailLayer()
    const second = acquireDetailLayer()
    const listener = vi.fn()
    const unsubscribe = subscribeDetailLayers(listener)
    second.release()
    second.release()
    expect(listener).toHaveBeenCalledTimes(1)
    expect(first.hasLayerBelow()).toBe(false)
    unsubscribe()
    first.release()
  })

  it('release 出栈通知订阅者；重复 release 不再通知', () => {
    const layer = acquireDetailLayer()
    const listener = vi.fn()
    const unsubscribe = subscribeDetailLayers(listener)
    layer.release()
    layer.release()
    expect(listener).toHaveBeenCalledTimes(1)
    unsubscribe()
  })
})
