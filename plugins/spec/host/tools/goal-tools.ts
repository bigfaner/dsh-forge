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
  withFailureVariant,
} from '@dsh-forge/lib-api/tools/format'
import {
  optionalString,
  requireArgsObject,
  requiredEnum,
  requiredString,
  ToolArgsError,
} from '@dsh-forge/lib-api/tools/args'
import type { DiagLevel } from '@dsh-forge/lib-diag'
import type { ReviewRow } from '../db/row-types.js'
import type { ForgeToolServices } from '../domain/specs/tool-service.js'
import { recordSpecIntent, type SpecIntentDeps } from '../collab/pending.js'
import {
  requireSessionCwd,
  type SpecToolDefinition,
  type SpecToolExecFace,
} from './faces.js'
import { optionalStringField, requiredPositiveInteger } from './parse-fields.js'
import {
  bracketedSpec,
  goalStage,
  REVIEW_ENTITY_LABELS,
} from './status-labels.js'

// ── finalize_goal / review_goal 流转成功后的自动锚定（bug fe72ceb9）──

/** Goal 族流转工具的自动锚定缝（缺席 = 不锚定，行为与修订前一致） */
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
  exec: SpecToolExecFace,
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

export function createAcceptSpecTool(
  verbs: ForgeToolServices,
): SpecToolDefinition {
  const TOOL = 'accept_spec'
  return {
    name: TOOL,
    description:
      "Human-only spec acceptance: decision='completed' confirms (awaiting_acceptance → completed), decision='return' sends back (→ in_progress; note REQUIRED). Call only on an explicit user decision — the machine never completes a spec on its own; approved→in_progress is an internal mechanical edge with no tool. Chain edge: when the linked milestone's specs are all completed it moves to awaiting_acceptance atomically.",
    parameters: {
      type: 'object',
      properties: {
        slug: { type: 'string', description: 'Spec slug.' },
        decision: { type: 'string', description: 'completed | return.' },
        note: {
          type: 'string',
          description: 'Required for return (acceptance rejection reason).',
        },
      },
      required: ['slug', 'decision'],
    },
    output: {
      schema: withFailureVariant({
        type: 'object',
        additionalProperties: false,
        properties: {
          spec: {
            type: 'object',
            description: 'Spec snapshot row after the acceptance.',
          },
        },
        required: ['spec'],
      }),
      render(_a, value) {
        if (isForgeToolFailure(value)) return formatFailure(value)
        const v = value as { spec: { slug: string; specStatus: string } }
        // 标题按结果状态分流：accept_spec 是人工验收动作（通过 / 退回），不是一个动作一种标题
        const accepted = v.spec.specStatus === 'completed'
        return formatOk(
          `Spec ${accepted ? '验收通过' : '已退回'}：${v.spec.slug}${bracketedSpec(v.spec.specStatus)}`,
          [
            `- slug: ${v.spec.slug}`,
            `- status: ${v.spec.specStatus}`,
            `- decision: ${accepted ? 'completed' : 'return'}`,
          ],
        )
      },
    },
    async execute(args: unknown, exec: SpecToolExecFace) {
      return callToolFace(async () => {
        const a = requireArgsObject(args, TOOL)
        const result = verbs.acceptSpec({
          cwd: requireSessionCwd(exec),
          slug: requiredString(a, 'slug', TOOL),
          decision: requiredEnum<'completed' | 'return'>(
            a,
            'decision',
            ['completed', 'return'],
            TOOL,
          ),
          ...(optionalString(a, 'note', TOOL) !== undefined
            ? { note: optionalString(a, 'note', TOOL)! }
            : {}),
        })
        return { spec: result.spec }
      })
    },
  }
}

// ── finalize_goal（rejected 人工专属；completed 可经容器 retro-done 自动确认）──

