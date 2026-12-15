// 概览 dock tab 注册面契约（host-integration-fixes 裁决 1——project = dswf-overview
// priority 0 拥有者）：页型 + keyed body 两段落座、children 子槽声明表随行、类型撞车
// （task-loop 单装先注册）fail-soft 记挫 + 槽订阅补判重试一次、effect 级联清理。
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Context } from '@deepseek-ai/cordis'
import type { ISessions } from '@deepseek-ai/dsh-api-session-controller/client'
import type { IWorkspaces } from '@deepseek-ai/dsh-api-workspace-controller/client'
import type { UiWorkspace } from '@deepseek-ai/dsh-client-ui-workspace/client'
import type { SidebarRightTabDefinition } from '@deepseek-ai/dsh-client-ui-sidebar-right/client'
import {
  registerOverviewDockFace,
  type OverviewDockFaceDiagnostics,
} from './overview-dock-face.js'
import {
  registerKeyedSection,
  type KeyedSectionComponent,
  type KeyedSectionRegisterOptions,
  type SectionSlotsFace,
  type SlotEntryProjection,
} from '@dsh-forge/lib-ui/keyed-section-component'
import type { ForgeOverviewTabProps } from './dock-tabs/dock-tabs.js'
import type { ForgeWorkbenchBridge } from '@dsh-forge/lib-ui/workbench-service'
import { SIDEBAR_RIGHT_PANE_TAB_SLOT } from './official-seams.js'

const OVERVIEW_KEY = 'dswf-overview'

function asCtx<C>(value: C): Context {
  return value as Context
}

function sessionsStub(): ISessions {
  return Object.assign({} as ISessions, { list: () => [] })
}
function workspacesStub(): IWorkspaces {
  return Object.assign({} as IWorkspaces, { list: () => [] })
}
function uiWorkspaceStub(): UiWorkspace {
  return Object.assign({} as UiWorkspace, {
    openSession: () => {},
    openWorkspace: () => Promise.resolve(),
  })
}

type MountServiceKey = 'sessions' | 'workspaces' | 'uiWorkspace'
type MountServices = Partial<
  Record<MountServiceKey, ISessions | IWorkspaces | UiWorkspace>
>

/** forgeWorkbench 服务注册表假体（provide 拒重 + disposer 注销 + get/peek 现查） */
function serviceRegistry(): {
  get(name: string): ForgeWorkbenchBridge | undefined
  provide(name: string, value: ForgeWorkbenchBridge): () => void
  peek(name: string): ForgeWorkbenchBridge | undefined
} {
  const services = new Map<string, ForgeWorkbenchBridge>()
  return {
    get: (name) => services.get(name),
    provide: (name, value) => {
      if (services.has(name))
        throw new Error(`service "${name}" is already provided`)
      services.set(name, value)
      return () => {
        services.delete(name)
      }
    },
    peek: (name) => services.get(name),
  }
}

afterEach(() => {
  vi.restoreAllMocks()
})

interface Occupant {
  readonly name: string
  readonly key: string | undefined
  readonly priority: number
  readonly component: KeyedSectionComponent
}

/** sidebarRightTabs 注册表假体（register 可预占 id 抛错 + subscribe 同步失效通知——官方 SidebarRightTabRegistry 同型消费切片） */
interface SidebarRightTabsStub {
  register: (definition: SidebarRightTabDefinition) => () => void
  subscribe?: (listener: () => void) => () => void
}

class StrictSidebarTabs {
  readonly ids: string[]
  unsubscribeCalls = 0
  private readonly listeners: Set<() => void>
  constructor(ids: string[], listeners: Set<() => void>) {
    this.ids = ids
    this.listeners = listeners
  }
  register(definition: SidebarRightTabDefinition): () => void {
    if (this.ids.includes(definition.id))
      throw new Error(
        `sidebarRight: tab type id "${definition.id}" is already registered`,
      )
    this.ids.push(definition.id)
    for (const listener of this.listeners) listener()
    return () => {
      const i = this.ids.indexOf(definition.id)
      if (i >= 0) this.ids.splice(i, 1)
      for (const listener of this.listeners) listener()
    }
  }
  subscribe(listener: () => void): () => void {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
      this.unsubscribeCalls += 1
    }
  }
}

