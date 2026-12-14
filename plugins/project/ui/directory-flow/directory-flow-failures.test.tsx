// @vitest-environment happy-dom -- 官方 Modal 门户面（createPortal(document.body)）需 document 在场
// directoryFlow 缝组件失败路径单测（spec sidebar-official-workspace-browser Goal 2 / B6a/B6b/B6c，
// 夹具形态复用 DirectoryFlowSeam.test.tsx createRoot 模板）：
// ① B6a 校验失败/取消零写入——表单校验问题在场 → 确认禁用、点击不达提交点、onPicked 未调用
//    且 projects 表零新增；非 busy 关闭 ≡ 取消（onCancel 恰一次）同样零 onPicked 零写入；
// ② B6b 采纳失败零写入——onPicked 已回呼、官方 createWorkspace 失败（单测可观察投影 =
//    workspaces observable 永不 ready / 落地项不含 canonical path）→ projects 零新增且
//    onError 调用次数 = 0（官方 adoptDirectory catch 自弹 Modal 不调 onError——
//    WorkspacePicker.tsx:163-171，产品组件不另弹即无双弹）；
// ③ B6c 选取失败走 onError——原生选取被拒 / canonical 列举被拒 → onError(message) 恰一次
//    且 Modal 自关（design/ui-usage.md 状态表：缝组件调 onError 恰一次后自关，官方以同一
//    错误 Modal 呈现）、onPicked 零调用、projects 零新增。
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'
import { createElement, type ReactNode } from 'react'
import type { DirListing } from '@dsh-forge/lib-api/dto/fs'
import type {
  AttachDeps,
  DirectoryFlowWorkspaceRow,
  DirectoryFlowWorkspaceSnapshot,
  WorkspaceSourceLike,
} from './attach.js'
import {
  DirectoryFlowSeam,
  type DirectoryFlowSeamProps,
} from './DirectoryFlowSeam.js'
import { initialFlowState, selectDirectory } from '../add-project/flow-model.js'
import { selectionOf } from '../add-project/browser-model.js'
import type {
  RegisterProjectInput,
  RegisterResult,
} from '@dsh-forge/lib-api/dto/project'

// ── fakes（DirectoryFlowSeam.test.tsx 同形） ──────────────────────

const COPY: Record<string, string> = {
  'workspace.add': '添加项目',
  close: '关闭',
  'workspace.adding': '正在添加项目…',
}
const tFake = ((key: string) => COPY[key] ?? key) as DirectoryFlowSeamProps['t']

/** 内存快照源（官方 workspaces.list observable 同形——subscribe 等待不轮询） */
function sourceFake(
  items: readonly DirectoryFlowWorkspaceRow[] = [],
  phase: string = 'pending',
) {
  const listeners = new Set<() => void>()
  let snapshot: DirectoryFlowWorkspaceSnapshot = {
    phase,
    items,
  }
  const source: WorkspaceSourceLike & {
    land(items: readonly DirectoryFlowWorkspaceRow[]): void
    listenerCount(): number
  } = {
    getSnapshot: () => snapshot,
    subscribe: (fn) => {
      listeners.add(fn)
      return () => {
        listeners.delete(fn)
      }
    },
    land: (next) => {
      snapshot = { phase: 'ready', items: next }
      for (const fn of listeners) fn()
    },
    listenerCount: () => listeners.size,
  }
  return source
}

interface RpcCalls {
  register: RegisterProjectInput[]
}
function rpcFake(calls: RpcCalls): AttachDeps['makeClient'] {
  return () => ({
    projects: {
      register: async (input: RegisterProjectInput) => {
        calls.register.push(input)
        return {
          projectId: 'p1',
          workspaceId: 'ws1',
          attachedToExisting: false,
        } satisfies RegisterResult
      },
    },
  })
}

function depsFake(source: WorkspaceSourceLike, calls: RpcCalls): AttachDeps {
  return {
    workspacesSource: () => source,
    makeClient: rpcFake(calls),
    canonicalize: async (p: string) => p, // 恒等 canonical fake（对账径归 attach 单测专测）
  }
}

/** 表单相位初始流（浏览器选定 C:/proj 直达段二——段一选取面归 AddProjectFlow 既有单测） */
function formPhaseFlow() {
  return selectDirectory(initialFlowState(), selectionOf('C:/proj', new Set()))
}

const LISTING: DirListing = { path: 'C:/proj', parentPath: 'C:/', entries: [] }

