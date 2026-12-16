// Roadmap 全景块纯逻辑（ui-usage §3）：活跃优先终态垫底排序（原型 RM_ORD/MS_ORD 同序）与所挂 Spec 状态点三色（原型 sdot）。
import type {
  RoadmapStatusValue,
  SpecStatusValue,
} from '../../atomic/status-enum.js'

export interface RoadmapMilestoneItem {
  readonly milestoneId: string
  readonly seq: number
  readonly title: string
  readonly status: RoadmapStatusValue
}

export interface RoadmapListItem {
  readonly slug: string
  readonly status: RoadmapStatusValue
  readonly brief: string | null
  readonly acCount: number
  readonly milestones: readonly RoadmapMilestoneItem[]
}

export interface RoadmapLinkedSpec {
  readonly slug: string
  readonly title: string
  readonly status: SpecStatusValue
}

const ACTIVE_ORDER: Readonly<Record<RoadmapStatusValue, number>> = {
  in_progress: 0,
  awaiting_acceptance: 1,
  pending: 2,
  completed: 3,
}

export function activeOrderOf(status: RoadmapStatusValue): number {
  return ACTIVE_ORDER[status]
}

function stableSorted<T>(items: readonly T[], rank: (item: T) => number): T[] {
  return items
    .map((item, index) => ({ item, index }))
    .sort((a, b) => rank(a.item) - rank(b.item) || a.index - b.index)
    .map((entry) => entry.item)
}

export function sortedRoadmapsOf(
  items: readonly RoadmapListItem[],
): readonly RoadmapListItem[] {
  return stableSorted(items, (item) => activeOrderOf(item.status))
}

export function sortedMilestonesOf(
  items: readonly RoadmapMilestoneItem[],
): readonly RoadmapMilestoneItem[] {
  return stableSorted(items, (item) => activeOrderOf(item.status))
}

export type RoadmapSpecDotState = 'done' | 'ongoing' | 'idle'

/** 里程碑卡 Spec 状态点：completed 绿 / in_progress accent / 其余灰（原型 sdot 三色） */
export function specDotStateOf(status: SpecStatusValue): RoadmapSpecDotState {
  if (status === 'completed') return 'done'
  if (status === 'in_progress') return 'ongoing'
  return 'idle'
}
