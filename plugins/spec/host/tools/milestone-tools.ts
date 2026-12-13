// milestone 族 tools（plugin-spec-roadmaps 1.8，tools.md §一 Milestone 族逐行）——薄封装：
// 域逻辑单一事实源 = tool-service 组合根（milestone-service/objective-lifecycle 动词零域
// 重复）。入参纪律：寻径 = roadmap_slug + milestone_id（id = UUID 稳定锚）；move 互斥锚
// before/after 二选一；零 projectKey / 零 actor。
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
} from '@deepseek-ai/dsh-tools'
import { withFailureVariantSpec } from '@dsh-forge/lib-api/tools/tool-failure-spec'
import { ToolArgsError } from '@dsh-forge/lib-api/tools/args'
import type { ObjectiveStatus } from '../db/row-types.js'
import type { ObjectiveWrite } from '../domain/specs/objective-lifecycle.js'
import {
  MILESTONE_STATES,
  OBJECTIVE_STATUSES,
} from '../domain/status-machines.js'
import type { ForgeToolServices } from '../domain/specs/tool-service.js'
import { requireSessionCwd } from './faces.js'
import {
  bracketedObjective,
  OBJECTIVE_STATUS_LABELS,
  transitionHeadline,
} from './status-labels.js'

/** 合法边描述（milestoneMachine 边表单源展开）。 */
const EDGE_DESC = OBJECTIVE_STATUSES.flatMap((from) => {
  const def = MILESTONE_STATES.states[from]
  const edges =
    'edges' in def
      ? (def.edges as Partial<
          Record<
            ObjectiveStatus,
            { humanOnly?: boolean; noteRequired?: boolean }
          >
        >)
      : undefined
  return def.targets.map((to) => {
    const meta = edges?.[to]
    const tag = meta?.humanOnly
      ? ' (human-only — only on explicit user acceptance)'
      : meta?.noteRequired
        ? ' (note required)'
        : ''
    return `${from}→${to}${tag}`
  })
}).join(', ')

type MilestoneView = {
  id: string
  seq: number
  title: string
  milestoneStatus: string
  acJson: { criterion: string }[]
}

// 快照输出 spec（成功 DTO | 失败 DTO 双支；行对象开放；描述逐工具具名内联）
const CREATE_MILESTONE_OUTPUT_SPEC = withFailureVariantSpec({
  type: 'object',
  additionalProperties: false,
  properties: {
    milestone: {
      type: 'object',
      additionalProperties: true,
      required: true,
      description: 'Milestone snapshot row (milestoneId + seq always carried).',
    },
  },
} as const)

const UPDATE_MILESTONE_OUTPUT_SPEC = withFailureVariantSpec({
  type: 'object',
  additionalProperties: false,
  properties: {
    milestone: {
      type: 'object',
      additionalProperties: true,
      required: true,
      description: 'Updated milestone snapshot row.',
    },
  },
} as const)

// ── create_milestone ──

export function createCreateMilestoneTool(
  verbs: ForgeToolServices,
): ToolDefinition {
  const TOOL = 'create_milestone'
  return defineTool({
    name: TOOL,
    description:
      'Create a milestone under a roadmap: seq is assigned server-side (returned in the snapshot — address it by milestone_id afterwards). Module AC entries (ac_json) may point back to roadmap AC entry ids via address. The first milestone starts in_progress immediately.',
    parameters: {
      roadmap_slug: {
        type: 'string',
        required: true,
        description: 'Parent roadmap slug.',
      },
      title: {
        type: 'string',
        required: true,
        description: 'Milestone title.',
      },
      brief: { type: 'string', description: 'Optional brief.' },
      ac_json: {
        type: 'array',
        items: { type: 'json' },
        description:
          'Optional module AC entries: [{criterion, address?, id?}] (address = roadmap AC entry id).',
      },
    },
    output: {
      schema: CREATE_MILESTONE_OUTPUT_SPEC,
      render(_args, value) {
        if (isForgeToolFailure(value)) return [...formatFailure(value)]
        const v = value as { milestone: MilestoneView }
        return [
          ...formatOk(
            `Milestone 已创建：#${v.milestone.seq} ${v.milestone.title}${bracketedObjective(v.milestone.milestoneStatus)}`,
            milestoneLines(v.milestone),
          ),
        ]
      },
    },
    async execute(args, exec) {
      return (await callToolFace(async () => {
        return {
          milestone: verbs.createMilestone({
            cwd: requireSessionCwd(exec),
            roadmapSlug: args.roadmap_slug,
            title: args.title,
            ...(args.brief !== undefined ? { brief: args.brief } : {}),
            ...(args.ac_json !== undefined ? { acEntries: args.ac_json } : {}),
          }),
        }
      })) as InferValue<typeof CREATE_MILESTONE_OUTPUT_SPEC>
    },
  })
}

