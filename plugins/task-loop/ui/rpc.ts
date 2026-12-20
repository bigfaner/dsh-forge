// forge RPC client 窄面（定位：装配——插件 bundle 内部面，inventory §2.4「RPC 数据源改
// 插件 bundle 内部面」）：add-project 流程与 Bug 台账 pane 的数据源单门。传输真身 =
// 官方 Typert Remote namespace。anchor/信封/唤醒机械单源 = @dsh-forge/lib-ui/rpc-core
// （泛型 createForgeRpcCore——远端面类型由本包视图 TaskLoopRemoteFace 调用方供型），
// 本件只承载 task-loop 域装配参数：门控策略 FORGE_REQUIRED（required=['forgeWorktree']）
// 与页内锚键留在本包；远端调用走带类型远端面视图（forgeTasks wire 面 = generator 产出
// ../dist/typert.remote-client.js 的 declare module 增广；forgeWorktree/forgeDirs =
// lib-api DTO 签名的本包消费族视图）。
// face 安装：apply 期 installForgeRemoteFace 安装解析缝（逐调用现查不缓存——AGENTS 1.6），
// 官方 remote 面缺席 = 通道不可用诚实降级（diag 留痕 + typed Error，不静默不炸壳；
// mount 终态前竞速窗口的诊断静默——FORGE_REMOTE_MOUNT_SETTLED_ANCHOR_KEY 注）。
import type {
  RemoteResult,
  TypertRemoteNamespaceMap,
} from '@deepseek-ai/dsh-typert-protocol'
import { type DirFactRow } from '@dsh-forge/lib-api/dto/project'
import {
  type WorktreeAheadBehindRequest,
  type WorktreeAheadBehindResult,
  type WorktreeBranchesRequest,
  type WorktreeBranchesResult,
  type WorktreeChecksRequest,
  type WorktreeChecksResult,
  type WorktreeCreateRequest,
  type WorktreeCreateResult,
  type WorktreeDeleteRequest,
  type WorktreeDeleteResult,
  type WorktreeEnsureWorkspaceRequest,
  type WorktreeEnsureWorkspaceResult,
  type WorktreeListRequest,
  type WorktreeListResult,
  type WorktreeResolveRequest,
  type WorktreeResolveResult,
  type WorktreeSelectRequest,
  type WorktreeSelectResult,
  type WorktreeSealRequest,
  type WorktreeSealResult,
} from '@dsh-forge/lib-api/dto/worktree'
import {
  FORGE_REMOTE_NAMESPACES as FORGE_REMOTE_ALL_NAMESPACES,
  typedNamespaceFaceOf,
  type ForgeNamespace,
  type ForgeNamespaceFaceLike,
  type ForgeRequiredSubset,
  type ForgeTypedRemoteFace,
} from '@dsh-forge/lib-ui/forge-remote-namespaces'
import { createForgeRpcCore, RpcClientError } from '@dsh-forge/lib-ui/rpc-core'
import type {} from '../dist/typert.remote-client.js'

/** typed error 的客户端形态（code ∈ contracts 六码域；data = 结构化附载原样保存）——单源 = lib-ui rpc-core */
export { RpcClientError }

/**
 * 本插件必选子集声明（门控策略单源在 lib-ui 的全集上收窄——task-loop 策略 = 缺全部族
 * 才缺席，与 project「缺任一必选族即整体缺席」不同，不统一）；全集 ∖ required 全为
 * 可选族（在场并入归一面、缺席不门控）。
 */
export const FORGE_REQUIRED: ForgeRequiredSubset = {
  required: ['forgeWorktree'],
}

/** forgeTasks namespace wire 面（generator 产出 declare module 增广——映射视图获得隐式索引签名对齐泛型核心约束） */
export type TasksWireFace = {
  [M in keyof TypertRemoteNamespaceMap['forgeTasks']]: TypertRemoteNamespaceMap['forgeTasks'][M]
}

