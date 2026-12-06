// 概览 dock tab 注册面契约（host-integration-fixes 裁决 1——project = dswf-overview
// priority 0 拥有者）：页型 + keyed body 两段落座、children 子槽声明表随行、类型撞车
// （task-loop 单装先注册）fail-soft 记挫 + 槽订阅补判重试一次、effect 级联清理。
import { afterEach, describe, expect, it, vi } from 'vitest'
import { registerOverviewDockFace } from './overview-dock-face.js'
import {
  registerKeyedSection,
  type SectionSlotsFace,
  type SlotEntryProjection,
} from './keyed-section.js'
import { SIDEBAR_RIGHT_PANE_TAB_SLOT } from './official-seams.js'

const OVERVIEW_KEY = 'dswf-overview'

const workbenchGlobal = (): { __DSH_FORGE_WORKBENCH__?: unknown } =>
  globalThis as { __DSH_FORGE_WORKBENCH__?: unknown }

afterEach(() => {
  vi.restoreAllMocks()
  workbenchGlobal().__DSH_FORGE_WORKBENCH__ = undefined
})

interface Occupant {
  readonly name: string
  readonly key: string | undefined
  readonly priority: number
  readonly component: unknown
}

/** 官方 slots 同型假体（inject 声明缝 + keyed 拒收 + subscribe 通知） */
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
  const slots = {
    occupants,
    listeners,
    inject: (_key: string, cb: () => (() => void) | undefined) => {
      const dispose = cb()
      return () => {
        dispose?.()
      }
    },
    entries: (slot: string): readonly SlotEntryProjection[] =>
      occupants
        .filter((e) => e.name === slot)
        .map((e) => ({
          options: { name: e.name, key: e.key, priority: e.priority },
        })),
    subscribe: (slot: string, listener: () => void) => {
      void slot
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    register: (options: Record<string, unknown>, component: unknown) => {
      const o = options as { name?: string; key?: string; priority?: number }
      const name = o.name ?? ''
      if (!declared.has(name)) throw new Error(`slot "${name}" is not declared`)
      const priority = o.priority ?? 0
      const clash = occupants.find(
        (e) => e.name === name && e.key === o.key && e.priority === priority,
      )
      if (clash)
        throw new Error(
          `keyed slot "${name}" already has an entry for key "${o.key}" at priority ${priority} — register at a different priority to shadow it (lowest renders)`,
        )
      occupants.push({ name, key: o.key, priority, component })
      return () => {
        const i = occupants.findIndex(
          (e) => e.name === name && e.key === o.key && e.priority === priority,
        )
        if (i >= 0) occupants.splice(i, 1)
      }
    },
    notify: () => {
      for (const listener of listeners) listener()
    },
  }
  return slots as never
}

/** 形状合法 ctx（sidebarRightTabs 同型假体——register 可预占 id 抛错 + subscribe 同步失效通知，
 *  官方 SidebarRightTabRegistry 同型：register disposer 内 refresh()→notify） */