// ── update_milestone ──

export function createUpdateMilestoneTool(
  verbs: ForgeToolServices,
): ToolDefinition {
  const TOOL = 'update_milestone'
  return defineTool({
    name: TOOL,
    description:
      'Update milestone fields (title / brief / ac_json full replacement; address validation same gate as create). Path resolution = roadmap_slug + milestone_id.',
    parameters: {
      roadmap_slug: {
        type: 'string',
        required: true,
        description: 'Parent roadmap slug.',
      },
      milestone_id: {
        type: 'string',
        required: true,
        description:
          'Milestone id (UUID anchor — stable across reordering/renames).',
      },
      title: { type: 'string', description: 'New title (optional).' },
      brief: { type: 'string', description: 'New brief (optional).' },
      ac_json: {
        type: 'array',
        items: { type: 'json' },
        description:
          'Full AC replacement: [{criterion, address?, id?}] (optional).',
      },
    },
    output: {
      schema: UPDATE_MILESTONE_OUTPUT_SPEC,
      render(_args, value) {
        if (isForgeToolFailure(value)) return [...formatFailure(value)]
        const v = value as { milestone: MilestoneView }
        return [
          ...formatOk(
            `Milestone 已更新：#${v.milestone.seq} ${v.milestone.title}${bracketedObjective(v.milestone.milestoneStatus)}`,
            milestoneLines(v.milestone),
          ),
        ]
      },
    },
    async execute(args, exec) {
      return (await callToolFace(async () => {
        return {
          milestone: verbs.updateMilestone({
            cwd: requireSessionCwd(exec),
            roadmapSlug: args.roadmap_slug,
            milestoneId: args.milestone_id,
            ...(args.title !== undefined ? { title: args.title } : {}),
            ...(args.brief !== undefined ? { brief: args.brief } : {}),
            ...(args.ac_json !== undefined ? { acEntries: args.ac_json } : {}),
          }),
        }
      })) as InferValue<typeof UPDATE_MILESTONE_OUTPUT_SPEC>
    },
  })
}

// ── move_milestone ──
const MOVE_MILESTONE_OUTPUT_SPEC = withFailureVariantSpec({
  type: 'object',
  additionalProperties: false,
  properties: {
    order: {
      type: 'array',
      items: { type: 'object', additionalProperties: true },
      required: true,
      description: 'Full new order: [{id, seq}].',
    },
  },
} as const)

export function createMoveMilestoneTool(
  verbs: ForgeToolServices,
): ToolDefinition {
  const TOOL = 'move_milestone'
  return defineTool({
    name: TOOL,
    description:
      'Move a milestone to a relative position: give exactly one of before / after (a sibling milestone_id) — everything else shifts automatically. Full new order is returned (zero re-query).',
    parameters: {
      roadmap_slug: {
        type: 'string',
        required: true,
        description: 'Parent roadmap slug.',
      },
      milestone_id: {
        type: 'string',
        required: true,
        description: 'Milestone to move.',
      },
      before: {
        type: 'string',
        description:
          'Insert before this milestone_id (mutually exclusive with after).',
      },
      after: {
        type: 'string',
        description:
          'Insert after this milestone_id (mutually exclusive with before).',
      },
    },
    output: {
      schema: MOVE_MILESTONE_OUTPUT_SPEC,
      render(_args, value) {
        if (isForgeToolFailure(value)) return [...formatFailure(value)]
        const v = value as { order: Array<{ id: string; seq: number }> }
        return [
          ...formatOk(
            `Milestone 已移动（Roadmap 内共 ${v.order.length} 个）`,
            v.order.map((o) => `- #${o.seq} ${o.id}`),
          ),
        ]
      },
    },
    async execute(args, exec) {
      return (await callToolFace(async () => {
        const before = args.before
        const after = args.after
        if (
          (before !== undefined ? 1 : 0) + (after !== undefined ? 1 : 0) !==
          1
        ) {
          throw new ToolArgsError(
            `${TOOL}: exactly one of before / after is required`,
          )
        }
        const result = verbs.moveMilestone({
          cwd: requireSessionCwd(exec),
          roadmapSlug: args.roadmap_slug,
          milestoneId: args.milestone_id,
          before,
          after,
        })
        return { order: result.assignments }
      })) as InferValue<typeof MOVE_MILESTONE_OUTPUT_SPEC>
    },
  })
}

