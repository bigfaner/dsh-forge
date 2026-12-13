// @dsh-forge/project · host/assembly/host-side.ts —— worktree 域 host 侧装配段
//（plugin-project 1.17 批二「卸旧装新」：自 src/boot/child.ts 513-670 装配段 +
// src/ipc/worktree-identity.ts 运行时等价下沉——装配缝归属插件域，AGENTS 1.3
// 插件可移植性：宿主只留注册行）。承载三面：
//   ① GIT_WORKTREE_IDENTITY_SERVICE 注入缝退役：worktree identity 只由插件自注入
//      （provideWorktreeIdentity 单源——宿主侧装配段不再读取 forgeProjects 服务键、
//      不再向 identity 缝注入任何数据）；
//   ② forgeWorktree 桥服务装配（createHostWorktreeRpc——worktree RPC 通道域本体 +
//      发送拦截装配门 + 建会话 meta.cwd 注入 + 封存判定快照；gitWorktree 能力服务惰性
//      具名取法——provide 晚于本装配段可达）；
//   ③ 缺席/失败 = 零装配 fail-soft（通道未注册、拦截不接线——宿主不受影响）。
// 外部行为不变：装配逻辑逐字自 child.ts 平移（能力解析留痕 8s / 60s 拦截放弃门全保留）。
import {
  createHostWorktreeRpc,
  type GitWorktreeCapability,
  type LiveSessionFace,
  type SessionControllerFace,
  type SessionPersistenceFace,
  type WorkspaceRegistryFace,
  type WorktreeRpcService,
} from '../worktrees/index.js'
import { rootCtxOf } from '@dsh-forge/lib-util'

type HostSideCtxService =
  | SessionControllerFace
  | SessionPersistenceFace
  | SessionsStoreFace

interface SessionsStoreFace {
  get(id: string): LiveSessionFace | undefined
}

/** host 侧装配 ctx 窄面（官方事件监听/具名服务/能力服务的结构化取法——真 Context 结构兼容，缺席抛错由取法点 try/catch 承接） */
export interface HostSideCtxFace {
  /** 官方服务解析缝（reflect.provide 的逆查询） */
  get<T extends HostSideCtxService>(name: string): T | undefined
  /** 官方事件监听缝（session/created——fork 亦发布，ignorable 事件直写合法缝） */
  on(
    event: string,
    listener: (payload: { id: string }) => void,
  ): (() => void) | undefined
  /** 官方 workspaceRegistry（硬声明依赖——插件激活时必在场，bug 0c2c543c 类型化窄面） */
  readonly workspaceRegistry: WorkspaceRegistryFace
  /** gitWorktree 能力服务（declare module 扩充具名消费——缺席/解析中 = undefined） */
  readonly gitWorktree?: GitWorktreeCapability | undefined
}

/** 装配依赖缝（host 侧诊断 emit 面——child.ts 既有 emitDiag 闭包透传） */
export interface ProjectHostSideDeps {
  /** 诊断缝（child diag——桥 diag 消息 + console 双写） */
  readonly diag: (line: string) => void
  /** binding-derivation §2.2：留痕 append 失败诊断 emit 缝（warn 级） */
  readonly bindWarnDiag: (message: string) => void
  /** G7① 拦截层 fail-open 降级诊断缝（方案 9） */
  readonly failOpenWarn: (message: string) => void
  /** binding-derivation 流程 A：workspace 前移创建失败诊断 emit 缝（worktree-create 域） */
  readonly createDiag: (message: string) => void
  /** binding-derivation §2.6：session-bind 推导判定诊断 emit 缝（info 级） */
  readonly bindDiag: (message: string) => void
  /** binding-derivation §2.6：bind-drift 漂移埋点 emit 缝（info 级——触发与消除） */
  readonly bindDriftDiag: (message: string) => void
  /** aheadBehind 缓存有效期毫秒（project-git-read-caching 2.2——缺省 60 秒；缺席 = 缺省） */
  readonly aheadBehindTtlMs?: number | undefined
}