/** forgeWorktree namespace wire 面（lib-api DTO 签名——本包消费族；信封 = RemoteResult） */
type WorktreeWireFace = {
  list(q: WorktreeListRequest): Promise<RemoteResult<WorktreeListResult>>
  create(q: WorktreeCreateRequest): Promise<RemoteResult<WorktreeCreateResult>>
  delete(q: WorktreeDeleteRequest): Promise<RemoteResult<WorktreeDeleteResult>>
  aheadBehind(
    q: WorktreeAheadBehindRequest,
  ): Promise<RemoteResult<WorktreeAheadBehindResult>>
  branches(
    q: WorktreeBranchesRequest,
  ): Promise<RemoteResult<WorktreeBranchesResult>>
  checks(q: WorktreeChecksRequest): Promise<RemoteResult<WorktreeChecksResult>>
  seal(q: WorktreeSealRequest): Promise<RemoteResult<WorktreeSealResult>>
  followSeal(q: WorktreeSealRequest): AsyncIterable<WorktreeSealResult>
  select(q: WorktreeSelectRequest): Promise<RemoteResult<WorktreeSelectResult>>
  selected(q: {
    readonly projectRoot: string
  }): Promise<RemoteResult<{ readonly path?: string }>>
  ensureWorkspace(
    q: WorktreeEnsureWorkspaceRequest,
  ): Promise<RemoteResult<WorktreeEnsureWorkspaceResult>>
  resolve(
    q: WorktreeResolveRequest,
  ): Promise<RemoteResult<WorktreeResolveResult>>
}

/** forgeDirs namespace wire 面（目录事实读面——host 侧锚注册表解析下发） */
type DirsWireFace = {
  facts(projectId: string): Promise<RemoteResult<DirFactRow[]>>
}

/**
 * task-loop 远端面视图（调用方供型）：forgeTasks = 本包自有 Typert namespace（generator
 * 增广）；forgeWorktree（self-anchor 归属解析）/forgeDirs（可选边）= 本包消费族。
 */
export type TaskLoopRemoteFace = {
  readonly forgeTasks?: TasksWireFace
  readonly forgeWorktree?: WorktreeWireFace
  readonly forgeDirs?: DirsWireFace
}

// ── 页内跨 bundle 单例锚 ──
// rpc.ts 的解析缝是模块级状态，页面同时存在两份本模块实例（plugins/project bundle +
// 壳 bundle 经 client-ui/add-project 内联的副本）：壳侧副本从不调用 installForgeRemote-
// Face → resolver 恒缺席反复诚实降级。收口 = 安装面同步发布页内全局锚
// （KEY 契约先例：__dshForgeOpenWorkspace/__dshForgeWorktreeSwitchGate 双注同型），
// 缺本地缝的副本回退读锚——页内单例状态（锚读写机械单源 = lib-ui rpc-core）。

/** 页内锚键（写读双注：写入器 = @dsh-forge/project bundle apply；读取器 = 壳侧同源副本） */
export const FORGE_REMOTE_FACE_ANCHOR_KEY = '__dsh-forge-task-loop-remote-face'

/**
 * 页内 mount 终态锚键（消费面 warn 门控——竞速分类钉）：写入器 = projectClient.apply
 * 的 remote.$mount promise settle（成功/失败/缺席均视为 mount 终态——mount 后面缺席 =
 * 真缺席，诚实 warn）；读取器 = 页内全部 rpc.ts 副本（壳侧同源副本含）。
 * 竞速窗口（键缺席 = contribution mount 未落座）的面缺席/404 属装配时序竞速——降级
 * 静默（typed Error 照抛，仅 console warn 门控）；mount 终态后的面缺席保持诚实 warn。
 */
export const FORGE_REMOTE_MOUNT_SETTLED_ANCHOR_KEY =
  '__dsh-forge-task-loop-remote-mount-settled'

const taskLoopRpcCore = createForgeRpcCore<TaskLoopRemoteFace>({
  faceAnchorKey: FORGE_REMOTE_FACE_ANCHOR_KEY,
  mountSettledAnchorKey: FORGE_REMOTE_MOUNT_SETTLED_ANCHOR_KEY,
  logPrefix: 'dsh-forge project client',
})

/** mount 终态发布（projectClient.apply 的 $mount settle 三分支各调用一次——页内全局单点） */
export function markForgeRemoteMountSettled(): void {
  taskLoopRpcCore.publishForgeRemoteMountSettled()
}

