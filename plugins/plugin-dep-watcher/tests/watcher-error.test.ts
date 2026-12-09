// 接线层故障自报单元测试（plugin-required-dependency-failure 10-self-error）：
// options.judge 注入抛错替身，触发事件推进去抖窗口，断言恰一条
// plugin-dep-watcher-error（warn，message 含失败阶段与原始错误 message）。
import { describe, expect, it } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import type { DiagEventPayload } from '@dsh-forge/lib-diag'
import { attachPluginDepWatcher, type WatcherClock } from '../src/watcher.js'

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

describe('plugin-dep-watcher 故障自报', () => {
  it('[AC] 抛错的判定纯函数替身注入接线层后触发去抖求值：恰一条 event 为 plugin-dep-watcher-error 的 warn 级诊断，message 含失败阶段与原始错误 message', () => {
    const ctx = new Context()
    const diags: CapturedDiag[] = []
    const clock = new FakeClock()
    const handle = attachPluginDepWatcher(ctx, {
      onDiag: (payload) => diags.push(payload),
      windowMs: 40,
      clock,
      // 抛错的判定纯函数替身：求值体经注入缝走 judge 调用即抛
      judge: () => {
        throw new Error('boom')
      },
    })

    // 触发事件并推进去抖窗口 → 窗口静默期满求值，judge 抛错
    const disposeNoise = ctx.reflect.provide('watcher-error-noise', { v: 1 })
    disposeNoise()
    clock.advance(40)
    handle.dispose()

    const watcherErrors = diags.filter(
      (d) => d.event === 'plugin-dep-watcher-error',
    )
    expect(watcherErrors).toHaveLength(1)
    const reported = watcherErrors[0]
    expect(reported?.level).toBe('warn')
    expect(reported?.message).toContain('[plugin-dep/judge]')
    expect(reported?.message).toContain('boom')
    // 判定抛错即短路：不产生缺席/恢复诊断
    expect(diags.filter((d) => d.event === 'plugin-dep-absence')).toHaveLength(
      0,
    )
    expect(diags.filter((d) => d.event === 'plugin-dep-recovery')).toHaveLength(
      0,
    )
  })
})
