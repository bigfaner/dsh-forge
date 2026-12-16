import { describe, expect, it } from 'vitest'
import {
  mergeReviewTimeline,
  reviewBugsOf,
  truncateToSecond,
} from '../../host/domain/checkpoints/review.js'
import type { ReviewBugRow } from '@dsh-forge/lib-api/dto/forge'
import type { ReviewTimelineEntry } from '@dsh-forge/lib-api/dto/forge'

const created = (at: string, ...taskIds: string[]): ReviewTimelineEntry => ({
  kind: 'task-created',
  at,
  tasks: taskIds.map((taskId) => ({
    taskId,
    slug: 'alpha',
    localId: taskId,
    title: `任务 ${taskId}`,
  })),
})

const checkpoint = (
  at: string,
  mark = 'first-pass-complete',
): ReviewTimelineEntry => ({
  kind: 'checkpoint',
  at,
  mark,
  baseCommitHash: 'c',
  tasksTotal: 1,
  commitsTotal: 0,
  fixesTotal: 0,
  evidenceDebtsTotal: 0,
})

const settlement = (at: string, taskId: string): ReviewTimelineEntry => ({
  kind: 'settlement',
  at,
  taskId,
  slug: 'alpha',
  localId: taskId,
  title: `任务 ${taskId}`,
  result: 'success',
  summary: 'ok',
})

const bug = (at: string, bugId: string): ReviewTimelineEntry => ({
  kind: 'bug',
  at,
  bugId,
  summary: `缺陷 ${bugId}`,
  status: 'open',
})

describe('truncateToSecond（时间显示到秒）', () => {
  it('毫秒截断到秒（Z 形 ISO）', () => {
    expect(truncateToSecond('2026-01-02T03:04:05.678Z')).toBe(
      '2026-01-02T03:04:05Z',
    )
  })
  it('已到秒输入原样保留', () => {
    expect(truncateToSecond('2026-01-02T03:04:05Z')).toBe(
      '2026-01-02T03:04:05Z',
    )
  })
})

describe('mergeReviewTimeline（三源交错 + 同秒批量创建合并）', () => {
  it('三源交错按时间升序归并（检查点/任务事件/缺陷）', () => {
    const entries = [
      settlement('2026-01-01T00:00:03Z', '1'),
      bug('2026-01-01T00:00:02Z', 'b1'),
      checkpoint('2026-01-01T00:00:01Z'),
      created('2026-01-01T00:00:04Z', '1'),
    ]
    const merged = mergeReviewTimeline(entries)
    expect(merged.map((e) => e.at)).toEqual([
      '2026-01-01T00:00:01Z',
      '2026-01-01T00:00:02Z',
      '2026-01-01T00:00:03Z',
      '2026-01-01T00:00:04Z',
    ])
  })

  it('同秒批量创建合并为一条，涉及任务并列 taskId 去重（入参为已截断到秒的条目——端点径 buildEntries 截断）', () => {
    const entries = [
      created('2026-01-01T00:00:00Z', '1', '2'),
      created('2026-01-01T00:00:00Z', '2', '3'),
    ]
    const merged = mergeReviewTimeline(entries)
    expect(merged).toHaveLength(1)
    const entry = merged[0]
    if (entry === undefined) throw new Error('归并结果缺失')
    if (entry.kind !== 'task-created')
      throw new Error('归并条应为 task-created')
    expect(entry.tasks.map((t) => t.taskId)).toEqual(['1', '2', '3'])
  })

  it('不同秒创建不合并；同秒创建夹其它种类事件仍归并为一条', () => {
    const entries = [
      created('2026-01-01T00:00:00Z', '1'),
      bug('2026-01-01T00:00:00Z', 'b1'),
      created('2026-01-01T00:00:00Z', '2'),
      created('2026-01-01T00:00:01Z', '3'),
    ]
    const merged = mergeReviewTimeline(entries)
    const createdEntries = merged.filter((e) => e.kind === 'task-created')
    expect(createdEntries).toHaveLength(2)
    const first = createdEntries[0]
    if (first === undefined || first.kind !== 'task-created') {
      throw new Error('首个创建条缺失')
    }
    expect(first.tasks.map((t) => t.taskId)).toEqual(['1', '2'])
    expect(merged[0]?.kind).toBe('task-created')
    expect(merged[1]?.kind).toBe('bug')
    expect(merged[2]?.at).toBe('2026-01-01T00:00:01Z')
  })

  it('空输入出空序', () => {
    expect(mergeReviewTimeline([])).toEqual([])
  })
})

describe('reviewBugsOf（本次任务循环登记的缺陷归属过滤）', () => {
  const row = (bugId: string, sourceTaskId?: string): ReviewBugRow => ({
    bugId,
    summary: bugId,
    createdAt: '2026-01-01T00:00:00Z',
    bugStatus: 'open',
    ...(sourceTaskId !== undefined ? { sourceTaskId } : {}),
  })

  it('source_task_id 命中容器任务集入选；缺席或指向容器外排除', () => {
    const bugs = [
      row('b1', 't-1'),
      row('b2', 't-other'),
      row('b3'),
      row('b4', 't-1'),
    ]
    const picked = reviewBugsOf(bugs, new Set(['t-1', 't-2']))
    expect(picked.map((b) => b.bugId)).toEqual(['b1', 'b4'])
  })

  it('空任务集 → 全排除', () => {
    expect(reviewBugsOf([row('b1', 't-1')], new Set())).toEqual([])
  })
})
