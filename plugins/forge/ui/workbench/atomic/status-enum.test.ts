import { describe, expect, it } from 'vitest'
import {
  BUG_STATUSES,
  ROADMAP_STATUSES,
  SPEC_STATUSES,
  forgeStatusTone,
  statusLabelOf,
  statusesOf,
} from './status-enum.js'

describe('forge 状态枚举单源', () => {
  it('Roadmap 四态与 forge 状态机逐一对应', () => {
    expect(ROADMAP_STATUSES.map((s) => s.value)).toEqual([
      'pending',
      'in_progress',
      'awaiting_acceptance',
      'completed',
    ])
    expect(ROADMAP_STATUSES.map((s) => s.label)).toEqual([
      '待开始',
      '进行中',
      '待验收',
      '已完成',
    ])
  })

  it('Spec 七态与 forge 状态机逐一对应', () => {
    expect(SPEC_STATUSES.map((s) => s.value)).toEqual([
      'draft',
      'awaiting_approval',
      'approved',
      'in_progress',
      'awaiting_acceptance',
      'completed',
      'discarded',
    ])
    expect(SPEC_STATUSES.map((s) => s.label)).toEqual([
      '草稿',
      '待评审',
      '已批准',
      '实现中',
      '待验收',
      '已完成',
      '已废弃',
    ])
  })

  it('缺陷四态与缺陷台账状态逐一对应', () => {
    expect(BUG_STATUSES.map((s) => s.value)).toEqual([
      'open',
      'fixed',
      'unresolved',
      'closed',
    ])
    expect(BUG_STATUSES.map((s) => s.label)).toEqual([
      '待修复',
      '已修复',
      '无法复现',
      '已关闭',
    ])
  })

  it('statusesOf 按域取枚举', () => {
    expect(statusesOf('roadmap')).toBe(ROADMAP_STATUSES)
    expect(statusesOf('spec')).toBe(SPEC_STATUSES)
    expect(statusesOf('bug')).toBe(BUG_STATUSES)
  })

  it('statusLabelOf：在册值取中文，表外值原样回传', () => {
    expect(statusLabelOf('spec', 'awaiting_approval')).toBe('待评审')
    expect(statusLabelOf('bug', 'open')).toBe('待修复')
    expect(statusLabelOf('spec', 'unknown-value')).toBe('unknown-value')
  })

  it('forgeStatusTone：进行中蓝档、待评审/待验收琥珀档、完成绿档、待修复红档', () => {
    expect(forgeStatusTone('roadmap', 'in_progress')).toBe('info')
    expect(forgeStatusTone('spec', 'awaiting_approval')).toBe('warning')
    expect(forgeStatusTone('spec', 'awaiting_acceptance')).toBe('warning')
    expect(forgeStatusTone('roadmap', 'completed')).toBe('success')
    expect(forgeStatusTone('bug', 'open')).toBe('danger')
    expect(forgeStatusTone('spec', 'unknown-value')).toBe('outline')
  })
})
