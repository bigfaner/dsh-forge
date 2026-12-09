// 工作台桥取面与登记语义（plugin-interaction-contract M3——spec Goal 3 AC 3.1）：
// 真实 cordis Context 组装 lib-ui 取面/登记/订阅助手，替身只有桥对象本身（手造普通
// 对象，最小桥面 = 一个读法一个写法）。覆盖四种规定情形 + 提供方后装载 + 订阅助手
// 换代收敛与缺席降级 + 失效桥写入 warn 诊断。
// 提供方登记/注销口径 = 真实 fiber：提供方以插件对象装入（apply 内登记，随
// project ui 半装配），fiber 卸载即 cordis 真实注销路径。
import { Context } from '@deepseek-ai/cordis'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  confirmWorkbenchBridgeLive,
  createWorkbenchBridgeStore,
  FORGE_WORKBENCH_SERVICE,
  provideWorkbenchBridge,
  workbenchBridgeOf,
  writeWorkbenchBridge,
  type ForgeWorkbenchBridge,
  type ForgeWorkbenchSnapshot,
  type WorkbenchDiag,
} from './workbench-service.js'

/** 手造最小桥替身（读面 = 快照引用；写面 = 覆写快照并同步通知） */
function makeBridge(tag: string): ForgeWorkbenchBridge {
  let snapshot: ForgeWorkbenchSnapshot = {
    overview: { projectId: null, workspaceId: null },
    taskFocus: null,
    drawerTaskId: null,
    transitionFocus: null,
  }
  const listeners = new Set<() => void>()
  const notify = (): void => {
    for (const listener of listeners) listener()
  }
  return {
    subscribe(listener: () => void): () => void {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    getSnapshot: () => snapshot,
    setOverviewContext(context: ForgeWorkbenchSnapshot['overview']): void {
      snapshot = { ...snapshot, overview: context }
      notify()
    },
    openTaskFocus: vi.fn(),
    openTaskDrawer: vi.fn(),
    closeTaskDrawer: vi.fn(),
    openTaskTransition: vi.fn(),
    // 替身身份标签（仅供测试断言引用归属，非生产字段）
    ...({ tag } as object),
  } as ForgeWorkbenchBridge
}

/** 提供方插件对象（真机 project ui 半同构：apply 装配期内经登记助手登记桥） */
function providerPluginOf(
  bridge: ForgeWorkbenchBridge,
  diag?: WorkbenchDiag,
): {
  apply: (scope: Context) => void
} {
  return {
    apply: (scope: Context): void => {
      provideWorkbenchBridge(scope, () => bridge, diag)
    },
  }
}

const cleanups: Array<() => Promise<void> | void> = []
afterEach(async () => {
  for (const cleanup of cleanups.splice(0)) await cleanup()
})

/** 提供方 fiber 装入（等待 ACTIVE），返回 fiber 卸载缝 */
async function mountProvider(
  root: Context,
  bridge: ForgeWorkbenchBridge,
): Promise<() => Promise<void>> {
  const fiber = await root.plugin(providerPluginOf(bridge))
  return async () => {
    await fiber.dispose()
  }
}

describe('取面函数与登记语义（真实 cordis Context 组装）', () => {
  it('情形一：登记后取到——提供方 fiber 登记，消费方取面返回同一引用', async () => {
    const root = new Context()
    const bridge = makeBridge('p1')
    cleanups.push(await mountProvider(root, bridge))
    expect(FORGE_WORKBENCH_SERVICE).toBe('forgeWorkbench')
    expect(workbenchBridgeOf(root)).toBe(bridge)
  })

  it('情形二：提供方缺席降级——未登记时取面返回 undefined，不抛', () => {
    const root = new Context()
    expect(workbenchBridgeOf(root)).toBeUndefined()
  })

  it('情形三：重复登记复用——同名已登记且属存活实例时复用、不二次登记、不抛', async () => {
    const root = new Context()
    const first = makeBridge('p1')
    cleanups.push(await mountProvider(root, first))
    const second = makeBridge('p2')
    // 复用分支：返回值与首次引用同一（复用），登记面未被替换
    expect(provideWorkbenchBridge(root, () => second).bridge).toBe(first)
    expect(workbenchBridgeOf(root)).toBe(first)
    // 标识不可枚举：不进键枚举面
    expect(Object.keys(first)).not.toContain('__forgeWorkbenchOwnerId')
  })

  it('bug e1cb1993：并立双实例命中复用分支——diag 收到一条 warn（本实例不持有注销责任）', async () => {
    const root = new Context()
    const diag = vi.fn<WorkbenchDiag>()
    // 并立双实例装配方法（可复现依据）：对同一 root 以插件对象二次 root.plugin
    // 装入新 provider，旧 fiber 不 dispose——两提供方 fiber 并立存活，第二例
    // 装配期现查命中第一例的存活登记（真实 project ui 半热更新窗口形态）。
    const fiber1 = await root.plugin(providerPluginOf(makeBridge('p1'), diag))
    const fiber2 = await root.plugin(providerPluginOf(makeBridge('p2'), diag))
    expect(diag).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        level: 'warn',
        event: 'forge/workbench',
        message: expect.stringContaining('不持有注销责任'),
      }),
    )
    await fiber2.dispose()
    await fiber1.dispose()
  })

  it('情形四：提供方注销后取不到——fiber 卸载（真实注销路径）后返回 undefined，不抛', async () => {
    const root = new Context()
    const bridge = makeBridge('p1')
    const unload = await mountProvider(root, bridge)
    expect(workbenchBridgeOf(root)).toBe(bridge)
    await unload()
    expect(workbenchBridgeOf(root)).toBeUndefined()
  })

  it('提供方后装载——先消费后登记，下一次取面即取到，不需要重新挂载', async () => {
    const root = new Context()
    expect(workbenchBridgeOf(root)).toBeUndefined()
    const late = makeBridge('late')
    cleanups.push(await mountProvider(root, late))
    expect(workbenchBridgeOf(root)).toBe(late)
  })

  it('登记方 dispose 失效身份标识后，后续装配不再复用该桥', async () => {
    const root = new Context()
    const first = makeBridge('p1')
    const registration = provideWorkbenchBridge(root, () => first)
    registration.dispose()
    // 标识已失效（置空）且登记已注销：重新登记不命中复用分支
    const second = makeBridge('p2')
    expect(provideWorkbenchBridge(root, () => second).bridge).toBe(second)
    expect(workbenchBridgeOf(root)).toBe(second)
    registration.dispose() // 幂等：二次 dispose 不抛
  })
})

