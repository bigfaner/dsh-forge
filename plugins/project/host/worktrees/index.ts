// @dsh-forge/project · host/worktrees —— 插件入口（Node，cordis loader 装载面）。
// 形态：Cordis Plugin.Function（loader 只认 default 导出，md-mermaid/core 同型）。
// 启动检测：插件激活时经 `git --version` 探测 git 在场性——
//   未在场 → fail-soft 不生效：不抛断宿主、零注入（UI/RPC 面、扩展点消费方均不装配）；
//   在场 → 经官方 provide 面 provide 具名能力服务 `gitWorktree`（后续任务装配门 +
//   生效可观测面），扩展点就绪。
// 扩展点解析（1.7 装配缝，惰性逐次求值）：config 覆写优先 → ctx 服务
// `forgeWorktreeIdentity`（集成层注入缝——host/index.ts provideWorktreeIdentity provide；
// 函数值扩展点不可经 YAML config 承载，cordis 服务面唯一跨插件缝）→ 默认实现 =
// 独立 worktree 模式（resolveProject 恒 null）。
// 依赖边界：不 import @dsh-forge/* 实现包（域类型单源 @dsh-forge/lib-api 仅 type-only）；
// 只碰 git CLI 与注入缝（注入服务经官方 ctx.get 混入面 typed 取法——缺席/异常/非函数面
// = 降级默认，AGENTS 具名服务取法裁决）。
import type { Context } from '@deepseek-ai/cordis'
import type { WorktreeIdentityOverrides } from './extension-points.js'
import { checkGitPresence } from './git-presence.js'
import { consoleDiagFallback, type DiagLevel } from './diag-fallback.js'
import {
  adoptInjectedPort,
  createDefaultExtensionPoints,
  type GitWorktreeExtensionPointOverrides,
  type GitWorktreeExtensionPoints,
} from './extension-points.js'

/** 集成层注入缝服务名（host boot/child.ts provide ↔ 本插件惰性 get——双侧同锚常量） */
export const GIT_WORKTREE_IDENTITY_SERVICE = 'forgeWorktreeIdentity' as const

/** 插件能力服务名（git 在场时 provide——后续任务 UI/RPC/管理域装配门 + 生效可观测面） */
export const GIT_WORKTREE_SERVICE = 'gitWorktree' as const

export {
  checkGitPresence,
  type GitCommandRunner,
  type GitCommandResult,
} from './git-presence.js'
// fix-2 装配透传面（host ipc/worktree-rpc 消费——ops/绑定/封存三域出口收口包根）
export {
  createWorktree,
  CreateWorktreeError,
  deleteWorktree,
  aheadBehind,
  worktreeStatus,
  listBranches,
  defaultBranch,
  listWorktrees,
  parseWorktreeListPorcelain,
  type AheadBehind,
  type CreateWorktreeOptions,
  type DeleteConfirmationContext,
  type DeleteWorktreeResult,
  type WorktreeEntry,
  type WorktreeStatus,
} from './worktree-ops.js'
import { registerWorktreeBindVocabulary } from './session-attach.js'
export {
  appendWorktreeBind,
  latestWorktreeBindEvent,
  readLatestWorktreeBind,
  isWorktreeBindEventType,
  registerWorktreeBindVocabulary,
  WORKTREE_BIND_EVENT_TYPE,
  type SessionReadHandleFactory,
  type WorktreeBindAppendTarget,
  type WorktreeBindData,
  type WorktreeBindEvent,
} from './session-attach.js'
export {
  assertSendable,
  assertSessionCwdMatches,
  evaluateSeal,
  normalizePathForCompare,
  SessionCwdMismatchError,
  SessionSealedError,
  type SealDecision,
  type SessionBinding,
} from './seal-guard.js'
export {
  adoptInjectedPort,
  createDefaultExtensionPoints,
  defaultGetWorktreeDir,
  defaultResolveProject,
  type GitWorktreeExtensionPoints,
  type GitWorktreeExtensionPointOverrides,
  type ProjectResolution,
} from './extension-points.js'
export type { ProjectResolutionPort } from '@dsh-forge/lib-api/ports'
// forge:worktree/* 域本体（worktree-domain-migration 1.1——自 host ipc/worktree-rpc 核迁）
export {
  createWorktreeRpcService,
  invalidateResolveCaches,
  WORKTREE_RPC_METHODS,
  type GitWorktreeServiceFace,
  type LiveSessionFace,
  type SessionControllerFace,
  type SessionPersistenceFace,
  type WorkspaceEntityFace,
  type WorkspaceRegistryFace,
  type WorktreeRowsFace,
  type WorktreeRpcService,
} from './service.js'
export { defaultEnsureDirAcl, type AclRunner } from './git-client.js'
export { interceptSessionSends } from './send-guard.js'
// git worktree 读面缓存（按归一化项目根分键，TTL 惰性过期）——只出实际消费面：
// service.ts / seal.ts 的读取消费、host/index.ts 的卸载出口、监听挂接入口与诊断类型。
export {
  closeAllWorktreeListWatchers,
  ensureWorktreeListWatcher,
  invalidateWorktreeList,
  readAheadBehind,
  readWorktreeList,
  type WorktreeListDiag,
} from './git-read-cache.js'
// host 注入点装配工厂（worktree-domain-migration 1.2——自 boot/child.ts 注入点核迁的装配缝）
export {
  createHostWorktreeRpc,
  type WorktreeRpcHostAssembly,
  type WorktreeRpcHostInjection,
} from './host-assembly.js'