/** 缝组件 props（owner 对话 spy + 内存桩——替身只落测试树；register 计数桩经 calls 外泄断言） */
function failureProps(
  overrides: Partial<DirectoryFlowSeamProps> = {},
  calls: RpcCalls = { register: [] },
): DirectoryFlowSeamProps {
  return {
    open: true,
    busy: false,
    onPicked: () => {},
    onCancel: () => {},
    onError: () => {},
    t: tFake,
    deps: depsFake(sourceFake([], 'pending'), calls),
    registeredPathsSource: async () => [],
    nativePicker: null, // 强制回退浏览器面（缺省口径；B6c 用例显式注入选取桩覆盖）
    channels: () => ({ authorized: true }), // 门控授权桩（缺省口径——B6c 桥桩走主路径需授权）
    ...overrides,
  }
}

/** createRoot 挂载壳（use-forge-projects-mount-race 模板同形） */
async function mount(node: ReactNode): Promise<{
  host: HTMLElement
  root: Root
  render(next: ReactNode): Promise<void>
}> {
  const host = document.createElement('div')
  document.body.appendChild(host)
  const root = createRoot(host)
  await act(async () => {
    root.render(node)
  })
  return {
    host,
    root,
    render: async (next) => {
      await act(async () => {
        root.render(next)
      })
    },
  }
}

const bodyText = (): string => document.body.textContent ?? ''
const submitButton = (): HTMLButtonElement | null =>
  document.body.querySelector('button.dswf-rf-confirm')
const closeButton = (): HTMLButtonElement | null =>
  document.body.querySelector('button[aria-label="关闭"], button[title="关闭"]')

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

// ── B6a：校验失败 / 取消 → onPicked 未调用 + projects 零新增 ──────

describe('B6a 校验失败/取消零写入', () => {
  it('校验失败：项目名清空 → 确认禁用 + 点击不达提交点 → onPicked 未调用、register 零调用', async () => {
    const onPicked = vi.fn()
    const onError = vi.fn()
    const calls: RpcCalls = { register: [] }
    await mount(
      createElement(
        DirectoryFlowSeam,
        failureProps(
          { onPicked, onError, initialFlow: formPhaseFlow() },
          calls,
        ),
      ),
    )
    const nameInput = document.body.querySelector(
      'input[data-dswf-rf-name]',
    ) as HTMLInputElement
    expect(nameInput).not.toBeNull()
    await act(async () => {
      setInputValue(nameInput, '   ')
    })
    // 校验问题即时重算并呈现（AC5 表单态拦截——不出表单不达提交点）
    const issue = document.body.querySelector(
      '[role="alert"][data-dswf-rf-issue="name"]',
    )
    expect(issue).not.toBeNull()
    expect(issue!.textContent).toContain('项目名不能为空')
    const button = submitButton()
    expect(button!.disabled).toBe(true) // 校验失败 → 确认禁用（精确 disabled 值，非裸真值）
    await click(button!)
    expect(onPicked).not.toHaveBeenCalled()
    expect(onError).not.toHaveBeenCalled()
    await flush()
    expect(calls.register).toHaveLength(0) // projects 表零新增（表单自身零写库语义）
  })

  it('取消：表单相位非 busy 关闭（✕）→ onCancel 恰一次、onPicked 未调用、register 零调用', async () => {
    const onPicked = vi.fn()
    const onCancel = vi.fn()
    const onError = vi.fn()
    const calls: RpcCalls = { register: [] }
    await mount(
      createElement(
        DirectoryFlowSeam,
        failureProps(
          { onPicked, onCancel, onError, initialFlow: formPhaseFlow() },
          calls,
        ),
      ),
    )
    await click(closeButton()!)
    expect(onCancel).toHaveBeenCalledTimes(1)
    expect(onPicked).not.toHaveBeenCalled()
    expect(onError).not.toHaveBeenCalled()
    expect(bodyText()).not.toContain('添加项目') // Modal 自关
    await flush()
    expect(calls.register).toHaveLength(0)
    expect(onPicked).not.toHaveBeenCalled()
  })
})

// ── Goal 2：取消系统对话框 ≡ onCancel 恰一次、projects.register 零写入 ──
// （spec sidebar-official-followups：直达原生 pick 被 用户取消（resolve null）→ 干净退出
// 零写入；选取被拒（reject）的 onError 面归上方 B6c 既有用例）

describe('Goal 2 取消系统对话框零写入', () => {
  it('pick 返回 null（用户取消系统对话框）→ onCancel 恰一次、onPicked/register 零调用、零模态残留', async () => {
    const onPicked = vi.fn()
    const onCancel = vi.fn()
    const calls: RpcCalls = { register: [] }
    await mount(
      createElement(
        DirectoryFlowSeam,
        failureProps(
          {
            onPicked,
            onCancel,
            initialFlow: undefined, // 直达形态起步（上升沿直达 native pick）
            nativePicker: async () => null,
            dirSource: async () => LISTING,
          },
          calls,
        ),
      ),
    )
    await flush() // 上升沿直达 pick 在途 → 桩返回 null 收场
    expect(onCancel).toHaveBeenCalledTimes(1) // 干净退出恰一次
    expect(onPicked).not.toHaveBeenCalled()
    expect(calls.register).toHaveLength(0) // projects.register 零调用
    expect(document.body.querySelector('.dswf-ap')).toBeNull() // 零模态残留
    await flush()
    expect(onCancel).toHaveBeenCalledTimes(1) // 不重入
    expect(calls.register).toHaveLength(0)
  })
})

