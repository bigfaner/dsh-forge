// spec-stats 单测（plugin-spec-roadmaps 1.11，code-design §5 测试锚）——
//   · summarizeSpecs 纯函数计数/分布分支（零替身，直喂值对象）；
//   · specStats 诊断动词 diag 桩 payload 逐字段断言（onDiag 注入桩，替身位置 =
//     SpecVerbDeps.onDiag；投影缝缺席 = 全 AC no-task-data 降级）；
//   · SPEC_STATUSES 声明序锁定：discarded 排在 completed 之后（spec-discard-and-delete）。
import { describe, expect, it } from 'vitest'
import {
  specStats,
  summarizeSpecs,
} from '../../host/domain/specs/spec-stats.js'
import type {
  AcRow,
  GoalRow,
  GoalStatus,
  SpecRow,
  SpecStatus,
} from '../../host/db/row-types.js'
import { SPEC_STATUSES } from '../../host/db/row-types.js'
import type { SpecDomainDb } from '../../host/db/connection.js'
import type { GoalVerbDeps } from '../../host/domain/specs/goal-advance.js'
import type { GoalVerbDiagPayload } from '../support/index.js'

describe('SPEC_STATUSES 声明序（状态序单源锁定）', () => {
  it('discarded 在词表内且排在 completed 之后', () => {
    const completedIdx = SPEC_STATUSES.indexOf('completed')
    const discardedIdx = SPEC_STATUSES.indexOf('discarded')
    expect(completedIdx).toBeGreaterThanOrEqual(0)
    expect(discardedIdx).toBeGreaterThan(completedIdx)
  })
})

describe('summarizeSpecs（纯函数——计数/分布分支）', () => {
  it('空输入 = 全零分布（键集封闭：六 goal 态 + 四投影态）', () => {
    const out = summarizeSpecs({
      projectKey: 'p',
      specCount: 0,
      discardedCount: 0,
      goalRows: [],
      acCount: 0,
      projectionRows: [],
    })
    expect(out).toEqual({
      projectKey: 'p',
      specCount: 0,
      discardedCount: 0,
      goalCount: 0,
      acCount: 0,
      goalStatusCounts: {
        pending: 0,
        in_progress: 0,
        auto_reviewing: 0,
        awaiting_confirmation: 0,
        completed: 0,
      },
      projectionStateCounts: {
        met: 0,
        unmet: 0,
        unmatched: 0,
        'no-task-data': 0,
      },
    })
  })

  it('混合输入逐态累加（reduce 单层平铺）', () => {
    const goalRows: { goalStatus: GoalStatus }[] = [
      { goalStatus: 'pending' },
      { goalStatus: 'in_progress' },
      { goalStatus: 'in_progress' },
      { goalStatus: 'completed' },
    ]
    const out = summarizeSpecs({
      projectKey: 'demo',
      specCount: 2,
      discardedCount: 1,
      goalRows,
      acCount: 4,
      projectionRows: [
        { state: 'met' },
        { state: 'unmet' },
        { state: 'met' },
        { state: 'no-task-data' },
      ],
    })
    expect(out.specCount).toBe(2)
    expect(out.discardedCount).toBe(1)
    expect(out.goalCount).toBe(4)
    expect(out.acCount).toBe(4)
    expect(out.goalStatusCounts).toEqual({
      pending: 1,
      in_progress: 2,
      auto_reviewing: 0,
      awaiting_confirmation: 0,
      completed: 1,
    })
    expect(out.projectionStateCounts).toEqual({
      met: 2,
      unmet: 1,
      unmatched: 0,
      'no-task-data': 1,
    })
  })
})

describe('specStats（diag 桩 payload 逐字段断言）', () => {
  const BASE = '2026-01-01T00:00:00.000Z'
  const specRow = (id: string, specStatus: SpecStatus): SpecRow => ({
    id,
    slug: id,
    title: id,
    specStatus,
    tiers: [],
    projectKey: 'demo',
    createdAt: BASE,
    updatedAt: BASE,
  })
  const goalRow = (goalStatus: GoalStatus): GoalRow => ({
    id: 'g',
    specId: 's1',
    sortKey: 0,
    title: 'g',
    brief: null,
    goalStatus,
    createdAt: BASE,
    updatedAt: BASE,
  })
  const acRow = (): AcRow => ({
    id: 'a',
    goalId: 'g',
    sortKey: 0,
    criterion: '判据',
    createdAt: BASE,
    updatedAt: BASE,
  })
  const depsStub: GoalVerbDeps = {
    db: {} as SpecDomainDb['db'],
    repos: {
      specs: {
        list: (_projectKey: string, _statusFilter?: readonly SpecStatus[]) => [
          specRow('s1', 'in_progress'),
          specRow('s2', 'discarded'),
        ],
        listGoalsBySpec: (specId: string) =>
          specId === 's1'
            ? [goalRow('in_progress'), goalRow('pending')]
            : [goalRow('completed')],
        listAcsByGoal: (_goalId: string) => [acRow()],
      } as SpecDomainDb['repos']['specs'],
      transitions: {} as SpecDomainDb['repos']['transitions'],
      docs: {} as SpecDomainDb['repos']['docs'],
      roadmaps: {} as SpecDomainDb['repos']['roadmaps'],
      milestones: {} as SpecDomainDb['repos']['milestones'],
      reviews: {} as SpecDomainDb['repos']['reviews'],
    },
  }

  it('onDiag 桩逐字段：event/level/projectId/message 全口径字段', async () => {
    const diag: GoalVerbDiagPayload[] = []
    const out = await specStats(
      { ...depsStub, onDiag: (p) => diag.push(p) },
      { projectKey: 'demo' },
    )
    expect(diag).toHaveLength(1)
    const line = diag[0]!
    expect(line['event']).toBe('spec-milestone')
    expect(line['level']).toBe('info')
    expect(line['projectId']).toBe('demo')
    expect(line['message']).toContain('project=demo')
    expect(line['message']).toContain('specs=2')
    expect(line['message']).toContain('discarded=1')
    expect(line['message']).toContain('goals=3')
    expect(line['message']).toContain('acs=3')
    expect(line['message']).toContain(
      'goalStatus={pending:1, in_progress:1, auto_reviewing:0, awaiting_confirmation:0, completed:1}',
    )
    expect(line['message']).toContain(
      'projection={met:0, unmet:0, unmatched:0, no-task-data:3}',
    )
    // 双承载：返回值与 diag payload 同口径
    expect(out.projectKey).toBe('demo')
    expect(out.specCount).toBe(2)
    // 总数含 discarded（全量口径），discardedCount 单列废弃计数
    expect(out.discardedCount).toBe(1)
    expect(out.goalCount).toBe(3)
    expect(out.acCount).toBe(3)
  })

  it('投影缝缺席 = 全 AC no-task-data 降级（留痕不静默）', async () => {
    const out = await specStats(depsStub, { projectKey: 'demo' })
    expect(out.projectionStateCounts).toEqual({
      met: 0,
      unmet: 0,
      unmatched: 0,
      'no-task-data': 3,
    })
  })
})
