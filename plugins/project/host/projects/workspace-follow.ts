// workspace-follow——host 半场 workspace 域 domain/changed 事件跟随（sidebar-official
// Goal 4 处置单态裁决 2026-12-02：官方删除 → 删对应 projects 行，降级可恢复推迟 M2）。
// 事件源 = 官方 cordis 'domain/changed'（dsh-storage-domain lib/types/events.d.ts
// DomainChanged——domain/table/key/operation/value），过滤口径与官方 feed.js:83 同款：
// domain === 'workspace' 且 table !== ''（官方删除附带 table='' 全局 put 不落本域）。
// deleted：走插件自有 repo（ProjectsRepo/WorkspacesRepo——共库 forge.db 直写 SQL 白名单位，
// 去 core 委托退役 2026-12-05：core forgeProjects 服务键零消费，数据源单源自有库），
// 删前 emitDiag 留痕整行（lib-diag，禁 console）；行已不存在视为已收敛不抛错（B13），
// 善后动作抛错 fail-soft 不阻断官方操作（B12）。
// put（官方改名双向同步 B10/B11）：事件侧自持 last-known registry.title 快照做 diff，
// 快照基线 = 订阅建立时 registry.list() 全量（primeRenameSnapshot）；回声抑制双门 =
// title ≠ 快照 且 ≠ projects.name 才直写 SQL 回写 projects.name（不走 updateProject——
// 避免其 alignWorkspaceTitle 链回环触发 setTitle 回声），回写后同步快照；既有
// projects.name→registry.title 单向链保留（forge 侧三写者均经门 2 拦回声）。
// 载荷入口 schema 校验取型（外部无类型入口纪律）：官方形状由契约测试
// tests/contract/pin-domain-changed-payload.test.ts 锚定漂移；put value = 官方
// WorkspaceRecord {path,title,sessionIds,createdAt,updatedAt} 的 title 窄切片（loose 收键）。
import { existsSync } from 'node:fs'
import { canonicalizePath } from '@dsh-forge/lib-path'
import { emitDiagOrFallback } from '@dsh-forge/lib-diag'
import type { DiagEventPayload } from '@dsh-forge/lib-diag'
import { z } from 'zod'
import type { ProjectsRepo, WorkspacesRepo } from '../db/repositories/index.js'

type DiagPayload = Omit<DiagEventPayload, 'process'>

/**
 * put 载荷消费切片 schema（官方 WorkspaceRecord 窄切片——loose 收键，其余 table 记录形状放行）。
 */
const workspaceRecordSliceSchema = z.looseObject({
  path: z.string().optional(),
  title: z.string().optional(),
  sessionIds: z.array(z.string()).optional(),
})

/** put 载荷消费切片（schema 校验取型）。 */
export type WorkspaceRecordSlice = z.output<typeof workspaceRecordSliceSchema>

/**
 * 官方 `domain/changed` 载荷 schema（events.d.ts DomainChanged 形状——契约测试锚定；
 * 校验不过 = 入口失败路径丢弃留痕）。
 */
export const domainChangedEventSchema = z.looseObject({
  domain: z.string(),
  table: z.string(),
  key: z.string(),
  operation: z.enum(['put', 'deleted']),
  value: workspaceRecordSliceSchema.optional(),
})
export type DomainChangedEvent = z.output<typeof domainChangedEventSchema>

/**
 * registry 消费窄面（改名回写快照基线源 + 级联识别/守卫快照源）——官方 workspaceRegistry
 * 的 list 投影（registry-adapter ProjectRegistryPort 同形子集；缺席 = 快照留空 + warn 诊断）。
 * sessionIds = 官方 durable 挂账集（守卫②候选集——非空闲口径经 SessionIdleProbeFace
 * 现证；put 载荷 WorkspaceRecord.sessionIds 同形）。
 */
export interface FollowRegistryFace {
  list(): Promise<
    readonly {
      readonly workspaceId: string
      readonly title: string
      readonly wsPath?: string
      readonly sessionIds?: readonly string[]
    }[]
  >
}

