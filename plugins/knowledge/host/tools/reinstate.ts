// knowledge_reinstate tool 定义（fix-评审2：裁决 #1 修订 2026-11-05——merge/revert 开为
// agent tool；followups #1 重命名 2026-11-05：knowledge_revert → knowledge_reinstate）。
// 驳回逆向仍由服务面 reinstateEntry 单点承载（解除 redirect / 台账 actor=human /
// 不可凭空回滚）；本 tool 只做会话上下文解析（同 supersede tool 口径）。
// 定义机械（AGENTS §1.10）：经官方 @deepseek-ai/dsh-tools 的 defineTool 定义——入参由
// parameters 作者方言推导（InferArgs），返回值由 output.schema（ValueSchemaSpec 方言）
// 推导（InferValue）；成功支顶层 additionalProperties:false，标量属性无嵌套对象。入参
// 形状收窄归官方前置校验（ToolArgsError 拒，执行体不触达）；方言表达不了的约束留在
// 执行点——loser_id 不得为空/空白串（作者方言无 minLength）。
import {
  defineTool,
  type InferArgs,
  type InferValue,
} from '@deepseek-ai/dsh-tools'
import type { KnowledgeRevertQuery } from '../service/types.js'
import type { ToolExecFace } from './faces.js'
import type { KnowledgeToolDeps } from './index.js'
import { sessionContextOf, unboundSessionError } from './session.js'

/** 入参 schema（作者方言——snake_case；类型由此推导） */
const REINSTATE_PARAMETERS = {
  loser_id: {
    type: 'string',
    required: true,
    description:
      'The merged entry id (slug) whose redirect should be released.',
  },
  winner_id: {
    type: 'string',
    description:
      'Expected merge target (defaults to the current merged_into value; a mismatch rejects).',
  },
  reason: {
    type: 'string',
    description:
      'Rationale for the human-side rejection, recorded in the supersede ledger.',
  },
  expected_loser_hash: {
    type: 'string',
    description:
      'sha256 hex snapshot of the loser authority file; re-checked before writing — a mismatch aborts.',
  },
} as const

type ReinstateToolArgs = InferArgs<typeof REINSTATE_PARAMETERS>

/** 输出 schema（ValueSchemaSpec 方言——顶层严格；outcome 必填，其余按支可选） */
const REINSTATE_OUTPUT_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  properties: {
    outcome: {
      type: 'string',
      required: true,
      description: 'reverted | aborted | rejected',
    },
    loserId: { type: 'string' },
    winnerId: { type: 'string' },
    restoredStatus: { type: 'string' },
    reason: { type: 'string' },
    detail: { type: 'string' },
  },
} as const

type ReinstateToolValue = InferValue<typeof REINSTATE_OUTPUT_SCHEMA>

/** 回执 → 模型可见文本（reverted：恢复档位；aborted/rejected：中止/拒因） */
function renderReinstate(
  _args: ReinstateToolArgs,
  value: ReinstateToolValue,
): { type: 'text'; text: string }[] {
  if (value.outcome === 'reverted') {
    return [
      {
        type: 'text',
        text: `reverted: ${value.loserId} redirect released (restored status ${value.restoredStatus}, rank re-derived); winner ${value.winnerId} fused body kept — ledger row actor=human`,
      },
    ]
  }
  if (value.outcome === 'aborted') {
    return [
      { type: 'text', text: `aborted (${value.reason}): ${value.detail}` },
    ]
  }
  return [{ type: 'text', text: `rejected (${value.reason}): ${value.detail}` }]
}

/** 空串拒绝（方言外约束——作者方言无 minLength；同迁前 parse 口径） */
function checkIdNonEmpty(args: ReinstateToolArgs): void {
  if (args.loser_id.trim() === '')
    throw new Error('knowledge_reinstate: loser_id must be a non-empty string')
}

/** tool 定义工厂（deps 注入服务与解析器——纯函数体） */
export function createReinstateTool(deps: KnowledgeToolDeps) {
  return defineTool({
    name: 'knowledge_reinstate',
    description:
      'Reinstate one superseded knowledge entry (undo the merged_into redirect on a loser entry) in the registered project knowledge base — recorded in the supersede ledger with actor=human. The loser regains independent retrieval status (rank re-derived; once-confirmed entries restore the confirmed tier); the winner keeps its fused body untouched. Rejected when the entry is not in a merged state or no agent supersede ledger row exists (no reinstating out of thin air); a content_hash mismatch between the loser file and the evaluation-time snapshot aborts (expected_loser_hash).',
    parameters: REINSTATE_PARAMETERS,
    output: {
      schema: REINSTATE_OUTPUT_SCHEMA,
      render(args, value) {
        return renderReinstate(args, value)
      },
    },
    async execute(
      args: ReinstateToolArgs,
      exec: ToolExecFace,
    ): Promise<ReinstateToolValue> {
      checkIdNonEmpty(args)
      const session = sessionContextOf(exec)
      if (session.cwd === undefined) throw unboundSessionError(session)
      const projectId = await deps.resolveProjectId(session.cwd)
      if (projectId === undefined) throw unboundSessionError(session)
      const q: KnowledgeRevertQuery = {
        projectId,
        loserId: args.loser_id,
        ...(args.winner_id !== undefined ? { winnerId: args.winner_id } : {}),
        ...(args.reason !== undefined ? { reason: args.reason } : {}),
        ...(args.expected_loser_hash !== undefined
          ? { expectedLoserHash: args.expected_loser_hash }
          : {}),
      }
      return deps.knowledge.reinstateEntry(q)
    },
  })
}
