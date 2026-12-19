// knowledge_write tool 定义（严契约写入门）。参数 snake_case（dsh tool
// 惯例）；必要性三问为 agent 自判必答项（stable/non_trivial/value + reason——不过不写）；
// 五类 type 预判 + 查重归并建议随回执返回（不拒收）；version_of 显式声明同概念版本化
//（复用 id 走 supersedes 链，与 candidate_of 互斥）。
// 契约边界（knowledge-domain-desc-write-param）：必要性三问门只约束条目正文——
// domain_description 不走条目门，走 setDomainDescription 同源描述校验（同现/非空一句）。
// 定义机械（AGENTS 工具 schema 纪律）：经官方 @deepseek-ai/dsh-tools 的 defineTool 定义——入参由
// parameters 作者方言推导（InferArgs），返回值由 output.schema（ValueSchemaSpec 方言）
// 推导（InferValue）；成功支顶层 additionalProperties:false，嵌套归并建议对象开放。
// necessity.stable 等带点号参数键保持平铺字符串键（enforced JSON schema subset 无嵌套
// object——参数面平铺，执行点聚合为服务面 NecessityAnswers）。入参形状收窄归官方前置
// 校验（ToolArgsError 拒，执行体不触达）；方言表达不了的约束留在执行点——必填文本
// 非空、domain_description 与 domain 同现约束。
import {
  defineTool,
  type InferArgs,
  type InferValue,
} from '@deepseek-ai/dsh-tools'
import type { KnowledgeWriteQuery, NecessityAnswers } from '../service/types.js'
import type { ToolExecFace } from './faces.js'
import type { KnowledgeToolDeps } from './index.js'
import { sessionContextOf, unboundSessionError } from './session.js'

/** 入参 schema（作者方言——defineTool 唯一真源，入参类型由此推导；点号键平铺） */
const WRITE_PARAMETERS = {
  title: {
    type: 'string',
    required: true,
    description:
      'Entry title (display name; the slug id is generated once from it or from slug_hint).',
  },
  summary: {
    type: 'string',
    required: true,
    description:
      'Frontmatter summary (original abstract — the read-abstract layer returns it verbatim).',
  },
  keywords: {
    type: 'array',
    required: true,
    items: { type: 'string' },
    description: 'Keyword tags (lowercase normalized controlled vocabulary).',
  },
  body: {
    type: 'string',
    required: true,
    description: 'Markdown body (the full document content).',
  },
  domain: {
    type: 'string',
    description:
      '知识目录内相对路径，最多 3 级（如 lessons/windows）。优先归入与主题匹配的最深既有子域；子域名须自释义；仅当没有父域容纳时才新建。',
  },
  domain_description: {
    type: 'string',
    description:
      '域简介 upsert（可选，须与 domain 同现生效——无则新增、同值幂等、异值更新；非空一句）。',
  },
  type: {
    type: 'string',
    description:
      'One of conventions | pitfalls | decisions | lessons | facts (five-type machine pre-check applies).',
  },
  procedure: {
    type: 'boolean',
    description:
      'Optional procedure form tag (independent dimension — never rewrites the type judgement).',
  },
  slug_hint: {
    type: 'string',
    description:
      'English translation hint for a non-ASCII title (slug id generation chain fallback).',
  },
  version_of: {
    type: 'string',
    description:
      'Existing entry id when this write is a same-concept update (same-id versioning via supersedes; mutually exclusive with candidate_of).',
  },
  scope: {
    type: 'string',
    enum: ['project', 'global'],
    description:
      'Write target: "project" (default — the caller\'s project knowledge base) or "global" (the global cross-project knowledge base).',
  },
  'necessity.stable': {
    type: 'boolean',
    required: true,
    description:
      'Mandatory three-question gate ①: long-term stable (not one-off session context).',
  },
  'necessity.non_trivial': {
    type: 'boolean',
    required: true,
    description:
      'Mandatory three-question gate ②: non-commonsense (generic engineering common sense does not belong here).',
  },
  'necessity.value': {
    type: 'boolean',
    required: true,
    description:
      'Mandatory three-question gate ③: estimated value for this project domain.',
  },
  'necessity.reason': {
    type: 'string',
    description:
      'Optional rationale (visible in the discard trace when the gate fails).',
  },
} as const

