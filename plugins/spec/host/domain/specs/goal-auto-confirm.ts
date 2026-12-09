// goal-auto-confirm（goal-auto-confirm-on-retro-done 事件确认动词）——
// retro-done 收口后的事件径 Goal 确认：待确认 ∧ 最新复核 passed → completed，
// 幂等 no-op（已 completed 跳过）；spec 链式收口同事务收口到 awaiting_acceptance。
// 人工守卫 assertHumanActor 不经本动词（不走对话径）；台账 actor 复用既有取值
// 'plugin-tool'（spec_transitions CHECK 约束 ck_spec_trans_actor 只放行
// plugin-tool 与 ui），事件径来源标记走 note = 'auto-confirm:retro-done'。
// completed 边写点双文件之一（机检锚 tests/structure/goal-human-only.test.ts）。
import { withTransaction } from '@dsh-forge/lib-db'
import { goalMachine } from '../status-machines.js'
import { assertSpecWritable } from './guards.js'
import { chainCloseSpecIfAllGoalsComplete } from './goal-finalize.js'
import type { GoalVerbDeps } from './goal-advance.js'

/** 事件确认动词入参（载荷双键的 spec 域投影——(projectKey, slug) 取数）。 */
export interface AutoConfirmInput {
  readonly projectKey: string
  readonly specSlug: string
}

/** 单 goal 自动确认结果（仅实际写入的 goal——no-op 跳过的不产生出参）。 */
export interface AutoConfirmedGoal {
  readonly goalId: string
  readonly from: 'awaiting_confirmation'
  readonly to: 'completed'
}

/** 事件径台账 note（固定格式，来源标记单源）。 */
const AUTO_CONFIRM_NOTE = 'auto-confirm:retro-done'

/**
 * 事件确认动词：取 spec（缺席返回空，零写零抛）→ 列 Goal → 过滤（待确认 ∧ 最新复核
 * passed——双判防御，复核缺失/failed 不动）→ 逐个状态机合法边判定 → 单事务内重读现值
 * （已 completed 幂等跳过）逐 goal 两写 → 事务尾链式收口 spec。
 */
export function autoConfirmGoalsOnRetroDone(
  deps: GoalVerbDeps,
  input: AutoConfirmInput,
): AutoConfirmedGoal[] {
  const { repos } = deps
  const spec = repos.specs.getBySlug(input.projectKey, input.specSlug)
  if (spec === undefined) return []
  // 冻结门（单源 assertSpecWritable）：discarded/completed 下零写——Goal 状态与
  // 流转台账逐行不变，typed 拒绝（监听体 fail-soft 接住留痕，不向发射方传播）。
  assertSpecWritable(spec)
  const candidates = repos.specs
    .listGoalsBySpec(spec.id)
    .filter(
      (g) =>
        g.goalStatus === 'awaiting_confirmation' &&
        repos.reviews.latestByEntity('goal', g.id)?.verdict === 'passed',
    )
  if (candidates.length === 0) return []
  // 合法边判定真源 goalMachine 边表（进入待确认的唯一边是复核 passed——
  // awaiting_confirmation → completed 是终审合法边，此处不做第二套判定）
  goalMachine.assertTransition('awaiting_confirmation', 'completed')
  const now = deps.now ?? (() => new Date().toISOString())
  const generateId = deps.generateId ?? (() => crypto.randomUUID())
  const confirmed: AutoConfirmedGoal[] = []
  withTransaction(deps.db, () => {
    const ts = now()
    for (const goal of candidates) {
      // 事务内重读现值：过滤与写点之间被并发改掉（含重复事件已 completed）→ 幂等跳过
      const current = repos.specs
        .listGoalsBySpec(spec.id)
        .find((g) => g.id === goal.id)
      if (current === undefined || current.goalStatus === 'completed') continue
      repos.specs.updateGoalStatus(goal.id, 'completed', ts)
      repos.transitions.appendTransition({
        id: generateId(),
        entityKind: 'goal',
        entityId: goal.id,
        fromStatus: current.goalStatus,
        toStatus: 'completed',
        note: AUTO_CONFIRM_NOTE,
        actor: 'plugin-tool',
        createdAt: ts,
      })
      confirmed.push({
        goalId: goal.id,
        from: 'awaiting_confirmation',
        to: 'completed',
      })
    }
    chainCloseSpecIfAllGoalsComplete(deps, {
      projectKey: input.projectKey,
      specSlug: input.specSlug,
      actor: 'plugin-tool',
    })
  })
  return confirmed
}