/**
 * worktree 级联删除执行面（Goal 4 级联真删——bug 702f9f11）。Git 执行归 worktrees 域
 * 既有面（worktree-ops.deleteWorktree 投影：结构化 argv、显式 cwd、超时，禁 shell，
 * `git worktree remove` **非 force**）；本面为封闭动词集——零 branch 删除、零会话删除
 * （守卫③④结构性成立）。dsh-forge 语境终态投影：成功/ENOENT → 成员关系行删净
 * （= diskCleanup completed + 移出管理——本仓 worktree 清单为 git 推导无持久记录，
 * 缓存失效经 onRemoved 锚交 worktrees 域唯一失效出口）；失败 → 行保留 = 「目录残留」
 * 标记（重入可再收敛，与对账径同终态）；绑定转 detached = 会话 cwd 指向已删目录的
 * 推导事实（官方已归未分组，零写入面）。
 */
export interface WorktreeCascadeFace {
  /** `git worktree remove <path>`（非 force）执行面——cwd = 项目主检出。 */
  removeWorktree(input: {
    readonly cwd: string
    readonly path: string
  }): Promise<void>
  /** 目录在场探测缝（缺省 existsSync——测试注入桩）。 */
  pathPresent?(wsPath: string): boolean
  /** 客户端提示上报缝（worktreeNotifications 等价——失败/跳过提示）。 */
  notify?(notice: {
    readonly kind: 'worktree-directory-residual' | 'worktree-live-session-skip'
    readonly wsPath: string
    readonly message: string
  }): void
  /** 移出管理锚（成功后调用——worktrees 域清单/解析缓存失效）。 */
  onRemoved?(projectRoot: string): void
}

/**
 * worktree 路径反查面（bug 7cffdf64 识别真源——porcelain 现查）：workspaceId 在 registry
 * deleted 时点已不在，唯一在世判据 = 快照路径 + `git worktree list --porcelain` 反查
 * （生产装配 = index.ts resolveMainCheckoutRoot/lib-path 单源）。kind=worktree → 级联；
 * kind=main → 主检出（归 core/main 行径，零级联）；undefined = 非 git / 不在清单。
 */
export interface WorktreePathResolverFace {
  resolve(
    wsPath: string,
  ): Promise<
    | { readonly kind: 'worktree'; readonly projectRoot: string }
    | { readonly kind: 'main'; readonly projectRoot: string }
    | undefined
  >
}

/**
 * 会话空闲探针面（守卫②「非空闲」口径——主会话裁决 2026-12-05）：读缝 = 官方
 * sessionPersistence.open(id,'read') 读句柄（worktrees 域 seal/header 切片同径）。
 * 非空闲 = 已有用户/助手消息（user/message / assistant/message surface 事件在场——
 * 回合执行中必已落 user/message，两支同覆盖）；官方自动建会话即追加 permission/preset
 * 等预设事件（0.58.12 实机定谳），预设事件不算消息。返回 undefined = 读面缺席/读
 * 失败/形状劣形（保守视为非空闲——AGENTS 1.6 缺席保守）。
 */
export interface SessionIdleProbeFace {
  hasEvents(sessionId: string): Promise<boolean | undefined>
}

export interface WorkspaceFollowDeps {
  readonly projects: ProjectsRepo
  readonly workspaces: WorkspacesRepo
  /** 诊断发射缝（emitDiagOrFallback 桥接——缺席按级 console 兜底，诊断不静默）。 */
  readonly onDiag?: ((payload: DiagPayload) => void) | undefined
  /** registry 惰性现查闭包（每个消费点调用期求值——服务可中途装卸，禁 memoize）。 */
  readonly registry?: (() => FollowRegistryFace | undefined) | undefined
  /**
   * worktree 级联删除执行面惰性现查闭包（Goal 4——每个消费点调用期求值，禁 memoize；
   * 缺席/劣形 = undefined → 成员行保留 + warn 留痕，零级联）。
   */
  readonly worktreeCascade?: (() => WorktreeCascadeFace | undefined) | undefined
  /**
   * worktree 路径反查面惰性现查闭包（bug 7cffdf64——每个消费点调用期求值，禁 memoize；
   * 缺席 = 识别判据缺位 → warn 留痕，不再静默）。
   */
  readonly worktreePathResolver?:
    | (() => WorktreePathResolverFace | undefined)
    | undefined
  /**
   * 会话空闲探针惰性现查闭包（守卫②「非空闲」口径——每个消费点调用期求值，禁 memoize；
   * 缺席/劣形 = undefined → 挂账集非空时保守视为非空闲、跳过删除并留痕）。
   */
  readonly sessionIdleProbe?:
    | (() => SessionIdleProbeFace | undefined)
    | undefined
}

