// forge:worktree/* 域服务本体（编排 + resolve 缓存与失效单点）。
// 职责分件（依赖单向）：
//   service（本件）→ git-client（git/外部事实触点 leaf）
//                → bind-events（session/created 留痕前台触发——type-only 回指）
//                → seal（封存判定快照通道——type-only 回指）
//                → healing（list 通道顺带 healing——type-only 回指）
//   send-guard（发送拦截）消费 seal 产出；rpc-service.ts 仅 re-export 兼容面。
//   装配步骤拆分（依赖单向）：service-runtime（运行时装配单点）→
//     service-capability（能力面）/ service-resolve（解析缓存）/ service-read（清单读面 +
//     分支解析 + 会话头）/ service-rows（行维护）/ service-methods（RPC 通道方法步骤）/
//     service-cache-invalidate（失效出口）/ service-nogit-cache（负结果缓存叶子）。
// 官方服务一律经 Face 注入，本包零 * import（依赖方向红线）。
// type-only import 整句形态（bug 9083f0f0）：inline `type` 修饰在 verbatimModuleSyntax 下
// 保留 import 语句为空壳——ESM 空 import 仍做模块解析，外部宿主装载即 ERR_MODULE_NOT_FOUND；
// 整句 type import 被 tsc 完全消隐，「零 dsh-forge 依赖」在产物面成立。
import { realpath } from 'node:fs/promises'
import { canonicalizePath } from '@dsh-forge/lib-path'
import type { Session } from '@deepseek-ai/dsh-session'
import type { SessionController } from '@deepseek-ai/dsh-api-session-controller'
import type { SessionPersistence } from '@deepseek-ai/dsh-session-persistence'
import type { Workspace, WorkspaceRegistry } from '@deepseek-ai/dsh-workspace'
import type {
  WorktreeAheadBehindRequest,
  WorktreeAheadBehindResult,
  WorktreeBranchesRequest,
  WorktreeBranchesResult,
  WorktreeChecksRequest,
  WorktreeChecksResult,
  WorktreeCreateRequest,
  WorktreeCreateResult,
  WorktreeDeleteRequest,
  WorktreeDeleteResult,
  WorktreeEnsureWorkspaceRequest,
  WorktreeEnsureWorkspaceResult,
  WorktreeListRequest,
  WorktreeListResult,
  WorktreeResolveEntry,
  WorktreeSealRequest,
  WorktreeSealResult,
  WorktreeSelectRequest,
  WorktreeSelectResult,
  WorktreeResolveRequest,
  WorktreeResolveResult,
} from '@dsh-forge/lib-api/dto/worktree'
import {
  createWorktree,
  defaultBranch as defaultBranchOp,
  listBranches,
  worktreeStatus,
  aheadBehind as aheadBehindOp,
} from './worktree-ops.js'
import type { GitWorktreeExtensionPoints } from './extension-points.js'
import type { DiagLevel } from './diag-fallback.js'
import { createBindEvents, type BindEvents } from './bind-events.js'
import type { WorktreeListWatchDeps } from './git-read-cache.js'
import { createSealChannel, type SealChannel } from './seal.js'
import { createHealing, type Healing } from './healing.js'
import { createWorktreeMethods } from './service-methods.js'
import { createWorktreeRuntime } from './service-runtime.js'

/** worktree 存放目录段（Port 投影/兜底扩展点/host 常驻装配三面单源——禁字面量散落） */
export { WORKTREE_DIR_RELATIVE } from './service-capability.js'

/** 插件域扩展点消费窄面（ctx `gitWorktree` 能力服务形状——缺省退独立模式默认实现） */
export interface GitWorktreeServiceFace {
  getExtensionPoints(): GitWorktreeExtensionPoints
}

/**
 * project↔workspace 关系表写缝（knowledge-worktree-multi-checkout §1.1——关系表成为
 * 归属正源：创建落行 / 回收删行的投影窄面）。host 装配期以 WorkspacesRepo 投影实现注入；
 * 缺席（独立模式 / db 降级装配）= 零行跳过，缺口由启动对账补行自愈。
 */
export interface WorktreeRowsFace {
  /** main 行 ws_path → project_id（未注册项目返回 undefined——零行跳过） */
  projectIdOfMainPath(mainWsPath: string): string | undefined
  /** worktree 成员行插入（UNIQUE(ws_path) 撞键抛错——调用方 fail-soft） */
  insertWorktreeRow(row: {
    readonly projectId: string
    readonly workspaceId: string
    readonly wsPath: string
    readonly boundAt: string
    readonly createdAt: string
  }): void
  /** 按精确 ws_path 删行（与落行同一 canonicalizePath 口径） */
  deleteByWsPath(wsPath: string): void
}

