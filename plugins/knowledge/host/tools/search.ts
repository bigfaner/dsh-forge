// knowledge_search tool 定义（定位：业务——agentic search 编排层）。
// 编排语义（stage④ 1.4 收敛）：agent 可选定域（domain_prefix）+ 自由词面（text）→
// 服务端全域检索（BM25 三因子）→ rerank 取前 limit（默认 3）条 → 粗筛零命中且指定了域
// → 自动弃域重试一次。keywords 调用参数退役（agent 无从预知条目标签词汇，实践恒空）——
// 词面统一走 text（keywords 列仍为 BM25 匹配面元数据，query 词元照常命中）。返回 =
// { hint, hits }（hint = 单条检索说明字符串，承载编排裁决与零命中动作指引，无则 null；
// 命中行已带 summary——检索主流程不经 read_abstract）。retry 参数维持现役：标记换词
// 重试调用，仍零命中时 hint 明示不要再检索。
// 定义机械（AGENTS §1.10）：经官方 @deepseek-ai/dsh-tools 的 defineTool 定义——入参由
// parameters 作者方言推导（InferArgs），返回值由 output.schema（ValueSchemaSpec 方言）
// 推导（InferValue）；成功支顶层 additionalProperties:false，嵌套命中行对象开放。入参
// 形状收窄归官方前置校验（ToolArgsError 拒，执行体不触达）；方言表达不了的约束留在
// 执行点——limit 为正整数（作者方言无 minimum）。
import { randomUUID } from 'node:crypto'
import {
  defineTool,
  type InferArgs,
  type InferValue,
} from '@deepseek-ai/dsh-tools'
import type { SearchHit, SearchQuery } from '../service/types.js'
import type { ToolExecFace } from './faces.js'
import type { KnowledgeToolDeps } from './index.js'
import { sessionContextOf, unboundSessionError } from './session.js'

/** 入参 schema（作者方言——defineTool 唯一真源，入参类型由此推导；全可选，keywords 退役） */
const SEARCH_PARAMETERS = {
  domain_prefix: {
    type: 'string',
    description:
      'Optional domain path prefix (e.g. "backend/api") picked from the <knowledge-domains> block; omit if unsure. Dropped automatically on zero hits (retry without it, noted in the hint).',
  },
  text: {
    type: 'string',
    description:
      'Free-text query — matched against entry titles, summaries and keywords (BM25); short terms or phrases work best, not full question sentences.',
  },
  limit: {
    type: 'integer',
    description: 'Cap on selected hits returned after rerank (default 3).',
  },
  retry: {
    type: 'boolean',
    description:
      'Set true when this call is a reworded retry. On zero hits the hint then instructs you to stop searching instead of retrying again.',
  },
} as const

type SearchToolArgs = InferArgs<typeof SEARCH_PARAMETERS>
export type { SearchToolArgs }

/** 输出 schema（ValueSchemaSpec 方言——顶层严格，嵌套命中行对象开放；hit 七字段必填） */
const SEARCH_OUTPUT_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  properties: {
    hint: {
      oneOf: [{ type: 'string' }, { type: 'null' }],
      required: true,
      description:
        'single search note: orchestration facts and zero-hit action guidance — read before the hits',
    },
    hits: {
      type: 'array',
      required: true,
      description:
        'Reranked hits (score descending, at most limit rows) — every row already carries the summary.',
      items: {
        type: 'object',
        additionalProperties: true,
        properties: {
          entryId: {
            type: 'integer',
            required: true,
            description:
              'index rowid (diagnostic only — not the knowledge_read key)',
          },
          frontmatterId: {
            type: 'string',
            required: true,
            description:
              'stable slug id — the unified identity key across knowledge tools (knowledge_read / knowledge_read_abstract)',
          },
          title: { type: 'string', required: true },
          summary: { type: 'string', required: true },
          domainPath: { type: 'string', required: true },
          score: { type: 'number', required: true },
          effectiveRank: {
            type: 'number',
            required: true,
            description:
              'admission rank: 1.0 confirmed / 0.6 unconfirmed / 0.4 conflict-isolated / 0.2 superseded-redirect',
          },
        },
      },
    },
  },
} as const

type SearchToolValue = InferValue<typeof SEARCH_OUTPUT_SCHEMA>
export type { SearchToolValue }

/** 单命中行（output.schema 推导的元素形状——SearchHit 结构镜像） */
type HitRow = SearchToolValue['hits'][number]

/** 方言外约束（执行点）：limit 为正整数（作者方言无 minimum） */
function checkPositiveLimit(args: SearchToolArgs): void {
  if (
    args.limit !== undefined &&
    (!Number.isInteger(args.limit) || args.limit <= 0)
  ) {
    throw new Error('knowledge_search: limit must be a positive integer')
  }
}

/** 单命中行渲染（摘要先行：标题/域/摘要/得分/rank——id 恒为 slug（frontmatterId），knowledge_read 的钥匙） */
function renderHit(hit: HitRow): string {
  return `- [${hit.domainPath}] ${hit.title} (${hit.frontmatterId}, score ${hit.score.toFixed(2)}, rank ${hit.effectiveRank.toFixed(1)}) — ${hit.summary}`
}

/** 查询回显行（诚实回执——回显查询词与过滤条件，零兜底：不注入建议） */
function searchEcho(args: SearchToolArgs): string {
  const parts: string[] = []
  if (args.domain_prefix !== undefined)
    parts.push(`domain_prefix="${args.domain_prefix}"`)
  if (args.text !== undefined) parts.push(`text="${args.text}"`)
  if (args.limit !== undefined) parts.push(`limit=${String(args.limit)}`)
  if (args.retry !== undefined) parts.push(`retry=${String(args.retry)}`)
  return parts.length > 0 ? parts.join(', ') : 'no filters (all domains)'
}

