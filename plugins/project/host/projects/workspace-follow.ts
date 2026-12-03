// workspace-follow——host 半场 workspace 域 domain/changed 事件跟随（sidebar-official
// Goal 4 处置单态裁决 2026-12-02：官方删除 → 删对应 projects 行，降级可恢复推迟 M2）。
// 事件源 = 官方 cordis 'domain/changed'（dsh-storage-domain lib/types/events.d.ts
// DomainChanged——domain/table/key/operation/value），过滤口径与官方 feed.js:83 同款：
// domain === 'workspace' 且 table !== ''（官方删除附带 table='' 全局 put 不落本域）。
// deleted：删行经插件自有 repo（ProjectsRepo/WorkspacesRepo——共库 forge.db 直写 SQL 白名单位），
// 删前 emitDiag 留痕整行（lib-diag，禁 console）；行已不存在视为已收敛不抛错（B13），
// 善后动作抛错 fail-soft 不阻断官方操作（B12）。
// put（官方改名双向同步 B10/B11）：事件侧自持 last-known registry.title 快照做 diff，
// 快照基线 = 订阅建立时 registry.list() 全量（primeRenameSnapshot）；回声抑制双门 =
// title ≠ 快照 且 ≠ projects.name 才直写 SQL 回写 projects.name（不走 updateProject——
// 避免其 alignWorkspaceTitle 链回环触发 setTitle 回声），回写后同步快照；既有
// projects.name→registry.title 单向链保留（forge 侧三写者均经门 2 拦回声）。
// 载荷窄类型本地声明（升版漂移面——契约测试 tests/contract/pin-domain-changed-payload.test.ts
// 喂官方形状锚定；put value = 官方 WorkspaceRecord {path,title,sessionIds,createdAt,updatedAt}
// 的 title 窄切片）。
import { emitDiagOrFallback } from '@dsh-forge/lib-diag'
import type { DiagEventPayload } from '@dsh-forge/lib-diag'
import type { ProjectsRepo, WorkspacesRepo } from '../db/repositories/index.js'

type DiagPayload = Omit<DiagEventPayload, 'process'>

/** 官方 `domain/changed` 载荷消费切片（窄结构本地声明——升版漂移面，契约测试锚定）。 */
export interface DomainChangedEvent {
  readonly domain: string
  /** 官方口径：`''` = 全局单例写（非本域过滤面）。 */
  readonly table: string
  readonly key: string
  readonly operation: 'put' | 'deleted'
  readonly value?: unknown
}

/**
 * registry 消费窄面（改名回写快照基线源）——官方 workspaceRegistry 的 list 投影
 * （registry-adapter ProjectRegistryPort 同形子集；缺席 = 快照留空 + warn 诊断）。
 */
export interface FollowRegistryFace {
  list(): Promise<readonly { readonly workspaceId: string; readonly title: string }[]>
}

export interface WorkspaceFollowDeps {
  readonly projects: ProjectsRepo
  readonly workspaces: WorkspacesRepo
  /** 诊断发射缝（emitDiagOrFallback 桥接——缺席按级 console 兜底，诊断不静默）。 */
  readonly onDiag?: ((payload: DiagPayload) => void) | undefined
  /** registry 惰性现查闭包（每个消费点调用期求值——服务可中途装卸，禁 memoize）。 */
  readonly registry?: (() => FollowRegistryFace | undefined) | undefined
}

/**
 * put 载荷 title 窄切片提取（官方 WorkspaceRecord {path,title,sessionIds,...}——
 * 只取 title；形状漂移由契约测试锚定）。
 */
export function putTitleOf(value: unknown): string | undefined {
  if (value === null || typeof value !== 'object') return undefined
  const title = (value as { title?: unknown }).title
  return typeof title === 'string' ? title : undefined
}

/**
 * 改名跟随自持状态：last-known registry.title 快照（订阅建立时 registry.list() 全量）
 * + 就绪门（快照基线尚未落定时 put 改名处置延迟跳过——防基线竞态误写）。
 */
export interface RenameFollowState {
  readonly titles: Map<string, string>
  primed: boolean
}

export function createRenameFollowState(): RenameFollowState {
  return { titles: new Map(), primed: false }
}

/**
 * 快照基线落定（订阅建立时 registry.list() 全量）——registry 缺席/读失败 fail-soft
 * （warn 留痕、快照留空）；无论成败基线终态落定（primed 翻 true，put 处置放行）。
 */
export async function primeRenameSnapshot(deps: WorkspaceFollowDeps, state: RenameFollowState): Promise<void> {
  try {
    const registry = deps.registry?.()
    if (registry === undefined) {
      emitDiagOrFallback(deps.onDiag, {
        level: 'warn',
        event: 'workspace-follow-snapshot-absent',
        message: 'registry face 缺席——改名快照基线留空（回写双门仅剩 projects.name 门）',
      })
      return
    }
    for (const entry of await registry.list()) state.titles.set(entry.workspaceId, entry.title)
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
export function shouldFollowWorkspaceChange(event: DomainChangedEvent): boolean {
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
    followWorkspaceDeleted(deps, event.key)
    return
  }
  followWorkspacePut(deps, rename, event.key, event.value)
}

/** deleted 处置单态：删对应 projects 行 + 关系行（删前 emitDiag 留痕整行）。 */
function followWorkspaceDeleted(deps: WorkspaceFollowDeps, workspaceId: string): void {
  try {
    const main = deps.workspaces.getMainByWorkspaceId(workspaceId)
    // B13：行已不存在（与 core 对账径交错收敛）——视为已收敛，零动作零抛错。
    if (main === undefined) return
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
 * put 处置（官方改名双向同步）：回声抑制双门（title ≠ 快照 且 ≠ projects.name）才
 * 直写 SQL 回写 projects.name（不走 updateProject——避免 alignWorkspaceTitle 回环），
 * 回写后同步快照；门 2 拦截（forge 侧写者回声）时同步快照自愈。基线未就绪（primed
 * 未翻 true）延迟跳过——防基线竞态把回声误判为真实改名。全程 fail-soft（B12 同语义）。
 */
function followWorkspacePut(
  deps: WorkspaceFollowDeps,
  rename: RenameFollowState | undefined,
  workspaceId: string,
  value: unknown,
): void {
  if (rename === undefined || !rename.primed) return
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

/** cordis ctx 事件订阅窄面（host-side.ts:178-186 ctx.on 用法先例同径）。 */
interface FollowCtxFace {
  readonly on?: (event: string, handler: (change: unknown) => unknown) => unknown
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
    const off = ctx.on?.('domain/changed', (change: unknown) => {
      void handleWorkspaceChanged(deps, change as DomainChangedEvent, state)
    }) as (() => void) | undefined
    return typeof off === 'function' ? off : undefined
  } catch {
    return undefined
  }
}
