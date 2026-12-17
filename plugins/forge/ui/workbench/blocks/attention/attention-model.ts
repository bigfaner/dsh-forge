// 需关注块纯投影：三域条目模型、已了结分类（缺陷已修复/已关闭、任务已非阻塞/非中断、流转已完成）与灰点置底排序。
import type { TaskStatus } from '@dsh-forge/lib-api/labels'
import type { BugStatusValue } from '../../atomic/status-enum.js'

export type AttentionDomain = 'tasks' | 'bugs' | 'flows'

export interface AttentionTaskItem {
  readonly slug: string
  readonly localId: string
  readonly title: string
  readonly status: TaskStatus
  readonly blockedReason?: string
}

export interface AttentionBugItem {
  readonly bugId: string
  readonly summary: string
  readonly status: BugStatusValue
  readonly errorType?: string
  readonly recurrenceOf?: string
}

export type AttentionFlowStatus =
  | 'awaiting_acceptance'
  | 'awaiting_approval'
  | 'completed'

export interface AttentionFlowItem {
  readonly key: string
  readonly kind: 'roadmap' | 'milestone' | 'spec'
  readonly title: string
  readonly status: AttentionFlowStatus
  readonly rmSlug?: string
}

export function isResolvedTask(item: AttentionTaskItem): boolean {
  return item.status !== 'blocked' && item.status !== 'interrupted'
}

export function isResolvedBug(item: AttentionBugItem): boolean {
  return item.status === 'fixed' || item.status === 'closed'
}

export function isResolvedFlow(item: AttentionFlowItem): boolean {
  return item.status === 'completed'
}

export function orderResolvedLast<T>(
  items: readonly T[],
  isResolved: (item: T) => boolean,
): readonly T[] {
  const active: T[] = []
  const resolved: T[] = []
  for (const item of items) {
    ;(isResolved(item) ? resolved : active).push(item)
  }
  return [...active, ...resolved]
}

export type AttentionDrill =
  | { readonly kind: 'bug'; readonly bugId: string }
  | {
      readonly kind: 'spec-location'
      readonly slug: string
      readonly anchor: 'task' | 'ac'
      readonly anchorKey?: string
    }
  | { readonly kind: 'roadmap'; readonly rmSlug: string }
  | {
      readonly kind: 'milestone'
      readonly rmSlug: string
      readonly key: string
    }

export type AttentionTone = 'err' | 'warn' | 'resolved'

export interface AttentionRow {
  readonly domain: AttentionDomain
  readonly key: string
  readonly title: string
  readonly trail: string
  readonly tone: AttentionTone
  readonly drill: AttentionDrill
}

export function taskRowsOf(
  items: readonly AttentionTaskItem[],
): readonly AttentionRow[] {
  return orderResolvedLast(items, isResolvedTask).map((item) => ({
    domain: 'tasks',
    key: `${item.slug}#${item.localId}`,
    title: `任务 ${item.localId} ${
      item.status === 'blocked'
        ? '阻塞'
        : item.status === 'interrupted'
          ? '中断'
          : '已了结'
    }`,
    trail: item.blockedReason ?? item.slug,
    tone: isResolvedTask(item) ? 'resolved' : 'err',
    drill: {
      kind: 'spec-location',
      slug: item.slug,
      anchor: 'task',
      anchorKey: item.localId,
    },
  }))
}

export function bugRowsOf(
  items: readonly AttentionBugItem[],
): readonly AttentionRow[] {
  return orderResolvedLast(items, isResolvedBug).map((item) => {
    const unclosed = !isResolvedBug(item)
    const state =
      item.status === 'fixed'
        ? '已修复'
        : item.status === 'closed'
          ? '已关闭'
          : '未关闭'
    return {
      domain: 'bugs',
      key: item.bugId,
      title: `缺陷 ${item.bugId} ${state}${
        unclosed && item.recurrenceOf !== undefined ? '（复发）' : ''
      }`,
      trail: item.summary,
      tone: unclosed
        ? item.status === 'unresolved'
          ? 'warn'
          : 'err'
        : 'resolved',
      drill: { kind: 'bug', bugId: item.bugId },
    }
  })
}

const FLOW_KIND_LABELS: Readonly<Record<AttentionFlowItem['kind'], string>> = {
  roadmap: 'Roadmap',
  milestone: '里程碑',
  spec: 'Spec',
}

const FLOW_STATUS_LABELS: Readonly<Record<AttentionFlowStatus, string>> = {
  awaiting_acceptance: '待验收',
  awaiting_approval: '待评审',
  completed: '已完成',
}

export function flowRowsOf(
  items: readonly AttentionFlowItem[],
): readonly AttentionRow[] {
  return orderResolvedLast(items, isResolvedFlow).map((item) => ({
    domain: 'flows',
    key: item.key,
    title: `${FLOW_KIND_LABELS[item.kind]} ${item.title} ${FLOW_STATUS_LABELS[item.status]}`,
    trail: item.status,
    tone: isResolvedFlow(item) ? 'resolved' : 'warn',
    drill:
      item.kind === 'roadmap'
        ? { kind: 'roadmap', rmSlug: item.key }
        : item.kind === 'milestone'
          ? {
              kind: 'milestone',
              rmSlug: item.rmSlug ?? item.key,
              key: item.key,
            }
          : { kind: 'spec-location', slug: item.key, anchor: 'ac' },
  }))
}
