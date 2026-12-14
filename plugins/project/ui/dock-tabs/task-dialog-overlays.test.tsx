// 任务弹窗/转移对话框挂载面（无壳官方宿主自挂载）单测——桥受控三相位：
// 关闭零挂载 / drawerTaskId 在场挂载弹窗壳 / closeTaskDrawer 卸载；transitionFocus → 对话框；
// 本地桥不登记服务键（knowledge/task-loop 经 forgeWorkbench 服务键取桥——零冒充）。
// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from 'vitest'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import type { ForgeWorkbenchBridge } from '@dsh-forge/lib-ui/workbench-service'
import type { ForgeRpcClient, RpcClientFactory } from './rpc-channels.js'
import { detailFixture } from './overview/drawer/detail-model.test.js'
import { TaskDialogOverlays } from './dock-tabs.js'
import {
  createWorkbenchBridge,
  initialOverviewContext,
} from './bridge-mirror.js'

let root: Root | undefined
let host: HTMLElement | undefined

afterEach(async () => {
  if (root !== undefined) {
    await act(async () => {
      root!.unmount()
    })
  }
  host?.remove()
  root = undefined
  host = undefined
})

/** 详情替身 client（tasks.detail 命中即回——弹窗/对话框装载数据源） */
function detailClient(): RpcClientFactory {
  const client = Object.assign({} as ForgeRpcClient, {
    tasks: {
      detail: () =>
        Promise.resolve(
          detailFixture({ allowedTransitions: ['blocked', 'skipped'] }),
        ),
    },
  })
  return () => client
}

async function mount(
  bridge: ForgeWorkbenchBridge,
  overview = initialOverviewContext(),
): Promise<HTMLElement> {
  host = document.createElement('div')
  document.body.appendChild(host)
  root = createRoot(host)
  await act(async () => {
    root!.render(
      <TaskDialogOverlays
        bridge={bridge}
        overview={overview}
        makeClient={detailClient()}
      />,
    )
  })
  return host
}

async function settle(): Promise<void> {
  await act(async () => {
    await Promise.resolve()
  })
}

describe('TaskDialogOverlays（桥 drawerTaskId / transitionFocus 受控挂载）', () => {
  it('关闭态 = 弹窗/对话框零挂载', async () => {
    const bridge = createWorkbenchBridge()
    const el = await mount(bridge, { projectId: 'p-1', workspaceId: null })
    expect(el.querySelector('[data-dswf-td-drawer]')).toBeNull()
  })

  it('无锚（projectId null）即便 drawerTaskId 在场 = 弹窗零挂载（不猜项目）', async () => {
    const bridge = createWorkbenchBridge()
    const el = await mount(bridge)
    await act(async () => {
      bridge.openTaskDrawer('t-1')
    })
    expect(el.querySelector('[data-dswf-td-drawer]')).toBeNull()
  })

  it('openTaskDrawer → 弹窗壳挂载并装载详情标题；closeTaskDrawer → 卸载', async () => {
    const bridge = createWorkbenchBridge()
    const el = await mount(bridge, { projectId: 'p-1', workspaceId: null })
    await act(async () => {
      bridge.openTaskDrawer('t-1')
    })
    expect(el.querySelector('[data-dswf-td-drawer]')).not.toBeNull()
    await settle()
    await settle()
    expect(el.textContent).toContain(detailFixture().title)
    await act(async () => {
      bridge.closeTaskDrawer()
    })
    expect(el.querySelector('[data-dswf-td-drawer]')).toBeNull()
  })

  it('openTaskTransition → 详情拉取后对话框挂载（preset 透传初选）', async () => {
    const bridge = createWorkbenchBridge()
    const el = await mount(bridge, { projectId: 'p-1', workspaceId: null })
    await act(async () => {
      bridge.openTaskTransition({ taskId: 't-1', toStatus: 'blocked' })
    })
    await settle()
    await settle()
    expect(el.querySelector('[data-dswf-td-drawer]')).toBeNull()
    expect(el.textContent).toContain('转移')
  })
})

describe('createWorkbenchBridge（本地桥——服务键零登记零冒充）', () => {
  it('工厂创建不触碰服务注册面（桥登记归 overview-dock-face 装配期 provide）', () => {
    const bridge = createWorkbenchBridge()
    expect(bridge.getSnapshot().overview.projectId).toBeNull()
    // 快照身份稳定：未变更恒同引用
    expect(bridge.getSnapshot()).toBe(bridge.getSnapshot())
  })
})
