// 工作台桥服务单源（plugin-interaction-contract M3「window 全局替换为服务键」）：
// 桥接口类型、ctx 服务键名、Context 可选属性声明、类型化取面函数、带身份判别的
// 登记函数与订阅助手，全部落本模块——plugins 目录内不得再有同型镜像。
//
// 通信形态核销（@deepseek-ai/cordis@4.1.0 lib/types/reflect.d.ts）：
// - `ctx.get(name)` 缺省 strict——只返回 providing fiber 当前活跃的实现，fiber 卸载即
//   注销；提供方缺席/已换代时返回 undefined，消费方降级不报错。
// - `ctx.reflect.provide(name, value)` 同名同作用域重复登记抛错，返回 disposer。
//
// 存活实例判别（本模块约定的机制）：登记时在桥对象上附一个**不可枚举**的登记方
// 实例标识（每次 project ui 装配生成新标识）；登记方卸载时经 dispose 置空标识。现查
// 取到的桥带存活标识 = 属于存活实例，复用不登记；无标识或标识已失效则在自己名下
// 登记。复用分支零 provide 调用——只复用不持有注销责任，project 卸载不会注销别人的
// 登记。cordis strict get 已保证「死 fiber 的登记取不到」，标识是热更新窗口内
// 「旧 fiber 仍活跃」情形下的判活补强，两者叠加不冲突。
import type { TaskStatus } from '@dsh-forge/lib-api/labels'
import type { Context } from '@deepseek-ai/cordis'

/** 真 cordis Context 与窄面结构兼容的编译期判据（运行时零 cordis 依赖） */
export type ContextIsWorkbenchCtxFace = Context extends WorkbenchCtxFace
  ? true
  : false
// 官方面漂移即此处 tsc 红（改窄面或增补声明都以此判据为准绳）
const _contextIsWorkbenchCtxFace: ContextIsWorkbenchCtxFace = true

/** ctx 服务键名（project ui 半 provide、消费方经取面函数 get——值域单源） */
export const FORGE_WORKBENCH_SERVICE = 'forgeWorkbench' as const

/** 诊断事件域名（warn 级写入诊断经注入的 diag 缝发射——本模块不直落 console） */
export const FORGE_WORKBENCH_DIAG_EVENT = 'forge/workbench'

/**
 * 概览项目上下文（ShellHost 锚定写回 → 右栏概览 tab 消费）：projectId = knowledge-anchor
 * 裁决；workspaceId = 锚定项目归属工作区；sessionCount = 锚定项目 workspace 会话数。
 */
export interface ForgeOverviewContext {
  /** 锚定项目（null = 无锚——多项目无会话/项目未就绪） */
  readonly projectId: string | null
  /** 锚定项目归属工作区（打开新会话编排入参；无锚 = null） */
  readonly workspaceId: string | null
  /** 锚定项目 workspace 会话数（快照缺席 = undefined → ov-head 省略段） */
  readonly sessionCount?: number
}

/**
 * 任务聚焦目标（会话头挂接 pill 点击 → 概览 + 抽屉全链路的跨树载荷）。
 * nonce 单调自增 = 重复聚焦判据（消费侧对照已应用 nonce——同载荷重复点击也重开抽屉）。
 */
export interface ForgeTaskFocus {
  /** 抽屉目标任务（taskId 代理主键——前端引用锚） */
  readonly taskId: string
  /** 任务子 tab feature 选中（pill 导航载荷——slug ≡ feature slug） */
  readonly featureSlug: string
  /** 聚焦序号（每次 openTaskFocus 自增） */
  readonly nonce: number
}

/** 桥快照（概览项目上下文 + 任务聚焦 + 任务弹窗——跨槽树共享态的唯一载体） */
export interface ForgeWorkbenchSnapshot {
  /** 概览项目上下文（锚定写回——右栏概览 tab body 消费） */
  readonly overview: ForgeOverviewContext
  /** 任务聚焦目标（pill 点击写——右栏概览 tab body 消费；null = 无待聚焦） */
  readonly taskFocus: ForgeTaskFocus | null
  /** 任务详情弹窗打开任务（弹窗挂载独立于 dock——常驻树消费；null = 关闭） */
  readonly drawerTaskId: string | null
  /**
   * 转移对话框聚焦目标（任务 ⋯ 菜单跨树开窗通道；nonce 单调自增 = 重复开窗判据）。
   * toStatus = ⋯ 菜单所点预设态（对话框初选透传——抽屉径缺席 = 允许集首项）。
   */
  readonly transitionFocus:
    | (ForgeTaskFocus & { readonly toStatus?: TaskStatus })
    | null
}

