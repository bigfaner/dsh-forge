// knowledge_browse tool 定义（knowledge-browse-tool 1.3 重构——定位：业务）。域内条目
// 清单模式（browseEntries 服务读法）：浏览域内文档的 title/keywords/摘要/状态（身份键
// = slug）。排序默认 confirmed 优先、同状态按创建序（order='created' 切纯创建序）；
// offset（默认 0）/limit（默认 5）分页。域目录树不再入工具面——动态域索引段每 turn
// 实时注入系统提示词（session-prompt 闭包求值），树查询是冗余形态。只读导航动词：
// browse 调用落 recall_logs 账（verb='browse'，会话轮卡可归因）但入账不计热——热度终式
// 仅 read 计分（KNOWLEDGE_HEAT_TERM），browse/search/read-abstract 均为零贡献。
// 定义机械（AGENTS §1.10）：经官方 @deepseek-ai/dsh-tools 的 defineTool 定义——入参由
// parameters 作者方言推导（InferArgs），返回值由 output.schema（ValueSchemaSpec 方言）
// 推导（InferValue）；成功支顶层 additionalProperties:false，嵌套条目对象开放。入参
// 形状收窄归官方前置校验（ToolArgsError 拒，执行体不触达）；方言表达不了的约束留在
// 执行点——offset 不小于 0、limit 取 1 到 50（作者方言无 minimum/maximum）。
import {
  defineTool,
  type InferArgs,
  type InferValue,
} from '@deepseek-ai/dsh-tools'
import type { KnowledgeToolDeps } from './index.js'
import { sessionContextOf, unboundSessionError } from './session.js'
import type { ToolExecFace } from './faces.js'

/** 单页条数上限（防编排面失控——超出截断上限即拒收） */
const MAX_LIMIT = 50

/** 入参 schema（作者方言——defineTool 唯一真源，入参类型由此推导；order 枚举入方言） */
const BROWSE_PARAMETERS = {
  domain: {
    type: 'string',
    required: true,
    description:
      'Domain path to list entries from (exact domain or subtree prefix, e.g. "lessons" or "lessons/windows") — pick one from the <knowledge-domains> block.',
  },
  offset: { type: 'integer', description: 'Pagination offset (default 0).' },
  limit: { type: 'integer', description: 'Page size (default 5, cap 50).' },
  order: {
    type: 'string',
    enum: ['status', 'created'],
    description:
      '"status" (default — confirmed first, same status by creation order) or "created" (pure creation order).',
  },
} as const

type BrowseToolArgs = InferArgs<typeof BROWSE_PARAMETERS>

/** 输出 schema（ValueSchemaSpec 方言——顶层严格，嵌套条目对象开放；条目六字段必填） */
const ENTRIES_OUTPUT_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  properties: {
    entries: {
      type: 'array',
      required: true,
      description:
        'Page of entries with title, keywords, summary and status (identity key = frontmatterId).',
      items: {
        type: 'object',
        additionalProperties: true,
        properties: {
          frontmatterId: {
            type: 'string',
            required: true,
            description:
              'stable slug id — the unified identity key (knowledge_read / knowledge_read_abstract)',
          },
          title: { type: 'string', required: true },
          summary: { type: 'string', required: true },
          keywords: {
            type: 'array',
            required: true,
            items: { type: 'string' },
          },
          status: {
            type: 'string',
            required: true,
            description: 'confirmed | unconfirmed | superseded',
          },
          domainPath: { type: 'string', required: true },
        },
      },
    },
  },
} as const

type BrowseToolValue = InferValue<typeof ENTRIES_OUTPUT_SCHEMA>

/** 分页越界拒绝（方言外约束——offset 不小于 0，limit 取 1..MAX_LIMIT） */
function checkPaginationBounds(args: BrowseToolArgs): void {
  if (args.offset !== undefined && args.offset < 0) {
    throw new Error('knowledge_browse: offset must be a non-negative integer')
  }
  if (args.limit !== undefined && (args.limit < 1 || args.limit > MAX_LIMIT)) {
    throw new Error(
      `knowledge_browse: limit must be an integer in 1..${MAX_LIMIT}`,
    )
  }
}