describe('订阅助手（真实 cordis Context 组装）', () => {
  const sleep = (ms: number): Promise<void> =>
    new Promise((resolve) => setTimeout(resolve, ms))

  it('换代收敛——提供方换代后消费方收敛到新桥，新桥订阅驱动快照变更', async () => {
    const root = new Context()
    const store = createWorkbenchBridgeStore(root)
    const onChange = vi.fn()
    cleanups.push(store.subscribe(onChange))

    const b1 = makeBridge('b1')
    const unload1 = await mountProvider(root, b1)
    expect(store.getSnapshot()).toBe(b1)

    // 换代：旧登记注销（同作用域同名不可并存——先卸旧 fiber）→ 新提供方新桥，
    // 服务登记/注销事件现查引用变化即退旧订新
    await unload1()
    const b2 = makeBridge('b2')
    const unload2 = await mountProvider(root, b2)
    expect(store.getSnapshot()).toBe(b2)

    // 新桥自身订阅驱动快照变更
    const before = onChange.mock.calls.length
    b2.setOverviewContext({ projectId: 'proj', workspaceId: null })
    await sleep(0)
    expect(onChange.mock.calls.length).toBeGreaterThan(before)
    await unload2()
  })

  it('桥缺席降级——订阅期间桥缺席不抛、getSnapshot 返回 undefined；桥出现即收敛', async () => {
    const root = new Context()
    const store = createWorkbenchBridgeStore(root)
    const onChange = vi.fn()
    cleanups.push(store.subscribe(onChange))

    expect(store.getSnapshot()).toBeUndefined() // 缺席降级，不抛
    expect(onChange).not.toHaveBeenCalled()

    const late = makeBridge('late')
    const unload = await mountProvider(root, late)
    expect(store.getSnapshot()).toBe(late)
    expect(onChange).toHaveBeenCalled()
    await unload()
  })
})

describe('bug 24d1f26e：订阅助手经 internal/service 收敛，零定时器探针', () => {
  it('桥后装载——登记事件同步收敛，订阅期间不启动 setInterval', async () => {
    const root = new Context()
    const setIntervalSpy = vi.spyOn(globalThis, 'setInterval')
    try {
      const store = createWorkbenchBridgeStore(root)
      cleanups.push(store.subscribe(() => {}))
      expect(store.getSnapshot()).toBeUndefined()
      const late = makeBridge('late')
      await mountProvider(root, late)
      expect(store.getSnapshot()).toBe(late) // 不等重探周期
      expect(setIntervalSpy).not.toHaveBeenCalled()
    } finally {
      setIntervalSpy.mockRestore()
    }
  })

  it('提供方卸载——注销事件同步降级 undefined', async () => {
    const root = new Context()
    const bridge = makeBridge('p1')
    const unload = await mountProvider(root, bridge)
    const store = createWorkbenchBridgeStore(root)
    cleanups.push(store.subscribe(() => {}))
    expect(store.getSnapshot()).toBe(bridge)
    await unload()
    expect(store.getSnapshot()).toBeUndefined() // 不等重探周期
  })
})

describe('写面诊断（diag 缝注入替身——不直落 console）', () => {
  it('桥缺席写入：丢弃、返回 false、经注入缝留 warn 诊断', () => {
    const root = new Context()
    const diag = vi.fn<WorkbenchDiag>()
    const applied = writeWorkbenchBridge(
      root,
      (bridge) => {
        bridge.closeTaskDrawer()
      },
      diag,
    )
    expect(applied).toBe(false)
    expect(diag).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ level: 'warn', event: 'forge/workbench' }),
    )
  })

  it('向已失效的桥写入：自检拒绝、留 warn 诊断', async () => {
    const root = new Context()
    const bridge = makeBridge('stale')
    const unload = await mountProvider(root, bridge)
    await unload()
    const diag = vi.fn<WorkbenchDiag>()
    expect(confirmWorkbenchBridgeLive(root, bridge, diag)).toBe(false)
    expect(diag).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ level: 'warn', event: 'forge/workbench' }),
    )
  })
})
