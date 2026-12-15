// workspace-menu-face 注册面单测（spec project-officialization-closing §2.2）——
// 注册入参（target workspace / order 200 介于官方重命名 100 与删除 300 之间）、
// 主项目行判别（anchor-resolver 解析缝 + 主路径相等）、图标槽（contextMenu.icon 自有 key）、
// wrap translate 文字解析、远端权限零访问、ctx.contextMenus 缺席降级；点击动作 / 缺席
// 路径诊断经 emitDiag / 源码零 console 直落（结构测试）。
// 替身构造：真 cordis Context + extend 服务覆盖层（own 属性覆盖 mixin 面）；装配锚段用真 plugin fiber。
import { readdirSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { Context } from '@deepseek-ai/cordis'
import type { MenuAction } from '@deepseek-ai/dsh-client-ui-context-menu/client'
import type {
  KeyedSectionComponent,
  KeyedSectionRegisterOptions,
} from '@dsh-forge/lib-ui/keyed-section-component'
import type { ForgeWorkbenchBridge } from '@dsh-forge/lib-ui/workbench-service'
import type { DiagEventPayload } from '@dsh-forge/lib-api/diag'
import { describe, expect, it, vi } from 'vitest'
import { initialOverviewContext } from './dock-tabs/bridge-mirror.js'
import { DSWF_OVERVIEW_TAB_KIND } from './dock-tabs/dock-tabs.js'
import {
  MENU_ORDER_WORKSPACE_OVERVIEW,
  WORKSPACE_OVERVIEW_ICON_KEY,
  WORKSPACE_OVERVIEW_LABEL,
  WORKSPACE_OVERVIEW_MENU_ID,
  registerWorkspaceMenuFace,
} from './workspace-menu-face.js'

/** 官方 workspace 目标形状（workspace src/client/contract/slots.ts 同型） */
interface WorkspaceTarget {
  readonly workspaceId: string
  readonly path: string
  readonly displayTitle: string
}

/** 工作台桥服务键（lib-ui 单源——现役桥经 forgeWorkbench 服务键取面函数现取） */
const FORGE_WORKBENCH_SERVICE = 'forgeWorkbench'

interface ContextMenusFake {
  register: (c: RegisteredContribution) => () => void
}

interface SlotsFake {
  inject: (name: string, factory: () => Generator<() => void>) => void
  register: (
    options: KeyedSectionRegisterOptions,
    component: KeyedSectionComponent,
  ) => () => void
}

interface LocaleFake {
  getLocale: () => { active: string }
  bind: (ns: string) => (key: string) => string
}

/** 诊断 emit 切片（ctx.emit 消费切片——DiagEventPayload 类型化载荷） */
type EmitFake = (event: string, payload: DiagEventPayload) => void

interface RegisteredContribution {
  readonly id: string
  readonly target: string
  readonly order: number
  readonly resolve: (
    target: WorkspaceTarget,
    signal: AbortSignal,
  ) => Promise<readonly MenuAction[]>
}

const signal = () => new AbortController().signal

/** 官方 contextMenus 服务替身（register 记账） */
function fakeCtx(options?: {
  contextMenus?: ContextMenusFake | undefined
  locale?: LocaleFake | undefined
  slots?: SlotsFake | undefined
  emit?: EmitFake | undefined
  sidebarRight?: SidebarRightFake
  /** forgeWorkbench 服务键桥替身（ctx.get 现查——缺席 = 取面 undefined 降级；替身只装被消费切片） */
  forgeWorkbench?: Pick<ForgeWorkbenchBridge, 'setOverviewContext'> | undefined
}): {
  ctx: Context
  contributions: RegisteredContribution[]
  iconRegisters: Array<{
    options: KeyedSectionRegisterOptions
    component: KeyedSectionComponent
  }>
  translateCalls: Array<{ ns: string; key: string }>
  effectFactories: Array<() => (() => void) | void>
} {
  const contributions: RegisteredContribution[] = []
  const iconRegisters: Array<{
    options: KeyedSectionRegisterOptions
    component: KeyedSectionComponent
  }> = []
  const translateCalls: Array<{ ns: string; key: string }> = []
  const effectFactories: Array<() => (() => void) | void> = []
  const hasContextMenusOption =
    options !== undefined && 'contextMenus' in options
  const contextMenus: ContextMenusFake | undefined = hasContextMenusOption
    ? options!.contextMenus
    : {
        register: vi.fn((c: RegisteredContribution) => {
          contributions.push(c)
          return () => {}
        }),
      }
  const slots: SlotsFake | undefined =
    options?.['slots'] === undefined
      ? {
          inject: (name: string, factory: () => Generator<() => void>) => {
            void name
            // register 替身负责记账——inject 迭代驱动 generator body（官方 keyed inject 同语义）
            for (const item of factory()) void item
          },
          register: (
            opts: KeyedSectionRegisterOptions,
            component: KeyedSectionComponent,
          ) => {
            iconRegisters.push({ options: opts, component })
            return () => undefined
          },
        }
      : options.slots
  const locale: LocaleFake | undefined =
    options?.locale === undefined
      ? {
          // zh 激活桩：bind → 查键（wrap 缝入口），键透传（覆盖表键之外的键原样返回）
          getLocale: () => ({ active: 'zh-CN' }),
          bind: (ns: string) => (key: string) => {
            translateCalls.push({ ns, key })
            return key
          },
        }
      : options.locale
  const ctx = new Context().extend({
    effect: vi.fn(
      (factory: () => (() => void) | void, _name?: string): (() => void) => {
        effectFactories.push(factory)
        factory()
        return () => undefined
      },
    ),
    get: (name: string) =>
      name === 'contextMenus'
        ? contextMenus
        : name === 'slots'
          ? slots
          : name === 'sidebarRight'
            ? options?.sidebarRight
            : name === FORGE_WORKBENCH_SERVICE
              ? options?.forgeWorkbench
              : undefined,
    locale,
    ...(options?.emit !== undefined ? { emit: options.emit } : {}),
  })
  return { ctx, contributions, iconRegisters, translateCalls, effectFactories }
}

const mainRowDeps = () => ({
  resolveProjectRow: vi.fn(() => Promise.resolve({ id: 'p-1' })),
})

describe('registerWorkspaceMenuFace（官方项目行菜单——spec §2.2 / 卡 2.1）', () => {
  it('[AC-1] 经 ctx.effect 注册 target=workspace、order=200 的菜单贡献', async () => {
    const { ctx, contributions, effectFactories } = fakeCtx()
    const result = registerWorkspaceMenuFace(ctx, mainRowDeps())
    expect(result.registered.length).toBeGreaterThan(0)
    expect(effectFactories).toHaveLength(1)
    expect(contributions).toHaveLength(1)
    const c = contributions[0]!
    expect(c.id).toBe(WORKSPACE_OVERVIEW_MENU_ID)
    expect(c.target).toBe('workspace')
    expect(c.order).toBe(MENU_ORDER_WORKSPACE_OVERVIEW)
    expect(typeof c.resolve).toBe('function')
  })

  it('[AC-10/11] order 严格介于官方重命名（100）与删除（300）之间', () => {
    const OFFICIAL_WORKSPACE_RENAME_ORDER = 100
    const OFFICIAL_WORKSPACE_DELETE_ORDER = 300
    const { ctx, contributions } = fakeCtx()
    registerWorkspaceMenuFace(ctx)
    const c = contributions[0]!
    expect(c.order).toBeGreaterThan(OFFICIAL_WORKSPACE_RENAME_ORDER)
    expect(c.order).toBeLessThan(OFFICIAL_WORKSPACE_DELETE_ORDER)
  })

  it('[AC-5/6] 主项目行：解析缝以目标行 path 调用且命中 → resolve 返回一项', async () => {
    const { ctx, contributions } = fakeCtx()
    const deps = mainRowDeps()
    registerWorkspaceMenuFace(ctx, deps)
    const target: WorkspaceTarget = {
      workspaceId: 'w-1',
      path: 'C:\\forge\\p1',
      displayTitle: 'p1',
    }
    const actions = await contributions[0]!.resolve(target, signal())
    expect(deps.resolveProjectRow).toHaveBeenCalledWith('C:\\forge\\p1')
    expect(actions).toHaveLength(1)
    expect(actions[0]!.id).toBe('open-project-overview')
  })

  it('[AC-7] worktree 成员行（解析缝未命中主路径）→ resolve 返回空数组', async () => {
    const { ctx, contributions } = fakeCtx()
    registerWorkspaceMenuFace(ctx, {
      resolveProjectRow: vi.fn(() => Promise.resolve(undefined)),
    })
    const target: WorkspaceTarget = {
      workspaceId: 'w-2',
      path: 'C:\\forge\\p1\\.worktrees\\wt-a',
      displayTitle: 'wt-a',
    }
    const actions = await contributions[0]!.resolve(target, signal())
    expect(actions).toEqual([])
  })

  it('[AC-8] 非 forge 项目行（解析缝不命中）→ resolve 返回空数组', async () => {
    const { ctx, contributions } = fakeCtx()
    registerWorkspaceMenuFace(ctx, {
      resolveProjectRow: vi.fn(() => Promise.resolve(undefined)),
    })
    const target: WorkspaceTarget = {
      workspaceId: 'w-3',
      path: 'D:\\plain\\not-forge',
      displayTitle: 'other',
    }
    const actions = await contributions[0]!.resolve(target, signal())
    expect(actions).toEqual([])
  })

  it('[AC-2] 菜单项文字「打开项目概览」且经 translate 缝解析（zh 激活桩）', async () => {
    const { ctx, contributions, translateCalls } = fakeCtx()
    registerWorkspaceMenuFace(ctx, mainRowDeps())
    const target: WorkspaceTarget = {
      workspaceId: 'w-1',
      path: 'C:\\forge\\p1',
      displayTitle: 'p1',
    }
    const actions = await contributions[0]!.resolve(target, signal())
    expect(actions[0]!.label).toBe(WORKSPACE_OVERVIEW_LABEL)
    expect(WORKSPACE_OVERVIEW_LABEL).toBe('打开项目概览')
    expect(translateCalls.length).toBeGreaterThan(0)
    expect(translateCalls[0]!.key).toBe(WORKSPACE_OVERVIEW_LABEL)
  })

  it('[AC-3] 图标：经 contextMenu.icon 槽以自有 key 注册，菜单项 icon.key 与槽 key 一致', async () => {
    const { ctx, contributions, iconRegisters } = fakeCtx()
    registerWorkspaceMenuFace(ctx, mainRowDeps())
    expect(iconRegisters).toHaveLength(1)
    const icon = iconRegisters[0]!
    expect(icon.options.name).toBe('contextMenu.icon')
    expect(icon.options.key).toBe(WORKSPACE_OVERVIEW_ICON_KEY)
    expect(typeof icon.component).toBe('function')
    const target: WorkspaceTarget = {
      workspaceId: 'w-1',
      path: 'C:\\forge\\p1',
      displayTitle: 'p1',
    }
    const actions = await contributions[0]!.resolve(target, signal())
    expect(actions[0]!.icon?.key).toBe(icon.options.key)
  })

  it('[AC-9] 注册面对 ctx.remoteAccess 零访问——getter 触碰即抛、resolve 仍返回一项', async () => {
    const { ctx, contributions } = fakeCtx()
    const remoteAccessProbe = {
      get source(): string {
        throw new Error('remoteAccess must not be touched')
      },
    }
    const probedCtx = ctx.extend({ remoteAccess: remoteAccessProbe })
    registerWorkspaceMenuFace(probedCtx, mainRowDeps())
    const target: WorkspaceTarget = {
      workspaceId: 'w-1',
      path: 'C:\\forge\\p1',
      displayTitle: 'p1',
    }
    const actions = await contributions[0]!.resolve(target, signal())
    expect(actions).toHaveLength(1)
  })

  it('run 缝：点击触发可注入动作函数（携带 projectId 与目标行 path）', async () => {
    const { ctx, contributions } = fakeCtx()
    const onOpen = vi.fn()
    registerWorkspaceMenuFace(ctx, {
      resolveProjectRow: mainRowDeps().resolveProjectRow,
      onOpenProjectOverview: onOpen,
    })
    const target: WorkspaceTarget = {
      workspaceId: 'w-1',
      path: 'C:\\forge\\p1',
      displayTitle: 'p1',
    }
    const actions = await contributions[0]!.resolve(target, signal())
    actions[0]!.run!()
    expect(onOpen).toHaveBeenCalledWith({
      projectId: 'p-1',
      path: 'C:\\forge\\p1',
    })
  })

  it('resolve 缝抛错 → 空数组 fail-soft（不炸菜单链）', async () => {
    const { ctx, contributions } = fakeCtx()
    registerWorkspaceMenuFace(ctx, {
      resolveProjectRow: vi.fn(() => Promise.reject(new Error('rpc down'))),
    })
    const target: WorkspaceTarget = {
      workspaceId: 'w-1',
      path: 'C:\\forge\\p1',
      displayTitle: 'p1',
    }
    const actions = await contributions[0]!.resolve(target, signal())
    expect(actions).toEqual([])
  })

  it('ctx.contextMenus 缺席 → 不注册、不抛错（诚实降级）', () => {
    const { ctx } = fakeCtx({ contextMenus: undefined })
    expect(() => registerWorkspaceMenuFace(ctx)).not.toThrow()
    const result = registerWorkspaceMenuFace(ctx)
    expect(result.registered).toEqual([])
  })

  it('ctx.slots 缺席 → 菜单仍注册（图标槽缺席只降图标，不炸装配）', () => {
    const { ctx, contributions } = fakeCtx({ slots: undefined })
    const result = registerWorkspaceMenuFace(ctx, mainRowDeps())
    expect(result.registered.length).toBeGreaterThan(0)
    expect(contributions).toHaveLength(1)
  })

  it('[AC-4 结构面] plugins/project/ui 源码零 addLanguage 引用', () => {
    const dir = fileURLToPath(new URL('.', import.meta.url))
    const offenders: string[] = []
    const walk = (current: string): void => {
      for (const entry of readdirSync(current, { withFileTypes: true })) {
        const full = current + entry.name
        if (entry.isDirectory()) walk(full + '/')
        else if (/\.(ts|tsx)$/.test(entry.name)) {
          // 逐行剥掉 // 行注释后匹配调用形态 addLanguage(——既有注释提及「已退役」不算引用
          const code = readFileSync(full, 'utf8')
            .split('\n')
            .map((line) => line.split('//')[0]!)
            .join('\n')
          if (/addLanguage\s*\(/.test(code)) offenders.push(full)
        }
      }
    }
    walk(dir)
    expect(offenders).toEqual([])
  })
})

// ── 点击动作（卡 ——openTab / 休眠补判展开 / 工作台桥锚定 / mounted 交还）──

interface SidebarRightFake {
  openTab: ReturnType<typeof vi.fn>
  isExpanded?: () => boolean
  toggleExpanded?: () => void
  mounted?: { subscribe: (listener: () => void) => () => void }
}

/** 工作台桥替身经 ctx.get 服务键递达 + sidebarRight 替身（点击 fixture） */
function clickFixture(options?: {
  readonly isExpanded?: () => boolean
  readonly toggleExpanded?: () => void
  /** true = fixture 不装 toggleExpanded（缺席降级径） */
  readonly omitToggleExpanded?: boolean
  /** true = 不提供工作台桥替身（桥缺席降级径） */
  readonly omitBridge?: boolean
  readonly emit?: EmitFake | undefined
}): {
  ctx: Context
  contributions: RegisteredContribution[]
  openTab: ReturnType<typeof vi.fn>
  toggle: () => void
  setOverviewContext: ReturnType<typeof vi.fn>
  subscribe: ReturnType<typeof vi.fn>
  sidebarRight: SidebarRightFake
} {
  const bridgeSetOverviewContext = vi.fn()
  const openTab = vi.fn()
  const toggle = options?.toggleExpanded ?? vi.fn()
  const subscribe = vi.fn((listener: () => void): (() => void) => {
    void listener
    return () => undefined
  })
  const sidebarRight: SidebarRightFake = {
    openTab,
    isExpanded: options?.isExpanded ?? (() => true),
    ...(options?.omitToggleExpanded === true ? {} : { toggleExpanded: toggle }),
    mounted: { subscribe },
  }
  const { ctx, contributions } = fakeCtx(
    options?.omitBridge === true
      ? { emit: options?.emit, sidebarRight }
      : {
          emit: options?.emit,
          sidebarRight,
          forgeWorkbench: {
            setOverviewContext: bridgeSetOverviewContext,
          } satisfies Pick<ForgeWorkbenchBridge, 'setOverviewContext'>,
        },
  )
  return {
    ctx,
    contributions,
    openTab,
    toggle,
    setOverviewContext: bridgeSetOverviewContext,
    subscribe,
    sidebarRight,
  }
}

/** 注册 → resolve 主项目行 → 触发菜单项 run（点击） */
async function clickFirst(f: ReturnType<typeof clickFixture>): Promise<void> {
  registerWorkspaceMenuFace(f.ctx, {
    resolveProjectRow: vi.fn(() => Promise.resolve({ id: 'p-1' })),
  })
  const target: WorkspaceTarget = {
    workspaceId: 'w-1',
    path: 'C:\\forge\\p1',
    displayTitle: 'p1',
  }
  const actions = await f.contributions[0]!.resolve(target, signal())
  actions[0]!.run!()
  await Promise.resolve()
}

describe('点击动作（卡 2.2）', () => {
  it('[AC-点击] 经 ctx.sidebarRight.openTab 以概览 kind + projectId params 打开概览 tab', async () => {
    const f = clickFixture()
    await clickFirst(f)
    expect(f.openTab).toHaveBeenCalledTimes(1)
    expect(f.openTab).toHaveBeenCalledWith(DSWF_OVERVIEW_TAB_KIND, {
      params: { projectId: 'p-1' },
    })
  })

  it('[AC-展开] 右栏已展开（isExpanded true）→ toggleExpanded 零调用', async () => {
    const f = clickFixture({ isExpanded: () => true })
    await clickFirst(f)
    expect(f.toggle).not.toHaveBeenCalled()
  })

  it('[AC-休眠] 右栏休眠（isExpanded false）→ toggleExpanded 恰一次', async () => {
    const f = clickFixture({ isExpanded: () => false })
    await clickFirst(f)
    expect(f.toggle).toHaveBeenCalledTimes(1)
  })

  it('[AC-降级①] toggleExpanded 抛错 → 不阻断打开（openTab 已调、不抛错）+ 诊断留痕', async () => {
    const emit = vi.fn<EmitFake>()
    const f = clickFixture({
      isExpanded: () => false,
      toggleExpanded: () => {
        throw new Error('no session surface')
      },
      emit,
    })
    await expect(clickFirst(f)).resolves.toBeUndefined()
    expect(f.openTab).toHaveBeenCalledTimes(1)
    expect(
      emit.mock.calls.some(
        (c) => c[0] === 'diag/log' && c[1].message.includes('toggleExpanded'),
      ),
    ).toBe(true)
  })

  it('[AC-降级②] toggleExpanded 缺席 → 打开不阻断 + 诊断留痕', async () => {
    const emit = vi.fn<EmitFake>()
    const f = clickFixture({
      isExpanded: () => false,
      omitToggleExpanded: true,
      emit,
    })
    await expect(clickFirst(f)).resolves.toBeUndefined()
    expect(f.openTab).toHaveBeenCalledTimes(1)
    expect(
      emit.mock.calls.some((c) => c[1].message.includes('toggleExpanded 缺席')),
    ).toBe(true)
  })

  it('[AC-降级③] isExpanded 缺席 → 展开补判跳过（诊断留痕）且打开照常', async () => {
    const emit = vi.fn<EmitFake>()
    const f = clickFixture({ emit })
    delete f.sidebarRight['isExpanded']
    await clickFirst(f)
    expect(f.openTab).toHaveBeenCalledTimes(1)
    expect(f.toggle).not.toHaveBeenCalled()
    expect(
      emit.mock.calls.some((c) => c[1].message.includes('isExpanded 缺席')),
    ).toBe(true)
  })

  it('[AC-锚定] 点击后 setOverviewContext 以被点行解析出的 projectId 调用', async () => {
    const f = clickFixture()
    await clickFirst(f)
    expect(f.setOverviewContext).toHaveBeenCalledWith({
      projectId: 'p-1',
      workspaceId: null,
    })
  })

  it('[AC-锚定降级] 工作台桥缺席 → 打开照常 + 经 diag 缝恰一条 warn（forge/workbench 事件域）', async () => {
    const emit = vi.fn<EmitFake>()
    const f = clickFixture({ omitBridge: true, emit })
    await expect(clickFirst(f)).resolves.toBeUndefined()
    expect(f.openTab).toHaveBeenCalledTimes(1)
    expect(f.setOverviewContext).not.toHaveBeenCalled()
    const warns = emit.mock.calls.filter(
      ([event, payload]) =>
        event === 'diag/log' &&
        payload.event === 'forge/workbench' &&
        payload.level === 'warn',
    )
    expect(warns).toHaveLength(1)
  })

  it('[AC-交还] 屏上会话切换（mounted 订阅回调）→ setOverviewContext 清回初始上下文', async () => {
    const f = clickFixture()
    registerWorkspaceMenuFace(f.ctx, {
      resolveProjectRow: vi.fn(() => Promise.resolve({ id: 'p-1' })),
    })
    expect(f.subscribe).toHaveBeenCalledTimes(1)
    const listener = f.subscribe.mock.calls[0]![0]!
    f.setOverviewContext.mockClear()
    listener()
    expect(f.setOverviewContext).toHaveBeenCalledWith(initialOverviewContext())
  })

  it('[AC-缺席诊断] ctx.contextMenus 缺席 + emit 在场 → 诊断经 emitDiag（diag/log 事件域）发射', () => {
    const emit = vi.fn<EmitFake>()
    const { ctx } = fakeCtx({ contextMenus: undefined, emit })
    expect(() => registerWorkspaceMenuFace(ctx)).not.toThrow()
    expect(emit).toHaveBeenCalledTimes(1)
    const [event, payload] = emit.mock.calls[0]!
    expect(event).toBe('diag/log')
    expect(payload.event).toBe('workspace-menu-face')
    expect(payload.level).toBe('warn')
  })

  it('[AC-结构] workspace-menu-face.ts 源码零 console. 直落引用', () => {
    const src = readFileSync(
      fileURLToPath(new URL('./workspace-menu-face.ts', import.meta.url)),
      'utf8',
    )
    expect(src).not.toMatch(/\bconsole\./)
  })
})

// ── 装配锚（真实 cordis Context）──
// 真机拓扑同型：官方 contextMenus 由兄弟插件 fiber 提供（官方 client 插件族共享同一
// root，各插件 fiber 互为兄弟），消费插件 fiber 的 inject 不声明 contextMenus（可选
// 服务语义）——属性直取取不到（real cordis 4.1.0 抛「cannot get property without
// inject」，真机宿主吞成 undefined → 恒走缺席降级，菜单从未注册），仅 ctx.get 现查可达。
describe('装配锚（真实 cordis Context——bug ef93a72c）', () => {
  /** 在真实 root 上起消费插件 fiber 并同步取得 registerWorkspaceMenuFace 结果 */
  function consume(
    root: Context,
    deps?: Parameters<typeof registerWorkspaceMenuFace>[1],
  ): Promise<ReturnType<typeof registerWorkspaceMenuFace>> {
    return new Promise((resolve, reject) => {
      void Promise.resolve(
        root.plugin({
          name: 'project-client',
          apply(scope) {
            try {
              resolve(registerWorkspaceMenuFace(scope, deps))
            } catch (error) {
              reject(error)
            }
          },
        }),
      ).catch(reject)
    })
  }

  it('兄弟 fiber 提供 contextMenus → ctx.get 现查 → register 被调用', async () => {
    const root = new Context()
    const register = vi.fn()
    await root.plugin({
      name: 'official-context-menus',
      apply(scope) {
        scope.provide('contextMenus', { register })
      },
    })
    // slots/locale/sidebarRight = 消费插件 inject 声明边（ui/index.ts 同名单——属性面读取合法）
    root.provide('slots', {})
    root.provide('locale', {})
    root.provide('sidebarRight', {})
    const result = await new Promise<
      ReturnType<typeof registerWorkspaceMenuFace>
    >((resolve, reject) => {
      void Promise.resolve(
        root.plugin({
          name: 'project-client',
          // inject 名单不含 contextMenus（可选服务语义——真机 ui/index.ts 同型）
          inject: ['slots', 'locale', 'sidebarRight'],
          apply(scope) {
            try {
              resolve(registerWorkspaceMenuFace(scope, mainRowDeps()))
            } catch (error) {
              reject(error)
            }
          },
        }),
      ).catch(reject)
    })
    expect(result.registered).toEqual(['workspace-overview-menu'])
    expect(register).toHaveBeenCalledTimes(1)
  })

  it('contextMenus 未提供 → 诚实降级（registered 空、不抛错）', async () => {
    const root = new Context()
    const result = await consume(root)
    expect(result.registered).toEqual([])
  })
})

class StrictEmitReceiver {
  readonly emitted: Array<{
    readonly event: string
    readonly payload: DiagEventPayload
  }> = []
  emit(event: string, payload: DiagEventPayload): void {
    this.emitted.push({ event, payload })
  }
}

describe('回归（M11 脱 this 裸调——严格接收者替身）', () => {
  it('StrictEmitReceiver（emit 读接收者 emitted）：contextMenus 缺席诊断分支直达发射面，不被 fallback 吞掉', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const receiver = new StrictEmitReceiver()
    const ctx = new Context().extend({
      emitted: receiver.emitted,
      emit: receiver.emit,
    })
    const result = registerWorkspaceMenuFace(ctx)
    expect(result.registered).toEqual([])
    expect(receiver.emitted).toHaveLength(1)
    expect(receiver.emitted[0]!.event).toBe('diag/log')
    expect(receiver.emitted[0]!.payload.event).toBe('workspace-menu-face')
    expect(receiver.emitted[0]!.payload.level).toBe('warn')
    expect(warn).not.toHaveBeenCalled()
  })
})
