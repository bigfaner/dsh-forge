// milestone-ac-alignment 分支矩阵单测（D4/D7 读面出参单源）。
import { describe, expect, it } from 'vitest'
import {
  alignMilestoneAcs,
  hydrateMilestoneAcAddresses,
} from '../../host/domain/specs/milestone-ac-alignment.js'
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

describe('hydrateMilestoneAcAddresses（真实数据承载指向补全）', () => {
  const RM_ACS = [
    {
      id: 'f110ece2-7fa2-4f3d-a87b-808af8f444f6',
      criterion:
        '工作台「Forge」在没有任何会话、没有任何工作区时即可打开并使用。',
    },
    {
      id: 'fe5f9983-5b03-4508-b3bc-5c8618fd1b57',
      criterion:
        '窗口不小于 1440 宽且侧栏展开时，Roadmap 全景与需关注同屏可见。',
    },
    {
      id: 'c22b6c75-2ee2-4a4c-bb20-21d44e849ac3',
      criterion:
        '工作台跟随项目列表当前绑定的项目，项目概览展示 Roadmap 与里程碑的简介状态和 AC、Spec 列表、需关注与缺陷列表。',
    },
  ]

  it('无 address 条目按判据文本（归一化）补 address 指向 roadmap AC id', () => {
    const hydrated = hydrateMilestoneAcAddresses(
      [
        {
          id: '09f0c9fa-bfa0-4f4c-888a-65c950ed593d',
          criterion:
            '窗口不小于 1440 宽且侧栏展开时，Roadmap 全景与需关注同屏可见。',
        },
      ],
      RM_ACS,
    )
    expect(hydrated[0]!.address).toBe(RM_ACS[1]!.id)
    expect(hydrated[0]!.criterion).toBe(
      '窗口不小于 1440 宽且侧栏展开时，Roadmap 全景与需关注同屏可见。',
    )
  })

  it('显式 address 原样保留；无命中条目不动', () => {
    const hydrated = hydrateMilestoneAcAddresses(
      [
        {
          id: 'cd53e464-7b1f-4086-b38d-b113f40750d8',
          criterion:
            '工作台「Forge」可向 Desktop 注册并打开，骨架层与布局样式层可独立替换。',
          address: RM_ACS[0]!.id,
        },
        {
          id: '85ca7e25-cc53-41b9-a5eb-7dd81b907067',
          criterion: '在选中的 worktree 上新建会话，会话一出生就归属该树。',
        },
      ],
      RM_ACS,
    )
    expect(hydrated[0]!.address).toBe(RM_ACS[0]!.id)
    expect(hydrated[1]!.address).toBeUndefined()
  })
})