/** 工作台桥（快照读面 + 概览上下文/任务聚焦/任务弹窗/转移对话框写面） */
export interface ForgeWorkbenchBridge {
  /** 快照订阅（useSyncExternalStore 可直订——监听同步通知） */
  subscribe(listener: () => void): () => void
  /** 当前快照（身份稳定——未变更恒同引用） */
  getSnapshot(): ForgeWorkbenchSnapshot
  /** 概览项目上下文写回（锚定效应——右栏概览 tab 消费） */
  setOverviewContext(context: ForgeOverviewContext): void
  /** 任务聚焦写回（会话头 pill 点击——插件 inject face 闭包） */
  openTaskFocus(payload: {
    readonly taskId: string
    readonly featureSlug: string
  }): void
  /** 任务详情弹窗打开（写方 = 三视图任务行 / 会话头 pill / 悬浮面板） */
  openTaskDrawer(taskId: string): void
  /** 任务详情弹窗关闭（Esc/✕——幂等） */
  closeTaskDrawer(): void
  /** 转移对话框开（任务 ⋯ 菜单 → nonce 自增重开；toStatus = 预设态透传） */
  openTaskTransition(payload: {
    readonly taskId: string
    readonly toStatus?: TaskStatus
  }): void
}

/**
 * Context 可选属性声明（module augmentation）：补声明后 `ctx.get('forgeWorkbench')`
 * 经 cordis `get<K extends string & keyof this>` 重载自动收窄返回类型为
 * `ForgeWorkbenchBridge | undefined`——取面函数内零类型断言，消费方零断言。
 * 本模块是 lib-ui 内唯一的 cordis 类型增强点。
 */
declare module '@deepseek-ai/cordis' {
  interface Context {
    forgeWorkbench?: ForgeWorkbenchBridge
  }
}

/** ctx 窄面（只含类型化 get——桥消费方不需要 cordis 编译期依赖与运行时依赖；
 * 真 cordis Context 结构兼容此面）。inject 声明不写本服务键（会变硬依赖：
 * project 未装载时消费方整个 ui 半挂起），一律经取面函数现查。
 */
export interface WorkbenchCtxFace {
  get(name: typeof FORGE_WORKBENCH_SERVICE): ForgeWorkbenchBridge | undefined
}

/**
 * 订阅助手所需的事件窄面：cordis 官方 `internal/service`（服务登记与注销时由
 * ReflectService.notify 发射，事件名 = 服务名——@deepseek-ai/cordis lib/index.js
 * `notify`；库不分 host/ui 半）。返回摘除函数。
 */
export interface WorkbenchBridgeStoreCtxFace extends WorkbenchCtxFace {
  on(event: 'internal/service', listener: (name: string) => void): () => void
}

/** ctx 登记窄面（get + reflect.provide——登记方 = project ui 半装配路径） */
export interface WorkbenchProvideFace extends WorkbenchCtxFace {
  reflect: {
    provide(
      name: typeof FORGE_WORKBENCH_SERVICE,
      value: ForgeWorkbenchBridge,
    ): () => void
  }
}

/**
 * 类型化取面函数（消费方唯一取桥入口）：内部现查（strict get——只取活跃 fiber 的
 * 实现），提供方缺席返回 undefined，消费方降级不报错。每次调用时点求值，不缓存。
 */
export function workbenchBridgeOf(
  ctx: WorkbenchCtxFace,
): ForgeWorkbenchBridge | undefined {
  return ctx.get(FORGE_WORKBENCH_SERVICE)
}

// ── 登记的身份判别 ──────────────────────────────────────────────────────────

/** 登记方实例标识（每次 project ui 装配一个新值——身份判别按引用相等） */
export interface WorkbenchInstanceId {
  readonly _forgeWorkbenchInstance: true
}

