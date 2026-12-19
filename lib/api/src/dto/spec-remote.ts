import type { SpecStatus } from '../plugin-events.js'

export interface SpecListQuery {
  readonly projectId: string
  readonly statusFilter?: SpecStatus
  readonly search?: string
}

export interface SpecRoadmapsQuery {
  readonly projectId: string
}

export interface SpecRoadmapMilestoneSummary {
  readonly id: string
  readonly seq: number
  readonly title: string
  readonly milestoneStatus: string
}

export interface SpecRoadmapDetailQuery {
  readonly projectId: string
  readonly slug: string
}

export interface SpecMilestoneDetailQuery {
  readonly projectId: string
  readonly roadmapSlug: string
  readonly milestoneId: string
}

export interface SpecPendingDecisionsQuery {
  readonly projectId: string
}

export interface SpecDocTreeQuery {
  readonly projectId: string
  readonly specSlug?: string
}

export interface SpecDocTreeNode {
  readonly name: string
  readonly kind: 'file' | 'dir'
  readonly absPath?: string
  readonly dangling?: boolean
  readonly specSlug?: string
  readonly children?: readonly SpecDocTreeNode[]
}

export interface SpecDetailQuery {
  readonly projectId: string
  readonly slug: string
}

export interface SpecFollowQuery {
  readonly projectId: string
}
