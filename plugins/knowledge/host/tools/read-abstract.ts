// knowledge_read_abstract tool 定义（定位：业务）。参数 schema 与
// KnowledgeService.readAbstract 同构（Interface 3）：projectId/sessionId 由会话
// 上下文解析，agent 面仅见 id（slug——与 knowledge_read 同键，全工具身份面统一）；
// 返回 = EntryAbstract（摘要先行，不含正文——场景⑤口径），不自定形状（AC1）。
// 定义机械（AGENTS §1.10）：经官方 @deepseek-ai/dsh-tools 的 defineTool 定义——入参由
// parameters 作者方言推导（InferArgs），返回值由 output.schema（ValueSchemaSpec 方言）
// 推导（InferValue）；成功支顶层 additionalProperties:false，标量属性无嵌套对象。入参
// 形状收窄归官方前置校验（ToolArgsError 拒，执行体不触达）；方言表达不了的约束留在
// 执行点——id 不得为空/空白串（作者方言无 minLength）。
import {
  defineTool,
  type InferArgs,
  type InferValue,
} from '@deepseek-ai/dsh-tools'
import type { ReadAbstractQuery } from '../service/types.js'
import type { ToolExecFace } from './faces.js'
import type { KnowledgeToolDeps } from './index.js'
import { sessionContextOf, unboundSessionError } from './session.js'

/** 入参 schema（作者方言——defineTool 唯一真源，入参类型由此推导） */
const READ_ABSTRACT_PARAMETERS = {
  id: {
    type: 'string',
    required: true,
    description:
      'The entry id (slug) from a knowledge_search hit (frontmatterId).',
  },
} as const

type ReadAbstractToolArgs = InferArgs<typeof READ_ABSTRACT_PARAMETERS>

/** 输出 schema（EntryAbstract 的注册面镜像——contracts DTO 字段镜像，全字段必填） */
const READ_ABSTRACT_OUTPUT_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  properties: {
    entryId: {
      type: 'integer',
      required: true,
      description: 'index rowid (diagnostic only)',
    },
    frontmatterId: {
      type: 'string',
      required: true,
      description:
        'stable slug id — the unified identity key across knowledge tools',
    },
    title: { type: 'string', required: true },
    summary: { type: 'string', required: true },
    keywords: { type: 'array', required: true, items: { type: 'string' } },
    status: { type: 'string', required: true },
    domainPath: { type: 'string', required: true },
  },
} as const

type ReadAbstractToolValue = InferValue<typeof READ_ABSTRACT_OUTPUT_SCHEMA>

/** EntryAbstract → 模型可见文本（摘要块 + 元数据；正文永不出现） */
function renderAbstract(
  _args: ReadAbstractToolArgs,
  value: ReadAbstractToolValue,
): { type: 'text'; text: string }[] {
  const lines = [
    `# ${value.title} (${value.frontmatterId})`,
    '',
    value.summary,
    '',
    `- domain: ${value.domainPath}`,
    `- keywords: ${value.keywords.join(', ')}`,
    `- status: ${value.status}`,
  ]
  return [{ type: 'text', text: lines.join('\n') }]
}

/** 空串拒绝（方言外约束——作者方言无 minLength；同迁前 parse 口径） */
function checkIdNonEmpty(args: ReadAbstractToolArgs): void {
  if (args.id.trim() === '') {
    throw new Error(
      'knowledge_read_abstract: id must be a non-empty string (the slug id from knowledge_search hits)',
    )
  }
}

/** tool 定义工厂（同 createSearchTool：deps 注入，纯函数体） */
export function createReadAbstractTool(deps: KnowledgeToolDeps) {
  return defineTool({
    name: 'knowledge_read_abstract',
    description:
      'Read the abstract (summary, keywords, status, domain) of one knowledge entry by its id (the stable slug id returned by knowledge_search). Abstract-first: the full document body is never returned.',
    parameters: READ_ABSTRACT_PARAMETERS,
    output: {
      schema: READ_ABSTRACT_OUTPUT_SCHEMA,
      render(args, value) {
        return renderAbstract(args, value)
      },
    },
    async execute(
      args: ReadAbstractToolArgs,
      exec: ToolExecFace,
    ): Promise<ReadAbstractToolValue> {
      checkIdNonEmpty(args)
      // 会话归因派生（stage④ 1.5——sessionContextOf 唯一派生点）
      const session = sessionContextOf(exec, deps.emit)
      if (session.cwd === undefined) throw unboundSessionError(session)
      const projectId = await deps.resolveProjectId(session.cwd)
      if (projectId === undefined) throw unboundSessionError(session)
      const q: ReadAbstractQuery = {
        projectId,
        sessionId: session.sessionId,
        id: args.id,
        ...(session.turnSeq !== undefined ? { turnSeq: session.turnSeq } : {}),
        ...(session.triggerText !== undefined
          ? { triggerText: session.triggerText }
          : {}),
      }
      return deps.knowledge.readAbstract(q)
    },
  })
}