/** 条目行（output.schema 推导的元素形状——BrowseEntryItem 结构镜像 + 宽记录面） */
type BrowseEntryRow = BrowseToolValue['entries'][number]

/** 条目清单单行渲染（「(slug) 标题 [状态] — 摘要｜keywords: …」；身份键 = slug） */
function renderEntryRow(row: BrowseEntryRow): string {
  const kw =
    row.keywords.length > 0 ? `｜keywords: ${row.keywords.join(', ')}` : ''
  return `- (${row.frontmatterId}) ${row.title} [${row.status}] — ${row.summary}${kw}`
}

/** 查询回显行（诚实回执——回显过滤条件，零兜底） */
function browseEcho(args: BrowseToolArgs): string {
  const parts: string[] = [`domain="${args.domain}"`]
  if (args.offset !== undefined) parts.push(`offset=${String(args.offset)}`)
  if (args.limit !== undefined) parts.push(`limit=${String(args.limit)}`)
  if (args.order !== undefined) parts.push(`order="${args.order}"`)
  return parts.join(', ')
}

/** 条目批 → 模型可见文本（零命中诚实回执：空结果 + 查询回显，零兜底） */
function renderEntries(
  args: BrowseToolArgs,
  rows: readonly BrowseEntryRow[],
): { type: 'text'; text: string }[] {
  const body =
    rows.length === 0
      ? `No entries matched (zero hits). Query: ${browseEcho(args)}. Zero hits means zero hits — no fallback was performed.`
      : rows.map(renderEntryRow).join('\n')
  return [{ type: 'text', text: body }]
}

/** tool 定义工厂（deps 注入服务与解析器——纯函数体，无插件级状态） */
export function createBrowseTool(deps: KnowledgeToolDeps) {
  return defineTool({
    name: 'knowledge_browse',
    description:
      'Browse entries in one knowledge domain (read-only navigation — calls are logged with verb="browse" for session attribution and contribute zero heat). Pass a domain path from the <knowledge-domains> block (exact domain or subtree prefix): returns entries with title, keywords, summary and status, confirmed entries first by default (same status by creation order; order="created" for pure creation order), paged by offset (default 0) and limit (default 5). Every row carries the slug id (frontmatterId) usable by knowledge_read. The domain tree itself is already injected into the system prompt every turn.',
    parameters: BROWSE_PARAMETERS,
    output: {
      schema: ENTRIES_OUTPUT_SCHEMA,
      render(args, value) {
        return renderEntries(args, value.entries)
      },
    },
    async execute(
      args: BrowseToolArgs,
      exec: ToolExecFace,
    ): Promise<BrowseToolValue> {
      checkPaginationBounds(args)
      // 会话归因派生（stage④ 1.5——sessionContextOf 唯一派生点；browse 召回行落账归因）
      const session = sessionContextOf(exec, deps.emit)
      if (session.cwd === undefined) throw unboundSessionError(session)
      const projectId = await deps.resolveProjectId(session.cwd)
      if (projectId === undefined) throw unboundSessionError(session)
      const rows = await deps.knowledge.browseEntries({
        projectId,
        sessionId: session.sessionId,
        domain: args.domain,
        ...(args.offset !== undefined ? { offset: args.offset } : {}),
        ...(args.limit !== undefined ? { limit: args.limit } : {}),
        ...(args.order !== undefined ? { order: args.order } : {}),
        ...(session.turnSeq !== undefined ? { turnSeq: session.turnSeq } : {}),
        ...(session.triggerText !== undefined
          ? { triggerText: session.triggerText }
          : {}),
      })
      // BrowseEntryItem 与 output.schema 推导元素形状同构（服务类型面缺宽记录索引签名——
      // 单断言收口，不允许 as unknown as 双重强转）
      return { entries: rows as BrowseToolValue['entries'] }
    },
  })
}
