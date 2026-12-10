// knowledge 插件 host 半连接 RPC（fix-9——bug 1c2a603e 官方正缝 host 半）：
// 官方 exact Fetch-route 缝（上游 rpc.d.ts ConnectionFetchRoute + session-log-export
// 先例正本核销：ctx.connection.fetch.register 逐 endpoint 一条精确 /api/<endpoint>
// POST 路由，落座 = connection 服务内建 fetchRoutes 表——由既有 /api 共享路由分发，
// 零 webServer 依赖；注：/api interceptor 席位归官方 api-gateway 独占
// ——gateway src/index.ts:248-254，第三方零可用，先例裁决记）。
// 客户端 = connection.rpc.call('/api', endpoint, payload)（官方 web caller POST
// ClientRequest 信封）；本侧 route handler 解 ClientRequest（官方 clientRequestSchema
// 门）/ 校验 method↔endpoint / 应答 ServerResponse 信封（rpcResultSchema 形状）。
// knowledge 七端点（BrowseKnowledgeService 浏览/裁决/反馈法——apps/host ipc
// knowledge-rpc.ts 同语义分派，插件域自持副本：host main pin 禁插件源码反向 import）
// + projects 两端点（knowledge UI 消费切片 list/get——数据源 = 官方 workspaceRegistry
// 投影（官方宿主添加项目向导注册行）；投影劣形 projects 端点 typed 拒绝——该端点
// 供自家 UI，形状检查为必要依赖直取的唯一例外）。全端点入口
// 同强度 payload 校验（劣形入口即拒
// 带字段级报文——手检端点判别联合逐分支、透传端点 validatePayload 单点）。
// 信封：ConnectionRpcHandlerResult {ok,value}|{ok,error:{code,message,details}}
// （上游 rpc.d.ts:34-42）——typed error（code ∈ contracts ERROR_CODES）映射
// {code,message,data:details}（apps/host rpc-envelope serializeRpcError 同口径）；
// 非 typed 异常收敛 internal（连接 RPC 面无 Electron 拒绝通道，fail-loud 上抛只会
// 变成传输层失败——信封带内返回保 UI 错误相位可辨）。
import {
  API_PATH,
  clientRequestSchema,
} from '@deepseek-ai/dsh-client-connection'
import { ERROR_CODES } from '@dsh-forge/lib-api/errors'
import {
  type EntryActionRequest,
  type EntryActionRequestReject,
  type EntryDetailQuery,
  type ListEntriesQuery,
  type RecallFeedbackOutcome,
  type RecallFeedbackRequest,
  type SessionRecallQuery,
} from '@dsh-forge/lib-api/dto/knowledge'
import {
  type Project,
  type ProjectSummary,
} from '@dsh-forge/lib-api/dto/project'
import { CONNECTION_ENDPOINT_BY_CHANNEL } from '../shared/connection-rpc.js'
import { projectKeyOf, MARKER_PATTERN } from '@dsh-forge/lib-path'
import { canonicalWsPath } from './storage/registry.js'
import type { BrowseKnowledgeService } from './service/index.js'

/** 知识七端点注入服务面（apps/host ipc knowledge-rpc.ts KnowledgeChannelService 同形 Pick） */
export type KnowledgeConnectionService = Pick<
  BrowseKnowledgeService,
  | 'browse'
  | 'listEntries'
  | 'getEntryDetail'
  | 'heatByEntry'
  | 'sessionRecall'
  | 'confirmBatch'
  | 'rejectBatch'
  | 'moveEntry'
  | 'updateEntry'
  | 'createDomain'
  | 'recallFeedback'
>

/** projects 端点数据源窄面（registry 投影单实现） */
export interface ForgeProjectsSource {
  listProjects(): Promise<ProjectSummary[]>
  getProject(id: string): Promise<Project | null>
}

/** 官方 workspaceRegistry 消费窄面（registry-adapter OfficialRegistryFace 同形子集） */
export interface WorkspaceRegistryFace {
  list(): Promise<
    readonly {
      readonly id: string
      readonly path: string
      readonly title: string
    }[]
  >
  get(
    id: string,
  ): Promise<
    | { readonly id: string; readonly path: string; readonly title: string }
    | undefined
  >
}

