// knowledge_read tool 定义（stage② §2.3 读全文——用户裁决 2026-11-04 增补）。
// 三层召回链终点：search（FTS 命中）→ read-abstract（frontmatter summary 原文）→
// knowledge_read（md 全文）。准入（用户裁决改判——search 链路对齐）：confirmed /
// unconfirmed / superseded（曾审）全可读；denied 仅承载未知 id / 文件不可读。
// 参数面 = 条目 id（slug——agent 可见稳定标识，随 search 结果返回）。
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
import type { KnowledgeReadQuery } from '../service/types.js'
import type { ToolExecFace } from './faces.js'
import type { KnowledgeToolDeps } from './index.js'
import { sessionContextOf, unboundSessionError } from './session.js'

/** 入参 schema（作者方言——defineTool 唯一真源，入参类型由此推导） */
const READ_PARAMETERS = {
  id: {
    type: 'string',
    required: true,
    description:
      'The entry id (slug) from a knowledge_search hit (frontmatterId).',
  },
} as const

type ReadToolArgs = InferArgs<typeof READ_PARAMETERS>

/** 输出 schema（ValueSchemaSpec 方言——顶层严格；outcome 必填，其余按支可选） */
const READ_OUTPUT_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  properties: {
    outcome: { type: 'string', required: true, description: 'read | denied' },
    id: { type: 'string' },
    title: { type: 'string' },
    status: { type: 'string' },
    versionTs: { type: 'string' },
    body: {
      type: 'string',
      description: 'Full markdown document (byte-equal with the on-disk file).',
    },
    message: { type: 'string' },
  },
} as const

type ReadToolValue = InferValue<typeof READ_OUTPUT_SCHEMA>

/** 回执 → 模型可见文本（read：全文；denied：通用拒读文案——不露存在性） */
function renderRead(
  _args: ReadToolArgs,
  value: ReadToolValue,
): { type: 'text'; text: string }[] {
  if (value.outcome === 'read') {
    return [
      {
        type: 'text',
        text: `# ${value.title} (${value.id}, ${value.status}, version ${value.versionTs})\n\n${value.body}`,
      },
    ]
  }
  return [{ type: 'text', text: value.message ?? '' }]
}

/** 空串拒绝（方言外约束——作者方言无 minLength；同迁前 parse 口径） */
function checkIdNonEmpty(args: ReadToolArgs): void {
  if (args.id.trim() === '') {
    throw new Error(
      'knowledge_read: id must be a non-empty string (the entry id from knowledge_search hits)',
    )
  }
}

/** tool 定义工厂（deps 注入服务与解析器——纯函数体） */
export function createReadTool(deps: KnowledgeToolDeps) {
  return defineTool({
    name: 'knowledge_read',
    description:
      'Read the full markdown body of one knowledge entry by its id (the stable slug id returned by knowledge_search). Admission: confirmed, unconfirmed and once-confirmed superseded entries are all fully readable; denied only for unknown ids or unreadable source files.',
    parameters: READ_PARAMETERS,
    output: {
      schema: READ_OUTPUT_SCHEMA,
      render(args, value) {
        return renderRead(args, value)
      },
    },
    async execute(
      args: ReadToolArgs,
      exec: ToolExecFace,
    ): Promise<ReadToolValue> {
      checkIdNonEmpty(args)
      // 会话归因派生（stage④ 1.5——sessionContextOf 唯一派生点）
      const session = sessionContextOf(exec, deps.emit)
      if (session.cwd === undefined) throw unboundSessionError(session)
      const projectId = await deps.resolveProjectId(session.cwd)
      if (projectId === undefined) throw unboundSessionError(session)
      const q: KnowledgeReadQuery = {
        projectId,
        sessionId: session.sessionId,
        id: args.id,
        ...(session.turnSeq !== undefined ? { turnSeq: session.turnSeq } : {}),
        ...(session.triggerText !== undefined
          ? { triggerText: session.triggerText }
          : {}),
      }
      return deps.knowledge.read(q)
    },
  })
}
