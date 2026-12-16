import { describe, expect, it } from 'vitest'
import {
  activeOrderOf,
  sortedMilestonesOf,
  sortedRoadmapsOf,
  specDotStateOf,
  type RoadmapListItem,
} from './roadmap-model.js'

function roadmap(
  slug: string,
  status: RoadmapListItem['status'],
): RoadmapListItem {
  return { slug, status, brief: null, acCount: 0, milestones: [] }
}

describe('activeOrderOf', () => {
  it('活跃优先终态垫底：in_progress → awaiting_acceptance → pending → completed（原型 RM_ORD 同序）', () => {
    expect(activeOrderOf('in_progress')).toBe(0)
    expect(activeOrderOf('awaiting_acceptance')).toBe(1)
    expect(activeOrderOf('pending')).toBe(2)
    expect(activeOrderOf('completed')).toBe(3)
  })
})

describe('sortedRoadmapsOf', () => {
  it('按活跃序重排，同秩保持原序（稳定排序）', () => {
    const rows = sortedRoadmapsOf([
      roadmap('a', 'completed'),
      roadmap('b', 'in_progress'),
      roadmap('c', 'pending'),
      roadmap('d', 'in_progress'),
      roadmap('e', 'awaiting_acceptance'),
    ])
    expect(rows.map((row) => row.slug)).toEqual(['b', 'd', 'e', 'c', 'a'])
  })

  it('空集回空集', () => {
    expect(sortedRoadmapsOf([])).toEqual([])
  })
})

describe('sortedMilestonesOf', () => {
  it('里程碑同活跃序，seq 不参与排序（原型 MS_ORD）', () => {
    const rows = sortedMilestonesOf([
      { milestoneId: 'm1', seq: 1, title: '一', status: 'completed' },
      { milestoneId: 'm2', seq: 2, title: '二', status: 'in_progress' },
      { milestoneId: 'm3', seq: 3, title: '三', status: 'pending' },
    ])
    expect(rows.map((row) => row.milestoneId)).toEqual(['m2', 'm3', 'm1'])
  })
})

describe('specDotStateOf', () => {
  it('completed 绿 / in_progress accent / 其余灰（原型 sdot 三色）', () => {
    expect(specDotStateOf('completed')).toBe('done')
    expect(specDotStateOf('in_progress')).toBe('ongoing')
    expect(specDotStateOf('draft')).toBe('idle')
    expect(specDotStateOf('awaiting_approval')).toBe('idle')
    expect(specDotStateOf('discarded')).toBe('idle')
  })
})