/** 官方 SessionPersistence 消费切片（Pick 投影——留痕反查/头读取；入参以 SessionId() 过桥） */
export type SessionPersistenceFace = Pick<SessionPersistence, 'open'>

/** 官方活会话消费切片（Session Pick 投影——append 进程内直调 + header 只读头） */
export type LiveSessionFace = Pick<Session, 'append' | 'header'>

/** 官方 SessionController 消费切片（Pick 投影——prompt/updateQueue 发送链拦截面） */
export type SessionControllerFace = Pick<
  SessionController,
  'prompt' | 'updateQueue'
>

/** 桥服务方法白名单（run.ts createBridgeProxy 方法全集锚——RPC 边界动态调用） */
export const WORKTREE_RPC_METHODS = [
  'list',
  'create',
  'remove',
  'aheadBehind',
  'branches',
  'checks',
  'seal',
  'select',
  'selected',
  'resolve',
  'ensureWorkspace',
] as const

/** forge:worktree/* RPC 服务面（child 侧本体 / main 侧桥代理同形） */
export interface WorktreeRpcService {
  list(request: WorktreeListRequest): Promise<WorktreeListResult>
  create(request: WorktreeCreateRequest): Promise<WorktreeCreateResult>
  remove(request: WorktreeDeleteRequest): Promise<WorktreeDeleteResult>
  aheadBehind(
    request: WorktreeAheadBehindRequest,
  ): Promise<WorktreeAheadBehindResult>
  branches(request: WorktreeBranchesRequest): Promise<WorktreeBranchesResult>
  checks(request: WorktreeChecksRequest): Promise<WorktreeChecksResult>
  seal(request: WorktreeSealRequest): Promise<WorktreeSealResult>
  select(request: WorktreeSelectRequest): Promise<WorktreeSelectResult>
  selected(request: {
    readonly projectRoot: string
  }): Promise<{ readonly path?: string }>
  resolve(request: WorktreeResolveRequest): Promise<WorktreeResolveResult>
  ensureWorkspace(
    request: WorktreeEnsureWorkspaceRequest,
  ): Promise<WorktreeEnsureWorkspaceResult>
}

/**
 * 发送拦截专供 seal 入口面——同一判定链，在场清单绕过清单缓存实时现查；followSeal 路径的
 * seal 走缓存行为不变。非 RPC 面——不进 WORKTREE_RPC_METHODS 白名单，仅宿主侧发送拦截装配消费。
 */
export interface WorktreeRpcServiceWithSendGuardSeal
  extends WorktreeRpcService {
  sealForSendGuard(request: WorktreeSealRequest): Promise<WorktreeSealResult>
}

/** 官方 Workspace 消费切片（Pick 投影——id/sessionIds/attachSession/setTitle 消费面） */
export type WorkspaceEntityFace = Pick<
  Workspace,
  'id' | 'sessionIds' | 'attachSession' | 'setTitle'
>

/**
 * 官方 workspaceRegistry 消费切片（WorkspaceRegistry Pick 投影——create find-or-create
 * realpath 归一同路径复用不改 title + resolveByPath 只读解析；缺席 = 旧替身/降级面）。
 */
export type WorkspaceRegistryFace = Pick<
  WorkspaceRegistry,
  'create' | 'resolveByPath'
>

export { invalidateResolveCaches } from './service-cache-invalidate.js'

/** 域内协作面（依赖缝）：seal / healing / bind-events 经本接口单向消费 service 能力 */
export interface WorktreeServiceContext {
  /** 项目能力缓存解析（命中缓存否则走 extension points 链） */
  cachedResolve(
    path: string,
  ): Promise<{ projectRoot: string; projectName?: string } | null>
  /** worktree 分支解析（清单 + symbolic-ref 兜底单点） */
  resolveBranch(worktreePath: string, branch?: string): Promise<string>
  /** 在场清单现查（seal 判定与发送拦截回调内实时调用） */
  listPresent(projectRoot: string): Promise<readonly string[]>
  /** 在场清单绕缓存现查（发送拦截调用即传 presenceFresh 的 fresh 读面；缺省 = 恒直读 worktree-ops.listWorktrees） */
  listPresentFresh(projectRoot: string): Promise<readonly string[]>
  /** aheadBehind 缓存有效期毫秒（插件装载配置下发——seal 通道与 RPC 通道同源取用；缺省 60 秒） */
  readonly aheadBehindTtlMs?: number | undefined
  /** 会话 header 消费切片（cwd + parentSession 单读双取，逐会话记忆） */
  headerOf(sessionId: string): Promise<{ cwd?: string; parentSession?: string }>
  /** workspaceRegistry 惰性解析（healing 域消费——硬声明依赖，激活时必在场） */
  resolveWorkspaceRegistry(): WorkspaceRegistryFace
  /** 诊断兜底出口（warn 级 fail-soft 降级告警——lib-diag 单出口） */
  warn(message: string): void
  readonly deps: WorktreeServiceDeps
}

