// routes.ts —— 面板 fetch 路由族（tech-design §6 面板数据通道 / §13 D4）：
// ctx.connection.fetch.register 精确 /api/expert-squad/* 路由（session-log-export /
// annotutor 先例；官方契约 ConnectionFetchRoute：dsh-client-connection rpc.d.ts:111-129
// —— path/methods(GET|HEAD|POST)/requestBody/fetch，由既有 /api 桥分发，不触 webServer）。
// 路由面 zod 门：入参（查询串/JSON 体）与应答双 schema——非法载荷在任何 handler 逻辑
// 运行前以 400 文本应答（annotutor 先例）；handler 产物不过应答 schema 同样 400（畸形
// 不静默透传）。workspace 参数（D4 钉死）：client 请求显式携带（来源 WorkspaceView.path），
// 经 zod 门校验后原样下传 deps（canonical 化与禁用状态 key 由 state 层承担）——
// 杜绝进程级 cwd 串域。

import { workspaceParamSchema } from './state.js'
import type { ExpertEntry, LayeredExpertEntry } from './registry.js'
import type { ExpertRunPanelEntry } from './dispatch/dispatch.js'
import { z } from 'zod'

/** API 基前缀（精确路由：一个 endpoint 一条路由）。 */
export const EXPERT_SQUAD_API_BASE = '/api/expert-squad'

/**
 * endpoint 名（api-contract §2.1 面板路由 + §7 候选读口：GET list|get|run-state|candidates + POST update|enable|disable）。
 *
 * [演练定位注记（bug 950b845c，sc2-worker-face.spec ③ 废弃注记先例）]：enable/disable
 * HTTP 启停面的 UI 消费已零——Dialog 启停改写 experts.<实例ID>.disabled 配置位（settings
 * revisioned 缝，ui settings/index.tsx expertsConfigWriteOf）。本对面保留为 e2e
 * 演练径的现役消费通道（panel-detail spec step-1 前置 / panel-grid spec step-4 注入）；
 * enable/disable_expert 工具径 = registry.setEnabled 直连，不经本 HTTP 面。
 */
export const EXPERT_SQUAD_ENDPOINTS = [
  'list',
  'get',
  'update',
  'enable',
  'disable',
  'run-state',
  'candidates',
] as const
type ExpertSquadEndpoint = (typeof EXPERT_SQUAD_ENDPOINTS)[number]

/** 精确路由路径。 */
export function expertSquadRoute(endpoint: ExpertSquadEndpoint): string {
  return `${EXPERT_SQUAD_API_BASE}/${endpoint}`
}

/** 官方 exact Fetch-route 镜像（dsh-client-connection ConnectionFetchRoute 面）。 */
export interface FetchRouteLike {
  readonly path: string
  readonly methods: readonly ('GET' | 'HEAD' | 'POST')[]
  readonly requestBody: 'buffered' | 'streaming'
  fetch(request: Request): Promise<Response>
}

/** 官方 connection 服务缝（结构最小面；register 返回官方 disposer，本层不消费）。 */
export interface ConnectionLike {
  readonly fetch: {
    register(route: FetchRouteLike): void
  }
}

// ---- 载荷门（路由面 zod gate）----------------------------------------------

/** GET get 查询门：key + workspace（均必填）。 */
const expertGetQuerySchema = z.object({
  key: z.string().min(1),
  workspace: workspaceParamSchema,
})

/** GET list 查询门：workspace 必填；includeDisabled 经查询串枚举承载。 */
const expertListQuerySchema = z.object({
  workspace: workspaceParamSchema,
  includeDisabled: z
    .enum(['true', 'false'])
    .default('false')
    .transform((v) => v === 'true'),
})

/** POST enable/disable 体门：workspace + key（禁用状态 key 取值点，D4）。 */
const expertEnableBodySchema = z.object({
  workspace: workspaceParamSchema,
  key: z.string().min(1),
})

/** POST update 体门（§8 档案字段；[召唤] 对话建档走同一通道）：name/title/description/tools 必填，skills/model/personaMd 可选。 */
export const expertUpdateBodySchema = z.object({
  workspace: workspaceParamSchema,
  name: z
    .string()
    .min(1)
    .regex(/^[a-z][a-z0-9-]*$/, 'expert key must be a kebab-case identifier'),
  title: z.string().min(1),
  description: z.string().min(1).max(120),
  tools: z.array(z.string().min(1)).min(1),
  skills: z.array(z.string().min(1)).default([]),
  model: z.string().min(1).optional(),
  provider: z.string().min(1).optional(),
  reasoning: z.enum(['low', 'medium', 'high']).optional(),
  personaMd: z.string().optional(),
})

type ExpertUpdateInput = z.infer<typeof expertUpdateBodySchema>

