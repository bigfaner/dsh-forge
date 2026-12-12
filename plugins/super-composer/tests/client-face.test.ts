import { describe, expect, it, vi } from 'vitest'
import type { Context } from '@deepseek-ai/cordis'
import {
  apply,
  superComposerClient,
  wireSuperComposerClient,
} from '../ui/index.js'
import { createFullscreenTracker } from '../ui/fullscreen.js'
import {
  stubCtx,
  setGlobalDocument,
  windowDocumentOf,
} from './support/index.js'

/**
 * client face 组装单测：组合 apply 契约（返回值铁律 + fail-soft）+ 接线本体
 * wireSuperComposerClient 的 tracker 在场性判读与撤销聚合。
 */

function brokenEffectCtx(): Context {
  const ctx = stubCtx()
  return new Proxy(ctx, {
    get(target, prop) {
      if (prop === 'effect') throw new Error('boom')
      return Reflect.get(target, prop, target)
    },
  })
}

describe('组合 apply 契约（装载器正门）', () => {
  it('apply 返回 undefined（cordis 组合把 apply 返回值当 effect 消费——非空 = Invalid effect）', () => {
    expect(superComposerClient.apply(stubCtx())).toBeUndefined()
    expect(apply(stubCtx())).toBeUndefined()
  })

  it('Node 求值环境（无 document）= 不装配，静默通过', () => {
    expect(() => superComposerClient.apply(stubCtx())).not.toThrow()
  })

  it('接线面异常 = fail-soft 降级（不外溢炸 cordis 组合，console 留痕）', () => {
    const errorSpy = vi
      .spyOn(console, 'error')
      .mockImplementation(() => undefined)
    // 挂真实最小 document 使装配走到 effect 缝——effect getter 抛错须被 apply 捕获降级
    const previousDocument = (globalThis as { document?: Document }).document
    setGlobalDocument(windowDocumentOf())
    try {
      expect(() => superComposerClient.apply(brokenEffectCtx())).not.toThrow()
      expect(errorSpy).toHaveBeenCalled()
    } finally {
      setGlobalDocument(previousDocument)
      errorSpy.mockRestore()
    }
  })
})

describe('接线本体 wireSuperComposerClient', () => {
  it('effect 缝缺席（测试直驱）= 只接线不挂卸载；tracker 空态可 dispose（幂等）', () => {
    const face = wireSuperComposerClient(stubCtx())
    expect(() => {
      face.dispose()
      face.dispose()
    }).not.toThrow()
  })

  it('effect 缝在场 = disposer 挂 ctx.effect（fiber unload 自动执行）', () => {
    // 挂真实最小 document 使 tracker 装配成立（Node 求值环境默认无 document）
    const previousDocument = (globalThis as { document?: Document }).document
    setGlobalDocument(windowDocumentOf())
    const executed: Array<() => () => void> = []
    try {
      const ctx = new Proxy(stubCtx(), {
        get(target, prop) {
          if (prop === 'effect') {
            return (execute: () => () => void) => {
              executed.push(execute)
              return () => Promise.resolve()
            }
          }
          return Reflect.get(target, prop, target)
        },
      })
      const face = wireSuperComposerClient(ctx)
      expect(executed.length).toBe(1)
      // 模拟 fiber unload：执行 effect 产物 disposer → face dispose 被间接调用
      expect(() => executed[0]!()).not.toThrow()
      expect(() => face.dispose()).not.toThrow() // 幂等（已 dispose）
    } finally {
      setGlobalDocument(previousDocument)
    }
  })
})

describe('tracker 正门缝（mini-composer 回填面预留——hook getter 注入即正门生效）', () => {
  it('注入 hook getter 后 isFullscreen 采信正门布尔（DOM 兜底退居漂移位）', () => {
    // 直驱 fullscreen.ts 装配缝——React 渲染侧订阅由 mini-composer 任务回填
    const tracker = createFullscreenTracker({
      readFullscreenFromHook: () => true,
    })
    expect(tracker.isFullscreen()).toBe(true)
    tracker.dispose()
  })
})
