// list_specs tool（plugin-spec 1.4——查询族薄封装：清单序归服务层；本文件只做
// status_filter 词表收窄（parameters enum 前置校验）+ 双友好返回面投影。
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
import { SPEC_STATUSES } from '../db/row-types.js'
import type { ForgeSpecsService } from '../domain/specs/service.js'
import { requireSessionCwd } from './faces.js'

const TOOL = 'list_specs'

const LIST_SPEC_PARAMETERS = {
  status_filter: {
    type: 'string',
    enum: SPEC_STATUSES,
    description: `Optional status filter: ${SPEC_STATUSES.join(' | ')}. Omit for all.`,
  },
} as const

const LIST_SPEC_OUTPUT_SPEC = withFailureVariantSpec({
  type: 'object',
  additionalProperties: false,
  properties: {
    specs: {
      type: 'array',
      items: { type: 'object', additionalProperties: true },
      required: true,
      description:
        'Spec snapshot rows (ordered by status, then by most recently updated).',
    },
  },
} as const)

type ListSpecsValue = InferValue<typeof LIST_SPEC_OUTPUT_SPEC>

/** tool 定义工厂（清单读面薄封装） */
export function createListSpecsTool(deps: {
  readonly specs: ForgeSpecsService
}): ToolDefinition {
  return defineTool({
    name: TOOL,
    description:
      'List specs of the current project (ordered by status, then by most recently updated), optionally filtered by status. Read-only.',
    parameters: LIST_SPEC_PARAMETERS,
    output: {
      schema: LIST_SPEC_OUTPUT_SPEC,
      render(_args, value) {
        if (isForgeToolFailure(value)) return [...formatFailure(value)]
        const v = value as {
          specs: {
            slug: string
            specStatus: string
            title: string
            tiers: string[]
          }[]
        }
        return [
          ...formatOk(
            `Spec 清单：共 ${v.specs.length} 个`,
            v.specs.map(
              (s) =>
                `- ${s.slug} [${s.specStatus}] ${s.title} (tiers: ${s.tiers.length > 0 ? s.tiers.join('/') : 'none'})`,
            ),
          ),
        ]
      },
    },
    async execute(args, exec) {
      return (await callToolFace(async () => {
        const specs = deps.specs.listSpecs({
          cwd: requireSessionCwd(exec),
          ...(args.status_filter !== undefined
            ? { statusFilter: [args.status_filter] }
            : {}),
        })
        return { specs }
      })) as ListSpecsValue
    },
  })
}