/** 上游 ConnectionRpcHandlerResult 结构切片（rpc.d.ts:34-42——零官方包运行期依赖） */
export type ConnectionRpcHandlerResult =
  | { readonly ok: true; readonly value: unknown }
  | {
      readonly ok: false
      readonly error: {
        readonly code: string
        readonly message: string
        readonly details: object
      }
    }

/** 客户端请求消费切片（官方 Request 结构兼容——handler 侧只消费 json()/signal） */
export interface ConnectionRequestBodyFace {
  json(): Promise<unknown>
  readonly signal: AbortSignal
}

/** 上游 ConnectionFetchRoute 消费切片（rpc.d.ts:111-129 结构同型——测试替身同型） */
export interface ConnectionFetchRouteFace {
  readonly path: string
  readonly methods: readonly ('GET' | 'HEAD' | 'POST')[]
  readonly requestBody: 'buffered' | 'streaming'
  fetch(request: ConnectionRequestBodyFace): Promise<Response>
}

/** 官方 ctx.connection 消费切片（host 半——session-log-export ConnectionLike 同型窄面） */
export interface HostConnectionFace {
  readonly fetch: {
    register(
      route: ConnectionFetchRouteFace,
    ): (() => void) | (() => Promise<void>) | void
  }
}

function ok(value: unknown): ConnectionRpcHandlerResult {
  return { ok: true, value }
}

function fail(
  code: string,
  message: string,
  details: object = {},
): ConnectionRpcHandlerResult {
  return { ok: false, error: { code, message, details } }
}

/** typed error → failure（code ∈ contracts ERROR_CODES 带内返回；非 typed 收敛 internal） */
function errorResult(error: unknown): ConnectionRpcHandlerResult {
  if (error instanceof Error) {
    const { code, data } = error as Error & { code?: unknown; data?: unknown }
    if (
      typeof code === 'string' &&
      (ERROR_CODES as readonly string[]).includes(code)
    ) {
      return fail(code, error.message, (data ?? {}) as object)
    }
    return fail('internal', error.message)
  }
  return fail('internal', String(error))
}

function invalidRequest(message: string): EntryActionRequestReject {
  return { outcome: 'rejected-request', code: 'invalid-request', message }
}

// ───────────────── 透传端点入口校验（bug 060adb4d——全端点同强度单标准） ─────────────────
// 手检端点（entryAction/recallFeedback）为判别联合逐分支字段校验；透传端点（browse/
// listEntries/entryDetail/heat/sessionRecall/projects.get）同强度入口校验——劣形载荷
// 入口即拒，typed 信封 fail('invalid-request') 带 endpoint+field 字段级报文（消费面
// 错误相位可辨，业务校验仍归服务域——通道层只做形状防线，apps/host ipc 同分工）。
type PayloadBody = Record<string, unknown>

const isStr = (v: unknown): v is string => typeof v === 'string'
const isInt = (v: unknown): v is number =>
  typeof v === 'number' && Number.isInteger(v)

const STATUS_FILTERS: readonly string[] = ['all', 'unconfirmed', 'confirmed']
const SCOPE_FILTERS: readonly string[] = ['all', 'project', 'global']

function invalidPayload(
  endpoint: string,
  field: string,
  message: string,
): ConnectionRpcHandlerResult {
  return fail('invalid-request', message, { endpoint, field })
}

function projectIdOf(
  endpoint: string,
  body: PayloadBody,
): string | ConnectionRpcHandlerResult {
  const v = body['projectId']
  if (!isStr(v))
    return invalidPayload(
      endpoint,
      'projectId',
      `${endpoint} 需 projectId string 载荷`,
    )
  return v
}

