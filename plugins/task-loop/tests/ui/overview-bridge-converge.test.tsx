// 概览 seat 桥订阅收敛（plugin-interaction-contract M3 任务 4——订阅收敛到订阅助手）：
// OverviewSeat 不再挂载期取一次桥并长期持有——inject 递 lib-ui 订阅助手 store，组件
// useSyncExternalStore 直订；真实 cordis Context 作服务键注册表（替身只有桥对象本身），
// 覆盖：提供方后装载 → 下一次取面取到桥；换代 → 收敛到新桥；卸载 → 降级 undefined；
// SSR 首帧 projectId 取自 store 快照（降级 = 「无任务数据」文案）。
import { Context } from '@deepseek-ai/cordis'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { registerDockTabsFace, OverviewSeat } from '../../ui/dock-tabs-face.js'
import {
  provideWorkbenchBridge,
  type ForgeWorkbenchBridge,
  type ForgeWorkbenchSnapshot,
  type WorkbenchBridgeStore,
} from '@dsh-forge/lib-ui/workbench-service'
import type {
  KeyedSectionComponent,
  KeyedSectionRegisterOptions,
  SectionSlotsFace,
} from '@dsh-forge/lib-ui/keyed-section-component'
import { SIDEBAR_RIGHT_PANE_TAB_SLOT } from '../../ui/official-seams.js'
import type { LocaleServiceFace } from '../../ui/official-seams.js'

