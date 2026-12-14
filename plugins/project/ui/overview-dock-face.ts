// 概览 dock tab 注册面（host-integration-fixes 裁决 1——project = dswf-overview 拥有者）：
// 两段注册（官方口径「adding a type is a registration, never an edit」）：
//   第一段 = sidebarRightTabs.register 页型（guide 入口卡 order 0——官方
//     files/terminal/browser = 10/20/30 排最前；拾取 = 官方 GuideBody
//     tab.actions.openTab(kind, { replaceTab: true }) 原位替换，产品零代码）；
//   第二段 = `sidebar.right.pane.tab` keyed body priority 0（拥有者席位——keyed 升序
//     排序最低者渲染，-10 遮蔽方向只能用于单装兜底）+ children 声明表
//     （OVERVIEW_SECTIONS_CHILDREN——knowledge-dir / AC 进度两子槽宿主单点声明，
//     ForgeOverviewSectionHost 经 renderSlot 消费 roster）。
// 类型注册冲突裁决：官方 registry 同 id 二次注册抛错——task-loop 单装形态会先注册同
// id 页型（其后到 project 时即让位）。先到撞车 = 本面 fail-soft 记挫后经**撞车同表**的
// 官方失效通知缝补判落座（ui-sidebar-right subscribe 同步通知缝）；task-loop 集成切换
// dispose 页型 → 同表同步通知 → 重试落座，通知与撞车源同表零代理零时序赌；未落座前通知
// 每次重试（撞车未清重挫不自灭），落座即退订，零轮询零缓存。
// 数据通道：组件族缺省真身自洽（overviewRpcClientFactory 本地 forgeBugs 读缝 +
// Typert 回落；锚自解析 = anchorProjectResolver 模块单例——桥缺席宿主水化门）。
// 逐面 try/catch fail-soft（单面异常只降本面，console.warn 留痕不炸装配）。
// 服务面取法（M11 官方服务取法改造——镜像退役）：官方类型 type-only import，零本地镜像。
import {
  Fragment,
  createElement,
  useSyncExternalStore,
  type ReactNode,
} from 'react'
import { PRIORITY_PROJECT_OVERVIEW_OWNER } from '@dsh-forge/lib-ui'
import type { Context } from '@deepseek-ai/cordis'
// Type-only：拉官方 sessions/workspaces/uiWorkspace/sidebarRight 插件的 Context 声明
// 合并进本程序。
import type {} from '@deepseek-ai/dsh-api-session-controller/client'
import type {} from '@deepseek-ai/dsh-api-workspace-controller/client'
import type {} from '@deepseek-ai/dsh-client-ui-workspace/client'
import type { SidebarRightTabDefinition } from '@deepseek-ai/dsh-client-ui-sidebar-right/client'
import {
  DSWF_OVERVIEW_TAB_KIND,
  ForgeOverviewSectionHost,
  type ForgeOverviewSectionHostProps,
  type ForgeOverviewTabProps,
  OVERVIEW_SECTIONS_CHILDREN,
  TaskDialogOverlays,
} from './dock-tabs/dock-tabs.js'
import { anchorProjectResolver } from './dock-tabs/anchor-resolver.js'
import { useSelfAnchor } from './dock-tabs/self-anchor.js'
import type { ForgeOverviewContext } from '@dsh-forge/lib-ui/workbench-service'
import {
  provideWorkbenchBridge,
  type ForgeWorkbenchBridge,
  type WorkbenchDiag,
  type WorkbenchProvideFace,
} from '@dsh-forge/lib-ui/workbench-service'
import { createWorkbenchBridge } from './dock-tabs/bridge-mirror.js'
import {
  registerKeyedSection,
  type SectionSlotsFace,
} from '@dsh-forge/lib-ui/keyed-section-component'
import {
  buildBugQuickAdder,
  buildOpenSessionOrchestrator,
  sessionsOf,
  type BugQuickAddFn,
} from './session-actions.js'
import {
  SIDEBAR_RIGHT_PANE_TAB_SLOT,
  bugSourceCacheOf,
} from './official-seams.js'

