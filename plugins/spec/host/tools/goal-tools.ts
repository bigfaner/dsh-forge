// 终审/复核/诊断族 tools（plugin-spec-roadmaps 1.8，tools.md §一 Spec 生命周期增量 +
// Goal 族 + 复核族 + 诊断族）——薄封装：域逻辑单一事实源 = tool-service 组合根
// （spec-lifecycle/goal-finalize/goal-review/spec-stats 动词零域重复）。
// 入参纪律：寻径 = slug + goal_seq（goal 不重排 seq 稳定）；零 projectKey / 零 actor
//（对话 tool 径 = plugin-tool 注入——human-only 边由服务层守卫 + description 声明）。
import {
  callToolFace,
  formatFailure,
  formatOk,
  isForgeToolFailure,
} from '@dsh-forge/lib-api/tools/format'
import {
  defineTool,
  type InferValue,
  type ToolDefinition,
  type ToolRunContext,
} from '@deepseek-ai/dsh-tools'
import { withFailureVariantSpec } from '@dsh-forge/lib-api/tools/tool-failure-spec'
import { ToolArgsError } from '@dsh-forge/lib-api/tools/args'
import type { DiagLevel } from '@dsh-forge/lib-diag'
import type { ForgeToolServices } from '../domain/specs/tool-service.js'
import { recordSpecIntent, type SpecIntentDeps } from '../collab/pending.js'
import { requireSessionCwd } from './faces.js'
import {
  bracketedSpec,
  goalStage,
  REVIEW_ENTITY_LABELS,
} from './status-labels.js'

// ── finalize_goal / review_goal 流转成功后的自动锚定（bug fe72ceb9）──

/** Goal 族流转工具的自动锚定缝（缺席 = 不锚定） */
export interface GoalAnchorDeps {
  /** 挂起/立即写入时点单源（sink + agents 回合边界 + 单槽 pending——与 enter_spec 同径） */
  readonly intent?: SpecIntentDeps
  /** 诊断发射缝（锚定写入失败 warn 留痕——AGENTS §7；缺席 = 静默） */
  readonly diag?: (line: string, level?: DiagLevel) => void
}

/**
 * 流转成功后的自动锚定：经 recordSpecIntent（enter_spec 同径——回合边界意图写入，
 * 单写者铁律）写 forge/spec 意图 { active: true, slug }。不做同态去重——已锚同 slug
 * 也写，让投影对每条 forge/spec 事件重算、刷新 Spec Chip 的阶段名。会话缺席 = 静默
 * 跳过；写入失败不回滚已成功的流转——warn 留痕。
 */
function anchorAfterSuccess(
  deps: GoalAnchorDeps | undefined,
  exec: ToolRunContext,
  slug: string,
  tool: string,
): void {
  const intent = deps?.intent
  if (intent === undefined) return
  const session = exec.agent?.session
  if (session === undefined) return
  try {
    recordSpecIntent(intent, session, { active: true, slug })
  } catch (cause) {
    deps?.diag?.(
      `[spec] ${tool} 流转后自动锚定写入失败（流转已生效，锚未写）：${cause instanceof Error ? cause.message : String(cause)}`,
      'warn',
    )
  }
}

// ── accept_spec（human-only）──
const ACCEPT_SPEC_OUTPUT_SPEC = withFailureVariantSpec({
  type: 'object',
  additionalProperties: false,
  properties: {
    spec: {
      type: 'object',
      additionalProperties: true,
      required: true,
      description: 'Spec snapshot row after the acceptance.',
    },
  },
} as const)

