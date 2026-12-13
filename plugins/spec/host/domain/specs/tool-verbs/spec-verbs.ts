// Spec 增量与 Goal 推进动词族（tool-service 拆分）：写动词提交后幂等边沿推进（advanceGoals
// 写动词单源），推进失败 emitDiag warn 留痕、写动词返回照常（零补偿）；读动词零写点（bug 41632974）。
import { advanceGoalsIfDue, type GoalVerbDeps } from '../goal-advance.js'
import { specProjectKeyOf } from '../project-key.js'
import type { ForgeToolServices, ToolVerbDeps } from '../tool-service.js'

type SpecVerbs = Pick<
  ForgeToolServices,
  'updateSpec' | 'replaceGoals' | 'advanceGoals'
>

export function specVerbs(deps: ToolVerbDeps): SpecVerbs {
  async function advanceGoals(
    projectKey: string,
    slug: string,
    cwd: string,
    sessionId?: string,
  ): Promise<Awaited<ReturnType<typeof advanceGoalsIfDue>>> {
    try {
      return await advanceGoalsIfDue(deps as GoalVerbDeps, {
        projectKey,
        specSlug: slug,
        ...(sessionId !== undefined ? { sessionId } : {}),
      })
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : String(cause)
      deps.onDiag?.({
        event: 'spec-goal-advanced',
        level: 'warn',
        message: `Goal 推进事务失败（幂等边沿——下次触发自然重试，零补偿）：spec=${slug} ${message}`,
        projectId: projectKey,
        cwd,
      })
      return []
    }
  }

  async function advanceTail(
    projectKey: string,
    slug: string,
    cwd: string,
  ): Promise<void> {
    await advanceGoals(projectKey, slug, cwd)
  }

  return {
    async updateSpec(i) {
      const projectKey = specProjectKeyOf(i.cwd, deps.gitPorcelain)
      const spec = deps.specs.updateSpec({
        cwd: i.cwd,
        slug: i.slug,
        ...(i.title !== undefined ? { title: i.title } : {}),
        ...(i.tiers !== undefined ? { tiers: i.tiers } : {}),
        ...(i.docRelPath !== undefined ? { docRelPath: i.docRelPath } : {}),
        ...(i.milestoneId !== undefined ? { milestoneId: i.milestoneId } : {}),
      })
      await advanceTail(projectKey, i.slug, i.cwd)
      return spec
    },

    advanceGoals(i) {
      return advanceGoals(
        specProjectKeyOf(i.cwd, deps.gitPorcelain),
        i.slug,
        i.cwd,
        i.sessionId,
      )
    },

    async replaceGoals(i) {
      const projectKey = specProjectKeyOf(i.cwd, deps.gitPorcelain)
      const spec = deps.specs.replaceGoals({
        cwd: i.cwd,
        slug: i.slug,
        goals: i.goals,
      })
      await advanceTail(projectKey, i.slug, i.cwd)
      return spec
    },
  }
}