/** 概览页型标题（guide 入口卡与 tab chip 同词——壳侧退役词条同源字面） */
const OVERVIEW_TAB_TITLE = '项目概览'
const OVERVIEW_GUIDE_DESC = '项目与任务总览'

/** 注册面诊断（registered = 实际落座面——e2e/排障锚） */
export interface OverviewDockFaceDiagnostics {
  readonly registered: string[]
}

/** 官方 effect 工厂的无资源缺省撤销器（Disposable —— () => void） */
const noopDisposer = (): void => undefined

/** sidebarRightTabs 注册面消费切片（官方 SidebarRightTabRegistry 同型——register/subscribe 两法，Definition 单源官方类型） */
interface SidebarRightTabsFace {
  register?(definition: SidebarRightTabDefinition): (() => void) | undefined
  subscribe?(listener: () => void): (() => void) | undefined
}

/** 逐面 fail-soft 记挫（registered = 实际落座面——单面异常只降本面，warn 留痕不炸装配） */
function faceGuard(
  registered: string[],
): (name: string, registerFace: () => void) => void {
  return (name, registerFace) => {
    try {
      registerFace()
      registered.push(name)
    } catch (error) {
      console.warn(
        `[dsh-forge/project] overview dock face '${name}' registration failed——降级不注册`,
        error,
      )
    }
  }
}

/**
 * 桥登记段（face 级共享桥，M3 服务键形态）：装配期经 lib-ui provideWorkbenchBridge
 * 带身份判别登记（现查命中存活实例 = 复用不重登；否则创建并在 forgeWorkbench 键下
 * 登记——撤销归 ctx.effect 级联）。provide 缝缺席（窄 ctx 宿主/SSR 面）= 本地桥诚实
 * 降级 + warn；复用形态（桥属他实例）= 直接用 ForgeOverviewSectionHost。
 * provide 语义（bug 61051a4f）：官方 provide 内读 this.ctx——以 reflect 接收者调用。
 */
function seatingWorkbenchBridge(ctx: Context): {
  readonly bridge: ForgeWorkbenchBridge
  readonly selfProvided: boolean
} {
  const workbenchProvideFace = ((): WorkbenchProvideFace | undefined => {
    if (typeof ctx.reflect.provide !== 'function') return undefined
    const provide = ctx.reflect.provide.bind(ctx.reflect)
    const rawGet = ctx.get.bind(ctx) as (
      name: string,
    ) => ForgeWorkbenchBridge | undefined
    return {
      get: (name) => rawGet(name),
      reflect: {
        provide: (name, value) => provide(name, value),
      },
    }
  })()
  const existingBridge = workbenchProvideFace?.get('forgeWorkbench')
  try {
    if (workbenchProvideFace === undefined) {
      console.warn(
        '[dsh-forge/project] ctx.reflect.provide absent——forgeWorkbench 桥不登记（本地桥降级，跨插件共享面不开）',
      )
      return { bridge: createWorkbenchBridge(), selfProvided: true }
    }
    // 桥登记诊断缝（bug e1cb1993——复用分支命中留 warn 取证锚，发射面经本面注入）
    const bridgeDiag: WorkbenchDiag = ({ message }): void => {
      console.warn(`[dsh-forge/project] ${message}`)
    }
    const registration = provideWorkbenchBridge(
      workbenchProvideFace,
      createWorkbenchBridge,
      bridgeDiag,
    )
    // 复用（登记前已命中同一存活桥）= 不自登记形态；登记缝竞速采纳他桥亦如实判复用
    const selfProvided = existingBridge !== registration.bridge
    ctx.effect(() => registration.dispose, 'forgeWorkbench: 桥登记')
    return { bridge: registration.bridge, selfProvided }
  } catch (error) {
    console.warn(
      '[dsh-forge/project] forgeWorkbench 桥登记失败——降级本地桥（跨插件共享面不开）',
      error,
    )
    return { bridge: createWorkbenchBridge(), selfProvided: true }
  }
}