/** put 载荷 title 切片（官方 WorkspaceRecord.title——schema 取型直读）。 */
export function putTitleOf(
  value: WorkspaceRecordSlice | undefined,
): string | undefined {
  return value?.title
}

/**
 * put 载荷 path 切片（官方 WorkspaceRecord.path——级联识别快照源；'' = 缺席）。
 */
export function putPathOf(
  value: WorkspaceRecordSlice | undefined,
): string | undefined {
  const path = value?.path
  return path !== undefined && path !== '' ? path : undefined
}

/** put 载荷 sessionIds 切片（守卫②「运行中会话」快照源——空串剔除）。 */
export function putSessionIdsOf(
  value: WorkspaceRecordSlice | undefined,
): readonly string[] {
  return (value?.sessionIds ?? []).filter((id) => id !== '')
}

/**
 * 改名跟随自持状态：last-known registry.title 快照（订阅建立时 registry.list() 全量）
 * + 路径/挂账会话快照（bug 7cffdf64 级联识别与守卫②源）
 * + 就绪门（快照基线尚未落定时 put 改名处置延迟跳过——防基线竞态误写）。
 */
export interface RenameFollowState {
  readonly titles: Map<string, string>
  /** workspaceId → last-known 路径快照（bug 7cffdf64 级联识别判据源——prime 基线 + put 增量） */
  readonly paths: Map<string, string>
  /** workspaceId → last-known 挂账会话集（守卫②候选集源——prime 基线 + put 增量） */
  readonly sessions: Map<string, readonly string[]>
  primed: boolean
}

export function createRenameFollowState(): RenameFollowState {
  return {
    titles: new Map(),
    paths: new Map(),
    sessions: new Map(),
    primed: false,
  }
}

/**
 * 快照基线落定（订阅建立时 registry.list() 全量）——registry 缺席/读失败 fail-soft
 * （warn 留痕、快照留空）；无论成败基线终态落定（primed 翻 true，put 处置放行）。
 */
export async function primeRenameSnapshot(
  deps: WorkspaceFollowDeps,
  state: RenameFollowState,
): Promise<void> {
  try {
    const registry = deps.registry?.()
    if (registry === undefined) {
      emitDiagOrFallback(deps.onDiag, {
        level: 'warn',
        event: 'workspace-follow-snapshot-absent',
        message:
          'registry face 缺席——改名快照基线留空（回写双门仅剩 projects.name 门）',
      })
      return
    }
    for (const entry of await registry.list()) {
      state.titles.set(entry.workspaceId, entry.title)
      if (typeof entry.wsPath === 'string' && entry.wsPath !== '')
        state.paths.set(entry.workspaceId, entry.wsPath)
      if (entry.sessionIds !== undefined)
        state.sessions.set(entry.workspaceId, entry.sessionIds)
    }
  } catch (cause) {
    emitDiagOrFallback(deps.onDiag, {
      level: 'warn',
      event: 'workspace-follow-snapshot-failed',
      message: `改名快照基线读取失败（fail-soft，快照留空）：${String(cause)}`,
    })
  } finally {
    state.primed = true
  }
}

/** 过滤谓词（官方 feed.js:83 同款——domain==='workspace' 且 table!==''）。 */
export function shouldFollowWorkspaceChange(
  event: DomainChangedEvent,
): boolean {
  return event.domain === 'workspace' && event.table !== ''
}

