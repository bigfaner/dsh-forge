// @dsh-forge/project · host/worktrees —— git worktree 清单缓存（按归一化项目根分键）。
// 职责：`git worktree list --porcelain` 读面缓存——同一项目根的在途请求共享同一 Promise
// （成功与失败结果同样共享，失败不写入缓存）；TTL 5 分钟、读取时惰性时间戳比对过期
// （无定时器驱逐）。执行器 / 诊断缝 / 时钟 / 监听失效源一律经依赖注入（接口优先——
// 单测以假执行器计数，1.2 文件监听经失效源缝挂接）。
// 缓存与监听注册表为模块级单例（沿 service.ts noGitCache 先例），不挂 createWorktreeRpcService 实例。
import { watch as fsWatch } from 'node:fs'
import { stat } from 'node:fs/promises'
import { join } from 'node:path'
import { listWorktrees, aheadBehind } from './worktree-ops.js'
import type { WorktreeEntry, AheadBehind } from './worktree-ops.js'
import { consoleDiagFallback } from './diag-fallback.js'
import { normalizePathForCompare } from './seal-guard.js'
import { commonDirAnchor } from './git-anchor.js'

/** 清单缓存 TTL（固定常量——读取时惰性比对，无定时器） */
export const LIST_TTL_MS = 5 * 60 * 1000

/** aheadBehind 缓存缺省 TTL（spec：缺省 60 秒，实际有效期经读取入口 ttlMs 传入可覆盖） */
export const AHEAD_BEHIND_TTL_MS = 60 * 1000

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
  // 监听退回（1.2）：该项目监听不可用——行为回到现状，每次读取都执行 git，不读不写缓存
  if (noCacheRoots.has(key)) return (deps.executor ?? listWorktrees)(projectRoot)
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
 * aheadBehind 缓存同链失效（project-git-read-caching 2.1——建删树/提交检出唯一失效出口）。
 * info 诊断留痕（失效面可观测）。
 */