export function createAcceptSpecTool(verbs: ForgeToolServices): ToolDefinition {
  const TOOL = 'accept_spec'
  return defineTool({
    name: TOOL,
    description:
      "Human-only spec acceptance: decision='completed' confirms (awaiting_acceptance → completed), decision='return' sends back (→ in_progress; note REQUIRED). Call only on an explicit user decision — the machine never completes a spec on its own; approved→in_progress is an internal mechanical edge with no tool. Chain edge: when the linked milestone's specs are all completed it moves to awaiting_acceptance atomically.",
    parameters: {
      slug: { type: 'string', required: true, description: 'Spec slug.' },
      decision: {
        type: 'string',
        enum: ['completed', 'return'],
        required: true,
        description: 'completed | return.',
      },
      note: {
        type: 'string',
        description: 'Required for return (acceptance rejection reason).',
      },
    },
    output: {
      schema: ACCEPT_SPEC_OUTPUT_SPEC,
      render(_args, value) {
        if (isForgeToolFailure(value)) return [...formatFailure(value)]
        const v = value as {
          spec: { slug: string; specStatus: string }
        }
        // 标题按结果状态分流：accept_spec 是人工验收动作（通过 / 退回），不是一个动作一种标题
        const accepted = v.spec.specStatus === 'completed'
        return [
          ...formatOk(
            `Spec ${accepted ? '验收通过' : '已退回'}：${v.spec.slug}${bracketedSpec(v.spec.specStatus)}`,
            [
              `- slug: ${v.spec.slug}`,
              `- status: ${v.spec.specStatus}`,
              `- decision: ${accepted ? 'completed' : 'return'}`,
            ],
          ),
        ]
      },
    },
    async execute(args, exec) {
      return (await callToolFace(async () => {
        const result = verbs.acceptSpec({
          cwd: requireSessionCwd(exec),
          slug: args.slug,
          decision: args.decision,
          ...(args.note !== undefined ? { note: args.note } : {}),
        })
        return { spec: result.spec }
      })) as InferValue<typeof ACCEPT_SPEC_OUTPUT_SPEC>
    },
  })
}

// ── finalize_goal（rejected 人工专属；completed 可经容器 retro-done 自动确认）──

const FINALIZE_GOAL_OUTPUT_SPEC = withFailureVariantSpec({
  type: 'object',
  additionalProperties: false,
  properties: {
    goal: {
      type: 'object',
      additionalProperties: true,
      required: true,
      description:
        'Goal row after the finalization (goalId/goalSeq/goalStatus).',
    },
  },
} as const)

export function createFinalizeGoalTool(
  verbs: ForgeToolServices,
  anchor?: GoalAnchorDeps,
): ToolDefinition {
  const TOOL = 'finalize_goal'
  return defineTool({
    name: TOOL,
    description:
      "Goal finalization: decision='completed' confirms achievement (awaiting_confirmation → completed); decision='rejected' sends back (→ in_progress; note REQUIRED) — rejected is human-only: call it only on an explicit user decision. A goal in awaiting_confirmation is confirmed automatically once its container's retro is done (retro-done checkpoint), so completed no longer requires a human call. Chain edge: when all goals of the spec are completed the spec moves to awaiting_acceptance atomically. On a successful finalization the session is also anchored to this spec (forge/spec intent { active: true, slug } written via the same turn-boundary intent path as enter_spec), refreshing the Spec Chip.",
    parameters: {
      slug: { type: 'string', required: true, description: 'Spec slug.' },
      goal_seq: {
        type: 'integer',
        required: true,
        description:
          'Goal seq (1-based presentation order — stable, goals are never reordered).',
      },
      decision: {
        type: 'string',
        enum: ['completed', 'rejected'],
        required: true,
        description: 'completed | rejected.',
      },
      note: { type: 'string', description: 'Required for rejected.' },
    },
    output: {
      schema: FINALIZE_GOAL_OUTPUT_SPEC,
      render(_args, value) {
        if (isForgeToolFailure(value)) return [...formatFailure(value)]
        const v = value as {
          goal: { goalSeq: number; title: string; goalStatus: string }
        }
        // 标题按结果状态分流（确认达成 / 退回）——回执首行即结论，状态词不再含糊
        const confirmed = v.goal.goalStatus === 'completed'
        return [
          ...formatOk(
            `Goal ${confirmed ? '已确认达成' : '已退回'}：#${String(v.goal.goalSeq)} ${v.goal.title}［${goalStage(v.goal.goalStatus)}］`,
            [`- status: ${v.goal.goalStatus}`],
          ),
        ]
      },
    },
    async execute(args, exec) {
      return (await callToolFace(async () => {
        const result = verbs.finalizeGoal({
          cwd: requireSessionCwd(exec),
          slug: args.slug,
          goalSeq: args.goal_seq,
          decision: args.decision,
          ...(args.note !== undefined ? { note: args.note } : {}),
        })
        // 流转成功后自动锚定（bug fe72ceb9）：human-only 确认即用户授权，写入锚点意图
        anchorAfterSuccess(anchor, exec, args.slug, TOOL)
        return { goal: result.goal }
      })) as InferValue<typeof FINALIZE_GOAL_OUTPUT_SPEC>
    },
  })
}

// ── review_goal（复核 agent）──