/**
 * 插件能力服务面（cordis 具名服务——declare module 扩充 Context，宿主 child 具名消费
 * ctx.gitWorktree，运行期存在性检查承担 fail-soft；对齐 AGENTS 具名服务取法裁决）。
 */
export interface GitWorktreeCapability {
  getExtensionPoints(): GitWorktreeExtensionPoints
  /** aheadBehind 缓存有效期毫秒（插件装载配置下发——host 侧消费面；缺席 = 缺省 60 秒） */
  readonly aheadBehindTtlMs?: number | undefined
  /** 清单缓存命中 debug 发射面（bug 5a9568c8——宿主侧装配路径经能力服务携带；缺席 = 零发射） */
  readonly debugDiag?: ((message: string) => void) | undefined
  /** 清单缓存失效/监听退回 info 发射面（bug 5a9568c8 同缝；缺席 = warn 缝带级别兜底） */
  readonly infoDiag?: ((message: string) => void) | undefined
}

/** forgeWorktreeIdentity 注入缝服务（Context 登记——host/index.ts provideWorktreeIdentity
 *  provide，本插件惰性 get 消费；缺席 = 退默认实现·独立 worktree 模式） */
declare module '@deepseek-ai/cordis' {
  interface Context {
    /** git-worktree 能力服务（git 在场时由本插件 provide；缺席 = 插件未装载/git 缺席） */
    gitWorktree: GitWorktreeCapability
    /** 集成层扩展点注入缝服务（包内装配 provide——host/index.ts provideWorktreeIdentity） */
    forgeWorktreeIdentity?: WorktreeIdentityOverrides
  }
}

/**
 * 扩展点解析（惰性——每次消费重求值）：config 覆写 → ctx 注入缝服务 → 默认实现。
 * 注入服务形状残缺（缺法/非函数面）→ 该面退默认，另一面仍可注入（结构化逐面收窄）。
 */
export function resolveExtensionPoints(
  ctx: Context,
  config: GitWorktreePluginConfig,
): GitWorktreeExtensionPoints {
  let injected: GitWorktreeExtensionPointOverrides | undefined
  try {
    // 官方 ctx.get typed 取法（context forgeWorktreeIdentity 登记——缺席 = undefined）；
    // 注入 provider 形状校验 + 首调守卫（劣形①③ fail-soft——extension-points adoptInjectedPort）
    injected = adoptInjectedPort(ctx.get?.(GIT_WORKTREE_IDENTITY_SERVICE))
  } catch {
    // 注入缝读取异常（劣形②）→ injected 保持 undefined（独立 worktree 模式）——不抛断宿主
  }
  const overrides: GitWorktreeExtensionPointOverrides = {
    resolveProject: config.resolveProject ?? injected?.resolveProject,
    getWorktreeDir: config.getWorktreeDir ?? injected?.getWorktreeDir,
  }
  // bug 779422b0：独立模式退路（resolveProject 恒 null）此前零日志静默——desktop 单装态
  // chip 全零注入无法归因。此处 fail-loud 留痕一次（warn 级，诊断去重不刷屏）。
  if (overrides.resolveProject === undefined && !independentModeWarned) {
    independentModeWarned = true
    const diag = config.diag ?? consoleDiagFallback
    diag(
      `[git-worktree] 扩展点 resolveProject 无 config 覆写且 identity 注入缝（${GIT_WORKTREE_IDENTITY_SERVICE}）缺席/劣形——恒独立模式（resolveProject 恒 null，chip 零注入）：identity=${String(ctx.get?.(GIT_WORKTREE_IDENTITY_SERVICE))}`,
      'warn',
    )
  }
  return createDefaultExtensionPoints(overrides)
}