export function invalidateWorktreeList(projectRoot?: string, deps: WorktreeListInvalidateDeps = {}): void {
  if (projectRoot === undefined) {
    listCache.clear()
    aheadBehindCache.clear()
  } else {
    const key = normalizePathForCompare(projectRoot)
    listCache.delete(key)
    aheadBehindCache.delete(key)
  }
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

// ── 文件监听注册表（project-git-read-caching 1.2）──
// 监听 git 公共目录的 HEAD、refs/heads/（递归）、packed-refs（存在才挂），worktrees/
// 目录存在时一并监听（递归）——任一变化即失效该项目清单缓存。注册失败或运行中出错
// （含网络盘不可用）：该项目退回不缓存（readWorktreeList 绕过缓存），单条 info 诊断，
// 不抛错。模块级单例——同一项目根只挂一个监听，两个 service 实例不重复挂。

/** git 公共目录解析器（注入缝）：生产实现 = 一次 `git rev-parse --git-common-dir` 并记忆 */
export type GitCommonDirResolver = (projectRoot: string) => Promise<string>

/** 文件监听句柄（注入缝最小面——只暴露关闭能力） */
export interface PathWatchHandle {
  close(): void
}

/**
 * 文件监听器（注入缝）：注册 path 的变化监听——变化走 onChange（失效），监听出错走
 * onError（该项目退回不缓存）。生产实现 = node:fs watch（windowsHide 不适用——无子进程）。
 */
export type PathWatcher = (
  path: string,
  recursive: boolean,
  onChange: () => void,
  onError: (cause: unknown) => void,
) => PathWatchHandle

/** 路径存在性探测（注入缝——packed-refs 与 worktrees/ 缺席即跳过，不挂必错目标） */
export type PathExistsProbe = (path: string) => Promise<boolean>

export interface WorktreeListWatchDeps {
  readonly resolveCommonDir?: GitCommonDirResolver | undefined
  readonly watch?: PathWatcher | undefined
  readonly pathExists?: PathExistsProbe | undefined
  readonly diag?: WorktreeListDiag | undefined
}

interface WatchRegistryEntry {
  readonly handles: PathWatchHandle[]
}

// 模块级单例：watchRegistry 每归一化项目根一个 entry；noCacheRoots 退回不缓存集；
// commonDirMemo 公共目录按根记忆（一次 rev-parse，失败不记忆——下次可重试）。
const watchRegistry = new Map<string, WatchRegistryEntry>()
const noCacheRoots = new Set<string>()
const commonDirMemo = new Map<string, Promise<string>>()

const defaultResolveCommonDir: GitCommonDirResolver = (projectRoot) => {
  const key = normalizePathForCompare(projectRoot)
  let pending = commonDirMemo.get(key)
  if (pending === undefined) {
    pending = commonDirAnchor(projectRoot).catch((cause: unknown) => {
      commonDirMemo.delete(key)
      throw cause
    })
    commonDirMemo.set(key, pending)
  }
  return pending
}

const defaultWatch: PathWatcher = (path, recursive, onChange, onError) => {
  const watcher = fsWatch(path, { recursive, persistent: false }, () => onChange())
  watcher.on('error', (cause) => onError(cause))
  return { close: () => watcher.close() }
}

const defaultPathExists: PathExistsProbe = async (path) => {
  try {
    await stat(path)
    return true
  } catch {
    return false
  }
}

/**
 * 挂接该项目的文件监听（幂等——同一归一化项目根只挂一个监听集；退回根不再挂）。
 * 异步装配，fire-and-forget：装配失败/运行中出错经 retireWatcher 退回不缓存 + info 诊断。
 */
export function ensureWorktreeListWatcher(projectRoot: string, deps: WorktreeListWatchDeps = {}): void {
  const key = normalizePathForCompare(projectRoot)
  if (watchRegistry.has(key) || noCacheRoots.has(key)) return
  watchRegistry.set(key, { handles: [] }) // 占位——异步装配期幂等，并发 ensure 不重复挂
  void setupWatcher(key, projectRoot, diagOf(deps), deps)
}

async function setupWatcher(key: string, projectRoot: string, diag: WorktreeListDiag, deps: WorktreeListWatchDeps): Promise<void> {
  const entry = watchRegistry.get(key)
  if (entry === undefined) return
  try {
    const resolveCommonDir = deps.resolveCommonDir ?? defaultResolveCommonDir
    const watch = deps.watch ?? defaultWatch
    const pathExists = deps.pathExists ?? defaultPathExists
    const commonDir = await resolveCommonDir(projectRoot)
    const targets: { path: string; recursive: boolean }[] = [
      { path: join(commonDir, 'HEAD'), recursive: false },
      { path: join(commonDir, 'refs', 'heads'), recursive: true },
      { path: join(commonDir, 'packed-refs'), recursive: false },
    ]
    const worktreesDir = join(commonDir, 'worktrees')
    if (await pathExists(worktreesDir)) targets.push({ path: worktreesDir, recursive: true })
    for (const target of targets) {
      if (!(await pathExists(target.path))) continue
      entry.handles.push(
        watch(
          target.path,
          target.recursive,
          () => invalidateWorktreeList(projectRoot, { diag }),
          (cause: unknown) => retireWatcher(key, projectRoot, diag, cause),
        ),
      )
    }
  } catch (cause) {
    retireWatcher(key, projectRoot, diag, cause)
  }
}

/**
 * 监听退回：关闭该项目全部句柄、入退回不缓存集、清该根缓存（直清不走 invalidate——
 * 退回只发一条 info 诊断），此后 readWorktreeList 每次读取都执行 git（行为回到现状）。
 */
function retireWatcher(key: string, projectRoot: string, diag: WorktreeListDiag, cause: unknown): void {
  const entry = watchRegistry.get(key)
  if (entry === undefined) return // 已退回或已关闭——迟到 error 事件静默
  watchRegistry.delete(key)
  for (const handle of entry.handles) {
    try {
      handle.close()
    } catch {
      // 关闭失败不抛——句柄面同 fail-soft 口径
    }
  }
  noCacheRoots.add(key)
  listCache.delete(key)
  diag.info(`[git-worktree] worktree-list-watch-fallback：文件监听不可用，该项目退回不缓存（每次读取执行 git）：${key}（${String(cause)}）`)
}

/**
 * 关闭全部文件监听（插件卸载出口——不留后台句柄），并清空注册表/退回集/公共目录记忆
 * （同进程重装可重新挂接）。返回关闭的句柄数（可观测面）。
 */
export function closeAllWorktreeListWatchers(): number {
  let closed = 0
  for (const entry of watchRegistry.values()) {
    for (const handle of entry.handles) {
      try {
        handle.close()
        closed += 1
      } catch {
        // 关闭失败不抛
      }
    }
  }
  watchRegistry.clear()
  noCacheRoots.clear()
  commonDirMemo.clear()
  return closed
}

// ── aheadBehind 缓存（project-git-read-caching 2.1）──
// 键 = （归一化工作树路径, 分支），值为 ahead/behind 结果。有效期经读取入口 ttlMs 传入
// （毫秒，缺省 60 秒），到期后下一次读取重新执行 git。无上游的空结果（null）进缓存，
// 有效期内不重复探测上游；探测失败不进缓存——执行器契约两态分明（返回 null / 抛错），
// 缓存层不把失败折成 null。同一键的在途请求共享同一 Promise，失败同样共享。
// 失效与清单缓存共用唯一出口（invalidateWorktreeList——service.ts 建删树/提交检出已接）。

/** aheadBehind 读面执行器（生产缺省 = worktree-ops.aheadBehind；null = 无上游，抛错 = 探测失败） */
export type AheadBehindExecutor = (worktreePath: string, branch: string) => Promise<AheadBehind | null>

export interface AheadBehindReadDeps {
  readonly executor?: AheadBehindExecutor | undefined
  readonly diag?: WorktreeListDiag | undefined
  readonly now?: WorktreeListClock | undefined
  /** 有效期毫秒数（可配置注入——2.2 由插件装载配置下发；缺省 AHEAD_BEHIND_TTL_MS） */
  readonly ttlMs?: number | undefined
}

interface AheadBehindCell {
  readonly counts: AheadBehind | null
  readonly fetchedAt: number
}

// 模块级单例（与清单缓存同例）：外层键 = 归一化工作树路径（支持按项目根整链失效），
// 内层键 = 分支名。
const aheadBehindCache = new Map<string, Map<string, AheadBehindCell>>()
const aheadBehindInFlight = new Map<string, Promise<AheadBehind | null>>()

/**
 * aheadBehind 读取入口：命中未过期缓存零 git 执行（debug 诊断）；在途请求合并且失败
 * 同样共享（同一 Promise——等待方得到同样的 rejection）；失败不写缓存，下次读取重跑。
 */
export function readAheadBehind(worktreePath: string, branch: string, deps: AheadBehindReadDeps = {}): Promise<AheadBehind | null> {
  const rootKey = normalizePathForCompare(worktreePath)
  const branchKey = branch
  const diag = diagOf(deps)
  const now = clockOf(deps)
  const ttlMs = deps.ttlMs ?? AHEAD_BEHIND_TTL_MS
  const cached = aheadBehindCache.get(rootKey)?.get(branchKey)
  if (cached !== undefined && now() - cached.fetchedAt < ttlMs) {
    diag.debug(`[git-worktree] ahead-behind-cache-hit：领先落后缓存命中（TTL 内）：${rootKey}#${branchKey}`)
    return Promise.resolve(cached.counts)
  }
  if (cached !== undefined) {
    const branchMap = aheadBehindCache.get(rootKey)
    branchMap?.delete(branchKey) // 过期惰性驱逐（读时比对，无定时器）
    if (branchMap !== undefined && branchMap.size === 0) aheadBehindCache.delete(rootKey)
  }
  const compositeKey = `${rootKey}#${branchKey}`
  const pending = aheadBehindInFlight.get(compositeKey)
  if (pending !== undefined) return pending
  const request = (deps.executor ?? aheadBehind)(worktreePath, branch).then(
    (counts) => {
      aheadBehindInFlight.delete(compositeKey)
      const branchMap = aheadBehindCache.get(rootKey) ?? new Map<string, AheadBehindCell>()
      branchMap.set(branchKey, { counts, fetchedAt: now() })
      aheadBehindCache.set(rootKey, branchMap)
      return counts
    },
    (cause: unknown) => {
      aheadBehindInFlight.delete(compositeKey) // 失败不写缓存——下次读取重新探测
      throw cause
    },
  )
  aheadBehindInFlight.set(compositeKey, request)
  return request
}