/**
 * 安装官方 Typert remote 解析缝（projectClient.apply 装配期调用一次）：
 * resolver 逐调用现查 ctx.remote 各族面（reflect 防御读取，缺席宿主 = undefined 诚实降级）。
 */
export function installForgeRemoteFace(
  resolver: () => TaskLoopRemoteFace | undefined,
  onDiag?: (line: string) => void,
): void {
  taskLoopRpcCore.installForgeRemoteFace(resolver, onDiag)
}

/**
 * 现查 forge remote face（传输适配消费面）：apply 装配的解析缝 + 页内锚回退
 * （faceSeamOf 同口径）逐调用现查，缺席 = undefined（调用方 typed 降级）。
 */
export function forgeRemoteFaceOf(): TaskLoopRemoteFace | undefined {
  return taskLoopRpcCore.forgeRemoteFaceOf()
}

export interface ForgeRemoteFaceSource {
  readonly remote?: ForgeRemoteFaceHolder | string | null
}

type ForgeRemoteFaceHolder =
  | ForgeTypedRemoteFace
  | {
      readonly namespaces?: ForgeTypedRemoteFace | ForgeRemoteNamespaceMapShape
    }
  | ForgeRemoteNamespaceView

type ForgeRemoteNamespaceMapShape = ReadonlyMap<
  string,
  { readonly service: ForgeNamespaceFaceLike }
>

type ForgeRemoteNamespaceView = {
  [K in keyof TypertRemoteNamespaceMap & ForgeNamespace]?: {
    [M in keyof TypertRemoteNamespaceMap[K] &
      string]?: TypertRemoteNamespaceMap[K][M]
  }
}

/**
 * forge remote face 归一解析（apply 期 inject 子 fiber 解析缝消费——同型 +
 * forgeTasks 解析缝修口）：官方 gateway client 半 rc.2 形态 = ClientRemoteService，
 * namespace 面物化为 remote.namespaces Map（entry {service}）+ remote.<ns> 平铺 cordis
 * 服务。归一取法复用 typedNamespaceFaceOf 三形态回退（Map → namespaces 对象 → 顶层属性）。
 *改型（project 可选族归一先例承袭 + 外族门控解除）：全集族（lib-ui FORGE_REMOTE_
 * NAMESPACES 单源——forgeTasks 自供族含）在场即并入归一面，任一族缺席不再门控其余族
 * （AC②「仅 forgeTasks 在场」可达）；全族缺席 = undefined 诚实降级（task-loop 门控策略
 * 原地保留：缺全部族才缺席）。逐调用现查（AGENTS 1.6——不缓存不 memoize）。
 */
export function forgeFaceOf(
  fiberCtx: ForgeRemoteFaceSource,
): TaskLoopRemoteFace | undefined {
  try {
    const remote = fiberCtx.remote
    if (remote === undefined || remote === null || typeof remote !== 'object')
      return undefined
    const holder = remote as ForgeTypedRemoteFace
    const normalized: { [ns in ForgeNamespace]?: ForgeNamespaceFaceLike } = {}
    for (const ns of FORGE_REMOTE_ALL_NAMESPACES) {
      const nsFace = typedNamespaceFaceOf(holder, ns)
      if (nsFace !== undefined) normalized[ns] = nsFace
    }
    if (Object.keys(normalized).length === 0) return undefined
    return normalized as TaskLoopRemoteFace
  } catch {
    return undefined
  }
}

/** forge:worktree/* 面方法集（worktree-picker/session-badge 消费切片——十法 + followSeal 流，UI 直调） */
export interface ForgeWorktreeRpc {
  list(q: WorktreeListRequest): Promise<WorktreeListResult>
  create(q: WorktreeCreateRequest): Promise<WorktreeCreateResult>
  delete(q: WorktreeDeleteRequest): Promise<WorktreeDeleteResult>
  aheadBehind(q: WorktreeAheadBehindRequest): Promise<WorktreeAheadBehindResult>
  branches(q: WorktreeBranchesRequest): Promise<WorktreeBranchesResult>
  checks(q: WorktreeChecksRequest): Promise<WorktreeChecksResult>
  seal(q: WorktreeSealRequest): Promise<WorktreeSealResult>
  /** 封存态 follow 流（mode:'stream'——baseline + 增量快照帧，AC② 推流化） */
  followSeal(q: WorktreeSealRequest): AsyncIterable<WorktreeSealResult>
  select(q: WorktreeSelectRequest): Promise<WorktreeSelectResult>
  selected(q: {
    readonly projectRoot: string
  }): Promise<{ readonly path?: string }>
  ensureWorkspace(
    q: WorktreeEnsureWorkspaceRequest,
  ): Promise<WorktreeEnsureWorkspaceResult>
  resolve(q: WorktreeResolveRequest): Promise<WorktreeResolveResult>
}

