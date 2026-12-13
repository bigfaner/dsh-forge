// 项目能力解析缓存步骤拆分（createWorktreeRpcService 私有步骤——依赖单向：
// runtime → 本件；deps/能力面判读/警告出口显式传参）。
// ── 项目能力缓存（resolveProject 结果按 projectRoot 会话期记忆化）──
// 只在 gitWorktree 能力服务在场时缓存（默认独立模式扩展点恒 null——缓存会把「能力未到」
// 冻结成永久非 git）。判非 git 直接短路 = 零会话日志读、零 git 子进程。
// null 结果缓存（性能钉：非 git 会话每消息零固定税）；陈旧由失效缝清
// （invalidateResolveCaches——归属事实变更事件触发），不做读时驱逐（读时驱逐与非 git
// 零固定税互斥——非 git 会话每消息重探测即固定税）。
import { normalizePathForCompare } from './seal-guard.js'
import { registerResolveCacheInvalidator } from './service-cache-invalidate.js'
import type { GitWorktreeExtensionPoints } from './extension-points.js'
import type { WorktreeServiceDeps } from './service.js'

export interface WorktreeResolveCache {
  cachedResolve(
    path: string,
  ): Promise<{ projectRoot: string; projectName?: string } | null>
}

export function createResolveCache(
  deps: WorktreeServiceDeps,
  warn: (message: string) => void,
  extRef: () => GitWorktreeExtensionPoints,
  hasCapability: () => boolean,
): WorktreeResolveCache {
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
    const pending = extRef()
      .resolveProject(path)
      .catch((cause: Error) => {
        // 补点：解析失败按非 git 降级 = 假非 git 判定——留痕不静默
        warn(
          `[git-worktree] worktree-resolve-degraded：resolveProject 探测失败（fail-soft 按非 git 降级）：${path}：${String(cause)}`,
        )
        return null
      }) as Promise<{ projectRoot: string; projectName?: string } | null>
    if (hasCapability()) projectCache.set(key, pending)
    return pending
  }
  // 失效缝注册（invalidateResolveCaches 模块级出口——本实例 projectCache 闭包内不可达）
  registerResolveCacheInvalidator((projectRoot) => {
    if (projectRoot === undefined) {
      projectCache.clear()
      return
    }
    projectCache.delete(normalizePathForCompare(projectRoot))
  })
  return { cachedResolve }
}
