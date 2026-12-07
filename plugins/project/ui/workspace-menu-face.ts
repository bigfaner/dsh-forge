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
// ctx.remoteAccess 零访问——官方两项均带 source 门控，本项不做）。点击动作（卡 2.2）：
// 经 ctx.sidebarRight.openTab(kind, { params }) 打开右栏概览 tab（官方 ISidebarRight
// openTab/isExpanded/toggleExpanded/mounted——sidebar-right lib/types/client/service.d.ts
// :168/:183/:185/:148 形态核销，官方包 0.2.2-rc.5）；右栏休眠（isExpanded false）时
// toggleExpanded 展开，展开面缺席或抛错不阻断打开并留诊断；再经工作台桥
// setOverviewContext 锚定到被点项目（lib-ui 写助手现取现写——M3 订阅收敛，不持有桥；
// forgeWorkbench 服务键桥——overview-dock-face 装配期 provide，本菜单面不进 inject 声明）。
// 锚定交还：屏上会话切换（ctx.sidebarRight.mounted 订阅——官方「The on-screen Session;
// moves only when the on-screen Session changes」语义）后把桥锚清回初始上下文，概览
// 改为跟随会话。onOpenProjectOverview 注入缝保留（deps 显式动作优先）。
// ctx.contextMenus 缺席（get 现查 undefined）= 不注册不抛错（diag 经 emitDiag 发射）；slots 缺席只降图标面；
// 本文件零 console 直落（诊断一律 emitDiagOrFallback 面）。
import type {
  MenuAction,
  MenuContribution,
} from '@deepseek-ai/dsh-client-ui-context-menu/client'
import type {} from '@deepseek-ai/dsh-client-ui-workspace/client'
import { emitDiagOrFallback } from '@dsh-forge/lib-diag'
import { IconGaugeOutlineRegular } from './icons.js'
import { anchorProjectResolver } from './dock-tabs/anchor-resolver.js'
import type {
  ForgeOverviewContext,
  ForgeWorkbenchBridge,
  WorkbenchCtxFace,
  WorkbenchDiag,
} from '@dsh-forge/lib-ui/workbench-service'
import {
  FORGE_WORKBENCH_DIAG_EVENT,
  writeWorkbenchBridge,
} from '@dsh-forge/lib-ui/workbench-service'
import { initialOverviewContext } from './dock-tabs/bridge-mirror.js'
import { DSWF_OVERVIEW_TAB_KIND } from './dock-tabs/dock-tabs.js'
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

/**
 * 官方右栏导航服务消费切片（ISidebarRight 结构同型窄面——客户端 bundle 纯度；
 * openTab 二参形态 service.d.ts:168、isExpanded :183、toggleExpanded :185、
 * mounted :148「on-screen Session 快照」）。
 */
export interface WorkspaceSidebarRightFace {
  readonly openTab: (
    kind: string,
    options?: { readonly params?: unknown },
  ) => void
  readonly isExpanded?: () => boolean
  readonly toggleExpanded?: () => void
  readonly mounted?: {
    readonly subscribe: (listener: () => void) => () => void
  }
}

/** 官方 contextMenus 消费切片（结构同型窄接口——客户端 bundle 纯度） */
export interface WorkspaceMenuFaceCtx {
  /** cordis 服务现查缝（可选服务不进 inject 名单——兄弟 fiber 拓扑下属性面取不到，仅 get 可达） */
  readonly get?: (name: string) => unknown
  readonly effect?: (factory: () => unknown, name?: string) => unknown
  readonly contextMenus?: {
    readonly register: (contribution: MenuContribution<'workspace'>) => unknown
  }
  readonly sidebarRight?: WorkspaceSidebarRightFace
  readonly slots?: {
    readonly inject: (
      name: string,
      factory: () => Generator<unknown>,
    ) => unknown
    readonly register: (
      options: { readonly name: string; readonly key: string },
      component: unknown,
    ) => unknown
  }
  readonly locale?: { readonly bind: (ns: string) => (key: string) => string }
  readonly emit?: (event: string, payload: unknown) => unknown
}