/** 装配返回面：service → forgeWorktree 桥服务；revokeSendGuard → 宿主关停链撤销缝 */
export interface ProjectHostSideAssembly {
  readonly service: WorktreeRpcService | undefined
  readonly revokeSendGuard: (() => void) | undefined
}

/** gitWorktree 能力服务惰性探针（fix-4 具名消费——AGENTS.md Cordis 具名服务取法裁决；
 *  缺席由 ctx proxy 抛错 → catch 降级独立模式；装配 8s 后仍缺席 → diag 留痕一次）。 */
function createGitWorktreeProbe(
  ctx: HostSideCtxFace,
  diag: (line: string) => void,
): () => GitWorktreeCapability | undefined {
  let capabilitySeen = false
  const getGitWorktree = (): GitWorktreeCapability | undefined => {
    try {
      const capability = ctx.gitWorktree
      if (capability !== undefined && capability !== null && !capabilitySeen) {
        capabilitySeen = true
        diag('[git-worktree] gitWorktree 能力服务已解析（具名消费）')
      }
      return capability ?? undefined
    } catch {
      return undefined // 服务未 provide（探测未收口/插件未装载）——独立模式面
    }
  }
  setTimeout(() => {
    if (!capabilitySeen) {
      diag(
        '[git-worktree] gitWorktree 能力服务未解析（插件未装载/git 缺席/provide 失败）——worktree RPC 恒独立模式',
      )
    }
  }, 8_000).unref?.()
  return getGitWorktree
}

/**
 * 官方会话服务取法（root 锚定优先——provide 于根 ctx；root ?? ctx 双探针惰性取法，
 * AGENTS 1.6 检测永不缓存同径；缺席退 seal 判定独立模式并 diag 留痕）。
 */
function resolveSessionFaces(
  rootFace: HostSideCtxFace,
  servicesFace: HostSideCtxFace,
  diag: (line: string) => void,
): {
  sessionController: SessionControllerFace | undefined
  sessionPersistence: SessionPersistenceFace | undefined
} {
  const safeGet = <T extends HostSideCtxService>(
    face: HostSideCtxFace,
    name: string,
  ): T | undefined => {
    try {
      const value = face.get<T>(name)
      return value === undefined || value === null ? undefined : value
    } catch {
      return undefined
    }
  }
  const sessionController =
    safeGet<SessionControllerFace>(rootFace, 'sessionController') ??
    safeGet<SessionControllerFace>(servicesFace, 'sessionController')
  const sessionPersistence =
    safeGet<SessionPersistenceFace>(rootFace, 'sessionPersistence') ??
    safeGet<SessionPersistenceFace>(servicesFace, 'sessionPersistence')
  if (sessionPersistence !== undefined)
    diag('[git-worktree] sessionPersistence 已解析（root 锚定取法）')
  else
    diag(
      '[git-worktree] sessionPersistence 缺席（root/插件 ctx 双探针落空）——seal 判定退独立模式',
    )
  return { sessionController, sessionPersistence }
}

/** 清单缓存诊断能力窄面（bug 5a9568c8——经 gitWorktree 能力服务携带；全部可选） */
interface CacheDiagCapabilityFace {
  readonly debugDiag?: ((message: string) => void) | undefined
  readonly infoDiag?: ((message: string) => void) | undefined
}

/** 清单缓存诊断发射面（bug 5a9568c8——经 gitWorktree 能力服务惰性携带；能力缺席/读取异常 = 该条零发射 fail-soft） */
function capabilityCacheDiagOf(
  getGitWorktree: () => GitWorktreeCapability | undefined,
  pick: (
    cap: CacheDiagCapabilityFace | undefined,
  ) => ((message: string) => void) | undefined,
): (message: string) => void {
  return (message: string): void => {
    try {
      pick(getGitWorktree())?.(message)
    } catch {
      // 诊断不反压缓存判定链（fail-soft）
    }
  }
}

/**
 * worktree 域 host 侧装配段（child.ts 513-670 平移——apps/host 只留注册行）。
 * 调用门 = 插件行在场（child.ts productPackagePresent 注行门）；装配失败 fail-soft
 * 不阻 boot（两段 try/catch 与原装配段同构）。
 */