/** 透传端点载荷校验（通过 = null，劣形 = typed 拒绝信封）——case 分派前单点调用 */
function validatePayload(
  endpoint: string,
  body: PayloadBody,
): ConnectionRpcHandlerResult | null {
  switch (endpoint) {
    case 'knowledge.browse':
    case 'knowledge.heat': {
      const project = projectIdOf(endpoint, body)
      return typeof project === 'string' ? null : project
    }
    case 'knowledge.listEntries': {
      const project = projectIdOf(endpoint, body)
      if (typeof project !== 'string') return project
      for (const field of ['domainPrefix', 'keyword'] as const) {
        const v = body[field]
        if (v !== undefined && !isStr(v))
          return invalidPayload(
            endpoint,
            field,
            `listEntries.${field} 需 string 载荷`,
          )
      }
      const status = body['statusFilter']
      if (status !== undefined && !STATUS_FILTERS.includes(status as string)) {
        return invalidPayload(
          endpoint,
          'statusFilter',
          `listEntries.statusFilter 需 ${STATUS_FILTERS.join('|')}（得 ${JSON.stringify(status)}）`,
        )
      }
      const scope = body['scopeFilter']
      if (scope !== undefined && !SCOPE_FILTERS.includes(scope as string)) {
        return invalidPayload(
          endpoint,
          'scopeFilter',
          `listEntries.scopeFilter 需 ${SCOPE_FILTERS.join('|')}（得 ${JSON.stringify(scope)}）`,
        )
      }
      return null
    }
    case 'knowledge.entryDetail': {
      if (!isStr(body['projectId']))
        return invalidPayload(
          endpoint,
          'projectId',
          'entryDetail 需 projectId string 载荷',
        )
      if (!isInt(body['entryId']))
        return invalidPayload(
          endpoint,
          'entryId',
          'entryDetail 需整数 entryId 载荷',
        )
      return null
    }
    case 'knowledge.sessionRecall': {
      if (!isStr(body['projectId']))
        return invalidPayload(
          endpoint,
          'projectId',
          'sessionRecall 需 projectId string 载荷',
        )
      if (!isStr(body['sessionId']))
        return invalidPayload(
          endpoint,
          'sessionId',
          'sessionRecall 需 sessionId string 载荷',
        )
      return null
    }
    case 'projects.get': {
      if (!isStr(body['id']))
        return invalidPayload(endpoint, 'id', 'projects.get 需 id string 载荷')
      return null
    }
    default:
      return null
  }
}

/** entryAction 判别联合分派（apps/host ipc knowledge-rpc.ts 同语义插件域自持副本） */
async function dispatchEntryAction(
  service: KnowledgeConnectionService,
  req: EntryActionRequest,
): Promise<unknown> {
  switch (req.action) {
    case 'confirm':
    case 'reject': {
      if (
        typeof req.projectId !== 'string' ||
        !Array.isArray(req.entryIds) ||
        req.entryIds.length === 0
      ) {
        return invalidRequest(`批量 ${req.action} 需非空 entryIds 数组`)
      }
      const results =
        req.action === 'confirm'
          ? await service.confirmBatch({
              projectId: req.projectId,
              entryIds: req.entryIds,
            })
          : await service.rejectBatch({
              projectId: req.projectId,
              entryIds: req.entryIds,
            })
      return { results }
    }
    case 'move': {
      if (
        typeof req.projectId !== 'string' ||
        !Array.isArray(req.entryIds) ||
        req.entryIds.length !== 1 ||
        typeof req.entryIds[0] !== 'number' ||
        typeof req.targetDomain !== 'string'
      ) {
        return invalidRequest('move 需恰 1 条 entryIds 与 targetDomain 载荷')
      }
      const result = await service.moveEntry({
        projectId: req.projectId,
        entryId: req.entryIds[0],
        targetDomain: req.targetDomain,
      })
      return { results: [result] }
    }
    case 'editMeta': {
      if (
        typeof req.projectId !== 'string' ||
        !Array.isArray(req.entryIds) ||
        req.entryIds.length !== 1 ||
        typeof req.entryIds[0] !== 'number' ||
        typeof req.title !== 'string' ||
        !Array.isArray(req.keywords) ||
        req.keywords.some((k) => typeof k !== 'string') ||
        typeof req.summary !== 'string' ||
        typeof req.body !== 'string'
      ) {
        return invalidRequest(
          'editMeta 需恰 1 条 entryIds 与 title/keywords/summary/body 载荷',
        )
      }
      const result = await service.updateEntry({
        projectId: req.projectId,
        entryId: req.entryIds[0],
        title: req.title,
        keywords: req.keywords,
        summary: req.summary,
        body: req.body,
      })
      return { results: [result] }
    }
    case 'createDomain': {
      if (
        typeof req.projectId !== 'string' ||
        typeof req.domain !== 'string' ||
        req.domain === ''
      ) {
        return invalidRequest('createDomain 需 domain 域路径载荷')
      }
      return service.createDomain({
        projectId: req.projectId,
        domain: req.domain,
      })
    }
  }
}