export function createFinalizeGoalTool(
  verbs: ForgeToolServices,
  anchor?: GoalAnchorDeps,
): SpecToolDefinition {
  const TOOL = 'finalize_goal'
  return {
    name: TOOL,
    description:
      "Goal finalization: decision='completed' confirms achievement (awaiting_confirmation → completed); decision='rejected' sends back (→ in_progress; note REQUIRED) — rejected is human-only: call it only on an explicit user decision. A goal in awaiting_confirmation is confirmed automatically once its container's retro is done (retro-done checkpoint), so completed no longer requires a human call. Chain edge: when all goals of the spec are completed the spec moves to awaiting_acceptance atomically. On a successful finalization the session is also anchored to this spec (forge/spec intent { active: true, slug } written via the same turn-boundary intent path as enter_spec), refreshing the Spec Chip.",
    parameters: {
      type: 'object',
      properties: {
        slug: { type: 'string', description: 'Spec slug.' },
        goal_seq: {
          type: 'number',
          description:
            'Goal seq (1-based presentation order — stable, goals are never reordered).',
        },
        decision: { type: 'string', description: 'completed | rejected.' },
        note: { type: 'string', description: 'Required for rejected.' },
      },
      required: ['slug', 'goal_seq', 'decision'],
    },
    output: {
      schema: withFailureVariant({
        type: 'object',
        additionalProperties: false,
        properties: {
          goal: {
            type: 'object',
            description:
              'Goal row after the finalization (goalId/goalSeq/goalStatus).',
          },
        },
        required: ['goal'],
      }),
      render(_a, value) {
        if (isForgeToolFailure(value)) return formatFailure(value)
        const v = value as {
          goal: { goalSeq: number; title: string; goalStatus: string }
        }
        // 标题按结果状态分流（确认达成 / 退回）——回执首行即结论，状态词不再含糊
        const confirmed = v.goal.goalStatus === 'completed'
        return formatOk(
          `Goal ${confirmed ? '已确认达成' : '已退回'}：#${String(v.goal.goalSeq)} ${v.goal.title}［${goalStage(v.goal.goalStatus)}］`,
          [`- status: ${v.goal.goalStatus}`],
        )
      },
    },
    async execute(args: unknown, exec: SpecToolExecFace) {
      return callToolFace(async () => {
        const a = requireArgsObject(args, TOOL)
        const slug = requiredString(a, 'slug', TOOL)
        const result = verbs.finalizeGoal({
          cwd: requireSessionCwd(exec),
          slug,
          goalSeq: requiredPositiveInteger(a, 'goal_seq'),
          decision: requiredEnum<'completed' | 'rejected'>(
            a,
            'decision',
            ['completed', 'rejected'],
            TOOL,
          ),
          ...(optionalString(a, 'note', TOOL) !== undefined
            ? { note: optionalString(a, 'note', TOOL)! }
            : {}),
        })
        // 流转成功后自动锚定（bug fe72ceb9）：human-only 确认即用户授权，写入锚点意图
        anchorAfterSuccess(anchor, exec, slug, TOOL)
        return { goal: result.goal }
      })
    },
  }
}

// ── review_goal（复核 agent）──

