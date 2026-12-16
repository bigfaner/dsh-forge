// 判据对齐四条规则分支 pin（lib 单源——task-loop 与 spec 对齐读面共用）。
import { describe, expect, it } from 'vitest'
import {
  alignCriterionAgainstSet,
  alignSettledCriterion,
  hasProperPrefixPair,
  normalizeCriterion,
} from './ac-match-rules.js'

describe('normalizeCriterion（规则①——trim + 全半角折叠）', () => {
  it('去首尾空白 + 全角 ASCII 折半角 + U+3000 折半角空格', () => {
    expect(normalizeCriterion('  ＡＣ ｏｎｅ　')).toBe('AC one')
    expect(normalizeCriterion('ａｂｃ：１２３')).toBe('abc:123')
    expect(normalizeCriterion('\u3000判据\u3000')).toBe('判据')
  })

  it('不做内部空白合并/删除（折叠后再次 trim 而已）', () => {
    expect(normalizeCriterion('a  b')).toBe('a  b')
  })
})

describe('alignSettledCriterion（规则②③——空串不对齐、相等优先、前缀 ≥60%）', () => {
  it('归一化后空串不可对齐（null）', () => {
    expect(alignSettledCriterion('　', ['AC one'], 0)).toBeNull()
    expect(alignSettledCriterion('   ', [], 0)).toBeNull()
  })

  it('精确相等优先于前缀（前缀更长者不让位）', () => {
    expect(
      alignSettledCriterion('AC one', ['AC one is done', 'AC one'], 0),
    ).toBe(1)
  })

  it('前缀下限：短边 ≥ 长边 60% 含等于 → 对齐；不足 → null', () => {
    expect(alignSettledCriterion('abcd', ['abcdef'], 0)).toBe(0)
    expect(alignSettledCriterion('abc', ['abcdef'], 0)).toBeNull()
    expect(
      alignSettledCriterion('abcdefghij'.slice(0, 6), ['abcdefghij'], 0),
    ).toBe(0)
  })

  it('多候选取前缀最长者；并列取下标与结算项下标相同者', () => {
    expect(
      alignSettledCriterion('AC one tw', ['AC one two three', 'AC one two'], 0),
    ).toBe(1)
    expect(alignSettledCriterion('AC', ['ACx', 'ACy'], 1)).toBe(1)
    expect(alignSettledCriterion('AC', ['ACx', 'ACy'], 0)).toBe(0)
  })

  it('allowPrefix=false 只走相等对齐', () => {
    expect(
      alignSettledCriterion('AC one tw', ['AC one two'], 0, {
        allowPrefix: false,
      }),
    ).toBeNull()
  })
})

describe('hasProperPrefixPair / alignCriterionAgainstSet（规则④——互为真前缀禁用前缀对齐）', () => {
  it('判据集含真前缀对 → 禁用前缀对齐；相等仍可用', () => {
    const criteria = ['AC one', 'AC one two']
    expect(hasProperPrefixPair(criteria)).toBe(true)
    expect(alignCriterionAgainstSet('AC one tw', criteria, 0)).toBeNull()
    expect(alignCriterionAgainstSet('AC one two', criteria, 0)).toBe(1)
  })

  it('无真前缀对 → 前缀对齐照常启用', () => {
    expect(hasProperPrefixPair(['AC one', 'AC two'])).toBe(false)
    expect(alignCriterionAgainstSet('AC one tw', ['AC one two'], 0)).toBe(0)
  })

  it('禁用判定按集合整体（集合级，不跨集合联动）', () => {
    expect(hasProperPrefixPair(['判据一', '判据一附'])).toBe(true)
    expect(hasProperPrefixPair(['判据一', '判据二'])).toBe(false)
  })
})