/**
 * domain/changed 事件纯 handler——deleted → 删行善后；put → 官方改名回写（B10/B11）。
 * 永不抛（B12 fail-soft——善后动作失败经 emitDiag error 留痕）。
 */
export async function handleWorkspaceChanged(
  deps: WorkspaceFollowDeps,
  event: DomainChangedEvent,
  rename?: RenameFollowState | undefined,
): Promise<void> {
  if (!shouldFollowWorkspaceChange(event)) return
  if (event.operation === 'deleted') {
    rename?.titles.delete(event.key)
    await followWorkspaceDeleted(deps, event.key, rename)
    return
  }
  await followWorkspacePut(deps, rename, event.key, event.value)
}

/**
 * deleted 处置（单一路径——自有 repo 分表径）：行不在 = 已收敛不抛错（B13）；善后动作
 * 抛错 fail-soft（B12）不阻断官方操作。
 */
async function followWorkspaceDeleted(
  deps: WorkspaceFollowDeps,
  workspaceId: string,
  rename?: RenameFollowState | undefined,
): Promise<void> {
  try {
    const main = deps.workspaces.getMainByWorkspaceId(workspaceId)
    if (main !== undefined) {
      const row = deps.projects.get(main.projectId)
      if (row !== undefined) {
        emitDiagOrFallback(deps.onDiag, {
          level: 'info',
          event: 'workspace-follow-delete',
          message: `官方 workspace 删除——级联删 projects 行（整行留痕）：${JSON.stringify(row)}`,
          projectId: row.id,
        })
        deps.projects.delete(row.id)
      }
      deps.workspaces.deleteByProject(main.projectId)
      return
    }
    // Goal 4（bug 7cffdf64 生产真源版）：识别判据不再依赖 project_workspaces 成员行
    // （M7：生产零写入——旧判据生产恒假，B13 静默吞观测）。改挂 put/registry-list
    // 路径快照 + porcelain 现查反查；识别不到 = warn 留痕不再静默。
    await followWorktreeByPath(deps, rename, workspaceId)
  } catch (cause) {
    // B12：善后动作抛错 fail-soft 不阻断官方操作——error 级 emitDiag 留痕，下次启动
    // 对账收敛同一终态（reconcile 径同终态单源裁决 §4.3）。
    emitDiagOrFallback(deps.onDiag, {
      level: 'error',
      event: 'workspace-follow-delete-failed',
      message: `workspace 删除级联删行失败（fail-soft，待下次启动对账收敛）：${String(cause)}`,
    })
  }
}

/**
 * worktree 级联识别径（bug 7cffdf64 生产真源版）：workspaceId 在 registry deleted 时点已
 * 不在，唯一生产可达判据 = last-known 路径快照（prime 基线 registry.list + put 增量）+
 * porcelain 现查反查归属。识别不到（快照缺席 / 反查面缺席 / 非 git、不在清单）= warn
 * 留痕不再静默（B13 静默吞观测收口）；kind=main = 主检出径归 core/main 行径（零级联）。
 */
async function followWorktreeByPath(
  deps: WorkspaceFollowDeps,
  rename: RenameFollowState | undefined,
  workspaceId: string,
): Promise<void> {
  const wsPath = rename?.paths.get(workspaceId)
  const resolver = deps.worktreePathResolver?.()
  if (
    wsPath === undefined ||
    resolver === undefined ||
    typeof resolver.resolve !== 'function'
  ) {
    emitDiagOrFallback(deps.onDiag, {
      level: 'warn',
      event: 'workspace-follow-delete-unresolved',
      message: `worktree workspace 删除——识别判据缺位（路径快照${wsPath === undefined ? '缺席' : '在场'}、porcelain 反查面${resolver === undefined ? '缺席' : '劣形'}）：workspace=${workspaceId} path=${wsPath ?? '<unknown>'}`,
    })
    return
  }
  const resolution = await resolver.resolve(wsPath)
  if (resolution === undefined) {
    emitDiagOrFallback(deps.onDiag, {
      level: 'warn',
      event: 'workspace-follow-delete-unresolved',
      message: `worktree workspace 删除——porcelain 反查未命中（非 git 或不在 worktree 清单，零级联）：workspace=${workspaceId} path=${wsPath}`,
    })
    return
  }
  if (resolution.kind === 'main') return // 主检出——归 core/main 行径，零级联零 warn
  await cascadeWorktree(
    deps,
    wsPath,
    resolution.projectRoot,
    rename?.sessions.get(workspaceId) ?? [],
  )
}