const REVIEW_GOAL_OUTPUT_SPEC = withFailureVariantSpec({
  type: 'object',
  additionalProperties: false,
  properties: {
    review: {
      type: 'object',
      additionalProperties: true,
      required: true,
      description: 'Review report row (append-only).',
    },
    goal: {
      type: 'object',
      additionalProperties: true,
      required: true,
      description: 'Goal row after the review-driven transition.',
    },
  },
} as const)

export function createReviewGoalTool(
  verbs: ForgeToolServices,
  anchor?: GoalAnchorDeps,
): ToolDefinition {
  const TOOL = 'review_goal'
  return defineTool({
    name: TOOL,
    description:
      "Submit a Goal review report and drive the state machine (writer = review agent; humans never fill this): verdict='passed' advances auto_reviewing → awaiting_confirmation; verdict='failed' reverts to in_progress (gap_note REQUIRED — one-line gap localization). Precondition: the goal must be in auto_reviewing. On a successful review submission the session is also anchored to this spec (forge/spec intent { active: true, slug } written via the same turn-boundary intent path as enter_spec), refreshing the Spec Chip.",
    parameters: {
      slug: { type: 'string', required: true, description: 'Spec slug.' },
      goal_seq: {
        type: 'integer',
        required: true,
        description: 'Goal seq (1-based presentation order).',
      },
      verdict: {
        type: 'string',
        enum: ['passed', 'failed'],
        required: true,
        description: 'passed | failed.',
      },
      content: {
        type: 'string',
        required: true,
        description:
          'Review report body (AC-projection comparison, append-only).',
      },
      gap_note: { type: 'string', description: 'Required when failed.' },
    },
    output: {
      schema: REVIEW_GOAL_OUTPUT_SPEC,
      render(_args, value) {
        if (isForgeToolFailure(value)) return [...formatFailure(value)]
        const v = value as {
          review: { verdict: string }
          goal: { goalSeq: number; title: string; goalStatus: string }
        }
        return [
          ...formatOk(
            `Goal 已复核：#${String(v.goal.goalSeq)} ${v.goal.title}，结论=${v.review.verdict}，现为「${goalStage(v.goal.goalStatus)}」`,
            [
              `- verdict: ${v.review.verdict}`,
              `- status: ${v.goal.goalStatus}`,
            ],
          ),
        ]
      },
    },
    async execute(args, exec) {
      return (await callToolFace(async () => {
        const result = verbs.reviewGoal({
          cwd: requireSessionCwd(exec),
          slug: args.slug,
          goalSeq: args.goal_seq,
          verdict: args.verdict,
          content: args.content,
          gapNote: args.gap_note,
        })
        // 流转成功后自动锚定（bug fe72ceb9）：复核提交成功即写入锚点意图（刷新 Spec Chip）
        anchorAfterSuccess(anchor, exec, args.slug, TOOL)
        return { review: result.review, goal: result.goal }
      })) as InferValue<typeof REVIEW_GOAL_OUTPUT_SPEC>
    },
  })
}

// ── review_objective（验收预检 agent）──

const REVIEW_OBJECTIVE_OUTPUT_SPEC = withFailureVariantSpec({
  type: 'object',
  additionalProperties: false,
  properties: {
    review: {
      type: 'object',
      additionalProperties: true,
      required: true,
      description: 'Review report row (append-only).',
    },
  },
} as const)

