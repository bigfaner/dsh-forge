// forgeWorkbench 服务键贯通（plugin-interaction-contract M4 盘点补齐——基线 service-key
// 唯一条目）。双插件行：真实 cordis Context 上提供方 = project ui 真实装配面
// （registerOverviewDockFace——基线 producer 调用点，经 lib-ui provideWorkbenchBridge
// 带身份判别登记 project 真桥 createWorkbenchBridge），消费方 = task-loop ui 真实装配面
// （registerDockTabsFace——基线 consumer 调用点，inject 递 lib-ui 订阅助手 store）。
// 发起方真实动作：经契约写面 writeWorkbenchBridge 写任务聚焦 → 消费方 store 快照可观察
// 桥载荷（taskFocus 类型键 + nonce 单调）。不以替身代替任一方（桥 = project 真桥非手造）。
// 载荷类型核对（M4 载荷类型审计任务 4）：消费方观察到的快照段（overview / taskFocus）显式
// 赋给 lib 单源契约类型变量（ForgeOverviewContext / ForgeTaskFocus——零断言直赋，契约
// 字段增删或形态漂移即 tsc 红），运行期 toEqual 逐字断言键集合与必填字段形态。
// 降级面：提供方缺席时 store 快照 undefined、写入丢弃返 false（消费方降级不报错）。
import { describe, expect, it } from 'vitest'
import type { Context } from '../../plugins/spec/node_modules/@deepseek-ai/cordis'
// lib-ui 单源取面/写面（lib-ui 未链入根 node_modules——测试经源码相对路径直引）
import {
  writeWorkbenchBridge,
  type ForgeOverviewContext,
  type ForgeTaskFocus,
  type ForgeWorkbenchBridge,
  type WorkbenchBridgeStore,
} from '../../lib/ui/src/workbench-service.js'
import { registerOverviewDockFace } from '../../plugins/project/ui/overview-dock-face.js'
import { registerDockTabsFace } from '../../plugins/task-loop/ui/dock-tabs-face.js'
import type { LocaleServiceFace } from '../../plugins/task-loop/ui/official-seams.js'
import type {
  KeyedSectionComponent,
  KeyedSectionRegisterOptions,
  SectionSlotsFace,
  SectionSlotsFace as ProjectSectionSlotsFace,
} from '../../lib/ui/src/keyed-section-component.js'
import { SIDEBAR_RIGHT_PANE_TAB_SLOT } from '../../plugins/task-loop/ui/official-seams.js'

// cordis 取自 plugins/spec 自带依赖（assemble.ts 同径——仓根无 @deepseek-ai/cordis 直依赖）
const cordisUrl = new URL(
  '../../plugins/spec/node_modules/@deepseek-ai/cordis/lib/index.js',
  import.meta.url,
).href

/** cordis Context 消费子面镜像（本套件消费成员：get / on / dispose——服务值域收窄至桥） */
type AnyCtx = {
  get(name: string): ForgeWorkbenchBridge | undefined
  on(event: string, listener: (...args: never[]) => void): () => boolean
  dispose?(): Promise<void>
}

async function newCtx(): Promise<AnyCtx> {
  const { Context } = (await import(cordisUrl)) as { Context: new () => AnyCtx }
  return new Context()
}

function fakeLocale(): LocaleServiceFace {
  return { register: () => () => {}, bind: () => (key: string) => key }
}

/** slots 同型假体（register options 全量捕获——overview-bridge-converge 同构） */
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
    inject: (_key: string, cb: () => (() => void) | undefined) => {
      cb()
      return () => {}
    },
    register: (
      options: KeyedSectionRegisterOptions,
      component: KeyedSectionComponent,
    ) => {
      registered.push({ options, component })
      return () => {}
    },
  }
}

/** project 侧 slots 假体（lib-ui 单源签名——registerOverviewDockFace 消费面） */
function projectSlots(): ProjectSectionSlotsFace {
  return {
    inject: (_key, cb) => {
      cb()
      return () => {}
    },
    register: (_options, _component) => () => {},
  }
}

/** 消费方 ctx 窄面：forgeWorkbench 服务键 get 直通真 cordis Context（服务键注册表真身），
 *  on 直通 cordis internal/service 事件面（订阅助手桥缺席/换代重探——事件驱动），
 *  sidebarRightTabs 假体（本套件只验桥贯通，非页型注册）——overview-bridge-converge 同构。 */