/**
 * 挂账集空闲裁决（守卫②「非空闲」口径）：探针面缺席/劣形或任一会话状态不可证 =
 * 'unknown'（保守非空闲）；任一会话有事件 = 'active'；全空 = 'idle'（仅空会话放行级联）。
 * 逐会话 try/catch fail-soft（读失败不炸级联链）。
 */
async function boundSessionsIdleVerdict(
  deps: WorkspaceFollowDeps,
  sessionIds: readonly string[],
): Promise<{
  verdict: 'idle' | 'active' | 'unknown'
  cause?: string
  probes?: string
}> {
  const probe = deps.sessionIdleProbe?.()
  if (probe === undefined || typeof probe.hasEvents !== 'function')
    return { verdict: 'unknown', cause: 'probe-face-absent' }
  let sawActive = false
  const probes: string[] = []
  for (const sessionId of sessionIds) {
    let has: boolean | undefined
    try {
      has = await probe.hasEvents(sessionId)
    } catch (cause) {
      return {
        verdict: 'unknown',
        cause: `read-failed:${String(cause)}`,
        probes: probes.join(','),
      }
    }
    probes.push(
      `${sessionId}=${has === undefined ? 'unknown' : has ? 'events' : 'empty'}`,
    )
    if (has === undefined)
      return {
        verdict: 'unknown',
        cause: `probe-undefined:${sessionId}`,
        probes: probes.join(','),
      }
    if (has) sawActive = true
  }
  return { verdict: sawActive ? 'active' : 'idle', probes: probes.join(',') }
}

/**
 * worktree 级联真删（Goal 4——spec §2.4 守卫序；bug 7cffdf64 后入参 = 快照路径 + 主检出
 * 根 + 挂账会话快照，识别判据不再经成员行）：
 * ① 目录 ENOENT → 视为已清理仅标记（成员行清账幂等——生产零行，不执行 Git）；
 * ② 挂账集非空时按「非空闲」口径裁决（主会话裁决 2026-12-05——官方删除 desc 自述空会话
 *    保留并归未分组，不拦级联）：存在非空闲会话（已有用户/助手消息，或状态不可证）→
 *    跳过删除、目录保留、提示；全为空会话（自动创建的 header-only 会话）→ 照常级联；
 * ③ `git worktree remove`（非 force）失败/抛错 → 不 force、目录保留
 *    （「目录残留」标记——重入可再收敛）、error 留痕 + notify 提示；
 * ④ 成功 → 成员行清账 + onRemoved 缓存失效锚；分支保留、会话不删
 *    （执行面封闭动词集——WorktreeCascadeFace 结构性成立）。全程 fail-soft（B12）。
 */
