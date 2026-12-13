// worktree RPC 通道方法步骤拆分（createWorktreeRpcService 私有步骤——依赖单向：
// service → 本件 → runtime；deps 显式传参，零闭包隐式捕获跨件）。
import { existsSync } from 'node:fs'
import type {
  WorktreeAheadBehindRequest,
  WorktreeAheadBehindResult,
  WorktreeBranchesRequest,
  WorktreeBranchesResult,
  WorktreeChecksRequest,
  WorktreeChecksResult,
  WorktreeCreateRequest,
  WorktreeCreateResult,
  WorktreeDeleteRequest,
  WorktreeDeleteResult,
  WorktreeEnsureWorkspaceRequest,
  WorktreeEnsureWorkspaceResult,
  WorktreeEntryDto,
  WorktreeListRequest,
  WorktreeListResult,
  WorktreeSelectRequest,
  WorktreeSelectResult,
} from '@dsh-forge/lib-api/dto/worktree'
import {
  createWorktree,
  deleteWorktree,
  listWorktrees,
} from './worktree-ops.js'
import { worktreeNameOf } from './git-client.js'
import { normalizePathForCompare } from './seal-guard.js'
import type { WorktreeRowWrites } from './service-rows.js'
import type { Healing } from './healing.js'
import type { WorktreeRpcServiceWithSendGuardSeal } from './service.js'
import type { WorktreeServiceRuntime } from './service-runtime.js'
import {
  noGitCachedOf,
  noGitResult,
  rememberNoGitResult,
} from './service-nogit-cache.js'

/** hero 选中树记忆（select 通道推送——chip 选中显示恢复单源；键 = 归一 projectRoot） */
export type WorktreeSelectionMemo = Map<string, string>

export function createWorktreeSelectionMemo(): WorktreeSelectionMemo {
  return new Map<string, string>()
}

export function entryToDto(
  entry: {
    path: string
    branch: string | null
    detached: boolean
    bare: boolean
  },
  projectRoot: string,
): WorktreeEntryDto {
  return {
    path: entry.path,
    branch: entry.branch,
    worktreeName: worktreeNameOf(entry.path),
    isMain:
      normalizePathForCompare(entry.path) ===
      normalizePathForCompare(projectRoot),
    present: true,
    detached: entry.detached,
    bare: entry.bare,
  }
}

/** list 通道（负结果缓存 → 解析 → 清单读面 present 兑现盘上事实 → workspaceId 随行 + healing） */
export async function listEntries(
  runtime: WorktreeServiceRuntime,
  healing: Healing,
  request: WorktreeListRequest,
): Promise<WorktreeListResult> {
  const { readFaces } = runtime
  const cacheKey = normalizePathForCompare(request.projectRoot)
  const cached = noGitCachedOf(cacheKey)
  if (cached !== undefined) return cached
  const resolution = await runtime.cachedResolve(request.projectRoot)
  if (resolution === null) {
    // 只在 gitWorktree 能力服务在场时缓存负结果（cachedResolve 同判据）：单装装配态
    // 能力经异步探测 provide——探测窗口内的非 git 判定缓存会把「能力未到」冻结成
    // 永久非 git。
    if (runtime.resolveGitWorktree() !== undefined)
      rememberNoGitResult(cacheKey)
    return noGitResult()
  }
  const [entries, dir] = await Promise.all([
    readFaces.listRows(resolution.projectRoot),
    Promise.resolve(runtime.ext().getWorktreeDir(resolution.projectRoot)),
  ])
  // present 兑现盘上事实（bug 4a30b193 UI 面）：git 清单在 prune 前保留已删树陈旧行
  // ——UI 陈旧选中自愈判定源 = existsSync 盘上实存（与重路由活性同源 presentOf）
  const dtos = entries.map((entry) => ({
    ...entryToDto(entry, resolution.projectRoot),
    present: readFaces.presentOf(entry.path),
  }))
  // workspaceId 随行——present 行 resolveByPath 只读解析
  const workspaceIds = await Promise.all(
    dtos.map((dto) =>
      dto.present
        ? healing.resolveWorkspaceId(dto.path)
        : Promise.resolve(undefined),
    ),
  )
  const entriesWithIds = dtos.map((dto, i) => ({
    ...dto,
    workspaceId: workspaceIds[i],
  }))
  healing.healWorkspaceTitles(resolution, entriesWithIds)
  return {
    isGit: true,
    worktreeDir: dir,
    entries: entriesWithIds,
  }
}

/**
 * 点选懒物化：无 workspace 记录的树（git 手建/流程 A 前老树——list resolveByPath
 * 只读解析不物化）点选时点幂等 find-or-create 官方 workspace 记录，客户端拿 id 走
 * 官方 openWorkspace 显式传参。盘上缺席 = 不物化（防幽灵记录）；registry 失败
 * = workspaceId undefined fail-soft（点选链退显示态不阻断）。
 */
