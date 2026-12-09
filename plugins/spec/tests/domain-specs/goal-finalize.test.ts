// goal-finalize 测试（plugin-spec-roadmaps 1.5，code-design §4 模块Ⓓ）——
// 合法边表逐格（合法边 + 非法枚举）/ note 必填 / human-only actor 守卫 / 单事务两写。
import { describe, expect, it } from 'vitest'
import { openSpecDb, type SpecDomainDb } from '../../host/db/connection.js'
import { SpecRepo } from '../../host/db/repositories/spec-repo.js'
import type { SpecRow } from '../../host/db/row-types.js'
import { createForgeSpecsService } from '../../host/domain/specs/service.js'
import { projectKeyOf as deriveProjectKey } from '@dsh-forge/lib-path'
import {
  advanceGoalsIfDue,
  type GoalVerbDeps,
} from '../../host/domain/specs/goal-advance.js'
import {
  assertHumanActor,
  finalizeGoal,
} from '../../host/domain/specs/goal-finalize.js'
import { reviewGoal } from '../../host/domain/specs/goal-review.js'
import type { AcSettlementsFace } from '../../host/tools/projection.js'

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

async function harness(): Promise<{
  domain: SpecDomainDb
  deps: GoalVerbDeps
  goalId: string
}> {
  const domain = openSpecDb('.', { file: ':memory:' })
  createForgeSpecsService({
    db: domain.db,
    repos: domain.repos,
    writeSpecDoc: () => {},
  }).createSpec({
    cwd: CWD,
    slug: 'demo-spec',
    title: '演示规格',
    goals: [{ title: '目标一', acs: ['判据 A'] }],
    docRelPath: '.forge/specs/demo-spec/spec.md',
  })
  const metFace: AcSettlementsFace = {
    async matchAcSettlements(_pk, criteria) {
      return {
        matches: criteria.map((criterion) => ({ criterion, met: true })),
        unmatched: [],
      }
    },
  }
  const deps: GoalVerbDeps = {
    db: domain.db,
    repos: domain.repos,
    now: () => new Date(Date.now() + ++clock).toISOString(),
    acSettlementsOf: () => metFace,
  }
  // spec 状态门（bug 41632974）：开工只在 spec in_progress 放行——以 repo 现值写径直接置态
  domain.repos.specs.updateStatus(
    domain.repos.specs.getBySlug(PK, 'demo-spec')!.id,
    'in_progress',
    '2026-01-01T00:00:00.000Z',
  )
  await advanceGoalsIfDue(deps, { projectKey: PK, specSlug: 'demo-spec' }) // start
  await advanceGoalsIfDue(deps, { projectKey: PK, specSlug: 'demo-spec' }) // advance → auto_reviewing
  const specId = domain.repos.specs.getBySlug(PK, 'demo-spec')!.id
  const goalId = domain.repos.specs.listGoalsBySpec(specId)[0]!.id
  return { domain, deps, goalId }
}

/** 推进到 awaiting_confirmation（复核 passed——Ⓓ 前置档态）。 */
function toAwaiting(h: { deps: GoalVerbDeps; goalId: string }): void {
  reviewGoal(h.deps, {
    projectKey: PK,
    specSlug: 'demo-spec',
    goalId: h.goalId,
    verdict: 'passed',
    content: '逐条对照通过',
    actor: 'plugin-tool',
  })
}

