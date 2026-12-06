// @vitest-environment happy-dom -- 官方 Modal 门户面（createPortal(document.body)）需 document 在场
// directoryFlow 缝·注册时序 createRoot 单测（spec sidebar-official-workspace-browser Goal 2 /
// B5 单测半，test-strategy §2a；夹具 = use-forge-projects-mount-race 模板 + observable fake）：
// 三段时序——① onPicked 调用时 projects.register 尚未调用（官方先建 forge 前零产品注册）；
// ② 官方快照 phase==='ready' 且 items 含 canonical path 前 register 恒零（ready 但 canonical
// 不在场也不注册——落地判据两条件齐备）；③ 快照落地后 register 恰一次且 ws_path = canonical。
// 替身只落测试树：observable fake（observable-fake.ts）经 deps.workspacesSource 工厂 prop 注入，
// makeClient 注入 RPC 工厂 fake + register spy（vi.fn）。
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'
import { createElement, type ReactNode } from 'react'
import {
  DirectoryFlowSeam,
  type DirectoryFlowSeamProps,
} from './DirectoryFlowSeam.js'
import type { AttachDeps } from './attach.js'
import { createWorkspacesObservableFake } from './observable-fake.js'
import { initialFlowState, selectDirectory } from '../add-project/flow-model.js'
import { selectionOf } from '../add-project/browser-model.js'
import type { DirListing } from '@dsh-forge/lib-api/dto/fs'
import type {
  RegisterProjectInput,
  RegisterResult,
} from '@dsh-forge/lib-api/dto/project'

// ── fakes ────────────────────────────────────────────────────────

const COPY: Record<string, string> = {
  'workspace.add': '添加项目',
  close: '关闭',
  'workspace.adding': '正在添加项目…',
}
const tFake = ((key: string) => COPY[key] ?? key) as DirectoryFlowSeamProps['t']

const CANONICAL = 'C:/proj'

/** register spy RPC 工厂 fake（调用时序/入参全程可断言）。 */
function makeClientFake(
  register: ReturnType<typeof vi.fn>,
): AttachDeps['makeClient'] {
  return (() => ({
    projects: {
      register: register,
    },
  })) as unknown as AttachDeps['makeClient']
}

/** 表单相位初始流（浏览器选定 canonical 直达段二——段一选取面归 AddProjectFlow 既有单测） */
function formPhaseFlow() {
  return selectDirectory(initialFlowState(), selectionOf(CANONICAL, new Set()))
}

/** 缝组件 props（owner spy + observable fake 工厂注入 + register spy 工厂）。 */
function seamProps(
  overrides: Partial<DirectoryFlowSeamProps> & {
    readonly workspaces?: ReturnType<typeof createWorkspacesObservableFake>
    readonly register?: ReturnType<typeof vi.fn>
  } = {},
): DirectoryFlowSeamProps & {
  readonly workspaces: ReturnType<typeof createWorkspacesObservableFake>
  readonly register: ReturnType<typeof vi.fn>
} {
  const workspaces = overrides.workspaces ?? createWorkspacesObservableFake()
  const register =
    overrides.register ??
    vi.fn(
      async (_input: RegisterProjectInput): Promise<RegisterResult> => ({
        projectId: 'p1',
        workspaceId: 'ws1',
        attachedToExisting: false,
      }),
    )
  const deps: AttachDeps = {
    workspacesSource: () => workspaces.source, // 工厂 prop 注入缝
    makeClient: makeClientFake(register),
    canonicalize: async (p) => p, // 恒等 canonical fake（对账径归 attach 单测专测）
  }
  const { workspaces: _w, register: _r, ...rest } = overrides
  void _w
  void _r
  return {
    open: true,
    busy: false,
    onPicked: () => {},
    onCancel: () => {},
    onError: () => {},
    t: tFake,
    deps,
    registeredPathsSource: async () => [],
    nativePicker: null,
    initialFlow: formPhaseFlow(),
    ...rest,
    workspaces,
    register,
  }
}

/** createRoot 挂载壳（use-forge-projects-mount-race 模板同形） */
async function mount(
  node: ReactNode,
): Promise<{ root: Root; render(next: ReactNode): Promise<void> }> {
  const host = document.createElement('div')
  document.body.appendChild(host)
  const root = createRoot(host)
  await act(async () => {
    root.render(node)
  })
  return {
    root,
    render: async (next) => {
      await act(async () => {
        root.render(next)
      })
    },
  }
}

