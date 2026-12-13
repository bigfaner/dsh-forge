// noGit 负结果缓存叶子件（list isGit:false 负结果按 projectRoot 会话期缓存）。
// 非 git 项目 hero 挂载/弹窗关闭不再每次白跑 git 子进程。只缓存负结果：
// isGit:true 面保持实时（清单必须新鲜）。
import type { WorktreeListResult } from '@dsh-forge/lib-api/dto/worktree'
import { normalizePathForCompare } from './seal-guard.js'

const noGit: WorktreeListResult = { isGit: false, entries: [] }

const noGitCache = new Map<string, WorktreeListResult>()

/** list isGit:false 负结果读取（命中 = 零 git 子进程） */
export function noGitCachedOf(
  cacheKey: string,
): WorktreeListResult | undefined {
  return noGitCache.get(cacheKey)
}

/** 负结果写入（恒写 noGit 单例） */
export function rememberNoGitResult(cacheKey: string): void {
  noGitCache.set(cacheKey, noGit)
}

/** isGit:false 负结果单例（list 直返同形） */
export function noGitResult(): WorktreeListResult {
  return noGit
}

/** 失效出口（projectRoot 缺席 = 全清——保守，重填成本低，一次性 git 探测） */
export function clearNoGitCache(projectRoot?: string): void {
  if (projectRoot === undefined) noGitCache.clear()
  else noGitCache.delete(normalizePathForCompare(projectRoot))
}
