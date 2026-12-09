// 接线层单元测试（plugin-required-dependency-failure 2-watch-core 三条 AC）：
// 内存 cordis 根（new Context + ctx.plugin），假时钟推进去抖窗口，onDiag 捕获替身。
import { describe, expect, it } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import type { DiagEventPayload } from '@dsh-forge/lib-diag'
import {
  attachPluginDepWatcher,
  type PluginDepWatcherHandle,
  type WatcherClock,
} from '../src/watcher.js'

type CapturedDiag = Omit<DiagEventPayload, 'process'>

/** 手动推进的假时钟：窗口回调登记入队，advance 按到期序逐个执行（含推进中新增）。 */
class FakeClock implements WatcherClock {
  private readonly tasks = new Map<unknown, { at: number; fn: () => void }>()
  private seq = 0
  private now = 0

  setTimeout(fn: () => void, ms: number): unknown {
    const id = ++this.seq
    this.tasks.set(id, { at: this.now + ms, fn })
    return id
  }

  clearTimeout(handle: unknown): void {
    this.tasks.delete(handle)
  }

  advance(ms: number): void {
    const deadline = this.now + ms
    for (;;) {
      let due: { id: unknown; at: number; fn: () => void } | undefined
      for (const [id, task] of this.tasks) {
        if (task.at > deadline) continue
        if (due === undefined || task.at < due.at) {
          due = { id, at: task.at, fn: task.fn }
        }
      }
      if (due === undefined) break
      this.tasks.delete(due.id)
      this.now = due.at
      due.fn()
    }
    this.now = deadline
  }
}

/** 顶层插件行替身：具名 + 硬声明单服务键，apply 空载。 */
function pluginNeeding(name: string, service: string) {
  return {
    name,
    inject: [service],
    apply: (_ctx: Context): void => {},
  }
}

interface WatchHarness {
  diags: CapturedDiag[]
  handle: PluginDepWatcherHandle
  clock: FakeClock
}

function attachWatcher(ctx: Context, windowMs = 40): WatchHarness {
  const diags: CapturedDiag[] = []
  const clock = new FakeClock()
  const handle = attachPluginDepWatcher(ctx, {
    onDiag: (payload) => diags.push(payload),
    windowMs,
    clock,
  })
  return { diags, handle, clock }
}

describe('plugin-dep-watcher 接线层', () => {
  it('[AC-1] 顶层插件声明的服务未提供时，观察面输出一条 error 级诊断', () => {
    const ctx = new Context()
    const { diags, handle, clock } = attachWatcher(ctx)
    const fiber = ctx.plugin(pluginNeeding('needy', 'absent-service'))
    clock.advance(40)
    handle.dispose()

    const absence = diags.filter((d) => d.event === 'plugin-dep-absence')
    expect(absence).toHaveLength(1)
    expect(absence[0]?.level).toBe('error')
    expect(absence[0]?.pluginName).toBe('needy')
    expect(absence[0]?.pluginFiberUid).toBe(fiber.uid)
    expect(absence[0]?.serviceKeys).toEqual(['absent-service'])
    expect(absence[0]?.message).toContain('needy')
    expect(absence[0]?.message).toContain('absent-service')
  })

  it('[AC-2] 硬声明的服务自始缺席、观察面晚于该插件装载时，仍输出一条 error 诊断', () => {
    const ctx = new Context()
    const fiber = ctx.plugin(
      pluginNeeding('late-attached', 'from-birth-absent'),
    )
    const { diags, handle, clock } = attachWatcher(ctx)
    clock.advance(40)
    handle.dispose()

    const absence = diags.filter((d) => d.event === 'plugin-dep-absence')
    expect(absence).toHaveLength(1)
    expect(absence[0]?.level).toBe('error')
    expect(absence[0]?.pluginFiberUid).toBe(fiber.uid)
    expect(absence[0]?.serviceKeys).toEqual(['from-birth-absent'])
  })

  it('[AC-3] 去抖窗口结束后该必要依赖仍缺席时，观察面输出 1 条 error 诊断', () => {
    const ctx = new Context()
    const { diags, handle, clock } = attachWatcher(ctx)
    ctx.plugin(pluginNeeding('needy', 'still-absent'))
    // 窗口内多路触发（无关服务 provide/revoke 两轮 + 插件构造事件）——只重置同一窗口
    for (let i = 0; i < 2; i++) {
      const disposeNoise = ctx.reflect.provide(`noise-${i}`, { v: i })
      disposeNoise()
    }
    clock.advance(40)
    handle.dispose()

    const errors = diags.filter(
      (d) => d.event === 'plugin-dep-absence' && d.level === 'error',
    )
    expect(errors).toHaveLength(1)
    expect(errors[0]?.pluginName).toBe('needy')
    expect(errors[0]?.serviceKeys).toEqual(['still-absent'])
  })
})