export async function ensureWorkspaceLazy(
  runtime: WorktreeServiceRuntime,
  request: WorktreeEnsureWorkspaceRequest,
): Promise<WorktreeEnsureWorkspaceResult> {
  const wsRegistry = runtime.resolveWorkspaceRegistry()
  if (!existsSync(request.path)) return { workspaceId: undefined }
  try {
    const workspace = await wsRegistry.create(
      request.path,
      worktreeNameOf(request.path),
    )
    return { workspaceId: workspace.id }
  } catch (cause) {
    const message = `[git-worktree] workspace 懒物化失败（fail-soft——点选退显示态）：${request.path}：${String(cause)}`
    runtime.warn(message)
    runtime.deps.createDiag?.(message)
    return { workspaceId: undefined }
  }
}

/** create 通道（预铸 ACL → git 建树 → workspace 前移 → 关系落行 → 绑定锚 → 失效出口） */
export async function createTree(
  runtime: WorktreeServiceRuntime,
  rowWrites: WorktreeRowWrites,
  request: WorktreeCreateRequest,
): Promise<WorktreeCreateResult> {
  const { deps, rows } = runtime
  await rows.precastDirAcl(request.path)
  const entry = await (deps.createWorktreeOp ?? createWorktree)(
    request.projectRoot,
    {
      branch: request.branch,
      path: request.path,
      base: request.base,
    },
  )
  const workspaceId = await rows.ensureWorkspaceId(request.path)
  rowWrites.recordWorktreeRow(request.projectRoot, entry.path, workspaceId)
  await rows.notifyWorktreeSetChanged(request.path) // 绑定表失效锚：新树路径即需路由行
  runtime.invalidateCaches(request.projectRoot) // 建树即失效（唯一失效出口——清单缓存同链）
  return {
    entry: { ...entryToDto(entry, request.projectRoot), workspaceId },
  }
}

/** remove 通道（git 删树 → 关系删行 → 绑定锚 → 失效出口） */
export async function removeTree(
  runtime: WorktreeServiceRuntime,
  rowWrites: WorktreeRowWrites,
  request: WorktreeDeleteRequest,
): Promise<WorktreeDeleteResult> {
  const result = await deleteWorktree(
    request.projectRoot,
    request.path,
    async () => true,
  )
  rowWrites.clearWorktreeRow(request.path)
  await runtime.rows.notifyWorktreeSetChanged(request.path) // 绑定表失效锚：被删路径旧行随全量重写即时消失
  runtime.invalidateCaches(request.projectRoot) // 删树即失效（唯一失效出口——清单缓存同链）
  return { removed: result.removed }
}

/** aheadBehind 通道（cwd 纪律：ahead/behind = 树级操作——cwd = 目标 worktree 路径） */
export async function aheadBehindOf(
  runtime: WorktreeServiceRuntime,
  request: WorktreeAheadBehindRequest,
): Promise<WorktreeAheadBehindResult> {
  const entries = await runtime.readFaces.listRows(request.projectRoot)
  const entry = entries.find(
    (row) =>
      normalizePathForCompare(row.path) ===
      normalizePathForCompare(request.path),
  )
  if (entry === undefined || entry.branch === null) return { counts: null }
  // cwd 纪律（审计口径）：ahead/behind = 树级操作——cwd = 目标 worktree 路径
  let probeFailed = false
  const counts = await runtime.readFaces
    .aheadBehindRows(request.projectRoot, request.path, entry.branch)
    .catch((cause: Error) => {
      // 补点：探测失败归 null 与无 upstream 同形——warn + degraded 显式化
      probeFailed = true
      runtime.warn(
        `[git-worktree] worktree-ahead-behind-degraded：ahead/behind 探测失败（fail-soft 归 null）：${request.path}：${String(cause)}`,
      )
      return null
    })
  return probeFailed ? { counts: null, degraded: true } : { counts }
}

/** branches 通道（分支清单 + 默认分支并查——假空集/假 main 显式化 degraded 标记） */
export async function branchesOf(
  runtime: WorktreeServiceRuntime,
  request: WorktreeBranchesRequest,
): Promise<WorktreeBranchesResult> {
  let branchesDegraded = false
  let defaultDegraded = false
  const [branches, fallback] = await Promise.all([
    runtime.git.listBranchesImpl(request.projectRoot).catch((cause: Error) => {
      // 补点：假空集显式化——warn + degraded 标记
      branchesDegraded = true
      runtime.warn(
        `[git-worktree] worktree-branches-degraded：分支清单读取失败（fail-soft 归空清单）：${request.projectRoot}：${String(cause)}`,
      )
      return [] as string[]
    }),
    runtime.git.defaultBranchImpl(request.projectRoot).catch((cause: Error) => {
      // 补点：假 main 显式化——warn + degraded 标记
      defaultDegraded = true
      runtime.warn(
        `[git-worktree] worktree-branches-degraded：默认分支解析失败（fail-soft 归 'main'）：${request.projectRoot}：${String(cause)}`,
      )
      return 'main'
    }),
  ])
  return {
    branches,
    defaultBranch: fallback,
    ...(branchesDegraded || defaultDegraded
      ? {
          degraded: {
            ...(branchesDegraded ? { branches: true } : {}),
            ...(defaultDegraded ? { defaultBranch: true } : {}),
          },
        }
      : {}),
  }
}