type WriteToolArgs = InferArgs<typeof WRITE_PARAMETERS>
export type { WriteToolArgs }

/** 输出 schema（ValueSchemaSpec 方言——顶层严格（仅 outcome 必填），嵌套归并建议对象开放） */
const WRITE_OUTPUT_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  properties: {
    outcome: {
      type: 'string',
      required: true,
      description: 'written | not-written | rejected',
    },
    id: {
      type: 'string',
      description: 'entry slug id (stable, agent-visible)',
    },
    versionTs: { type: 'string' },
    filePath: { type: 'string' },
    typeJudged: { oneOf: [{ type: 'string' }, { type: 'null' }] },
    typePending: { type: 'boolean' },
    mergeSuggestions: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: true,
        properties: {
          id: { type: 'string', required: true },
          title: { type: 'string', required: true },
          basis: { type: 'string', required: true },
          similarity: { type: 'number' },
        },
      },
    },
    candidateOf: { type: 'string' },
    supersedes: { type: 'string' },
    domainUnbound: {
      type: 'string',
      description:
        'written 子域无简介且本次未携 domain_description 时携带该域路径——回执 HINT 提示下次补齐',
    },
    domainDesc: {
      type: 'string',
      description:
        'domain_description upsert 三态：created | unchanged | updated',
    },
    slugFallbackNotice: {
      type: 'string',
      description:
        'slug_hint 缺席且生成链落到域前缀短哈希兜底层时携带——回执 HINT 提示下次可携 slug_hint',
    },
    reason: { type: 'string' },
    field: { type: 'string' },
    detail: { type: 'string' },
  },
} as const

type WriteToolValue = InferValue<typeof WRITE_OUTPUT_SCHEMA>

/** 方言表达不了的执行点收窄（前置校验已保证形状）：必填文本非空 + 域简介同现约束 */
function checkWriteContract(args: WriteToolArgs): void {
  for (const key of ['title', 'summary', 'body'] as const) {
    if (args[key].trim() === '')
      throw new Error(`knowledge_write: ${key} must be a non-empty string`)
  }
  if (args.domain_description !== undefined && args.domain === undefined) {
    throw new Error(
      'knowledge_write: domain_description must be passed together with domain (co-occurrence constraint)',
    )
  }
}

/** 回执 → 模型可见文本（written：id/版本/建议；not-written/rejected：拒因与弃置依据） */
function renderWrite(
  _args: WriteToolArgs,
  v: WriteToolValue,
): { type: 'text'; text: string }[] {
  if (v.outcome === 'written') {
    const lines = [
      `written: id=${v.id} version=${v.versionTs}`,
      `file: ${v.filePath}`,
      `type=${String(v.typeJudged ?? '(none)')}${v.typePending ? ' (pending — low-confidence judgement, procedure default applied)' : ''}`,
      ...(v.supersedes !== undefined
        ? [`supersedes: ${v.supersedes} (same-id versioning)`]
        : []),
      ...(v.candidateOf !== undefined
        ? [
            `candidate_of: ${v.candidateOf} (suspected duplicate — merge suggestion)`,
          ]
        : []),
      ...(v.domainDesc !== undefined ? [`domain_desc: ${v.domainDesc}`] : []),
      ...(v.domainUnbound !== undefined
        ? [
            `HINT: 该域 '${v.domainUnbound}' 尚无简介——下次写入携带 domain_description 即可补齐（须与 domain 同现）`,
          ]
        : []),
      ...(v.slugFallbackNotice !== undefined
        ? [`HINT: ${v.slugFallbackNotice}`]
        : []),
      ...((v.mergeSuggestions?.length ?? 0) > 0
        ? [
            `merge suggestions:`,
            ...(v.mergeSuggestions ?? []).map(
              (s) =>
                `  - ${s.id} (${s.basis}, ${String(s.similarity ?? '')}) — consider versioning (version_of=${s.id}) or merging instead`,
            ),
          ]
        : []),
    ]
    return [{ type: 'text', text: lines.join('\n') }]
  }
  if (v.outcome === 'not-written') {
    return [
      {
        type: 'text',
        text: `not-written: necessity gate failed — ${v.detail}`,
      },
    ]
  }
  const base = `rejected (${v.reason}${v.field !== undefined ? `: ${v.field}` : ''}): ${v.detail}`
  // 失败回执 HINT（formatErr 形制追加修正动作——domain_description 拒例指明同现/非空约束）
  if (v.reason === 'illegal-description') {
    return [
      {
        type: 'text',
        text: `${base}\nHINT: domain_description 须与非根域 domain 同现且为非空一句（域路径 ≤3 级/≤500 字符）——修正后重试`,
      },
    ]
  }
  return [{ type: 'text', text: base }]
}