function consumerCtxFace(root: AnyCtx): Context {
  const face = {
    get: (name: string) =>
      name === 'sidebarRightTabs'
        ? { register: () => () => {} }
        : root.get(name),
    on: (event: string, listener: (...args: never[]) => void) =>
      root.on(event, listener),
    effect: () => undefined,
  }
  return face as Pick<Context, 'get' | 'on'> as Context
}

/** 单装形态注册 → 取概览 body 的 inject 载荷（bridgeStore 取证面——消费方真实装配） */
function taskLoopBridgeStore(root: AnyCtx): WorkbenchBridgeStore {
  const slots = capturingSlots()
  registerDockTabsFace(consumerCtxFace(root), slots, fakeLocale())
  const body = slots.registered.find(
    (row) =>
      row.options['name'] === SIDEBAR_RIGHT_PANE_TAB_SLOT &&
      row.options['key'] === 'dswf-overview',
  )
  expect(body, 'task-loop 概览 body 未落座').not.toBeUndefined()
  const payload = (
    body!.options['inject'] as () => {
      bridgeStore?: WorkbenchBridgeStore
    }
  )()
  expect(payload.bridgeStore, 'inject 未递订阅助手 store').toBeTypeOf('object')
  // inject 载荷里的 bridgeStore = lib-ui 订阅助手 store 本体（消费方唯一订阅入口）
  return payload.bridgeStore as WorkbenchBridgeStore
}

describe('forgeWorkbench 服务键贯通（真实 cordis Context——project 真桥 provide × task-loop 真面订阅）', () => {
  it('project 真实装配登记真桥 → task-loop 消费面 store 订阅取到同一桥 → 契约写面写入 → 消费方观察到 taskFocus 载荷', async () => {
    const ctx = await newCtx()
    try {
      // 提供方真实动作：project ui 装配面整面注册（桥登记在其装配序内真实发生）
      registerOverviewDockFace(
        ctx as Parameters<typeof registerOverviewDockFace>[0],
        projectSlots(),
      )
      const provided = ctx.get('forgeWorkbench')
      expect(provided, 'project 真桥未登记到 forgeWorkbench 服务键').not.toBe(
        undefined,
      )
      if (provided === undefined)
        throw new Error('类型收窄（expect 不窄化——测试类型门）')
      // 编译期核对：消费方观察到的快照段赋给 lib 单源契约类型变量
      const overview: ForgeOverviewContext = provided.getSnapshot().overview
      expect(overview).toEqual({
        projectId: null,
        workspaceId: null,
      })

      // 消费方真实装配：task-loop dock-tabs face 订阅助手 store
      const store = taskLoopBridgeStore(ctx)
      const off = store.subscribe(() => {})
      // 取到的是 project 真桥本体（同一引用——非替身）
      expect(store.getSnapshot()).toBe(provided)

      // 发起方真实动作：契约写面 writeWorkbenchBridge 写任务聚焦
      const written = writeWorkbenchBridge(ctx, (bridge) => {
        bridge.openTaskFocus({ taskId: 't-1', featureSlug: 'feat-a' })
      })
      expect(written).toBe(true)

      // 消费方可观察结果：store 快照携带桥载荷（类型键 + nonce 单调判据）——
      // 编译期核对：taskFocus 赋给 lib 单源 ForgeTaskFocus 类型变量
      const snap = store.getSnapshot()!.getSnapshot()
      expect(snap.taskFocus).not.toBeNull()
      const focus: ForgeTaskFocus = snap.taskFocus!
      expect(focus).toEqual({
        taskId: 't-1',
        featureSlug: 'feat-a',
        nonce: 1,
      })
      off()
    } finally {
      await ctx.dispose?.()
    }
  })

  it('提供方缺席：store 快照 undefined、契约写面丢弃返 false（消费方降级不报错）', async () => {
    const ctx = await newCtx()
    try {
      const store = taskLoopBridgeStore(ctx)
      const off = store.subscribe(() => {})
      expect(store.getSnapshot()).toBeUndefined()
      expect(
        writeWorkbenchBridge(ctx, (bridge) => {
          bridge.openTaskFocus({ taskId: 't-2', featureSlug: 'feat-b' })
        }),
      ).toBe(false)
      off()
    } finally {
      await ctx.dispose?.()
    }
  })
})
