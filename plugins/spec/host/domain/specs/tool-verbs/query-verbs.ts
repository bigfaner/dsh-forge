// 详情查询动词族（tool-service 拆分——querySpec：include 门控 + 投影装配）。
// 读动词零写点（bug 41632974）：查询不得有写副作用——Goals 现值直读；投影现算单源
// ac-projection.ts（缝缺席/抛错 = 全 AC no-task-data 降级，diag 留痕不静默，与 M3 判型同径）。
import type { GoalRow } from '../../../db/row-types.js'
import { projectAcsStates } from '../../../tools/projection.js'
import { matchAcSettlementsOnce } from '../ac-projection.js'
import { specProjectKeyOf } from '../project-key.js'
import { SpecError } from '../errors.js'
import type { ForgeToolServices, ToolVerbDeps } from '../tool-service.js'
import { assertInclude } from './resolve.js'

/** spec 台账尾帧条数（tools.md §一·五「最近 N 条流转行」）。 */
export const TRANSITION_TAIL = 20

/** querySpec goals 行开放面（wire 输出 schema additionalProperties:true 对应的行形状）。 */
export interface QuerySpecGoalRow {
  goalId: string
  goalSeq: number
  title: string
  brief?: string
  goalStatus: GoalRow['goalStatus']
  acs?: Array<{ criterion: string; state: string }>
  latestReview?: { verdict: string; gapNote?: string; createdAt: string }
}

type QueryVerbs = Pick<ForgeToolServices, 'querySpec'>

export function queryVerbs(deps: ToolVerbDeps): QueryVerbs {
  return {
    async querySpec(i) {
      const projectKey = specProjectKeyOf(i.cwd, deps.gitPorcelain)
      const include = assertInclude(i.include, [
        'goals',
        'acProjection',
        'latestReviews',
        'transitions',
      ])
      const chain = deps.repos.specs.parentChain(projectKey, i.slug)
      if (chain === undefined) {
        throw new SpecError('ERR_SPEC_NOT_FOUND', `spec 不存在：${i.slug}`, {
          slug: i.slug,
        })
      }
      const doc = deps.repos.docs.getBySpec(chain.spec.id)
      const wantGoals = include?.includes('goals') === true
      const wantProjection = include?.includes('acProjection') === true
      const wantReviews = include?.includes('latestReviews') === true
      const wantTransitions = include?.includes('transitions') === true

      const goalsNow = deps.repos.specs.listGoalsBySpec(chain.spec.id)
      const acsByGoal = new Map(
        goalsNow.map((g) => [g.id, deps.repos.specs.listAcsByGoal(g.id)]),
      )
      let projectionByCriterion:
        | Map<string, { state: string; unmatched?: true }>
        | undefined
      if (wantProjection) {
        const criteria = chain.goals.flatMap((g) =>
          g.acs.map((ac) => ac.criterion),
        )
        const { aggregate, degradedBy } = await matchAcSettlementsOnce(
          deps.acSettlementsOf?.(),
          projectKey,
          criteria,
          [chain.spec.slug],
        )
        projectionByCriterion = new Map(
          projectAcsStates(criteria, aggregate).map((row) => [
            row.criterion,
            {
              state: row.state,
              ...(row.unmatched === true ? { unmatched: true } : {}),
            },
          ]),
        )
        if (degradedBy !== '') {
          deps.onDiag?.({
            event: 'spec-ac-projection-absent',
            level: degradedBy === 'throw' ? 'warn' : 'info',
            message: `AC 投影降级：${degradedBy === 'throw' ? 'matchAcSettlements 调用抛错' : '任务结算数据不可用（task-settlements-query 无应答或服务缺席）'}——全 AC 无任务数据 spec=${i.slug}`,
            projectId: projectKey,
            ...(i.sessionId !== undefined ? { sessionId: i.sessionId } : {}),
            cwd: i.cwd,
          })
        }
        const unmatched = [...projectionByCriterion.entries()].filter(
          ([, p]) => p.unmatched === true,
        )
        if (unmatched.length > 0) {
          deps.onDiag?.({
            event: 'spec-ac-projection-unmatched',
            level: 'warn',
            message: `AC 投影 unmatched 非空（漂移信号）：spec=${i.slug} 判据=[${unmatched.map(([c]) => c).join('；')}]`,
            projectId: projectKey,
            ...(i.sessionId !== undefined ? { sessionId: i.sessionId } : {}),
            cwd: i.cwd,
          })
        }
      }

      const goals = goalsNow.map((goal) => {
        const acs = acsByGoal.get(goal.id) ?? []
        const entry: QuerySpecGoalRow = {
          goalId: goal.id,
          goalSeq: goal.sortKey,
          title: goal.title,
          ...(goal.brief !== null ? { brief: goal.brief } : {}),
          goalStatus: goal.goalStatus,
        }
        if (wantProjection) {
          entry.acs = acs.map((ac) => ({
            criterion: ac.criterion,
            state:
              projectionByCriterion?.get(ac.criterion)?.state ?? 'no-task-data',
          }))
        }
        if (wantReviews) {
          const latest = deps.repos.reviews.latestByEntity('goal', goal.id)
          if (latest !== undefined) {
            entry.latestReview = {
              verdict: latest.verdict,
              ...(latest.gapNote !== null ? { gapNote: latest.gapNote } : {}),
              createdAt: latest.createdAt,
            }
          }
        }
        return entry
      })

      const goalsSection = wantGoals || wantProjection || wantReviews
      return {
        spec: chain.spec,
        goalCount: chain.goals.length,
        ...(goalsSection ? { goals } : {}),
        ...(wantTransitions
          ? {
              transitions: deps.repos.transitions
                .listBySpec(chain.spec.id)
                .slice(-TRANSITION_TAIL),
            }
          : {}),
        ...(doc !== undefined ? { doc: { relPath: doc.relPath } } : {}),
      }
    },
  }
}