/** recallFeedback 判别联合分派（apps/host ipc knowledge-rpc.ts 同语义插件域自持副本） */
async function dispatchRecallFeedback(
  service: KnowledgeConnectionService,
  req: RecallFeedbackRequest,
): Promise<RecallFeedbackOutcome | EntryActionRequestReject> {
  const feedbackOk = (v: unknown): v is 1 | -1 | 0 =>
    v === 1 || v === -1 || v === 0
  if (typeof req.projectId !== 'string')
    return invalidRequest('recallFeedback 需 projectId 载荷')
  if (req.action === 'row') {
    if (
      typeof req.rowId !== 'number' ||
      !Number.isInteger(req.rowId) ||
      !feedbackOk(req.feedback)
    ) {
      return invalidRequest('row 动作需整数 rowId 与 feedback ∈ {1,-1,0}')
    }
    if (req.note !== undefined && typeof req.note !== 'string') {
      return invalidRequest('note 需 string 载荷')
    }
    return service.recallFeedback({
      projectId: req.projectId,
      action: 'row',
      rowId: req.rowId,
      feedback: req.feedback,
      ...(req.note !== undefined ? { note: req.note } : {}),
    })
  }
  if (req.action === 'batch') {
    if (
      typeof req.callId !== 'string' ||
      req.callId === '' ||
      (req.feedback !== -1 && req.feedback !== 0)
    ) {
      return invalidRequest(
        'batch 动作需 callId 与 feedback ∈ {-1,0}（事件级 👍 不存在）',
      )
    }
    if (req.note !== undefined && typeof req.note !== 'string') {
      return invalidRequest('note 需 string 载荷')
    }
    return service.recallFeedback({
      projectId: req.projectId,
      action: 'batch',
      callId: req.callId,
      feedback: req.feedback,
      ...(req.note !== undefined ? { note: req.note } : {}),
    })
  }
  return invalidRequest('recallFeedback action 需 row | batch')
}

export interface KnowledgeRpcHandlerDeps {
  readonly service: KnowledgeConnectionService
  /** projects 数据源现查（数据源不成立 = projects 端点 typed unavailable——不阻 knowledge 端点） */
  readonly projects: () => ForgeProjectsSource | undefined
}

/**
 * 连接 RPC handler 工厂（endpoint 分发单点——dispatch 表与 client 映射表
 * 共享锚对账：CONNECTION_ENDPOINT_BY_CHANNEL 值集 = 本 switch case 集）。
 */
export function knowledgeRpcHandler(
  deps: KnowledgeRpcHandlerDeps,
): (
  endpoint: string,
  payload: unknown,
  signal: AbortSignal,
  peer: unknown,
) => Promise<ConnectionRpcHandlerResult> {
  const req = (payload: unknown): Record<string, unknown> =>
    payload !== null && typeof payload === 'object'
      ? (payload as Record<string, unknown>)
      : {}
  return async (endpoint, payload) => {
    try {
      const body = req(payload)
      const invalid = validatePayload(endpoint, body)
      if (invalid !== null) return invalid
      switch (endpoint) {
        case 'knowledge.browse':
          return ok(
            await deps.service.browse({
              projectId: body['projectId'] as string,
            }),
          )
        case 'knowledge.listEntries':
          return ok(
            await deps.service.listEntries(body as unknown as ListEntriesQuery),
          )
        case 'knowledge.entryDetail':
          return ok(
            await deps.service.getEntryDetail(
              body as unknown as EntryDetailQuery,
            ),
          )
        case 'knowledge.heat':
          return ok(await deps.service.heatByEntry(body['projectId'] as string))
        case 'knowledge.sessionRecall':
          return ok(
            await deps.service.sessionRecall(
              body as unknown as SessionRecallQuery,
            ),
          )
        case 'knowledge.entryAction':
          return ok(
            await dispatchEntryAction(
              deps.service,
              body as unknown as EntryActionRequest,
            ),
          )
        case 'knowledge.recallFeedback':
          return ok(
            await dispatchRecallFeedback(
              deps.service,
              body as unknown as RecallFeedbackRequest,
            ),
          )
        case 'projects.list': {
          const projects = deps.projects()
          if (projects === undefined)
            return fail(
              'ERR_WORKSPACE_NOT_REGISTERED',
              'projects 数据源形状劣形（workspaceRegistry 投影不合期望形状）',
            )
          return ok(await projects.listProjects())
        }
        case 'projects.get': {
          const projects = deps.projects()
          if (projects === undefined)
            return fail(
              'ERR_WORKSPACE_NOT_REGISTERED',
              'projects 数据源形状劣形（workspaceRegistry 投影不合期望形状）',
            )
          return ok(await projects.getProject(body['id'] as string))
        }
        default:
          return fail(
            'internal',
            `knowledge 连接通道未知 endpoint：${endpoint}（映射表 = shared/connection-rpc CONNECTION_ENDPOINT_BY_CHANNEL）`,
          )
      }
    } catch (error) {
      return errorResult(error)
    }
  }
}

