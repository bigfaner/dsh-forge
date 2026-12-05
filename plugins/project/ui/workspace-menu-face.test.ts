// workspace-menu-face 注册面单测（spec project-officialization-closing §2.2 / 卡 2.1）——
// 注册入参（target workspace / order 200 介于官方重命名 100 与删除 300 之间）、
// 主项目行判别（anchor-resolver 解析缝 + 主路径相等）、图标槽（contextMenu.icon 自有 key）、
// wrap translate 文字解析、远端权限零访问、ctx.contextMenus 缺席降级。
import { readdirSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it, vi } from 'vitest'
import {
  MENU_ORDER_WORKSPACE_OVERVIEW,
  WORKSPACE_OVERVIEW_ICON_KEY,
  WORKSPACE_OVERVIEW_LABEL,
  WORKSPACE_OVERVIEW_MENU_ID,
  registerWorkspaceMenuFace,
  type WorkspaceMenuFaceCtx,
} from './workspace-menu-face.js'

/** 官方 workspace 目标形状（workspace src/client/contract/slots.ts:60-65 同型） */
interface WorkspaceTarget {
  readonly workspaceId: string
  readonly path: string
  readonly displayTitle: string
}

interface RegisteredContribution {
  readonly id: string
  readonly target: string
  readonly order: number
  readonly resolve: (target: WorkspaceTarget, signal: AbortSignal) => unknown
}

const signal = () => new AbortController().signal

