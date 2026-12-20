// forge workbench 客户端 wire 契约增广：TypertRemoteNamespaceMap 六族消费面声明（客户端
// 视图）。入参 = lib-api 契约单源（dto/spec-remote、TasksChannelRequests 同族、dto/bugs、
// dto/project、dto/worktree——宿主 @Remote 入参同源消费，跨插件不 import）；出参 =
// lib-api 契约单源（TasksChannelResponses 同族 / dto/spec-remote workbench 读面出方 DTO
// ——宿主出方同源，宿主 DTO 演进破坏契约时客户端编译红）。declare module 增广形态 =
// task-loop/project/knowledge 各自 generator 产物的同族客户端形态。
import type {
  RemoteResult,
  RemoteStreamHandle,
} from '@deepseek-ai/dsh-typert-protocol'
import type {
  BugCardSummary,
  BugWorkbenchPage,
  GetBugQuery,
  GetBugResponse,
  ListBugsQuery,
} from '@dsh-forge/lib-api/dto/bugs'
import type {
  CheckpointReadDto,
  ListTasksQuery,
  ReviewReadQuery,
  ReviewTimelineDto,
  TaskCard,
  TaskDetail,
  TaskDetailQuery,
  TaskGraph,
  TaskGraphQuery,
  TasksChannelRequests,
  TasksFollowQuery,
} from '@dsh-forge/lib-api/dto/forge'
import type {
  DirFactRow,
  DirFactsQuery,
  ProjectSummary,
} from '@dsh-forge/lib-api/dto/project'
import type {
  SpecDetailQuery,
  SpecDocTreeQuery,
  SpecFollowQuery,
  SpecListQuery,
  SpecMilestoneDetailQuery,
  SpecPendingDecisionsQuery,
  SpecRoadmapDetailQuery,
  SpecRoadmapsQuery,
} from '@dsh-forge/lib-api/dto/spec-remote'
import type {
  WorktreeResolveRequest,
  WorktreeResolveResult,
} from '@dsh-forge/lib-api/dto/worktree'
import type {
  SpecCardDto,
  SpecDetailDto,
  SpecDocTreeDto,
  SpecMilestoneDetailDto,
  SpecPendingDecisionDto,
  SpecRoadmapDetailDto,
  SpecRoadmapsRowDto,
} from '@dsh-forge/lib-api/dto/spec-remote'

declare module '@deepseek-ai/dsh-typert-protocol' {
  interface TypertRemoteNamespaceMap {
    forgeSpecs: {
      list: (
        q: SpecListQuery,
        signal?: AbortSignal,
      ) => Promise<RemoteResult<readonly SpecCardDto[]>>
      roadmaps: (
        q: SpecRoadmapsQuery,
        signal?: AbortSignal,
      ) => Promise<RemoteResult<readonly SpecRoadmapsRowDto[]>>
      roadmapDetail: (
        q: SpecRoadmapDetailQuery,
        signal?: AbortSignal,
      ) => Promise<RemoteResult<SpecRoadmapDetailDto>>
      milestoneDetail: (
        q: SpecMilestoneDetailQuery,
        signal?: AbortSignal,
      ) => Promise<RemoteResult<SpecMilestoneDetailDto>>
      pendingDecisions: (
        q: SpecPendingDecisionsQuery,
        signal?: AbortSignal,
      ) => Promise<RemoteResult<readonly SpecPendingDecisionDto[]>>
      docTree: (
        q: SpecDocTreeQuery,
        signal?: AbortSignal,
      ) => Promise<RemoteResult<SpecDocTreeDto>>
      detail: (
        q: SpecDetailQuery,
        signal?: AbortSignal,
      ) => Promise<RemoteResult<SpecDetailDto>>
      follow: (
        q: SpecFollowQuery,
        signal?: AbortSignal,
      ) => RemoteStreamHandle<{ readonly seq: number }, never>
    }
    forgeTasks: {
      list: (
        q: TasksChannelRequests['list'],
        signal?: AbortSignal,
      ) => Promise<RemoteResult<TaskCard[]>>
      graph: (
        q: TaskGraphQuery,
        signal?: AbortSignal,
      ) => Promise<RemoteResult<TaskGraph>>
      reviewTimeline: (
        q: ReviewReadQuery,
        signal?: AbortSignal,
      ) => Promise<RemoteResult<ReviewTimelineDto>>
      checkpointRead: (
        q: ReviewReadQuery,
        signal?: AbortSignal,
      ) => Promise<RemoteResult<CheckpointReadDto>>
      detail: (
        q: TaskDetailQuery,
        signal?: AbortSignal,
      ) => Promise<RemoteResult<TaskDetail>>
      follow: (
        q: TasksFollowQuery,
        signal?: AbortSignal,
      ) => RemoteStreamHandle<{ readonly seq: number }, never>
    }
    forgeBugs: {
      list: (
        q: ListBugsQuery,
        signal?: AbortSignal,
      ) => Promise<RemoteResult<BugCardSummary[]>>
      get: (
        q: GetBugQuery,
        signal?: AbortSignal,
      ) => Promise<RemoteResult<GetBugResponse>>
      workbenchPage: (
        q: BugWorkbenchQuery,
        signal?: AbortSignal,
      ) => Promise<RemoteResult<BugWorkbenchPage>>
    }
    forgeProjects: {
      list: (signal?: AbortSignal) => Promise<RemoteResult<ProjectSummary[]>>
    }
    forgeDirs: {
      facts: (
        q: DirFactsQuery,
        signal?: AbortSignal,
      ) => Promise<RemoteResult<DirFactRow[]>>
    }
    forgeWorktree: {
      resolve: (
        q: WorktreeResolveRequest,
        signal?: AbortSignal,
      ) => Promise<RemoteResult<WorktreeResolveResult>>
    }
  }
}