/**
 * 单 endpoint 精确路由工厂（session-log-export 同型——官方 ConnectionFetchRoute）：
 * ClientRequest 信封解析（官方 schema 门）→ method↔endpoint 校验 → handler 分派 →
 * ServerResponse 信封应答（浏览器 caller parseConnectionResponse 消费形状）。
 */
function knowledgeFetchRoute(
  endpoint: string,
  deps: KnowledgeRpcHandlerDeps,
): ConnectionFetchRouteFace {
  const path = `${API_PATH}/${endpoint}`
  const handler = knowledgeRpcHandler(deps)
  return {
    path,
    methods: ['POST'],
    requestBody: 'buffered',
    fetch: async (request) => {
      let rpcId = ''
      try {
        const parsed = clientRequestSchema.safeParse(await request.json())
        if (!parsed.success) {
          return Response.json(
            {
              type: 'server-response',
              rpcId: 'invalid',
              result: {
                ok: false,
                error: {
                  code: 'gateway/bad-request',
                  message: 'invalid client-request message',
                  details: {},
                },
              },
            },
            { status: 400 },
          )
        }
        rpcId = parsed.data.rpcId
        if (parsed.data.method !== endpoint) {
          return Response.json({
            type: 'server-response',
            rpcId,
            result: {
              ok: false,
              error: {
                code: 'gateway/bad-request',
                message: `method ${JSON.stringify(parsed.data.method)} does not match endpoint ${JSON.stringify(endpoint)}`,
                details: {},
              },
            },
          })
        }
        const result = await handler(
          endpoint,
          parsed.data.payload,
          request.signal,
          undefined,
        )
        return Response.json({ type: 'server-response', rpcId, result })
      } catch (cause) {
        return Response.json(
          {
            type: 'server-response',
            rpcId,
            result: {
              ok: false,
              error: { code: 'internal', message: String(cause), details: {} },
            },
          },
          { status: 200 },
        )
      }
    },
  }
}

/**
 * /api 精确路由族注册（host 半 apply 期一次——返回合并注销器；connection 为 inject
 * 硬声明，fetch.register 恒在场——直接取，零缺席守卫，劣形即崩）。
 */
export function registerKnowledgeConnectionRpc(
  connection: HostConnectionFace,
  deps: KnowledgeRpcHandlerDeps,
): () => void {
  const register = connection.fetch.register
  const disposers: Array<() => void> = []
  for (const endpoint of Object.values(CONNECTION_ENDPOINT_BY_CHANNEL)) {
    const dispose = register.call(
      connection.fetch,
      knowledgeFetchRoute(endpoint, deps),
    )
    disposers.push(() => {
      try {
        void Promise.resolve(dispose?.()).catch(() => {})
      } catch {
        // 注销失败不阻卸载（fiber 级联拆卸兜底）
      }
    })
  }
  return () => {
    for (const dispose of disposers) dispose()
  }
}

/** 官方 workspaceRegistry 形状校验（list/get 函数面） */
export function isWorkspaceRegistryFace(
  value: unknown,
): value is WorkspaceRegistryFace {
  if (value === null || typeof value !== 'object') return false
  const candidate = value as Partial<WorkspaceRegistryFace>
  return (
    typeof candidate.list === 'function' && typeof candidate.get === 'function'
  )
}

