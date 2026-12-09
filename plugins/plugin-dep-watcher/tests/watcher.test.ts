// 接线层单元测试（plugin-required-dependency-failure 2-watch-core 三条 AC）：
// 内存 cordis 根（new Context + ctx.plugin），假时钟推进去抖窗口，onDiag 捕获替身。
import { describe, expect, it, vi } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import type { Fiber } from '@deepseek-ai/cordis'
import type { DiagEventPayload } from '@dsh-forge/lib-diag'
import {
  attachPluginDepWatcher,
  type PluginDepWatcherHandle,
  type WatcherClock,
} from '../src/watcher.js'
import pluginDepWatcher from '../src/index.js'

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

/** 顶层插件行替身（多服务键版）：具名 + 硬声明多服务键，apply 空载。 */
function pluginNeedingMulti(name: string, services: readonly string[]) {
  return {
    name,
    inject: [...services],
    apply: (_ctx: Context): void => {},
  }
}

/** 匿名函数插件替身：函数名不以具名插件形态传给 cordis（fiber.name 回落 'root'），
 * 硬声明单服务键经函数插件的 inject 属性。 */
function anonymousNeeding(service: string): Context.Plugin {
  return Object.assign((_ctx: Context): void => {}, { inject: [service] })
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

  it('[AC-消息-单键] 顶层插件缺单个服务：message 含插件名、uid 数字与该服务键', () => {
    const ctx = new Context()
    const { diags, handle, clock } = attachWatcher(ctx)
    const fiber = ctx.plugin(pluginNeeding('single-miss', 'lonely-key'))
    clock.advance(40)
    handle.dispose()

    const absence = diags.find((d) => d.event === 'plugin-dep-absence')
    expect(absence?.message).toContain('single-miss')
    expect(absence?.message).toContain(`(uid ${fiber.uid})`)
    expect(absence?.message).toContain('lonely-key')
    expect(absence?.message).toContain('，插件停摆')
  })

  it('[AC-消息-双键] 顶层插件缺两个服务：serviceKeys 恰为两键且保持声明序，message 以「、」连接', () => {
    const ctx = new Context()
    const { diags, handle, clock } = attachWatcher(ctx)
    ctx.plugin(pluginNeedingMulti('double-miss', ['alpha-key', 'beta-key']))
    clock.advance(40)
    handle.dispose()

    const absence = diags.find((d) => d.event === 'plugin-dep-absence')
    expect(absence?.serviceKeys).toEqual(['alpha-key', 'beta-key'])
    expect(absence?.message).toContain('alpha-key、beta-key')
    expect(absence?.message).not.toContain(', ')
    expect(absence?.message).toContain('double-miss')
  })

  it('[AC-4] 服务提供后该插件被激活，同一缺席不再输出 error 诊断（窗口期满无新 error，且有恢复 info）', async () => {
    const ctx = new Context()
    const { diags, handle, clock } = attachWatcher(ctx)
    const fiber = ctx.plugin(pluginNeeding('recovering', 'late-service'))
    clock.advance(40)
    expect(
      diags.filter(
        (d) => d.event === 'plugin-dep-absence' && d.level === 'error',
      ),
    ).toHaveLength(1)

    ctx.reflect.provide('late-service', { v: 1 })
    // cordis 行为前置：服务提供后该插件被激活（apply promise 异步落 state 2）
    await Promise.resolve()
    await Promise.resolve()
    expect(fiber.state).toBe(2)
    clock.advance(40)
    handle.dispose()

    const errors = diags.filter(
      (d) => d.event === 'plugin-dep-absence' && d.level === 'error',
    )
    expect(errors).toHaveLength(1)
    const recovery = diags.find((d) => d.event === 'plugin-dep-recovery')
    expect(recovery?.level).toBe('info')
    expect(recovery?.pluginFiberUid).toBe(fiber.uid)
    expect(recovery?.serviceKeys).toEqual(['late-service'])
  })

  it('[AC-5] 服务撤走后该插件再次停摆，观察面再输出一条 error 诊断；卸载后去重状态不再含它的键', async () => {
    const ctx = new Context()
    const { diags, handle, clock } = attachWatcher(ctx)
    const fiber = ctx.plugin(pluginNeeding('flappy', 'revoked-service'))
    clock.advance(40)
    expect(
      diags.filter(
        (d) => d.event === 'plugin-dep-absence' && d.level === 'error',
      ),
    ).toHaveLength(1)

    const disposeProvider = ctx.reflect.provide('revoked-service', { v: 1 })
    await Promise.resolve()
    await Promise.resolve()
    expect(fiber.state).toBe(2)
    clock.advance(40)
    // 恢复已删去重键——白盒观测面确认
    expect(handle.dedupedKeysOf(fiber)).toBeUndefined()

    disposeProvider()
    // cordis 行为前置：提供者撤走后依赖方停回 state 0、uid 不变（2→5→0 异步落定）
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(fiber.state).toBe(0)
    clock.advance(40)
    handle.dispose()

    const errors = diags.filter(
      (d) => d.event === 'plugin-dep-absence' && d.level === 'error',
    )
    expect(errors).toHaveLength(2)
    expect(errors[1]?.pluginFiberUid).toBe(fiber.uid)
    expect(errors[1]?.serviceKeys).toEqual(['revoked-service'])
    expect(handle.dedupedKeysOf(fiber)).toEqual(['revoked-service'])
  })

  it('[AC-6] 重复触发事件（多次 provide 无关服务）不得重复发同一缺席', () => {
    const ctx = new Context()
    const { diags, handle, clock } = attachWatcher(ctx)
    ctx.plugin(pluginNeeding('deduped', 'once-service'))
    clock.advance(40)
    expect(
      diags.filter(
        (d) => d.event === 'plugin-dep-absence' && d.level === 'error',
      ),
    ).toHaveLength(1)

    // 首报之后多轮无关服务触发事件——去重后仍恰一条
    for (let i = 0; i < 3; i++) {
      const disposeNoise = ctx.reflect.provide(`unrelated-${i}`, { v: i })
      disposeNoise()
    }
    clock.advance(40)
    handle.dispose()

    const errors = diags.filter(
      (d) => d.event === 'plugin-dep-absence' && d.level === 'error',
    )
    expect(errors).toHaveLength(1)
    expect(errors[0]?.serviceKeys).toEqual(['once-service'])
  })

  it('[AC-恢复-子fiber] 运行期 ctx.inject 子 fiber：缺席报 warn，服务就绪后子 fiber 激活、窗口期满恰一条 info 零新增 warn', async () => {
    const ctx = new Context()
    const { diags, handle, clock } = attachWatcher(ctx)
    let subFiber: Fiber | undefined
    // 已激活插件 apply 内运行期 ctx.inject 等待子 fiber 服务 's'（未提供）
    ctx.plugin({
      name: 'host-plugin',
      apply: (hostCtx: Context): void => {
        subFiber = hostCtx.inject(['s'], () => {})
      },
    })
    await Promise.resolve()
    clock.advance(40)
    // 前置：子 fiber 缺席已被报为 warn
    const warns = diags.filter(
      (d) => d.event === 'plugin-dep-absence' && d.level === 'warn',
    )
    expect(warns).toHaveLength(1)
    expect(warns[0]?.pluginName).toBe('host-plugin')
    expect(warns[0]?.serviceKeys).toEqual(['s'])

    // 提供服务：子 fiber 激活（cordis 行为前置），窗口期满恢复派生发 info
    ctx.reflect.provide('s', { v: 1 })
    await Promise.resolve()
    await Promise.resolve()
    clock.advance(40)
    handle.dispose()

    const recoveries = diags.filter((d) => d.event === 'plugin-dep-recovery')
    expect(recoveries).toHaveLength(1)
    expect(recoveries[0]?.level).toBe('info')
    expect(recoveries[0]?.pluginName).toBe('host-plugin')
    expect(recoveries[0]?.serviceKeys).toEqual(['s'])
    expect(recoveries[0]?.message).toContain('host-plugin')
    expect(recoveries[0]?.message).toContain('已就绪')
    // 不再输出 warn：全程恰一条（就绪前那一条）
    expect(
      diags.filter(
        (d) => d.event === 'plugin-dep-absence' && d.level === 'warn',
      ),
    ).toHaveLength(1)
    expect(typeof subFiber?.uid).toBe('number')
    if (subFiber === undefined) throw new Error('子 fiber 未就绪')
    expect(handle.dedupedKeysOf(subFiber)).toBeUndefined()
  })

  it('[AC-去重-子fiber] 同一子 fiber 的同一缺席在多次事件后仍只输出一条 warn，message 含所属插件名与服务键', async () => {
    const ctx = new Context()
    const { diags, handle, clock } = attachWatcher(ctx)
    let subFiber: Fiber | undefined
    // 已激活插件 apply 内运行期 ctx.inject 等待子 fiber 服务（未提供）
    ctx.plugin({
      name: 'dedup-host',
      apply: (hostCtx: Context): void => {
        subFiber = hostCtx.inject(['absent-sub-key'], () => {})
      },
    })
    await Promise.resolve()
    clock.advance(40)
    const warns = diags.filter(
      (d) => d.event === 'plugin-dep-absence' && d.level === 'warn',
    )
    expect(warns).toHaveLength(1)
    expect(warns[0]?.pluginName).toBe('dedup-host')
    expect(warns[0]?.serviceKeys).toEqual(['absent-sub-key'])
    // message 含所属插件标识（匿名回调 fiber.name 取最近具名祖先）与服务键
    expect(warns[0]?.message).toContain('dedup-host')
    expect(warns[0]?.message).toContain('absent-sub-key')
    expect(warns[0]?.message).toContain('可降级')

    // 首报之后多轮无关事件触发（provide/revoke + 新插件构造）——去重后仍恰一条 warn
    for (let i = 0; i < 3; i++) {
      const disposeNoise = ctx.reflect.provide(`sub-noise-${i}`, { v: i })
      disposeNoise()
    }
    ctx.plugin(pluginNeeding('sub-noise-plugin', 'sub-noise-absent'))
    clock.advance(40)
    handle.dispose()

    expect(typeof subFiber?.uid).toBe('number')
    expect(
      diags.filter(
        (d) => d.event === 'plugin-dep-absence' && d.level === 'warn',
      ),
    ).toHaveLength(1)
    expect(typeof subFiber?.uid).toBe('number')
    if (subFiber === undefined) throw new Error('子 fiber 未就绪')
    expect(handle.dedupedKeysOf(subFiber)).toEqual(['absent-sub-key'])
  })

  it('[AC-卸载-恢复前] 已被报过缺席的插件在恢复前被卸载时，去抖窗口结束后零 info 诊断，且去重状态不再含它的键', async () => {
    const ctx = new Context()
    const { diags, handle, clock } = attachWatcher(ctx)
    const fiber = ctx.plugin(
      pluginNeeding('unloaded-before-recovery', 'gone-service'),
    )
    clock.advance(40)
    expect(
      diags.filter(
        (d) => d.event === 'plugin-dep-absence' && d.level === 'error',
      ),
    ).toHaveLength(1)
    // 前置：缺席已建立去重条目（白盒观测面确认在档）
    expect(handle.dedupedKeysOf(fiber)).toEqual(['gone-service'])

    await fiber.dispose()
    // 卸载事件静默删条目（按 fiber 对象身份）——白盒断言，不经观察面
    expect(handle.dedupedKeysOf(fiber)).toBeUndefined()

    clock.advance(40)
    handle.dispose()

    expect(diags.filter((d) => d.event === 'plugin-dep-recovery')).toHaveLength(
      0,
    )
    expect(
      diags.filter(
        (d) => d.event === 'plugin-dep-absence' && d.level === 'error',
      ),
    ).toHaveLength(1)
    expect(handle.dedupedKeysOf(fiber)).toBeUndefined()
  })

  it('[AC-重执行-去重] 观察面重挂载（重执行/重挂载径）后同一缺席不再重发：进程级去重状态保留', () => {
    const ctx = new Context()
    const fiber = ctx.plugin(
      pluginNeeding('remounted-dedup', 'remount-stable-key'),
    )
    // 第一观察面实例：报一次
    const first = attachWatcher(ctx)
    first.clock.advance(40)
    first.handle.dispose()
    expect(
      first.diags.filter(
        (d) => d.event === 'plugin-dep-absence' && d.level === 'error',
      ),
    ).toHaveLength(1)
    expect(first.handle.dedupedKeysOf(fiber)).toEqual(['remount-stable-key'])

    // 第二实例：同树重挂接（模拟 fiber 重执行/重挂载——同 fiber 对象、同 uid）
    const second = attachWatcher(ctx)
    second.clock.advance(40)
    second.handle.dispose()
    expect(
      second.diags.filter(
        (d) => d.event === 'plugin-dep-absence' && d.level === 'error',
      ),
    ).toHaveLength(0)
    // 全程（两个实例合计）同 uid 同服务键恰一组
    const all = [...first.diags, ...second.diags]
    expect(
      all.filter(
        (d) => d.event === 'plugin-dep-absence' && d.level === 'error',
      ),
    ).toHaveLength(1)
    expect(second.handle.dedupedKeysOf(fiber)).toEqual(['remount-stable-key'])
  })

  it('[AC-attached] 观察面每次挂载发一条带实例标记的 plugin-dep-watcher-attached 诊断（info）', () => {
    const ctx = new Context()
    const first = attachWatcher(ctx)
    first.clock.advance(40)
    first.handle.dispose()
    const attached = first.diags.filter(
      (d) => d.event === 'plugin-dep-watcher-attached',
    )
    expect(attached).toHaveLength(1)
    expect(attached[0]?.level).toBe('info')
    expect(attached[0]?.message).toContain('#')
    expect(attached[0]?.message.length).toBeGreaterThan(0)

    // 第二次挂载：再发恰一条，实例标记递增（message 不与首条相同）
    const second = attachWatcher(ctx)
    second.clock.advance(40)
    second.handle.dispose()
    const attached2 = second.diags.filter(
      (d) => d.event === 'plugin-dep-watcher-attached',
    )
    expect(attached2).toHaveLength(1)
    expect(attached2[0]?.level).toBe('info')
    expect(attached2[0]?.message).not.toBe(attached[0]?.message)
  })

  it('[AC-卸载-未报过] 从未报过缺席的插件被直接卸载后，推满去抖窗口零输出', async () => {
    const ctx = new Context()
    const { diags, handle, clock } = attachWatcher(ctx)
    const fiber = ctx.plugin(pluginNeeding('never-reported', 'never-missed'))
    // 不推初始窗口（未建立任何去重条目），直接卸载
    await fiber.dispose()

    clock.advance(40)
    handle.dispose()

    // attached 自报（进程级新增诊断面）之外零输出
    expect(
      diags.filter((d) => d.event !== 'plugin-dep-watcher-attached'),
    ).toHaveLength(0)
    expect(handle.dedupedKeysOf(fiber)).toBeUndefined()
  })

  it('[AC-payload-恢复] 恢复诊断经装配面（index 默认导出）发出时，payload 的 level/process/event 为精确值且字段齐全', async () => {
    const ctx = new Context()
    const captured: DiagEventPayload[] = []
    ctx.on('diag/log', (payload: DiagEventPayload) => {
      captured.push(payload)
    })
    ctx.plugin(pluginDepWatcher)
    const fiber = ctx.plugin(pluginNeeding('recover-payload', 'ghost-service'))
    // 缺席先行：等窗口期满报 error
    await new Promise((resolve) => setTimeout(resolve, 200))
    expect(
      captured.filter(
        (d) => d.event === 'plugin-dep-absence' && d.level === 'error',
      ),
    ).toHaveLength(1)

    ctx.reflect.provide('ghost-service', { v: 1 })
    await new Promise((resolve) => setTimeout(resolve, 200))

    const recovery = captured.find((d) => d.event === 'plugin-dep-recovery')
    expect(recovery?.level).toBe('info')
    expect(recovery?.process).toBe('main')
    expect(recovery?.event).toBe('plugin-dep-recovery')
    expect(recovery?.message).toContain('recover-payload')
    expect(recovery?.message).toContain(`(uid ${fiber.uid})`)
    expect(recovery?.message).toContain('ghost-service')
    expect(recovery?.pluginName).toBe('recover-payload')
    expect(recovery?.pluginFiberUid).toBe(fiber.uid)
    expect(recovery?.serviceKeys).toEqual(['ghost-service'])
    // 提供后不再重复输出 error
    expect(
      captured.filter(
        (d) => d.event === 'plugin-dep-absence' && d.level === 'error',
      ),
    ).toHaveLength(1)
  })

  it('[AC-多具名] 两个顶层插件缺同一个服务时，输出两条 error 诊断，各含一个插件标识', () => {
    const ctx = new Context()
    const { diags, handle, clock } = attachWatcher(ctx)
    const fiberA = ctx.plugin(pluginNeeding('plugin-alpha', 'shared-absent'))
    const fiberB = ctx.plugin(pluginNeeding('plugin-beta', 'shared-absent'))
    clock.advance(40)
    handle.dispose()

    const errors = diags.filter(
      (d) => d.event === 'plugin-dep-absence' && d.level === 'error',
    )
    expect(errors).toHaveLength(2)
    const names = errors.map((d) => d.pluginName).sort()
    expect(names).toEqual(['plugin-alpha', 'plugin-beta'])
    const uids = errors.map((d) => d.pluginFiberUid).sort()
    expect(uids).toEqual([fiberA.uid, fiberB.uid].sort())
    for (const d of errors) expect(d.serviceKeys).toEqual(['shared-absent'])
    // pluginName 各异 → uid 也各异（fiber 为去重单位）
    expect(new Set(errors.map((d) => d.pluginFiberUid)).size).toBe(2)
  })

  it('[AC-多匿名] 两个匿名顶层插件缺同一个服务时，输出两条 error 诊断，各含一个不同的 fiber.uid', () => {
    const ctx = new Context()
    const { diags, handle, clock } = attachWatcher(ctx)
    const fiberA = ctx.plugin(anonymousNeeding('shared-anon-absent'))
    const fiberB = ctx.plugin(anonymousNeeding('shared-anon-absent'))
    clock.advance(40)
    handle.dispose()

    const errors = diags.filter(
      (d) => d.event === 'plugin-dep-absence' && d.level === 'error',
    )
    expect(errors).toHaveLength(2)
    expect(new Set(errors.map((d) => d.pluginFiberUid)).size).toBe(2)
    // fiber.name 不参与去重：两个匿名顶层插件 fiber.name 相同（均回落 'root'）
    expect(fiberA.name).toBe('root')
    expect(fiberB.name).toBe('root')
    for (const d of errors) {
      expect(d.serviceKeys).toEqual(['shared-anon-absent'])
      expect(d.pluginName).toBe('root')
    }
  })

  it('[AC-payload] 缺席诊断经装配面（index 默认导出）发出时，payload 的 level/process/event 为精确值且字段齐全', async () => {
    const ctx = new Context()
    const captured: DiagEventPayload[] = []
    ctx.on('diag/log', (payload: DiagEventPayload) => {
      captured.push(payload)
    })
    ctx.plugin(pluginDepWatcher)
    ctx.plugin(pluginNeeding('payload-probe', 'ghost-service'))
    // index 装配面走缺省真实时钟（默认窗口 100ms）——等待窗口静默期满求值
    await new Promise((resolve) => setTimeout(resolve, 200))

    const absence = captured.find((d) => d.event === 'plugin-dep-absence')
    expect(absence?.level).toBe('error')
    expect(absence?.process).toBe('main')
    expect(absence?.event).toBe('plugin-dep-absence')
    expect(absence?.message).toContain('payload-probe')
    expect(absence?.pluginName).toBe('payload-probe')
    expect(typeof absence?.pluginFiberUid).toBe('number')
    expect(absence?.serviceKeys).toEqual(['ghost-service'])
  })

  it('[AC-9边界-窗口内到场] 缺席触发窗口后在窗口内提供服务（假时钟未推进），推满窗口输出 0 条 error 诊断', async () => {
    const ctx = new Context()
    const { diags, handle, clock } = attachWatcher(ctx)
    const fiber = ctx.plugin(pluginNeeding('late-arrival', 'arriving-service'))
    // 假时钟未推进——窗口仍在计时；窗口内提供服务（事件重置同一窗口）
    ctx.reflect.provide('arriving-service', { v: 1 })
    // cordis 行为前置：服务提供后该插件被激活
    await Promise.resolve()
    await Promise.resolve()
    expect(fiber.state).toBe(2)
    clock.advance(40)
    handle.dispose()

    expect(
      diags.filter(
        (d) => d.event === 'plugin-dep-absence' && d.level === 'error',
      ),
    ).toHaveLength(0)
    expect(diags.filter((d) => d.event === 'plugin-dep-recovery')).toHaveLength(
      0,
    )
  })

  it('[AC-9边界-未激活提供者] 提供者已加载但未激活（apply 未决停 state 1）时，依赖方仍被报缺席', async () => {
    const ctx = new Context()
    const { diags, handle, clock } = attachWatcher(ctx)
    // 探针 P4 手法：提供者依赖齐全但 apply 返回未决 promise，fiber 停在过渡态 1
    const providerFiber = ctx.plugin({
      name: 'slow-provider',
      inject: [],
      apply: (): Promise<never> => new Promise<never>(() => {}),
    })
    await Promise.resolve()
    await Promise.resolve()
    // 前置：提供者已加载但未激活
    expect(providerFiber.state).toBe(1)
    const dependentFiber = ctx.plugin(
      pluginNeeding('dependent', 'never-ready-service'),
    )
    clock.advance(40)
    handle.dispose()

    const errors = diags.filter(
      (d) => d.event === 'plugin-dep-absence' && d.level === 'error',
    )
    expect(errors).toHaveLength(1)
    expect(errors[0]?.pluginName).toBe('dependent')
    expect(errors[0]?.pluginFiberUid).toBe(dependentFiber.uid)
    expect(errors[0]?.serviceKeys).toEqual(['never-ready-service'])
  })

  it('[AC-9边界-零console] 观察面输出的每条诊断 event/level/message 均为非空字符串，且 console 三口零调用', () => {
    const consoleCalls: string[] = []
    const warnSpy = vi
      .spyOn(console, 'warn')
      .mockImplementation((first: string) => {
        consoleCalls.push(first)
      })
    const errorSpy = vi
      .spyOn(console, 'error')
      .mockImplementation((first: string) => {
        consoleCalls.push(first)
      })
    const logSpy = vi
      .spyOn(console, 'log')
      .mockImplementation((first: string) => {
        consoleCalls.push(first)
      })
    try {
      const ctx = new Context()
      const { diags, handle, clock } = attachWatcher(ctx)
      ctx.plugin(pluginNeeding('diag-shape', 'shape-absent'))
      clock.advance(40)
      handle.dispose()

      expect(diags.length).toBeGreaterThan(0)
      for (const d of diags) {
        expect(typeof d.event).toBe('string')
        expect(d.event.length).toBeGreaterThan(0)
        expect(typeof d.level).toBe('string')
        expect(d.level.length).toBeGreaterThan(0)
        expect(typeof d.message).toBe('string')
        expect(d.message.length).toBeGreaterThan(0)
      }
      expect(consoleCalls).toHaveLength(0)
      expect(warnSpy).not.toHaveBeenCalled()
      expect(errorSpy).not.toHaveBeenCalled()
      expect(logSpy).not.toHaveBeenCalled()
    } finally {
      vi.restoreAllMocks()
    }
  })

  it('[AC-过渡态-零诊断] 依赖全就绪、apply 返回未决 promise 的顶层插件停过渡态（state 1）时，去抖窗口结束后观察面零诊断', async () => {
    const ctx = new Context()
    const { diags, handle, clock } = attachWatcher(ctx)
    // 探针 P4 手法：inject 为空（依赖全部就绪）、apply 返回永未决 promise——fiber 停过渡态
    const pendingFiber = ctx.plugin({
      name: 'pending-plugin',
      inject: [],
      apply: (): Promise<never> => new Promise<never>(() => {}),
    })
    await Promise.resolve()
    await Promise.resolve()
    // 前置：fiber 已加载未激活，滞留过渡态 state 1
    expect(pendingFiber.state).toBe(1)
    clock.advance(40)
    handle.dispose()

    // 过渡态不属于缺席判定面——attached 自报之外零诊断
    expect(
      diags.filter((d) => d.event !== 'plugin-dep-watcher-attached'),
    ).toHaveLength(0)
  })

  it('[AC-故障自报二次失败] onDiag 注入为抛错替身、求值触发故障自报时，经 lib-diag console 兜底按级输出且载荷含 event 名与原始错误 message', () => {
    const consoleCalls: string[] = []
    const warnSpy = vi
      .spyOn(console, 'warn')
      .mockImplementation((first: string) => {
        consoleCalls.push(first)
      })
    try {
      const ctx = new Context()
      const clock = new FakeClock()
      const boom = new Error('onDiag-boom')
      const handle = attachPluginDepWatcher(ctx, {
        onDiag: () => {
          throw boom
        },
        windowMs: 40,
        clock,
        // 快照缝抛错 → 触发 reportWatcherError('snapshot') → onDiag 二次失败 → console 兜底
        snapshot: () => {
          throw new Error('snapshot-boom')
        },
      })
      clock.advance(40)
      handle.dispose()

      expect(warnSpy).toHaveBeenCalled()
      const lines = consoleCalls.filter((l) =>
        l.includes('plugin-dep-watcher-error'),
      )
      expect(lines.length).toBeGreaterThan(0)
      // 载荷（行形态）：event 名前缀 + phase + 原始错误 message——attach 与 snapshot
      // 两个 phase 的自报行各验一条
      for (const line of lines) {
        expect(line.startsWith('[plugin-dep-watcher-error]')).toBe(true)
      }
      const snapshotLine = lines.find((l) => l.includes('plugin-dep/snapshot'))
      expect(snapshotLine?.includes('snapshot-boom')).toBe(true)
      expect(snapshotLine?.includes('onDiag 兜底失败')).toBe(true)
      const attachLine = lines.find((l) => l.includes('plugin-dep/attach'))
      expect(attachLine?.includes(boom.message)).toBe(true)
    } finally {
      vi.restoreAllMocks()
    }
  })
})
