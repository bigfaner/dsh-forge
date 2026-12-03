// workspace-follow——host 半场 workspace 域 domain/changed 事件跟随（sidebar-official
// Goal 4 处置单态裁决 2026-12-02：官方删除 → 删对应 projects 行，降级可恢复推迟 M2）。
// 事件源 = 官方 cordis 'domain/changed'（dsh-storage-domain lib/types/events.d.ts
// DomainChanged——domain/table/key/operation/value），过滤口径与官方 feed.js:83 同款：
// domain === 'workspace' 且 table !== ''（官方删除附带 table='' 全局 put 不落本域）。
// 删行经插件自有 repo（ProjectsRepo/WorkspacesRepo——共库 forge.db 直写 SQL 白名单位），
// 删前 emitDiag 留痕整行（lib-diag，禁 console）；行已不存在视为已收敛不抛错（B13），
// 善后动作抛错 fail-soft 不阻断官方操作（B12）。载荷窄类型本地声明（升版漂移面——
// 契约测试 tests/contract/pin-domain-changed-payload.test.ts 喂官方形状锚定）。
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

export interface WorkspaceFollowDeps {
  readonly projects: ProjectsRepo
  readonly workspaces: WorkspacesRepo
  /** 诊断发射缝（emitDiagOrFallback 桥接——缺席按级 console 兜底，诊断不静默）。 */
  readonly onDiag?: ((payload: DiagPayload) => void) | undefined
}

/** 过滤谓词（官方 feed.js:83 同款——domain==='workspace' 且 table!==''）。 */
export function shouldFollowWorkspaceChange(event: DomainChangedEvent): boolean {
  return event.domain === 'workspace' && event.table !== ''
}

/**
 * domain/changed 事件纯 handler——过滤后只处置 deleted（put 善后推迟 M2）。
 * 永不抛（B12 fail-soft——善后动作失败经 emitDiag error 留痕）。
 */
export async function handleWorkspaceChanged(deps: WorkspaceFollowDeps, event: DomainChangedEvent): Promise<void> {
  if (!shouldFollowWorkspaceChange(event)) return
  if (event.operation !== 'deleted') return
  followWorkspaceDeleted(deps, event.key)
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

/** cordis ctx 事件订阅窄面（host-side.ts:178-186 ctx.on 用法先例同径）。 */
interface FollowCtxFace {
  readonly on?: (event: string, handler: (change: unknown) => unknown) => unknown
}

/**
 * 装配缝：订阅官方 'domain/changed'（与官方插件同 cordis 事件总线），返回撤销器随
 * 插件 fiber 级联。订阅登记失败 fail-soft = undefined（零订阅，不阻载）。
 */
export function attachWorkspaceFollow(ctx: FollowCtxFace, deps: WorkspaceFollowDeps): (() => void) | undefined {
  try {
    const off = ctx.on?.('domain/changed', (change: unknown) => {
      void handleWorkspaceChanged(deps, change as DomainChangedEvent)
    }) as (() => void) | undefined
    return typeof off === 'function' ? off : undefined
  } catch {
    return undefined
  }
}