/**
 * 第一段：页型类型定义 + guide 入口卡 order 0。撞车（task-loop 单装先注册同 id）=
 * fail-soft 记挫 + 撞车同表失效订阅补判（task-loop 集成切换 dispose 页型 → 同表同步
 * 通知 → 重试落座即退订；subscribe 缺席宿主 = 无补判通道诚实降级不炸装配）。
 */
function registerOverviewTabType(
  ctx: Context,
  tabs: SidebarRightTabsFace | undefined,
  registered: string[],
): void {
  if (tabs === undefined || typeof tabs.register !== 'function') {
    console.warn(
      '[dsh-forge/project] ctx.sidebarRightTabs.register absent——概览页型不注册',
    )
    return
  }
  const registerTab = tabs.register
  let disposeType: (() => void) | undefined
  // 重入守卫（bug e32b0e9d）：官方 register 的 effect 体同步 refresh() 回调本监听器，
  // 通知发生在 register 返回、disposeType 赋值之前——进行中即跳过，落座只记一次。
  let registering = false
  let deferredCount = 0
  const tryRegisterType = (): boolean => {
    if (registering || disposeType !== undefined) return false
    registering = true
    try {
      const dispose = registerTab({
        id: DSWF_OVERVIEW_TAB_KIND,
        kind: DSWF_OVERVIEW_TAB_KIND,
        title: () => OVERVIEW_TAB_TITLE,
        guide: [
          {
            id: 'overview',
            order: 0,
            title: () => OVERVIEW_TAB_TITLE,
            description: () => OVERVIEW_GUIDE_DESC,
          },
        ],
      })
      disposeType = typeof dispose === 'function' ? dispose : undefined
      return true
    } catch (error) {
      if (
        error instanceof Error &&
        error.message.includes(
          `tab type id "${DSWF_OVERVIEW_TAB_KIND}" is already registered`,
        )
      ) {
        // task-loop 单装页型让位中 = 预期路径：等待期不逐次告警，仅首撞留 1 条 info
        deferredCount += 1
        if (deferredCount === 1)
          console.info(
            '[dsh-forge/project] overview tab type registration deferred——等待 task-loop 单装页型让位后补判',
          )
        return false
      }
      // 让位后仍被拒（kind 被占等非 id 撞车）= 真实失败才告警
      console.warn(
        '[dsh-forge/project] overview tab type registration failed——让位后仍无法落座',
        error,
      )
      return false
    } finally {
      registering = false
    }
  }
  if (tryRegisterType())
    registered.push(`${DSWF_OVERVIEW_TAB_KIND}: dock tab type`)
  const registry = tabs
  if (disposeType === undefined && typeof registry.subscribe === 'function') {
    let unsubscribe: (() => void) | undefined
    unsubscribe = registry.subscribe(() => {
      if (disposeType !== undefined) return
      if (tryRegisterType()) {
        registered.push(`${DSWF_OVERVIEW_TAB_KIND}: dock tab type`)
        console.info(
          '[dsh-forge/project] overview tab type retry registered——补判落座（e2e 锚）',
        )
        unsubscribe?.()
      }
    })
    ctx.effect(
      () => () => {
        unsubscribe?.()
      },
      'dswf-overview: 页型补判订阅',
    )
  }
  ctx.effect(
    () => (typeof disposeType === 'function' ? disposeType : noopDisposer),
    `${DSWF_OVERVIEW_TAB_KIND}: dock tab type`,
  )
}