export interface WorktreeServiceDeps {
  readonly gitWorktree?:
    | (() => GitWorktreeServiceFace | undefined)
    | GitWorktreeServiceFace
    | undefined
  readonly sessionPersistence?: SessionPersistenceFace | undefined
  readonly workspaceRegistry:
    | (() => WorkspaceRegistryFace)
    | WorkspaceRegistryFace
  readonly listPresent?:
    | ((projectRoot: string) => Promise<readonly string[]>)
    | undefined
  readonly listWorktreeEntries?:
    | ((
        projectRoot: string,
      ) => Promise<readonly { path: string; branch: string | null }[]>)
    | undefined
  readonly listWorktreeRows?:
    | ((projectRoot: string) => Promise<
        readonly {
          path: string
          branch: string | null
          detached: boolean
          bare: boolean
        }[]
      >)
    | undefined
  readonly symbolicRefOf?:
    | ((worktreePath: string) => Promise<string | null>)
    | undefined
  readonly ensureDirAcl?: ((path: string) => Promise<void>) | undefined
  readonly createWorktreeOp?: typeof createWorktree | undefined
  /** git 读面注入缝（失败路径测试锚——生产缺省直用 worktree-ops 同名实现） */
  readonly listBranchesOp?: typeof listBranches | undefined
  readonly defaultBranchOp?: typeof defaultBranchOp | undefined
  readonly worktreeStatusOp?: typeof worktreeStatus | undefined
  readonly aheadBehindOp?: typeof aheadBehindOp | undefined
  /** aheadBehind 缓存有效期毫秒（插件装载配置下发；缺省 60 秒） */
  readonly aheadBehindTtlMs?: number | undefined
  /** 清单缓存文件监听装配缝（透传 ensureWorktreeListWatcher——测试注入假 watch / resolveCommonDir /
   *  pathExists；缺省 = 生产 node:fs watch 实现） */
  readonly listWatchDeps?: WorktreeListWatchDeps | undefined
  /** 显式关闭清单缓存文件监听挂接（判定前提为「缓存语义不含监听失效」的用例关闭面） */
  readonly listWatch?: false | undefined
  readonly onWorktreeSetChanged?:
    | ((worktreePath?: string) => Promise<void> | void)
    | undefined
  readonly warn?: (message: string, level?: DiagLevel) => void
  /** 缓存失效/监听退回 info 级发射面（bug 5a9568c8——生产装配下发；缺席 = 经 warn 缝带级别） */
  readonly infoDiag?: ((message: string) => void) | undefined
  readonly createDiag?: (message: string) => void
  readonly bindDiag?: (message: string) => void
  readonly bindWarnDiag?: (message: string) => void
  readonly debugDiag?: (message: string) => void
  readonly bindDriftDiag?: (message: string) => void
  readonly onSessionCreated?:
    | ((handler: (sessionId: string) => void) => (() => void) | undefined)
    | undefined
  readonly liveSessions?:
    | (() => { get(id: string): LiveSessionFace | undefined } | undefined)
    | undefined
  readonly pathPresent?: ((path: string) => boolean) | undefined
  /** 关系表写缝（knowledge-worktree-multi-checkout §1.1——创建落行/回收删行；缺席 = 零行降级） */
  readonly worktreeRows?: WorktreeRowsFace | undefined
}

/**
 * child 侧服务本体装配（透传插件域 ops + 官方 sessionController/sessionPersistence 两缝）。
 * extensionPoints 缺席（gitWorktree 服务未 provide / git 未装）→ fail-soft 独立模式面：
 * list 恒零清单、resolveProject 恒 null——seal 恒未封存（能力位 false 全 UI 零注入）。
 * 装配步骤归 service-runtime/service-methods 私有件（依赖单向，deps 显式传参）。
 */