/** forge:dirs/* 面方法集（基本信息区五行目录事实——host 侧锚注册表解析下发，UI 只渲染） */
export interface ForgeDirsRpc {
  facts(projectId: string): Promise<DirFactRow[]>
}

/**
 * forge RPC client（传输 = 官方 Typert remote face，installForgeRemoteFace 注入真身）。
 * 逐族核销收窄：projects/fs/bugs/features 面 = task-loop ui 侧零消费同径移除（消费
 * 方在 project 包侧副本）；本包消费面 = worktree（self-anchor 归属解析）+ dirs（可选边）。
 */
export interface ForgeRpcClient {
  readonly worktree: ForgeWorktreeRpc
  readonly dirs: ForgeDirsRpc
}

export function createForgeRpcClient(): ForgeRpcClient {
  return {
    worktree: {
      list: (q) =>
        taskLoopRpcCore.invokeRemoteExplicit<WorktreeListResult>(
          'forgeWorktree',
          'list',
          [q],
        ),
      create: (q) =>
        taskLoopRpcCore.invokeRemoteExplicit<WorktreeCreateResult>(
          'forgeWorktree',
          'create',
          [q],
        ),
      delete: (q) =>
        taskLoopRpcCore.invokeRemoteExplicit<WorktreeDeleteResult>(
          'forgeWorktree',
          'delete',
          [q],
        ),
      aheadBehind: (q) =>
        taskLoopRpcCore.invokeRemoteExplicit<WorktreeAheadBehindResult>(
          'forgeWorktree',
          'aheadBehind',
          [q],
        ),
      branches: (q) =>
        taskLoopRpcCore.invokeRemoteExplicit<WorktreeBranchesResult>(
          'forgeWorktree',
          'branches',
          [q],
        ),
      checks: (q) =>
        taskLoopRpcCore.invokeRemoteExplicit<WorktreeChecksResult>(
          'forgeWorktree',
          'checks',
          [q],
        ),
      seal: (q) =>
        taskLoopRpcCore.invokeRemoteExplicit<WorktreeSealResult>(
          'forgeWorktree',
          'seal',
          [q],
        ),
      followSeal: (q) =>
        taskLoopRpcCore.streamRemoteExplicit<WorktreeSealResult>(
          'forgeWorktree',
          'followSeal',
          [q],
        ),
      select: (q) =>
        taskLoopRpcCore.invokeRemoteExplicit<WorktreeSelectResult>(
          'forgeWorktree',
          'select',
          [q],
        ),
      selected: (q) =>
        taskLoopRpcCore.invokeRemoteExplicit<{ readonly path?: string }>(
          'forgeWorktree',
          'selected',
          [q],
        ),
      ensureWorkspace: (q) =>
        taskLoopRpcCore.invokeRemoteExplicit<WorktreeEnsureWorkspaceResult>(
          'forgeWorktree',
          'ensureWorkspace',
          [q],
        ),
      resolve: (q) =>
        taskLoopRpcCore.invokeRemoteExplicit<WorktreeResolveResult>(
          'forgeWorktree',
          'resolve',
          [q],
        ),
    },
    dirs: {
      facts: (projectId) =>
        taskLoopRpcCore.invokeRemoteExplicit<DirFactRow[]>(
          'forgeDirs',
          'facts',
          [{ projectId }],
        ),
    },
  }
}

/** RPC client 构造器（缺省 = typert 真身；注入 = 测试面覆写 installForgeRemoteFace） */
export type RpcClientFactory = () => ForgeRpcClient

/** 缺省构造：官方 Typert remote 真身（face 缺席构造期不抛——调用期诚实降级） */
export function preloadRpcClientFactory(): ForgeRpcClient {
  return createForgeRpcClient()
}
