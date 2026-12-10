// forge:worktree/* 域服务本体（编排 + resolve 缓存与失效单点）。
// 职责分件（依赖单向）：
//   service（本件）→ git-client（git/外部事实触点 leaf）
//                → bind-events（session/created 留痕前台触发——type-only 回指）
//                → seal（封存判定快照通道——type-only 回指）
//                → healing（list 通道顺带 healing——type-only 回指）
//   send-guard（发送拦截）消费 seal 产出；rpc-service.ts 仅 re-export 兼容面。
// 官方服务一律经 Face 注入，本包零 * import（依赖方向红线）。
// type-only import 整句形态（bug 9083f0f0）：inline `type` 修饰在 verbatimModuleSyntax 下
// 保留 import 语句为空壳——ESM 空 import 仍做模块解析，外部宿主装载即 ERR_MODULE_NOT_FOUND；
// 整句 type import 被 tsc 完全消隐，「零 dsh-forge 依赖」在产物面成立。
import { mkdirSync, readdirSync, existsSync } from 'node:fs'
import { realpath } from 'node:fs/promises'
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
  WorktreeEntryDto,
  WorktreeListRequest,
  WorktreeListResult,
  WorktreeSealRequest,
  WorktreeSealResult,
  WorktreeSelectRequest,
  WorktreeSelectResult,
  WorktreeResolveRequest,
  WorktreeResolveEntry,
  WorktreeResolveResult,
} from '@dsh-forge/lib-api/dto/worktree'
import {
  createWorktree,
  defaultBranch as defaultBranchOp,
  deleteWorktree,
  aheadBehind as aheadBehindOp,
  listBranches,
  listWorktrees,
  worktreeStatus,
} from './worktree-ops.js'
import type { GitWorktreeExtensionPoints } from './extension-points.js'
import { consoleDiagFallback, type DiagLevel } from './diag-fallback.js'
import { normalizePathForCompare } from './seal-guard.js'
import type { WorktreeBindAppendTarget } from './session-attach.js'
import {
  defaultEnsureDirAcl,
  defaultPathPresent,
  defaultSymbolicRefOf,
  worktreeNameOf,
} from './git-client.js'
import { createBindEvents, type BindEvents } from './bind-events.js'
import {
  ensureWorktreeListWatcher,
  invalidateWorktreeList,
  readAheadBehind,
  readWorktreeList,
  type WorktreeListDiag,
  type WorktreeListWatchDeps,
} from './git-read-cache.js'
import type { AheadBehind } from './worktree-ops.js'
import { canonicalizePath } from '@dsh-forge/lib-path'

/** worktree 存放目录段（Port 投影/兜底扩展点/host 常驻装配三面单源——禁字面量散落） */
export const WORKTREE_DIR_RELATIVE = '.forge/worktrees'
import { createSealChannel, type SealChannel } from './seal.js'
import { createHealing, type Healing } from './healing.js'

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

/** 官方 SessionPersistence.open 消费切片（结构化窄面——零官方包 import；读侧 = 留痕反查/头读取） */
export interface SessionPersistenceFace {
  open(id: string, access: 'read' | 'write'): Promise<unknown>
}

/** 官方活会话消费切片（binding 留痕 append 面——Session.append 进程内直调的唯一入口；
 *  header = 官方只读头（session/created 触发径的 cwd 读取面）） */
export interface LiveSessionFace extends WorktreeBindAppendTarget {
  readonly header?: { readonly cwd?: string }
}

/** 官方 SessionController 消费切片（prompt/updateQueue = 发送链拦截面） */
export interface SessionControllerFace {
  prompt(request: unknown, signal?: AbortSignal): Promise<unknown>
  updateQueue?(request: unknown): Promise<unknown>
}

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

