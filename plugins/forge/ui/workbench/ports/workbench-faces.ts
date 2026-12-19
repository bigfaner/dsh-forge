import type {
  BugCardSummary,
  BugWorkbenchPage,
  BugWorkbenchQuery,
  GetBugQuery,
  GetBugResponse,
  ListBugsQuery,
} from '@dsh-forge/lib-api/dto/bugs'
import type {
  CheckpointReadDto,
  ReviewTimelineEntry,
  TaskCard,
  TaskGraphEdge,
} from '@dsh-forge/lib-api/dto/forge'
import type { SpecRoadmapMilestoneSummary } from '@dsh-forge/lib-api/dto/spec-remote'
import type { OpenDocumentPort, OpenDocumentRequest } from './open-document.js'
import type { SessionSummary, SessionSummaryPort } from './session-summary.js'

export type {
  OpenDocumentPort,
  OpenDocumentRequest,
  SessionSummary,
  SessionSummaryPort,
}

export interface WorkbenchDiagPayload {
  readonly event: string
  readonly level: 'info' | 'warn' | 'error'
  readonly message: string
  readonly projectId?: string
}

export type WorkbenchDiagEmit = (payload: WorkbenchDiagPayload) => void

export interface WorkbenchSpecCardDto {
  readonly slug: string
  readonly title: string
  readonly specStatus: string
  readonly goalCount: number
  readonly acCount: number
  readonly updatedAt: string
  readonly milestone?: {
    readonly title: string
    readonly seq: number
    readonly roadmapTitle: string
  }
}

export interface WorkbenchAcEntryDto {
  readonly id: string
  readonly criterion: string
  readonly address?: string
}

export interface WorkbenchRoadmapRowDto {
  readonly slug: string
  readonly title: string
  readonly brief?: string | null
  readonly acJson?: readonly WorkbenchAcEntryDto[]
  readonly roadmapStatus: string
  readonly milestones?: readonly WorkbenchRoadmapMilestoneDto[]
}

export interface WorkbenchRoadmapMilestoneDto
  extends SpecRoadmapMilestoneSummary {
  readonly acJson?: readonly WorkbenchAcEntryDto[]
}

export interface WorkbenchRoadmapDetailDto {
  readonly roadmap: WorkbenchRoadmapRowDto
  readonly milestones: readonly WorkbenchRoadmapMilestoneDto[]
}

export interface WorkbenchMilestoneDetailDto {
  readonly milestoneId: string
  readonly roadmapSlug: string
  readonly milestone: {
    readonly seq: number
    readonly title: string
    readonly milestoneStatus: string
  }
  readonly specs: readonly {
    readonly slug: string
    readonly title: string
    readonly specStatus: string
    readonly goals: readonly {
      readonly acs: readonly { readonly criterion: string }[]
    }[]
  }[]
  readonly acAlignment: readonly {
    readonly criterion: string
    readonly status: 'covered' | 'uncovered' | 'no-goal-acs'
    readonly specSlug?: string
    readonly goalTitle?: string
  }[]
}

export interface WorkbenchPendingDecisionDto {
  readonly kind: 'roadmap' | 'milestone' | 'spec'
  readonly roadmapSlug?: string
  readonly roadmapTitle?: string
  readonly milestoneId?: string
  readonly milestoneSeq?: number
  readonly milestoneTitle?: string
  readonly specSlug?: string
  readonly specTitle?: string
}

export interface WorkbenchDocTreeDto {
  readonly root: readonly {
    readonly name: string
    readonly kind: 'file' | 'dir'
    readonly absPath?: string
    readonly dangling?: boolean
    readonly children?: readonly WorkbenchDocTreeDto['root'][number][]
  }[]
  readonly registered: number
  readonly dangling: number
  readonly countLabel: string
}

export interface WorkbenchSpecDetailDto {
  readonly slug: string
  readonly title: string
  readonly specStatus: string
  readonly tiers: readonly string[]
  readonly goalCount: number
  readonly acCount: number
  readonly createdAt?: string
  readonly updatedAt: string
  readonly milestone?: {
    readonly title: string
    readonly seq: number
    readonly roadmapTitle: string
  }
  readonly goals: readonly {
    readonly title: string
    readonly brief?: string
    readonly acs: readonly { readonly criterion: string }[]
    readonly defaultCollapsed?: boolean
  }[]
}

export interface WorkbenchFollowTick {
  readonly seq?: number
}

export interface SpecsReadFace {
  list(q: {
    readonly projectId: string
  }): Promise<readonly WorkbenchSpecCardDto[]>
  roadmaps(q: {
    readonly projectId: string
  }): Promise<readonly WorkbenchRoadmapRowDto[]>
  roadmapDetail(q: {
    readonly projectId: string
    readonly slug: string
  }): Promise<WorkbenchRoadmapDetailDto>
  milestoneDetail(q: {
    readonly projectId: string
    readonly roadmapSlug: string
    readonly milestoneId: string
  }): Promise<WorkbenchMilestoneDetailDto>
  pendingDecisions(q: {
    readonly projectId: string
  }): Promise<readonly WorkbenchPendingDecisionDto[]>
  docTree(q: {
    readonly projectId: string
    readonly specSlug?: string
  }): Promise<WorkbenchDocTreeDto>
  detail(q: {
    readonly projectId: string
    readonly slug: string
  }): Promise<WorkbenchSpecDetailDto>
  follow(q: { readonly projectId: string }): AsyncIterable<WorkbenchFollowTick>
}

export interface TasksReadFace {
  list(q: {
    readonly projectId: string
    readonly slug?: string
    readonly status?: readonly TaskCard['taskStatus'][]
  }): Promise<readonly TaskCard[]>
  graph(q: {
    readonly projectId: string
    readonly slug?: string
  }): Promise<readonly TaskGraphEdge[]>
  reviewTimeline(q: {
    readonly projectId: string
    readonly slug: string
  }): Promise<{ readonly entries: ReviewTimelineEntry[] }>
  checkpointRead(q: {
    readonly projectId: string
    readonly slug: string
  }): Promise<CheckpointReadDto>

  detail(q: {
    readonly projectId: string
    readonly slug: string
    readonly taskId: string
  }): Promise<import('@dsh-forge/lib-api/dto/forge').TaskDetail>
  follow(q: { readonly projectId: string }): AsyncIterable<WorkbenchFollowTick>
}

export interface BugsReadFace {
  workbenchPage(q: BugWorkbenchQuery): Promise<BugWorkbenchPage>
  list(q: ListBugsQuery): Promise<readonly BugCardSummary[]>
  get(q: GetBugQuery): Promise<GetBugResponse>
}

export interface ProjectsReadFace {
  list(): Promise<readonly { readonly id: string; readonly name: string }[]>
}

export interface WorkbenchDirFactRow {
  readonly dirKey: string
  readonly label: string
  readonly path: string
  readonly reachable: boolean
}

export interface DirsReadFace {
  facts(projectId: string): Promise<readonly WorkbenchDirFactRow[]>
}

export interface ProjectFollowFace {
  current(): { readonly projectId: string | null } | undefined
  subscribe(listener: () => void): () => void
}

export interface WorkbenchHandles {
  readonly diag: WorkbenchDiagEmit
  readonly projectFollow: ProjectFollowFace
  readonly specs: SpecsReadFace
  readonly tasks: TasksReadFace
  readonly bugs: BugsReadFace
  readonly projects: ProjectsReadFace
  readonly dirs: DirsReadFace
  readonly sessionSummary: SessionSummaryPort
  readonly openDocument: OpenDocumentPort
  readonly onScreenSessionId?: () => string
}