export function createReviewGoalTool(
  verbs: ForgeToolServices,
  anchor?: GoalAnchorDeps,
): SpecToolDefinition {
  const TOOL = 'review_goal'
  return {
    name: TOOL,
    description:
      "Submit a Goal review report and drive the state machine (writer = review agent; humans never fill this): verdict='passed' advances auto_reviewing → awaiting_confirmation; verdict='failed' reverts to in_progress (gap_note REQUIRED — one-line gap localization). Precondition: the goal must be in auto_reviewing. On a successful review submission the session is also anchored to this spec (forge/spec intent { active: true, slug } written via the same turn-boundary intent path as enter_spec), refreshing the Spec Chip.",
    parameters: {
      type: 'object',
      properties: {
        slug: { type: 'string', description: 'Spec slug.' },
        goal_seq: {
          type: 'number',
          description: 'Goal seq (1-based presentation order).',
        },
        verdict: { type: 'string', description: 'passed | failed.' },
        content: {
          type: 'string',
          description:
            'Review report body (AC-projection comparison, append-only).',
        },
        gap_note: { type: 'string', description: 'Required when failed.' },
      },
      required: ['slug', 'goal_seq', 'verdict', 'content'],
    },
    output: {
      schema: withFailureVariant({
        type: 'object',
        additionalProperties: false,
        properties: {
          review: {
            type: 'object',
            description: 'Review report row (append-only).',
          },
          goal: {
            type: 'object',
            description: 'Goal row after the review-driven transition.',
          },
        },
        required: ['review', 'goal'],
      }),
      render(_a, value) {
        if (isForgeToolFailure(value)) return formatFailure(value)
        const v = value as {
          review: ReviewRow
          goal: { goalSeq: number; title: string; goalStatus: string }
        }
        return formatOk(
          `Goal 已复核：#${String(v.goal.goalSeq)} ${v.goal.title}，结论=${v.review.verdict}，现为「${goalStage(v.goal.goalStatus)}」`,
          [`- verdict: ${v.review.verdict}`, `- status: ${v.goal.goalStatus}`],
        )
      },
    },
    async execute(args: unknown, exec: SpecToolExecFace) {
      return callToolFace(async () => {
        const a = requireArgsObject(args, TOOL)
        const slug = requiredString(a, 'slug', TOOL)
        const result = verbs.reviewGoal({
          cwd: requireSessionCwd(exec),
          slug,
          goalSeq: requiredPositiveInteger(a, 'goal_seq'),
          verdict: requiredEnum<'passed' | 'failed'>(
            a,
            'verdict',
            ['passed', 'failed'],
            TOOL,
          ),
          content: requiredString(a, 'content', TOOL),
          gapNote: optionalStringField(a, 'gap_note'),
        })
        // 流转成功后自动锚定（bug fe72ceb9）：复核提交成功即写入锚点意图（刷新 Spec Chip）
        anchorAfterSuccess(anchor, exec, slug, TOOL)
        return { review: result.review, goal: result.goal }
      })
    },
  }
}

// ── review_objective（验收预检 agent）──

export function createReviewObjectiveTool(
  verbs: ForgeToolServices,
): SpecToolDefinition {
  const TOOL = 'review_objective'
  return {
    name: TOOL,
    description:
      'Submit a Milestone/Roadmap pre-acceptance review report (writer = pre-check agent). The report is stored for the human acceptance reference — passed does NOT change status; the human completes the state via transition_milestone / transition_roadmap (human-only edges). No status precondition.',
    parameters: {
      type: 'object',
      properties: {
        target_kind: { type: 'string', description: 'milestone | roadmap.' },
        roadmap_slug: { type: 'string', description: 'Parent roadmap slug.' },
        milestone_id: {
          type: 'string',
          description:
            'Milestone id (required for the milestone target kind; omitted for roadmap).',
        },
        verdict: { type: 'string', description: 'passed | failed.' },
        content: { type: 'string', description: 'Review report body.' },
        gap_note: { type: 'string', description: 'Required when failed.' },
      },
      required: ['target_kind', 'roadmap_slug', 'verdict', 'content'],
    },
    output: {
      schema: withFailureVariant({
        type: 'object',
        additionalProperties: false,
        properties: {
          review: {
            type: 'object',
            description: 'Review report row (append-only).',
          },
        },
        required: ['review'],
      }),
      render(_a, value) {
        if (isForgeToolFailure(value)) return formatFailure(value)
        const v = value as { review: ReviewRow }
        return formatOk(
          `评审报告已记录：${REVIEW_ENTITY_LABELS[v.review.entityKind]}，结论=${v.review.verdict}`,
          [
            `- verdict: ${v.review.verdict}`,
            ...(v.review.gapNote !== null
              ? [`- gap: ${v.review.gapNote}`]
              : []),
          ],
        )
      },
    },
    async execute(args: unknown, exec: SpecToolExecFace) {
      return callToolFace(async () => {
        const a = requireArgsObject(args, TOOL)
        const targetKind = requiredEnum<'milestone' | 'roadmap'>(
          a,
          'target_kind',
          ['milestone', 'roadmap'],
          TOOL,
        )
        if (
          targetKind === 'milestone' &&
          optionalStringField(a, 'milestone_id') === undefined
        ) {
          throw new ToolArgsError(
            `${TOOL}: milestone_id is required when target_kind = milestone`,
          )
        }
        return {
          review: verbs.reviewObjective({
            cwd: requireSessionCwd(exec),
            targetKind,
            roadmapSlug: requiredString(a, 'roadmap_slug', TOOL),
            milestoneId: optionalStringField(a, 'milestone_id'),
            verdict: requiredEnum<'passed' | 'failed'>(
              a,
              'verdict',
              ['passed', 'failed'],
              TOOL,
            ),
            content: requiredString(a, 'content', TOOL),
            gapNote: optionalStringField(a, 'gap_note'),
          }),
        }
      })
    },
  }
}