/** 假体 ctx 服务值域（tabs / forgeWorkbench / 官方服务替身） */
type FakeServiceValue =
  | SidebarRightTabsStub
  | ForgeWorkbenchBridge
  | ISessions
  | IWorkspaces
  | UiWorkspace

interface FakeDockCtx {
  get(name: string): FakeServiceValue | undefined
  reflect: {
    get(name: string): FakeServiceValue | undefined
    provide?(
      this: FakeDockCtx['reflect'],
      name: string,
      value: ForgeWorkbenchBridge,
    ): () => void
  }
  effect(factory: () => (() => void) | undefined, name?: string): undefined
  readonly tabs: SidebarRightTabsStub
  readonly strictTabs?: StrictSidebarTabs
  readonly services: ReturnType<typeof serviceRegistry>
  readonly provideCalls: boolean[]
  readonly effects: [string, () => (() => void) | undefined][]
  notifyRegistry(): void
  releaseOverviewType(): void
}

/** 官方 slots 同型假体（inject 声明缝 + keyed 拒收 + subscribe 通知——SectionSlotsFace 构造） */
function officialishSlots(): SectionSlotsFace & {
  occupants: Occupant[]
  notify(): void
  listeners: Set<() => void>
} {
  const declared = new Set([
    SIDEBAR_RIGHT_PANE_TAB_SLOT,
    'project.section.knowledge-dir',
  ])
  const occupants: Occupant[] = []
  const listeners = new Set<() => void>()
  const face: SectionSlotsFace & {
    occupants: Occupant[]
    notify(): void
    listeners: Set<() => void>
  } = {
    occupants,
    listeners,
    notify: () => {
      for (const listener of listeners) listener()
    },
    inject: (_key: string, cb: () => (() => void) | undefined) => {
      const dispose = cb()
      return () => {
        dispose?.()
      }
    },
    entries: (slot: string): readonly SlotEntryProjection[] =>
      occupants
        .filter((e) => e.name === slot)
        .map((e) => ({ options: { key: e.key, priority: e.priority } })),
    subscribe: (_slot: string, listener: () => void) => {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    register: (
      options: KeyedSectionRegisterOptions,
      component: KeyedSectionComponent,
    ) => {
      const name = options.name ?? ''
      if (!declared.has(name)) throw new Error(`slot "${name}" is not declared`)
      const priority = options.priority ?? 0
      const clash = occupants.find(
        (e) =>
          e.name === name && e.key === options.key && e.priority === priority,
      )
      if (clash)
        throw new Error(
          `keyed slot "${name}" already has an entry for key "${options.key}" at priority ${priority} — register at a different priority to shadow it (lowest renders)`,
        )
      occupants.push({ name, key: options.key, priority, component })
      return () => {
        const i = occupants.findIndex(
          (e) =>
            e.name === name && e.key === options.key && e.priority === priority,
        )
        if (i >= 0) occupants.splice(i, 1)
      }
    },
  }
  return face
}

/** 形状合法 ctx（sidebarRightTabs 假体 + forgeWorkbench 服务注册表——官方 registry/reflect 同型） */
function fakeCtx(
  taken: readonly string[] = [],
  options: { readonly strictTabs?: boolean } = {},
): FakeDockCtx {
  const effects: [string, () => (() => void) | undefined][] = []
  const listeners = new Set<() => void>()
  const takenIds = [...taken]
  const notify = (): void => {
    for (const listener of listeners) listener()
  }
  const services = serviceRegistry()
  // 官方 cordis provide 同型：方法内读 this（回归锚）——调用方必须以
  // reflect 为接收者调用，裸引用抽取调用即 this 脱绑抛 TypeError。
  const provideCalls: boolean[] = []
  const reflect: FakeDockCtx['reflect'] = {
    get: (name) => services.get(name),
    provide(
      this: FakeDockCtx['reflect'],
      name: string,
      value: ForgeWorkbenchBridge,
    ): () => void {
      provideCalls.push(this === reflect)
      if (this !== reflect)
        throw new TypeError(
          "Cannot read properties of undefined (reading 'ctx')",
        )
      return services.provide(name, value)
    },
  }
  const strictTabs =
    options.strictTabs === true
      ? new StrictSidebarTabs(takenIds, listeners)
      : undefined
  // 注册表单例（同一服务对象——用例可包装 register 注入其它拒绝形态）
  const tabs: SidebarRightTabsStub = strictTabs ?? {
    register: (definition: SidebarRightTabDefinition) => {
      if (takenIds.includes(definition.id))
        throw new Error(
          `sidebarRight: tab type id "${definition.id}" is already registered`,
        )
      takenIds.push(definition.id)
      // 官方 register：effect 体同步执行，enter 后 refresh() 同步通知监听器
      // （tab-registry.ts——通知发生在 register 返回之前）
      notify()
      return (): void => {
        const i = takenIds.indexOf(definition.id)
        if (i >= 0) takenIds.splice(i, 1)
        notify()
      }
    },
    subscribe: (listener: () => void) => {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
  }
  return {
    tabs,
    ...(strictTabs !== undefined ? { strictTabs } : {}),
    services,
    provideCalls,
    effects,
    notifyRegistry: notify,
    releaseOverviewType: () => {
      // task-loop 让位 = dispose 其页型注册（预占集移除 + registry 同步失效通知）
      const i = takenIds.indexOf(OVERVIEW_KEY)
      if (i >= 0) takenIds.splice(i, 1)
      notify()
    },
    get: (name: string) =>
      name === 'sidebarRightTabs' ? tabs : services.get(name),
    reflect,
    effect: (factory: () => (() => void) | undefined, name?: string) => {
      effects.push([name ?? '', factory])
      return undefined
    },
  }
}

function captureInjectFace(slots: SectionSlotsFace): {
  faceOf: () => ForgeOverviewTabProps
} {
  let face: (() => Record<never, never>) | undefined
  const original = slots.register!.bind(slots)
  slots.register = (options, component) => {
    if (options.inject !== undefined) face = options.inject
    return original(options, component)
  }
  return {
    faceOf: () => {
      if (face === undefined) throw new Error('inject 面未捕获')
      return face() as ForgeOverviewTabProps
    },
  }
}

describe('registerOverviewDockFace（裁决 1——project 概览拥有者两段注册）', () => {
  it('两段落座：页型注册 + keyed body priority 0 拥有者席位，诊断面双记', () => {
    const slots = officialishSlots()
    const diag = registerOverviewDockFace(asCtx(fakeCtx()), slots)
    expect(diag.registered).toContain('dswf-overview: dock tab type')
    expect(diag.registered).toContain(
      `${SIDEBAR_RIGHT_PANE_TAB_SLOT}:dswf-overview`,
    )
    const body = slots.occupants.find(
      (e) => e.name === SIDEBAR_RIGHT_PANE_TAB_SLOT && e.key === OVERVIEW_KEY,
    )
    expect(body?.priority).toBe(0)
    expect(body?.component).not.toBeUndefined()
  })

  it('children 声明表随行（knowledge-dir + AC 进度两子槽宿主单点声明）', () => {
    const slots = officialishSlots()
    registerOverviewDockFace(asCtx(fakeCtx()), slots)
    // 声明经 inject 声明缝 cb 同步落座——占位者 register 行含 children 字段（此处经假体
    // inject 直装 cb 验证声明不炸 + body 在座即拥有声明权）
    expect(
      slots.occupants.some(
        (e) => e.name === SIDEBAR_RIGHT_PANE_TAB_SLOT && e.key === OVERVIEW_KEY,
      ),
    ).toBe(true)
  })

  it('类型撞车补判（真机 task-loop 先装序）：撞车 deferred → 让位 dispose 即同步补判落座', () => {
    const slots = officialishSlots()
    const taken: string[] = [OVERVIEW_KEY]
    const ctx = fakeCtx(taken)
    const diag = registerOverviewDockFace(asCtx(ctx), slots)
    expect(diag.registered).not.toContain('dswf-overview: dock tab type')
    // task-loop 集成切换 dispose 页型——官方 registry disposer 内同步失效通知驱动补判
    // （不经 slots 槽变更代理——真机 r4 实证该代理通道补判未生效）
    ctx.releaseOverviewType()
    expect(
      diag.registered.filter((n) => n === 'dswf-overview: dock tab type'),
    ).toHaveLength(1)
    // 落座后后续通知零重复注册
    ctx.notifyRegistry()
    expect(
      diag.registered.filter((n) => n === 'dswf-overview: dock tab type'),
    ).toHaveLength(1)
  })

  it('类型撞车补判重挫不自灭：撞车未清的通知到达后仍可再试（直至落座）', () => {
    const slots = officialishSlots()
    const taken: string[] = [OVERVIEW_KEY]
    const ctx = fakeCtx(taken)
    const diag = registerOverviewDockFace(asCtx(ctx), slots)
    expect(diag.registered).not.toContain('dswf-overview: dock tab type')
    // 无关注册变更通知（撞车仍在座）——补判重挫但订阅链不灭
    taken.push('dswf-doc')
    ctx.notifyRegistry()
    expect(diag.registered).not.toContain('dswf-overview: dock tab type')
    // 撞车清后再通知 → 落座
    ctx.releaseOverviewType()
    expect(
      diag.registered.filter((n) => n === 'dswf-overview: dock tab type'),
    ).toHaveLength(1)
  })

  it('补判监听器重入安全（bug e32b0e9d）：落座 register 的同步 refresh 再入监听器不二次 tryRegisterType、零 deferred 告警、落座只记一次', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const info = vi.spyOn(console, 'info').mockImplementation(() => {})
    const slots = officialishSlots()
    const ctx = fakeCtx([OVERVIEW_KEY])
    let registerCalls = 0
    const baseRegister = ctx.tabs.register.bind(ctx.tabs)
    ctx.tabs.register = (definition) => {
      registerCalls += 1
      return baseRegister(definition)
    }
    const diag = registerOverviewDockFace(asCtx(ctx), slots)
    ctx.releaseOverviewType()
    expect(registerCalls).toBe(2) // 首撞 + 让位后落座；同步 refresh 再入零追加
    expect(
      diag.registered.filter((n) => n === 'dswf-overview: dock tab type'),
    ).toHaveLength(1)
    expect(
      info.mock.calls.filter((c) => String(c[0]).includes('retry registered')),
    ).toHaveLength(1)
    expect(
      warn.mock.calls.filter((c) => String(c[0]).includes('overview tab type')),
    ).toEqual([])
  })

  it('让位等待期不告警（bug e32b0e9d）：首撞 + 撞车未清的多次通知只留 1 条 info，零 warning', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const info = vi.spyOn(console, 'info').mockImplementation(() => {})
    const slots = officialishSlots()
    const taken: string[] = [OVERVIEW_KEY]
    const ctx = fakeCtx(taken)
    const diag = registerOverviewDockFace(asCtx(ctx), slots)
    for (let i = 0; i < 3; i += 1) ctx.notifyRegistry()
    expect(diag.registered).not.toContain('dswf-overview: dock tab type')
    expect(
      warn.mock.calls.filter((c) => String(c[0]).includes('overview tab type')),
    ).toEqual([])
    expect(
      info.mock.calls.filter((c) =>
        String(c[0]).includes('overview tab type registration deferred'),
      ),
    ).toHaveLength(1)
  })

  it('让位后仍无法落座（非 id 占用的注册拒绝）= 真实失败才 warning', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const slots = officialishSlots()
    const ctx = fakeCtx([OVERVIEW_KEY])
    const baseRegister = ctx.tabs.register.bind(ctx.tabs)
    let rejectOther = false
    ctx.tabs.register = (definition: SidebarRightTabDefinition) => {
      if (rejectOther)
        throw new Error(
          'sidebarRight: tab kind "dswf-overview" is already registered (fallback)',
        )
      return baseRegister(definition)
    }
    registerOverviewDockFace(asCtx(ctx), slots)
    rejectOther = true
    ctx.releaseOverviewType()
    expect(
      warn.mock.calls
        .map((c) => String(c[0]))
        .filter((m) => m.includes('overview tab type')),
    ).toHaveLength(1)
  })

  it('registry subscribe 缺席宿主：撞车 fail-soft 记挫不炸装配（无补判通道诚实降级）', () => {
    const slots = officialishSlots()
    const ctx = fakeCtx([OVERVIEW_KEY])
    delete ctx.tabs.subscribe
    expect(() => registerOverviewDockFace(asCtx(ctx), slots)).not.toThrow()
  })

  it('effect 级联清理：撤销器执行后 body 占用零残留', () => {
    const slots = officialishSlots()
    const ctx = fakeCtx()
    registerOverviewDockFace(asCtx(ctx), slots)
    const bodyEffect = ctx.effects.find(([name]) =>
      name.includes('dock tab body'),
    )
    expect(bodyEffect).not.toBeUndefined()
    bodyEffect?.[1]()?.()
    expect(slots.occupants.filter((e) => e.key === OVERVIEW_KEY)).toEqual([])
  })

  it('Bug 行「添加到会话」装配：入座时 sessions + uiWorkspace 在场 = inject 面递达 addBugToSession；uiWorkspace 缺席 = 键缺席（按钮不呈现）', () => {
    const sessions = sessionsStub()
    const workspaces = workspacesStub()
    const mount = (services: MountServices): ForgeOverviewTabProps => {
      const slots = officialishSlots()
      const { faceOf } = captureInjectFace(slots)
      const ctx = fakeCtx()
      const baseGet = ctx.get.bind(ctx)
      ctx.get = (name: string) =>
        services[name as MountServiceKey] ?? baseGet(name)
      ctx.reflect = { get: (name: string) => services[name as MountServiceKey] }
      registerOverviewDockFace(asCtx(ctx), slots)
      return faceOf()
    }
    expect(mount({ sessions, workspaces }).addBugToSession).toBeUndefined()
    expect(
      mount({ sessions, workspaces, uiWorkspace: uiWorkspaceStub() })
        .addBugToSession,
    ).toBeTypeOf('function')
  })

  it('「打开新会话」装配：sessions + uiWorkspace 在场 = inject 面递达 openSession（openSessionWithPreset 在场）；uiWorkspace 缺席 = 键缺席（行头按钮不呈现）', () => {
    const sessions = sessionsStub()
    const workspaces = workspacesStub()
    const mount = (services: MountServices): ForgeOverviewTabProps => {
      const slots = officialishSlots()
      const { faceOf } = captureInjectFace(slots)
      const ctx = fakeCtx()
      const baseGet = ctx.get.bind(ctx)
      ctx.get = (name: string) =>
        services[name as MountServiceKey] ?? baseGet(name)
      ctx.reflect = { get: (name: string) => services[name as MountServiceKey] }
      registerOverviewDockFace(asCtx(ctx), slots)
      return faceOf()
    }
    expect('openSession' in mount({ sessions, workspaces })).toBe(false)
    const face = mount({
      sessions,
      workspaces,
      uiWorkspace: uiWorkspaceStub(),
    })
    expect(face.openSession).toBeTypeOf('object')
    expect(face.openSession?.openSessionWithPreset).toBeTypeOf('function')
  })

  it('registerKeyedSection 直用对照：slots 劣形返回 undefined（fail-soft 不注册）', () => {
    expect(
      registerKeyedSection(undefined, {
        slot: SIDEBAR_RIGHT_PANE_TAB_SLOT,
        key: OVERVIEW_KEY,
        component: () => null,
      }),
    ).toBeUndefined()
  })

  it('face 级共享桥（M3 服务键）：装配期经 forgeWorkbench 键登记桥；inject 切片与登记桥同源', () => {
    const slots = officialishSlots()
    const { faceOf } = captureInjectFace(slots)
    const ctx = fakeCtx()
    registerOverviewDockFace(asCtx(ctx), slots)
    // 装配期登记：forgeWorkbench 服务在座，桥快照为合法初值
    const provided = ctx.services.peek('forgeWorkbench')
    expect(provided).toBeInstanceOf(Object)
    expect(provided!.getSnapshot().overview.projectId).toBeNull()
    // inject 切片订读同桥（同桥零镜像）：写登记桥 → 切片快照同步更新
    provided!.setOverviewContext({ projectId: 'p-9', workspaceId: null })
    const slice = faceOf().bridge!
    expect(slice.getSnapshot().overview.projectId).toBe('p-9')
    // 写面透传（任务弹窗/转移对话框通道）
    expect(typeof slice.openTaskDrawer).toBe('function')
    expect(typeof slice.openTaskTransition).toBe('function')
    // 登记撤销归 effect 级联：dispose 后服务注销
    const bridgeEffect = ctx.effects.find(([name]) =>
      name.includes('forgeWorkbench'),
    )
    expect(bridgeEffect).not.toBeUndefined()
    bridgeEffect?.[1]()?.()
    expect(ctx.services.peek('forgeWorkbench')).toBeUndefined()
  })

  it('同名服务已登记：复用存活桥不抛错、不重复登记（dispose no-op——不持有他实例注销责任）', () => {
    const slots = officialishSlots()
    const ctx = fakeCtx()
    const first = registerOverviewDockFace(asCtx(ctx), slots)
    const registered = ctx.services.peek('forgeWorkbench')
    // 同一 ctx 二次装配（热更新竞态同象）：不抛错，服务键下仍是首装配的桥
    expect(() =>
      registerOverviewDockFace(asCtx(ctx), officialishSlots()),
    ).not.toThrow()
    expect(ctx.services.peek('forgeWorkbench')).toBe(registered)
    expect(first.registered).toContain(
      `${SIDEBAR_RIGHT_PANE_TAB_SLOT}:dswf-overview`,
    )
  })

  it('已登记桥经 dispose 失效（宿主注销 + 标识置空）：再装配时在新名下重新登记新桥', () => {
    const slots = officialishSlots()
    const ctx = fakeCtx()
    registerOverviewDockFace(asCtx(ctx), slots)
    const first = ctx.services.peek('forgeWorkbench')
    // 首装配的登记撤销（effect 级联）——桥失效（服务注销）
    const bridgeEffect = ctx.effects.find(([name]) =>
      name.includes('forgeWorkbench'),
    )
    bridgeEffect?.[1]()?.()
    expect(ctx.services.peek('forgeWorkbench')).toBeUndefined()
    // 再装配：判无主 → 自己名下登记新桥
    registerOverviewDockFace(asCtx(ctx), slots)
    const second = ctx.services.peek('forgeWorkbench')
    expect(second).toBeInstanceOf(Object)
    expect(second).not.toBe(first)
  })

  it('reflect.provide 缝缺席：装配不炸，桥降级为本地桥（概览 body 订读零中断）', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const slots = officialishSlots()
    const { faceOf } = captureInjectFace(slots)
    const ctx = fakeCtx()
    ctx.reflect = { get: () => undefined }
    expect(() => registerOverviewDockFace(asCtx(ctx), slots)).not.toThrow()
    expect(
      warn.mock.calls.some((c) => String(c[0]).includes('forgeWorkbench')),
    ).toBe(true)
    const slice = faceOf().bridge!
    expect(typeof slice.getSnapshot).toBe('function')
  })

  it('回归（bug 61051a4f）：桥登记以 reflect 为接收者调用官方 provide（读 this 的替身断言 receiver），桥在座', () => {
    const slots = officialishSlots()
    const ctx = fakeCtx()
    registerOverviewDockFace(asCtx(ctx), slots)
    // 替身 provide 读 this（真机读 this.ctx）——每次调用接收者均为 reflect 对象
    expect(ctx.provideCalls.length).toBeGreaterThan(0)
    expect(ctx.provideCalls.every((hit) => hit)).toBe(true)
    expect(ctx.services.peek('forgeWorkbench')).toBeInstanceOf(Object)
  })

  it('回归（bug 61051a4f）：provide 抛错不留半注册——装配不炸、页型 + keyed body 双段落座（task-loop 后续同名页型登记走让位路径，无 already registered 级联拒绝）', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const slots = officialishSlots()
    const ctx = fakeCtx()
    const baseRegister = ctx.tabs.register.bind(ctx.tabs)
    const taskLoopSees = (): boolean => {
      try {
        const dispose = baseRegister({
          id: OVERVIEW_KEY,
          kind: OVERVIEW_KEY,
          title: () => OVERVIEW_KEY,
        })
        dispose()
        return false // project 未登记——task-loop 反而能登记（半注册铁证）
      } catch {
        return true // already registered 拒绝 = project 页型在座（预期双段归属 project）
      }
    }
    // 桥登记段抛错（官方 provide 竞速上抛同象）：装配整体不得弃装
    ctx.reflect.provide = () => {
      throw new Error('service "forgeWorkbench" is already provided')
    }
    let diag: OverviewDockFaceDiagnostics | undefined
    expect(() => {
      diag = registerOverviewDockFace(asCtx(ctx), slots)
    }).not.toThrow()
    expect(diag?.registered).toContain('dswf-overview: dock tab type')
    expect(diag?.registered).toContain(
      `${SIDEBAR_RIGHT_PANE_TAB_SLOT}:dswf-overview`,
    )
    expect(taskLoopSees()).toBe(true)
    expect(
      warn.mock.calls.some((c) => String(c[0]).includes('registration failed')),
    ).toBe(false)
    expect(
      warn.mock.calls.some((c) => String(c[0]).includes('桥登记失败')),
    ).toBe(true)
  })
})

