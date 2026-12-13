// create_spec tool（plugin-spec 1.4——域动词薄封装：域逻辑单一事实源 = forgeSpecs 服务层
// createSpec 单事务原子落库；本文件只做 doc_path 缺省派生（lib/api forge-paths 单源）+
// 双友好返回面投影。定义机械（AGENTS §1.10）：官方 defineTool，嵌套开放。
import { specDocRelPath } from '@dsh-forge/lib-api/tools/forge-paths'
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
import type { ForgeSpecsService } from '../domain/specs/service.js'
import { specTiersDescription } from '../domain/specs/service.js'
import { requireSessionCwd } from './faces.js'
import { parseGoals } from './parse.js'

import { bracketedSpec } from './status-labels.js'

const TOOL = 'create_spec'

/** 入参 schema（作者方言——goals 自由行对象经 type:'json' 放行，结构校验单点在 parseGoals） */
const CREATE_SPEC_PARAMETERS = {
  slug: {
    type: 'string',
    required: true,
    description: 'Spec slug (unique per project).',
  },
  title: { type: 'string', required: true, description: 'Spec title.' },
  tiers: {
    type: 'array',
    items: { type: 'string' },
    description: `Delivery tiers, closed set (legacy four-tier values are accepted and converted on write): ${specTiersDescription()}.`,
  },
  goals: {
    type: 'array',
    items: { type: 'json' },
    required: true,
    description:
      'Full Goal set with ACs, passed in one call: [{title, brief?, acs: [criterion, ...]}]. Goals+ACs land atomically — no scattered follow-up calls.',
  },
  doc_path: {
    type: 'string',
    description:
      'Explicit spec doc path (relative to project root). Defaults to the single-source derivation .forge/specs/{slug}/spec.md.',
  },
  doc_content: {
    type: 'string',
    description:
      'Optional full spec doc markdown; defaults to a rendered Goals/AC outline.',
  },
  milestone_id: {
    type: 'string',
    description:
      'Optional milestone link (roadmaps proposal): the milestone must exist in this project; linkability is guarded by the service layer.',
  },
} as const

export const CREATE_SPEC_OUTPUT_SCHEMA = withFailureVariantSpec({
  type: 'object',
  additionalProperties: false,
  properties: {
    spec: {
      type: 'object',
      additionalProperties: true,
      required: true,
      description:
        'Created spec snapshot row (slug/title/status/tiers/projectKey).',
    },
    docPath: {
      type: 'string',
      required: true,
      description: 'Registered spec doc path (relative to project root).',
    },
  },
} as const)

/** SpecRow 快照 → 模型可见键值行（四写动词共用投影） */
export function specSnapshotLines(
  spec: {
    readonly slug: string
    readonly title: string
    readonly specStatus: string
    readonly tiers: readonly string[]
  },
  docPath?: string,
): string[] {
  return [
    `- slug: ${spec.slug}`,
    `- title: ${spec.title}`,
    `- status: ${spec.specStatus}`,
    `- tiers: ${spec.tiers.length > 0 ? spec.tiers.join(', ') : '(none)'}`,
    ...(docPath !== undefined ? [`- doc: ${docPath}`] : []),
  ]
}

type CreateSpecValue = InferValue<typeof CREATE_SPEC_OUTPUT_SCHEMA>

/** tool 定义工厂（deps 注入 forgeSpecs 服务面——薄封装零域逻辑） */
export function createCreateSpecTool(deps: {
  readonly specs: ForgeSpecsService
}): ToolDefinition {
  return defineTool({
    name: TOOL,
    description:
      'Create a spec with its full Goal + AC set in one atomic call (spec row + goals + ACs + doc registration + spec.md file; any failure rolls everything back — no half state). Doc path defaults to .forge/specs/{slug}/spec.md. New specs start in draft.',
    parameters: CREATE_SPEC_PARAMETERS,
    output: {
      schema: CREATE_SPEC_OUTPUT_SCHEMA,
      render(_args, value) {
        if (isForgeToolFailure(value)) return [...formatFailure(value)]
        const v = value as {
          spec: {
            slug: string
            title: string
            specStatus: string
            tiers: string[]
          }
          docPath: string
        }
        return [
          ...formatOk(
            `Spec 已创建：${v.spec.slug}${bracketedSpec(v.spec.specStatus)}`,
            specSnapshotLines(v.spec, v.docPath),
          ),
        ]
      },
    },
    async execute(args, exec) {
      return (await callToolFace(async () => {
        const goals = parseGoals(args.goals, TOOL)
        const docPath =
          args.doc_path !== undefined && args.doc_path !== ''
            ? args.doc_path
            : specDocRelPath(args.slug)
        const content =
          args.doc_content !== undefined && args.doc_content !== ''
            ? args.doc_content
            : undefined
        const milestoneId =
          args.milestone_id !== undefined && args.milestone_id !== ''
            ? args.milestone_id
            : undefined
        const row = deps.specs.createSpec({
          cwd: requireSessionCwd(exec),
          slug: args.slug,
          title: args.title,
          ...(args.tiers !== undefined ? { tiers: args.tiers } : {}),
          goals,
          docRelPath: docPath,
          ...(content !== undefined ? { docContent: content } : {}),
          ...(milestoneId !== undefined ? { milestoneId } : {}),
        })
        return { spec: row, docPath }
      })) as CreateSpecValue
    },
  })
}