describe('finalizeGoal（human-only 终审）', () => {
  it('completed：awaiting_confirmation → completed（两写 + 台账 actor 审计锚）', async () => {
    const h = await harness()
    try {
      toAwaiting(h)
      const done = finalizeGoal(h.deps, {
        projectKey: PK,
        specSlug: 'demo-spec',
        goalId: h.goalId,
        decision: 'completed',
        actor: 'ui',
      })
      expect([done.from, done.to, done.actor]).toEqual([
        'awaiting_confirmation',
        'completed',
        'ui',
      ])
      const ledger = h.domain.repos.transitions.listByEntity('goal', h.goalId)
      const last = ledger[ledger.length - 1]!
      expect([last.fromStatus, last.toStatus, last.actor]).toEqual([
        'awaiting_confirmation',
        'completed',
        'ui',
      ])
    } finally {
      h.domain.db.close()
    }
  })

  it('rejected：awaiting_confirmation → in_progress（note 必填 + 台账留痕）', async () => {
    const h = await harness()
    try {
      toAwaiting(h)
      const rejected = finalizeGoal(h.deps, {
        projectKey: PK,
        specSlug: 'demo-spec',
        goalId: h.goalId,
        decision: 'rejected',
        note: 'AC2 未落实',
        actor: 'plugin-tool',
      })
      expect([rejected.from, rejected.to]).toEqual([
        'awaiting_confirmation',
        'in_progress',
      ])
      expect(rejected.note).toBe('AC2 未落实')
      const ledger = h.domain.repos.transitions.listByEntity('goal', h.goalId)
      expect(ledger[ledger.length - 1]!.note).toBe('AC2 未落实')
    } finally {
      h.domain.db.close()
    }
  })

  it('驳回缺 note → ERR_SPEC_GOAL_REJECT_NOTE_REQUIRED', async () => {
    const h = await harness()
    try {
      toAwaiting(h)
      expect(
        codeOf(() =>
          finalizeGoal(h.deps, {
            projectKey: PK,
            specSlug: 'demo-spec',
            goalId: h.goalId,
            decision: 'rejected',
            actor: 'ui',
          }),
        ),
      ).toBe('ERR_SPEC_GOAL_REJECT_NOTE_REQUIRED')
    } finally {
      h.domain.db.close()
    }
  })

  it('跳级/非法边拒（ERR_SPEC_GOAL_ILLEGAL_TRANSITION 携 from/to）', async () => {
    const h = await harness()
    try {
      // auto_reviewing → completed 跳级（跳过 awaiting_confirmation 人审档）
      expect(
        codeOf(() =>
          finalizeGoal(h.deps, {
            projectKey: PK,
            specSlug: 'demo-spec',
            goalId: h.goalId,
            decision: 'completed',
            actor: 'ui',
          }),
        ),
      ).toBe('ERR_SPEC_GOAL_ILLEGAL_TRANSITION')
    } finally {
      h.domain.db.close()
    }
    const domain2 = openSpecDb('.', { file: ':memory:' })
    try {
      createForgeSpecsService({
        db: domain2.db,
        repos: domain2.repos,
        writeSpecDoc: () => {},
      }).createSpec({
        cwd: CWD,
        slug: 's2',
        title: '二',
        goals: [{ title: 'g', acs: ['c'] }],
        docRelPath: '.forge/specs/s2/spec.md',
      })
      const deps2: GoalVerbDeps = { db: domain2.db, repos: domain2.repos }
      const gid = domain2.repos.specs.listGoalsBySpec(
        domain2.repos.specs.getBySlug(PK, 's2')!.id,
      )[0]!.id
      // pending → completed 跳级
      expect(
        codeOf(() =>
          finalizeGoal(deps2, {
            projectKey: PK,
            specSlug: 's2',
            goalId: gid,
            decision: 'completed',
            actor: 'ui',
          }),
        ),
      ).toBe('ERR_SPEC_GOAL_ILLEGAL_TRANSITION')
    } finally {
      domain2.db.close()
    }
  })

  it('actor 非法通道拒（human-only 守卫单点 assertHumanActor）', () => {
    expect(codeOf(() => assertHumanActor('agent' as never))).toBe(
      'ERR_SPEC_ACTOR_INVALID',
    )
  })

  it('goal 不存在 / 不属该 spec → ERR_SPEC_GOAL_NOT_FOUND', async () => {
    const h = await harness()
    try {
      expect(
        codeOf(() =>
          finalizeGoal(h.deps, {
            projectKey: PK,
            specSlug: 'demo-spec',
            goalId: 'ghost',
            decision: 'completed',
            actor: 'ui',
          }),
        ),
      ).toBe('ERR_SPEC_GOAL_NOT_FOUND')
    } finally {
      h.domain.db.close()
    }
  })

  it('spec discarded → ERR_SPEC_ARCHIVED_FROZEN（INV-6 冻结零写）', async () => {
    const h = await harness()
    try {
      toAwaiting(h)
      // v3 迁移落库前 DDL CHECK 拒收 discarded 行（同 update-transition.test.ts 先例）——
      // 测试侧组合根注入覆写 getBySlug 的冻结 repo，spec 行现值 discarded 触达冻结门
      // （门在 locateGoal 与事务之前，替身仅须承担 getBySlug，db 为真实 :memory: 连接）。
      const realSpecs = h.domain.repos.specs
      class DiscardedSpecsRepo extends SpecRepo {
        override getBySlug(
          projectKey: string,
          slug: string,
        ): SpecRow | undefined {
          const row = realSpecs.getBySlug(projectKey, slug)
          return row === undefined
            ? undefined
            : { ...row, specStatus: 'discarded' }
        }
      }
      const frozenDeps: GoalVerbDeps = {
        ...h.deps,
        repos: {
          ...h.domain.repos,
          specs: new DiscardedSpecsRepo(h.domain.db, h.domain.tables),
        },
      }
      expect(
        codeOf(() =>
          finalizeGoal(frozenDeps, {
            projectKey: PK,
            specSlug: 'demo-spec',
            goalId: h.goalId,
            decision: 'completed',
            actor: 'ui',
          }),
        ),
      ).toBe('ERR_SPEC_ARCHIVED_FROZEN')
      // 零写：goal 未被推进、spec 现值不变、台账无新行
      expect(
        (
          h.domain.db
            .prepare(`SELECT goal_status FROM spec_goals WHERE id = ?`)
            .get(h.goalId) as { goal_status: string }
        ).goal_status,
      ).toBe('awaiting_confirmation')
      const ledger = h.domain.repos.transitions.listByEntity('goal', h.goalId)
      expect(ledger[ledger.length - 1]!.toStatus).toBe('awaiting_confirmation')
    } finally {
      h.domain.db.close()
    }
  })
})