// ── transition_milestone ──
const TRANSITION_MILESTONE_OUTPUT_SPEC = withFailureVariantSpec({
  type: 'object',
  additionalProperties: false,
  properties: {
    milestone: {
      type: 'object',
      additionalProperties: true,
      required: true,
      description: 'Transitioned milestone snapshot row.',
    },
    from_status: {
      type: 'string',
      required: true,
      description:
        'Status before the transition (carried in the value — the headline reads it).',
    },
    edgeWrites: {
      type: 'array',
      items: { type: 'object', additionalProperties: true },
      description:
        'Chain edge writes fired in the same transaction (empty when none).',
    },
  },
} as const)

export function createTransitionMilestoneTool(
  verbs: ForgeToolServices,
): ToolDefinition {
  const TOOL = 'transition_milestone'
  return defineTool({
    name: TOOL,
    description: `Transition a milestone along its state machine (legal edges: ${EDGE_DESC}). awaiting_acceptance→completed is human-only — call it only on an explicit user acceptance decision; the return edge (awaiting_acceptance→in_progress) requires a note. Chain edges (next milestone start / roadmap awaiting_acceptance) fire atomically in the same transaction. Actor is fixed to the conversation tool channel.`,
    parameters: {
      roadmap_slug: {
        type: 'string',
        required: true,
        description: 'Parent roadmap slug.',
      },
      milestone_id: {
        type: 'string',
        required: true,
        description: 'Milestone id.',
      },
      to: {
        type: 'string',
        enum: OBJECTIVE_STATUSES,
        required: true,
        description: `Target status: ${OBJECTIVE_STATUSES.join(' | ')}. Legal edges: ${EDGE_DESC}.`,
      },
      note: {
        type: 'string',
        description:
          'Transition note; REQUIRED on the return edge (awaiting_acceptance → in_progress).',
      },
    },
    output: {
      schema: TRANSITION_MILESTONE_OUTPUT_SPEC,
      render(_args, value) {
        if (isForgeToolFailure(value)) return [...formatFailure(value)]
        const v = value as {
          milestone: MilestoneView
          from_status: string
          edgeWrites?: ObjectiveWrite[]
        }
        return [
          ...formatOk(
            transitionHeadline(
              'Milestone',
              `#${v.milestone.seq} ${v.milestone.title}`,
              OBJECTIVE_STATUS_LABELS,
              v.from_status,
              v.milestone.milestoneStatus,
            ),
            [
              ...milestoneLines(v.milestone),
              ...(v.edgeWrites !== undefined && v.edgeWrites.length > 0
                ? [`- chain writes: ${v.edgeWrites.length}`]
                : []),
            ],
          ),
        ]
      },
    },
    async execute(args, exec) {
      return (await callToolFace(async () => {
        const roadmapSlug = args.roadmap_slug
        const milestoneId = args.milestone_id
        const cwd = requireSessionCwd(exec)
        const from_status = verbs.queryMilestone({
          cwd,
          roadmapSlug,
          milestoneId,
        }).milestone.milestoneStatus
        const result = verbs.transitionMilestone({
          cwd,
          roadmapSlug,
          milestoneId,
          to: args.to,
          ...(args.note !== undefined ? { note: args.note } : {}),
        })
        return {
          milestone: result.milestone,
          from_status,
          edgeWrites: result.edgeWrites,
        }
      })) as InferValue<typeof TRANSITION_MILESTONE_OUTPUT_SPEC>
    },
  })
}

// ── query_milestone ──
const QUERY_MILESTONE_OUTPUT_SPEC = withFailureVariantSpec({
  type: 'object',
  additionalProperties: false,
  properties: {
    milestone: {
      type: 'object',
      additionalProperties: true,
      required: true,
      description: 'Milestone snapshot row.',
    },
    specs: {
      type: 'array',
      items: { type: 'object', additionalProperties: true },
      description: 'Linked spec cards (when included).',
    },
    achievement: {
      type: 'object',
      additionalProperties: true,
      description:
        'Derived achievement (when included): completed/specCount/allCompleted.',
    },
  },
} as const)