/** GET run-state 查询门：无参（面板运行状态为进程级纯 UI 数据，不带 workspace 维度）。 */
const runStateQuerySchema = z.object({}).passthrough()

/** GET candidates 查询门：无参（候选目录为进程级宿主半读口，不带 workspace 维度）。 */
const candidatesQuerySchema = z.object({}).passthrough()

/** 候选条目（bug c19eb719：候选面 = list_tools/list_skills 同款全模式并集条目）。
 *  source = 条目级来源："global" = 全局层，preset id = 该模式 scope 层（同名先见者
 *  保留来源）；UI 侧呈现「全局」/模式名徽标。 */
interface CandidateEntry {
  readonly name: string
  readonly source: string
}

/** 候选目录应答（tools/skills 字段缺席 = 对应官方目录缺席——client 侧回退兜底语义）。
 *  口径：list_tools/list_skills 同款全模式并集（global ∪ 逐 preset scope 层，bug
 *  6337a936 / c19eb719）；tools 已过滤排除集 EXCLUDED_EXPERT_TOOL_NAMES（7 枚管理/
 *  取数工具；list_experts/delegate_expert 保留）。 */
interface CandidateCatalog {
  /** 工具目录条目（unionToolsCatalog 并集投影 + 排除集过滤）。 */
  readonly tools?: readonly CandidateEntry[]
  /** 技能目录条目（unionSkillsCatalog 并集投影——SkillRegistry 同为分层视图）。 */
  readonly skills?: readonly CandidateEntry[]
}

/** delegate_expert 装配状态（apply 尾部装配结果——run-state 读口暴露，装配降级
 *  不再依赖主进程 stdout 可观测）。status：registered = 委派工具已注册；
 *  degraded = 未注册，reason 携降级原因（subagents-absent / shape-mismatch /
 *  tools-absent）。 */
export type DelegateAssemblyState =
  | { readonly status: 'registered' }
  | { readonly status: 'degraded'; readonly reason: string }

const expertEntryResponseSchema = z.object({
  name: z.string().min(1),
  title: z.string().min(1),
  description: z.string(),
  personaMd: z.string(),
  tools: z.array(z.string()),
  skills: z.array(z.string()),
  model: z.string().optional(),
  provider: z.string().optional(),
  reasoning: z.enum(['low', 'medium', 'high']).optional(),
  origin: z.string().min(1),
  enabled: z.boolean(),
  updatedAt: z.string().min(1),
  sourcePath: z.string().min(1),
  instanceId: z.string().min(1),
  effective: z.boolean().optional(),
})

const expertListResponseSchema = z.array(expertEntryResponseSchema).readonly()

const expertEntryOnlyResponseSchema = expertEntryResponseSchema

const runPanelEntrySchema = z.object({
  childId: z.string().min(1),
  expert: z.string().min(1),
  messageId: z.string().min(1),
  stopReason: z.string().optional(),
  errorCode: z.string().optional(),
  errorGuidance: z.string().optional(),
})

const delegateAssemblyResponseSchema = z.discriminatedUnion('status', [
  z.object({ status: z.literal('registered') }),
  z.object({ status: z.literal('degraded'), reason: z.string().min(1) }),
])

const runStateResponseSchema = z.object({
  entries: z.array(runPanelEntrySchema).readonly(),
  delegate: delegateAssemblyResponseSchema.optional(),
})

const candidateCatalogResponseSchema = z.object({
  tools: z
    .array(
      z.object({
        name: z.string().min(1),
        source: z.string().min(1).optional(),
      }),
    )
    .readonly()
    .optional(),
  skills: z
    .array(
      z.object({
        name: z.string().min(1),
        source: z.string().min(1).optional(),
      }),
    )
    .readonly()
    .optional(),
})

// ---- 依赖面 -----------------------------------------------------------------

/** 路由依赖面（装配层由 registry/state 组合供给；本层只消费该结构）。 */
export interface ExpertRoutesDeps {
  /**
   * 面板列表（1.60 用户裁决：同键全层条目——每条携 origin + effective 位，展示层
   * 聚组数据源；排序由 registry 承担。取用面 get/setEnabled 零改动）。
   */
  list(
    workspace: string,
    includeDisabled: boolean,
  ): Promise<LayeredExpertEntry[]>
  /** 单专家取用（不存在/禁用 → 抛业务错，404/400 文本应答）。 */
  get(workspace: string, key: string): Promise<ExpertEntry>
  /** 启停切换（workspace 经 state 层 canonical 化后做禁用状态 key，D4）；成功返回换新档案。 */
  setEnabled(
    workspace: string,
    key: string,
    enabled: boolean,
  ): Promise<ExpertEntry>
  /** 档案 upsert（update 通道；持久化层由装配侧供给）。 */
  update(input: ExpertUpdateInput): Promise<ExpertEntry>
  /** 面板运行状态读口（subagent/end 换代后的当前快照；纯 UI，不进会话流）。 */
  runState(): ExpertRunPanelEntry[]
  /** delegate 装配状态读口（可选——供给即随 run-state 应答透出 delegate 字段）。 */
  delegateState?(): DelegateAssemblyState
  /** 候选目录读口（可选——缺席 = 应答零字段，client 回退内置兜底清单/并集语义）。 */
  candidates?(): Promise<CandidateCatalog>
}

