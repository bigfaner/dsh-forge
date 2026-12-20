import type { SpecStatus } from '../plugin-events.js'

export type { SpecStatus }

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

export interface SpecAcEntryDto {
  readonly id: string
  readonly criterion: string
  readonly address?: string // 本节为 forgeSpecs 读面出方契约单源——宿主 @Remote 签名同源消费，演进破坏契约即宿主编译红
}

export type SpecObjectiveStatus =
  | 'pending'
  | 'in_progress'
  | 'awaiting_acceptance'
  | 'completed' // Objective（milestone/roadmap 共享）四值——宿主状态机值域同词汇

export type SpecTransitionActor = 'plugin-tool' | 'ui' // 宿主 TransitionActor 同词汇

export interface SpecCardDto {
  readonly slug: string
  readonly title: string
  readonly specStatus: SpecStatus
  readonly tiers: readonly string[]
  readonly goalCount: number
  readonly acCount: number
  readonly updatedAt: string
  readonly milestone?: {
    readonly title: string
    readonly seq: number
    readonly roadmapTitle: string
  }
}

export interface SpecTransitionDto {
  readonly id: string
  readonly specId: string
  readonly fromStatus: SpecStatus
  readonly toStatus: SpecStatus
  readonly note: string | null
  readonly actor: SpecTransitionActor
  readonly createdAt: string
}

export interface SpecDetailDto extends SpecCardDto {
  readonly goals: readonly {
    readonly title: string
    readonly brief?: string
    readonly acs: readonly { readonly criterion: string }[]
  }[]
  readonly doc?: { readonly relPath: string; readonly dangling: boolean }
  readonly transitions: readonly SpecTransitionDto[]
}

export interface SpecRoadmapRowDto {
  readonly id: string
  readonly projectKey: string
  readonly slug: string
  readonly title: string
  readonly brief: string | null
  readonly acJson: readonly SpecAcEntryDto[]
  readonly roadmapStatus: SpecObjectiveStatus
  readonly createdAt: string
  readonly updatedAt: string
}

export interface SpecRoadmapsRowDto extends SpecRoadmapRowDto {
  readonly milestones: readonly SpecRoadmapMilestoneSummary[] // 加性扩面——项目全域一次批量水化
}

export interface SpecMilestoneRowDto {
  readonly id: string
  readonly roadmapId: string
  readonly seq: number
  readonly title: string
  readonly brief: string | null
  readonly acJson: readonly SpecAcEntryDto[]
  readonly milestoneStatus: SpecObjectiveStatus
  readonly createdAt: string
  readonly updatedAt: string
}

export interface SpecRoadmapAchievementDto {
  readonly roadmap: SpecRoadmapRowDto
  readonly completed: boolean
  readonly perMilestone: readonly {
    readonly milestoneId: string
    readonly seq: number
    readonly title: string
    readonly milestoneStatus: SpecObjectiveStatus
    readonly specCount: number
    readonly allCompleted: boolean
  }[]
  readonly warns: readonly {
    readonly acId: string
    readonly criterion: string
  }[]
}

export interface SpecRoadmapDetailDto {
  readonly roadmap: SpecRoadmapRowDto
  readonly milestones: readonly SpecMilestoneRowDto[]
  readonly achievement: SpecRoadmapAchievementDto
}

export interface SpecMilestoneLinkedSpecDto {
  readonly slug: string
  readonly title: string
  readonly specStatus: SpecStatus
  readonly goals: readonly {
    readonly title: string
    readonly acs: readonly { readonly criterion: string }[]
  }[]
}

export interface SpecMilestoneAcAlignmentDto {
  readonly criterion: string
  readonly status: 'covered' | 'uncovered' | 'no-goal-acs'
  readonly specSlug?: string
  readonly goalTitle?: string
}

export interface SpecMilestoneDetailDto {
  readonly milestoneId: string // 唯一标识寻径（seq 重排漂移免疫）
  readonly roadmapSlug: string
  readonly milestone: SpecMilestoneRowDto
  readonly specs: readonly SpecMilestoneLinkedSpecDto[]
  readonly acAlignment: readonly SpecMilestoneAcAlignmentDto[] // 逐条对齐判定——现推导，对应关系不落字段
}

export interface SpecPendingDecisionDto {
  readonly kind: 'roadmap' | 'milestone' | 'spec' // 判别联合三支
  readonly roadmapSlug?: string
  readonly roadmapTitle?: string
  readonly milestoneId?: string
  readonly milestoneSeq?: number
  readonly milestoneTitle?: string
  readonly specSlug?: string
  readonly specTitle?: string
}

export interface SpecDocTreeDto {
  readonly root: readonly SpecDocTreeNode[] // aggregateDocTree 聚合形
  readonly registered: number
  readonly dangling: number
  readonly countLabel: string
}
