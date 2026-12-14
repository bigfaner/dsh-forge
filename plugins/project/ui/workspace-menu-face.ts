// 官方项目行菜单注册面（spec project-officialization-closing §2.2 / 卡 2.1+2.2）：
// 经官方 ctx.contextMenus.register 注册 target 'workspace'、order 200 的「打开项目概览」
// 菜单动作（官方重命名 100 / 删除 300 之间——workspace src/client/index.ts:325-335 形态核销，
// 官方包 0.2.2-rc.5）。只在主项目行出现：resolve 以目标行自带 path 走 dock-tabs/anchor-resolver
// 的 path→projectId 解析，命中且该路径等于命中项目主路径（projects.list 行 wsPath canonical
// 相等）才返回一项；worktree 成员行与非 forge 行空数组；resolve 允许返回 Promise（context-menu
// src/client/types.ts:101）。文字经 wrap translate 缝解析（locale/face.ts——覆盖表外键透传）；
// 图标经 ctx.slots.inject('contextMenu.icon') 注册官方 primitives 图标（官方 workspace 同型）；
// 纯本地动作零远端权限门控。点击动作：openTab 打开右栏概览 tab（休眠时 toggleExpanded 展开，
// 缺席/抛错不阻断并留诊断）→ 工作台桥 setOverviewContext 锚定被点项目（lib-ui 写助手现取现写，
// forgeWorkbench 服务键桥）；屏上会话切换（mounted 订阅）后把桥锚清回初始上下文（一次性覆盖）。
// onOpenProjectOverview 注入缝保留（deps 显式动作优先）。ctx.contextMenus 缺席（get 现查
// undefined）= 不注册不抛错；slots 缺席只降图标面；零 console 直落（诊断一律 emitDiag 面）。
// 服务面取法（M11 官方服务取法改造——镜像退役）：官方类型 type-only import，零本地镜像。
import type { Context } from '@deepseek-ai/cordis'
import type { MenuAction } from '@deepseek-ai/dsh-client-ui-context-menu/client'
// Type-only：拉官方 sidebar-right / workspace / locale / context-menu 插件的 Context
// 声明合并进本程序。
import type {} from '@deepseek-ai/dsh-client-ui-sidebar-right/client'
import type {} from '@deepseek-ai/dsh-client-ui-workspace/client'
import type {} from '@deepseek-ai/dsh-client-locale/client'
import type {} from '@deepseek-ai/dsh-client-ui-context-menu/client'
import { emitDiagOrFallback, type DiagEventPayload } from '@dsh-forge/lib-diag'
import { IconGaugeOutlineRegular } from './icons.js'
import { anchorProjectResolver } from './dock-tabs/anchor-resolver.js'
import type {
  ForgeOverviewContext,
  ForgeWorkbenchBridge,
  WorkbenchCtxFace,
  WorkbenchDiag,
} from '@dsh-forge/lib-ui/workbench-service'
import { writeWorkbenchBridge } from '@dsh-forge/lib-ui/workbench-service'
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

/**
 * 概览页型 params 声明合并（官方 SidebarRightTabParamsMap merge-extensible——本插件
 * 声明的页型 dswf-overview 的 navigation.params 形状，workspace-menu openTab 取法）。
 */
declare module '@deepseek-ai/dsh-client-ui-sidebar-right/client' {
  interface SidebarRightTabParamsMap {
    'dswf-overview': { readonly projectId?: string }
  }
}

