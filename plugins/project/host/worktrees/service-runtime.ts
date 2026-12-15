// worktree 服务运行时装配（createWorktreeRpcService 私有步骤——依赖单向：
// service → 本件 → 各私有步骤件；deps 显式传参，零闭包隐式捕获跨件）。
import { consoleDiagFallback } from './diag-fallback.js'
import type { DiagLevel } from '@dsh-forge/lib-api/diag'
import type { WorktreeListDiag } from './git-read-cache.js'
import type { GitWorktreeExtensionPoints } from './extension-points.js'
import { invalidateResolveCaches } from './service-cache-invalidate.js'
import {
  WORKTREE_DIR_RELATIVE,
  createCapabilityFaces,
} from './service-capability.js'
import { createResolveCache } from './service-resolve.js'
import {
  createBranchResolver,
  createReadFaces,
  createSessionHeaderReader,
  resolveGitReadImpls,
  type WorktreeReadFaces,
} from './service-read.js'
import {
  createRowMaintenance,
  type WorktreeRowMaintenance,
} from './service-rows.js'
import type {
  GitWorktreeServiceFace,
  WorkspaceRegistryFace,
  WorktreeServiceDeps,
} from './service.js'

/** 服务运行时协作面（清单读面/能力面/解析缓存/行维护/诊断缝——各通道共源单点） */
export interface WorktreeServiceRuntime {
  readonly deps: WorktreeServiceDeps
  readonly warn: (message: string, level?: DiagLevel) => void
  /** 清单缓存诊断缝（命中 debug、失效/监听退回 info——分级最小面） */
  readonly cacheDiag: WorktreeListDiag
  readonly ext: () => GitWorktreeExtensionPoints
  readonly resolveGitWorktree: () => GitWorktreeServiceFace | undefined
  readonly resolveWorkspaceRegistry: () => WorkspaceRegistryFace
  cachedResolve(
    path: string,
  ): Promise<{ projectRoot: string; projectName?: string } | null>
  headerOf(sessionId: string): Promise<{ cwd?: string; parentSession?: string }>
  resolveBranch(worktreePath: string, branch?: string): Promise<string>
  readonly readFaces: WorktreeReadFaces
  readonly rows: WorktreeRowMaintenance
  readonly git: ReturnType<typeof resolveGitReadImpls>
  invalidateCaches(projectRoot?: string): void
}

export function createWorktreeRuntime(
  deps: WorktreeServiceDeps,
): WorktreeServiceRuntime {
  // 兜底按级分流（diag-face-consolidation 统一口径）：本面 emit 恒 warn 级（fail-soft 降级
  // 告警），缺省走 consoleDiagFallback 单出口。
  const warn = deps.warn ?? consoleDiagFallback
  // 清单缓存诊断缝（分级最小面）：命中 debug（debugDiag 缺席 = no-op 零发射，不落 console）、
  // 失效与监听退回 info（infoDiag 发射面优先，缺席 = warn 缝带级别）。
  const cacheDiag: WorktreeListDiag = {
    debug: (line) => deps.debugDiag?.(line),
    info: (line) =>
      deps.infoDiag !== undefined ? deps.infoDiag(line) : warn(line, 'info'),
  }
  const capability = createCapabilityFaces(deps, warn)
  const readFaces = createReadFaces(deps, cacheDiag)
  const resolveCache = createResolveCache(
    deps,
    warn,
    capability.ext,
    () => capability.resolveGitWorktree() !== undefined,
  )
  const git = resolveGitReadImpls(deps)
  return {
    deps,
    warn,
    cacheDiag,
    ext: capability.ext,
    resolveGitWorktree: capability.resolveGitWorktree,
    resolveWorkspaceRegistry: capability.resolveWorkspaceRegistry,
    cachedResolve: resolveCache.cachedResolve,
    headerOf: createSessionHeaderReader(deps, warn),
    resolveBranch: createBranchResolver(
      deps,
      resolveCache.cachedResolve,
      readFaces.readList,
    ),
    readFaces,
    rows: createRowMaintenance(deps, warn, capability.resolveWorkspaceRegistry),
    git,
    // 失效出口薄封装（模块级 invalidateResolveCaches 拿不到 deps——service 侧带上分级诊断缝）
    invalidateCaches: (projectRoot?: string): void =>
      invalidateResolveCaches(projectRoot, cacheDiag),
  }
}

export { WORKTREE_DIR_RELATIVE }
