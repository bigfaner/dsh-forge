// query_spec tool（plugin-spec 1.4 → 1.8 include 化重接线，tools.md §一·五）——详情查询
// 统一形态：include?: string[] 数组参数，值域封闭枚举（未知值由 tool-service assertInclude
// typed 拒）。域逻辑单一事实源 = tool-service 组合根 querySpec；本文件只做双友好返回面投影。
import {
  callToolFace,
  formatFailure,
  isForgeToolFailure,
} from '@dsh-forge/lib-api/tools/format'
import {
  defineTool,
  type InferValue,
  type ToolDefinition,
} from '@deepseek-ai/dsh-tools'
import { withFailureVariantSpec } from '@dsh-forge/lib-api/tools/tool-failure-spec'
import type { ForgeToolServices } from '../domain/specs/tool-service.js'
import type { TransitionRow } from '../db/row-types.js'
import { requireSessionCwd } from './faces.js'
import { bracketedSpec } from './status-labels.js'

const TOOL = 'query_spec'

/** 入参 schema（include 值域封闭在组合根 assertInclude） */
const QUERY_SPEC_PARAMETERS = {
  slug: { type: 'string', required: true, description: 'Spec slug.' },
  include: {
    type: 'array',
    items: { type: 'string' },
    description:
      'Optional expansions, closed set: goals | acProjection | latestReviews | transitions. Unknown values are rejected. Default = spec snapshot + goal count; acProjection nests per-goal AC states; latestReviews nests per-goal latest review reports.',
  },
} as const

interface QuerySpecGoalEntry {
  readonly goalId: string
  readonly goalSeq: number
  readonly title: string
  readonly goalStatus: string
  readonly acs?: readonly {
    readonly criterion: string
    readonly state: string
  }[]
  readonly latestReview?: {
    readonly verdict: string
    readonly gapNote?: string
    readonly createdAt: string
  }
}

interface QuerySpecResult {
  readonly spec: { readonly slug: string; readonly specStatus: string }
  readonly goalCount: number
  readonly goals?: readonly QuerySpecGoalEntry[]
  readonly transitions?: readonly TransitionRow[]
  readonly doc?: { readonly relPath: string }
}

const QUERY_SPEC_OUTPUT_SPEC = withFailureVariantSpec({
  type: 'object',
  additionalProperties: false,
  properties: {
    spec: {
      type: 'object',
      additionalProperties: true,
      required: true,
      description: 'Spec snapshot row.',
    },
    goalCount: {
      type: 'number',
      required: true,
      description: 'Goal count (default overview).',
    },
    goals: {
      type: 'array',
      items: { type: 'object', additionalProperties: true },
      description:
        'Goals (when included): goalId/goalSeq/title/goalStatus; acs[] with projection states and latestReview when requested.',
    },
    transitions: {
      type: 'array',
      items: { type: 'object', additionalProperties: true },
      description: 'Transition ledger tail (when included).',
    },
    doc: {
      type: 'object',
      additionalProperties: true,
      description: 'Doc registration (when present).',
    },
  },
} as const)

type QuerySpecValue = InferValue<typeof QUERY_SPEC_OUTPUT_SPEC>

/** tool 定义工厂（详情查询 include 化薄封装——deps = tool-service 组合根） */
export function createQuerySpecTool(verbs: ForgeToolServices): ToolDefinition {
  return defineTool({
    name: TOOL,
    description:
      'Query one spec: snapshot + goal count by default. include (closed set: goals | acProjection | latestReviews | transitions) expands layers — goals list, per-goal AC projection states (live evaluation), per-goal latest review reports, and the transition ledger tail. Unknown include values are rejected. Read-only with no side effects: goal auto-advance runs only on write actions (transition_spec, update_spec, replace_spec_goals, add_tasks, submit_task), so call query_spec freely.',
    parameters: QUERY_SPEC_PARAMETERS,
    output: {
      schema: QUERY_SPEC_OUTPUT_SPEC,
      render(_args, value) {
        if (isForgeToolFailure(value)) return [...formatFailure(value)]
        const v = value as QuerySpecResult
        const lines: string[] = [`- goals: ${String(v.goalCount)}`]
        for (const goal of v.goals ?? []) {
          lines.push(
            `  - #${String(goal.goalSeq)} ${goal.title} [${goal.goalStatus}]`,
          )
          for (const ac of goal.acs ?? [])
            lines.push(`    - AC: ${ac.criterion} [${ac.state}]`)
          if (goal.latestReview !== undefined) {
            lines.push(
              `    - latestReview: ${goal.latestReview.verdict}${goal.latestReview.gapNote !== undefined ? ` (${goal.latestReview.gapNote})` : ''}`,
            )
          }
        }
        if (v.doc !== undefined) lines.push(`- doc: ${v.doc.relPath}`)
        if (v.transitions !== undefined)
          lines.push(`- transitions: ${String(v.transitions.length)} (tail)`)
        return [
          {
            type: 'text',
            text: [
              `✓ 已查询 Spec：${v.spec.slug}${bracketedSpec(v.spec.specStatus)}`,
              ...lines,
            ].join('\n'),
          },
        ]
      },
    },
    async execute(args, exec) {
      return (await callToolFace(async () => {
        return verbs.querySpec({
          cwd: requireSessionCwd(exec),
          slug: args.slug,
          include: args.include,
          sessionId: exec.agent?.session?.id,
        })
      })) as QuerySpecValue
    },
  })
}