/** 插件配置（扩展点覆写 + 检测注入缝 + 诊断缝） */
export interface GitWorktreePluginConfig
  extends GitWorktreeExtensionPointOverrides {
  /** git 在场性检测注入缝（默认真机 `git --version`；单测/嵌入方可覆写） */
  checkGit?: () => Promise<boolean>
  /** 诊断缝（fix-4：provide 失败不再静默——host 可注 diag 落 harness.log；缺省 console
   *  兜底按级分流——bug 7ba48c55：error→console.error、其余→console.warn，统一配方） */
  diag?: (line: string, level?: DiagLevel) => void
  /** aheadBehind 缓存有效期毫秒（ProjectHostConfig 水源透传；随能力服务下发，
   *  宿主侧两条装配路径消费；缺席 = 缺省 60 秒） */
  aheadBehindTtlMs?: number | undefined
  /** 清单缓存命中 debug 发射缝（bug 5a9568c8——随能力服务下发宿主侧装配路径） */
  debugDiag?: ((message: string) => void) | undefined
  /** 清单缓存失效/监听退回 info 发射缝（bug 5a9568c8 同缝） */
  infoDiag?: ((message: string) => void) | undefined
}
/** 独立模式退路 warn 去重（进程级一次——bug 779422b0 诊断面） */
let independentModeWarned = false

/**
 * 函数插件形状（Plugin.Function + inject 元数据）。
 * 激活同步返回 disposer；在场性探测在后台收口——探测完成前零注入（探测失败即永零注入）。
 * 在场 → 经官方 provide 面（ctx.provide mixin，cordis 具名服务正道）provide `gitWorktree`
 * 能力服务（getExtensionPoints 惰性求值——集成层注入服务晚于插件激活可达）；
 * provide 失败/官方面缺席 → diag 留痕（fix-4：不再静默），能力面降级不抛断宿主。
 */
export interface GitWorktreePlugin {
  (ctx: Context, config?: GitWorktreePluginConfig): () => void
  /** 依赖声明：零宿主服务消费面（identity 注入缝走 ctx.get typed 现查——可降级不进 inject） */
  readonly inject: readonly string[]
}

const gitWorktreePlugin: GitWorktreePlugin = Object.assign(
  (ctx: Context, config: GitWorktreePluginConfig = {}): (() => void) => {
    // 词汇注册先行（bug 80a923ec——'forge/worktree-bind' 进已知事件集：此前注册只挂在
    // append/read 消费点，会话恢复 observe 整本日志早于首次消费即拒解读历史日志；
    // plugin-forge apply 首行注册 forge/progress 同款先例。幂等，毫秒级）。
    registerWorktreeBindVocabulary()
    const diag = config.diag ?? consoleDiagFallback
    const getExtensionPoints = (): GitWorktreeExtensionPoints =>
      resolveExtensionPoints(ctx, config)
    const presence: Promise<boolean> = (
      config.checkGit ?? (() => checkGitPresence())
    )()
    let provided: (() => void) | undefined
    // 检测本身 fail-soft（checkGitPresence 不抛）；此处兜底防注入缝实现带异常上浮宿主。
    presence.then(
      (present) => {
        if (!present) return // fail-soft：不生效、零注入退出
        try {
          const provide = ctx.provide
          if (typeof provide === 'function') {
            provided = provide.call(ctx, GIT_WORKTREE_SERVICE, {
              getExtensionPoints,
              aheadBehindTtlMs: config.aheadBehindTtlMs,
              debugDiag: config.debugDiag,
              infoDiag: config.infoDiag,
            } satisfies GitWorktreeCapability)
            return
          }
          diag(
            '[git-worktree] ctx.provide 官方面缺席——gitWorktree 能力服务未 provide（宿主侧取法恒独立模式）',
            'error',
          )
        } catch (cause) {
          provided = undefined // provide 失败 → 能力面降级（宿主不受影响）
          diag(
            `[git-worktree] gitWorktree 能力服务 provide 失败（能力面降级）：${String(cause)}`,
            'error',
          )
        }
      },
      () => {},
    )
    return () => {
      if (provided !== undefined) {
        try {
          provided()
        } catch {
          // 注销失败不抛（disposer 面同 fail-soft 口径）
        }
      }
      provided = undefined
    }
  },
  { inject: [] as const },
)

export default gitWorktreePlugin