/** 手造最小桥替身（读面 = 快照；写面最小——本套件只消费读面） */
function makeBridge(projectId: string | null): ForgeWorkbenchBridge {
  let snapshot: ForgeWorkbenchSnapshot = {
    overview: { projectId, workspaceId: null },
    taskFocus: null,
    drawerTaskId: null,
    transitionFocus: null,
  }
  const listeners = new Set<() => void>()
  return {
    subscribe(listener: () => void): () => void {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    getSnapshot: () => snapshot,
    setOverviewContext(overview: ForgeWorkbenchSnapshot['overview']): void {
      snapshot = { ...snapshot, overview }
      for (const listener of listeners) listener()
    },
    openTaskFocus: () => {},
    openTaskDrawer: () => {},
    closeTaskDrawer: () => {},
    openTaskTransition: () => {},
  }
}

/** slots 同型假体（register options 全量捕获——inject face 取证面） */
function capturingSlots(): SectionSlotsFace & {
  registered: {
    options: KeyedSectionRegisterOptions
    component: KeyedSectionComponent
  }[]
} {
  const registered: {
    options: KeyedSectionRegisterOptions
    component: KeyedSectionComponent
  }[] = []
  return {
    registered,
    inject: (_key, cb) => {
      cb()
      return () => {}
    },
    register: (options, component) => {
      registered.push({
        options,
        component,
      })
      return () => {}
    },
  }
}

function fakeLocale(): LocaleServiceFace {
  return { register: () => () => {}, bind: () => (key: string) => key }
}

/**
 * ctx 假体：forgeWorkbench 服务键 get 直通真 cordis Context（服务键注册表真身），
 * sidebarRightTabs / effect 同 dock-tabs-dual-form 假体形态；on 直通真 cordis
 * 事件面（internal/service 登记事件驱动收敛）。
 */
function fakeCtx(root: Context): Context {
  const handler: ProxyHandler<Context> = {
    get(_target, key) {
      if (key === 'on')
        return (event: 'internal/service', listener: (name: string) => void) =>
          root.on(event, listener)
      if (key === 'get')
        return (name: string) =>
          name === 'sidebarRightTabs'
            ? { register: () => () => {} }
            : root.get(name)
      if (key === 'effect') return () => undefined
      return undefined
    },
  }
  return new Proxy({} as Context, handler)
}

function bridgeStoreOf(
  payload: Record<never, never> | undefined,
): WorkbenchBridgeStore | undefined {
  if (payload === undefined) return undefined
  const holder = payload as { bridgeStore?: WorkbenchBridgeStore }
  const store = holder.bridgeStore
  if (store === undefined) return undefined
  if (
    typeof store.getSnapshot !== 'function' ||
    typeof store.subscribe !== 'function'
  )
    return undefined
  return store
}

/** 单装形态注册 → 取概览 body 的 inject 载荷（bridgeStore 取证） */
function overviewInjectPayload(root: Context): {
  bridgeStore: WorkbenchBridgeStore
} {
  const slots = capturingSlots()
  registerDockTabsFace(fakeCtx(root), slots, fakeLocale())
  const body = slots.registered.find(
    (row) =>
      row.options.name === SIDEBAR_RIGHT_PANE_TAB_SLOT &&
      row.options.key === 'dswf-overview',
  )
  expect(body, '单装形态概览 body 未落座').not.toBeUndefined()
  const store = bridgeStoreOf(body!.options.inject?.())
  expect(store, 'inject 未递订阅助手 store').not.toBeUndefined()
  return { bridgeStore: store! }
}

/** 提供方 fiber 装入（真机 project ui 半同构——apply 期内登记桥），返回卸载缝 */
async function mountProvider(
  root: Context,
  bridge: ForgeWorkbenchBridge,
): Promise<() => Promise<void>> {
  const fiber = await root.plugin({
    apply: (scope: Context): void => {
      provideWorkbenchBridge(scope, () => bridge)
    },
  })
  return async () => {
    await fiber.dispose()
  }
}

describe('概览 seat 桥订阅收敛（订阅助手 store）', () => {
  it('提供方后装载——store 订阅期间桥后到，下一次取面即取到（无需重挂载）', async () => {
    const root = new Context()
    const { bridgeStore } = overviewInjectPayload(root)
    const off = bridgeStore.subscribe(() => {})
    expect(bridgeStore.getSnapshot()).toBeUndefined() // 先消费：桥缺席降级
    const unload = await mountProvider(root, makeBridge('p-late'))
    // internal/service 登记事件同步收敛（bug 24d1f26e：轮询探针退役）
    expect(bridgeStore.getSnapshot()?.getSnapshot().overview.projectId).toBe(
      'p-late',
    )
    off()
    await unload()
  })

  it('提供方换代——旧 fiber 卸载 + 新提供方新桥，store 收敛到新桥', async () => {
    const root = new Context()
    const unload1 = await mountProvider(root, makeBridge('p-1'))
    const { bridgeStore } = overviewInjectPayload(root)
    const off = bridgeStore.subscribe(() => {})
    expect(bridgeStore.getSnapshot()?.getSnapshot().overview.projectId).toBe(
      'p-1',
    )
    await unload1()
    const unload2 = await mountProvider(root, makeBridge('p-2'))
    expect(bridgeStore.getSnapshot()?.getSnapshot().overview.projectId).toBe(
      'p-2',
    )
    off()
    await unload2()
  })

  it('提供方卸载——store 降级 undefined 快照，不抛', async () => {
    const root = new Context()
    const unload = await mountProvider(root, makeBridge('p-1'))
    const { bridgeStore } = overviewInjectPayload(root)
    const off = bridgeStore.subscribe(() => {})
    expect(bridgeStore.getSnapshot()).not.toBeUndefined()
    await unload()
    expect(bridgeStore.getSnapshot()).toBeUndefined()
    off()
  })

  it('SSR 首帧——projectId 取自 store 快照；桥缺席 = 「无任务数据」降级呈现', async () => {
    const root = new Context()
    const unload = await mountProvider(root, makeBridge('p-ssr'))
    const { bridgeStore } = overviewInjectPayload(root)
    const off = bridgeStore.subscribe(() => {})
    const withBridge = renderToStaticMarkup(
      <OverviewSeat bridgeStore={bridgeStore} />,
    )
    expect(withBridge).toContain('p-ssr')
    off()
    const noBridge = renderToStaticMarkup(<OverviewSeat />)
    expect(noBridge).toContain('任务概览')
    await unload()
  })
})