/** 单次检索尝试（text 词面 + 可选域前缀；limit 由 base 携带（缺省 3）——
 * 服务面截断与召回落账同源，保证工具出参与 recall_logs 行数一致） */
async function searchAttempt(
  search: (q: SearchQuery) => Promise<readonly SearchHit[]>,
  base: Omit<SearchQuery, 'domainPrefix'>,
  domainPrefix: string | undefined,
): Promise<readonly SearchHit[]> {
  return search({
    ...base,
    ...(domainPrefix !== undefined ? { domainPrefix } : {}),
  })
}

/** 去重（同条目取最高分）→ score 降序 rerank → 截前 limit 条。
 * frontmatterId 恒在场（rebuild 拒收无 id 文件——索引供数保证），全工具 slug 身份键。 */
function unionRerank(all: readonly SearchHit[], limit: number): SearchHit[] {
  const best = new Map<number, SearchHit>()
  for (const h of all) {
    const prev = best.get(h.entryId)
    if (prev === undefined || h.score > prev.score) best.set(h.entryId, h)
  }
  return [...best.values()].sort((a, b) => b.score - a.score).slice(0, limit)
}

/** 零命中动作指引（retry 语义：首查可重试一次；重试仍零 → 终止检索） */
function zeroHitHint(retry: boolean): string {
  return retry
    ? 'zero hits on retry — do not search again; treat the knowledge base as having no such content and fall back to original files.'
    : 'zero hits. You may reword once and retry with retry=true.'
}

/** tool 定义工厂（deps 注入服务与解析器——纯函数体，无插件级状态） */
export function createSearchTool(deps: KnowledgeToolDeps) {
  return defineTool({
    name: 'knowledge_search',
    description:
      'Search the registered knowledge bases (all registered domains are covered). Optionally pick a domain first (domain_prefix from the <knowledge-domains> block, omit if unsure) and pass a free-text query — results are reranked by score and capped to limit (default 3). Every hit already carries the entry summary. On zero hits the hint tells you what to do: reword once with retry=true, or stop searching when told to. Read the hint before the hits.',
    parameters: SEARCH_PARAMETERS,
    output: {
      schema: SEARCH_OUTPUT_SCHEMA,
      render(args, value) {
        return renderOutcome(args, value)
      },
    },
    async execute(
      args: SearchToolArgs,
      exec: ToolExecFace,
    ): Promise<SearchToolValue> {
      checkPositiveLimit(args)
      // 会话归因派生（roundtable2 B2——sessionContextOf 唯一派生点，每调用期现派生零缓存；
      // fail-soft 双 NULL + warn diag）
      const session = sessionContextOf(exec, deps.emit)
      if (session.cwd === undefined) throw unboundSessionError(session)
      const projectId = await deps.resolveProjectId(session.cwd)
      if (projectId === undefined) throw unboundSessionError(session)
      // 调用锚：域弃重试与首发共用同 call（hint 为该逻辑调用的写时点结果事实——
      // annotateSearchHint 按此回填同 call 行 query_json 快照键）
      const callId = randomUUID()
      const limit = args.limit ?? 3
      const base: Omit<SearchQuery, 'domainPrefix'> = {
        projectId,
        sessionId: session.sessionId,
        callId,
        limit,
        ...(args.text !== undefined ? { text: args.text } : {}),
        ...(session.turnSeq !== undefined ? { turnSeq: session.turnSeq } : {}),
        ...(session.triggerText !== undefined
          ? { triggerText: session.triggerText }
          : {}),
      }
      const isRetry = args.retry === true
      const parts: string[] = []

      const first = await searchAttempt(
        deps.knowledge.search.bind(deps.knowledge),
        base,
        args.domain_prefix,
      )
      let merged = unionRerank(first, limit)
      if (merged.length === 0 && args.domain_prefix !== undefined) {
        const second = await searchAttempt(
          deps.knowledge.search.bind(deps.knowledge),
          base,
          undefined,
        )
        const retried = unionRerank(second, limit)
        if (retried.length > 0) {
          parts.push(
            `domain "${args.domain_prefix}" was dropped after zero hits; retried across all domains — ${retried.length} hit(s) found.`,
          )
          merged = retried
        } else {
          parts.push(
            `domain "${args.domain_prefix}" was dropped after zero hits; the retry across all domains found nothing.`,
          )
        }
      }
      if (merged.length === 0) parts.push(zeroHitHint(isRetry))
      const hint = parts.length > 0 ? parts.join(' ') : null
      // hint 落 query_json 快照键（零新列——写时点结果事实，回填同 call 行）
      if (hint !== null) deps.knowledge.annotateSearchHint({ callId, hint })
      // SearchHit 与 output.schema 推导元素形状同构（additionalProperties:true 的宽记录
      // 索引签名缺于服务类型面——单断言收口，不允许 as unknown as 双重强转，同 browse 先例）
      return { hint, hits: merged as SearchToolValue['hits'] }
    },
  })
}

/** 检索结果 → 模型可见文本（hint 行在前；零命中且无 hint = 诚实空回执，零兜底） */
function renderOutcome(
  args: SearchToolArgs,
  value: SearchToolValue,
): { type: 'text'; text: string }[] {
  const { hint, hits } = value
  const lines = hint !== null ? [`hint: ${hint}`] : []
  if (hits.length === 0) {
    if (hint === null) {
      lines.push(
        `No knowledge entries matched (zero hits). Query: ${searchEcho(args)}. Zero hits means zero hits — no fallback was performed.`,
      )
    } else {
      lines.push(`Query: ${searchEcho(args)}.`)
    }
  } else {
    lines.push(...hits.map(renderHit))
  }
  return [{ type: 'text', text: lines.join('\n') }]
}
