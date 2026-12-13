// @vitest-environment happy-dom -- 官方 Modal 门户面（createPortal(document.body)）需 document 在场
// directoryFlow 缝单测（spec sidebar-official-workspace-browser Goal 2 / architect §2.5）：
// ① 注册面——priority -100 影子落座（keyed-section 吞注册异常，priority 写错会静默落选——
//    显式断言）+ ctx.slots.entries(hole) 含产品条目 + 官方条目留注册表落选共存零抛错 +
//    服务缺席 fail-soft；
// ② 缝组件形态（createRoot 形态，use-forge-projects-mount-race 模板）——open 上升沿触发
//    一次 Modal 承载、关闭态 return null、连续 open=true 不重入；
// ③ busy 透传（B7）——busy=true 提交钮 disabled（可定位 disabled 面）+ 等待指示 +
//    Esc/遮罩 close ignore（busy pin）；非 busy 关闭 ≡ onCancel（B6a）；
// ④ attach 注册时序——官方先建 forge 后挂：快照 ready 且 canonical path 在场才 register、
//    subscribe 等待落地、放弃守卫零注册。
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'
import { createElement, type ReactNode } from 'react'
import {
  attachAfterOfficialLand,
  type AttachDeps,
  type DirectoryFlowWorkspaceRow,
  type DirectoryFlowWorkspaceSnapshot,
  type WorkspaceSourceLike,
} from './attach.js'
import {
  DIRECTORY_FLOW_SHADOW_PRIORITY,
  DIRECTORY_FLOW_SLOT,
  registerDirectoryFlowFace,
  type DirectoryFlowFaceCtx,
  type DirectoryFlowOwnerProps,
} from '../directory-flow-face.js'
import type {
  KeyedSectionComponent,
  KeyedSectionRegisterOptions,
  SectionSlotsFace,
} from '@dsh-forge/lib-ui/keyed-section-component'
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

// ── fakes ────────────────────────────────────────────────────────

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
function rpcFake(
  calls: RpcCalls,
  result?: Partial<RegisterResult>,
): AttachDeps['makeClient'] {
  return () => ({
    projects: {
      register: async (input: RegisterProjectInput) => {
        calls.register.push(input)
        return {
          projectId: 'p1',
          workspaceId: 'ws1',
          attachedToExisting: false,
          ...result,
        }
      },
    },
  })
}

function depsFake(
  source: WorkspaceSourceLike | undefined,
  calls: RpcCalls,
): AttachDeps {
  return {
    workspacesSource: () => source,
    makeClient: rpcFake(calls),
    canonicalize: async (p) => p, // 恒等 canonical fake（非 canonical 对账径——下方专测）
  }
}

const INPUT: RegisterProjectInput = {
  workspaceDir: 'C:/proj',
  name: 'proj',
  forgeDir: 'C:/proj/.forge',
}

