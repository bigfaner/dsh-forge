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
import type {
  SpecAcEntryDto as ApiSpecAcEntry,
  SpecCardDto as ApiSpecCard,
  SpecDocTreeDto as ApiSpecDocTree,
  SpecMilestoneDetailDto as ApiSpecMilestoneDetail,
  SpecMilestoneLinkedSpecDto as ApiSpecMilestoneLinkedSpec,
  SpecMilestoneRowDto as ApiSpecMilestone,
  SpecPendingDecisionDto as ApiSpecPendingDecision,
  SpecRoadmapsRowDto as ApiSpecRoadmapsRow,
  SpecRoadmapRowDto as ApiSpecRoadmap,
  SpecDetailDto as ApiSpecDetail,
} from '@dsh-forge/lib-api/dto/spec-remote'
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

export type WorkbenchSpecCardDto = Pick<
  ApiSpecCard,
  | 'slug'
  | 'title'
  | 'specStatus'
  | 'goalCount'
  | 'acCount'
  | 'updatedAt'
  | 'milestone'
>

export type WorkbenchAcEntryDto = Pick<
  ApiSpecAcEntry,
  'id' | 'criterion' | 'address'
>

export type WorkbenchRoadmapRowDto = Pick<
  ApiSpecRoadmapsRow,
  'slug' | 'title' | 'roadmapStatus'
> & {
  readonly brief?: ApiSpecRoadmap['brief']
  readonly acJson?: readonly WorkbenchAcEntryDto[]
  readonly milestones?: readonly WorkbenchRoadmapMilestoneDto[]
}

export type WorkbenchRoadmapMilestoneDto = SpecRoadmapMilestoneSummary & {
  readonly brief?: ApiSpecMilestone['brief']
  readonly acJson?: readonly WorkbenchAcEntryDto[]
}

export type WorkbenchRoadmapDetailDto = {
  readonly roadmap: WorkbenchRoadmapRowDto
  readonly milestones: readonly WorkbenchRoadmapMilestoneDto[]
}

export type WorkbenchMilestoneDetailDto = Pick<
  ApiSpecMilestoneDetail,
  'milestoneId' | 'roadmapSlug'
> & {
  readonly milestone: Pick<
    ApiSpecMilestone,
    'seq' | 'title' | 'milestoneStatus'
  >
  readonly specs: readonly (Pick<
    ApiSpecMilestoneLinkedSpec,
    'slug' | 'title' | 'specStatus'
  > & {
    readonly goals: readonly Pick<
      ApiSpecMilestoneLinkedSpec['goals'][number],
      'acs'
    >[]
  })[]
  readonly acAlignment: ApiSpecMilestoneDetail['acAlignment']
}

export type WorkbenchPendingDecisionDto = ApiSpecPendingDecision

export type WorkbenchDocTreeDto = Pick<
  ApiSpecDocTree,
  'root' | 'registered' | 'dangling' | 'countLabel'
>

export type WorkbenchSpecDetailDto = Pick<
  ApiSpecDetail,
  | 'slug'
  | 'title'
  | 'specStatus'
  | 'tiers'
  | 'goalCount'
  | 'acCount'
  | 'updatedAt'
  | 'milestone'
> & {
  readonly goals: readonly (ApiSpecDetail['goals'][number] & {
    readonly defaultCollapsed?: boolean // 客户端派生折叠位——宿主 goals 行无此键
  })[]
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

export interface NewSessionPort {
  newSession(): Promise<void>
  newSession(): Promise<void>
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
  readonly newSession?: NewSessionPort
  readonly onScreenSessionId?: () => string
}
