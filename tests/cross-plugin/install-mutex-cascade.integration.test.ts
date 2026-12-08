// 安装互斥守卫的卸载级联贯通（bug 9fb7496c 守卫部分——常驻回归守卫）：真实 cordis ctx
// 上 forge 与 solo 成员（task-loop）同装，INV-3 冲突组合恰一方激活、被拒一方零装配
// 副作用；激活方 fiber 卸载后其在场问询（forge/plugin-presence-query，bail）应答监听
// 随 fiber 级联摘除——问询无应答等同缺席，对方可复装（卸载级联闭环）。
// 两个发射方向各一条贯通（forge 问成员 / 成员问 forge），均经任务 6.1 扩展后的
// mountPlugins 夹具装载（真实插件装同一 cordis ctx；事件面/反射面 = cordis 本体）。
// 注入缝假体只注官方服务面（assemble.ts 既有名单），跨插件键一律不提供；
// 替身只落测试侧（spawn 驱动替身——本套件无循环启动用例，防真 spawn）。
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  cleanupTempRoots,
  mountPlugins,
  type FiberHandle,
  type Mounted,
} from './assemble.js'

vi.mock('../../plugins/task-loop/host/spawn/in-process-driver.js', () => ({
  createInProcessDriverSpawn: () => async () => ({
    workerSessionId: 'worker-1',
    result: Promise.resolve({ stopReason: 'end_turn', output: 'done' }),
    dispose: async () => {},
  }),
}))

const PRESENCE_QUERY = 'forge/plugin-presence-query'

afterEach(() => {
  cleanupTempRoots()
})

/** ctx.bail 取数口（夹具 CtxFace 不含 bail——onCtx 捕获 ctx 后绑接收者绑定） */
function bailOf(mounted: Mounted): (plugin: string) => unknown {
  const ctx = mounted.ctx as unknown as {
    bail?: (event: string, payload: unknown) => unknown
  }
  expect(ctx.bail, 'cordis 本体 bail 在场').toBeTypeOf('function')
  return (plugin: string) => ctx.bail!(PRESENCE_QUERY, { plugin })
}

/** fiber 句柄卸载（夹具 fibers 存的是 plugin thenable——真实句柄，含 dispose） */
async function disposeFiber(fiber: Promise<unknown>): Promise<void> {
  const handle = (await fiber) as FiberHandle
  handle.dispose()
  await new Promise((r) => setTimeout(r, 0))
}

/** 冲突装载采集面：装载抛错返回错误（INV-3 loud-fail 断言锚） */
async function loadError(load: () => Promise<unknown>): Promise<Error> {
  return Promise.resolve(load()).then(
    () => {
      throw new Error('预期 INV-3 拒载抛错，实际激活成功')
    },
    (cause: unknown) => cause as Error,
  )
}

/**
 * 延后装形态的占位 fiber promise 只承 await 语义——拒载后 mountTaskLoopLater 采集
 * 同一 rejection，占位侧必须提前挂 handler 吞掉，否则 vitest 记 unhandled rejection。
 * （须在触发拒载装载之前挂——rejection 探测早于装载 promise 链 resolve。）
 */
function swallowPlaceholder(fibers: Mounted['fibers']): void {
  void Promise.resolve(fibers.taskLoop).catch(() => {})
}

describe('安装互斥守卫的卸载级联（forge ↔ solo 成员双向）', () => {
  it('方向 A（forge 问成员）：forge 先装激活 → task-loop 后装 INV-3 拒载零副作用；forge fiber 卸载 → 问询无应答（缺席）→ task-loop 复装成功', async () => {
    const mounted = await mountPlugins({
      withSpec: false,
      taskLoopInstall: 'deferred',
      parties: { forge: true },
    })
    const ask = bailOf(mounted)
    swallowPlaceholder(mounted.fibers)

    // 先装方激活自证：forge 应答面在位（{ present: true }）
    expect(ask('@dsh-forge/forge')).toEqual({ present: true })

    // 冲突方向 A 贯通：task-loop 后装问询 forge 在场 → INV-3 拒载
    const conflict = await loadError(() => mounted.mountTaskLoopLater!())
    expect(conflict.message).toMatch(/INV-3.*安装互斥/s)

    // 被拒一方零装配副作用：tools.register 计数 0（forge 自身零工具，task-loop 拒于装配前）
    expect(mounted.registered.length, '被拒方零装配副作用').toBe(0)

    // 卸载级联：forge fiber 卸载 → 应答监听级联摘除——双方问询均无应答（等同缺席）
    await disposeFiber(mounted.fibers.forge!)
    expect(ask('@dsh-forge/forge'), 'forge 卸载后问询无应答').toBeUndefined()

    // 缺席放行：task-loop 复装成功，激活自证 + 装配副作用在案
    await mounted.mountTaskLoopLater!()
    expect(ask('task-loop')).toEqual({ present: true })
    expect(mounted.registered.length, '复装方工具族注册').toBeGreaterThan(0)

    await mounted.dispose()
  })

  it('方向 B（成员问 forge）：task-loop 先装激活 → forge 后装 INV-3 拒载零增量副作用；task-loop fiber 卸载 → 问询无应答（缺席）→ forge 复装成功', async () => {
    const mounted = await mountPlugins({
      withSpec: false,
      deferredParties: ['forge'],
    })
    const ask = bailOf(mounted)

    // 先装方激活自证：task-loop 应答面在位
    expect(ask('task-loop')).toEqual({ present: true })
    const registeredBefore = mounted.registered.length
    expect(registeredBefore, '先装方工具族已注册').toBeGreaterThan(0)

    // 冲突方向 B 贯通：forge 后装问询 task-loop 在场 → INV-3 拒载（报文指名成员）
    const conflict = await loadError(() => mounted.mountPartyLater!('forge'))
    expect(conflict.message).toMatch(/INV-3.*安装互斥/s)
    expect(conflict.message).toContain('task-loop')

    // 被拒一方零装配副作用：注册清单零增量（forge 拒于任何装配副作用之前）
    expect(mounted.registered.length, '被拒方零装配副作用').toBe(
      registeredBefore,
    )
    // forge 拒载不留应答面（冲突 throw 不留监听）
    expect(ask('@dsh-forge/forge')).toBeUndefined()

    // 卸载级联：task-loop fiber 卸载 → 应答监听级联摘除——问询无应答（等同缺席）
    await disposeFiber(mounted.fibers.taskLoop)
    expect(ask('task-loop'), 'task-loop 卸载后问询无应答').toBeUndefined()

    // 缺席放行：forge 复装成功，激活自证
    await mounted.mountPartyLater!('forge')
    expect(ask('@dsh-forge/forge')).toEqual({ present: true })

    await mounted.dispose()
  })
})
