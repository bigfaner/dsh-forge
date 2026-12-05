// 官方项目行菜单注册面（spec project-officialization-closing §2.2 / 卡 2.1）：
// 经官方 ctx.contextMenus.register 注册 target 'workspace'、order 200 的「打开项目概览」
// 菜单动作（官方重命名 100 / 删除 300 之间——workspace src/client/index.ts:325-335 形态
// 核销，官方包 0.2.2-rc.5）。只在主项目行出现：resolve 以目标行自带 path 走
// dock-tabs/anchor-resolver 的 path→projectId 解析，命中且该路径等于命中项目主路径
// （projects.list 行 wsPath canonical 相等）才返回一项；worktree 成员行与非 forge 行
// 空数组。resolve 允许返回 Promise（context-menu src/client/types.ts:101）。
// 文字经 wrap translate 缝解析（locale/face.ts translate wrap——不注册语言包，键即文案
// 覆盖表外键透传原样）；图标经 ctx.slots.inject('contextMenu.icon') 以自有 key
// dswf.workspace.overview 注册官方 primitives IconGaugeOutlineRegular（官方同型
// workspace src/client/index.ts:317-324）。纯本地动作零远端权限门控（resolve 对
// ctx.remoteAccess 零访问——官方两项均带 source 门控，本项不做）。点击回调留缝：
// run 触发可注入的 onOpenProjectOverview 动作函数（打开/锚定动作归后继卡 2.2）。
// ctx.contextMenus 缺席 = 不注册不抛错（diag 留痕）；slots 缺席只降图标面。
import type { MenuAction, MenuContribution } from '@deepseek-ai/dsh-client-ui-context-menu/client'
import type {} from '@deepseek-ai/dsh-client-ui-workspace/client'
import { emitDiagOrFallback } from '@dsh-forge/lib-diag'
import { IconGaugeOutlineRegular } from './icons.js'
import { anchorProjectResolver } from './dock-tabs/anchor-resolver.js'
import { createForgeRpcClient, type ForgeRpcClient } from './rpc.js'

/** 菜单贡献 id 与图标槽 key 单源（forge 自有命名空间——不与官方 workspace.* 撞键） */
export const WORKSPACE_OVERVIEW_MENU_ID = 'dswf.workspace.overview'
export const WORKSPACE_OVERVIEW_ICON_KEY = 'dswf.workspace.overview'
/** 位于官方重命名（100）与删除（300）之间（spec §2.2） */
export const MENU_ORDER_WORKSPACE_OVERVIEW = 200
/** 菜单项文字（键即文案——wrap translate 覆盖表外键透传原样，零语言包注册） */
export const WORKSPACE_OVERVIEW_LABEL = '打开项目概览'

/** 官方 workspace 菜单目标形状（workspace src/client/contract/slots.ts:60-65 同型窄面） */
export interface WorkspaceMenuTarget {
  readonly workspaceId: string
  readonly path: string
  readonly displayTitle: string
}

/** 官方 contextMenus 消费切片（结构同型窄接口——客户端 bundle 纯度） */
export interface WorkspaceMenuFaceCtx {
  readonly effect?: (factory: () => unknown, name?: string) => unknown
  readonly contextMenus?: {
    readonly register: (contribution: MenuContribution<'workspace'>) => unknown
  }
  readonly slots?: {
    readonly inject: (name: string, factory: () => Generator<unknown>) => unknown
    readonly register: (options: { readonly name: string; readonly key: string }, component: unknown) => unknown
  }
  readonly locale?: { readonly bind: (ns: string) => (key: string) => string }
  readonly emit?: (event: string, payload: unknown) => unknown
}

/** 主项目行判别解析缝：目标行 path → 命中的 forge 主项目行（未命中 = undefined） */
export type ProjectRowResolver = (path: string) => Promise<{ readonly id: string } | undefined>

/** 注册面可注入依赖（2.1 只留缝——点击动作本体归 2.2） */
export interface WorkspaceMenuFaceDeps {
  /** 缺省 = anchorProjectResolver + projects.list 主路径判别（projectRowResolverOf） */
  readonly resolveProjectRow?: ProjectRowResolver
  /** 点击动作缝：2.2 经此注入「打开概览 + 锚定」编排；缺席 = run 空操作 */
  readonly onOpenProjectOverview?: (payload: { readonly projectId: string; readonly path: string }) => void | Promise<void>
}

export interface WorkspaceMenuFaceResult {
  /** 已登记面名（contextMenus 缺席 = 空数组诚实降级） */
  readonly registered: readonly string[]
}

/** Windows 路径 canonical 投影（anchor-resolver/lib-path f 单源同判据） */
function canonicalPathOf(path: string): string {
  return path.replaceAll('/', '\\').replace(/\\+$/, '').toLowerCase()
}

