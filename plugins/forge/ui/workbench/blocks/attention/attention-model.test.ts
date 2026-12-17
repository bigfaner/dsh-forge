// 已了结分类与灰点置底（function 档，ui-usage §5 判定口径）：缺陷已修复/已关闭、任务已非阻塞/非中断、流转已完成。
import { describe, expect, it } from 'vitest'
import {
  bugRowsOf,
  flowRowsOf,
  isResolvedBug,
  isResolvedFlow,
  isResolvedTask,
  orderResolvedLast,
  taskRowsOf,
  type AttentionBugItem,
  type AttentionFlowItem,
  type AttentionTaskItem,
} from './attention-model.js'

const TASKS: readonly AttentionTaskItem[] = [
  { slug: 'spec-a', localId: '3.1', title: '已完成任务', status: 'completed' },
  { slug: 'spec-b', localId: '3.2', title: '阻塞任务', status: 'blocked' },
  { slug: 'spec-c', localId: '3.3', title: '中断任务', status: 'interrupted' },
  {
    slug: 'spec-d',
    localId: '3.4',
    title: '实现中任务',
    status: 'in_progress',
  },
  { slug: 'spec-e', localId: '3.5', title: '被拒任务', status: 'rejected' },
]

const BUGS: readonly AttentionBugItem[] = [
  { bugId: 'b1', summary: '待修复缺陷', status: 'open' },
  { bugId: 'b2', summary: '已修复缺陷', status: 'fixed' },
  { bugId: 'b3', summary: '无法复现缺陷', status: 'unresolved' },
  { bugId: 'b4', summary: '已关闭缺陷', status: 'closed' },
]

const FLOWS: readonly AttentionFlowItem[] = [
  {
    key: 'rm-1',
    kind: 'roadmap',
    title: '待验收 Roadmap',
    status: 'awaiting_acceptance',
  },
  {
    key: 'spec-1',
    kind: 'spec',
    title: '待评审 Spec',
    status: 'awaiting_approval',
  },
  {
    key: 'rm-2#M2',
    kind: 'milestone',
    title: '已完成里程碑',
    status: 'completed',
    rmSlug: 'rm-2',
  },
]

describe('需关注已了结分类', () => {
  it('任务：仅 blocked / interrupted 未了结，其余七态均已了结', () => {
    expect(
      isResolvedTask({
        slug: 's',
        localId: '1',
        title: 't',
        status: 'blocked',
      }),
    ).toBe(false)
    expect(
      isResolvedTask({
        slug: 's',
        localId: '1',
        title: 't',
        status: 'interrupted',
      }),
    ).toBe(false)
    for (const status of [
      'pending',
      'in_progress',
      'completed',
      'suspended',
      'skipped',
      'rejected',
    ] as const) {
      expect(
        isResolvedTask({ slug: 's', localId: '1', title: 't', status }),
        `status=${status} 应判已了结`,
      ).toBe(true)
    }
  })

  it('缺陷：fixed / closed 已了结，open / unresolved 未了结', () => {
    expect(isResolvedBug({ bugId: 'b', summary: 's', status: 'fixed' })).toBe(
      true,
    )
    expect(isResolvedBug({ bugId: 'b', summary: 's', status: 'closed' })).toBe(
      true,
    )
    expect(isResolvedBug({ bugId: 'b', summary: 's', status: 'open' })).toBe(
      false,
    )
    expect(
      isResolvedBug({ bugId: 'b', summary: 's', status: 'unresolved' }),
    ).toBe(false)
  })

  it('流转：completed 已了结，待验收 / 待评审未了结', () => {
    expect(
      isResolvedFlow({
        key: 'k',
        kind: 'spec',
        title: 't',
        status: 'completed',
      }),
    ).toBe(true)
    expect(
      isResolvedFlow({
        key: 'k',
        kind: 'spec',
        title: 't',
        status: 'awaiting_acceptance',
      }),
    ).toBe(false)
    expect(
      isResolvedFlow({
        key: 'k',
        kind: 'spec',
        title: 't',
        status: 'awaiting_approval',
      }),
    ).toBe(false)
  })

  it('排序：未了结在前、已了结垫底，两段各自保原序', () => {
    const ordered = orderResolvedLast(TASKS, isResolvedTask).map(
      (t) => t.localId,
    )
    expect(ordered).toEqual(['3.2', '3.3', '3.1', '3.4', '3.5'])
  })

  it('任务行投影：阻塞红点、中断红点、已了结灰点置底；下钻指向 Spec 详情任务锚', () => {
    const rows = taskRowsOf(TASKS)
    expect(rows.map((row) => row.tone)).toEqual([
      'err',
      'err',
      'resolved',
      'resolved',
      'resolved',
    ])
    expect(rows[0]).toMatchObject({
      domain: 'tasks',
      key: 'spec-b#3.2',
      title: '任务 3.2 阻塞',
      trail: 'spec-b',
      drill: {
        kind: 'spec-location',
        slug: 'spec-b',
        anchor: 'task',
        anchorKey: '3.2',
      },
    })
  })

  it('缺陷行投影：标题 = 状态标签身份词、次行 = 摘要；open 红、unresolved 琥珀、已了结灰置底；下钻指向缺陷详情', () => {
    const rows = bugRowsOf(BUGS)
    expect(rows.map((row) => row.tone)).toEqual([
      'err',
      'warn',
      'resolved',
      'resolved',
    ])
    expect(rows[0]!.title).toBe('缺陷 b1 未关闭')
    expect(rows[0]!.trail).toBe('待修复缺陷')
    expect(rows[2]!.title).toBe('缺陷 b2 已修复')
    expect(
      bugRowsOf([
        { bugId: 'b9', summary: 's', status: 'open', recurrenceOf: 'b8' },
      ])[0]!.title,
    ).toBe('缺陷 b9 未关闭（复发）')
    expect(rows[2]).toMatchObject({
      drill: { kind: 'bug', bugId: 'b2' },
    })
  })

  it('流转行投影：待验收 / 待评审琥珀、已完成灰置底；Roadmap / 里程碑 / Spec 下钻各自成形态', () => {
    const rows = flowRowsOf(FLOWS)
    expect(rows.map((row) => row.tone)).toEqual(['warn', 'warn', 'resolved'])
    expect(rows[0].drill).toEqual({ kind: 'roadmap', rmSlug: 'rm-1' })
    expect(rows[1].drill).toEqual({
      kind: 'spec-location',
      slug: 'spec-1',
      anchor: 'ac',
    })
    expect(rows[2].drill).toEqual({
      kind: 'milestone',
      rmSlug: 'rm-2',
      key: 'rm-2#M2',
    })
    expect(rows[0]!.title).toBe('Roadmap 待验收 Roadmap 待验收')
    expect(rows[0]!.trail).toBe('awaiting_acceptance')
    expect(rows[1]!.title).toBe('Spec 待评审 Spec 待评审')
    expect(rows[1]!.trail).toBe('awaiting_approval')
  })
})