/**
 * 自登记形态的 body 宿主（React.createElement——本文件保持 .ts 零 JSX）：
 * ForgeOverviewSectionHost 原样 + TaskDialogOverlays（桥自挂——overview 锚回退：
 * 桥锚 null → selfAnchor 补位）。复用他实例桥形态 = 直接用 ForgeOverviewSectionHost。
 */
function overviewBodyHostOf(
  bridge: ForgeWorkbenchBridge,
  selfProvided: boolean,
): (props: ForgeOverviewSectionHostProps) => ReactNode {
  if (!selfProvided) return ForgeOverviewSectionHost
  const SELF_ANCHOR_PROJECT_RESOLVER = anchorProjectResolver()
  const bridgeSubscribe = bridge.subscribe.bind(bridge)
  const bridgeSnapshot = bridge.getSnapshot.bind(bridge)
  return (props: ForgeOverviewSectionHostProps): ReactNode => {
    const snapshot = useSyncExternalStore(
      bridgeSubscribe,
      bridgeSnapshot,
      bridgeSnapshot,
    )
    const self = useSelfAnchor(props.selfAnchor, SELF_ANCHOR_PROJECT_RESOLVER)
    const overview: ForgeOverviewContext =
      snapshot.overview.projectId === null && self !== null
        ? {
            projectId: self.projectId,
            workspaceId: self.workspaceId,
            sessionCount: self.sessionCount,
          }
        : snapshot.overview
    return createElement(
      Fragment,
      undefined,
      createElement(ForgeOverviewSectionHost, props),
      createElement(TaskDialogOverlays, {
        bridge,
        overview,
        ...(props.sidebarRight !== undefined
          ? { sidebarRight: props.sidebarRight }
          : {}),
        ...(props.onOpenSession !== undefined
          ? { onOpenSession: props.onOpenSession }
          : {}),
        ...(props.openSession !== undefined
          ? { openSession: props.openSession }
          : {}),
        ...(props.makeClient !== undefined
          ? { makeClient: props.makeClient }
          : {}),
      }),
    )
  }
}

/**
 * 第二段：keyed body priority 0（拥有者席位）+ 子槽声明表（knowledge-dir / AC 进度
 * 宿主单点声明——ForgeOverviewSectionHost renderSlot 消费 roster）。同 key 同 priority
 * 撞车由官方 slots 抛错（越权哨兵），face 记挫不外溢炸装配。selfAnchor 服务缝
 * （bug 84acf85c）：声明缝 cb 内现查官方 sessions/workspaces 服务（缺席 = warn 留痕）。
 */
