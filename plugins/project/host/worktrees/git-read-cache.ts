// @dsh-forge/project · host/worktrees —— git worktree 清单缓存（按归一化项目根分键）。
// 职责：`git worktree list --porcelain` 读面缓存——同一项目根的在途请求共享同一 Promise
// （成功与失败结果同样共享，失败不写入缓存）；TTL 5 分钟、读取时惰性时间戳比对过期
// （无定时器驱逐）。执行器 / 诊断缝 / 时钟 / 文件监听一律经依赖注入（接口优先——
// 单测以假执行器计数，文件监听经 PathWatcher 缝挂接）。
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

/** aheadBehind 缓存缺省 TTL（缺省 60 秒，实际有效期经读取入口 ttlMs 传入可覆盖） */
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
export type WorktreeListExecutor = (
  projectRoot: string,
) => Promise<readonly WorktreeEntry[]>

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

/**
 * 缓存代次：每次失效 +1。执行器发起时记下当时的代次，完成时代次不符说明在途期间
 * 发生了失效——结果已陈旧，只返回给本次调用方、不写缓存（防「删缓存后在途 Promise
 * 又把陈旧结果写回」的竞态）。
 */
let cacheGeneration = 0

const diagOf = (deps: {
  readonly diag?: WorktreeListDiag | undefined
}): WorktreeListDiag => deps.diag ?? defaultDiag
const clockOf = (deps: {
  readonly now?: WorktreeListClock | undefined
}): WorktreeListClock => deps.now ?? Date.now

/** 在途表逐出（请求仍会完成并把结果交给已持有的等待方——补 no-op catch 防未处理 rejection） */
function dropInFlight<T>(
  map: Map<string, Promise<T>>,
  compositeKey: string,
): void {
  const pending = map.get(compositeKey)
  if (pending !== undefined) void pending.catch(() => {})
  map.delete(compositeKey)
}

/** 按项目根逐出 aheadBehind 在途表（复合键 = `${rootKey}#${worktreeKey}#${branchKey}`，前缀即整组） */
function dropAheadBehindInFlight(rootKey: string): void {
  const prefix = `${rootKey}#`
  const compositeKeys = [...aheadBehindInFlight.keys()] // 先拷贝再逐出——遍历期间不改动集合
  for (const compositeKey of compositeKeys) {
    if (compositeKey.startsWith(prefix))
      dropInFlight(aheadBehindInFlight, compositeKey)
  }
}

/**
 * 清单读取入口：命中未过期缓存零 git 执行（debug 诊断）；在途请求合并且失败同样共享
 * （同一 Promise——等待方得到同样的 rejection，不各自重试）；失败不写缓存，下次读取重跑。
 */
export function readWorktreeList(
  projectRoot: string,
  deps: WorktreeListReadDeps = {},
): Promise<readonly WorktreeEntry[]> {
  const key = normalizePathForCompare(projectRoot)
  // 监听退回：该项目监听不可用——行为回到现状，每次读取都执行 git，不读不写缓存
  if (noCacheRoots.has(key))
    return (deps.executor ?? listWorktrees)(projectRoot)
  const diag = diagOf(deps)
  const now = clockOf(deps)
  const cached = listCache.get(key)
  if (cached !== undefined && now() - cached.fetchedAt < LIST_TTL_MS) {
    diag.debug(
      `[git-worktree] worktree-list-cache-hit：清单缓存命中（TTL 内）：${key}`,
    )
    return Promise.resolve(cached.entries)
  }
  if (cached !== undefined) listCache.delete(key) // 过期惰性驱逐（读时比对，无定时器）
  const pending = inFlight.get(key)
  if (pending !== undefined) return pending
  const generation = cacheGeneration
  const request = (deps.executor ?? listWorktrees)(projectRoot).then(
    (entries) => {
      if (inFlight.get(key) === request) inFlight.delete(key) // 身份比对——失效已逐出时不误删新请求
      if (generation === cacheGeneration)
        listCache.set(key, { entries, fetchedAt: now() })
      return entries
    },
    (cause: unknown) => {
      if (inFlight.get(key) === request) inFlight.delete(key) // 失败不写缓存——下次读取重新执行
      throw cause
    },
  )
  inFlight.set(key, request)
  return request
}