/** 缝组件 props（owner 对话 fake + 内存桩——替身只落测试树） */
function seamProps(
  overrides: Partial<DirectoryFlowSeamProps> = {},
): DirectoryFlowSeamProps {
  const source = sourceFake([], 'pending')
  return {
    open: false,
    busy: false,
    onPicked: () => {},
    onCancel: () => {},
    onError: () => {},
    t: tFake,
    deps: depsFake(source, { register: [] }),
    registeredPathsSource: async () => [],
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

afterEach(() => {
  document.body.innerHTML = ''
  vi.restoreAllMocks()
})

// ── ① 注册面（priority/entries） ─────────────────────────────────

describe('registerDirectoryFlowFace（sidebar.workspaces.directoryFlow 影子占用）', () => {
  function captureSlots() {
    const store: Array<{
      options: KeyedSectionRegisterOptions
      component: KeyedSectionComponent
    }> = []
    const slots: SectionSlotsFace & {
      register(
        options: KeyedSectionRegisterOptions,
        component: KeyedSectionComponent,
      ): () => void
      entries(hole: string): Array<{
        options: KeyedSectionRegisterOptions
        component: KeyedSectionComponent
      }>
    } = {
      inject: (_key: string, cb: () => (() => void) | undefined) => cb(),
      register: (options, component) => {
        store.push({ options, component })
        return () => {}
      },
      entries: (hole: string) => store.filter((e) => e.options.name === hole),
    }
    return { slots, store }
  }

  function ctxFake(
    source: WorkspaceSourceLike | undefined,
  ): DirectoryFlowFaceCtx {
    return {
      get: (name) =>
        name === 'workspaces'
          ? { list: source }
          : name === 'locale'
            ? { bind: () => tFake }
            : undefined,
    }
  }

  it('priority -100 落座且 entries(hole) 含产品条目（keyed-section 吞注册异常——写错会静默落选，显式断言）', () => {
    const { slots, store } = captureSlots()
    const diag = registerDirectoryFlowFace(ctxFake(sourceFake()), slots)
    expect(diag.registered).toEqual([DIRECTORY_FLOW_SLOT])
    expect(store).toHaveLength(1)
    expect(store[0]!.options['priority']).toBe(DIRECTORY_FLOW_SHADOW_PRIORITY)
    expect(store[0]!.options['priority']).toBe(-100)
    expect(store[0]!.component).toBe(DirectoryFlowSeam)
    const entries = slots.entries(DIRECTORY_FLOW_SLOT)
    expect(entries).toHaveLength(1)
    expect(entries[0]!.component).toBe(DirectoryFlowSeam)
  })

  it('官方 picker 条目留注册表落选——影子共存零抛错（-100 < 0 恒选胜）', () => {
    const { slots, store } = captureSlots()
    slots.register(
      { name: DIRECTORY_FLOW_SLOT, priority: 0 },
      function OfficialPicker() {
        return null
      },
    )
    expect(() =>
      registerDirectoryFlowFace(ctxFake(sourceFake()), slots),
    ).not.toThrow()
    expect(store).toHaveLength(2)
    const priorities = store.map((e) => e.options['priority'])
    expect(priorities).toContain(-100)
    expect(priorities).toContain(0)
  })

  it('服务缺席（workspaces/locale 劣形）= 声明缝 cb 不注册（官方 picker 保持，fail-soft）', () => {
    const { slots, store } = captureSlots()
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    try {
      const noWorkspaces = registerDirectoryFlowFace(
        { get: () => undefined },
        slots,
      )
      expect(noWorkspaces.registered).toEqual([])
      const malformed = registerDirectoryFlowFace(
        {
          get: (name) =>
            name === 'workspaces'
              ? { list: { getSnapshot: 1 } }
              : { bind: () => tFake },
        },
        slots,
      )
      expect(malformed.registered).toEqual([])
    } finally {
      warn.mockRestore()
    }
    expect(store).toHaveLength(0)
  })
})

// ── ①b 授权门控（官方 remoteAccess.whenAccess(action, callback) 订阅形） ──
// bug：授权探针曾写成 `whenAccess(action) === true`——官方 whenAccess 返回 disposer 而非布尔，
// 授权恒 false → 桌面宿主永远回落内嵌浏览器。正解 = 官方 native picker 同径订阅。

describe('registerDirectoryFlowFace 授权门控（官方 whenAccess 订阅形同径）', () => {
  type AccessEffect = () => () => void
  type InjectServices = {
    readonly remoteAccess?: {
      readonly whenAccess?: (action: string, callback: () => () => void) => void
    }
  }
  function captureInject(services: InjectServices) {
    let injected: DirectoryFlowOwnerProps | undefined
    const slots = {
      inject: (_key: string, cb: () => (() => void) | undefined) => cb(),
      register: (options: { inject?: () => DirectoryFlowOwnerProps }) => {
        injected = options.inject?.()
        return () => {}
      },
    }
    const ctx: DirectoryFlowFaceCtx = {
      get: (name) =>
        name === 'workspaces'
          ? { list: sourceFake() }
          : name === 'locale'
            ? { bind: () => tFake }
            : services[name as keyof InjectServices],
    }
    registerDirectoryFlowFace(ctx, slots)
    return injected as { channels: () => { authorized: boolean } }
  }

  it('owner 形态：whenAccess 同步回调（官方 reconcile 立即安装）→ authorized=true', () => {
    const whenAccess = vi.fn((_action: string, callback: AccessEffect) => {
      const dispose = callback() // 官方 whenAllowed：allowed 时同步 ctx.effect(callback)
      return dispose
    })
    const { channels } = captureInject({ remoteAccess: { whenAccess } })
    expect(whenAccess).toHaveBeenCalledTimes(1)
    expect(whenAccess.mock.calls[0]![0]).toBe('directoryPicker/pick')
    expect(channels().authorized).toBe(true)
  })

  it('remote 形态未授权（回调未安装）→ authorized=false；授权到达后翻转 true；撤销后回落 false', () => {
    let install: AccessEffect | undefined
    let revoke: (() => void) | undefined
    const whenAccess = vi.fn((_action: string, callback: AccessEffect) => {
      install = callback
      return () => {
        revoke?.()
      }
    })
    const { channels } = captureInject({ remoteAccess: { whenAccess } })
    expect(channels().authorized).toBe(false) // fail-closed：未授权不放大
    revoke = install!()
    expect(channels().authorized).toBe(true)
    revoke!()
    expect(channels().authorized).toBe(false)
  })

  it('remoteAccess 缺席 / whenAccess 劣形 / 订阅抛错 → authorized=false（fail-soft 不炸装配）', () => {
    expect(captureInject({}).channels().authorized).toBe(false)
    expect(
      captureInject({ remoteAccess: { whenAccess: 'nope' } }).channels()
        .authorized,
    ).toBe(false)
    expect(
      captureInject({
        remoteAccess: {
          whenAccess: () => {
            throw new Error('boom')
          },
        },
      }).channels().authorized,
    ).toBe(false)
  })
})

// ── ② 缝组件形态（headless / open 上升沿 / return null） ─────────

describe('DirectoryFlowSeam（headless 占缝——Modal 承载 AddProjectFlow）', () => {
  it('open=false → return null（关闭态零 UI）；open 上升沿 → Modal 挂载（title=t(workspace.add)）', async () => {
    const mounted = await mount(createElement(DirectoryFlowSeam, seamProps()))
    expect(mounted.host.childNodes).toHaveLength(0)
    expect(bodyText()).not.toContain('添加项目')
    await mounted.render(
      createElement(DirectoryFlowSeam, seamProps({ open: true })),
    )
    expect(bodyText()).toContain('添加项目')
    expect(
      document.body.querySelectorAll('[role="dialog"], .dswf-rf, .dswf-ap')
        .length,
    ).toBeGreaterThan(0)
  })

  it('连续 open=true 只触发一次（armed ref 不重入）；open=false 收会话 → 回落 return null', async () => {
    const onCancel = vi.fn()
    const mounted = await mount(createElement(DirectoryFlowSeam, seamProps()))
    const openProps = seamProps({ open: true, onCancel })
    await mounted.render(createElement(DirectoryFlowSeam, openProps))
    expect(bodyText()).toContain('添加项目')
    // busy 期间官方保持 open=true——重渲染（同 props 再 render）不重入不重挂
    await mounted.render(createElement(DirectoryFlowSeam, openProps))
    expect(document.body.querySelectorAll('.dswf-ap')).toHaveLength(1)
    expect(onCancel).not.toHaveBeenCalled()
    // 下降沿收会话：Modal 撤下、零 onCancel（撤回是 owner 自主决策——不误报取消）
    await mounted.render(
      createElement(DirectoryFlowSeam, seamProps({ open: false, onCancel })),
    )
    expect(bodyText()).not.toContain('添加项目')
    expect(onCancel).not.toHaveBeenCalled()
    // 重武装：二次上升沿开新会话
    await mounted.render(
      createElement(DirectoryFlowSeam, seamProps({ open: true, onCancel })),
    )
    expect(bodyText()).toContain('添加项目')
  })

  it('busy=true 期间提交禁用（B7——可定位 disabled 面）+ 等待指示 + close ignore（busy pin）', async () => {
    const onCancel = vi.fn()
    const formPhase = selectDirectory(
      initialFlowState(),
      selectionOf('C:/proj', new Set()),
    )
    const mounted = await mount(
      createElement(
        DirectoryFlowSeam,
        seamProps({ open: true, busy: true, onCancel, initialFlow: formPhase }),
      ),
    )
    const button = submitButton()
    expect(button).not.toBeNull()
    expect(button!.disabled).toBe(true)
    expect(bodyText()).toContain('正在添加项目…')
    // busy pin：Esc/遮罩/✕（Modal onClose）ignore——不关闭不 onCancel
    await act(async () => {
      button!.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    })
    const closeButton = document.body.querySelector(
      'button[aria-label="关闭"], button[title="关闭"]',
    )
    if (closeButton !== null) {
      await act(async () => {
        ;(closeButton as HTMLButtonElement).dispatchEvent(
          new MouseEvent('click', { bubbles: true }),
        )
      })
    }
    expect(bodyText()).toContain('添加项目')
    expect(onCancel).not.toHaveBeenCalled()
    // busy 解除（createWorkspace 落地）→ 提交钮恢复可用
    await mounted.render(
      createElement(
        DirectoryFlowSeam,
        seamProps({ open: true, busy: false, initialFlow: formPhase }),
      ),
    )
    expect(submitButton()!.disabled).toBe(false)
  })

  it('非 busy 关闭 ≡ 取消（B6a——Modal onClose → onCancel 恰一次）', async () => {
    const onCancel = vi.fn()
    await mount(
      createElement(DirectoryFlowSeam, seamProps({ open: true, onCancel })),
    )
    expect(bodyText()).toContain('添加项目')
    const closeButton = document.body.querySelector(
      'button[aria-label="关闭"], button[title="关闭"]',
    ) as HTMLButtonElement | null
    expect(closeButton).not.toBeNull()
    await act(async () => {
      closeButton!.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    })
    expect(onCancel).toHaveBeenCalledTimes(1)
    expect(bodyText()).not.toContain('添加项目')
  })
})

// ── ③ attach 注册时序（官方先建 forge 后挂） ─────────────────────

describe('attachAfterOfficialLand（注册时序——快照 ready 且 canonical path 在场才 register）', () => {
  it('已落地（phase=ready 且 items 含 canonical path）→ 即刻 register（输入原样透传）', async () => {
    const calls: RpcCalls = { register: [] }
    const source = sourceFake(
      [{ path: 'C:/other' }, { path: 'C:/proj' }],
      'ready',
    )
    const result = await attachAfterOfficialLand(depsFake(source, calls), INPUT)
    expect(result).not.toBeNull()
    expect(calls.register).toEqual([INPUT])
  })

  it('快照 pending → subscribe 等待（不轮询），官方落地（ready + path 在场）才 register', async () => {
    const calls: RpcCalls = { register: [] }
    const source = sourceFake([], 'pending')
    const pending = attachAfterOfficialLand(depsFake(source, calls), INPUT)
    await act(async () => {}) // canonical 化前置 await（host 通道微任务）后 subscribe 落位
    expect(calls.register).toHaveLength(0) // 未落地零注册
    expect(source.listenerCount()).toBe(1)
    await act(async () => {
      source.land([{ path: 'C:/proj' }])
    })
    const result = await pending
    expect(result).not.toBeNull()
    expect(calls.register).toHaveLength(1)
    expect(source.listenerCount()).toBe(0) // 落地即退订
  })

  it('落地但 canonical path 不在场（分支项等）→ 继续等待零注册；放弃守卫 → 退订零注册', async () => {
    const calls: RpcCalls = { register: [] }
    const source = sourceFake([], 'pending')
    const guard = { abandoned: vi.fn(() => false) }
    const pending = attachAfterOfficialLand(
      depsFake(source, calls),
      INPUT,
      guard,
    )
    await act(async () => {
      source.land([{ path: 'C:/elsewhere' }])
    })
    expect(calls.register).toHaveLength(0)
    expect(source.listenerCount()).toBe(1)
    guard.abandoned = vi.fn(() => true)
    await act(async () => {
      source.land([{ path: 'C:/proj' }])
    })
    await expect(pending).resolves.toBeNull()
    expect(calls.register).toHaveLength(0) // 取消放弃零注册（B6a 零半注册）
    expect(source.listenerCount()).toBe(0)
  })

  it('onAbandon：放弃下降沿即退订（bug ef048e81——不等下一次快照事件）', async () => {
    const calls: RpcCalls = { register: [] }
    const source = sourceFake([], 'pending')
    const offSpy = vi.fn()
    const rawSubscribe = source.subscribe.bind(source)
    source.subscribe = (fn) => {
      const off = rawSubscribe(fn)
      return () => {
        offSpy()
        off()
      }
    }
    let abandoned = false
    let abandonCb: (() => void) | undefined
    const pending = attachAfterOfficialLand(depsFake(source, calls), INPUT, {
      abandoned: () => abandoned,
      onAbandon: (abandon) => {
        abandonCb = abandon
      },
    })
    await act(async () => {}) // canonical 化前置 await 后 subscribe 落位
    expect(source.listenerCount()).toBe(1)
    expect(abandonCb).toBeTypeOf('function')
    // 模拟 owner open 下降沿：置位 + 立即调已注册 abandon——同步退订（off spy 恰一次）
    abandoned = true
    abandonCb!()
    expect(offSpy).toHaveBeenCalledTimes(1)
    expect(source.listenerCount()).toBe(0)
    // 后续快照事件（即便落地）零注册、promise 以 null 结算
    await act(async () => {
      source.land([{ path: 'C:/proj' }])
    })
    await expect(pending).resolves.toBeNull()
    expect(calls.register).toHaveLength(0)
  })

  it('快照源缺席 = 返回 null 零注册（fail-soft）', async () => {
    const calls: RpcCalls = { register: [] }
    const result = await attachAfterOfficialLand(
      depsFake(undefined, calls),
      INPUT,
    )
    expect(result).toBeNull()
    expect(calls.register).toHaveLength(0)
  })

  it('非 canonical 输入经 host canonicalize 对账（bug 9d2905a4——junction/subst/大小写拼写，row.path = canonical 才 register）', async () => {
    const calls: RpcCalls = { register: [] }
    // 官方快照行 path = realpath canonical（createWorkspace 时点）；输入 = 非 canonical 拼写
    // （盘符大小写/分隔符/junction 入口）。判据 = row.path === canonicalize(input.workspaceDir)。
    const CANONICAL = 'C:\\Work\\ALPHA'
    const SPELLED = 'c:/work/alpha/'
    const canonicalCalls: string[] = []
    const source = sourceFake([{ path: CANONICAL }], 'ready')
    const deps: AttachDeps = {
      workspacesSource: () => source,
      makeClient: rpcFake(calls),
      canonicalize: async (p) => {
        canonicalCalls.push(p)
        return p === SPELLED ? CANONICAL : p // host realpath canonical fake 投影
      },
    }
    const result = await attachAfterOfficialLand(deps, {
      ...INPUT,
      workspaceDir: SPELLED,
    })
    expect(canonicalCalls).toEqual([SPELLED]) // 判据经注入 canonicalize 对账（非原样比对）
    expect(result).not.toBeNull()
    expect(calls.register).toEqual([{ ...INPUT, workspaceDir: SPELLED }]) // 注册输入原样透传
  })
})
