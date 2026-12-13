// update_spec / replace_spec_goals tools（plugin-spec 1.4——updateSpec 族薄封装：
// 字段改写 + Goal/AC 全集批量增改，域逻辑单一事实源 = forgeSpecs 服务层守卫族；
// 本文件只做双友好返回面投影。定义机械（AGENTS §1.10）：官方 defineTool。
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
import { specTiersDescription } from '../domain/specs/service.js'
import type { ForgeToolServices } from '../domain/specs/tool-service.js'
import { requireSessionCwd } from './faces.js'
import { parseGoals } from './parse.js'
import { specSnapshotLines } from './create-spec.js'
import { bracketedSpec } from './status-labels.js'

const UPDATE_TOOL = 'update_spec'
const REPLACE_GOALS_TOOL = 'replace_spec_goals'

const UPDATE_SPEC_PARAMETERS = {
  slug: { type: 'string', required: true, description: 'Spec slug.' },
  title: { type: 'string', description: 'New title (optional).' },
  tiers: {
    type: 'array',
    items: { type: 'string' },
    description: `New delivery tiers (optional; closed set, legacy four-tier values are accepted and converted on write): ${specTiersDescription()}.`,
  },
  doc_path: {
    type: 'string',
    description:
      'New spec doc registration path (optional; old doc file is kept).',
  },
  milestone_id: {
    type: 'string',
    description:
      'New milestone link (optional; linkability guarded by the service layer — same gate as create_spec).',
  },
} as const

/** replace_spec_goals 入参 schema（goals 自由行对象经 type:'json' 放行，结构校验单点在 parseGoals） */
const REPLACE_GOALS_PARAMETERS = {
  slug: { type: 'string', required: true, description: 'Spec slug.' },
  goals: {
    type: 'array',
    items: { type: 'json' },
    required: true,
    description:
      'Full replacement Goal set with ACs: [{title, brief?, acs: [...]}]. Goals must not be empty (delete-to-zero is rejected).',
  },
} as const

/** 两工具共用的快照输出形状（成功 DTO | 失败 DTO 双支；描述逐具名内联供 lint 跟随） */
const UPDATE_SPEC_OUTPUT_SPEC = withFailureVariantSpec({
  type: 'object',
  additionalProperties: false,
  properties: {
    spec: {
      type: 'object',
      additionalProperties: true,
      required: true,
      description: 'Updated spec snapshot row.',
    },
  },
} as const)

const REPLACE_GOALS_OUTPUT_SPEC = withFailureVariantSpec({
  type: 'object',
  additionalProperties: false,
  properties: {
    spec: {
      type: 'object',
      additionalProperties: true,
      required: true,
      description: 'Updated spec snapshot row (goals replaced).',
    },
  },
} as const)

type UpdateSpecValue = InferValue<typeof UPDATE_SPEC_OUTPUT_SPEC>
type ReplaceGoalsValue = InferValue<typeof REPLACE_GOALS_OUTPUT_SPEC>

// 送审后原地修订（spec-stage-in-collab-event Goal 3）：待评审态改成功即提示重新派评审，不经状态流转
const RE_REVIEW_HINT =
  '修订后重新派评审：重新派 spec-reviewer 调 review_goal（复核行只追加、读最新文档），不经状态流转'

function formatSnapshotOk(
  headline: string,
  spec: {
    slug: string
    specStatus: string
    title: string
    tiers: readonly string[]
  },
) {
  const entries =
    spec.specStatus === 'awaiting_approval'
      ? [...specSnapshotLines(spec), RE_REVIEW_HINT]
      : specSnapshotLines(spec)
  return formatOk(headline, entries)
}

export function createUpdateSpecTool(deps: {
  readonly verbs: ForgeToolServices
}): ToolDefinition {
  return defineTool({
    name: UPDATE_TOOL,
    description:
      'Update spec fields (title / tiers / doc registration path / milestone link). Rejected when the spec is completed (frozen snapshot) or the doc path collides with another spec.',
    parameters: UPDATE_SPEC_PARAMETERS,
    output: {
      schema: UPDATE_SPEC_OUTPUT_SPEC,
      render(_args, value) {
        if (isForgeToolFailure(value)) return [...formatFailure(value)]
        const v = value as {
          spec: {
            slug: string
            title: string
            specStatus: string
            tiers: string[]
          }
        }
        return [
          ...formatSnapshotOk(
            `Spec 已更新：${v.spec.slug}${bracketedSpec(v.spec.specStatus)}`,
            v.spec,
          ),
        ]
      },
    },
    async execute(args, exec) {
      return (await callToolFace(async () => {
        const title =
          args.title !== undefined && args.title !== '' ? args.title : undefined
        const docPath =
          args.doc_path !== undefined && args.doc_path !== ''
            ? args.doc_path
            : undefined
        const milestoneId =
          args.milestone_id !== undefined && args.milestone_id !== ''
            ? args.milestone_id
            : undefined
        const spec = await deps.verbs.updateSpec({
          cwd: requireSessionCwd(exec),
          slug: args.slug,
          ...(title !== undefined ? { title } : {}),
          ...(args.tiers !== undefined ? { tiers: args.tiers } : {}),
          ...(docPath !== undefined ? { docRelPath: docPath } : {}),
          ...(milestoneId !== undefined ? { milestoneId } : {}),
        })
        return { spec }
      })) as UpdateSpecValue
    },
  })
}

// tool 定义工厂（Goal/AC 全集批量增改薄封装——必含 Goal 不变式服务层单点守卫；尾部 Goal 推进触发）
export function createReplaceSpecGoalsTool(deps: {
  readonly verbs: ForgeToolServices
}): ToolDefinition {
  return defineTool({
    name: REPLACE_GOALS_TOOL,
    description:
      'Replace the full Goal + AC set of a spec in one atomic call (delete-and-reinsert under a single transaction). Goal set must not be empty; completed specs are frozen.',
    parameters: REPLACE_GOALS_PARAMETERS,
    output: {
      schema: REPLACE_GOALS_OUTPUT_SPEC,
      render(_args, value) {
        if (isForgeToolFailure(value)) return [...formatFailure(value)]
        const v = value as {
          spec: {
            slug: string
            title: string
            specStatus: string
            tiers: string[]
          }
        }
        return [
          ...formatSnapshotOk(
            `Spec 的 Goal 已整体替换：${v.spec.slug}${bracketedSpec(v.spec.specStatus)}`,
            v.spec,
          ),
        ]
      },
    },
    async execute(args, exec) {
      return (await callToolFace(async () => {
        const goals = parseGoals(args.goals, REPLACE_GOALS_TOOL)
        const spec = await deps.verbs.replaceGoals({
          cwd: requireSessionCwd(exec),
          slug: args.slug,
          goals,
        })
        return { spec }
      })) as ReplaceGoalsValue
    },
  })
}