export function assembleProjectHostSide(
  rawCtx: HostSideCtxFace,
  deps: ProjectHostSideDeps,
): ProjectHostSideAssembly {
  const ctx = rawCtx
  const { diag } = deps
  // bug 925c96d5：官方 workspaceRegistry 惰性取法（具名 ctx 属性直取——惰性取法闭包，
  // 服务 provide 时序由消费面现查承接）。
  // bug 0c2c543c：经类型化窄面返回 WorkspaceRegistryFace；硬声明依赖直取不包
  // try/catch（必要依赖读取零缺席分支——定义在装配 try 块外，闭包本身惰性，消费时序
  // 仍由调用点现查承接）。
  const getWorkspaceRegistry = (): WorkspaceRegistryFace =>
    ctx.workspaceRegistry
  // worktree-branch-management 1.7 扩展点注入已退役：identity 单源 = 插件自注入
  // （provideWorktreeIdentity）——本装配段零 core 服务键读取、零 identity 数据注入。
  try {
    const getGitWorktree = createGitWorktreeProbe(ctx, diag)
    const rootFace = rootCtxOf(rawCtx)
    const { sessionController, sessionPersistence } = resolveSessionFaces(
      rootFace,
      ctx,
      diag,
    )
    // worktree-domain-migration 1.2 注入点重构：宿主只做官方服务对象取法（惰性取法闭包
    // 在插件工厂调用前成立）+ 注入缝传参；deps 组装与发送拦截装配门在插件导出工厂
    // createHostWorktreeRpc（host/worktrees/host-assembly.ts）。
    const assembled = createHostWorktreeRpc({
      getGitWorktree,
      sessionController,
      sessionPersistence,
      getWorkspaceRegistry,
      // binding-derivation §2.2：留痕 append 失败诊断 emit 缝（warn 级）
      bindWarnDiag: deps.bindWarnDiag,
      // binding-derivation §2.2：session/created 监听装配缝（提案裁决：ctx.on 监听装配留
      // host——官方事件，fork 亦发布，同径覆盖；进程内 Session.append 直调 = ignorable
      // 事件直写合法缝）。注册失败 fail-soft（留痕由 seal 漂移校验惰性补写兜底）。
      onSessionCreated: (handler) => {
        try {
          return ctx.on('session/created', (session) => handler(session.id))
        } catch {
          return undefined
        }
      },
      // binding-derivation §2.2：活会话解析缝（官方 sessions store——留痕 append 面解析）
      liveSessions: () => {
        try {
          return ctx.get<SessionsStoreFace>('sessions')
        } catch {
          return undefined
        }
      },
      warn: (line) => diag(line),
      // G7① 拦截层 fail-open 降级诊断缝（方案 9）
      failOpenWarn: deps.failOpenWarn,
      // binding-derivation 流程 A：workspace 前移创建失败诊断 emit 缝（worktree-create 域）
      createDiag: deps.createDiag,
      // binding-derivation §2.6：session-bind 推导判定诊断 emit 缝（info 级）
      bindDiag: deps.bindDiag,
      // binding-derivation §2.6：bind-drift 漂移埋点 emit 缝（info 级——触发与消除）
      bindDriftDiag: deps.bindDriftDiag,
      // project-git-read-caching 2.2：aheadBehind 缓存有效期（插件装载配置下发到 service）
      aheadBehindTtlMs: deps.aheadBehindTtlMs,
      // bug 5a9568c8：清单缓存诊断发射面（经能力服务惰性携带——debug 命中 / info 失效退回）
      debugDiag: capabilityCacheDiagOf(getGitWorktree, (cap) => cap?.debugDiag),
      infoDiag: capabilityCacheDiagOf(getGitWorktree, (cap) => cap?.infoDiag),
    })
    // G7① 发送拦截撤销缝（装配门在工厂内——能力解析后 install，关停链 revoke）
    return {
      service: assembled.service,
      revokeSendGuard: assembled.revokeSendGuard,
    }
  } catch (cause) {
    diag(
      `[git-worktree] forgeWorktree 服务装配失败（RPC/拦截零装配，宿主不受影响）：${String(cause)}`,
    )
    return { service: undefined, revokeSendGuard: undefined }
  }
}