/** 官方 contextMenus 服务替身（register 记账） */
function fakeCtx(options?: {
  contextMenus?: unknown
  locale?: unknown
  slots?: unknown
}): {
  ctx: WorkspaceMenuFaceCtx
  contributions: RegisteredContribution[]
  iconRegisters: Array<{ options: Record<string, unknown>; component: unknown }>
  translateCalls: Array<{ ns: string; key: string }>
  effectFactories: Array<() => unknown>
} {
  const contributions: RegisteredContribution[] = []
  const iconRegisters: Array<{ options: Record<string, unknown>; component: unknown }> = []
  const translateCalls: Array<{ ns: string; key: string }> = []
  const effectFactories: Array<() => unknown> = []
  const contextMenus =
    options !== undefined && 'contextMenus' in options
      ? options.contextMenus
      : { register: vi.fn((c: RegisteredContribution) => { contributions.push(c); return () => {} }) }
  const slots =
    options?.['slots'] === undefined
      ? {
          inject: (_name: string, factory: () => Generator<unknown>) => {
            // register 替身负责记账——inject 迭代驱动 generator body（官方 keyed inject 同语义）
            for (const _item of factory()) void _item
          },
          register: (opts: Record<string, unknown>, component: unknown) => {
            iconRegisters.push({ options: opts, component })
            return () => {}
          },
        }
      : options.slots
  const locale =
    options?.locale === undefined
      ? {
          // zh 激活桩：bind → 查键（wrap 缝入口），键透传（覆盖表键之外的键原样返回）
          getLocale: () => ({ active: 'zh-CN' }),
          bind:
            (ns: string) =>
            (key: string) => {
              translateCalls.push({ ns, key })
              return key
            },
        }
      : options.locale
  const ctx = {
    effect: vi.fn((factory: () => unknown, _name?: string) => {
      effectFactories.push(factory)
      factory()
    }),
    contextMenus,
    slots,
    locale,
  } as unknown as WorkspaceMenuFaceCtx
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
    const target: WorkspaceTarget = { workspaceId: 'w-1', path: 'C:\\forge\\p1', displayTitle: 'p1' }
    const actions = (await contributions[0]!.resolve(target, signal())) as ReadonlyArray<{
      id: string
      label: string
    }>
    expect(deps.resolveProjectRow).toHaveBeenCalledWith('C:\\forge\\p1')
    expect(actions).toHaveLength(1)
    expect(actions[0]!.id).toBe('open-project-overview')
  })

  it('[AC-7] worktree 成员行（解析缝未命中主路径）→ resolve 返回空数组', async () => {
    const { ctx, contributions } = fakeCtx()
    registerWorkspaceMenuFace(ctx, {
      resolveProjectRow: vi.fn(() => Promise.resolve(undefined)),
    })
    const target: WorkspaceTarget = { workspaceId: 'w-2', path: 'C:\\forge\\p1\\.worktrees\\wt-a', displayTitle: 'wt-a' }
    const actions = (await contributions[0]!.resolve(target, signal())) as readonly unknown[]
    expect(actions).toEqual([])
  })

  it('[AC-8] 非 forge 项目行（解析缝不命中）→ resolve 返回空数组', async () => {
    const { ctx, contributions } = fakeCtx()
    registerWorkspaceMenuFace(ctx, {
      resolveProjectRow: vi.fn(() => Promise.resolve(undefined)),
    })
    const target: WorkspaceTarget = { workspaceId: 'w-3', path: 'D:\\plain\\not-forge', displayTitle: 'other' }
    const actions = (await contributions[0]!.resolve(target, signal())) as readonly unknown[]
    expect(actions).toEqual([])
  })

  it('[AC-2] 菜单项文字「打开项目概览」且经 translate 缝解析（zh 激活桩）', async () => {
    const { ctx, contributions, translateCalls } = fakeCtx()
    registerWorkspaceMenuFace(ctx, mainRowDeps())
    const target: WorkspaceTarget = { workspaceId: 'w-1', path: 'C:\\forge\\p1', displayTitle: 'p1' }
    const actions = (await contributions[0]!.resolve(target, signal())) as ReadonlyArray<{ label: string }>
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
    expect(icon.component).toBeDefined()
    const target: WorkspaceTarget = { workspaceId: 'w-1', path: 'C:\\forge\\p1', displayTitle: 'p1' }
    const actions = (await contributions[0]!.resolve(target, signal())) as ReadonlyArray<{
      icon?: { key: string }
    }>
    expect(actions[0]!.icon?.key).toBe(icon.options.key)
  })

  it('[AC-9] 注册面对 ctx.remoteAccess 零访问——getter 触碰即抛、resolve 仍返回一项', async () => {
    const { ctx, contributions } = fakeCtx()
    const remoteAccessProbe = {} as Record<string, unknown>
    Object.defineProperty(remoteAccessProbe, 'source', {
      get() {
        throw new Error('remoteAccess must not be touched')
      },
    })
    ;(ctx as unknown as Record<string, unknown>).remoteAccess = remoteAccessProbe
    registerWorkspaceMenuFace(ctx, mainRowDeps())
    const target: WorkspaceTarget = { workspaceId: 'w-1', path: 'C:\\forge\\p1', displayTitle: 'p1' }
    const actions = (await contributions[0]!.resolve(target, signal())) as readonly unknown[]
    expect(actions).toHaveLength(1)
  })

  it('run 缝：点击触发可注入动作函数（携带 projectId 与目标行 path）', async () => {
    const { ctx, contributions } = fakeCtx()
    const onOpen = vi.fn()
    registerWorkspaceMenuFace(ctx, { resolveProjectRow: mainRowDeps().resolveProjectRow, onOpenProjectOverview: onOpen })
    const target: WorkspaceTarget = { workspaceId: 'w-1', path: 'C:\\forge\\p1', displayTitle: 'p1' }
    const actions = (await contributions[0]!.resolve(target, signal())) as ReadonlyArray<{
      run?: () => void
    }>
    actions[0]!.run!()
    expect(onOpen).toHaveBeenCalledWith({ projectId: 'p-1', path: 'C:\\forge\\p1' })
  })

  it('resolve 缝抛错 → 空数组 fail-soft（不炸菜单链）', async () => {
    const { ctx, contributions } = fakeCtx()
    registerWorkspaceMenuFace(ctx, {
      resolveProjectRow: vi.fn(() => Promise.reject(new Error('rpc down'))),
    })
    const target: WorkspaceTarget = { workspaceId: 'w-1', path: 'C:\\forge\\p1', displayTitle: 'p1' }
    const actions = (await contributions[0]!.resolve(target, signal())) as readonly unknown[]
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
