// Milestone 动词族（tool-service 拆分——create/update/move/transition/query/list Milestone）。
import * as milestones from '../milestone-service.js'
import { specProjectKeyOf } from '../project-key.js'
import type { ForgeToolServices, ToolVerbDeps } from '../tool-service.js'
import {
  assertInclude,
  parseAc,
  requireMilestoneOfRoadmap,
  requireRoadmapBySlug,
  TOOL_ACTOR,
} from './resolve.js'

type MilestoneVerbs = Pick<
  ForgeToolServices,
  | 'createMilestone'
  | 'updateMilestone'
  | 'moveMilestone'
  | 'transitionMilestone'
  | 'queryMilestone'
  | 'listMilestones'
>

export function milestoneVerbs(deps: ToolVerbDeps): MilestoneVerbs {
  return {
    createMilestone(i) {
      const projectKey = specProjectKeyOf(i.cwd, deps.gitPorcelain)
      const roadmap = requireRoadmapBySlug(deps, projectKey, i.roadmapSlug)
      return milestones.createMilestone(deps, {
        roadmapId: roadmap.id,
        title: i.title,
        ...(i.brief !== undefined ? { brief: i.brief } : {}),
        ...(parseAc(deps, i.acEntries, true) !== undefined
          ? { acEntries: parseAc(deps, i.acEntries, true)! }
          : {}),
      })
    },

    updateMilestone(i) {
      const projectKey = specProjectKeyOf(i.cwd, deps.gitPorcelain)
      const roadmap = requireRoadmapBySlug(deps, projectKey, i.roadmapSlug)
      requireMilestoneOfRoadmap(deps, roadmap.id, i.milestoneId)
      return milestones.updateMilestone(deps, {
        milestoneId: i.milestoneId,
        ...(i.title !== undefined ? { title: i.title } : {}),
        ...(i.brief !== undefined ? { brief: i.brief } : {}),
        ...(parseAc(deps, i.acEntries, true) !== undefined
          ? { acEntries: parseAc(deps, i.acEntries, true)! }
          : {}),
      })
    },

    moveMilestone(i) {
      const projectKey = specProjectKeyOf(i.cwd, deps.gitPorcelain)
      const roadmap = requireRoadmapBySlug(deps, projectKey, i.roadmapSlug)
      requireMilestoneOfRoadmap(deps, roadmap.id, i.milestoneId)
      return milestones.moveMilestone(deps, {
        roadmapId: roadmap.id,
        milestoneId: i.milestoneId,
        anchor: {
          ...(i.before !== undefined ? { before: i.before } : {}),
          ...(i.after !== undefined ? { after: i.after } : {}),
        },
      })
    },

    transitionMilestone(i) {
      const projectKey = specProjectKeyOf(i.cwd, deps.gitPorcelain)
      const roadmap = requireRoadmapBySlug(deps, projectKey, i.roadmapSlug)
      requireMilestoneOfRoadmap(deps, roadmap.id, i.milestoneId)
      return milestones.transitionMilestone(deps, {
        milestoneId: i.milestoneId,
        to: i.to,
        ...(i.note !== undefined ? { note: i.note } : {}),
        actor: deps.actor ?? TOOL_ACTOR,
      })
    },

    queryMilestone(i) {
      const projectKey = specProjectKeyOf(i.cwd, deps.gitPorcelain)
      const include = assertInclude(i.include, ['specs', 'achievement'])
      const roadmap = requireRoadmapBySlug(deps, projectKey, i.roadmapSlug)
      const milestone = requireMilestoneOfRoadmap(
        deps,
        roadmap.id,
        i.milestoneId,
      )
      const linked = deps.repos.specs
        .specsByMilestone(milestone.id)
        .map((spec) => ({
          spec,
          goalCount: deps.repos.specs.listGoalsBySpec(spec.id).length,
        }))
      const allCompleted = linked.every(
        (s) => s.spec.specStatus === 'completed',
      )
      const achievement =
        include?.includes('achievement') === true
          ? {
              completed: linked.length > 0 && allCompleted,
              specCount: linked.length,
              allCompleted,
            }
          : undefined
      return {
        milestone,
        ...(include?.includes('specs') === true ? { specs: linked } : {}),
        ...(achievement !== undefined ? { achievement } : {}),
      }
    },

    listMilestones(i) {
      const projectKey = specProjectKeyOf(i.cwd, deps.gitPorcelain)
      const roadmap = requireRoadmapBySlug(deps, projectKey, i.roadmapSlug)
      return milestones.listMilestones(deps, roadmap.id)
    },
  }
}