/** 官方 workspaceRegistry 消费窄面（结构化本地声明——@deepseek-ai/dsh-workspace Workspace/Registry 同形） */
export interface WorkspaceEntityFace {
  /** 官方 Workspace.id（durable）——WorktreeEntryDto.workspaceId 携带源（chip 双发） */
  readonly id: string
  /** 官方 workspace record 挂账集（durable）——attachedSessionsOf 计数单源（推导制读面） */
  readonly sessionIds: readonly string[]
  attachSession(sessionId: string): Promise<void>
  /** 官方 Workspace.setTitle（durable 改名）——存量树工作区 title 回写缝；替身可缺席 */
  setTitle?(title: string): Promise<void>
}

export interface WorkspaceRegistryFace {
  /** find-or-create：realpath 归一比对，同规范路径已存在即复用不改 title（官方 registry 面） */
  create(path: string, title?: string): Promise<WorkspaceEntityFace>
  /** 按规范路径只读解析（项目命名继承源 + 存量 title 对齐读面）；缺席 = 旧替身/降级面 */
  resolveByPath?(path: string): Promise<
    | {
        readonly id: string
        readonly title: string
        readonly sessionIds: readonly string[]
        setTitle?(title: string): Promise<void>
      }
    | undefined
  >
}

const noGit: WorktreeListResult = { isGit: false, entries: [] }

/** list isGit:false 负结果按 projectRoot 会话期缓存——非 git 项目 hero 挂载/弹窗关闭不再
 *  每次白跑 git 子进程。只缓存负结果：isGit:true 面保持实时（清单必须新鲜）。 */
const noGitCache = new Map<string, WorktreeListResult>()

/**
 * 解析缓存失效缝：归属事实变更事件（registerProject/建删树）触发——两级解析缓存
 * （noGitCache 负结果 + 各服务实例 projectCache 解析记忆）清除，下次消费现跑。
 * projectRoot 缺席 = 全清（保守——重填成本低，一次性 git 探测）。
 * 实例级 projectCache 经注册器缝到达（各 createWorktreeRpcService 实例登记自己的清除
 * 闭包——闭包内 Map 模块级不可达；实例随宿主进程生灭，注册器不摘除=零泄漏面）。
 * diag 可选透传（service 装配期传入分级诊断缝——清单缓存失效的 info 留痕经同一缝发射，
 * 缺席退 git-read-cache 缺省兜底出口）。
 */
const resolveCacheInvalidators = new Set<(projectRoot?: string) => void>()

export function invalidateResolveCaches(
  projectRoot?: string,
  diag?: WorktreeListDiag,
): void {
  if (projectRoot === undefined) noGitCache.clear()
  else noGitCache.delete(normalizePathForCompare(projectRoot))
  invalidateWorktreeList(projectRoot, { diag }) // 清单缓存同链失效（建删树/提交检出共用唯一失效出口）
  for (const invalidate of resolveCacheInvalidators) invalidate(projectRoot)
}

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
 */