// 存量自愈（bug ec682458——approved 段一漏接的存量卡死收口）：spec 现值 approved ∧
// Goals 全 completed 时，最后一个 finalizeGoal completed 同事务先补写机械段一
//（approved → in_progress，actor=plugin-tool）再链入机械段二（→ awaiting_acceptance），
// 台账两行有序留痕，每步均为状态机合法边、不跳边。
describe('finalizeGoal 存量自愈（spec approved ∧ Goals 全 completed）', () => {
  async function approvedHarness(): Promise<{
    domain: SpecDomainDb
    deps: GoalVerbDeps
    goalIds: string[]
  }> {
    const domain = openSpecDb('.', { file: ':memory:' })
    createForgeSpecsService({
      db: domain.db,
      repos: domain.repos,
      writeSpecDoc: () => {},
    }).createSpec({
      cwd: CWD,
      slug: 'stuck-spec',
      title: '卡死规格',
      goals: [
        { title: '目标一', acs: ['判据 A'] },
        { title: '目标二', acs: ['判据 B'] },
      ],
      docRelPath: '.forge/specs/stuck-spec/spec.md',
    })
    const metFace: AcSettlementsFace = {
      async matchAcSettlements(_pk, criteria) {
        return {
          matches: criteria.map((criterion) => ({ criterion, met: true })),
          unmatched: [],
        }
      },
    }
    const deps: GoalVerbDeps = {
      db: domain.db,
      repos: domain.repos,
      now: () => new Date(Date.now() + ++clock).toISOString(),
      acSettlementsOf: () => metFace,
    }
    // 存量不一致形态：spec 停在 approved，Goals 却已复核到 awaiting_confirmation（历史数据——
    // 本缺陷即其成因之一，bug 41632974）。推进动词现有 spec 状态门不再产出该形态，故以 repo
    // 现值写径直接置态，专测 finalize 尾部的存量自愈收口。
    const svc = createForgeSpecsService({
      db: domain.db,
      repos: domain.repos,
      writeSpecDoc: () => {},
    })
    svc.transitionSpec({
      cwd: CWD,
      slug: 'stuck-spec',
      to: 'awaiting_approval',
      actor: 'plugin-tool',
    })
    svc.transitionSpec({
      cwd: CWD,
      slug: 'stuck-spec',
      to: 'approved',
      actor: 'plugin-tool',
    })
    const specId = domain.repos.specs.getBySlug(PK, 'stuck-spec')!.id
    const goalIds = domain.repos.specs.listGoalsBySpec(specId).map((g) => g.id)
    const ts = new Date(Date.now() + ++clock).toISOString()
    for (const goalId of goalIds) {
      domain.repos.specs.updateGoalStatus(goalId, 'awaiting_confirmation', ts)
    }
    return { domain, deps, goalIds }
  }

  it('最后一个 completed：spec 两步收口 approved→in_progress→awaiting_acceptance（台账两行有序）', async () => {
    const h = await approvedHarness()
    try {
      expect(h.domain.repos.specs.getBySlug(PK, 'stuck-spec')!.specStatus).toBe(
        'approved',
      )
      finalizeGoal(h.deps, {
        projectKey: PK,
        specSlug: 'stuck-spec',
        goalId: h.goalIds[0]!,
        decision: 'completed',
        actor: 'ui',
      })
      // 首个 completed：Goals 未全 completed，spec 仍 approved（不提前误写）
      expect(h.domain.repos.specs.getBySlug(PK, 'stuck-spec')!.specStatus).toBe(
        'approved',
      )
      finalizeGoal(h.deps, {
        projectKey: PK,
        specSlug: 'stuck-spec',
        goalId: h.goalIds[1]!,
        decision: 'completed',
        actor: 'ui',
      })
      expect(h.domain.repos.specs.getBySlug(PK, 'stuck-spec')!.specStatus).toBe(
        'awaiting_acceptance',
      )
      const rows = h.domain.repos.transitions
        .listBySpec(h.domain.repos.specs.getBySlug(PK, 'stuck-spec')!.id)
        .map((t) => [t.fromStatus, t.toStatus, t.actor])
      expect(rows).toContainEqual(['approved', 'in_progress', 'plugin-tool'])
      expect(rows).toContainEqual(['in_progress', 'awaiting_acceptance', 'ui'])
      // 有序：补写的段一行先于段二行
      const iStart = rows.findIndex(
        (r) => r[0] === 'approved' && r[1] === 'in_progress',
      )
      const iChain = rows.findIndex(
        (r) => r[0] === 'in_progress' && r[1] === 'awaiting_acceptance',
      )
      expect(iStart).toBeGreaterThanOrEqual(0)
      expect(iChain).toBeGreaterThan(iStart)
    } finally {
      h.domain.db.close()
    }
  })
})