/** 主项目行判别解析缝：目标行 path → 命中的 forge 主项目行（未命中 = undefined） */
export type ProjectRowResolver = (
  path: string,
) => Promise<{ readonly id: string } | undefined>

/** 注册面可注入依赖（2.1 只留缝——点击动作本体归 2.2） */
export interface WorkspaceMenuFaceDeps {
  /** 缺省 = anchorProjectResolver + projects.list 主路径判别（projectRowResolverOf） */
  readonly resolveProjectRow?: ProjectRowResolver
  /** 点击动作缝：2.2 经此注入「打开概览 + 锚定」编排；缺席 = run 空操作 */
  readonly onOpenProjectOverview?: (payload: {
    readonly projectId: string
    readonly path: string
  }) => void | Promise<void>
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
export function projectRowResolverOf(
  makeRpc: () => ForgeRpcClient = createForgeRpcClient,
): ProjectRowResolver {
  const anchorResolve = anchorProjectResolver(makeRpc)
  return async (path: string) => {
    const projectId = await anchorResolve(path)
    if (projectId === undefined || projectId === '') return undefined
    const client = makeRpc()
    const rows = await client.projects.list()
    const row = rows.find((r) => r.id === projectId)
    if (row === undefined || row.archived) return undefined
    return canonicalPathOf(row.wsPath) === canonicalPathOf(path)
      ? { id: row.id }
      : undefined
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
  // bug ef93a72c 修复：contextMenus 经 ctx.get 现查（每调用现查不缓存——AGENTS 1.6）；
  // 可选服务不进 inject 名单，兄弟 fiber 拓扑下属性直取取不到（真机形态 = undefined）
  const contextMenus = (
    typeof ctx?.get === 'function' ? ctx.get('contextMenus') : undefined
  ) as WorkspaceMenuFaceCtx['contextMenus'] | undefined
  if (
    contextMenus === undefined ||
    typeof contextMenus.register !== 'function'
  ) {
    emitDiagOrFallback(
      typeof ctx?.emit === 'function'
        ? (payload) =>
            ctx.emit!('diag/log', { ...payload, process: 'renderer' })
        : undefined,
      {
        event: 'workspace-menu-face',
        level: 'warn',
        message: 'ctx.contextMenus absent——workspace 菜单不注册（诚实降级）',
      },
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
        ? (payload) =>
            emit.call(ctx, 'diag/log', { ...payload, process: 'renderer' })
        : undefined,
      { event: 'workspace-menu-face', level: 'warn', message },
    )
  }
  if (slots === undefined || !slotsValid) {
    onDiag(
      'ctx.slots 劣形——contextMenu.icon 图标槽不注册（诚实降级，菜单文字面保持）',
    )
  }
  const registerIconSlot = (): void => {
    if (!slotsValid) return
    // 官方同型（workspace src/client/index.ts:317-324）：keyed 图标槽 generator 逐项 yield
    ctx.slots!.inject('contextMenu.icon', function* () {
      yield ctx.slots!.register(
        { name: 'contextMenu.icon', key: WORKSPACE_OVERVIEW_ICON_KEY },
        IconGaugeOutlineRegular,
      )
    })
  }
  // 工作台桥锚写面（lib-ui 写助手现取现写——M3 订阅收敛：菜单面不持有桥引用；
  // forgeWorkbench 服务键 get 缺席 = 写入丢弃，经注入 diag 缝留恰一条 warn 诊断）。
  const workbenchCtxFace = (): WorkbenchCtxFace | undefined =>
    typeof ctx?.get !== 'function'
      ? undefined
      : { get: (name) => ctx.get!(name) as ForgeWorkbenchBridge | undefined }
  const workbenchDiag: WorkbenchDiag = (entry): void => {
    emitDiagOrFallback(
      emit !== undefined
        ? (payload) =>
            emit.call(ctx, 'diag/log', { ...payload, process: 'renderer' })
        : undefined,
      { event: entry.event, level: entry.level, message: entry.message },
    )
  }
  const writeOverviewAnchor = (context: ForgeOverviewContext): boolean => {
    const bridgeCtx = workbenchCtxFace()
    if (bridgeCtx === undefined) {
      workbenchDiag({
        level: 'warn',
        event: FORGE_WORKBENCH_DIAG_EVENT,
        message: 'ctx.get 劣形——forgeWorkbench 桥不可及，锚定写入丢弃',
      })
      return false
    }
    return writeWorkbenchBridge(
      bridgeCtx,
      (bridge) => bridge.setOverviewContext(context),
      workbenchDiag,
    )
  }
  // 点击动作缺省真身（spec §2.2）：openTab 打开概览 tab → 休眠补判展开（展开面缺席/
  // 抛错不阻断打开，已打开成功）→ setOverviewContext 锚定被点项目（workspaceId 未知
  // 置 null——面板侧按锚定项目归属解析）。逐段 fail-soft，诊断经 emitDiag 发射。
  const openOverviewDefault = (payload: {
    readonly projectId: string
    readonly path: string
  }): void => {
    const sidebarRight = ctx.sidebarRight
    if (
      sidebarRight === undefined ||
      typeof sidebarRight.openTab !== 'function'
    ) {
      onDiag('ctx.sidebarRight.openTab 缺席——概览 tab 打开降级（诊断留痕）')
      return
    }
    try {
      sidebarRight.openTab(DSWF_OVERVIEW_TAB_KIND, {
        params: { projectId: payload.projectId },
      })
    } catch (error) {
      onDiag(`概览 tab 打开失败——fail-soft：${String(error)}`)
      return
    }
    if (typeof sidebarRight.isExpanded !== 'function') {
      onDiag(
        'ctx.sidebarRight.isExpanded 缺席——右栏展开补判跳过（概览 tab 已打开）',
      )
    } else if (!sidebarRight.isExpanded()) {
      if (typeof sidebarRight.toggleExpanded !== 'function') {
        onDiag(
          'ctx.sidebarRight.toggleExpanded 缺席——右栏保持当前收展态（概览 tab 已打开）',
        )
      } else {
        try {
          sidebarRight.toggleExpanded()
        } catch (error) {
          onDiag(`toggleExpanded 抛错——不阻断概览打开：${String(error)}`)
        }
      }
    }
    if (
      !writeOverviewAnchor({ projectId: payload.projectId, workspaceId: null })
    )
      return
  }
  const onOpenOverview = deps.onOpenProjectOverview ?? openOverviewDefault
  const resolveRow: ProjectRowResolver =
    deps.resolveProjectRow ?? projectRowResolverOf()
  // resolve 缝：纯路径判别（不用 observe——spec §3.2 官方核销结论末条）；缝抛错 = 空数组
  // fail-soft（菜单链不炸——anchor-resolver 链 catch 收敛同口径）。
  const resolve = async (
    target: WorkspaceMenuTarget,
  ): Promise<readonly MenuAction[]> => {
    try {
      const row = await resolveRow(target.path)
      if (row === undefined) return []
      const label =
        ctx.locale !== undefined
          ? ctx.locale.bind('workspace')(WORKSPACE_OVERVIEW_LABEL)
          : WORKSPACE_OVERVIEW_LABEL
      return [
        {
          id: 'open-project-overview',
          label,
          icon: { key: WORKSPACE_OVERVIEW_ICON_KEY },
          run: () => {
            void onOpenOverview({ projectId: row.id, path: target.path })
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
  // 锚定交还（spec §2.2）：屏上会话切换（官方 mounted 快照变更）后把桥锚清回初始
  // 上下文——概览改回跟随会话（菜单点击锚定 = 点击后的一次性覆盖，非持久接管）。
  // 桥现查（缺席 = 交还 no-op——无锚可清）；订阅撤销随 ctx.effect 级联拆卸。
  const mounted = ctx.sidebarRight?.mounted
  if (mounted !== undefined && typeof mounted.subscribe === 'function') {
    const unsubscribe = mounted.subscribe(() => {
      try {
        writeOverviewAnchor(initialOverviewContext())
      } catch (error) {
        onDiag(`概览锚交还失败——fail-soft：${String(error)}`)
      }
    })
    if (effect !== undefined) {
      effect(
        () => unsubscribe,
        'project: workspace menu overview anchor restore',
      )
    }
  }
  return { registered: ['workspace-overview-menu'] }
}
