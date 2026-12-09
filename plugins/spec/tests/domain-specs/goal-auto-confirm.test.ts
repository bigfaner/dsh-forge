// goal-auto-confirm 测试（goal-auto-confirm-on-retro-done 事件确认动词）——
// 待确认∧passed 自动确认 + 链式收口 / 复核缺失与 failed 不动 / spec 缺席返回空 /
// 已 completed 幂等 no-op / 竞窗重读幂等 / 对话径 human-only 守卫不放松。
import { describe, expect, it } from 'vitest'
import { openSpecDb, type SpecDomainDb } from '../../host/db/connection.js'
import { createForgeSpecsService } from '../../host/domain/specs/service.js'
import { projectKeyOf as deriveProjectKey } from '@dsh-forge/lib-path'
import type { GoalVerbDeps } from '../../host/domain/specs/goal-advance.js'
import { autoConfirmGoalsOnRetroDone } from '../../host/domain/specs/goal-auto-confirm.js'
import { finalizeGoal } from '../../host/domain/specs/goal-finalize.js'
import { reviewGoal } from '../../host/domain/specs/goal-review.js'

const CWD = 'Z:\\project\\demo'
const PK = deriveProjectKey(CWD)
// 台账排序锚 = created_at（同 ms 随机 id 逆序会翻乱读写序——单调时钟决定性排序）
let clock = 0

function codeOf(fn: () => unknown): string {
  try {
    fn()
  } catch (e) {
    return (e as { code?: string }).code ?? `unexpected:${String(e)}`
  }
  throw new Error('expected SpecError')
}

async function harness(
  goalCount: number,
): Promise<{ domain: SpecDomainDb; deps: GoalVerbDeps; goalIds: string[] }> {
  const domain = openSpecDb('.', { file: ':memory:' })
  createForgeSpecsService({
    db: domain.db,
    repos: domain.repos,
    writeSpecDoc: () => {},
  }).createSpec({
    cwd: CWD,
    slug: 'demo-spec',
    title: '演示规格',
    goals: Array.from({ length: goalCount }, (_, i) => ({
      title: `目标${i + 1}`,
      acs: [`判据 ${i + 1}`],
    })),
    docRelPath: '.forge/specs/demo-spec/spec.md',
  })
  const deps: GoalVerbDeps = {
    db: domain.db,
    repos: domain.repos,
    now: () => new Date(Date.now() + ++clock).toISOString(),
  }
  const specId = domain.repos.specs.getBySlug(PK, 'demo-spec')!.id
  domain.repos.specs.updateStatus(
    specId,
    'in_progress',
    '2026-01-01T00:00:00.000Z',
  )
  const goalIds = domain.repos.specs.listGoalsBySpec(specId).map((g) => g.id)
  // 复核前置档态：直置 auto_reviewing（复核动词只收 auto_reviewing）
  for (const id of goalIds) {
    domain.repos.specs.updateGoalStatus(
      id,
      'auto_reviewing',
      '2026-01-01T00:00:01.000Z',
    )
  }
  return { domain, deps, goalIds }
}

/** 复核 passed → 待确认（事件确认动词的前置档态——走既有复核动词）。 */
function toAwaitingPassed(deps: GoalVerbDeps, goalId: string): void {
  reviewGoal(deps, {
    projectKey: PK,
    specSlug: 'demo-spec',
    goalId,
    verdict: 'passed',
    content: '逐条对照通过',
    actor: 'plugin-tool',
  })
}

