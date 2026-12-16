// milestone-ac-alignment 分支矩阵单测（D4/D7 读面出参单源）。
import { describe, expect, it } from 'vitest'
import { alignMilestoneAcs } from '../../host/domain/specs/milestone-ac-alignment.js'
import type { AlignmentTargetSpec } from '../../host/domain/specs/milestone-ac-alignment.js'

function spec(
  slug: string,
  goals: { title: string; acs: string[] }[],
): AlignmentTargetSpec {
  return {
    slug,
    goals: goals.map((g) => ({
      title: g.title,
      acs: g.acs.map((criterion) => ({ criterion })),
    })),
  }
}

describe('alignMilestoneAcs（D4 判据对齐读面）', () => {
  it('精确相等命中：covered 携 specSlug + goalTitle', () => {
    const entries = alignMilestoneAcs(
      [{ criterion: 'AC one' }],
      [spec('alpha', [{ title: 'G1', acs: ['AC one'] }])],
    )
    expect(entries).toEqual([
      {
        criterion: 'AC one',
        status: 'covered',
        specSlug: 'alpha',
        goalTitle: 'G1',
      },
    ])
  })

  it('前缀对齐命中（≥60%）：covered', () => {
    const entries = alignMilestoneAcs(
      [{ criterion: 'AC one is do' }],
      [spec('alpha', [{ title: 'G1', acs: ['AC one is done'] }])],
    )
    expect(entries[0]!.status).toBe('covered')
    expect(entries[0]!.specSlug).toBe('alpha')
  })

  it('前缀不足 60% → uncovered', () => {
    const entries = alignMilestoneAcs(
      [{ criterion: 'AC one' }],
      [spec('alpha', [{ title: 'G1', acs: ['AC one is done'] }])],
    )
    expect(entries).toEqual([{ criterion: 'AC one', status: 'uncovered' }])
  })

  it('全角/空白归一化后相等 → covered（规则①）', () => {
    const entries = alignMilestoneAcs(
      [{ criterion: '　ＡＣ ｏｎｅ　' }],
      [spec('alpha', [{ title: 'G1', acs: ['AC one'] }])],
    )
    expect(entries[0]!.status).toBe('covered')
  })

  it('空判据（归一化后空串）不对齐 → uncovered（规则②）', () => {
    const entries = alignMilestoneAcs(
      [{ criterion: '　' }],
      [spec('alpha', [{ title: 'G1', acs: ['AC one'] }])],
    )
    expect(entries).toEqual([{ criterion: '　', status: 'uncovered' }])
  })

  it('互为真前缀的 Goal AC 集禁用前缀对齐，相等仍可用（规则④）', () => {
    const entries = alignMilestoneAcs(
      [{ criterion: 'AC one tw' }],
      [spec('alpha', [{ title: 'G1', acs: ['AC one', 'AC one two'] }])],
    )
    expect(entries).toEqual([{ criterion: 'AC one tw', status: 'uncovered' }])
    const exact = alignMilestoneAcs(
      [{ criterion: 'AC one two' }],
      [spec('alpha', [{ title: 'G1', acs: ['AC one', 'AC one two'] }])],
    )
    expect(exact[0]!.status).toBe('covered')
    // 前缀禁用按单个 Spec 的 Goal AC 集判定——另一 Spec 集无前缀对则照常启用
    const other = alignMilestoneAcs(
      [{ criterion: 'AC one tw' }],
      [spec('beta', [{ title: 'G1', acs: ['AC one two'] }])],
    )
    expect(other[0]!.status).toBe('covered')
  })

  it('所挂 Spec 全无 Goal AC → 逐条 no-goal-acs', () => {
    const entries = alignMilestoneAcs(
      [{ criterion: 'AC one' }, { criterion: 'AC two' }],
      [spec('alpha', [{ title: 'G1', acs: [] }]), spec('beta', [])],
    )
    expect(entries).toEqual([
      { criterion: 'AC one', status: 'no-goal-acs' },
      { criterion: 'AC two', status: 'no-goal-acs' },
    ])
  })

  it('未挂任何 Spec → no-goal-acs（无可对齐目标）', () => {
    const entries = alignMilestoneAcs([{ criterion: 'AC one' }], [])
    expect(entries).toEqual([{ criterion: 'AC one', status: 'no-goal-acs' }])
  })

  it('多 Spec 命中取首见（Spec 序即输入序）；后位 Spec 承接未命中项', () => {
    const entries = alignMilestoneAcs(
      [{ criterion: 'AC one' }, { criterion: 'AC b1' }],
      [
        spec('alpha', [{ title: 'G1', acs: ['AC one'] }]),
        spec('beta', [{ title: 'B1', acs: ['AC b1'] }]),
      ],
    )
    expect(entries).toEqual([
      {
        criterion: 'AC one',
        status: 'covered',
        specSlug: 'alpha',
        goalTitle: 'G1',
      },
      {
        criterion: 'AC b1',
        status: 'covered',
        specSlug: 'beta',
        goalTitle: 'B1',
      },
    ])
  })

  it('无里程碑 AC → 空出参', () => {
    expect(
      alignMilestoneAcs(
        [],
        [spec('alpha', [{ title: 'G1', acs: ['AC one'] }])],
      ),
    ).toEqual([])
  })
})