/**
 * 清单缓存失效：projectRoot 缺席 = 全清（保守——重填成本一次 git 读）。
 * aheadBehind 缓存同链失效（建删树/提交检出/监听事件唯一失效出口）。
 * 在途请求一并逐出：失效后到达的读取走全新执行，不与陈旧在途 Promise 合并。
 * 显式失效同时解除该根的监听退回——下次读取恢复缓存，监听可重新挂接（短暂不可用
 * 的网络盘等场景不永久放弃缓存）。
 * info 诊断留痕（失效面可观测）。
 */
export function invalidateWorktreeList(
  projectRoot?: string,
  deps: WorktreeListInvalidateDeps = {},
): void {
  cacheGeneration += 1
  if (projectRoot === undefined) {
    listCache.clear()
    aheadBehindCache.clear()
    for (const pending of inFlight.values()) void pending.catch(() => {})
    inFlight.clear()
    for (const pending of aheadBehindInFlight.values())
      void pending.catch(() => {})
    aheadBehindInFlight.clear()
    noCacheRoots.clear()
  } else {
    const key = normalizePathForCompare(projectRoot)
    listCache.delete(key)
    aheadBehindCache.delete(key)
    dropInFlight(inFlight, key)
    dropAheadBehindInFlight(key)
    noCacheRoots.delete(key)
  }
  diagOf(deps).info(
    `[git-worktree] worktree-list-cache-invalidate：清单缓存失效（${projectRoot === undefined ? '全清' : normalizePathForCompare(projectRoot)}）`,
  )
}

// ── 文件监听注册表 ──
// 监听 git 公共目录（非递归，按事件文件名过滤 HEAD / packed-refs——git 写引用是写锁
// 文件再 rename 覆盖，盯单文件会守着被替换掉的旧 inode，首次事件后监听静默丢失）、
// refs/heads/（递归），worktrees/ 目录存在时一并监听（递归）——任一命中变化即失效
// 该项目清单缓存。注册失败或运行中出错（含网络盘不可用）：该项目退回不缓存
// （readWorktreeList 绕过缓存），单条 info 诊断，不抛错；显式失效（invalidateWorktreeList）
// 解除退回，下次挂接重新尝试。模块级单例——同一项目根只挂一个监听，两个 service 实例不重复挂。

/** git 公共目录解析器（注入缝）：生产实现 = 一次 `git rev-parse --git-common-dir` 并记忆 */
export type GitCommonDirResolver = (projectRoot: string) => Promise<string>

/** 文件监听句柄（注入缝最小面——只暴露关闭能力） */
export interface PathWatchHandle {
  close(): void
}

/**
 * 文件监听器（注入缝）：注册 path 的变化监听——变化走 onChange（携带平台提供的相对
 * 文件名，可能缺席），监听出错走 onError（该项目退回不缓存）。生产实现 = node:fs watch。
 */
export type PathWatcher = (
  path: string,
  recursive: boolean,
  onChange: (filename: string | undefined) => void,
  onError: (cause: unknown) => void,
) => PathWatchHandle

/** 路径存在性探测（注入缝——worktrees/ 等缺席即跳过，不挂必错目标） */
export type PathExistsProbe = (path: string) => Promise<boolean>

export interface WorktreeListWatchDeps {
  readonly resolveCommonDir?: GitCommonDirResolver | undefined
  readonly watch?: PathWatcher | undefined
  readonly pathExists?: PathExistsProbe | undefined
  readonly diag?: WorktreeListDiag | undefined
}

