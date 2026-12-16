import { describe, expect, it } from 'vitest'
import {
  bugFilterActive,
  bugToneOf,
  errorTypeChipText,
  hasMoreChains,
  locatorWordOf,
  recurrenceBadgeText,
  recurrenceBadgeTone,
} from './bugs-model.js'

describe('缺陷块徽标与定位词', () => {
  it('复发徽标文案 N = 链上条数减一（host 出参 recurrenceCount）', () => {
    expect(recurrenceBadgeText(1)).toBe('复发 1 次')
    expect(recurrenceBadgeText(3)).toBe('复发 3 次')
  })

  it('徽标色阶：链上有未关闭条目 = 红，全链已关闭 = 中性', () => {
    expect(recurrenceBadgeTone(2)).toBe('err')
    expect(recurrenceBadgeTone(0)).toBe('mut')
  })

  it('子行定位词：链首「链根」，其后为「复发i」（i 从 1 起）', () => {
    expect(locatorWordOf(0)).toBe('链根')
    expect(locatorWordOf(1)).toBe('复发1')
    expect(locatorWordOf(2)).toBe('复发2')
  })

  it('状态点 tone 走缺陷四态枚举，未知值回退中性', () => {
    expect(bugToneOf('open')).toBe('blocked')
    expect(bugToneOf('fixed')).toBe('done')
    expect(bugToneOf('unresolved')).toBe('warn')
    expect(bugToneOf('closed')).toBe('neutral')
    expect(bugToneOf('unknown')).toBe('neutral')
  })
})

describe('缺陷块筛选与分页判据', () => {
  it('任一筛选生效即切「命中 / 总数 条」口径', () => {
    expect(
      bugFilterActive({ statuses: [], keyword: '', source: '', errorType: '' }),
    ).toBe(false)
    expect(
      bugFilterActive({
        statuses: ['open'],
        keyword: '',
        source: '',
        errorType: '',
      }),
    ).toBe(true)
    expect(
      bugFilterActive({
        statuses: [],
        keyword: ' 空格 ',
        source: '',
        errorType: '',
      }),
    ).toBe(true)
    expect(
      bugFilterActive({
        statuses: [],
        keyword: '   ',
        source: '',
        errorType: '',
      }),
    ).toBe(false)
    expect(
      bugFilterActive({
        statuses: [],
        keyword: '',
        source: 'task-1',
        errorType: '',
      }),
    ).toBe(true)
    expect(
      bugFilterActive({
        statuses: [],
        keyword: '',
        source: '',
        errorType: 'geometry-drift',
      }),
    ).toBe(true)
  })

  it('error_type 标签：空缺与空白不渲染', () => {
    expect(errorTypeChipText('geometry-drift')).toBe('geometry-drift')
    expect(errorTypeChipText('  围绕空格  ')).toBe('围绕空格')
    expect(errorTypeChipText(null)).toBeNull()
    expect(errorTypeChipText(undefined)).toBeNull()
    expect(errorTypeChipText('')).toBeNull()
    expect(errorTypeChipText('   ')).toBeNull()
  })

  it('展开更多可见判据：返回链数 < 命中总数且已有返回', () => {
    expect(hasMoreChains(10, 12)).toBe(true)
    expect(hasMoreChains(12, 12)).toBe(false)
    expect(hasMoreChains(0, 0)).toBe(false)
    expect(hasMoreChains(0, 5)).toBe(false)
  })
})
