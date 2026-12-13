// worktree 服务读面步骤拆分（createWorktreeRpcService 私有步骤——依赖单向：
// runtime → 本件；deps/诊断缝显式传参）。
// ── 清单读面收归单点 readList ──
// fresh = true 时恒直读 worktree-ops.listWorktrees（发送拦截在场性现查——不经清单缓存、
// 不经替身缝，删树后发送必拒无时间窗口）；替身缝（listWorktreeRows）只作用于缓存路径
// （替身计数不被缓存绕过）。缺省走生产清单缓存 readWorktreeList（缺省执行器
// worktree-ops.listWorktrees——git-anchor runGit 已带 windowsHide）。失败不落缓存（下次
// 读取重跑），失败语义与直读一致。
// 首次对某项目根走缓存读取时挂文件监听（模块内同根去重；外部提交/检出经监听失效缓存）。
import { SessionId } from '@deepseek-ai/dsh-session'
import {
  ensureWorktreeListWatcher,
  readAheadBehind,
  readWorktreeList,
  type WorktreeListDiag,
} from './git-read-cache.js'
import {
  defaultBranch as defaultBranchOp,
  listBranches,
  listWorktrees,
  worktreeStatus,
  aheadBehind as aheadBehindOp,
  type AheadBehind,
} from './worktree-ops.js'
import { defaultPathPresent, defaultSymbolicRefOf } from './git-client.js'
import { normalizePathForCompare } from './seal-guard.js'
import type { WorktreeServiceDeps } from './service.js'

/** 清单行形状（readList 单点产出——presence 判定与分支解析共用） */
export interface WorktreeRow {
  readonly path: string
  readonly branch: string | null
  readonly detached: boolean
  readonly bare: boolean
}

/** 读面协作切片（清单/aheadBehind/在场/分支解析——service 各通道共源） */
export interface WorktreeReadFaces {
  readList(
    projectRoot: string,
    options?: { fresh?: boolean },
  ): Promise<readonly WorktreeRow[]>
  listRows(projectRoot: string): Promise<readonly WorktreeRow[]>
  aheadBehindRows(
    projectRoot: string,
    worktreePath: string,
    branch: string,
  ): Promise<AheadBehind | null>
  listPresent(projectRoot: string): Promise<readonly string[]>
  listPresentFresh(projectRoot: string): Promise<readonly string[]>
  presentOf(path: string): boolean
}

export function createReadFaces(
  deps: WorktreeServiceDeps,
  cacheDiag: WorktreeListDiag,
): WorktreeReadFaces {
  // aheadBehind 读面经缓存：替身在场直走替身（替身计数不被缓存绕过——listRows 同缝）；缺省 =
  // 生产领先落后缓存 readAheadBehind（有效期经插件装载配置下发，缺省 60 秒）。失败不落缓存
  // （下次读取重新探测），失败语义与直读一致；无上游空结果进缓存。aheadBehind 通道已有的
  // degraded 标志保持不变（失败照常折 null+warn）。
  const readList = (
    projectRoot: string,
    options: { fresh?: boolean } = {},
  ): Promise<readonly WorktreeRow[]> => {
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
  const aheadBehindRows = (
    projectRoot: string,
    worktreePath: string,
    branch: string,
  ): Promise<AheadBehind | null> =>
    deps.aheadBehindOp !== undefined
      ? (deps.aheadBehindOp ?? aheadBehindOp)(worktreePath, branch)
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
  return {
    readList,
    listRows: (projectRoot) => readList(projectRoot),
    aheadBehindRows,
    listPresent,
    listPresentFresh,
    presentOf,
  }
}

/**
 * worktree 分支解析（attach/sessionCreate 共源——分支缺省自查 worktree list）。
 * unborn HEAD 仓库（git init 后零提交——temp fixture 形态）的 porcelain 无 branch 行
 * → 清单解析 null → 落空显式拒。兜底 = symbolic-ref 取 unborn 分支名（main 等——
 * HEAD 指向存在的分支 ref，unborn 也有合法分支名）。
 */
export function createBranchResolver(
  deps: WorktreeServiceDeps,
  cachedResolve: (
    path: string,
  ) => Promise<{ projectRoot: string; projectName?: string } | null>,
  readList: (
    projectRoot: string,
    options?: { fresh?: boolean },
  ) => Promise<readonly WorktreeRow[]>,
): (worktreePath: string, branch?: string) => Promise<string> {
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
  return resolveBranch
}

/** 会话 header 消费切片记忆（cwd + parentSession 单读双取——零事件读；逐会话一次，其后零开销） */
export function createSessionHeaderReader(
  deps: WorktreeServiceDeps,
  warn: (message: string) => void,
): (sessionId: string) => Promise<{ cwd?: string; parentSession?: string }> {
  const headerMemo = new Map<string, { cwd?: string; parentSession?: string }>()
  return async (sessionId) => {
    const memo = headerMemo.get(sessionId)
    if (memo !== undefined) return memo
    let header: { cwd?: string; parentSession?: string } = {}
    try {
      const handle = await deps.sessionPersistence?.open(
        SessionId(sessionId),
        'read',
      )
      const cwd = handle?.header.cwd
      const parentSession = handle?.header.parentSession
      header = {
        ...(typeof cwd === 'string' ? { cwd } : {}),
        ...(typeof parentSession === 'string' && parentSession !== ''
          ? { parentSession }
          : {}),
      }
      await handle?.close()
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
}

/** 生产 git 读面实现解析（注入缝缺席 = worktree-ops 生产实现——失败路径测试锚） */
export function resolveGitReadImpls(deps: WorktreeServiceDeps): {
  listBranchesImpl: typeof listBranches
  defaultBranchImpl: typeof defaultBranchOp
  worktreeStatusImpl: typeof worktreeStatus
} {
  return {
    listBranchesImpl: deps.listBranchesOp ?? listBranches,
    defaultBranchImpl: deps.defaultBranchOp ?? defaultBranchOp,
    worktreeStatusImpl: deps.worktreeStatusOp ?? worktreeStatus,
  }
}
