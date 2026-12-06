// workspace-stream-diag——官方 workspace 域 domain/changed 事件**全量**诊断留痕（排查
// 「选中会话后左栏项目树少组」：页面 items 只会被 host 的 baseline / remove / replace 改写，
// 而这三者全部由 workspace 域事件驱动——feed.ts changed()）。
// 与 workspace-follow.ts 的分工：follow 是处置面（删行/改名回写），过滤口径与官方 feed
// 的行级增量同款（table !== ''）；本面是纯观测面，把 table='' 全局态（官方顺序/归档/置顶
// 单例写——drive upsert+order 帧）一并留痕，且每条事件附**事件时点注册表全量摘要**
// （registry.list() → 标题(会话数)，按显示序），用于回放宿主内存态注册表在事件序列中的
// 完整度。零写入、零处置：只 emitDiag，不改任何官方状态。
// 发射 = lib-diag emitDiagOrFallback 单源（禁 console；缺席按级兜底，诊断不静默——AGENTS §7）。
import { emitDiagOrFallback } from '@dsh-forge/lib-diag'
import type { DiagEventPayload } from '@dsh-forge/lib-diag'
import { putSessionIdsOf } from './workspace-follow.js'

type DiagPayload = Omit<DiagEventPayload, 'process'>

/** 官方 `domain/changed` 载荷消费切片（workspace-follow.ts 同形本地声明——升版漂移面）。 */
export interface DomainChangedEvent {
  readonly domain: string
  /** 官方口径：`''` = 全局单例写（workspaceIds 顺序 / 归档集 / 置顶集）。 */
  readonly table: string
  readonly key: string
  readonly operation: 'put' | 'deleted'
  readonly value?: unknown
}

/** 注册表读缝（attachWorkspaceFollow 的 registry 闭包同形子集——惰性现查，禁 memoize）。 */
export interface WorkspaceStreamDiagRegistry {
  list(): Promise<
    readonly {
      readonly workspaceId: string
      readonly title: string
      readonly sessionIds?: readonly string[] | undefined
    }[]
  >
}

export interface WorkspaceStreamDiagDeps {
  /** 诊断发射缝（emitDiagOrFallback 桥接——缺席按级 console 兜底，诊断不静默）。 */
  readonly onDiag?: ((payload: DiagPayload) => void) | undefined
  /** registry 惰性现查闭包（每个事件时点求值——服务可中途装卸，AGENTS 1.6 禁 memoize）。 */
  readonly registry?:
    | (() => WorkspaceStreamDiagRegistry | undefined)
    | undefined
}

/**
 * 注册表全量摘要：按显示序 `标题(会话数)` 以 ` > ` 连接；空注册表记 `<empty>`
 * （区别于缺席/读失败——三态在回放里必须可辨）。
 * @param registry - 注册表读缝。
 * @returns 摘要串。
 */
export async function registrySummaryOf(
  registry: WorkspaceStreamDiagRegistry,
): Promise<string> {
  const rows = await registry.list()
  if (rows.length === 0) return '<empty>'
  return rows
    .map((row) => `${row.title}(${row.sessionIds?.length ?? 0})`)
    .join(' > ')
}

/**
 * 单条事件的一行描述：行级 = `table=workspaces op=… key=<前 8 位> sessions=<挂账会话数>|n/a`；
 * 全局态 = `table=<global> op=… key= order=<workspaceIds 数>|n/a`（全局写载荷无会话集，
 * 有意义的是顺序/归档/置顶单例里的工作区数）。
 * @param event - 官方 domain/changed 载荷。
 * @returns 描述串。
 */
export function describeWorkspaceEvent(event: DomainChangedEvent): string {
  const key = event.key.slice(0, 8)
  if (event.table === '') {
    const order =
      event.operation === 'put'
        ? String(putWorkspaceIdsOf(event.value).length)
        : 'n/a'
    return `table=<global> op=${event.operation} key=${key} order=${order}`
  }
  const sessions =
    event.operation === 'put'
      ? String(putSessionIdsOf(event.value).length)
      : 'n/a'
  return `table=workspaces op=${event.operation} key=${key} sessions=${sessions}`
}