/** tool 定义工厂（deps 注入服务与解析器——纯函数体） */
export function createWriteTool(deps: KnowledgeToolDeps) {
  return defineTool({
    name: 'knowledge_write',
    description:
      'Write one knowledge entry to the registered project knowledge base (strict contract). A mandatory self-judged necessity gate applies: the write is skipped unless the knowledge is long-term stable, non-commonsense, and valuable for this project. The slug id is generated once (title normalization / slug_hint / keywords / hash fallback) and never changes; pass version_of to version an existing entry (same id, supersedes chain) instead of creating a duplicate. Duplicate-detection returns merge suggestions (never rejects). Strict rejections: illegal domain path, YAML round-trip loss, missing required fields.',
    parameters: WRITE_PARAMETERS,
    output: {
      schema: WRITE_OUTPUT_SCHEMA,
      render(args, value) {
        return renderWrite(args, value)
      },
    },
    async execute(
      args: WriteToolArgs,
      exec: ToolExecFace,
    ): Promise<WriteToolValue> {
      checkWriteContract(args)
      const session = sessionContextOf(exec)
      if (session.cwd === undefined) throw unboundSessionError(session)
      const projectId = await deps.resolveProjectId(session.cwd)
      if (projectId === undefined) throw unboundSessionError(session)
      // 三问平铺键 → 服务面 NecessityAnswers 聚合（执行点唯一聚合缝）
      const necessity: NecessityAnswers = {
        stable: args['necessity.stable'],
        nonTrivial: args['necessity.non_trivial'],
        value: args['necessity.value'],
        ...(args['necessity.reason'] !== undefined
          ? { reason: args['necessity.reason'] }
          : {}),
      }
      const q: KnowledgeWriteQuery = {
        projectId,
        sessionId: session.sessionId,
        title: args.title,
        summary: args.summary,
        keywords: [...args.keywords],
        body: args.body,
        ...(args.domain !== undefined ? { domain: args.domain } : {}),
        ...(args.domain_description !== undefined
          ? { domainDescription: args.domain_description }
          : {}),
        ...(args.type !== undefined ? { type: args.type } : {}),
        ...(args.procedure === true ? { procedure: true } : {}),
        ...(args.slug_hint !== undefined ? { slugHint: args.slug_hint } : {}),
        ...(args.version_of !== undefined
          ? { versionOf: args.version_of }
          : {}),
        ...(args.scope !== undefined ? { scope: args.scope } : {}),
        necessity,
      }
      // KnowledgeWriteOutcome 与 output.schema 推导形状同构（嵌套建议只读数组与宽记录
      // 索引签名缺于服务类型面——单断言收口，不允许 as unknown as 双重强转，同 browse 先例）
      return (await deps.knowledge.write(q)) as WriteToolValue
    },
  })
}
