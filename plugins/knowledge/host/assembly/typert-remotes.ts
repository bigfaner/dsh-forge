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
// 过 wire）。四码产生点分层收口在 failureOf：owner 码直透保真、invalid-request 由
// validated 在服务调用之前抛出、unknown 归 internal 兜底；传输层 gateway/* 码不做映射。
// heat 出参数组化与 entryAction 显式联合出参（KnowledgeEntryActionReceipt）已落位；
// heat 端点在 UI 侧没有直接调用（卡片热度走 KnowledgeCard.heat 内联值），端点照留。
//
// 发现面铁律（spec 判例同径）：gateway 只遍历根 ctx reflect.props——控制器经根 ctx
// plugin 注册进根 ctx；根 ctx 取法走符号键 rootCtxOf（bug 2801eeeb：ctx.root 属性访问
// 触发 cordis inject 门控），不走 ctx.root 属性访问。
//
// 命名空间数据源缝（listNamespaces/getNamespace）由前置 spec knowledge-worktree-
// multi-checkout 产出真实现——本文件只声明缝形状，装配面注真实现，测试注窄面替身；
// 每次调用期现查不缓存（AGENTS 1.6）。数据源缺席属装配期问题，端点零降级码（unknown
// 归 internal 兜底）。getNamespace 未命中透传 ERR_WORKSPACE_NOT_REGISTERED，不新增码。
import {
  Remote,
  RemoteError,
  TypertRemoteService,
} from '@deepseek-ai/dsh-typert-protocol'
import type { Context, Fiber } from '@deepseek-ai/cordis'
import { z } from 'zod'
import { rootCtxOf } from '@dsh-forge/lib-util'
import type {
  DomainNode,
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
import type { KnowledgeErrorData } from '../service/errors.js'
import type { KnowledgeEntryActionReceipt } from '../types.js'

// 边界类型声明正本在 host/types.ts（typert 边界类型公共面——@Remote 方法签名内的
// workspace 类型须经包的 ./types 公共子路径导出）；此处再导出维持既有消费点。
export type {
  KnowledgeCreateDomainReceipt,
  KnowledgeEntryActionReceipt,
} from '../types.js'

/** 命名空间数据源缝（multi-checkout 产出；装配面注真实现，测试注窄面替身） */
export interface KnowledgeNamespaceSource {
  listNamespaces(): Promise<readonly KnowledgeNamespace[]>
  /** 未命中抛 owner 码（ERR_WORKSPACE_NOT_REGISTERED——端点零映射直透） */
  getNamespace(id: string): Promise<KnowledgeNamespace>
}

/** 控制器诊断载荷（装配/端点兜底留痕——装配面适配 DIAG_EVENT，process/event 由适配层填） */
export interface KnowledgeTypertDiag {
  readonly level: 'info' | 'warn' | 'error'
  readonly message: string
  /** internal 兜底归因字段（每端点每次兜底一条 error——聚合面按此分组） */
  readonly endpoint?: string
}

export type KnowledgeTypertDiagEmit = (payload: KnowledgeTypertDiag) => void

/** forgeKnowledge 控制器依赖缝（全惰性现查——每次调用期求值不缓存，AGENTS 1.6） */
export interface ForgeKnowledgeRemoteDeps {
  /** knowledge 域服务缝（createKnowledgeService 产物——缺席 = 注册门 degraded） */
  readonly service: () => BrowseKnowledgeService | undefined
  /** 命名空间数据源缝（multi-checkout——缺席 = 命名空间两法 internal 兜底） */
  readonly namespaces: () => KnowledgeNamespaceSource | undefined
  /** 诊断缝（装配/端点兜底留痕——缺席静默不阻载；禁直落 console 新增站点） */
  readonly diag?: KnowledgeTypertDiagEmit
}

/** 插件 ctx 窄面（rootCtxOf 符号键根取法——plugin 为官方 ctx.plugin 单参消费投影，返回值零消费） */
export interface TypertAssemblyCtxFace {
  plugin?(options: {
    name: string
    apply: (scope: Context) => void
  }): (Fiber & PromiseLike<Fiber>) | void
}

/** 注册结果（可观测面——registered = 根 ctx 装上的 namespace；degraded = 降级清单；
 *  pending = 观测位与 spec 对齐——absentWhen 即同步就绪判定，单族恒空） */
export interface KnowledgeTypertRegistration {
  readonly registered: readonly string[]
  readonly degraded: readonly string[]
  readonly pending: readonly string[]
}

// ── 入参校验（zod——包内部数据校验档，AGENTS 1.10：非 tool schema 非插件 Config）──

/** 端点入参校验收口：失败 = invalid-request typed 拒绝，details 带 endpoint/field 明细 */
function validated<S extends z.ZodType>(
  endpoint: string,
  schema: S,
  payload: z.input<S>,
): z.output<S> {
  const result = schema.safeParse(payload)
  if (result.success) return result.data
  const issue = result.error.issues[0]
  // zod v4 unrecognized_keys issue 的 path 为空，越界键名在 keys 里
  const field =
    issue === undefined
      ? ''
      : issue.code === 'unrecognized_keys'
        ? String(issue.keys[0] ?? '')
        : issue.path.map(String).join('.')
  throw new RemoteError(
    'invalid-request',
    `${endpoint} 入参校验失败（${field || '载荷'}）：${issue?.message ?? 'schema 不匹配'}`,
    { endpoint, field },
  )
}

const projectIdField = z.string().min(1)
const entryIdField = z.number().int()

/** 逐端点入参 schema（strictObject——越界字段拒绝；缺省语义照 dto 注释锚） */
const browseQuerySchema = z.strictObject({ projectId: projectIdField })
const listEntriesQuerySchema = z.strictObject({
  projectId: projectIdField,
  domainPrefix: z.string().optional(),
  keyword: z.string().optional(),
  statusFilter: z.enum(['all', 'unconfirmed', 'confirmed']).optional(),
  scopeFilter: z.enum(['all', 'project', 'global']).optional(),
})
const entryDetailQuerySchema = z.strictObject({
  projectId: projectIdField,
  entryId: entryIdField,
})
const sessionRecallQuerySchema = z.strictObject({
  projectId: projectIdField,
  sessionId: z.string().min(1),
})
const listNamespacesQuerySchema = z.strictObject({})
const getNamespaceQuerySchema = z.strictObject({ id: z.string().min(1) })

/** entryAction 判别联合（confirm/reject 批量空数组 = 请求级拒收；move/editMeta 恰 1 条） */
const entryActionSchema = z.discriminatedUnion('action', [
  z.strictObject({
    projectId: projectIdField,
    action: z.literal('confirm'),
    entryIds: z.array(entryIdField).min(1),
  }),
  z.strictObject({
    projectId: projectIdField,
    action: z.literal('reject'),
    entryIds: z.array(entryIdField).min(1),
  }),
  z.strictObject({
    projectId: projectIdField,
    action: z.literal('move'),
    entryIds: z.tuple([entryIdField]),
    targetDomain: z.string().min(1),
  }),
  z.strictObject({
    projectId: projectIdField,
    action: z.literal('editMeta'),
    entryIds: z.tuple([entryIdField]),
    title: z.string().min(1),
    keywords: z.array(z.string()),
    summary: z.string().min(1),
    body: z.string().min(1),
  }),
  z.strictObject({
    projectId: projectIdField,
    action: z.literal('createDomain'),
    domain: z.string().min(1),
  }),
])

/** recallFeedback 判别联合（行级/事件批两支——feedback 值域封闭） */
const recallFeedbackSchema = z.discriminatedUnion('action', [
  z.strictObject({
    projectId: projectIdField,
    action: z.literal('row'),
    rowId: entryIdField,
    feedback: z.union([z.literal(1), z.literal(-1), z.literal(0)]),
    note: z.string().optional(),
  }),
  z.strictObject({
    projectId: projectIdField,
    action: z.literal('batch'),
    callId: z.string().min(1),
    feedback: z.union([z.literal(-1), z.literal(0)]),
    note: z.string().optional(),
  }),
])

// ── typed 失败收口（四码产生点分层）──

/** knowledge 端点面透传的 owner 码（host/remote-error-codes.d.ts 增量档——码集封闭） */
type KnowledgeOwnerCode = 'ERR_ENTRY_NOT_FOUND' | 'ERR_WORKSPACE_NOT_REGISTERED'

function isKnowledgeOwnerCode(code: string): code is KnowledgeOwnerCode {
  return (
    code === 'ERR_ENTRY_NOT_FOUND' || code === 'ERR_WORKSPACE_NOT_REGISTERED'
  )
}

/**
 * typed 失败收口（四码保真）：RemoteError 直透（含 invalid-request 等
 * 端点自抛）；域 owner 码保真折叠；其余归 internal 兜底——每次兜底经诊断
 * 缝发一条 error 级诊断（带 endpoint 归因字段，不静默）。传输层 gateway/* 码零参与。
 */
function failureOf(
  cause: Error,
  endpoint: string,
  diag?: KnowledgeTypertDiagEmit,
): never {
  if (cause instanceof RemoteError) {
    throw cause
  }
  const carrier = cause as KnowledgeErrorCarrier
  if (typeof carrier.code === 'string' && isKnowledgeOwnerCode(carrier.code)) {
    throw new RemoteError(
      carrier.code,
      cause.message,
      carrier.data !== null && typeof carrier.data === 'object'
        ? carrier.data
        : {},
    )
  }
  const message = messageOf(
    cause instanceof Error ? cause : new Error(String(cause)),
  )
  diag?.({
    level: 'error',
    message: `[knowledge-typert] 端点 ${endpoint} 未知异常归 internal：${message}`,
    endpoint,
  })
  throw new RemoteError('internal', message, {})
}

interface KnowledgeErrorCarrier {
  readonly code?: string
  readonly data?: KnowledgeErrorData | null
}

/** 未知抛错归一（诊断行保 message 可读） */
function messageOf(cause: Error): string {
  return cause.message
}

/** forgeKnowledge namespace 控制器（serviceKey = forgeKnowledgeController） */
export class ForgeKnowledgeRemote extends TypertRemoteService {
  private readonly serviceOf: () => BrowseKnowledgeService | undefined
  private readonly namespacesOf: () => KnowledgeNamespaceSource | undefined
  private readonly diagOf: KnowledgeTypertDiagEmit | undefined

  constructor(ctx: Context, deps: ForgeKnowledgeRemoteDeps) {
    super(ctx, 'forgeKnowledgeController', { namespace: 'forgeKnowledge' })
    this.serviceOf = deps.service
    this.namespacesOf = deps.namespaces
    this.diagOf = deps.diag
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
    const input = validated('browse', browseQuerySchema, q)
    try {
      return await this.requireService().browse({ projectId: input.projectId })
    } catch (cause) {
      failureOf(
        cause instanceof Error ? cause : new Error(String(cause)),
        'browse',
        this.diagOf,
      )
    }
  }

  /** 条目清单（组合过滤透传） */
  @Remote
  async listEntries(
    q: ListEntriesQuery,
    signal?: AbortSignal,
  ): Promise<readonly KnowledgeCard[]> {
    signal?.throwIfAborted()
    const input = validated('listEntries', listEntriesQuerySchema, q)
    try {
      return await this.requireService().listEntries(input)
    } catch (cause) {
      failureOf(
        cause instanceof Error ? cause : new Error(String(cause)),
        'listEntries',
        this.diagOf,
      )
    }
  }

  /** 条目详情（含 Markdown 正文） */
  @Remote
  async entryDetail(
    q: EntryDetailQuery,
    signal?: AbortSignal,
  ): Promise<EntryDetail> {
    signal?.throwIfAborted()
    const input = validated('entryDetail', entryDetailQuerySchema, q)
    try {
      return await this.requireService().getEntryDetail(input)
    } catch (cause) {
      failureOf(
        cause instanceof Error ? cause : new Error(String(cause)),
        'entryDetail',
        this.diagOf,
      )
    }
  }

  /** 热度（服务层 ReadonlyMap → 端点出参数组形——src-json codec 下 Map 不可序列化） */
  @Remote
  async heat(
    q: { readonly projectId: string },
    signal?: AbortSignal,
  ): Promise<readonly HeatEntry[]> {
    signal?.throwIfAborted()
    const input = validated('heat', browseQuerySchema, q)
    try {
      const heatByEntry = await this.requireService().heatByEntry(
        input.projectId,
      )
      return [...heatByEntry].map(([entryId, count]) => ({ entryId, count }))
    } catch (cause) {
      failureOf(
        cause instanceof Error ? cause : new Error(String(cause)),
        'heat',
        this.diagOf,
      )
    }
  }

  /** 召回分组（统计头 = call_id 聚合） */
  @Remote
  async sessionRecall(
    q: SessionRecallQuery,
    signal?: AbortSignal,
  ): Promise<readonly RecallGroup[]> {
    signal?.throwIfAborted()
    const input = validated('sessionRecall', sessionRecallQuerySchema, q)
    try {
      return await this.requireService().sessionRecall(input)
    } catch (cause) {
      failureOf(
        cause instanceof Error ? cause : new Error(String(cause)),
        'sessionRecall',
        this.diagOf,
      )
    }
  }

  /**
   * 人工裁决写面（逐动词路由到服务层五写法；判别联合入参校验 invalid-request，
   * 出参显式联合 KnowledgeEntryActionReceipt——confirm/reject = 集合语义批量（{results}
   * 包裹）；move/editMeta = 恰单条；createDomain = 树级直投）。
   */
  @Remote
  async entryAction(
    req: EntryActionRequest,
    signal?: AbortSignal,
  ): Promise<KnowledgeEntryActionReceipt> {
    signal?.throwIfAborted()
    const input = validated('entryAction', entryActionSchema, req)
    try {
      const svc = this.requireService()
      switch (input.action) {
        case 'confirm':
          return {
            results: await svc.confirmBatch({
              projectId: input.projectId,
              entryIds: input.entryIds,
            }),
          }
        case 'reject':
          return {
            results: await svc.rejectBatch({
              projectId: input.projectId,
              entryIds: input.entryIds,
            }),
          }
        case 'move':
          return {
            results: [
              await svc.moveEntry({
                projectId: input.projectId,
                entryId: input.entryIds[0],
                targetDomain: input.targetDomain,
              }),
            ],
          }
        case 'editMeta':
          return {
            results: [
              await svc.updateEntry({
                projectId: input.projectId,
                entryId: input.entryIds[0],
                title: input.title,
                keywords: input.keywords,
                summary: input.summary,
                body: input.body,
              }),
            ],
          }
        case 'createDomain':
          return await svc.createDomain({
            projectId: input.projectId,
            domain: input.domain,
          })
      }
    } catch (cause) {
      failureOf(
        cause instanceof Error ? cause : new Error(String(cause)),
        'entryAction',
        this.diagOf,
      )
    }
  }

  /** 召回反馈（行级/事件批判别联合校验——Outcome 联合直投） */
  @Remote
  async recallFeedback(
    req: RecallFeedbackRequest,
    signal?: AbortSignal,
  ): Promise<RecallFeedbackOutcome> {
    signal?.throwIfAborted()
    const input = validated('recallFeedback', recallFeedbackSchema, req)
    try {
      return await this.requireService().recallFeedback(input)
    } catch (cause) {
      failureOf(
        cause instanceof Error ? cause : new Error(String(cause)),
        'recallFeedback',
        this.diagOf,
      )
    }
  }

  /** 命名空间清单（数据源缝透传） */
  @Remote
  async listNamespaces(
    q: Record<string, never>,
    signal?: AbortSignal,
  ): Promise<readonly KnowledgeNamespace[]> {
    signal?.throwIfAborted()
    validated('listNamespaces', listNamespacesQuerySchema, q)
    try {
      return await this.requireNamespaces().listNamespaces()
    } catch (cause) {
      failureOf(
        cause instanceof Error ? cause : new Error(String(cause)),
        'listNamespaces',
        this.diagOf,
      )
    }
  }

  /** 命名空间单行（数据源缝透传——未命中 owner 码由缝实现抛出，端点零映射直透） */
  @Remote
  async getNamespace(
    q: { readonly id: string },
    signal?: AbortSignal,
  ): Promise<KnowledgeNamespace> {
    signal?.throwIfAborted()
    const input = validated('getNamespace', getNamespaceQuerySchema, q)
    try {
      return await this.requireNamespaces().getNamespace(input.id)
    } catch (cause) {
      failureOf(
        cause instanceof Error ? cause : new Error(String(cause)),
        'getNamespace',
        this.diagOf,
      )
    }
  }
}

// ── 装配（根 ctx plugin 注册——gateway SRC 发现面 = 根 ctx reflect.props）──

/** 控制器注册表（单族——注册门 = absentWhen 探针调用期求值：域服务缺席 = degraded
 *  诚实降级不空挂；域服务在 apply 同步段装配完毕，就绪即同步注册） */
const CONTROLLER: {
  readonly namespace: string
  readonly absentWhen: (deps: ForgeKnowledgeRemoteDeps) => boolean
  readonly mount: (
    scope: Context,
    deps: ForgeKnowledgeRemoteDeps,
  ) => ForgeKnowledgeRemote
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
    diag?.({
      level: 'warn',
      message:
        '[knowledge-typert] ctx.plugin 缺席——Typert 控制器不注册（非 cordis 宿主）',
    })
    degraded.push('assembly')
    return { registered, degraded, pending }
  }
  if (absentWhen(deps) === true) {
    diag?.({
      level: 'warn',
      message: `[knowledge-typert] ${namespace} 域服务缺席——degraded 诚实降级不空挂`,
    })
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
      diag?.({
        level: 'warn',
        message: `[knowledge-typert] ${namespace} 注册抛错——本族降级（fail-soft 不阻载）：${messageOf(cause instanceof Error ? cause : new Error(String(cause)))}`,
      })
      degraded.push(namespace)
    }
  }
  diag?.({
    level: 'info',
    message: `[knowledge-typert] Typert 遥控器注册完成：registered=[${registered.join(', ')}] degraded=[${degraded.join(', ')}] pending=[${pending.join(', ')}]`,
  })
  return { registered, degraded, pending }
}
