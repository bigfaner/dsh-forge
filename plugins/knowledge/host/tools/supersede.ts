// knowledge_supersede tool 定义（fix-评审2：裁决 #1 修订 2026-11-05——merge/revert 开为
// agent tool，自动执行保真；此前 SKILL 指示 agent 调不可达服务面通道；
// followups #1 重命名 2026-11-05：knowledge_merge → knowledge_supersede）。
// 归并四件套仍由服务面 supersedeEntry 单点承载（正本回写/台账/hash 校验/CAS）；
// 本 tool 只做会话上下文解析（同 write/read 口径）。
// 定义机械（AGENTS §1.10）：经官方 @deepseek-ai/dsh-tools 的 defineTool 定义——入参由
// parameters 作者方言推导（InferArgs），返回值由 output.schema（ValueSchemaSpec 方言）
// 推导（InferValue）；成功支顶层 additionalProperties:false，标量属性无嵌套对象。入参
// 形状收窄归官方前置校验（ToolArgsError 拒，执行体不触达）；方言表达不了的约束留在
// 执行点——winner_id/loser_id 不得为空/空白串（作者方言无 minLength）。
import {
  defineTool,
  type InferArgs,
  type InferValue,
} from '@deepseek-ai/dsh-tools'
import type { KnowledgeMergeQuery } from '../service/types.js'
import type { ToolExecFace } from './faces.js'
import type { KnowledgeToolDeps } from './index.js'
import { sessionContextOf, unboundSessionError } from './session.js'

/** 入参 schema（作者方言——snake_case 同 write/read 惯例；类型由此推导） */
const SUPERSEDE_PARAMETERS = {
  winner_id: {
    type: 'string',
    required: true,
    description: 'The surviving entry id (slug) that absorbs the loser.',
  },
  loser_id: {
    type: 'string',
    required: true,
    description:
      'The duplicate entry id (slug) to redirect into the winner; its file is never deleted.',
  },
  reason: {
    type: 'string',
    description: 'Rationale recorded in the supersede ledger.',
  },
  expected_loser_hash: {
    type: 'string',
    description:
      'sha256 hex of the loser authority file as snapshotted during evaluation; re-checked before writing — a mismatch aborts (never supersede from stale content).',
  },
} as const

type SupersedeToolArgs = InferArgs<typeof SUPERSEDE_PARAMETERS>

/** 输出 schema（ValueSchemaSpec 方言——顶层严格；outcome 必填，其余按支可选） */
const SUPERSEDE_OUTPUT_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  properties: {
    outcome: {
      type: 'string',
      required: true,
      description: 'merged | aborted | cas-failed',
    },
    winnerId: { type: 'string' },
    loserId: { type: 'string' },
    demotedFromConfirmed: { type: 'boolean' },
    reason: { type: 'string' },
    detail: { type: 'string' },
  },
} as const

type SupersedeToolValue = InferValue<typeof SUPERSEDE_OUTPUT_SCHEMA>

/** 回执 → 模型可见文本（merged：双方与降档；aborted/cas-failed：中止/拒因） */
function renderSupersede(
  _args: SupersedeToolArgs,
  value: SupersedeToolValue,
): { type: 'text'; text: string }[] {
  if (value.outcome === 'merged') {
    return [
      {
        type: 'text',
        text: `merged: ${value.loserId} -> ${value.winnerId}${value.demotedFromConfirmed ? ' (loser was confirmed, demoted to superseded in the same step)' : ''} — loser file kept with merged_into redirect, ledger row actor=agent`,
      },
    ]
  }
  if (value.outcome === 'aborted') {
    return [
      { type: 'text', text: `aborted (${value.reason}): ${value.detail}` },
    ]
  }
  return [
    { type: 'text', text: `cas-failed (${value.reason}): ${value.detail}` },
  ]
}

/** 空串拒绝（方言外约束——作者方言无 minLength；同迁前 parse 口径） */
function checkIdsNonEmpty(args: SupersedeToolArgs): void {
  if (args.winner_id.trim() === '')
    throw new Error('knowledge_supersede: winner_id must be a non-empty string')
  if (args.loser_id.trim() === '')
    throw new Error('knowledge_supersede: loser_id must be a non-empty string')
}

/** tool 定义工厂（deps 注入服务与解析器——纯函数体） */
export function createSupersedeTool(deps: KnowledgeToolDeps) {
  return defineTool({
    name: 'knowledge_supersede',
    description:
      'Supersede one duplicate knowledge entry (loser) by redirecting it into another (winner) in the registered project knowledge base — automatic execution, fully reversible. The loser file is kept and its frontmatter gets a merged_into redirect (search demoted); the supersede ledger records actor=agent. A content_hash snapshot from evaluation time is re-checked before writing (expected_loser_hash) — a mismatch aborts that item; superseding an already-merged or unknown entry fails with cas-failed. The winner keeps its identity; fused content should be written beforehand via knowledge_write with version_of.',
    parameters: SUPERSEDE_PARAMETERS,
    output: {
      schema: SUPERSEDE_OUTPUT_SCHEMA,
      render(args, value) {
        return renderSupersede(args, value)
      },
    },
    async execute(
      args: SupersedeToolArgs,
      exec: ToolExecFace,
    ): Promise<SupersedeToolValue> {
      checkIdsNonEmpty(args)
      const session = sessionContextOf(exec)
      if (session.cwd === undefined) throw unboundSessionError(session)
      const projectId = await deps.resolveProjectId(session.cwd)
      if (projectId === undefined) throw unboundSessionError(session)
      const q: KnowledgeMergeQuery = {
        projectId,
        winnerId: args.winner_id,
        loserId: args.loser_id,
        ...(args.reason !== undefined ? { reason: args.reason } : {}),
        ...(args.expected_loser_hash !== undefined
          ? { expectedLoserHash: args.expected_loser_hash }
          : {}),
      }
      return deps.knowledge.supersedeEntry(q)
    },
  })
}