export function createReviewObjectiveTool(
  verbs: ForgeToolServices,
): ToolDefinition {
  const TOOL = 'review_objective'
  return defineTool({
    name: TOOL,
    description:
      'Submit a Milestone/Roadmap pre-acceptance review report (writer = pre-check agent). The report is stored for the human acceptance reference — passed does NOT change status; the human completes the state via transition_milestone / transition_roadmap (human-only edges). No status precondition.',
    parameters: {
      target_kind: {
        type: 'string',
        enum: ['milestone', 'roadmap'],
        required: true,
        description: 'milestone | roadmap.',
      },
      roadmap_slug: {
        type: 'string',
        required: true,
        description: 'Parent roadmap slug.',
      },
      milestone_id: {
        type: 'string',
        description:
          'Milestone id (required for the milestone target kind; omitted for roadmap).',
      },
      verdict: {
        type: 'string',
        enum: ['passed', 'failed'],
        required: true,
        description: 'passed | failed.',
      },
      content: {
        type: 'string',
        required: true,
        description: 'Review report body.',
      },
      gap_note: { type: 'string', description: 'Required when failed.' },
    },
    output: {
      schema: REVIEW_OBJECTIVE_OUTPUT_SPEC,
      render(_args, value) {
        if (isForgeToolFailure(value)) return [...formatFailure(value)]
        const v = value as {
          review: {
            verdict: string
            entityKind: string
            gapNote: string | null
          }
        }
        return [
          ...formatOk(
            `评审报告已记录：${REVIEW_ENTITY_LABELS[v.review.entityKind as keyof typeof REVIEW_ENTITY_LABELS]}，结论=${v.review.verdict}`,
            [
              `- verdict: ${v.review.verdict}`,
              ...(v.review.gapNote !== null
                ? [`- gap: ${v.review.gapNote}`]
                : []),
            ],
          ),
        ]
      },
    },
    async execute(args, exec) {
      return (await callToolFace(async () => {
        if (
          args.target_kind === 'milestone' &&
          args.milestone_id === undefined
        ) {
          throw new ToolArgsError(
            `${TOOL}: milestone_id is required when target_kind = milestone`,
          )
        }
        return {
          review: verbs.reviewObjective({
            cwd: requireSessionCwd(exec),
            targetKind: args.target_kind,
            roadmapSlug: args.roadmap_slug,
            milestoneId: args.milestone_id,
            verdict: args.verdict,
            content: args.content,
            gapNote: args.gap_note,
          }),
        }
      })) as InferValue<typeof REVIEW_OBJECTIVE_OUTPUT_SPEC>
    },
  })
}

// ── spec_stats（诊断）──

const SPEC_STATS_OUTPUT_SPEC = withFailureVariantSpec({
  type: 'object',
  additionalProperties: false,
  properties: {
    // Root cause: 9a663d8e 给 payload 加 projectKey 时未回写本白名单——宿主 additionalProperties:false 校验整体拒绝
    projectKey: {
      type: 'string',
      required: true,
      description:
        'Project key the stats were computed for (derived from session cwd).',
    },
    specCount: {
      type: 'number',
      required: true,
      description: 'Spec count.',
    },
    discardedCount: {
      type: 'number',
      required: true,
      description: 'Discarded spec count (included in specCount).',
    },
    goalCount: {
      type: 'number',
      required: true,
      description: 'Goal count.',
    },
    acCount: {
      type: 'number',
      required: true,
      description: 'AC count.',
    },
    goalStatusCounts: {
      type: 'object',
      additionalProperties: true,
      required: true,
      description: 'Goal status → count.',
    },
    projectionStateCounts: {
      type: 'object',
      additionalProperties: true,
      required: true,
      description:
        'AC projection state → count (met/unmet/unmatched/no-task-data).',
    },
  },
} as const)

export function createSpecStatsTool(verbs: ForgeToolServices): ToolDefinition {
  const TOOL = 'spec_stats'
  return defineTool({
    name: TOOL,
    description:
      'Spec domain milestone diagnostics: spec/goal/AC counts, goal status distribution and live AC projection distribution (no-task-data when the task-loop service is absent). Diagnoses via diag too — no new storage.',
    parameters: {},
    output: {
      schema: SPEC_STATS_OUTPUT_SPEC,
      render(_args, value) {
        if (isForgeToolFailure(value)) return [...formatFailure(value)]
        const v = value as {
          specCount: number
          discardedCount: number
          goalCount: number
          acCount: number
          goalStatusCounts: Record<string, number>
          projectionStateCounts: Record<string, number>
        }
        return [
          ...formatOk(
            `Spec 统计：${String(v.specCount)} 个 Spec（其中废弃 ${String(v.discardedCount)}） / ${String(v.goalCount)} 个 Goal / ${String(v.acCount)} 条 AC`,
            [
              `- goals: ${Object.entries(v.goalStatusCounts)
                .map(([k, n]) => `${k}:${String(n)}`)
                .join(', ')}`,
              `- projection: ${Object.entries(v.projectionStateCounts)
                .map(([k, n]) => `${k}:${String(n)}`)
                .join(', ')}`,
            ],
          ),
        ]
      },
    },
    async execute(_args, exec) {
      return (await callToolFace(async () => {
        return verbs.specStats({ cwd: requireSessionCwd(exec) })
      })) as InferValue<typeof SPEC_STATS_OUTPUT_SPEC>
    },
  })
}
