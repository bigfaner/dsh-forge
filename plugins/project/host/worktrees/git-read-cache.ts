// @dsh-forge/project · host/worktrees —— git worktree 清单缓存（按归一化项目根分键）。
// 职责：`git worktree list --porcelain` 读面缓存——同一项目根的在途请求共享同一 Promise
// （成功与失败结果同样共享，失败不写入缓存）；TTL 5 分钟、读取时惰性时间戳比对过期
// （无定时器驱逐）。执行器 / 诊断缝 / 时钟 / 监听失效源一律经依赖注入（接口优先——
// 单测以假执行器计数，1.2 文件监听经失效源缝挂接）。
// 缓存与监听注册表为模块级单例（沿 service.ts noGitCache 先例），不挂 createWorktreeRpcService 实例。
import { listWorktrees } from './worktree-ops.js'
import type { WorktreeEntry } from './worktree-ops.js'
import { consoleDiagFallback } from './diag-fallback.js'
import { normalizePathForCompare } from './seal-guard.js'

/** 清单缓存 TTL（固定常量——读取时惰性比对，无定时器） */
export const LIST_TTL_MS = 5 * 60 * 1000

/** 诊断缝（分级最小面——缓存命中 debug、缓存失效 info；AGENTS §7 禁直落 console） */
export interface WorktreeListDiag {
  debug(line: string): void
  info(line: string): void
}

const defaultDiag: WorktreeListDiag = {
  debug: (line) => consoleDiagFallback(line, 'debug'),
  info: (line) => consoleDiagFallback(line, 'info'),
}

/** 清单读面执行器（git worktree list 读取——生产缺省 = worktree-ops.listWorktrees） */
export type WorktreeListExecutor = (projectRoot: string) => Promise<readonly WorktreeEntry[]>

/** 监听失效源（域外事实变更事件源——1.2 文件监听挂接缝）：缓存向其注册失效回调，注销函数可缺席 */
export type WorktreeListInvalidationSource = (
  handler: (projectRoot?: string) => void,
) => (() => void) | undefined

/** 时钟缝（TTL 惰性比对——单测注入推进；缺省 Date.now） */
export type WorktreeListClock = () => number

export interface WorktreeListReadDeps {
  readonly executor?: WorktreeListExecutor | undefined
  readonly diag?: WorktreeListDiag | undefined
  readonly now?: WorktreeListClock | undefined
}

export interface WorktreeListInvalidateDeps {
  readonly diag?: WorktreeListDiag | undefined
}

interface CacheCell {
  readonly entries: readonly WorktreeEntry[]
  readonly fetchedAt: number
}

// 模块级单例（noGitCache 先例——进程级缓存，随宿主进程生灭）
const listCache = new Map<string, CacheCell>()
const inFlight = new Map<string, Promise<readonly WorktreeEntry[]>>()
const invalidationSources = new Set<{ source: WorktreeListInvalidationSource; unsubscribe?: (() => void) | undefined }>()

const diagOf = (deps: { readonly diag?: WorktreeListDiag | undefined }): WorktreeListDiag => deps.diag ?? defaultDiag
const clockOf = (deps: { readonly now?: WorktreeListClock | undefined }): WorktreeListClock => deps.now ?? Date.now

/**
 * 清单读取入口：命中未过期缓存零 git 执行（debug 诊断）；在途请求合并且失败同样共享
 * （同一 Promise——等待方得到同样的 rejection，不各自重试）；失败不写缓存，下次读取重跑。
 */
export function readWorktreeList(projectRoot: string, deps: WorktreeListReadDeps = {}): Promise<readonly WorktreeEntry[]> {
  const key = normalizePathForCompare(projectRoot)
  const diag = diagOf(deps)
  const now = clockOf(deps)
  const cached = listCache.get(key)
  if (cached !== undefined && now() - cached.fetchedAt < LIST_TTL_MS) {
    diag.debug(`[git-worktree] worktree-list-cache-hit：清单缓存命中（TTL 内）：${key}`)
    return Promise.resolve(cached.entries)
  }
  if (cached !== undefined) listCache.delete(key) // 过期惰性驱逐（读时比对，无定时器）
  const pending = inFlight.get(key)
  if (pending !== undefined) return pending
  const request = (deps.executor ?? listWorktrees)(projectRoot).then(
    (entries) => {
      inFlight.delete(key)
      listCache.set(key, { entries, fetchedAt: now() })
      return entries
    },
    (cause: unknown) => {
      inFlight.delete(key) // 失败不写缓存——下次读取重新执行
      throw cause
    },
  )
  inFlight.set(key, request)
  return request
}

/**
 * 清单缓存失效：projectRoot 缺席 = 全清（保守——重填成本一次 git 读）。
 * info 诊断留痕（失效面可观测）。
 */
export function invalidateWorktreeList(projectRoot?: string, deps: WorktreeListInvalidateDeps = {}): void {
  if (projectRoot === undefined) listCache.clear()
  else listCache.delete(normalizePathForCompare(projectRoot))
  diagOf(deps).info(
    `[git-worktree] worktree-list-cache-invalidate：清单缓存失效（${projectRoot === undefined ? '全清' : normalizePathForCompare(projectRoot)}）`,
  )
}

/**
 * 挂接监听失效源（1.2 文件监听装配缝）：缓存经 source 注册失效回调，事件到达即走
 * invalidate 通道（info 诊断同径）。订阅失败 fail-soft（源不可用 = 只退 TTL 过期），
 * 返回注销函数（缺席 = 源自管生命周期）。
 */
export function registerWorktreeListInvalidationSource(
  source: WorktreeListInvalidationSource,
  deps: WorktreeListInvalidateDeps = {},
): (() => void) | undefined {
  const diag = diagOf(deps)
  try {
    const unsubscribe = source((projectRoot) => invalidateWorktreeList(projectRoot, { diag }))
    const entry = { source, unsubscribe }
    invalidationSources.add(entry)
    return () => {
      invalidationSources.delete(entry)
      entry.unsubscribe?.()
    }
  } catch (cause) {
    diag.info(`[git-worktree] worktree-list-cache-invalidate-source-failed：失效源挂接失败（fail-soft——只退 TTL 过期）：${String(cause)}`)
    return undefined
  }
}
