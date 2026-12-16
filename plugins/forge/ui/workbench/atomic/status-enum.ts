import type { WorkbenchStatusTone } from './status-tone.js'
import { chipTagTone } from './status-tone.js'

export type RoadmapStatusValue =
  | 'pending'
  | 'in_progress'
  | 'awaiting_acceptance'
  | 'completed'

export type SpecStatusValue =
  | 'draft'
  | 'awaiting_approval'
  | 'approved'
  | 'in_progress'
  | 'awaiting_acceptance'
  | 'completed'
  | 'discarded'

export type BugStatusValue = 'open' | 'fixed' | 'unresolved' | 'closed'

export type ForgeStatusKind = 'roadmap' | 'spec' | 'bug'

export interface ForgeStatusEntry {
  readonly value: string
  readonly label: string
  readonly tone: WorkbenchStatusTone
}

export const ROADMAP_STATUSES: readonly ForgeStatusEntry[] = [
  { value: 'pending', label: '待开始', tone: 'todo' },
  { value: 'in_progress', label: '进行中', tone: 'ongoing' },
  { value: 'awaiting_acceptance', label: '待验收', tone: 'warn' },
  { value: 'completed', label: '已完成', tone: 'done' },
]

export const SPEC_STATUSES: readonly ForgeStatusEntry[] = [
  { value: 'draft', label: '草稿', tone: 'neutral' },
  { value: 'awaiting_approval', label: '待评审', tone: 'warn' },
  { value: 'approved', label: '已批准', tone: 'todo' },
  { value: 'in_progress', label: '实现中', tone: 'ongoing' },
  { value: 'awaiting_acceptance', label: '待验收', tone: 'warn' },
  { value: 'completed', label: '已完成', tone: 'done' },
  { value: 'discarded', label: '已废弃', tone: 'neutral' },
]

export const BUG_STATUSES: readonly ForgeStatusEntry[] = [
  { value: 'open', label: '待修复', tone: 'blocked' },
  { value: 'fixed', label: '已修复', tone: 'done' },
  { value: 'unresolved', label: '无法复现', tone: 'warn' },
  { value: 'closed', label: '已关闭', tone: 'neutral' },
]

const STATUSES_BY_KIND: Readonly<
  Record<ForgeStatusKind, readonly ForgeStatusEntry[]>
> = {
  roadmap: ROADMAP_STATUSES,
  spec: SPEC_STATUSES,
  bug: BUG_STATUSES,
}

export function statusesOf(kind: ForgeStatusKind): readonly ForgeStatusEntry[] {
  return STATUSES_BY_KIND[kind]
}

export function statusLabelOf(kind: ForgeStatusKind, value: string): string {
  return (
    STATUSES_BY_KIND[kind].find((entry) => entry.value === value)?.label ??
    value
  )
}

export function forgeStatusTone(
  kind: ForgeStatusKind,
  value: string,
): ReturnType<typeof chipTagTone> {
  const entry = STATUSES_BY_KIND[kind].find((e) => e.value === value)
  return chipTagTone(entry === undefined ? 'neutral' : entry.tone)
}