function registerOverviewBody(
  ctx: Context,
  slots: SectionSlotsFace,
  bridge: ForgeWorkbenchBridge,
  bodyHost: (props: ForgeOverviewSectionHostProps) => ReactNode,
  registered: string[],
): void {
  const bridgeSubscribe = bridge.subscribe.bind(bridge)
  const bridgeSnapshot = bridge.getSnapshot.bind(bridge)
  const face = faceGuard(registered)
  face(`${SIDEBAR_RIGHT_PANE_TAB_SLOT}:${DSWF_OVERVIEW_TAB_KIND}`, () => {
    const sessions = sessionsOf(ctx)
    const workspaces = ctx.get('workspaces')
    if (sessions === undefined || workspaces === undefined) {
      console.warn(
        '[dsh-forge/project] sessions/workspaces absent at slot seating——概览自解析缝不开（无锚空态保持）',
      )
    }
    // 官方右栏导航服务缝（ctx.sidebarRight 具名服务：openResource + 在屏会话快照；
    // 缺席 = 文档行非交互 fail-soft 降级）
    const sidebarRightRaw = ctx.get('sidebarRight')
    const sidebarRight =
      sidebarRightRaw !== undefined &&
      typeof sidebarRightRaw.openResource === 'function'
        ? sidebarRightRaw
        : undefined
    if (sidebarRight === undefined) {
      console.warn(
        '[dsh-forge/project] ctx.sidebarRight.openResource absent——文档开出缝不开（文档行非交互降级）',
      )
    }
    const inject = (): ForgeOverviewTabProps => {
      // Bug 行「添加到会话」快速路径（composer-bug-reference 1.4）：uiWorkspace 不在
      // inject 边——ctx.get 只读现查；sessions 缺席 = 按钮不呈现，快照落缓存缝缺席 =
      // 不落（bugSourceCacheOf 现查）。
      const uiWorkspace = ctx.get('uiWorkspace')
      let addBugToSession: BugQuickAddFn | undefined
      let openSession:
        | ReturnType<typeof buildOpenSessionOrchestrator>
        | undefined
      if (sessions !== undefined && uiWorkspace !== undefined) {
        openSession = buildOpenSessionOrchestrator(
          ctx,
          uiWorkspace,
          sessions,
          workspaces,
        )
        addBugToSession = buildBugQuickAdder(
          ctx,
          sessions,
          openSession,
          (bug) => {
            bugSourceCacheOf()?.cacheBugSnapshot(bug)
          },
        )
      }
      return {
        ...(sessions !== undefined && workspaces !== undefined
          ? { selfAnchor: { sessions, workspaces } }
          : {}),
        ...(sidebarRight !== undefined ? { sidebarRight } : {}),
        ...(addBugToSession !== undefined ? { addBugToSession } : {}),
        // spec/任务行「打开新会话」入口（行头/诊断/派发——openSessionWithPreset 组合子；
        // uiWorkspace/sessions 缺席 = 键缺席，入口不呈现）
        ...(openSession !== undefined ? { openSession } : {}),
        // face 级共享桥消费切片（forgeWorkbench 服务键桥——菜单面/知识面经取面函数
        // 现取同桥；body 经 props.bridge 订读快照，写面透传）
        bridge: {
          subscribe: bridgeSubscribe,
          getSnapshot: bridgeSnapshot,
          openTaskDrawer: (taskId: string): void => {
            bridge.openTaskDrawer(taskId)
          },
          openTaskTransition: (
            payload: Parameters<ForgeWorkbenchBridge['openTaskTransition']>[0],
          ): void => {
            bridge.openTaskTransition(payload)
          },
        },
      }
    }
    const dispose = registerKeyedSection(slots, {
      slot: SIDEBAR_RIGHT_PANE_TAB_SLOT,
      key: DSWF_OVERVIEW_TAB_KIND,
      priority: PRIORITY_PROJECT_OVERVIEW_OWNER,
      inject,
      children: OVERVIEW_SECTIONS_CHILDREN,
      component: bodyHost,
    })
    if (dispose === undefined) throw new Error('slots face unavailable')
    ctx.effect(() => dispose, `${DSWF_OVERVIEW_TAB_KIND}: dock tab body`)
  })
}

/**
 * 概览 dock tab 族注册（裁决 1——project 恒 priority 0 拥有并渲染概览主体）：页型类型
 * 定义 + keyed body 两段，逐面 fail-soft。类型撞车（task-loop 单装先注册）= 记挫 +
 * 撞车同表失效订阅补判落座；body 撞车（同 key 同 priority）不吞——越权哨兵直抛外溢。
 * 注册顺序（bug 61051a4f）：桥登记先于页型注册且整段 try/catch，不留半注册状态。
 */
export function registerOverviewDockFace(
  ctx: Context,
  slots: SectionSlotsFace,
): OverviewDockFaceDiagnostics {
  const registered: string[] = []
  const seating = seatingWorkbenchBridge(ctx)
  const tabs = ctx.get('sidebarRightTabs')
  registerOverviewTabType(ctx, tabs, registered)
  registerOverviewBody(
    ctx,
    slots,
    seating.bridge,
    overviewBodyHostOf(seating.bridge, seating.selfProvided),
    registered,
  )
  return { registered }
}