describe('回归（M11 脱 this 裸调——严格接收者替身）', () => {
  it('StrictSidebarTabs（register 读 this.ids）：页型首登成功，零 TypeError 降级告警', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const info = vi.spyOn(console, 'info').mockImplementation(() => {})
    const slots = officialishSlots()
    const ctx = fakeCtx([], { strictTabs: true })
    const diag = registerOverviewDockFace(asCtx(ctx), slots)
    expect(diag.registered).toContain('dswf-overview: dock tab type')
    expect(
      warn.mock.calls.filter((c) =>
        String(c[0]).includes('overview tab type registration failed'),
      ),
    ).toEqual([])
    expect(
      info.mock.calls.filter((c) =>
        String(c[0]).includes('registration deferred'),
      ),
    ).toEqual([])
  })

  it('撞车让位后 subscribe 补判成功并退订（unsubscribe 恰一次，落座后零重复注册）', () => {
    const slots = officialishSlots()
    const ctx = fakeCtx([OVERVIEW_KEY], { strictTabs: true })
    const diag = registerOverviewDockFace(asCtx(ctx), slots)
    expect(diag.registered).not.toContain('dswf-overview: dock tab type')
    ctx.releaseOverviewType()
    expect(
      diag.registered.filter((n) => n === 'dswf-overview: dock tab type'),
    ).toHaveLength(1)
    expect(ctx.strictTabs?.unsubscribeCalls).toBe(1)
    ctx.notifyRegistry()
    expect(
      diag.registered.filter((n) => n === 'dswf-overview: dock tab type'),
    ).toHaveLength(1)
    expect(ctx.strictTabs?.unsubscribeCalls).toBe(1)
  })
})