/** checks 通道（status + 清单 + aheadBehind 三源并查 + attachedSessions——degraded 显式化） */
export async function checksOf(
  runtime: WorktreeServiceRuntime,
  healing: Healing,
  request: WorktreeChecksRequest,
): Promise<WorktreeChecksResult> {
  let statusDegraded = false
  let aheadDegraded = false
  const [status, entries, attachedSessions] = await Promise.all([
    runtime.git.worktreeStatusImpl(request.path).catch((cause: Error) => {
      // 补点：假 0 显式化——warn + degraded 标记
      statusDegraded = true
      runtime.warn(
        `[git-worktree] worktree-checks-degraded：status 探测失败（fail-soft 归 dirtyCount 0）：${request.path}：${String(cause)}`,
      )
      return { dirtyCount: 0 }
    }),
    runtime.readFaces.listRows(request.projectRoot).catch((cause: Error) => {
      aheadDegraded = true
      runtime.warn(
        `[git-worktree] worktree-checks-degraded：worktree 清单读取失败（fail-soft 归空集）：${request.projectRoot}：${String(cause)}`,
      )
      return [] as Awaited<ReturnType<typeof listWorktrees>>
    }),
    healing.attachedSessionsOf(request.path),
  ])
  const entry = entries.find(
    (row) =>
      normalizePathForCompare(row.path) ===
      normalizePathForCompare(request.path),
  )
  let ahead: { ahead: number; behind: number } | null = null
  if (entry?.branch !== undefined && entry?.branch !== null) {
    // cwd 纪律（审计口径）：ahead/behind = 树级操作——cwd = 目标 worktree 路径
    ahead = await runtime.readFaces
      .aheadBehindRows(request.projectRoot, request.path, entry.branch)
      .catch((cause: Error) => {
        // 补点：ahead 探测失败假 0 显式化
        aheadDegraded = true
        runtime.warn(
          `[git-worktree] worktree-checks-degraded：ahead/behind 探测失败（fail-soft 归 aheadCount 0）：${request.path}：${String(cause)}`,
        )
        return null
      })
  }
  return {
    dirtyCount: status.dirtyCount,
    aheadCount: ahead?.ahead ?? 0,
    attachedSessions,
    ...(statusDegraded || aheadDegraded
      ? {
          degraded: {
            ...(statusDegraded ? { dirtyCount: true } : {}),
            ...(aheadDegraded ? { aheadCount: true } : {}),
          },
        }
      : {}),
  }
}

/** select 通道（host 唯一事实源写入——空路径 = 记忆摘除） */
export function selectTree(
  selection: WorktreeSelectionMemo,
  request: WorktreeSelectRequest,
): WorktreeSelectResult {
  const key = normalizePathForCompare(request.projectRoot)
  if (request.path === undefined || request.path === '') selection.delete(key)
  else selection.set(key, request.path)
  return { ok: true }
}

// 选中态读镜像（host 唯一事实源——chip 回填正门）。
// 无活性检查：读取是显示层消费（陈旧选中由 web 陈旧自愈 + consult 摘除各自兜底）。
export function selectedTree(
  selection: WorktreeSelectionMemo,
  request: { readonly projectRoot: string },
): { readonly path?: string } {
  return {
    path: selection.get(normalizePathForCompare(request.projectRoot)),
  }
}

/** RPC 通道方法装配（每方法一步骤函数委托——本装配函数保持薄壳） */
export function createWorktreeMethods(
  runtime: WorktreeServiceRuntime,
  healing: Healing,
  rowWrites: WorktreeRowWrites,
): Pick<
  WorktreeRpcServiceWithSendGuardSeal,
  | 'list'
  | 'ensureWorkspace'
  | 'create'
  | 'remove'
  | 'aheadBehind'
  | 'branches'
  | 'checks'
  | 'select'
  | 'selected'
> {
  const selection = createWorktreeSelectionMemo()
  return {
    async list(request) {
      return listEntries(runtime, healing, request)
    },
    ensureWorkspace(request) {
      return ensureWorkspaceLazy(runtime, request)
    },
    create(request) {
      return createTree(runtime, rowWrites, request)
    },
    async remove(request) {
      return removeTree(runtime, rowWrites, request)
    },
    async aheadBehind(request) {
      return aheadBehindOf(runtime, request)
    },
    async branches(request) {
      return branchesOf(runtime, request)
    },
    async checks(request) {
      return checksOf(runtime, healing, request)
    },
    async select(request) {
      return selectTree(selection, request)
    },
    async selected(request) {
      return selectedTree(selection, request)
    },
  }
}