const submitButton = (): HTMLButtonElement | null =>
  document.body.querySelector('button.dswf-rf-confirm')

/** React 受控 input 值注入（native setter + input 事件——happy-dom 同 React 18/19 兼容口径） */
function setInputValue(input: HTMLInputElement, value: string): void {
  const setter = Object.getOwnPropertyDescriptor(
    HTMLInputElement.prototype,
    'value',
  )!.set!
  setter.call(input, value)
  input.dispatchEvent(new Event('input', { bubbles: true }))
}

function click(el: Element): Promise<void> {
  return act(async () => {
    el.dispatchEvent(new MouseEvent('click', { bubbles: true }))
  })
}

/** 微任务排空（attach subscribe 等待链——act 包裹 flush） */
async function flush(): Promise<void> {
  await act(async () => {
    await Promise.resolve()
    await Promise.resolve()
  })
}

afterEach(() => {
  document.body.innerHTML = ''
  vi.restoreAllMocks()
})

// ── B5 注册时序：官方先建、forge 后挂 ───────────────────────────

describe('DirectoryFlowSeam 注册时序（onPicked → 快照 ready 且 canonical 在场 → register 恰一次）', () => {
  it('三段时序：onPicked 时 register 未调用；ready 但 canonical 不在场仍零；落地后恰一次且 ws_path = canonical', async () => {
    const onPicked = vi.fn()
    const workspaces = createWorkspacesObservableFake() // 初始 pending 空列表
    const register = vi.fn(
      async (_input: RegisterProjectInput): Promise<RegisterResult> => ({
        projectId: 'p1',
        workspaceId: 'ws1',
        attachedToExisting: false,
      }),
    )
    await mount(
      createElement(
        DirectoryFlowSeam,
        seamProps({ onPicked, workspaces, register }),
      ),
    )
    const nameInput = document.body.querySelector(
      'input[data-dswf-rf-name]',
    ) as HTMLInputElement
    expect(nameInput).not.toBeNull()
    await act(async () => {
      setInputValue(nameInput, 'proj')
    })
    await click(submitButton()!)

    // ① onPicked 调用时点：register 尚未调用（官方 createWorkspace 先行——产品注册后移）
    expect(onPicked).toHaveBeenCalledTimes(1)
    expect(onPicked.mock.calls[0]![0]).toBe(CANONICAL)
    expect(register).not.toHaveBeenCalled()

    await flush()
    // ② 官方快照未 ready（createWorkspace 在途/失败）→ 零注册（等待不轮询）
    expect(register).not.toHaveBeenCalled()
    expect(workspaces.listenerCount()).toBe(1)

    // 快照 ready 但 items 不含 canonical path → 落地判据不成立 → 仍零注册
    await act(async () => {
      workspaces.emit('ready', [{ path: 'C:/other' }])
    })
    await flush()
    expect(register).not.toHaveBeenCalled()

    // ③ 快照 ready 且 items 含 canonical path → register 恰一次且 ws_path = canonical（B5）
    await act(async () => {
      workspaces.emit('ready', [
        { path: 'C:/other' },
        { path: CANONICAL, title: 'proj' },
      ])
    })
    await flush()
    expect(register).toHaveBeenCalledTimes(1)
    expect(register.mock.calls[0]![0].workspaceDir).toBe(CANONICAL)
    expect(register.mock.calls[0]![0].name).toBe('proj')
    // 落地即退订（不轮询语义的订阅面后效）
    expect(workspaces.listenerCount()).toBe(0)
  })

  it('幂等命中（初始快照即含 canonical）→ 无等待直注册恰一次', async () => {
    const onPicked = vi.fn()
    const workspaces = createWorkspacesObservableFake({
      phase: 'ready',
      items: [{ path: CANONICAL }],
    })
    const register = vi.fn(
      async (_input: RegisterProjectInput): Promise<RegisterResult> => ({
        projectId: 'p2',
        workspaceId: 'ws2',
        attachedToExisting: true,
      }),
    )
    await mount(
      createElement(
        DirectoryFlowSeam,
        seamProps({ onPicked, workspaces, register }),
      ),
    )
    const nameInput = document.body.querySelector(
      'input[data-dswf-rf-name]',
    ) as HTMLInputElement
    await act(async () => {
      setInputValue(nameInput, 'proj')
    })
    await click(submitButton()!)
    expect(onPicked).toHaveBeenCalledTimes(1)
    await flush()
    expect(register).toHaveBeenCalledTimes(1)
    expect(register.mock.calls[0]![0].workspaceDir).toBe(CANONICAL)
  })
})