async function cascadeWorktree(
  deps: WorkspaceFollowDeps,
  wsPath: string,
  projectRoot: string,
  boundSessions: readonly string[],
): Promise<void> {
  const cascade = deps.worktreeCascade?.()
  if (cascade === undefined || typeof cascade.removeWorktree !== 'function') {
    // 执行面缺席（单装/未装配 Git 面）——目录残留保守态：行保留 + warn 留痕，零级联
    emitDiagOrFallback(deps.onDiag, {
      level: 'warn',
      event: 'workspace-follow-worktree-cascade-absent',
      message: `worktree 成员 workspace 删除——级联执行面缺席（保守保留目录与成员行）：${wsPath}`,
    })
    return
  }
  const present = cascade.pathPresent?.(wsPath) ?? existsSync(wsPath)
  if (!present) {
    // 守卫①前奏：目录 ENOENT → 视为已清理仅标记（不执行 Git）。
    // 删行口径与创建落行同一 canonicalizePath（此处目录已不在，恒 identity——精确串匹配）。
    deps.workspaces.deleteByWsPath(canonicalizePath(wsPath))
    cascade.onRemoved?.(projectRoot)
    emitDiagOrFallback(deps.onDiag, {
      level: 'info',
      event: 'workspace-follow-worktree-cleaned',
      message: `worktree 目录 ENOENT——视为已清理仅标记（成员行移出管理，零 Git 执行）：${wsPath}`,
    })
    return
  }
  if (boundSessions.length > 0) {
    const { verdict, cause, probes } = await boundSessionsIdleVerdict(
      deps,
      boundSessions,
    )
    if (verdict !== 'idle') {
      // 守卫②（非空闲口径）：存在非空闲会话，或状态不可证（保守视为非空闲）→
      // 跳过删除、目录保留、提示；仅空会话（官方自动创建的 header-only 会话）放行级联
      const unverifiable = verdict === 'unknown'
      emitDiagOrFallback(deps.onDiag, {
        level: 'warn',
        event: unverifiable
          ? 'workspace-follow-worktree-session-state-unknown'
          : 'workspace-follow-worktree-live-session',
        message: unverifiable
          ? `worktree 会话空闲状态不可证（空闲探针缺席/读失败，保守视为非空闲；cause=${cause ?? 'n/a'}）——跳过删除、目录保留：${wsPath}`
          : `worktree 有非空闲会话（${boundSessions.length} 席：${probes ?? 'n/a'}）——跳过删除、目录保留：${wsPath}`,
      })
      cascade.notify?.({
        kind: 'worktree-live-session-skip',
        wsPath,
        message: unverifiable
          ? `worktree 会话状态无法确认，已跳过删除（目录保留）：${wsPath}`
          : `worktree 有非空闲会话，已跳过删除（目录保留）：${wsPath}`,
      })
      return
    }
  }
  try {
    await cascade.removeWorktree({ cwd: projectRoot, path: wsPath })
    // 删行口径与创建落行同一 canonicalizePath（目录已删，恒 identity——精确串匹配）
    deps.workspaces.deleteByWsPath(canonicalizePath(wsPath))
    cascade.onRemoved?.(projectRoot)
    emitDiagOrFallback(deps.onDiag, {
      level: 'info',
      event: 'workspace-follow-worktree-removed',
      message: `git worktree remove 成功（非 force）——成员行移出管理、缓存失效：${wsPath}`,
    })
  } catch (cause) {
    // 守卫①：remove 失败/工作区脏 → 不 force、目录保留、行保留（目录残留标记）
    emitDiagOrFallback(deps.onDiag, {
      level: 'error',
      event: 'workspace-follow-worktree-remove-failed',
      message: `git worktree remove 失败（不 force，目录保留为残留态，重入可再收敛）：${wsPath}：${String(cause)}`,
    })
    cascade.notify?.({
      kind: 'worktree-directory-residual',
      wsPath,
      message: `worktree 目录删除失败（有未提交改动或 Git 拒绝），目录已保留：${wsPath}`,
    })
  }
}

/**
 * put 处置（官方改名双向同步；单一路径）：回声抑制双门语义不变（title ≠ 快照 且
 * ≠ projects.name 才回写）。直写 SQL 回写（不走 updateProject——避免其
 * alignWorkspaceTitle 链回环触发 setTitle 回声）。基线未就绪延迟跳过——防基线竞态
 * 把回声误判为真实改名。全程 fail-soft（B12 同语义）。
 */