/**
 * 缺省主项目行判别（spec §2.2「路径到项目的解析复用 anchor-resolver」）：
 * ① anchor-resolver 双径解析出归属项目 id（git 径命中短路 / project.db 归属行径）；
 * ② projects.list 取该行，目标行 path 与行 wsPath canonical 相等才算主项目行——
 *   worktree 成员行（git 径可命中归属）与非 forge 行在此被排除。archived 行不参与。
 */
export function projectRowResolverOf(makeRpc: () => ForgeRpcClient = createForgeRpcClient): ProjectRowResolver {
  const anchorResolve = anchorProjectResolver(makeRpc)
  return async (path: string) => {
    const projectId = await anchorResolve(path)
    if (projectId === undefined || projectId === '') return undefined
    const client = makeRpc()
    const rows = await client.projects.list()
    const row = rows.find((r) => r.id === projectId)
    if (row === undefined || row.archived) return undefined
    return canonicalPathOf(row.wsPath) === canonicalPathOf(path) ? { id: row.id } : undefined
  }
}

/**
 * 官方项目行菜单注册（装配缝归插件域——ui/index.ts apply 期调用）：
 * 图标槽 + 菜单贡献两段随 ctx.effect 登记（fiber 卸载级联撤销，官方同型先例）；
 * contextMenus 缺席 fail-soft 降级。
 */
export function registerWorkspaceMenuFace(
  ctx: WorkspaceMenuFaceCtx,
  deps: WorkspaceMenuFaceDeps = {},
): WorkspaceMenuFaceResult {
  const contextMenus = ctx?.contextMenus
  if (contextMenus === undefined || typeof contextMenus.register !== 'function') {
    emitDiagOrFallback(
      undefined,
      { event: 'workspace-menu-face', level: 'warn', message: 'ctx.contextMenus absent——workspace 菜单不注册（诚实降级）' },
    )
    return { registered: [] }
  }
  const slots = ctx.slots
  const slotsValid =
    slots !== undefined &&
    typeof slots.inject === 'function' &&
    typeof slots.register === 'function'
  const effect = typeof ctx.effect === 'function' ? ctx.effect : undefined
  const emit = typeof ctx.emit === 'function' ? ctx.emit : undefined
  const onDiag = (message: string): void => {
    emitDiagOrFallback(
      emit !== undefined
        ? (payload) => emit.call(ctx, 'diag/log', { ...payload, process: 'renderer' })
        : undefined,
      { event: 'workspace-menu-face', level: 'warn', message },
    )
  }
  if (slots === undefined || !slotsValid) {
    onDiag('ctx.slots 劣形——contextMenu.icon 图标槽不注册（诚实降级，菜单文字面保持）')
  }
  const registerIconSlot = (): void => {
    if (!slotsValid) return
    // 官方同型（workspace src/client/index.ts:317-324）：keyed 图标槽 generator 逐项 yield
    ctx.slots!.inject('contextMenu.icon', function* () {
      yield ctx.slots!.register({ name: 'contextMenu.icon', key: WORKSPACE_OVERVIEW_ICON_KEY }, IconGaugeOutlineRegular)
    })
  }
  const resolveRow: ProjectRowResolver = deps.resolveProjectRow ?? projectRowResolverOf()
  // resolve 缝：纯路径判别（不用 observe——spec §3.2 官方核销结论末条）；缝抛错 = 空数组
  // fail-soft（菜单链不炸——anchor-resolver 链 catch 收敛同口径）。
  const resolve = async (target: WorkspaceMenuTarget): Promise<readonly MenuAction[]> => {
    try {
      const row = await resolveRow(target.path)
      if (row === undefined) return []
      const label = ctx.locale !== undefined ? ctx.locale.bind('workspace')(WORKSPACE_OVERVIEW_LABEL) : WORKSPACE_OVERVIEW_LABEL
      return [
        {
          id: 'open-project-overview',
          label,
          icon: { key: WORKSPACE_OVERVIEW_ICON_KEY },
          run: () => {
            void deps.onOpenProjectOverview?.({ projectId: row.id, path: target.path })
          },
        },
      ]
    } catch (error) {
      onDiag(`workspace 菜单 resolve 判别失败——空数组降级：${String(error)}`)
      return []
    }
  }
  const install = (): void => {
    registerIconSlot()
    contextMenus.register({
      id: WORKSPACE_OVERVIEW_MENU_ID,
      target: 'workspace',
      order: MENU_ORDER_WORKSPACE_OVERVIEW,
      resolve,
    })
  }
  if (effect !== undefined) {
    effect(install, 'project: workspace overview menu action')
  } else {
    install()
  }
  return { registered: ['workspace-overview-menu'] }
}