/**
 * 组装五条精确路由（每 endpoint 一条，official ConnectionFetchRoute 形态）。
 * zod 门语义：载荷非法（含缺 workspace）→ 400 文本、handler 不运行；handler 抛错
 * （键不存在/禁用/写失败）或 handler 产物不过应答 schema → 400 文本（畸形不透传，
 * 含 request.json() 本体失败）。
 */
export function expertSquadRoutes(deps: ExpertRoutesDeps): FetchRouteLike[] {
  /** 应答归一单点：成功 → 应答 schema 校验 → JSON；抛错（含 zod 门）→ 错误消息文本。 */
  const respond = async <S extends z.ZodType>(
    schema: S,
    handle: () => Promise<z.output<S>>,
  ): Promise<Response> => {
    try {
      return Response.json(schema.parse(await handle()))
    } catch (err) {
      return new Response(err instanceof Error ? err.message : String(err), {
        status: 400,
      })
    }
  }

  const post = <B extends z.ZodType, S extends z.ZodType>(
    endpoint: ExpertSquadEndpoint,
    bodySchema: B,
    responseSchema: S,
    handler: (body: z.output<B>) => Promise<z.output<S>>,
  ): FetchRouteLike => ({
    path: expertSquadRoute(endpoint),
    methods: ['POST'],
    requestBody: 'buffered',
    fetch: (request) =>
      respond(responseSchema, async () =>
        handler(bodySchema.parse(await request.json())),
      ),
  })

  const get = <S extends z.ZodType>(
    endpoint: ExpertSquadEndpoint,
    responseSchema: S,
    handler: (query: URLSearchParams) => Promise<z.output<S>>,
  ): FetchRouteLike => ({
    path: expertSquadRoute(endpoint),
    methods: ['GET'],
    requestBody: 'buffered',
    fetch: (request) =>
      respond(responseSchema, () => handler(new URL(request.url).searchParams)),
  })

  return [
    get('list', expertListResponseSchema, async (params) => {
      const query = expertListQuerySchema.parse(Object.fromEntries(params))
      return deps.list(query.workspace, query.includeDisabled)
    }),
    get('get', expertEntryOnlyResponseSchema, async (params) => {
      const query = expertGetQuerySchema.parse(Object.fromEntries(params))
      return deps.get(query.workspace, query.key)
    }),
    post(
      'update',
      expertUpdateBodySchema,
      expertEntryOnlyResponseSchema,
      (body) => deps.update(body),
    ),
    // [演练定位注记（bug 950b845c）]：UI 启停写径已退役（experts.<实例ID>.disabled 配置位
    // ——settings 缝，见 EXPERT_SQUAD_ENDPOINTS 注记）；本对面保留为 e2e 演练消费通道。
    // 启停回包 = 换新档案（bug 34a284e3 契约收敛：client defaultDetailMutations 消费
    // updated.enabled 切状态灯——{ok:true} 即渲染断链；与 update 路由同型）。
    post(
      'enable',
      expertEnableBodySchema,
      expertEntryOnlyResponseSchema,
      (body) => deps.setEnabled(body.workspace, body.key, true),
    ),
    post(
      'disable',
      expertEnableBodySchema,
      expertEntryOnlyResponseSchema,
      (body) => deps.setEnabled(body.workspace, body.key, false),
    ),
    get('run-state', runStateResponseSchema, async (params) => {
      runStateQuerySchema.parse(Object.fromEntries(params))
      const delegate = deps.delegateState?.()
      return {
        entries: deps.runState(),
        ...(delegate !== undefined ? { delegate } : {}),
      }
    }),
    get('candidates', candidateCatalogResponseSchema, async (params) => {
      candidatesQuerySchema.parse(Object.fromEntries(params))
      // 异常分类观测注记：目录读口 handler 抛错（目录面异常/序列化失败）与 zod 门
      // 400 同型归一为 400 文本应答——候选是建议面，无 5xx 分级（client 回退兜底）。
      return (await deps.candidates?.()) ?? {}
    }),
  ]
}

/** 注册路由族（官方正门 ctx.connection.fetch.register，每 endpoint 一条）。 */
export function registerExpertSquadRoutes(
  connection: ConnectionLike,
  deps: ExpertRoutesDeps,
): void {
  for (const route of expertSquadRoutes(deps)) {
    connection.fetch.register(route)
  }
}
