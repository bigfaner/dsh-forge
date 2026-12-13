// Goal 终审 / 复核 / 诊断 / Spec 验收动词族（tool-service 拆分——acceptSpec/finalizeGoal/
// reviewGoal/reviewObjective/specStats）。
import { finalizeGoal } from '../goal-finalize.js'
import type { GoalRow } from '../../../db/row-types.js'
import { reviewGoal, reviewObjective } from '../goal-review.js'
import { specProjectKeyOf } from '../project-key.js'
import { acceptSpec } from '../spec-lifecycle.js'
import { specStats } from '../spec-stats.js'
import type { ForgeToolServices, ToolVerbDeps } from '../tool-service.js'
import {
  goalBySeq,
  requireMilestoneOfRoadmap,
  requireRoadmapBySlug,
  requireSpec,
  TOOL_ACTOR,
} from './resolve.js'

type ReviewVerbs = Pick<
  ForgeToolServices,
  'acceptSpec' | 'finalizeGoal' | 'reviewGoal' | 'reviewObjective' | 'specStats'
>

export function reviewVerbs(deps: ToolVerbDeps): ReviewVerbs {
  return {
    acceptSpec(i) {
      const projectKey = specProjectKeyOf(i.cwd, deps.gitPorcelain)
      const result = acceptSpec(deps, {
        projectKey,
        specSlug: i.slug,
        decision: i.decision,
        ...(i.note !== undefined ? { note: i.note } : {}),
        actor: deps.actor ?? TOOL_ACTOR,
      })
      return {
        spec: requireSpec(deps, projectKey, i.slug),
        from: result.from,
        to: result.to,
      }
    },

    finalizeGoal(i) {
      const projectKey = specProjectKeyOf(i.cwd, deps.gitPorcelain)
      const spec = requireSpec(deps, projectKey, i.slug)
      const goal = goalBySeq(
        spec.id,
        deps.repos.specs.listGoalsBySpec(spec.id),
        i.goalSeq,
      )
      const result = finalizeGoal(deps, {
        projectKey,
        specSlug: i.slug,
        goalId: goal.id,
        decision: i.decision,
        ...(i.note !== undefined ? { note: i.note } : {}),
        actor: deps.actor ?? TOOL_ACTOR,
      })
      return {
        goal: { ...goal, goalStatus: result.to as GoalRow['goalStatus'] },
        from: result.from,
        to: result.to,
      }
    },

    reviewGoal(i) {
      const projectKey = specProjectKeyOf(i.cwd, deps.gitPorcelain)
      const spec = requireSpec(deps, projectKey, i.slug)
      const goal = goalBySeq(
        spec.id,
        deps.repos.specs.listGoalsBySpec(spec.id),
        i.goalSeq,
      )
      const result = reviewGoal(deps, {
        projectKey,
        specSlug: i.slug,
        goalId: goal.id,
        verdict: i.verdict,
        content: i.content,
        ...(i.gapNote !== undefined ? { gapNote: i.gapNote } : {}),
        actor: deps.actor ?? TOOL_ACTOR,
      })
      return {
        review: result.review,
        goal: { ...goal, goalStatus: result.to as GoalRow['goalStatus'] },
        from: result.from,
        to: result.to,
      }
    },

    reviewObjective(i) {
      const projectKey = specProjectKeyOf(i.cwd, deps.gitPorcelain)
      const roadmap = requireRoadmapBySlug(deps, projectKey, i.roadmapSlug)
      const entityId =
        i.targetKind === 'milestone'
          ? requireMilestoneOfRoadmap(deps, roadmap.id, i.milestoneId ?? '').id
          : roadmap.id
      return reviewObjective(deps, {
        projectKey,
        entityKind: i.targetKind,
        entityId,
        verdict: i.verdict,
        content: i.content,
        ...(i.gapNote !== undefined ? { gapNote: i.gapNote } : {}),
        actor: deps.actor ?? TOOL_ACTOR,
      })
    },

    async specStats(i) {
      return specStats(deps, {
        projectKey: specProjectKeyOf(i.cwd, deps.gitPorcelain),
      })
    },
  }
}