async function followWorkspacePut(
  deps: WorkspaceFollowDeps,
  rename: RenameFollowState | undefined,
  workspaceId: string,
  value: WorkspaceRecordSlice | undefined,
): Promise<void> {
  if (rename === undefined) return
  // bug 7cffdf64：路径/挂账快照增量先落（不设 primed 门——记录零回声风险，关闭基线竞态丢快照）
  const path = putPathOf(value)
  if (path !== undefined) rename.paths.set(workspaceId, path)
  rename.sessions.set(workspaceId, putSessionIdsOf(value))
  if (!rename.primed) return
  const title = putTitleOf(value)
  if (title === undefined) return
  try {
    const main = deps.workspaces.getMainByWorkspaceId(workspaceId)
    if (main === undefined) return // 未注册 workspace（官方自管域）——零动作
    const row = deps.projects.get(main.projectId)
    if (row === undefined) return
    const snapshot = rename.titles.get(workspaceId)
    // 门 1：=快照 → 基线内已知值，非改名——跳过
    if (snapshot !== undefined && title === snapshot) return
    // 门 2：=projects.name → forge 侧写者（register/update/reconcile 三写者）回声——
    // 同步快照自愈后跳过（既有 projects.name→registry.title 单向链零回归）
    if (title === row.title) {
      rename.titles.set(workspaceId, title)
      return
    }
    // 双门皆过 → 真实官方改名：直写 SQL 回写（不走 updateProject）+ 快照同步
    deps.projects.updateTitle(row.id, title, new Date().toISOString())
    rename.titles.set(workspaceId, title)
    emitDiagOrFallback(deps.onDiag, {
      level: 'info',
      event: 'workspace-follow-rename',
      message: `官方 workspace 改名——回写 projects.name（project=${row.id}）：${JSON.stringify(row.title)} → ${JSON.stringify(title)}`,
      projectId: row.id,
    })
  } catch (cause) {
    emitDiagOrFallback(deps.onDiag, {
      level: 'error',
      event: 'workspace-follow-rename-failed',
      message: `官方改名回写 projects.name 失败（fail-soft）：workspace=${workspaceId} title=${JSON.stringify(putTitleOf(value))} cause=${String(cause)}`,
    })
  }
}

/** cordis ctx 事件订阅窄面（host-side.ts ctx.on 用法先例同径——撤销器随 fiber 级联）。 */
interface FollowCtxFace {
  readonly on?: (
    event: string,
    handler: (change: DomainChangedEvent) => void,
  ) => (() => void) | undefined
}

/**
 * 装配缝：订阅官方 'domain/changed'（与官方插件同 cordis 事件总线），返回撤销器随
 * 插件 fiber 级联。订阅登记失败 fail-soft = undefined（零订阅，不阻载）。
 * 显式传入 rename 状态时（测试缝）由调用方负责 primeRenameSnapshot；缺省自建状态并
 * 以 registry.list() 全量落定基线（订阅建立时点）。显式传入时不再自动 prime——快照
 * 基线时点唯一（调用方 prime 即订阅建立时点）。
 */
export function attachWorkspaceFollow(
  ctx: FollowCtxFace,
  deps: WorkspaceFollowDeps,
  rename?: RenameFollowState | undefined,
): (() => void) | undefined {
  try {
    const state = rename ?? createRenameFollowState()
    if (rename === undefined) void primeRenameSnapshot(deps, state)
    const off = ctx.on?.('domain/changed', (change) => {
      const parsed = domainChangedEventSchema.safeParse(change)
      if (!parsed.success) {
        // 入口失败路径：载荷劣形 = 丢弃留痕（warn 级，不进域处置链）
        emitDiagOrFallback(deps.onDiag, {
          level: 'warn',
          event: 'workspace-follow-payload-invalid',
          message: `domain/changed 载荷 schema 校验不过（丢弃留痕）：${parsed.error.issues
            .map((issue) => `${issue.path.join('.')}: ${issue.message}`)
            .join('; ')}`,
        })
        return
      }
      void handleWorkspaceChanged(deps, parsed.data, state)
    })
    return off
  } catch (cause) {
    // 订阅登记失败 fail-soft = undefined（零订阅，不阻载）——但诊断不静默（AGENTS §7）
    emitDiagOrFallback(deps.onDiag, {
      level: 'warn',
      event: 'workspace-follow-attach-failed',
      message: `domain/changed 订阅登记失败（fail-soft 零订阅，不阻载）：${String(cause)}`,
    })
    return undefined
  }
}
