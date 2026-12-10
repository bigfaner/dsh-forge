// host/assembly · typert-remotes.ts —— forgeKnowledge host 半 Typert namespace
// （knowledge-typert-data-path，形态取 spec 包精简版：plugins/spec/host/assembly/
// typert-remotes.ts 的类骨架与注册函数——不照搬 project 惰性 deps 族 / selfProbeOf /
// dock-tabs 适配，也不带 spec 的注册后自探针）。
//
// 官方 Typert Remote namespace：TypertRemoteService 子类 + @Remote 方法装饰器
// （namespace forgeKnowledge / serviceKey forgeKnowledgeController），端点 wire 名 =
// `forgeKnowledge/<method>`；九端点全部 unary，无 stream。每方法尾参 signal =
// cancellation（首行 throwIfAborted）。
//
// 信封纪律（bug 台账 forgefaceof 判例）：@Remote 端点成功返裸值，官方 gateway serve 层
// 单层包传输信封——端点自返结果信封会被再包一层；typed 失败抛 RemoteError（code 保真
// 过 wire）。本任务落基础透传与依赖缝：入参校验（invalid-request）、internal 兜底细化、
// 四码保真归后继任务 5；heat 数组化出参 / entryAction 显式联合分发细化 / 命名空间两法
// 出参定稿归后继任务 6。
//
// 发现面铁律（spec 判例同径）：gateway 只遍历根 ctx reflect.props——控制器经根 ctx
// plugin 注册进根 ctx；根 ctx 取法走符号键 rootCtxOf（bug 2801eeeb：ctx.root 属性访问
// 触发 cordis inject 门控），不走 ctx.root 属性访问。
//
// 命名空间数据源缝（listNamespaces/getNamespace）由前置 spec knowledge-worktree-
// multi-checkout 产出真实现——本文件只声明缝形状，装配面注真实现，测试注窄面替身；
// 每次调用期现查不缓存（AGENTS 1.6）。
import {
  Remote,
  RemoteError,
  TypertRemoteService,
} from '@deepseek-ai/dsh-typert-protocol'
import type { Context } from '@deepseek-ai/cordis'
import { rootCtxOf } from '@dsh-forge/lib-util'
import type {
  DomainNode,
  EntryActionFailureCode,
  EntryActionReceipt,
  EntryActionRequest,
  EntryDetail,
  EntryDetailQuery,
  HeatEntry,
  KnowledgeCard,
  KnowledgeNamespace,
  ListEntriesQuery,
  RecallFeedbackOutcome,
  RecallFeedbackRequest,
  RecallGroup,
  SessionRecallQuery,
} from '@dsh-forge/lib-api/dto/knowledge'
import type { BrowseKnowledgeService } from '../service/index.js'

/** createDomain 回执（树级——无 entryId 维度；类型直投 dto 码族，零内部类型过 wire） */
export type KnowledgeCreateDomainReceipt =
  | { readonly outcome: 'success' }
  | {
      readonly outcome: 'failure'
      readonly code: EntryActionFailureCode
      readonly message: string
    }

/** 命名空间数据源缝（multi-checkout 产出；装配面注真实现，测试注窄面替身） */
export interface KnowledgeNamespaceSource {
  listNamespaces(): Promise<readonly KnowledgeNamespace[]>
  /** 未命中抛 owner 码（ERR_WORKSPACE_NOT_REGISTERED——端点零映射直透） */
  getNamespace(id: string): Promise<KnowledgeNamespace>
}

/** forgeKnowledge 控制器依赖缝（全惰性现查——每次调用期求值不缓存，AGENTS 1.6） */
export interface ForgeKnowledgeRemoteDeps {
  /** knowledge 域服务缝（createKnowledgeService 产物——缺席 = 注册门 degraded） */
  readonly service: () => BrowseKnowledgeService | undefined
  /** 命名空间数据源缝（multi-checkout——缺席 = 命名空间两法 typed 拒绝） */
  readonly namespaces: () => KnowledgeNamespaceSource | undefined
  /** 诊断缝（装配/降级留痕——缺席静默不阻载） */
  readonly diag?: (line: string) => void
}

/** 插件 ctx 窄面（根 ctx 取法走符号键 rootCtxOf——非 ctx 形入参退自身） */
export interface TypertAssemblyCtxFace {
  plugin?(options: { name: string; apply: (scope: Context) => void }): unknown
}

/** 注册结果（可观测面——registered = 根 ctx 装上的 namespace；degraded = 降级清单；
 *  pending = 观测位与 spec 对齐——absentWhen 即同步就绪判定，单族恒空） */
export interface KnowledgeTypertRegistration {
  readonly registered: readonly string[]
  readonly degraded: readonly string[]
  readonly pending: readonly string[]
}

/** knowledge 端点面透传的 owner 码（host/remote-error-codes.d.ts 增量档——码集封闭） */
type KnowledgeOwnerCode = 'ERR_ENTRY_NOT_FOUND' | 'ERR_WORKSPACE_NOT_REGISTERED'