/** 登记时附在桥对象上的标识属性名（不可枚举——不进序列化与键枚举面） */
const OWNER_ID_PROPERTY = '__forgeWorkbenchOwnerId'

type OwnerCarrier = { [OWNER_ID_PROPERTY]?: WorkbenchInstanceId | null }

/** 生成登记方实例标识（每次 project ui 装配调用一次） */
export function createWorkbenchInstanceId(): WorkbenchInstanceId {
  return {} as WorkbenchInstanceId
}

/** 桥当前携带的存活标识（未登记过 / 已被登记方 dispose 失效 = undefined） */
function liveOwnerOf(
  bridge: ForgeWorkbenchBridge,
): WorkbenchInstanceId | undefined {
  return (bridge as OwnerCarrier)[OWNER_ID_PROPERTY] ?? undefined
}

/** 登记产物：桥 + 登记方卸载缝（复用分支的 dispose 为 no-op——不持有注销责任） */
export interface WorkbenchBridgeRegistration {
  readonly bridge: ForgeWorkbenchBridge
  /** 登记方实例卸载时调用（幂等）：注销登记 + 失效身份标识 */
  dispose(): void
}

const KEEP_ONLY = (): void => {}

/**
 * 带身份判别的登记函数（project ui 半装配期唯一登记入口）：
 * ① 现查命中且桥带存活标识 → 复用，不登记，不持有注销责任；
 * ② 否则创建桥、附不可枚举登记方标识、provide（try/catch——竞速窗口内他实例已登记
 *    时 cordis 抛错，再现查命中即采纳他桥弃自建，仍缺则原异常上抛 fail-fast）。
 */
export function provideWorkbenchBridge(
  ctx: WorkbenchProvideFace,
  createBridge: () => ForgeWorkbenchBridge,
  diag?: WorkbenchDiag,
): WorkbenchBridgeRegistration {
  const existing = ctx.get(FORGE_WORKBENCH_SERVICE)
  if (existing !== undefined && liveOwnerOf(existing) !== undefined) {
    // bug e1cb1993 诊断面：复用命中即留痕——旧实例晚于新实例卸载会把登记一并
    // 带走（桥永久缺席），取证锚 = 此 warn。
    diag?.({
      level: 'warn',
      event: FORGE_WORKBENCH_DIAG_EVENT,
      message:
        '复用了存活实例的桥登记，本实例不持有注销责任（旧实例卸载可能带走登记）',
    })
    return { bridge: existing, dispose: KEEP_ONLY }
  }
  const bridge = createBridge()
  const ownerId = createWorkbenchInstanceId()
  Object.defineProperty(bridge, OWNER_ID_PROPERTY, {
    value: ownerId,
    enumerable: false,
    writable: true,
    configurable: true,
  })
  let disposer: (() => void) | undefined
  try {
    disposer = ctx.reflect.provide(FORGE_WORKBENCH_SERVICE, bridge)
  } catch (error) {
    const raced = ctx.get(FORGE_WORKBENCH_SERVICE)
    if (raced === undefined) throw error
    return { bridge: raced, dispose: KEEP_ONLY }
  }
  let disposed = false
  return {
    bridge,
    dispose(): void {
      if (disposed) return
      disposed = true
      disposer?.()
      // 标识随实例卸载失效：置空（后续装配的现查判为无主，可自登记）
      ;(bridge as OwnerCarrier)[OWNER_ID_PROPERTY] = null
    },
  }
}

// ── 订阅助手与写面诊断 ──────────────────────────────────────────────────────

/** 诊断发射缝（消费方装配期注入——缺省不发射；lib/ui 不直落 console） */
export type WorkbenchDiag = (entry: {
  readonly level: 'warn'
  readonly event: typeof FORGE_WORKBENCH_DIAG_EVENT
  readonly message: string
}) => void

/** 桥订阅 store（适配 useSyncExternalStore——React 侧一层直订，lib-ui 零 React 依赖） */
export interface WorkbenchBridgeStore {
  /** 多订阅者共享一份内部服务事件监听与桥订阅 */
  subscribe(onChange: () => void): () => void
  /** 引用稳定：桥在场 = 桥对象引用；缺席 = undefined（消费方降级） */
  getSnapshot(): ForgeWorkbenchBridge | undefined
}