/** put 全局态载荷 `workspaceIds` 窄切片（官方 workspaceDomainState {workspaceIds,…}）。 */
function putWorkspaceIdsOf(value: unknown): readonly string[] {
  if (value === null || typeof value !== 'object') return []
  const ids = (value as { workspaceIds?: unknown }).workspaceIds
  if (!Array.isArray(ids)) return []
  return ids.filter((id): id is string => typeof id === 'string' && id !== '')
}

/**
 * 事件时点注册表摘要读取（fail-soft）：registry 缺席 → `<absent>`；读失败 → `<failed: 原因>`。
 * @param deps - 装配依赖。
 * @returns 摘要串。
 */
export async function registrySummaryAtEvent(
  deps: WorkspaceStreamDiagDeps,
): Promise<string> {
  const registry = deps.registry?.()
  if (registry === undefined || registry === null) return '<absent>'
  try {
    return await registrySummaryOf(registry)
  } catch (cause) {
    return `<failed: ${String(cause)}>`
  }
}

/**
 * 处置一条 domain/changed：非 workspace 域直接返回；workspace 域留痕一条 info
 * `workspace-domain-event`（带订阅内单调序号与事件时点注册表摘要）。永不抛。
 * @param deps - 装配依赖。
 * @param change - 官方事件载荷（未知形状防御读取）。
 * @param seq - 订阅内事件序号（1 起）。
 */
export async function handleWorkspaceStreamDiag(
  deps: WorkspaceStreamDiagDeps,
  change: unknown,
  seq: number,
): Promise<void> {
  if (change === null || typeof change !== 'object') return
  const event = change as DomainChangedEvent
  if (event.domain !== 'workspace') return
  const summary = await registrySummaryAtEvent(deps)
  emitDiagOrFallback(deps.onDiag, {
    level: 'info',
    event: 'workspace-domain-event',
    message: `#${seq} ${describeWorkspaceEvent(event)} registry=${summary}`,
  })
}

/** cordis ctx 事件订阅窄面（workspace-follow.ts FollowCtxFace 同径）。 */
interface StreamDiagCtxFace {
  readonly on?: (
    event: string,
    handler: (change: unknown) => unknown,
  ) => unknown
}

/**
 * 装配缝：订阅官方 'domain/changed'（与官方插件同 cordis 事件总线），返回撤销器随插件
 * fiber 级联。挂载即记一条基线 `workspace-stream-diag-attached`（注册表摘要）。订阅登记
 * 失败 fail-soft = undefined（零订阅，不阻载）——但 warn 留痕不静默。
 * @param ctx - cordis ctx 窄面。
 * @param deps - 装配依赖。
 * @returns 撤销器；登记失败为 undefined。
 */
export function attachWorkspaceStreamDiag(
  ctx: StreamDiagCtxFace,
  deps: WorkspaceStreamDiagDeps,
): (() => void) | undefined {
  let seq = 0
  try {
    const off = ctx.on?.('domain/changed', (change: unknown) => {
      seq += 1
      void handleWorkspaceStreamDiag(deps, change, seq)
    }) as (() => void) | undefined
    void registrySummaryAtEvent(deps).then((summary) => {
      emitDiagOrFallback(deps.onDiag, {
        level: 'info',
        event: 'workspace-stream-diag-attached',
        message: `官方 workspace 域事件诊断已挂载（全量留痕，含全局态）——注册表基线 registry=${summary}`,
      })
    })
    return typeof off === 'function' ? off : undefined
  } catch (cause) {
    emitDiagOrFallback(deps.onDiag, {
      level: 'warn',
      event: 'workspace-stream-diag-attach-failed',
      message: `domain/changed 诊断订阅登记失败（fail-soft 零订阅，不阻载）：${String(cause)}`,
    })
    return undefined
  }
}