function isKnowledgeOwnerCode(code: string): code is KnowledgeOwnerCode {
  return (
    code === 'ERR_ENTRY_NOT_FOUND' || code === 'ERR_WORKSPACE_NOT_REGISTERED'
  )
}

/**
 * typed 失败收口（基础透传档——isDSHRemoteError 结构标记直透；域 owner 码保真折叠；
 * 其余归 internal。invalid-request 校验与四码保真细化归后继任务 5）。
 */
function failureOf(cause: unknown): never {
  if (
    typeof cause === 'object' &&
    cause !== null &&
    (cause as { isDSHRemoteError?: boolean }).isDSHRemoteError === true
  ) {
    throw cause
  }
  if (cause instanceof Error) {
    const { code, data } = cause as Error & { code?: unknown; data?: unknown }
    if (typeof code === 'string' && isKnowledgeOwnerCode(code)) {
      throw new RemoteError(
        code,
        cause.message,
        data !== null && typeof data === 'object' ? data : {},
      )
    }
  }
  throw new RemoteError(
    'internal',
    cause instanceof Error ? cause.message : String(cause),
    {},
  )
}

/** 未知抛错归一（诊断行保 message 可读） */
function messageOf(cause: unknown): string {
  return cause instanceof Error ? cause.message : String(cause)
}

/** forgeKnowledge namespace 控制器（serviceKey = forgeKnowledgeController） */
export class ForgeKnowledgeRemote extends TypertRemoteService {
  private readonly serviceOf: () => BrowseKnowledgeService | undefined
  private readonly namespacesOf: () => KnowledgeNamespaceSource | undefined

  constructor(ctx: Context, deps: ForgeKnowledgeRemoteDeps) {
    super(ctx, 'forgeKnowledgeController', { namespace: 'forgeKnowledge' })
    this.serviceOf = deps.service
    this.namespacesOf = deps.namespaces
  }

  /** 域服务窄取（缺席 = typed 拒绝——failureOf 归 internal） */
  private requireService(): BrowseKnowledgeService {
    const svc = this.serviceOf()
    if (svc === undefined) {
      throw new Error('knowledge 域服务缺席')
    }
    return svc
  }

  /** 命名空间数据源窄取（缺席 = typed 拒绝——同径） */
  private requireNamespaces(): KnowledgeNamespaceSource {
    const source = this.namespacesOf()
    if (source === undefined) {
      throw new Error('knowledge 命名空间数据源缺席')
    }
    return source
  }

  /** 域树聚合（browse 通道同语义——listEntries 底表 aggregateDomainTree） */
  @Remote
  async browse(
    q: { readonly projectId: string },
    signal?: AbortSignal,
  ): Promise<readonly DomainNode[]> {
    signal?.throwIfAborted()
    try {
      return await this.requireService().browse({ projectId: q.projectId })
    } catch (cause) {
      failureOf(cause)
    }
  }

  /** 条目清单（组合过滤透传） */
  @Remote
  async listEntries(
    q: ListEntriesQuery,
    signal?: AbortSignal,
  ): Promise<readonly KnowledgeCard[]> {
    signal?.throwIfAborted()
    try {
      return await this.requireService().listEntries(q)
    } catch (cause) {
      failureOf(cause)
    }
  }

  /** 条目详情（含 Markdown 正文） */
  @Remote
  async entryDetail(
    q: EntryDetailQuery,
    signal?: AbortSignal,
  ): Promise<EntryDetail> {
    signal?.throwIfAborted()
    try {
      return await this.requireService().getEntryDetail(q)
    } catch (cause) {
      failureOf(cause)
    }
  }

  /** 热度（服务层 ReadonlyMap → 端点出参数组形——src-json codec 下 Map 不可序列化） */
  @Remote
  async heat(
    q: { readonly projectId: string },
    signal?: AbortSignal,
  ): Promise<readonly HeatEntry[]> {
    signal?.throwIfAborted()
    try {
      const heatByEntry = await this.requireService().heatByEntry(q.projectId)
      return [...heatByEntry].map(([entryId, count]) => ({ entryId, count }))
    } catch (cause) {
      failureOf(cause)
    }
  }

  /** 召回分组（统计头 = call_id 聚合） */
  @Remote
  async sessionRecall(
    q: SessionRecallQuery,
    signal?: AbortSignal,
  ): Promise<readonly RecallGroup[]> {
    signal?.throwIfAborted()
    try {
      return await this.requireService().sessionRecall(q)
    } catch (cause) {
      failureOf(cause)
    }
  }

