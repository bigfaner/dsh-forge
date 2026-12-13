// 解析缓存失效缝叶子件：归属事实变更事件（registerProject/建删树）触发——两级解析缓存
// （noGitCache 负结果 + 各服务实例 projectCache 解析记忆）清除，下次消费现跑。
// projectRoot 缺席 = 全清（保守——重填成本低，一次性 git 探测）。
// 实例级 projectCache 经注册器缝到达（各 createWorktreeRpcService 实例登记自己的清除
// 闭包——闭包内 Map 模块级不可达；实例随宿主进程生灭，注册器不摘除=零泄漏面）。
// diag 可选透传（service 装配期传入分级诊断缝——清单缓存失效的 info 留痕经同一缝发射，
// 缺席退 git-read-cache 缺省兜底出口）。
import type { WorktreeListDiag } from './git-read-cache.js'
import { invalidateWorktreeList } from './git-read-cache.js'
import { clearNoGitCache } from './service-nogit-cache.js'

const resolveCacheInvalidators = new Set<(projectRoot?: string) => void>()

/** 实例级解析缓存清除闭包注册（invalidateResolveCaches 模块级出口） */
export function registerResolveCacheInvalidator(
  invalidate: (projectRoot?: string) => void,
): void {
  resolveCacheInvalidators.add(invalidate)
}

/** 两级解析缓存失效（清单缓存同链失效——建删树/提交检出共用唯一失效出口） */
export function invalidateResolveCaches(
  projectRoot?: string,
  diag?: WorktreeListDiag,
): void {
  clearNoGitCache(projectRoot)
  invalidateWorktreeList(projectRoot, { diag })
  for (const invalidate of resolveCacheInvalidators) invalidate(projectRoot)
}