export function createQueryMilestoneTool(
  verbs: ForgeToolServices,
): ToolDefinition {
  const TOOL = 'query_milestone'
  return defineTool({
    name: TOOL,
    description:
      "Query one milestone: snapshot (milestoneId always carried). include=['specs'] adds the linked spec cards (slug/status/goalCount); include=['achievement'] adds the derived achievement (all linked specs completed?).",
    parameters: {
      roadmap_slug: {
        type: 'string',
        required: true,
        description: 'Parent roadmap slug.',
      },
      milestone_id: {
        type: 'string',
        required: true,
        description: 'Milestone id.',
      },
      include: {
        type: 'array',
        items: { type: 'string' },
        description:
          'Optional expansions, closed set: specs | achievement. Unknown values are rejected.',
      },
    },
    output: {
      schema: QUERY_MILESTONE_OUTPUT_SPEC,
      render(_args, value) {
        if (isForgeToolFailure(value)) return [...formatFailure(value)]
        const v = value as {
          milestone: MilestoneView
          specs?: Array<{ spec: { slug: string; specStatus: string } }>
          achievement?: { completed: boolean }
        }
        return [
          ...formatOk(
            `已查询 Milestone：#${v.milestone.seq} ${v.milestone.title}${bracketedObjective(v.milestone.milestoneStatus)}`,
            [
              ...milestoneLines(v.milestone),
              ...(v.specs !== undefined
                ? v.specs.map(
                    (s) => `- spec: ${s.spec.slug} [${s.spec.specStatus}]`,
                  )
                : []),
              ...(v.achievement !== undefined
                ? [
                    `- achievement: ${v.achievement.completed ? 'completed' : 'in progress'}`,
                  ]
                : []),
            ],
          ),
        ]
      },
    },
    async execute(args, exec) {
      return (await callToolFace(async () => {
        return verbs.queryMilestone({
          cwd: requireSessionCwd(exec),
          roadmapSlug: args.roadmap_slug,
          milestoneId: args.milestone_id,
          include: args.include,
        })
      })) as InferValue<typeof QUERY_MILESTONE_OUTPUT_SPEC>
    },
  })
}

// ── list_milestones ──
const LIST_MILESTONES_OUTPUT_SPEC = withFailureVariantSpec({
  type: 'object',
  additionalProperties: false,
  properties: {
    milestones: {
      type: 'array',
      items: { type: 'object', additionalProperties: true },
      required: true,
      description: 'Milestone snapshot rows (seq order).',
    },
  },
} as const)

export function createListMilestonesTool(
  verbs: ForgeToolServices,
): ToolDefinition {
  const TOOL = 'list_milestones'
  return defineTool({
    name: TOOL,
    description:
      'List milestones of a roadmap (seq order; ids always carried). Read-only.',
    parameters: {
      roadmap_slug: {
        type: 'string',
        required: true,
        description: 'Parent roadmap slug.',
      },
    },
    output: {
      schema: LIST_MILESTONES_OUTPUT_SPEC,
      render(_args, value) {
        if (isForgeToolFailure(value)) return [...formatFailure(value)]
        const v = value as { milestones: MilestoneView[] }
        return [
          ...formatOk(
            `Milestone 清单：共 ${v.milestones.length} 个`,
            v.milestones.map(
              (m) => `- #${m.seq} ${m.title} [${m.milestoneStatus}] id=${m.id}`,
            ),
          ),
        ]
      },
    },
    async execute(args, exec) {
      return (await callToolFace(async () => {
        return {
          milestones: verbs.listMilestones({
            cwd: requireSessionCwd(exec),
            roadmapSlug: args.roadmap_slug,
          }),
        }
      })) as InferValue<typeof LIST_MILESTONES_OUTPUT_SPEC>
    },
  })
}

/** milestone 快照键值行（写动词共用投影——id/seq 恒携带）。 */
function milestoneLines(milestone: {
  id: string
  seq: number
  title: string
  milestoneStatus: string
  acJson: readonly { criterion: string }[]
}): string[] {
  return [
    `- id: ${milestone.id}`,
    `- seq: ${String(milestone.seq)}`,
    `- title: ${milestone.title}`,
    `- status: ${milestone.milestoneStatus}`,
    `- ac: ${milestone.acJson.length} entry(ies)`,
  ]
}