  /**
   * 人工裁决写面（逐动词路由到服务层五写法——基础透传档：校验归后继任务，显式联合
   * 出参细化归后继任务 6）。confirm/reject = 集合语义批量（{results} 包裹）；
   * move/editMeta = 恰单条；createDomain = 树级直投。
   */
  @Remote
  async entryAction(
    req: EntryActionRequest,
    signal?: AbortSignal,
  ): Promise<EntryActionReceipt | KnowledgeCreateDomainReceipt> {
    signal?.throwIfAborted()
    try {
      const svc = this.requireService()
      switch (req.action) {
        case 'confirm':
          return {
            results: await svc.confirmBatch({
              projectId: req.projectId,
              entryIds: req.entryIds,
            }),
          }
        case 'reject':
          return {
            results: await svc.rejectBatch({
              projectId: req.projectId,
              entryIds: req.entryIds,
            }),
          }
        case 'move':
          return {
            results: [
              await svc.moveEntry({
                projectId: req.projectId,
                entryId: req.entryIds[0],
                targetDomain: req.targetDomain,
              }),
            ],
          }
        case 'editMeta':
          return {
            results: [
              await svc.updateEntry({
                projectId: req.projectId,
                entryId: req.entryIds[0],
                title: req.title,
                keywords: req.keywords,
                summary: req.summary,
                body: req.body,
              }),
            ],
          }
        case 'createDomain':
          return await svc.createDomain({
            projectId: req.projectId,
            domain: req.domain,
          })
      }
    } catch (cause) {
      failureOf(cause)
    }
  }

  /** 召回反馈（行级/事件批——Outcome 联合直投） */
  @Remote
  async recallFeedback(
    req: RecallFeedbackRequest,
    signal?: AbortSignal,
  ): Promise<RecallFeedbackOutcome> {
    signal?.throwIfAborted()
    try {
      return await this.requireService().recallFeedback(req)
    } catch (cause) {
      failureOf(cause)
    }
  }

  /** 命名空间清单（数据源缝透传） */
  @Remote
  async listNamespaces(
    q: Record<string, never>,
    signal?: AbortSignal,
  ): Promise<readonly KnowledgeNamespace[]> {
    signal?.throwIfAborted()
    try {
      return await this.requireNamespaces().listNamespaces()
    } catch (cause) {
      failureOf(cause)
    }
  }

  /** 命名空间单行（数据源缝透传——未命中 owner 码由缝实现抛出） */
  @Remote
  async getNamespace(
    q: { readonly id: string },
    signal?: AbortSignal,
  ): Promise<KnowledgeNamespace> {
    signal?.throwIfAborted()
    try {
      return await this.requireNamespaces().getNamespace(q.id)
    } catch (cause) {
      failureOf(cause)
    }
  }
}

// ── 装配（根 ctx plugin 注册——gateway SRC 发现面 = 根 ctx reflect.props）──

/** 控制器注册表（单族——注册门 = absentWhen 探针调用期求值：域服务缺席 = degraded
 *  诚实降级不空挂；域服务在 apply 同步段装配完毕，就绪即同步注册） */
const CONTROLLER: {
  readonly namespace: string
  readonly absentWhen: (deps: ForgeKnowledgeRemoteDeps) => boolean
  readonly mount: (scope: Context, deps: ForgeKnowledgeRemoteDeps) => unknown
} = {
  namespace: 'forgeKnowledge',
  absentWhen: (d) => d.service() === undefined,
  mount: (scope, deps) => new ForgeKnowledgeRemote(scope, deps),
}

/**
 * forgeKnowledge Typert 遥控器注册（根 ctx plugin——fiber 生命周期归宿主管辖，dispose
 * 级联拆卸；注册三态可观测，诊断留痕不静默）：
 * - 注册门 = absentWhen（knowledge 域服务惰性现查——缺席 = degraded 不空挂）；
 * - ctx.plugin 缺席（非 cordis 宿主）= assembly 降级；
 * - 注册抛错 = fail-soft 降级不阻载。
 */
export function registerKnowledgeTypertRemotes(
  face: TypertAssemblyCtxFace,
  deps: ForgeKnowledgeRemoteDeps,
): KnowledgeTypertRegistration {
  const diag = deps.diag
  const host = (rootCtxOf(face) ?? face) as TypertAssemblyCtxFace
  const registered: string[] = []
  const degraded: string[] = []
  const pending: string[] = []
  const { namespace, absentWhen, mount } = CONTROLLER
  if (typeof host.plugin !== 'function') {
    diag?.(
      '[knowledge-typert] ctx.plugin 缺席——Typert 控制器不注册（非 cordis 宿主）',
    )
    degraded.push('assembly')
    return { registered, degraded, pending }
  }
  if (absentWhen(deps) === true) {
    degraded.push(namespace)
  } else {
    try {
      host.plugin({
        name: 'knowledge-typert-forgeKnowledge',
        apply: (scope: Context) => {
          mount(scope, deps)
        },
      })
      registered.push(namespace)
    } catch (cause) {
      diag?.(
        `[knowledge-typert] ${namespace} 注册抛错——本族降级（fail-soft 不阻载）：${messageOf(cause)}`,
      )
      degraded.push(namespace)
    }
  }
  diag?.(
    `[knowledge-typert] Typert 遥控器注册完成：registered=[${registered.join(', ')}] degraded=[${degraded.join(', ')}] pending=[${pending.join(', ')}]`,
  )
  return { registered, degraded, pending }
}