export function createWorktreeRpcService(
  deps: WorktreeServiceDeps,
): WorktreeRpcServiceWithSendGuardSeal {
  const runtime = createWorktreeRuntime(deps)
  const ctx: WorktreeServiceContext = {
    cachedResolve: (path) => runtime.cachedResolve(path),
    resolveBranch: (worktreePath, branch) =>
      runtime.resolveBranch(worktreePath, branch),
    listPresent: (projectRoot) => runtime.readFaces.listPresent(projectRoot),
    listPresentFresh: (projectRoot) =>
      runtime.readFaces.listPresentFresh(projectRoot),
    headerOf: (sessionId) => runtime.headerOf(sessionId),
    resolveWorkspaceRegistry: () => runtime.resolveWorkspaceRegistry(),
    aheadBehindTtlMs: deps.aheadBehindTtlMs,
    warn: (message) => runtime.warn(message),
    deps,
  }

  // 子域装配（编排单向依赖；seal/healing/bind-events 只经 WorktreeServiceContext 回指）
  const bind: BindEvents = createBindEvents(ctx)
  // 单 seal 通道（bindBranchMemo/driftMemo 唯一闭包——漂移边沿全 seal 调用只发一次）；
  // 在场性读取策略按调用声明：sealForSendGuard = 同一通道的 presenceFresh 调用形态。
  const sealStateOf: SealChannel = createSealChannel(ctx, bind)
  const sealForSendGuard: SealChannel = (request) =>
    sealStateOf(request, { presenceFresh: true })
  const healing: Healing = createHealing(ctx)

  // ── 关系表写缝（knowledge-worktree-multi-checkout §1.1：关系表成为归属正源）──
  // 创建成功后落 worktree 成员行：ws_path = worktree 根目录，与 mainPathOf 入参同一
  // canonicalizePath 口径（findByWsPath 精确串匹配）；落行失败 fail-soft 不阻断创建
  // （warn 留痕不静默），缺口由启动对账补行自愈。关系库缺席 / 项目未注册 = 零行降级。
  // （projectId 概念词承载面——boundaries 机检 ④ 白名单本件。）
  const recordWorktreeRow = (
    projectRoot: string,
    worktreePath: string,
    workspaceId: string | undefined,
  ): void => {
    const rows = deps.worktreeRows
    if (rows === undefined) return
    try {
      const projectId = rows.projectIdOfMainPath(canonicalizePath(projectRoot))
      if (projectId === undefined) return // 项目未注册——零行（注册/对账径自愈）
      const now = new Date().toISOString()
      rows.insertWorktreeRow({
        projectId,
        workspaceId: workspaceId ?? '',
        wsPath: canonicalizePath(worktreePath),
        boundAt: now,
        createdAt: now,
      })
    } catch (cause) {
      runtime.warn(
        `[git-worktree] worktree 关系行落行失败（fail-soft 不阻断创建，缺口由启动对账补行自愈）：${worktreePath}：${String(cause)}`,
      )
    }
  }
  // 回收删行：目录已删才删行；目录残留的行保留（该 worktree 的会话仍归主检出，
  // 残留收敛归启动对账）。删行失败 fail-soft 留痕，行由对账径收敛。
  const clearWorktreeRow = (worktreePath: string): void => {
    const rows = deps.worktreeRows
    if (rows === undefined) return
    try {
      if (runtime.readFaces.presentOf(worktreePath)) return // 目录残留——行保留
      rows.deleteByWsPath(canonicalizePath(worktreePath))
    } catch (cause) {
      runtime.warn(
        `[git-worktree] worktree 关系行删行失败（fail-soft，行由启动对账收敛）：${worktreePath}：${String(cause)}`,
      )
    }
  }
  // 批量归属解析（身份归并单点——hero 编排/必绑拦截同一 resolveProject 基础设施；
  // web 归属消费面加载时一次梳理，客户端零仲裁副本）。逐路径独立解析，未解析
  // （非 git/未注册/失败）不进结果；路径经 cachedResolve 会话期缓存。
  const resolve = async (
    request: WorktreeResolveRequest,
  ): Promise<WorktreeResolveResult> => {
    const resolved: WorktreeResolveEntry[] = []
    for (const rawPath of request.paths) {
      const path = await realpath(rawPath).catch(() => rawPath)
      const resolution = await runtime.cachedResolve(path).catch(() => null)
      if (resolution === null) continue
      resolved.push({
        path: rawPath,
        projectId: (resolution as { projectId?: string }).projectId ?? '',
        projectRoot: resolution.projectRoot,
        projectName: (resolution as { projectName?: string }).projectName ?? '',
      })
    }
    return { resolved }
  }

  return {
    ...createWorktreeMethods(runtime, healing, {
      recordWorktreeRow,
      clearWorktreeRow,
    }),
    resolve,
    seal: sealStateOf,
    sealForSendGuard,
  }
}
