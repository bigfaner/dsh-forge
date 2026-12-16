import { describe, expect, it } from 'vitest'
import {
  planAcWires,
  type AcWireGoalInput,
  type AcWireTaskInput,
} from './ac-wire-model.js'

function goalsOf(acs: readonly string[]): readonly AcWireGoalInput[] {
  return [
    {
      goalKey: 'g1',
      label: 'G1',
      name: '目标一',
      acs: acs.map((criterion, i) => ({ acKey: `a${i + 1}`, criterion })),
    },
  ]
}

function taskOf(criteria: readonly string[]): AcWireTaskInput {
  return { taskKey: 't1', criteria }
}

function carriedKeys(plan: ReturnType<typeof planAcWires>): readonly string[] {
  return plan.goals[0]!.acs.flatMap((ac) => ac.carrierTaskKeys)
}

describe('planAcWires（对齐四条规则分支——规则单源 lib ac-match-rules）', () => {
  it('规则① 精确相等对齐；全半角折叠与首尾空白归一化后相等同样对齐', () => {
    const plan = planAcWires(goalsOf(['AC one']), [taskOf(['ＡＣ　one '])])
    expect(carriedKeys(plan)).toEqual(['t1'])
    expect(plan.tasks[0]!.aligned).toBe(true)
    expect(plan.edges).toEqual([{ acKey: 'a1', taskKey: 't1' }])
  })

  it('规则② 精确相等优先于前缀（同任务判据既精确命中 A2 又是 A1 前缀 → 只连 A2）', () => {
    const plan = planAcWires(goalsOf(['AC one', 'AC one two']), [
      taskOf(['AC one two']),
    ])
    expect(plan.edges).toEqual([{ acKey: 'a2', taskKey: 't1' }])
  })

  it('规则② 前缀 ≥60% 对齐；短边不足长边 60% 不对齐', () => {
    const aligned = planAcWires(goalsOf(['AC one two three']), [
      taskOf(['AC one two']),
    ])
    expect(carriedKeys(aligned)).toEqual(['t1'])
    const tooShort = planAcWires(goalsOf(['AC one two three']), [
      taskOf(['AC on']),
    ])
    expect(carriedKeys(tooShort)).toEqual([])
    expect(tooShort.tasks[0]!.aligned).toBe(false)
  })

  it('规则③ 前缀取两边都可作前缀时的最长命中', () => {
    const plan = planAcWires(goalsOf(['AC one two', 'AC one two three four']), [
      taskOf(['AC one two three']),
    ])
    // 'AC one two three' 对 A2（21 字）是前缀（16/21 ≥60%，命中长 16），对 A1（10 字）也是前缀（命中长 10）——取前缀更长的 A2
    expect(plan.edges).toEqual([{ acKey: 'a2', taskKey: 't1' }])
  })

  it('规则④ 任务判据集存在互为真前缀 → 该任务禁用前缀对齐（精确相等仍对齐）', () => {
    const plan = planAcWires(goalsOf(['判定一附则文更长']), [
      taskOf(['判定一', '判定一附则文更长']),
    ])
    // '判定一'（3）对 AC（8 字）是前缀但被禁用；第二条精确相等仍连
    expect(plan.edges).toEqual([{ acKey: 'a1', taskKey: 't1' }])
  })

  it('规则④ 任务判据集无互为真前缀 → 前缀对齐照常启用', () => {
    const plan = planAcWires(goalsOf(['判定一附则文更长']), [
      taskOf(['判定一附则']),
    ])
    expect(carriedKeys(plan)).toEqual(['t1'])
  })

  it('归一化后为空的判据不可对齐（全角空格判据零连线，任务侧不可对齐）', () => {
    const plan = planAcWires(goalsOf(['AC one']), [taskOf(['　'])])
    expect(plan.edges).toEqual([])
    expect(plan.tasks[0]!.aligned).toBe(false)
  })

  it('多任务承载同一 AC → 该 AC 行承载清单按任务序去重累计（×N 承载）', () => {
    const plan = planAcWires(goalsOf(['AC one']), [
      { taskKey: 't2', criteria: ['AC one'] },
      { taskKey: 't1', criteria: ['AC one'] },
      { taskKey: 't3', criteria: ['AC two'] },
    ])
    expect(carriedKeys(plan)).toEqual(['t2', 't1'])
    expect(plan.edges).toHaveLength(2)
    expect(plan.tasks.map((t) => t.aligned)).toEqual([true, true, false])
  })

  it('跨 Goal 平铺对齐：连线回指所属 Goal 的 AC 行', () => {
    const plan = planAcWires(
      [
        {
          goalKey: 'g1',
          label: 'G1',
          name: '一',
          acs: [{ acKey: 'a1', criterion: 'AC one' }],
        },
        {
          goalKey: 'g2',
          label: 'G2',
          name: '二',
          acs: [{ acKey: 'a2', criterion: 'AC two' }],
        },
      ],
      [taskOf(['AC two'])],
    )
    expect(plan.edges).toEqual([{ acKey: 'a2', taskKey: 't1' }])
    expect(plan.goals[0]!.acs[0]!.carrierTaskKeys).toEqual([])
    expect(plan.goals[1]!.acs[0]!.carrierTaskKeys).toEqual(['t1'])
  })
})