// ── spec_stats（诊断）──

export function createSpecStatsTool(
  verbs: ForgeToolServices,
): SpecToolDefinition {
  const TOOL = 'spec_stats'
  return {
    name: TOOL,
    description:
      'Spec domain milestone diagnostics: spec/goal/AC counts, goal status distribution and live AC projection distribution (no-task-data when the task-loop service is absent). Diagnoses via diag too — no new storage.',
    parameters: { type: 'object', properties: {} },
    output: {
      schema: withFailureVariant({
        type: 'object',
        additionalProperties: false,
        properties: {
          // Root cause: 9a663d8e 给 payload 加 projectKey 时未回写本白名单——宿主 additionalProperties:false 校验整体拒绝
          projectKey: {
            type: 'string',
            description:
              'Project key the stats were computed for (derived from session cwd).',
          },
          specCount: { type: 'number', description: 'Spec count.' },
          discardedCount: {
            type: 'number',
            description: 'Discarded spec count (included in specCount).',
          },
          goalCount: { type: 'number', description: 'Goal count.' },
          acCount: { type: 'number', description: 'AC count.' },
          goalStatusCounts: {
            type: 'object',
            description: 'Goal status → count.',
          },
          projectionStateCounts: {
            type: 'object',
            description:
              'AC projection state → count (met/unmet/unmatched/no-task-data).',
          },
        },
        required: [
          'projectKey',
          'specCount',
          'discardedCount',
          'goalCount',
          'acCount',
          'goalStatusCounts',
          'projectionStateCounts',
        ],
      }),
      render(_a, value) {
        if (isForgeToolFailure(value)) return formatFailure(value)
        const v = value as {
          specCount: number
          discardedCount: number
          goalCount: number
          acCount: number
          goalStatusCounts: Record<string, number>
          projectionStateCounts: Record<string, number>
        }
        return formatOk(
          `Spec 统计：${String(v.specCount)} 个 Spec（其中废弃 ${String(v.discardedCount)}） / ${String(v.goalCount)} 个 Goal / ${String(v.acCount)} 条 AC`,
          [
            `- goals: ${Object.entries(v.goalStatusCounts)
              .map(([k, n]) => `${k}:${String(n)}`)
              .join(', ')}`,
            `- projection: ${Object.entries(v.projectionStateCounts)
              .map(([k, n]) => `${k}:${String(n)}`)
              .join(', ')}`,
          ],
        )
      },
    },
    async execute(args: unknown, exec: SpecToolExecFace) {
      return callToolFace(async () => {
        requireArgsObject(args, TOOL)
        return verbs.specStats({ cwd: requireSessionCwd(exec) })
      })
    },
  }
}