/** 官方 workspace 菜单目标形状（workspace src/client/contract/slots.ts:60-65 同型窄面） */
export interface WorkspaceMenuTarget {
  readonly workspaceId: string
  readonly path: string
  readonly displayTitle: string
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

/** 官方 effect 工厂的无资源缺省撤销器（Disposable —— () => void） */
const noopDisposer = (): void => undefined

/**
 * 诊断发射缝（ctx.emit 消费切片——'diag/log' 的 Events 类型化扩充归宿主侧唯一 augmentation 点，
 * 本包按消费切片断言；emit 缺席 = undefined → emitDiagOrFallback console 兜底）。
 */
type DiagLogEmit = (event: string, payload: DiagEventPayload) => void

function diagEmitOf(
  ctx: Context,
): (payload: Omit<DiagEventPayload, 'process'>) => void {
  const emit =
    typeof ctx.emit === 'function' ? (ctx.emit as DiagLogEmit) : undefined
  return (payload) => {
    emitDiagOrFallback(
      emit !== undefined
        ? (p) => emit('diag/log', { ...p, process: 'renderer' })
        : undefined,
      payload,
    )
  }
}

/**
 * 工作台桥锚写面工厂（lib-ui 写助手现取现写，菜单面不持有桥引用；forgeWorkbench
 * 服务键 get 缺席 = 写入丢弃，经注入 diag 缝留恰一条 warn 诊断）。
 */
function overviewAnchorWriterOf(
  ctx: Context,
  diagEmit: (payload: Omit<DiagEventPayload, 'process'>) => void,
): (context: ForgeOverviewContext) => boolean {
  const workbenchDiag: WorkbenchDiag = (entry): void => {
    diagEmit({ event: entry.event, level: entry.level, message: entry.message })
  }
  return (context: ForgeOverviewContext): boolean => {
    const bridgeCtx: WorkbenchCtxFace = {
      get: (name) => ctx.get(name) as ForgeWorkbenchBridge | undefined,
    }
    return writeWorkbenchBridge(
      bridgeCtx,
      (bridge) => bridge.setOverviewContext(context),
      workbenchDiag,
    )
  }
}

/**
 * 点击动作缺省真身（spec §2.2）：openTab 打开概览 tab → 休眠补判展开（缺席/抛错不阻断，
 * 已打开成功）→ setOverviewContext 锚定被点项目（workspaceId 置 null——面板按锚定项目
 * 归属解析）。逐段 fail-soft，诊断经 emitDiag 发射。
 */
function openOverviewVia(
  ctx: Context,
  onDiag: (message: string) => void,
  writeOverviewAnchor: (context: ForgeOverviewContext) => boolean,
  payload: { readonly projectId: string; readonly path: string },
): void {
  const sidebarRight = ctx.get('sidebarRight')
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
  writeOverviewAnchor({ projectId: payload.projectId, workspaceId: null })
}

/**
 * resolve 缝：纯路径判别（不用 observe——spec §3.2 官方核销结论末条）；缝抛错 = 空数组
 * fail-soft（菜单链不炸，与 anchor-resolver 链 catch 收敛同口径）。
 */
function workspaceMenuResolveOf(
  ctx: Context,
  resolveRow: ProjectRowResolver,
  onOpenOverview: WorkspaceMenuFaceDeps['onOpenProjectOverview'],
  onDiag: (message: string) => void,
): (target: WorkspaceMenuTarget) => Promise<readonly MenuAction[]> {
  return async (target: WorkspaceMenuTarget) => {
    try {
      const row = await resolveRow(target.path)
      if (row === undefined) return []
      // 动态 ns 取词（bind 非字面 ns 走官方无键级 bind 重载——本项文案键不在官方
      // workspace LocaleNamespaceMap 键级联合内，wrap 覆盖表外键透传原样）
      const workspaceNs: string = 'workspace'
      const label =
        ctx.locale !== undefined
          ? ctx.locale.bind(workspaceNs)(WORKSPACE_OVERVIEW_LABEL)
          : WORKSPACE_OVERVIEW_LABEL
      return [
        {
          id: 'open-project-overview',
          label,
          icon: { key: WORKSPACE_OVERVIEW_ICON_KEY },
          run: () => {
            void onOpenOverview?.({ projectId: row.id, path: target.path })
          },
        },
      ]
    } catch (error) {
      onDiag(`workspace 菜单 resolve 判别失败——空数组降级：${String(error)}`)
      return []
    }
  }
}

/**
 * 缺省主项目行判别（spec §2.2「路径到项目的解析复用 anchor-resolver」）：anchor-resolver
 * 双径解析出归属项目 id；projects.list 取该行，目标行 path 与行 wsPath canonical 相等才算
 * 主项目行（worktree 成员行与非 forge 行排除；archived 行不参与）。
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
 * 官方项目行菜单注册（装配缝归插件域——ui/index.ts apply 期调用）：图标槽 + 菜单贡献
 * 两段随 ctx.effect 登记（fiber 卸载级联撤销，官方同型先例）；contextMenus 缺席 fail-soft
 * 降级。锚定交还：屏上会话切换（mounted 订阅）后把桥锚清回初始上下文——菜单点击锚定 =
 * 点击后的一次性覆盖；桥现查（缺席 = 交还 no-op），订阅撤销随 ctx.effect 级联拆卸。
 */
export function registerWorkspaceMenuFace(
  ctx: Context,
  deps: WorkspaceMenuFaceDeps = {},
): WorkspaceMenuFaceResult {
  // bug ef93a72c 修复：contextMenus 经 ctx.get 现查（每调用现查不缓存——AGENTS 1.6）；
  // 可选服务不进 inject 名单，兄弟 fiber 拓扑下属性直取取不到（真机形态 = undefined）
  const diagEmit = diagEmitOf(ctx)
  const onDiag = (message: string): void => {
    diagEmit({ event: 'workspace-menu-face', level: 'warn', message })
  }
  const contextMenus = ctx.get('contextMenus')
  if (
    contextMenus === undefined ||
    typeof contextMenus.register !== 'function'
  ) {
    onDiag('ctx.contextMenus absent——workspace 菜单不注册（诚实降级）')
    return { registered: [] }
  }
  const slots = ctx.get('slots')
  const slotsValid =
    slots !== undefined &&
    typeof slots.inject === 'function' &&
    typeof slots.register === 'function'
  if (slots === undefined || !slotsValid) {
    onDiag(
      'ctx.slots 劣形——contextMenu.icon 图标槽不注册（诚实降级，菜单文字面保持）',
    )
  }
  const registerIconSlot = (): void => {
    if (!slotsValid) return
    // 官方同型（workspace src/client/index.ts:317-324）：keyed 图标槽 generator 逐项 yield
    slots.inject('contextMenu.icon', function* () {
      yield slots.register(
        { name: 'contextMenu.icon', key: WORKSPACE_OVERVIEW_ICON_KEY },
        IconGaugeOutlineRegular,
      )
    })
  }
  const writeOverviewAnchor = overviewAnchorWriterOf(ctx, diagEmit)
  const openOverviewDefault = (payload: {
    readonly projectId: string
    readonly path: string
  }): void => openOverviewVia(ctx, onDiag, writeOverviewAnchor, payload)
  const onOpenOverview = deps.onOpenProjectOverview ?? openOverviewDefault
  const resolveRow: ProjectRowResolver =
    deps.resolveProjectRow ?? projectRowResolverOf()
  const resolve = workspaceMenuResolveOf(
    ctx,
    resolveRow,
    onOpenOverview,
    onDiag,
  )
  const install = (): (() => void) => {
    registerIconSlot()
    contextMenus.register({
      id: WORKSPACE_OVERVIEW_MENU_ID,
      target: 'workspace',
      order: MENU_ORDER_WORKSPACE_OVERVIEW,
      resolve,
    })
    return noopDisposer
  }
  ctx.effect(install, 'project: workspace overview menu action')
  const mounted = ctx.get('sidebarRight')?.mounted
  if (mounted !== undefined && typeof mounted.subscribe === 'function') {
    const unsubscribe = mounted.subscribe(() => {
      try {
        writeOverviewAnchor(initialOverviewContext())
      } catch (error) {
        onDiag(`概览锚交还失败——fail-soft：${String(error)}`)
      }
    })
    ctx.effect(
      () => unsubscribe,
      'project: workspace menu overview anchor restore',
    )
  }
  return { registered: ['workspace-overview-menu'] }
}