interface WatchTarget {
  readonly path: string
  readonly recursive: boolean
  /** 事件过滤：返回 true 才失效（公共目录只认 HEAD / packed-refs，文件名缺席时保守失效） */
  accept(filename: string | undefined): boolean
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
  const watcher = fsWatch(
    path,
    { recursive, persistent: false },
    (_event, filename) => onChange(filename ?? undefined),
  )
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

/** 公共目录事件过滤：git 引写只落这两个文件；文件名缺席（平台限制）保守失效 */
const acceptCommonDirRefChange = (filename: string | undefined): boolean =>
  filename === undefined || filename === 'HEAD' || filename === 'packed-refs'

const acceptAnyChange = (): boolean => true

/**
 * 挂接该项目的文件监听（幂等——同一归一化项目根只挂一个监听集；退回根不再挂）。
 * 异步装配，fire-and-forget：装配失败/运行中出错经 retireWatcher 退回不缓存 + info 诊断。
 */
export function ensureWorktreeListWatcher(
  projectRoot: string,
  deps: WorktreeListWatchDeps = {},
): void {
  const key = normalizePathForCompare(projectRoot)
  if (watchRegistry.has(key) || noCacheRoots.has(key)) return
  watchRegistry.set(key, { handles: [] }) // 占位——异步装配期幂等，并发 ensure 不重复挂
  void setupWatcher(key, projectRoot, diagOf(deps), deps)
}

/**
 * 卸载/退回发生在等待期：身份比对不符即中止（watchRegistry.has 判不出「同根已重新
 * ensure、旧 entry 已被丢弃」——句柄会挂到无人可关的死 entry 上）。中止时关闭该 entry
 * 已挂的部分句柄（退回路径 retireWatcher 已关过一次，close 幂等 fail-soft，重复关无害）。
 */
function abortIfDetached(key: string, entry: WatchRegistryEntry): boolean {
  if (watchRegistry.get(key) === entry) return false
  for (const handle of entry.handles) {
    try {
      handle.close()
    } catch {
      // 关闭失败不抛——句柄面同 fail-soft 口径
    }
  }
  return true
}

async function setupWatcher(
  key: string,
  projectRoot: string,
  diag: WorktreeListDiag,
  deps: WorktreeListWatchDeps,
): Promise<void> {
  const entry = watchRegistry.get(key)
  if (entry === undefined) return
  try {
    const resolveCommonDir = deps.resolveCommonDir ?? defaultResolveCommonDir
    const watch = deps.watch ?? defaultWatch
    const pathExists = deps.pathExists ?? defaultPathExists
    const commonDir = await resolveCommonDir(projectRoot)
    if (abortIfDetached(key, entry)) return // 卸载发生在等待期——不再挂接
    const targets: WatchTarget[] = [
      { path: commonDir, recursive: false, accept: acceptCommonDirRefChange },
      {
        path: join(commonDir, 'refs', 'heads'),
        recursive: true,
        accept: acceptAnyChange,
      },
    ]
    const worktreesDir = join(commonDir, 'worktrees')
    if (await pathExists(worktreesDir)) {
      if (abortIfDetached(key, entry)) return
      targets.push({
        path: worktreesDir,
        recursive: true,
        accept: acceptAnyChange,
      })
    }
    for (const target of targets) {
      if (!(await pathExists(target.path))) continue
      if (abortIfDetached(key, entry)) return // 卸载发生在等待期——已挂句柄随中止关闭，不再补挂
      entry.handles.push(
        watch(
          target.path,
          target.recursive,
          (filename: string | undefined) => {
            if (target.accept(filename))
              invalidateWorktreeList(projectRoot, { diag })
          },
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
 * 退回不是终态：下一次显式失效（invalidateWorktreeList）把该根移出退回集，重新挂接。
 */
function retireWatcher(
  key: string,
  projectRoot: string,
  diag: WorktreeListDiag,
  cause: unknown,
): void {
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
  diag.info(
    `[git-worktree] worktree-list-watch-fallback：文件监听不可用，该项目退回不缓存（每次读取执行 git）：${key}（${String(cause)}）`,
  )
}

/**
 * 完整卸载出口（插件卸载——不留后台句柄、不留缓存与在途请求）：关闭全部监听句柄，
 * 清空注册表、退回集、公共目录记忆、两族缓存与两族在途表（同进程重装可全量重来）。
 * 返回关闭的句柄数（可观测面）。
 */
export function closeAllWorktreeListWatchers(): number {
  let closed = 0
  cacheGeneration += 1 // 卸载后在途完成的陈旧结果不再写回缓存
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
  listCache.clear()
  aheadBehindCache.clear()
  for (const pending of inFlight.values()) void pending.catch(() => {})
  inFlight.clear()
  for (const pending of aheadBehindInFlight.values())
    void pending.catch(() => {})
  aheadBehindInFlight.clear()
  return closed
}

// ── aheadBehind 缓存 ──
// 外层键 = 归一化项目根（按项目根分组——建删树失效整组一次删除，覆盖全部工作树含链接
// 工作树），内层键 = `${归一化工作树路径}#${分支}`。有效期经读取入口 ttlMs 传入
// （毫秒，缺省 60 秒），到期后下一次读取重新执行 git。无上游的空结果（null）进缓存，
// 有效期内不重复探测上游；探测失败不进缓存——执行器契约两态分明（返回 null / 抛错），
// 缓存层不把失败折成 null。同一键的在途请求共享同一 Promise，失败同样共享。
// 失效与清单缓存共用唯一出口（invalidateWorktreeList——service.ts 建删树/提交检出已接）。

/** aheadBehind 读面执行器（生产缺省 = worktree-ops.aheadBehind；null = 无上游，抛错 = 探测失败） */
export type AheadBehindExecutor = (
  worktreePath: string,
  branch: string,
) => Promise<AheadBehind | null>

export interface AheadBehindReadDeps {
  readonly executor?: AheadBehindExecutor | undefined
  readonly diag?: WorktreeListDiag | undefined
  readonly now?: WorktreeListClock | undefined
  /** 有效期毫秒数（可配置注入——由插件装载配置下发；缺省 AHEAD_BEHIND_TTL_MS） */
  readonly ttlMs?: number | undefined
}

interface AheadBehindCell {
  readonly counts: AheadBehind | null
  readonly fetchedAt: number
}

// 模块级单例（与清单缓存同例）：外层键 = 归一化项目根，内层键 = `${工作树路径}#${分支}`。
const aheadBehindCache = new Map<string, Map<string, AheadBehindCell>>()
const aheadBehindInFlight = new Map<string, Promise<AheadBehind | null>>()

/**
 * aheadBehind 读取入口：按项目根分组缓存（projectRoot 必填——失效按根整组删除，建删树
 * 后该项目全部工作树含链接工作树的缓存立即失效）。命中未过期缓存零 git 执行（debug 诊断）；
 * 在途请求合并且失败同样共享（同一 Promise——等待方得到同样的 rejection）；失败不写缓存，
 * 下次读取重跑。
 */
export function readAheadBehind(
  projectRoot: string,
  worktreePath: string,
  branch: string,
  deps: AheadBehindReadDeps = {},
): Promise<AheadBehind | null> {
  const rootKey = normalizePathForCompare(projectRoot)
  const branchKey = `${normalizePathForCompare(worktreePath)}#${branch}`
  const diag = diagOf(deps)
  const now = clockOf(deps)
  const ttlMs = deps.ttlMs ?? AHEAD_BEHIND_TTL_MS
  const cached = aheadBehindCache.get(rootKey)?.get(branchKey)
  if (cached !== undefined && now() - cached.fetchedAt < ttlMs) {
    diag.debug(
      `[git-worktree] ahead-behind-cache-hit：领先落后缓存命中（TTL 内）：${rootKey}#${branchKey}`,
    )
    return Promise.resolve(cached.counts)
  }
  if (cached !== undefined) {
    const branchMap = aheadBehindCache.get(rootKey)
    branchMap?.delete(branchKey) // 过期惰性驱逐（读时比对，无定时器）
    if (branchMap !== undefined && branchMap.size === 0)
      aheadBehindCache.delete(rootKey)
  }
  const compositeKey = `${rootKey}#${branchKey}`
  const pending = aheadBehindInFlight.get(compositeKey)
  if (pending !== undefined) return pending
  const generation = cacheGeneration
  const request = (deps.executor ?? aheadBehind)(worktreePath, branch).then(
    (counts) => {
      if (aheadBehindInFlight.get(compositeKey) === request)
        aheadBehindInFlight.delete(compositeKey)
      if (generation === cacheGeneration) {
        const branchMap =
          aheadBehindCache.get(rootKey) ?? new Map<string, AheadBehindCell>()
        branchMap.set(branchKey, { counts, fetchedAt: now() })
        aheadBehindCache.set(rootKey, branchMap)
      }
      return counts
    },
    (cause: unknown) => {
      if (aheadBehindInFlight.get(compositeKey) === request)
        aheadBehindInFlight.delete(compositeKey) // 失败不写缓存——下次读取重新探测
      throw cause
    },
  )
  aheadBehindInFlight.set(compositeKey, request)
  return request
}