// ── B6b：onPicked 已回呼、官方 createWorkspace 失败 → 零写入 + onError 恒静默 ──

describe('B6b 采纳失败零写入（官方自弹对话框——产品 onError 静默）', () => {
  it('官方永不落地（createWorkspace 失败的可观察投影）：onPicked 已回呼 → register 恒零、onError 调用次数 = 0', async () => {
    const onPicked = vi.fn()
    const onError = vi.fn()
    const calls: RpcCalls = { register: [] }
    const source = sourceFake([], 'pending')
    const mounted = await mount(
      createElement(
        DirectoryFlowSeam,
        failureProps(
          {
            onPicked,
            onError,
            deps: depsFake(source, calls),
            initialFlow: formPhaseFlow(),
          },
          calls,
        ),
      ),
    )
    await click(submitButton()!)
    expect(onPicked).toHaveBeenCalledTimes(1)
    expect(onPicked.mock.calls[0]![0]).toBe('C:/proj')
    await flush()
    expect(calls.register).toHaveLength(0) // 未落地零注册（官方 createWorkspace 在途/失败）
    expect(onError).toHaveBeenCalledTimes(0) // 官方自弹 Modal（WorkspacePicker:163-171）——不调 onError
    // 官方落地不含 canonical path（失败/非目录形态）→ 仍零注册零 onError
    await act(async () => {
      source.land([{ path: 'C:/other' }])
    })
    await flush()
    expect(calls.register).toHaveLength(0)
    expect(onError).toHaveBeenCalledTimes(0)
    // owner 撤回（官方 setFlowOpen(false)）→ 放弃等待；即便 path 迟到到场也零注册
    await mounted.render(
      createElement(
        DirectoryFlowSeam,
        failureProps(
          { onPicked, onError, deps: depsFake(source, calls), open: false },
          calls,
        ),
      ),
    )
    await act(async () => {
      source.land([{ path: 'C:/proj' }])
    })
    await flush()
    expect(calls.register).toHaveLength(0) // 放弃守卫零半注册
    expect(onError).toHaveBeenCalledTimes(0)
  })
})

// ── B6c：选取交互自身失败（选取被拒 / 列举被拒）→ onError(message) 恰一次 ──
// （spec sidebar-official-followups Goal 2：授权形态 open 上升沿直达原生 pick——失败注入
// 经 nativePicker 桩在直达在途抛出，不再经 Modal 内按钮驱动）

describe('B6c 选取失败走 onError', () => {
  it('原生选取被拒（chooser reject）→ onError(message) 恰一次、Modal 自关、onPicked/register 零', async () => {
    const onPicked = vi.fn()
    const onError = vi.fn()
    const calls: RpcCalls = { register: [] }
    await mount(
      createElement(
        DirectoryFlowSeam,
        failureProps(
          {
            onPicked,
            onError,
            deps: depsFake(sourceFake([], 'pending'), calls),
            nativePicker: async () => {
              throw new Error('EACCES: directory chooser denied')
            },
            dirSource: async () => LISTING,
          },
          calls,
        ),
      ),
    )
    await flush() // 上升沿直达 pick 在途 → 桩 reject 收场
    expect(onError).toHaveBeenCalledTimes(1) // 恰一次（官方同一错误 Modal 呈现——多弹即红）
    expect(onError.mock.calls[0]![0]).toContain(
      'EACCES: directory chooser denied',
    )
    expect(onPicked).not.toHaveBeenCalled()
    expect(calls.register).toHaveLength(0) // 零写入
  })

  it('canonical 列举被拒（dirSource reject）→ onError(message) 恰一次、Modal 自关、onPicked/register 零', async () => {
    const onPicked = vi.fn()
    const onError = vi.fn()
    const calls: RpcCalls = { register: [] }
    await mount(
      createElement(
        DirectoryFlowSeam,
        failureProps(
          {
            onPicked,
            onError,
            deps: depsFake(sourceFake([], 'pending'), calls),
            nativePicker: async () => 'C:/proj',
            dirSource: async () => {
              throw new Error('EPERM: listDir denied')
            },
          },
          calls,
        ),
      ),
    )
    await flush()
    expect(onError).toHaveBeenCalledTimes(1)
    expect(onError.mock.calls[0]![0]).toContain('EPERM: listDir denied')
    expect(onPicked).not.toHaveBeenCalled()
    expect(calls.register).toHaveLength(0)
  })
})