export function createWorktreeRpcService(
  deps: WorktreeServiceDeps,
): WorktreeRpcServiceWithSendGuardSeal {
  // 兜底按级分流（diag-face-consolidation 统一口径）：本面 emit 恒 warn 级（fail-soft 降级
  // 告警），缺省走 consoleDiagFallback 单出口。
  const warn = deps.warn ?? consoleDiagFallback
  // git 读面实现解析（注入缝缺席 = worktree-ops 生产实现——失败路径测试锚）
  const listBranchesImpl = deps.listBranchesOp ?? listBranches
  const defaultBranchImpl = deps.defaultBranchOp ?? defaultBranchOp
  const worktreeStatusImpl = deps.worktreeStatusOp ?? worktreeStatus
  const aheadBehindOpImpl = deps.aheadBehindOp ?? aheadBehindOp
  // 清单缓存诊断缝（分级最小面）：命中 debug（debugDiag 缺席 = no-op 零发射，不落 console）、
  // 失效与监听退回 info（infoDiag 发射面优先，缺席 = warn 缝带级别——bug 5a9568c8）。
  const cacheDiag: WorktreeListDiag = {
    debug: (line) => deps.debugDiag?.(line),
    info: (line) =>
      deps.infoDiag !== undefined ? deps.infoDiag(line) : warn(line, 'info'),
  }
  // 绑定表失效锚薄封装（恒不抛——刷新失败 = 表停在旧快照，下次 boot/注册自愈）。
  const notifyWorktreeSetChanged = async (
    worktreePath?: string,
  ): Promise<void> => {
    if (deps.onWorktreeSetChanged === undefined) return
    try {
      await deps.onWorktreeSetChanged(worktreePath)
    } catch (cause) {
      warn(
        `[git-worktree] 绑定表刷新锚失败（fail-soft——表停旧快照，下次 boot/注册自愈）：${String(cause)}`,
      )
    }
  }
  // 失效出口薄封装（模块级 invalidateResolveCaches 拿不到 deps——service 侧带上分级诊断缝）
  const invalidateCaches = (projectRoot?: string): void =>
    invalidateResolveCaches(projectRoot, cacheDiag)
  // ── 清单读面收归单点 readList ──
  // fresh = true 时恒直读 worktree-ops.listWorktrees（发送拦截在场性现查——不经清单缓存、
  // 不经替身缝，删树后发送必拒无时间窗口）；替身缝（listWorktreeRows）只作用于缓存路径
  // （替身计数不被缓存绕过）。缺省走生产清单缓存 readWorktreeList（缺省执行器
  // worktree-ops.listWorktrees——git-anchor runGit 已带 windowsHide）。失败不落缓存（下次
  // 读取重跑），失败语义与直读一致。
  // 首次对某项目根走缓存读取时挂文件监听（模块内同根去重；外部提交/检出经监听失效缓存）。
  const readList = (
    projectRoot: string,
    options: { fresh?: boolean } = {},
  ): Promise<
    readonly {
      path: string
      branch: string | null
      detached: boolean
      bare: boolean
    }[]
  > => {
    if (options.fresh === true) return listWorktrees(projectRoot)
    if (deps.listWorktreeRows !== undefined)
      return deps.listWorktreeRows(projectRoot)
    if (deps.listWatch !== false)
      ensureWorktreeListWatcher(projectRoot, {
        diag: cacheDiag,
        ...deps.listWatchDeps,
      })
    return readWorktreeList(projectRoot, { diag: cacheDiag })
  }
  const listRows = (projectRoot: string) => readList(projectRoot)
  // aheadBehind 读面经缓存：替身在场直走替身（替身计数不被缓存绕过——listRows 同缝）；缺省 =
  // 生产领先落后缓存 readAheadBehind（有效期经插件装载配置下发，缺省 60 秒）。失败不落缓存
  // （下次读取重新探测），失败语义与直读一致；无上游空结果进缓存。aheadBehind 通道已有的
  // degraded 标志保持不变（失败照常折 null+warn）。
  const aheadBehindRows = (
    projectRoot: string,
    worktreePath: string,
    branch: string,
  ): Promise<AheadBehind | null> =>
    deps.aheadBehindOp !== undefined
      ? aheadBehindOpImpl(worktreePath, branch)
      : readAheadBehind(projectRoot, worktreePath, branch, {
          ttlMs: deps.aheadBehindTtlMs,
          diag: cacheDiag,
        })
  // 在场清单读面：走 readList 同一读面（替身缝在场经替身；缺省 listPresent 经清单缓存，
  // listPresentFresh 恒直读——发送拦截「绕缓存」不依赖宿主注入，策略随每次 seal 调用声明）。
  const toPaths = (entries: readonly { path: string }[]): readonly string[] =>
    entries.map((entry) => entry.path)
  const listPresent: (projectRoot: string) => Promise<readonly string[]> =
    deps.listPresent ?? ((projectRoot) => readList(projectRoot).then(toPaths))
  const listPresentFresh: (
    projectRoot: string,
  ) => Promise<readonly string[]> = (projectRoot) =>
    readList(projectRoot, { fresh: true }).then(toPaths)
  // 重路由目标 / list present 共源活性探测（bug 4a30b193 缝——缺省 = existsSync 盘上事实）
  const presentOf = deps.pathPresent ?? defaultPathPresent
  const resolveGitWorktree = (): GitWorktreeServiceFace | undefined =>
    typeof deps.gitWorktree === 'function'
      ? deps.gitWorktree()
      : deps.gitWorktree
  // bug 779422b0：能力缺席退路此前零日志静默（ext() 硬编码 resolveProject 恒 null）——
  // desktop 单装态 chip 全零注入无法归因。此处 fail-loud 留痕一次（warn 级，去重不刷屏）。
  let capabilityAbsentWarned = false
  const ext = (): GitWorktreeExtensionPoints => {
    const capability = resolveGitWorktree()
    if (capability === undefined) {
      if (!capabilityAbsentWarned) {
        capabilityAbsentWarned = true
        warn(
          '[git-worktree] gitWorktree 能力服务未解析（插件未装载/git 在场探测未收口/provide 缺席）——worktree RPC 恒独立模式（resolveProject 恒 null，chip 零注入）',
        )
      }
      return {
        resolveProject: async () => null,
        getWorktreeDir: (root) => `${root}/${WORKTREE_DIR_RELATIVE}`,
      }
    }
    return capability.getExtensionPoints()
  }
  const resolveWorkspaceRegistry = (): WorkspaceRegistryFace =>
    typeof deps.workspaceRegistry === 'function'
      ? deps.workspaceRegistry()
      : deps.workspaceRegistry

  // ── 项目能力缓存（resolveProject 结果按 projectRoot 会话期记忆化）──
  // 只在 gitWorktree 能力服务在场时缓存（默认独立模式扩展点恒 null——缓存会把「能力未到」
  // 冻结成永久非 git）。判非 git 直接短路 = 零会话日志读、零 git 子进程。
  // null 结果缓存（性能钉：非 git 会话每消息零固定税）；陈旧由失效缝清
  // （invalidateResolveCaches——归属事实变更事件触发），不做读时驱逐（读时驱逐与非 git
  // 零固定税互斥——非 git 会话每消息重探测即固定税）。
  const projectCache = new Map<
    string,
    Promise<{ projectRoot: string; projectName?: string } | null>
  >()
  const cachedResolve = (
    path: string,
  ): Promise<{ projectRoot: string; projectName?: string } | null> => {
    const key = normalizePathForCompare(path)
    const cached = projectCache.get(key)
    if (cached !== undefined) return cached
    const pending = ext()
      .resolveProject(path)
      .catch((cause: unknown) => {
        // 补点：解析失败按非 git 降级 = 假非 git 判定——留痕不静默
        warn(
          `[git-worktree] worktree-resolve-degraded：resolveProject 探测失败（fail-soft 按非 git 降级）：${path}：${String(cause)}`,
        )
        return null
      }) as Promise<{ projectRoot: string; projectName?: string } | null>
    if (resolveGitWorktree() !== undefined) projectCache.set(key, pending)
    return pending
  }
  // 失效缝注册（invalidateResolveCaches 模块级出口——本实例 projectCache 闭包内不可达）
  resolveCacheInvalidators.add((projectRoot) => {
    if (projectRoot === undefined) {
      projectCache.clear()
      return
    }
    projectCache.delete(normalizePathForCompare(projectRoot))
  })

  // 会话 header 消费切片记忆（cwd + parentSession 单读双取——零事件读；逐会话一次，其后零开销）
  const headerMemo = new Map<string, { cwd?: string; parentSession?: string }>()
  const headerOf = async (
    sessionId: string,
  ): Promise<{ cwd?: string; parentSession?: string }> => {
    const memo = headerMemo.get(sessionId)
    if (memo !== undefined) return memo
    let header: { cwd?: string; parentSession?: string } = {}
    try {
      const handle = (await deps.sessionPersistence?.open(
        sessionId,
        'read',
      )) as
        | {
            header?: { cwd?: string; parentSession?: string }
            close?: () => Promise<void>
          }
        | undefined
      const cwd = handle?.header?.cwd
      const parentSession = handle?.header?.parentSession
      header = {
        ...(typeof cwd === 'string' ? { cwd } : {}),
        ...(typeof parentSession === 'string' && parentSession !== ''
          ? { parentSession }
          : {}),
      }
      await handle?.close?.()
    } catch (cause) {
      // 补点（diag-milestone-coverage）：头切片读失败 = cwd/parentSession 零注入——留痕前台
      // 触发与 seal 判定对该会话降级，非零影响 → warn 不静默（缓存空切片，单会话单条）。
      warn(
        `[git-worktree] 会话头切片读取失败（cwd/parentSession 零注入，绑定面降级）：sessionId=${sessionId}：${String(cause)}`,
      )
      header = {}
    }
    headerMemo.set(sessionId, header)
    return header
  }

  const ctx: WorktreeServiceContext = {
    cachedResolve,
    resolveBranch: (worktreePath, branch) =>
      resolveBranch(worktreePath, branch),
    listPresent,
    listPresentFresh,
    headerOf,
    resolveWorkspaceRegistry,
    aheadBehindTtlMs: deps.aheadBehindTtlMs,
    warn,
    deps,
  }

  // hero 选中树记忆（select 通道推送——chip 选中显示恢复单源；键 = 归一 projectRoot）
  const lastSelection = new Map<string, string>()

  const entryToDto = (
    entry: {
      path: string
      branch: string | null
      detached: boolean
      bare: boolean
    },
    projectRoot: string,
  ): WorktreeEntryDto => ({
    path: entry.path,
    branch: entry.branch,
    worktreeName: worktreeNameOf(entry.path),
    isMain:
      normalizePathForCompare(entry.path) ===
      normalizePathForCompare(projectRoot),
    present: true,
    detached: entry.detached,
    bare: entry.bare,
  })

  /**
   * worktree 分支解析（attach/sessionCreate 共源——分支缺省自查 worktree list）。
   * unborn HEAD 仓库（git init 后零提交——temp fixture 形态）的 porcelain 无 branch 行
   * → 清单解析 null → 落空显式拒。兜底 = symbolic-ref 取 unborn 分支名（main 等——
   * HEAD 指向存在的分支 ref，unborn 也有合法分支名）。
   */
  const resolveBranch = async (
    worktreePath: string,
    branch?: string,
  ): Promise<string> => {
    if (branch !== undefined && branch !== '') return branch
    // 性能收口：走缓存（consult/换绑/上一次预铸已解析过同路径 → 零 git 探测重跑）
    const resolution = await cachedResolve(worktreePath).catch(() => null)
    const root = resolution?.projectRoot ?? worktreePath
    // 清单读面经 readList 单点：替身缝在场直走替身，缺省走清单缓存
    const entries = await (
      deps.listWorktreeEntries !== undefined
        ? deps.listWorktreeEntries(root)
        : readList(root)
    ).catch(() => [])
    const listed = entries.find(
      (row) =>
        normalizePathForCompare(row.path) ===
        normalizePathForCompare(worktreePath),
    )?.branch
    if (listed !== undefined && listed !== null && listed !== '') return listed
    // unborn HEAD 兜底：symbolic-ref 取 HEAD 指向的分支短名（null/探测失败一律归 '' 落空显式拒）
    const probe =
      deps.symbolicRefOf ??
      ((p: string) => defaultSymbolicRefOf(p, deps.debugDiag))
    return (await probe(worktreePath).catch(() => '')) ?? ''
  }

  // 子域装配（编排单向依赖；seal/healing/bind-events 只经 WorktreeServiceContext 回指）
  const bind: BindEvents = createBindEvents(ctx)
  // 单 seal 通道（bindBranchMemo/driftMemo 唯一闭包——漂移边沿全 seal 调用只发一次）；
  // 在场性读取策略按调用声明：sealForSendGuard = 同一通道的 presenceFresh 调用形态。
  const sealStateOf: SealChannel = createSealChannel(ctx, bind)
  const sealForSendGuard: SealChannel = (request) =>
    sealStateOf(request, { presenceFresh: true })
  const healing: Healing = createHealing(ctx)

  // 树目录预铸——先建空目录并在此刻补可继承 ACE（空目录上 grant 毫秒级），git worktree add
  // 检出的每个文件出生即继承；非空/已存在路径不授权（createWorktree 按 path-exists 拒）。
  const precastDirAcl = async (path: string): Promise<void> => {
    try {
      if (!existsSync(path)) mkdirSync(path, { recursive: true })
      if (readdirSync(path).length === 0) {
        await (
          deps.ensureDirAcl ??
          ((p: string) => defaultEnsureDirAcl(p, undefined, deps.debugDiag))
        )(path).catch((cause: unknown) => {
          warn(
            `[git-worktree] 预铸目录 ACL 补权失败（fail-soft——沙箱拒绝时走 diagnose 技能）：${String(cause)}`,
          )
        })
      }
    } catch (cause) {
      warn(
        `[git-worktree] 预铸目录创建失败（fail-soft——git 自建目录路径不受影响）：${String(cause)}`,
      )
    }
  }

  // 官方 workspace 前移创建——幂等 find-or-create（realpath 归一，title 仅新建时生效）。
  // 失败 fail-soft 不回滚 git 树（官方 create 幂等，下次 list / find-or-create 自愈补齐）。
  const ensureWorkspaceId = async (
    path: string,
  ): Promise<string | undefined> => {
    const wsRegistry = resolveWorkspaceRegistry()
    try {
      return (await wsRegistry.create(path, worktreeNameOf(path))).id
    } catch (cause) {
      const message = `[git-worktree] 官方 workspace 前移创建失败（fail-soft——不回滚 git 树，下次 find-or-create 自愈）：${path}：${String(cause)}`
      warn(message)
      deps.createDiag?.(message)
      return undefined
    }
  }

  // ── 关系表写缝（knowledge-worktree-multi-checkout §1.1：关系表成为归属正源）──
  // 创建成功后落 worktree 成员行：ws_path = worktree 根目录，与 mainPathOf 入参同一
  // canonicalizePath 口径（findByWsPath 精确串匹配）；落行失败 fail-soft 不阻断创建
  // （warn 留痕不静默），缺口由启动对账补行自愈。关系库缺席 / 项目未注册 = 零行降级。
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
      warn(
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
      if (presentOf(worktreePath)) return // 目录残留——行保留
      rows.deleteByWsPath(canonicalizePath(worktreePath))
    } catch (cause) {
      warn(
        `[git-worktree] worktree 关系行删行失败（fail-soft，行由启动对账收敛）：${worktreePath}：${String(cause)}`,
      )
    }
  }

  const service: WorktreeRpcServiceWithSendGuardSeal = {
    async list(request) {
      const cacheKey = normalizePathForCompare(request.projectRoot)
      const cached = noGitCache.get(cacheKey)
      if (cached !== undefined) return cached
      const resolution = await cachedResolve(request.projectRoot)
      if (resolution === null) {
        // 只在 gitWorktree 能力服务在场时缓存负结果（cachedResolve 同判据）：单装装配态
        // 能力经异步探测 provide——探测窗口内的非 git 判定缓存会把「能力未到」冻结成
        // 永久非 git。
        if (resolveGitWorktree() !== undefined) noGitCache.set(cacheKey, noGit)
        return noGit
      }
      const [entries, dir] = await Promise.all([
        listRows(resolution.projectRoot),
        Promise.resolve(ext().getWorktreeDir(resolution.projectRoot)),
      ])
      // present 兑现盘上事实（bug 4a30b193 UI 面）：git 清单在 prune 前保留已删树陈旧行
      // ——UI 陈旧选中自愈判定源 = existsSync 盘上实存（与重路由活性同源 presentOf）
      const dtos = entries.map((entry) => ({
        ...entryToDto(entry, resolution.projectRoot),
        present: presentOf(entry.path),
      }))
      // workspaceId 随行——present 行 resolveByPath 只读解析
      const workspaceIds = await Promise.all(
        dtos.map((dto) =>
          dto.present
            ? healing.resolveWorkspaceId(dto.path)
            : Promise.resolve(undefined),
        ),
      )
      const entriesWithIds = dtos.map((dto, i) => ({
        ...dto,
        workspaceId: workspaceIds[i],
      }))
      healing.healWorkspaceTitles(resolution, entriesWithIds)
      return {
        isGit: true,
        worktreeDir: dir,
        entries: entriesWithIds,
      }
    },

    /**
     * 点选懒物化：无 workspace 记录的树（git 手建/流程 A 前老树——list resolveByPath
     * 只读解析不物化）点选时点幂等 find-or-create 官方 workspace 记录，客户端拿 id 走
     * 官方 openWorkspace 显式传参。盘上缺席 = 不物化（防幽灵记录）；registry 失败
     * = workspaceId undefined fail-soft（点选链退显示态不阻断）。
     */
    async ensureWorkspace(
      request: WorktreeEnsureWorkspaceRequest,
    ): Promise<WorktreeEnsureWorkspaceResult> {
      const wsRegistry = resolveWorkspaceRegistry()
      if (!existsSync(request.path)) return { workspaceId: undefined }
      try {
        const workspace = await wsRegistry.create(
          request.path,
          worktreeNameOf(request.path),
        )
        return { workspaceId: workspace.id }
      } catch (cause) {
        const message = `[git-worktree] workspace 懒物化失败（fail-soft——点选退显示态）：${request.path}：${String(cause)}`
        warn(message)
        deps.createDiag?.(message)
        return { workspaceId: undefined }
      }
    },

    async create(request) {
      await precastDirAcl(request.path)
      const entry = await (deps.createWorktreeOp ?? createWorktree)(
        request.projectRoot,
        {
          branch: request.branch,
          path: request.path,
          base: request.base,
        },
      )
      const workspaceId = await ensureWorkspaceId(request.path)
      recordWorktreeRow(request.projectRoot, entry.path, workspaceId)
      await notifyWorktreeSetChanged(request.path) // 绑定表失效锚：新树路径即需路由行
      invalidateCaches(request.projectRoot) // 建树即失效（唯一失效出口——清单缓存同链）
      return {
        entry: { ...entryToDto(entry, request.projectRoot), workspaceId },
      }
    },

    async remove(request) {
      const result = await deleteWorktree(
        request.projectRoot,
        request.path,
        async () => true,
      )
      clearWorktreeRow(request.path)
      await notifyWorktreeSetChanged(request.path) // 绑定表失效锚：被删路径旧行随全量重写即时消失
      invalidateCaches(request.projectRoot) // 删树即失效（唯一失效出口——清单缓存同链）
      return { removed: result.removed }
    },

    async aheadBehind(request) {
      const entries = await listRows(request.projectRoot)
      const entry = entries.find(
        (row) =>
          normalizePathForCompare(row.path) ===
          normalizePathForCompare(request.path),
      )
      if (entry === undefined || entry.branch === null) return { counts: null }
      // cwd 纪律（审计口径）：ahead/behind = 树级操作——cwd = 目标 worktree 路径
      let probeFailed = false
      const counts = await aheadBehindRows(
        request.projectRoot,
        request.path,
        entry.branch,
      ).catch((cause: unknown) => {
        // 补点：探测失败归 null 与无 upstream 同形——warn + degraded 显式化
        probeFailed = true
        warn(
          `[git-worktree] worktree-ahead-behind-degraded：ahead/behind 探测失败（fail-soft 归 null）：${request.path}：${String(cause)}`,
        )
        return null
      })
      return probeFailed ? { counts: null, degraded: true } : { counts }
    },

    async branches(request) {
      let branchesDegraded = false
      let defaultDegraded = false
      const [branches, fallback] = await Promise.all([
        listBranchesImpl(request.projectRoot).catch((cause: unknown) => {
          // 补点：假空集显式化——warn + degraded 标记
          branchesDegraded = true
          warn(
            `[git-worktree] worktree-branches-degraded：分支清单读取失败（fail-soft 归空清单）：${request.projectRoot}：${String(cause)}`,
          )
          return [] as string[]
        }),
        defaultBranchImpl(request.projectRoot).catch((cause: unknown) => {
          // 补点：假 main 显式化——warn + degraded 标记
          defaultDegraded = true
          warn(
            `[git-worktree] worktree-branches-degraded：默认分支解析失败（fail-soft 归 'main'）：${request.projectRoot}：${String(cause)}`,
          )
          return 'main'
        }),
      ])
      return {
        branches,
        defaultBranch: fallback,
        ...(branchesDegraded || defaultDegraded
          ? {
              degraded: {
                ...(branchesDegraded ? { branches: true } : {}),
                ...(defaultDegraded ? { defaultBranch: true } : {}),
              },
            }
          : {}),
      }
    },

    async checks(request) {
      let statusDegraded = false
      let aheadDegraded = false
      const [status, entries, attachedSessions] = await Promise.all([
        worktreeStatusImpl(request.path).catch((cause: unknown) => {
          // 补点：假 0 显式化——warn + degraded 标记
          statusDegraded = true
          warn(
            `[git-worktree] worktree-checks-degraded：status 探测失败（fail-soft 归 dirtyCount 0）：${request.path}：${String(cause)}`,
          )
          return { dirtyCount: 0 }
        }),
        listRows(request.projectRoot).catch((cause: unknown) => {
          aheadDegraded = true
          warn(
            `[git-worktree] worktree-checks-degraded：worktree 清单读取失败（fail-soft 归空集）：${request.projectRoot}：${String(cause)}`,
          )
          return [] as Awaited<ReturnType<typeof listWorktrees>>
        }),
        healing.attachedSessionsOf(request.path),
      ])
      const entry = entries.find(
        (row) =>
          normalizePathForCompare(row.path) ===
          normalizePathForCompare(request.path),
      )
      let ahead: { ahead: number; behind: number } | null = null
      if (entry?.branch !== undefined && entry?.branch !== null) {
        // cwd 纪律（审计口径）：ahead/behind = 树级操作——cwd = 目标 worktree 路径
        ahead = await aheadBehindRows(
          request.projectRoot,
          request.path,
          entry.branch,
        ).catch((cause: unknown) => {
          // 补点：ahead 探测失败假 0 显式化
          aheadDegraded = true
          warn(
            `[git-worktree] worktree-checks-degraded：ahead/behind 探测失败（fail-soft 归 aheadCount 0）：${request.path}：${String(cause)}`,
          )
          return null
        })
      }
      return {
        dirtyCount: status.dirtyCount,
        aheadCount: ahead?.ahead ?? 0,
        attachedSessions,
        ...(statusDegraded || aheadDegraded
          ? {
              degraded: {
                ...(statusDegraded ? { dirtyCount: true } : {}),
                ...(aheadDegraded ? { aheadCount: true } : {}),
              },
            }
          : {}),
      }
    },

    async select(request) {
      const key = normalizePathForCompare(request.projectRoot)
      if (request.path === undefined || request.path === '')
        lastSelection.delete(key)
      else lastSelection.set(key, request.path)
      return { ok: true }
    },

    // 选中态读镜像（host 唯一事实源——chip 回填正门）。
    // 无活性检查：读取是显示层消费（陈旧选中由 web 陈旧自愈 + consult 摘除各自兜底）。
    async selected(request) {
      return {
        path: lastSelection.get(normalizePathForCompare(request.projectRoot)),
      }
    },

    // 批量归属解析（身份归并单点——hero 编排/必绑拦截同一 resolveProject 基础设施；
    // web 归属消费面加载时一次梳理，客户端零仲裁副本）。逐路径独立解析，未解析
    // （非 git/未注册/失败）不进结果；路径经 cachedResolve 会话期缓存。
    async resolve(request) {
      const resolved: WorktreeResolveEntry[] = []
      for (const rawPath of request.paths) {
        const path = await realpath(rawPath).catch(() => rawPath)
        const resolution = await cachedResolve(path).catch(() => null)
        if (resolution === null) continue
        resolved.push({
          path: rawPath,
          projectId: (resolution as { projectId?: string }).projectId ?? '',
          projectRoot: resolution.projectRoot,
          projectName:
            (resolution as { projectName?: string }).projectName ?? '',
        })
      }
      return { resolved }
    },

    seal: sealStateOf,
    sealForSendGuard,
  }

  return service
}
