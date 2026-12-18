// Roadmap 动词族（tool-service 拆分——create/update/transition/query/list Roadmap）。
import * as milestones from '../milestone-service.js'
import { hydrateMilestoneAcAddresses } from '../milestone-ac-alignment.js'
import { specProjectKeyOf } from '../project-key.js'
import * as roadmaps from '../roadmap-service.js'
import { SpecError } from '../errors.js'
import type { ForgeToolServices, ToolVerbDeps } from '../tool-service.js'
import {
  assertInclude,
  parseAc,
  requireRoadmapBySlug,
  TOOL_ACTOR,
} from './resolve.js'

type RoadmapVerbs = Pick<
  ForgeToolServices,
  | 'createRoadmap'
  | 'updateRoadmap'
  | 'transitionRoadmap'
  | 'queryRoadmap'
  | 'listRoadmaps'
>

export function roadmapVerbs(deps: ToolVerbDeps): RoadmapVerbs {
  return {
    createRoadmap(i) {
      const projectKey = specProjectKeyOf(i.cwd, deps.gitPorcelain)
      return roadmaps.createRoadmap(deps, {
        projectKey,
        slug: i.slug,
        title: i.title,
        ...(i.brief !== undefined ? { brief: i.brief } : {}),
        ...(parseAc(deps, i.acEntries, false) !== undefined
          ? { acEntries: parseAc(deps, i.acEntries, false)! }
          : {}),
      })
    },

    updateRoadmap(i) {
      const projectKey = specProjectKeyOf(i.cwd, deps.gitPorcelain)
      return roadmaps.updateRoadmap(deps, {
        projectKey,
        slug: i.slug,
        ...(i.title !== undefined ? { title: i.title } : {}),
        ...(i.brief !== undefined ? { brief: i.brief } : {}),
        ...(parseAc(deps, i.acEntries, false) !== undefined
          ? { acEntries: parseAc(deps, i.acEntries, false)! }
          : {}),
      })
    },

    transitionRoadmap(i) {
      const projectKey = specProjectKeyOf(i.cwd, deps.gitPorcelain)
      const roadmap = requireRoadmapBySlug(deps, projectKey, i.roadmapSlug)
      return roadmaps.transitionRoadmap(deps, {
        roadmapId: roadmap.id,
        to: i.to,
        ...(i.note !== undefined ? { note: i.note } : {}),
        actor: deps.actor ?? TOOL_ACTOR,
      })
    },

    queryRoadmap(i) {
      const projectKey = specProjectKeyOf(i.cwd, deps.gitPorcelain)
      const include = assertInclude(i.include, ['achievement'])
      const roadmap = roadmaps.getRoadmapBySlug(deps, {
        projectKey,
        slug: i.slug,
      })
      if (roadmap === undefined) {
        throw new SpecError(
          'ERR_SPEC_ROADMAP_UNKNOWN',
          `roadmap 不存在：${i.slug}`,
          { slug: i.slug },
        )
      }
      const milestoneRows = milestones
        .listMilestones(deps, roadmap.id)
        .map((row) => ({
          ...row,
          acJson: hydrateMilestoneAcAddresses(row.acJson, roadmap.acJson),
        }))
      const achievement =
        include?.includes('achievement') === true
          ? roadmaps.queryRoadmapAchievement(deps, { projectKey, slug: i.slug })
          : undefined
      return {
        roadmap,
        milestones: milestoneRows,
        ...(achievement !== undefined ? { achievement } : {}),
      }
    },

    listRoadmaps(i) {
      return roadmaps.listRoadmaps(
        deps,
        specProjectKeyOf(i.cwd, deps.gitPorcelain),
      )
    },
  }
}
