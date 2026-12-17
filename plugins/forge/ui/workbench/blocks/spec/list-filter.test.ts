import { describe, expect, it } from 'vitest'
import {
  LIST_ALL_VALUE,
  activeStatusesOf,
  listFilterActive,
  listKeywordHit,
  listStatusOptionsOf,
} from './list-filter.js'

describe('列表卡头筛选纯投影（list-filter）', () => {
  it('选项单源：全部 + 状态枚举（Roadmap 四态 / Spec 七态）', () => {
    expect(listStatusOptionsOf('roadmap')).toEqual([
      { value: LIST_ALL_VALUE, label: '全部' },
      { value: 'pending', label: '待开始' },
      { value: 'in_progress', label: '进行中' },
      { value: 'awaiting_acceptance', label: '待验收' },
      { value: 'completed', label: '已完成' },
    ])
    expect(listStatusOptionsOf('spec')).toHaveLength(8)
  })

  it('activeStatusesOf 剔除「全部」占位值', () => {
    expect(activeStatusesOf([LIST_ALL_VALUE, 'draft'])).toEqual(['draft'])
    expect(activeStatusesOf([])).toEqual([])
  })

  it('筛选生效判定：非「全部」状态或非空白关键词任一即生效', () => {
    expect(listFilterActive([], '')).toBe(false)
    expect(listFilterActive([LIST_ALL_VALUE], '  ')).toBe(false)
    expect(listFilterActive(['draft'], '')).toBe(true)
    expect(listFilterActive([], 'panorama')).toBe(true)
  })

  it('关键词命中：trim + 大小写折叠、多字段任一命中、空关键词全命中', () => {
    expect(listKeywordHit('', ['anything'])).toBe(true)
    expect(listKeywordHit('  ', ['anything'])).toBe(true)
    expect(listKeywordHit('PANO', ['forge-workbench-panorama'])).toBe(true)
    expect(listKeywordHit('概览', [null, '标题：M2 概览'])).toBe(true)
    expect(listKeywordHit('missing', ['a', 'b'])).toBe(false)
  })
})