/**
 * 订阅助手（三个消费方只经本助手订阅桥，不各自持有桥）：
 * - 桥在场时由桥自身订阅同步驱动快照变更；每次桥回调先现取比对——引用变化即
 *   退订旧桥、订阅新桥再派发（换代收敛）。
 * - 桥缺席、提供方后装载、换代与卸载：由 cordis `internal/service` 事件驱动重探
 *   （仅订阅期间挂监听，末位订阅者退订即摘除）。注销会发两次通知，监听体经
 *   现取比对幂等——引用未变不派发。
 * Root cause: 此前以「cordis 对 ui 半无服务变更外推缝」为前提用 500ms 轮询探针，
 * 该读码结论与 cordis 源码不符（bug 24d1f26e）。
 */
export function createWorkbenchBridgeStore(
  ctx: WorkbenchBridgeStoreCtxFace,
): WorkbenchBridgeStore {
  const subscribers = new Set<() => void>()
  let current: ForgeWorkbenchBridge | undefined
  let offBridge: (() => void) | undefined
  let offService: (() => void) | undefined

  const notifyAll = (): void => {
    for (const subscriber of subscribers) subscriber()
  }

  /** 换桥收口：退订旧桥、订新桥、派发（引用未变 = no-op） */
  const converge = (): void => {
    const fresh = ctx.get(FORGE_WORKBENCH_SERVICE)
    if (fresh === current) return
    offBridge?.()
    offBridge = undefined
    current = fresh
    if (fresh !== undefined) offBridge = fresh.subscribe(onBridgeEvent)
    notifyAll()
  }

  /** 桥自身回调：先现取比对（换代即换桥），同桥快照变更直接派发 */
  const onBridgeEvent = (): void => {
    if (ctx.get(FORGE_WORKBENCH_SERVICE) !== current) {
      converge()
      return
    }
    notifyAll()
  }

  /** 服务登记/注销事件：只认本服务键 */
  const onServiceEvent = (name: string): void => {
    if (name === FORGE_WORKBENCH_SERVICE) converge()
  }

  return {
    subscribe(onChange: () => void): () => void {
      subscribers.add(onChange)
      if (subscribers.size === 1) {
        converge()
        offService = ctx.on('internal/service', onServiceEvent)
      }
      return () => {
        subscribers.delete(onChange)
        if (subscribers.size === 0) {
          offService?.()
          offService = undefined
          offBridge?.()
          offBridge = undefined
          current = undefined
        }
      }
    },
    /** 订阅期间恒返回内部缓存（引用稳定）；未订阅时现取（React 首帧在 subscribe 前） */
    getSnapshot: (): ForgeWorkbenchBridge | undefined =>
      subscribers.size > 0 ? current : ctx.get(FORGE_WORKBENCH_SERVICE),
  }
}

/**
 * 写助手（现取现写——统一写面，不持有旧桥引用）：桥缺席时写入丢弃、经注入的
 * diag 缝留 warn 诊断，返回 false；写成功返回 true。
 */
export function writeWorkbenchBridge(
  ctx: WorkbenchCtxFace,
  write: (bridge: ForgeWorkbenchBridge) => void,
  diag?: WorkbenchDiag,
): boolean {
  const bridge = ctx.get(FORGE_WORKBENCH_SERVICE)
  if (bridge === undefined) {
    diag?.({
      level: 'warn',
      event: FORGE_WORKBENCH_DIAG_EVENT,
      message: 'forgeWorkbench 缺席，写入丢弃',
    })
    return false
  }
  write(bridge)
  return true
}

/**
 * 持引用写前自检（消费方确需闭包持有桥引用时）：held 不再是现查结果 = 桥已失效
 * （提供方换代/卸载），留 warn 诊断并拒绝写入。
 */
export function confirmWorkbenchBridgeLive(
  ctx: WorkbenchCtxFace,
  held: ForgeWorkbenchBridge,
  diag?: WorkbenchDiag,
): boolean {
  if (ctx.get(FORGE_WORKBENCH_SERVICE) === held) return true
  diag?.({
    level: 'warn',
    event: FORGE_WORKBENCH_DIAG_EVENT,
    message: '向已失效的 forgeWorkbench 桥写入，已丢弃',
  })
  return false
}