describe('autoConfirmGoalsOnRetroDone（事件确认动词）', () => {
  it('待确认∧passed → completed：两写 + 台账 note=auto-confirm:retro-done + spec 链式收口', async () => {
    const h = await harness(1)
    try {
      toAwaitingPassed(h.deps, h.goalIds[0]!)
      const confirmed = autoConfirmGoalsOnRetroDone(h.deps, {
        projectKey: PK,
        specSlug: 'demo-spec',
      })
      expect(confirmed).toEqual([
        {
          goalId: h.goalIds[0],
          from: 'awaiting_confirmation',
          to: 'completed',
        },
      ])
      const goal = h.domain.repos.specs.listGoalsBySpec(
        h.domain.repos.specs.getBySlug(PK, 'demo-spec')!.id,
      )[0]!
      expect(goal.goalStatus).toBe('completed')
      const ledger = h.domain.repos.transitions.listByEntity('goal', goal.id)
      const last = ledger[ledger.length - 1]!
      expect([last.fromStatus, last.toStatus, last.actor, last.note]).toEqual([
        'awaiting_confirmation',
        'completed',
        'plugin-tool',
        'auto-confirm:retro-done',
      ])
      expect(h.domain.repos.specs.getBySlug(PK, 'demo-spec')!.specStatus).toBe(
        'awaiting_acceptance',
      )
      const specRows = h.domain.repos.transitions.listBySpec(
        h.domain.repos.specs.getBySlug(PK, 'demo-spec')!.id,
      )
      expect(specRows[specRows.length - 1]!.toStatus).toBe(
        'awaiting_acceptance',
      )
    } finally {
      h.domain.db.close()
    }
  })

  it('未复核 / 复核 failed 的待确认 Goal 不动（双判防御）', async () => {
    const h = await harness(2)
    try {
      const [noReview, failedReview] = h.goalIds
      h.domain.repos.specs.updateGoalStatus(
        noReview!,
        'awaiting_confirmation',
        new Date(Date.now() + ++clock).toISOString(),
      )
      // failed 防御形态：复核 failed 回退 in_progress 后，直置待确认（不变量外的历史形态）
      reviewGoal(h.deps, {
        projectKey: PK,
        specSlug: 'demo-spec',
        goalId: failedReview!,
        verdict: 'failed',
        content: 'AC2 未落实',
        gapNote: '缺口：AC2',
        actor: 'plugin-tool',
      })
      h.domain.repos.specs.updateGoalStatus(
        failedReview!,
        'awaiting_confirmation',
        new Date(Date.now() + ++clock).toISOString(),
      )
      const confirmed = autoConfirmGoalsOnRetroDone(h.deps, {
        projectKey: PK,
        specSlug: 'demo-spec',
      })
      expect(confirmed).toEqual([])
      const statuses = h.domain.repos.specs
        .listGoalsBySpec(h.domain.repos.specs.getBySlug(PK, 'demo-spec')!.id)
        .map((g) => g.goalStatus)
      expect(statuses).toEqual([
        'awaiting_confirmation',
        'awaiting_confirmation',
      ])
      expect(h.domain.repos.specs.getBySlug(PK, 'demo-spec')!.specStatus).toBe(
        'in_progress',
      )
    } finally {
      h.domain.db.close()
    }
  })

  it('部分 completed：只确认待确认档，spec 不提前收口', async () => {
    const h = await harness(2)
    try {
      toAwaitingPassed(h.deps, h.goalIds[0]!)
      toAwaitingPassed(h.deps, h.goalIds[1]!)
      const ts = new Date(Date.now() + ++clock).toISOString()
      h.domain.repos.specs.updateGoalStatus(h.goalIds[1]!, 'completed', ts)
      const confirmed = autoConfirmGoalsOnRetroDone(h.deps, {
        projectKey: PK,
        specSlug: 'demo-spec',
      })
      expect(confirmed.map((c) => c.goalId)).toEqual([h.goalIds[0]])
      // goal[1] 预置 completed + goal[0] 本轮确认 → 全 completed，链式收口照常触发
      expect(h.domain.repos.specs.getBySlug(PK, 'demo-spec')!.specStatus).toBe(
        'awaiting_acceptance',
      )
    } finally {
      h.domain.db.close()
    }
  })

  it('spec 缺席 → 返回空，零写零抛', async () => {
    const h = await harness(1)
    try {
      expect(
        autoConfirmGoalsOnRetroDone(h.deps, {
          projectKey: PK,
          specSlug: 'ghost-spec',
        }),
      ).toEqual([])
    } finally {
      h.domain.db.close()
    }
  })

  it('重复事件幂等：已 completed 按 no-op 跳过，不写台账行', async () => {
    const h = await harness(1)
    try {
      toAwaitingPassed(h.deps, h.goalIds[0]!)
      autoConfirmGoalsOnRetroDone(h.deps, {
        projectKey: PK,
        specSlug: 'demo-spec',
      })
      const before = h.domain.repos.transitions.listByEntity(
        'goal',
        h.goalIds[0]!,
      ).length
      const confirmed = autoConfirmGoalsOnRetroDone(h.deps, {
        projectKey: PK,
        specSlug: 'demo-spec',
      })
      expect(confirmed).toEqual([])
      expect(
        h.domain.repos.transitions.listByEntity('goal', h.goalIds[0]!).length,
      ).toBe(before)
    } finally {
      h.domain.db.close()
    }
  })

  it('竞窗防御：过滤与写点之间被并发改 completed → 事务内重读跳过，零台账行', async () => {
    const h = await harness(1)
    try {
      toAwaitingPassed(h.deps, h.goalIds[0]!)
      let reads = 0
      const baseRepos = h.deps.repos
      // 类实例方法在原型上——以 Object.create 保原型链，仅覆写 listGoalsBySpec 一个缝
      const wrappedSpecs: typeof baseRepos.specs = Object.create(
        baseRepos.specs,
      )
      wrappedSpecs.listGoalsBySpec = function (specId: string) {
        reads += 1
        // 第 1 次 = 过滤读；第 2 次起 = 事务内重读——先模拟并发改写 completed 再返回现值
        if (reads >= 2) {
          baseRepos.specs.updateGoalStatus(
            h.goalIds[0]!,
            'completed',
            new Date(Date.now() + ++clock).toISOString(),
          )
        }
        return baseRepos.specs.listGoalsBySpec(specId)
      }
      const deps: GoalVerbDeps = {
        ...h.deps,
        repos: { ...baseRepos, specs: wrappedSpecs },
      }
      const confirmed = autoConfirmGoalsOnRetroDone(deps, {
        projectKey: PK,
        specSlug: 'demo-spec',
      })
      expect(confirmed).toEqual([])
      // 复核行在场，但事件确认零 completed 台账行
      expect(
        h.domain.repos.transitions
          .listByEntity('goal', h.goalIds[0]!)
          .filter((r) => r.toStatus === 'completed'),
      ).toEqual([])
    } finally {
      h.domain.db.close()
    }
  })

  it('对话径 human-only 不放松：finalizeGoal 拒未知字符串 agent（ERR_SPEC_ACTOR_INVALID）', async () => {
    const h = await harness(1)
    try {
      toAwaitingPassed(h.deps, h.goalIds[0]!)
      expect(
        codeOf(() =>
          finalizeGoal(h.deps, {
            projectKey: PK,
            specSlug: 'demo-spec',
            goalId: h.goalIds[0]!,
            decision: 'completed',
            actor: 'agent' as never,
          }),
        ),
      ).toBe('ERR_SPEC_ACTOR_INVALID')
    } finally {
      h.domain.db.close()
    }
  })

  it('冻结门（discarded）：待确认∧passed 不写——抛 ERR_SPEC_ARCHIVED_FROZEN，Goal 状态与流转台账逐行不变', async () => {
    const h = await harness(1)
    try {
      toAwaitingPassed(h.deps, h.goalIds[0]!)
      const specId = h.domain.repos.specs.getBySlug(PK, 'demo-spec')!.id
      h.domain.repos.specs.updateStatus(
        specId,
        'discarded',
        new Date(Date.now() + ++clock).toISOString(),
      )
      const goalLedgerBefore = h.domain.repos.transitions.listByEntity(
        'goal',
        h.goalIds[0]!,
      )
      const specLedgerBefore = h.domain.repos.transitions.listBySpec(specId)
      expect(
        codeOf(() =>
          autoConfirmGoalsOnRetroDone(h.deps, {
            projectKey: PK,
            specSlug: 'demo-spec',
          }),
        ),
      ).toBe('ERR_SPEC_ARCHIVED_FROZEN')
      expect(
        h.domain.repos.specs.listGoalsBySpec(specId).map((g) => g.goalStatus),
      ).toEqual(['awaiting_confirmation'])
      expect(
        h.domain.repos.transitions.listByEntity('goal', h.goalIds[0]!),
      ).toEqual(goalLedgerBefore)
      expect(h.domain.repos.transitions.listBySpec(specId)).toEqual(
        specLedgerBefore,
      )
    } finally {
      h.domain.db.close()
    }
  })

  it('冻结门（completed）：待确认∧passed 不写——抛 ERR_SPEC_ARCHIVED_FROZEN，Goal 状态与流转台账逐行不变', async () => {
    const h = await harness(1)
    try {
      toAwaitingPassed(h.deps, h.goalIds[0]!)
      const specId = h.domain.repos.specs.getBySlug(PK, 'demo-spec')!.id
      h.domain.repos.specs.updateStatus(
        specId,
        'completed',
        new Date(Date.now() + ++clock).toISOString(),
      )
      const goalLedgerBefore = h.domain.repos.transitions.listByEntity(
        'goal',
        h.goalIds[0]!,
      )
      expect(
        codeOf(() =>
          autoConfirmGoalsOnRetroDone(h.deps, {
            projectKey: PK,
            specSlug: 'demo-spec',
          }),
        ),
      ).toBe('ERR_SPEC_ARCHIVED_FROZEN')
      expect(
        h.domain.repos.specs.listGoalsBySpec(specId).map((g) => g.goalStatus),
      ).toEqual(['awaiting_confirmation'])
      expect(
        h.domain.repos.transitions.listByEntity('goal', h.goalIds[0]!),
      ).toEqual(goalLedgerBefore)
    } finally {
      h.domain.db.close()
    }
  })
})
