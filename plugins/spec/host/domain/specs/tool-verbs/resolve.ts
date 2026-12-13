// 工具面寻径单点与 AC 入参取型（tool-service 拆分——各族动词模块共用一份，不得自造第二份）。
import type { JsonValue } from '@deepseek-ai/dsh-util-values'
import type {
  AcEntry,
  GoalRow,
  MilestoneRow,
  RoadmapRow,
  SpecRow,
  TransitionActor,
} from '../../../db/row-types.js'
import { parseAcEntries } from '../ac-entries.js'
import { SpecError } from '../errors.js'
import type { ToolVerbDeps } from '../tool-service.js'

export const TOOL_ACTOR: TransitionActor = 'plugin-tool'

/** include 封闭枚举校验单点（tools.md §一·五——未知值 typed Error 拒）。 */
export function assertInclude(
  raw: string[] | undefined,
  allowed: readonly string[],
): string[] | undefined {
  if (raw === undefined) return undefined
  for (const value of raw) {
    if (!allowed.includes(value)) {
      throw new SpecError(
        'ERR_SPEC_INCLUDE_UNKNOWN',
        `未知 include 值：${value}（封闭枚举：${allowed.join(' | ')}）`,
        {
          include: raw,
          allowed,
        },
      )
    }
  }
  return raw
}

/** AC 自由行对象取型单点（allowAddress = milestone 侧地址列放行） */
export function parseAc(
  deps: ToolVerbDeps,
  raw: readonly JsonValue[] | undefined,
  allowAddress: boolean,
): AcEntry[] | undefined {
  if (raw === undefined) return undefined
  return parseAcEntries(raw, {
    ...(allowAddress ? { allowAddress: true } : {}),
    ...(deps.generateId !== undefined ? { generateId: deps.generateId } : {}),
  })
}

export function requireRoadmapBySlug(
  deps: ToolVerbDeps,
  projectKey: string,
  slug: string,
): RoadmapRow {
  const roadmap = deps.repos.roadmaps.getBySlug(projectKey, slug)
  if (roadmap === undefined) {
    throw new SpecError('ERR_SPEC_ROADMAP_UNKNOWN', `roadmap 不存在：${slug}`, {
      slug,
    })
  }
  return roadmap
}

/** milestone 寻径单点：roadmapSlug + milestoneId——id 恒 UUID 稳定锚，跨 roadmap 即缺席。 */
export function requireMilestoneOfRoadmap(
  deps: ToolVerbDeps,
  roadmapId: string,
  milestoneId: string,
): MilestoneRow {
  const milestone = deps.repos.milestones.findById(milestoneId)
  if (milestone === undefined || milestone.roadmapId !== roadmapId) {
    throw new SpecError(
      'ERR_SPEC_MILESTONE_UNKNOWN',
      `milestone 不存在或不属于该 roadmap：${milestoneId}`,
      {
        milestoneId,
        roadmapId,
      },
    )
  }
  return milestone
}

/** goal 寻径单点：specSlug + goalSeq（sortKey 即呈现序——goal 不重排 seq 稳定）。 */
export function goalBySeq(
  specId: string,
  goals: readonly GoalRow[],
  goalSeq: number,
): GoalRow {
  const goal = goals.find((g) => g.sortKey === goalSeq)
  if (goal === undefined) {
    throw new SpecError(
      'ERR_SPEC_GOAL_NOT_FOUND',
      `goal 不存在：goal_seq=${goalSeq}`,
      { goalSeq, specId },
    )
  }
  return goal
}

export function requireSpec(
  deps: ToolVerbDeps,
  projectKey: string,
  slug: string,
): SpecRow {
  const spec = deps.repos.specs.getBySlug(projectKey, slug)
  if (spec === undefined) {
    throw new SpecError('ERR_SPEC_NOT_FOUND', `spec 不存在：${slug}`, { slug })
  }
  return spec
}