// ── Goal 2：open 上升沿直达系统对话框（remoteAccess 门控 + 通道优先级） ──
// （spec sidebar-official-followups：授权形态 pick 在途 Modal 未挂载；通道优先级 = preload
// 桥 → ctx.uiWorkspace.pickDirectory → 均不可用回 Modal 浏览径；未授权/服务缺席 = browse
// 形态 Modal 挂载、不调 pick；取消 ≡ onCancel 零写入）

const LISTING: DirListing = { path: CANONICAL, entries: [] }

/** 手动收场选取桩（在途断言窗口——mount 后 resolve 前可断言 Modal 未挂载） */
function deferred<T>(): {
  promise: Promise<T>
  resolve(value: T): void
  reject(error: unknown): void
} {
  let resolve!: (value: T) => void
  let reject!: (error: unknown) => void
  const promise = new Promise<T>((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}

describe('open 上升沿直达原生 pick（spec sidebar-official-followups Goal 2）', () => {
  it('AC1 桥通道直达：pick 桩被调 + 在途无 .dswf-ap；选中落 form 相位开 Modal（确认前零 onPicked）', async () => {
    const onPicked = vi.fn()
    const pick = deferred<string | null>()
    const pickStub = vi.fn(() => pick.promise)
    await mount(
      createElement(
        DirectoryFlowSeam,
        seamProps({
          onPicked,
          initialFlow: undefined,
          nativePicker: pickStub,
          channels: () => ({ authorized: true }),
          dirSource: async () => LISTING,
        }),
      ),
    )
    expect(pickStub).toHaveBeenCalledTimes(1) // 上升沿直达 pick
    expect(document.body.querySelector('.dswf-ap')).toBeNull() // pick 在途 Modal 未挂载
    await act(async () => {
      pick.resolve(CANONICAL)
    })
    await flush()
    expect(onPicked).not.toHaveBeenCalled() // 选中落 form——表单确认前零 onPicked
    expect(document.body.querySelector('.dswf-ap-dialog')).not.toBeNull() // form 相位 Modal 开
    expect(
      document.body.querySelector('input[data-dswf-rf-name]'),
    ).not.toBeNull()
  })

  it('AC1 全链：pick 选中 → form 相位确认 → onPicked 后按 B5 时序注册（官方先建、forge 后挂）', async () => {
    const onPicked = vi.fn()
    const workspaces = createWorkspacesObservableFake() // 初始 pending 空列表（B5 三段时序同夹具）
    const register = vi.fn(
      async (_input: RegisterProjectInput): Promise<RegisterResult> => ({
        projectId: 'p1',
        workspaceId: 'ws1',
        attachedToExisting: false,
      }),
    )
    const pick = deferred<string | null>()
    await mount(
      createElement(
        DirectoryFlowSeam,
        seamProps({
          onPicked,
          workspaces,
          register,
          initialFlow: undefined,
          nativePicker: () => pick.promise,
          channels: () => ({ authorized: true }),
          dirSource: async () => LISTING,
        }),
      ),
    )
    await act(async () => {
      pick.resolve(CANONICAL) // 系统对话框选中 → form 相位（Modal 开）
    })
    await flush()
    expect(document.body.querySelector('.dswf-ap-dialog')).not.toBeNull()
    expect(onPicked).not.toHaveBeenCalled() // 确认前零 onPicked

    const nameInput = document.body.querySelector(
      'input[data-dswf-rf-name]',
    ) as HTMLInputElement
    await act(async () => {
      setInputValue(nameInput, 'proj')
    })
    await click(submitButton()!)

    // ① 确认时点：onPicked 恰一次（官方 createWorkspace 收尾），register 尚未调用
    expect(onPicked).toHaveBeenCalledTimes(1)
    expect(onPicked.mock.calls[0]![0]).toBe(CANONICAL)
    expect(register).not.toHaveBeenCalled()

    await flush()
    // ② 官方快照未 ready → 零注册（等待不轮询）
    expect(register).not.toHaveBeenCalled()
    expect(workspaces.listenerCount()).toBe(1)
    // ready 但 canonical 不在场 → 仍零注册
    await act(async () => {
      workspaces.emit('ready', [{ path: 'C:/other' }])
    })
    await flush()
    expect(register).not.toHaveBeenCalled()

    // ③ 快照 ready 且含 canonical → register 恰一次且 ws_path = canonical（B5）
    await act(async () => {
      workspaces.emit('ready', [
        { path: 'C:/other' },
        { path: CANONICAL, title: 'proj' },
      ])
    })
    await flush()
    expect(register).toHaveBeenCalledTimes(1)
    expect(register.mock.calls[0]![0].workspaceDir).toBe(CANONICAL)
    expect(register.mock.calls[0]![0].name).toBe('proj')
    expect(workspaces.listenerCount()).toBe(0) // 落地即退订
  })

  it('AC2 桥缺席走 uiWorkspace 通道：ctx.uiWorkspace.pickDirectory 桩被调（同直达形态）', async () => {
    const pick = deferred<string | null>()
    const workspacePick = vi.fn(() => pick.promise)
    await mount(
      createElement(
        DirectoryFlowSeam,
        seamProps({
          initialFlow: undefined,
          nativePicker: null, // 桥缺席
          channels: () => ({
            authorized: true,
            workspacePicker: workspacePick,
          }),
          dirSource: async () => LISTING,
        }),
      ),
    )
    expect(workspacePick).toHaveBeenCalledTimes(1) // ② uiWorkspace.pickDirectory 同径
    expect(document.body.querySelector('.dswf-ap')).toBeNull()
    await act(async () => {
      pick.resolve(CANONICAL)
    })
    await flush()
    expect(document.body.querySelector('.dswf-ap-dialog')).not.toBeNull()
  })

  it('AC2 通道均不可用（授权但桥/uiWorkspace 均缺席）→ Modal 浏览径即挂载', async () => {
    await mount(
      createElement(
        DirectoryFlowSeam,
        seamProps({
          initialFlow: undefined,
          nativePicker: null,
          channels: () => ({ authorized: true }), // workspacePicker 缺席
        }),
      ),
    )
    expect(document.body.querySelector('.dswf-ap-dialog')).not.toBeNull() // ③ browse 回退
    expect(document.body.querySelector('input[data-dswf-rf-name]')).toBeNull() // 浏览器相位起步
  })

  it('AC3 未授权：browse 形态 Modal 挂载、桥/uiWorkspace 桩均不调', async () => {
    const bridgePick = vi.fn(async () => CANONICAL)
    const workspacePick = vi.fn(async () => CANONICAL)
    await mount(
      createElement(
        DirectoryFlowSeam,
        seamProps({
          initialFlow: undefined,
          nativePicker: bridgePick,
          channels: () => ({
            authorized: false,
            workspacePicker: workspacePick,
          }),
        }),
      ),
    )
    expect(document.body.querySelector('.dswf-ap-dialog')).not.toBeNull()
    expect(document.body.querySelector('button[data-dswf-np-pick]')).toBeNull() // native 面零出场
    expect(bridgePick).not.toHaveBeenCalled()
    expect(workspacePick).not.toHaveBeenCalled()
  })

  it('AC3 服务缺席（channels 缺省 undefined）：browse 形态 Modal 挂载、桥桩不调', async () => {
    const bridgePick = vi.fn(async () => CANONICAL)
    await mount(
      createElement(
        DirectoryFlowSeam,
        seamProps({ initialFlow: undefined, nativePicker: bridgePick }), // channels 缺省
      ),
    )
    expect(document.body.querySelector('.dswf-ap-dialog')).not.toBeNull()
    expect(bridgePick).not.toHaveBeenCalled()
  })

  it('取消系统对话框 ≡ onCancel 恰一次、零写入（零 onPicked 零 register）', async () => {
    const onCancel = vi.fn()
    const onPicked = vi.fn()
    const register = vi.fn()
    const pick = deferred<string | null>()
    await mount(
      createElement(
        DirectoryFlowSeam,
        seamProps({
          onPicked,
          onCancel,
          register,
          initialFlow: undefined,
          nativePicker: () => pick.promise,
          channels: () => ({ authorized: true }),
          dirSource: async () => LISTING,
        }),
      ),
    )
    await act(async () => {
      pick.resolve(null) // 用户取消系统对话框
    })
    await flush()
    expect(onCancel).toHaveBeenCalledTimes(1) // 干净退出
    expect(onPicked).not.toHaveBeenCalled()
    expect(register).not.toHaveBeenCalled() // 零写入
    expect(document.body.querySelector('.dswf-ap')).toBeNull() // 零模态残留
  })
})