/**
 * 行 → 主检出归拢（归拢解析器——spec §3.4 列表归拢，M2 搬运锚点）：
 * 保留段内 worktree 行按 MARKER_PATTERN 词法归拢到主检出根（lib-path 单源，不抄字面量），
 * 非保留段原样；键 = projectKeyOf(canonical(主检出))。normPath 供同键多行取最短代表。
 */
function collapseRegistryRow(row: {
  id: string
  path: string
  title: string
}): {
  row: { id: string; path: string; title: string }
  key: string
  rawKey: string
  mainPath: string
  normPath: string
} {
  const marker = MARKER_PATTERN.exec(row.path)
  const mainPath = marker === null ? row.path : row.path.slice(0, marker.index)
  return {
    row,
    mainPath,
    key: projectKeyOf(canonicalWsPath(mainPath)),
    rawKey: projectKeyOf(canonicalWsPath(row.path)),
    normPath: canonicalWsPath(row.path),
  }
}

/** 同键多行取归一后路径最短的代表行（主检出行恒短于其 worktree 行——路径严格更短） */
function shortestCollapsedRow(
  rows: ReturnType<typeof collapseRegistryRow>[],
): ReturnType<typeof collapseRegistryRow> | undefined {
  return rows.reduce<ReturnType<typeof collapseRegistryRow> | undefined>(
    (best, c) =>
      best === undefined || c.normPath.length < best.normPath.length ? c : best,
    undefined,
  )
}

/**
 * 官方 workspace 行 → ProjectSummary 投影（archived 概念官方注册行缺席——恒 false）。
 * fix-11 B 方案·身份统一：行 id = 归拢到主检出后 projectKeyOf 派生稳定 forge project key
 *（lib-path 单源——plugins/project 同款先例），workspaceId 归位官方 workspace id
 * 关联列——两字段不再同值；派生键与 knowledge_registry 注册行解析同域。
 * spec §3.4：worktree 行先归拢到主检出再派生键——worktree 行不再独立成条。
 */
function registryRowToSummary(row: {
  id: string
  path: string
  title: string
}): ProjectSummary {
  const collapsed = collapseRegistryRow(row)
  return {
    id: collapsed.key,
    workspaceId: row.id,
    name: row.title,
    wsPath: collapsed.mainPath,
    archived: false,
  }
}

/** 官方 workspaceRegistry → projects 数据源投影（官方宿主形态——添加项目向导注册行） */
export function registryProjectsSource(
  registry: WorkspaceRegistryFace,
): ForgeProjectsSource {
  return {
    listProjects: async () => {
      // 行先经归拢解析器归一到主检出再派生键：一项目一条，代表取归一后路径最短的行
      const collapsed = (await registry.list()).map(collapseRegistryRow)
      const byKey = new Map<string, ReturnType<typeof collapseRegistryRow>>()
      for (const c of collapsed) {
        const best = byKey.get(c.key)
        if (best === undefined || c.normPath.length < best.normPath.length)
          byKey.set(c.key, c)
      }
      return [...byKey.values()].map((c) => registryRowToSummary(c.row))
    },
    getProject: async (id: string): Promise<Project | null> => {
      // 派生键域内反查（官方 get(id) 面 = workspace 域 id，不在本源 id 域——逐行现归拢比对）：
      // 命中归拢键或该行自身路径派生键皆可；worktree 派生键命中时返回其归拢组的主检出代表
      //（同键多行取归一后路径最短者）
      const collapsed = (await registry.list()).map(collapseRegistryRow)
      const groupKeys = new Set(
        collapsed
          .filter((c) => c.key === id || c.rawKey === id)
          .map((c) => c.key),
      )
      const row = shortestCollapsedRow(
        collapsed.filter((c) => groupKeys.has(c.key)),
      )
      if (row === undefined) return null
      return {
        id: row.key,
        workspaceId: row.row.id,
        wsPath: row.mainPath,
        name: row.row.title,
        forgeDir: '',
        forgeDirExternal: false,
        archived: false,
        createdAt: '',
        updatedAt: '',
      }
    },
  }
}