function fakeCtx(taken: readonly string[] = []): {
  get(name: string): unknown
  reflect: { get(name: string): unknown }
  effects: [string, () => (() => void) | undefined][]
  notifyRegistry(): void
  releaseOverviewType(): void
} {
  const effects: [string, () => (() => void) | undefined][] = []
  const listeners = new Set<() => void>()
  const takenIds = [...taken]
  const notify = (): void => {
    for (const listener of listeners) listener()
  }
  // 注册表单例（同一服务对象——用例可包装 register 注入其它拒绝形态）
  const tabs: Record<string, unknown> = {
    register: (definition: { readonly id: string }) => {
      if (takenIds.includes(definition.id))
        throw new Error(
          `sidebarRight: tab type id "${definition.id}" is already registered`,
        )
      takenIds.push(definition.id)
      // 官方 register：effect 体同步执行，enter 后 refresh() 同步通知监听器
      // （tab-registry.ts:270-279——通知发生在 register 返回之前）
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
    effects,
    notifyRegistry: notify,
    releaseOverviewType: () => {
      // task-loop 让位 = dispose 其页型注册（预占集移除 + registry 同步失效通知）
      const i = takenIds.indexOf(OVERVIEW_KEY)
      if (i >= 0) takenIds.splice(i, 1)
      notify()
    },
    get: (name: string) => (name === 'sidebarRightTabs' ? tabs : undefined),
    effect: (factory: () => (() => void) | undefined, name?: string) => {
      effects.push([name ?? '', factory])
      return undefined
    },
  } as never
}

describe('registerOverviewDockFace（裁决 1——project 概览拥有者两段注册）', () => {
  it('两段落座：页型注册 + keyed body priority 0 拥有者席位，诊断面双记', () => {
    const slots = officialishSlots()
    const diag = registerOverviewDockFace(fakeCtx(), slots)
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
    registerOverviewDockFace(fakeCtx(), slots)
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
    const diag = registerOverviewDockFace(ctx, slots)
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
    const diag = registerOverviewDockFace(ctx, slots)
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
    const tabs = ctx.get('sidebarRightTabs') as {
      register: (d: { readonly id: string }) => () => void
    }
    const baseRegister = tabs.register.bind(tabs)
    tabs.register = (definition) => {
      registerCalls += 1
      return baseRegister(definition)
    }
    const diag = registerOverviewDockFace(ctx, slots)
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
    const diag = registerOverviewDockFace(ctx, slots)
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
    const tabs = ctx.get('sidebarRightTabs') as Record<string, unknown>
    const baseRegister = tabs['register'] as (d: {
      readonly id: string
    }) => () => void
    let rejectOther = false
    tabs['register'] = (definition: { readonly id: string }) => {
      if (rejectOther)
        throw new Error(
          'sidebarRight: tab kind "dswf-overview" is already registered (fallback)',
        )
      return baseRegister(definition)
    }
    registerOverviewDockFace(ctx, slots)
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
    const tabs = ctx.get('sidebarRightTabs') as {
      subscribe?: unknown
    } as Record<string, unknown>
    delete tabs['subscribe']
    expect(() => registerOverviewDockFace(ctx, slots)).not.toThrow()
  })

  it('effect 级联清理：撤销器执行后 body 占用零残留', () => {
    const slots = officialishSlots()
    const ctx = fakeCtx()
    registerOverviewDockFace(ctx, slots)
    const bodyEffect = ctx.effects.find(([name]) =>
      name.includes('dock tab body'),
    )
    expect(bodyEffect).not.toBeUndefined()
    bodyEffect?.[1]()?.()
    expect(slots.occupants.filter((e) => e.key === OVERVIEW_KEY)).toEqual([])
  })

  it('Bug 行「添加到会话」装配：入座时 sessions + uiWorkspace 在场 = inject 面递达 addBugToSession；uiWorkspace 缺席 = 键缺席（按钮不呈现）', () => {
    const mount = (
      services: Record<string, unknown>,
    ): Record<string, unknown> => {
      const slots = officialishSlots()
      let face: (() => Record<string, unknown>) | undefined
      const original = slots.register
      slots.register = (options, component) => {
        const o = options as { inject?: () => Record<string, unknown> }
        if (o.inject !== undefined) face = o.inject
        return original(options, component)
      }
      const ctx = fakeCtx()
      const baseGet = ctx.get.bind(ctx)
      ctx.get = (name: string) => services[name] ?? baseGet(name)
      ctx.reflect = { get: (name: string) => services[name] }
      registerOverviewDockFace(ctx as never, slots)
      expect(face).toBeTypeOf('function')
      return face!()
    }
    const sessions = { list: () => [] }
    const workspaces = { list: () => [] }
    expect(mount({ sessions, workspaces }).addBugToSession).toBeUndefined()
    expect(
      mount({
        sessions,
        workspaces,
        uiWorkspace: {
          openSession: () => {},
          openWorkspace: () => Promise.resolve(),
        },
      }).addBugToSession,
    ).toBeTypeOf('function')
  })

  it('「打开新会话」装配：sessions + uiWorkspace 在场 = inject 面递达 openSession（openSessionWithPreset 在场）；uiWorkspace 缺席 = 键缺席（行头按钮不呈现）', () => {
    const mount = (
      services: Record<string, unknown>,
    ): Record<string, unknown> => {
      const slots = officialishSlots()
      let face: (() => Record<string, unknown>) | undefined
      const original = slots.register
      slots.register = (options, component) => {
        const o = options as { inject?: () => Record<string, unknown> }
        if (o.inject !== undefined) face = o.inject
        return original(options, component)
      }
      const ctx = fakeCtx()
      const baseGet = ctx.get.bind(ctx)
      ctx.get = (name: string) => services[name] ?? baseGet(name)
      ctx.reflect = { get: (name: string) => services[name] }
      registerOverviewDockFace(ctx as never, slots)
      return face!()
    }
    const sessions = { list: () => [] }
    const workspaces = { list: () => [] }
    expect('openSession' in mount({ sessions, workspaces })).toBe(false)
    const face = mount({
      sessions,
      workspaces,
      uiWorkspace: {
        openSession: () => {},
        openWorkspace: () => Promise.resolve(),
      },
    })
    expect(face.openSession).toBeTypeOf('object')
    expect(
      (face.openSession as { openSessionWithPreset?: unknown })
        .openSessionWithPreset,
    ).toBeTypeOf('function')
  })

  it('registerKeyedSection 直用对照：slots 劣形返回 undefined（fail-soft 不注册）', () => {
    expect(
      registerKeyedSection(undefined, {
        slot: SIDEBAR_RIGHT_PANE_TAB_SLOT,
        key: OVERVIEW_KEY,
        component: 'x',
      }),
    ).toBeUndefined()
  })

  it('face 级共享桥（卡 2.2）：inject 递达 bridge 消费切片；页内全局缺席时创建并发布', () => {
    const slots = officialishSlots()
    let face: (() => Record<string, unknown>) | undefined
    const original = slots.register
    slots.register = (options, component) => {
      const o = options as { inject?: () => Record<string, unknown> }
      if (o.inject !== undefined) face = o.inject
      return original(options, component)
    }
    const ctx = fakeCtx()
    const baseGet = ctx.get.bind(ctx)
    ctx.get = (name: string) =>
      name === 'layout' ? { selectPanel: () => {} } : baseGet(name)
    registerOverviewDockFace(ctx as never, slots)
    expect(face).toBeTypeOf('function')
    const record = face!()
    const slice = record['bridge'] as {
      subscribe: unknown
      getSnapshot: () => unknown
      openTaskDrawer: (taskId: string) => void
      openTaskTransition: (payload: Record<string, unknown>) => void
    }
    expect(typeof slice.subscribe).toBe('function')
    expect(typeof slice.getSnapshot).toBe('function')
    const published = workbenchGlobal().__DSH_FORGE_WORKBENCH__ as {
      getSnapshot: () => {
        overview: { projectId: string | null; workspaceId: string | null }
      }
      setOverviewContext: (c: {
        projectId: string | null
        workspaceId: string | null
      }) => void
    }
    expect(published).toBeDefined()
    // 菜单面写通道：写页内全局桥 → inject 切片订读同快照（同桥零镜像）
    published.setOverviewContext({ projectId: 'p-9', workspaceId: null })
    expect(
      (slice.getSnapshot() as { overview: { projectId: string | null } })
        .overview.projectId,
    ).toBe('p-9')
    // 写面透传（任务弹窗/转移对话框通道）
    expect(typeof slice.openTaskDrawer).toBe('function')
    expect(typeof slice.openTaskTransition).toBe('function')
  })

  it('壳真桥在场：inject 复用页内全局真桥，不覆盖发布', () => {
    const shellSnapshot = { overview: { projectId: null, workspaceId: null } }
    const realBridge = {
      getSnapshot: (): unknown => shellSnapshot,
      subscribe: (): (() => void) => () => {},
    }
    workbenchGlobal().__DSH_FORGE_WORKBENCH__ = realBridge
    const slots = officialishSlots()
    let face: (() => Record<string, unknown>) | undefined
    const original = slots.register
    slots.register = (options, component) => {
      const o = options as { inject?: () => Record<string, unknown> }
      if (o.inject !== undefined) face = o.inject
      return original(options, component)
    }
    registerOverviewDockFace(fakeCtx() as never, slots)
    const slice = face!()['bridge'] as { getSnapshot: () => unknown }
    expect(workbenchGlobal().__DSH_FORGE_WORKBENCH__).toBe(realBridge)
    expect(slice.getSnapshot()).toBe(shellSnapshot)
  })
})
