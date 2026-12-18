import { describe, expectTypeOf, it } from 'vitest'
import type {
  DirFactsQuery,
  ProjectSummary,
} from '@dsh-forge/lib-api/dto/project'
import type { ListBugsQuery } from '@dsh-forge/lib-api/dto/bugs'
import type {
  TasksChannelRequests,
  TaskDetailQuery,
  TaskGraphQuery,
  TasksFollowQuery,
  ReviewReadQuery,
  ListTasksQuery,
  TaskStatsQuery,
  TaskCard,
  TaskDetail,
  TaskGraph,
  ReviewTimelineDto,
  CheckpointReadDto,
} from '@dsh-forge/lib-api/dto/forge'
import type {
  SpecDetailQuery,
  SpecListQuery,
  SpecRoadmapsQuery,
  SpecRoadmapDetailQuery,
  SpecMilestoneDetailQuery,
  SpecPendingDecisionsQuery,
  SpecDocTreeQuery,
  SpecFollowQuery,
} from '@dsh-forge/lib-api/dto/spec-remote'
import type {
  WorktreeResolveRequest,
  WorktreeResolveResult,
} from '@dsh-forge/lib-api/dto/worktree'

describe('wire 入参契约类型等价（satisfies 宿主契约单源；负样例红证 = tsc 弄坏即红自证）', () => {
  it('TasksChannelRequests 与各 wire 查询契约同型（lib-api 单源）', () => {
    expectTypeOf<TasksChannelRequests['list']>().toEqualTypeOf<ListTasksQuery>()
    expectTypeOf<
      TasksChannelRequests['stats']
    >().toEqualTypeOf<TaskStatsQuery>()
    expectTypeOf<
      TasksChannelRequests['graph']
    >().toEqualTypeOf<TaskGraphQuery>()
    expectTypeOf<
      TasksChannelRequests['detail']
    >().toEqualTypeOf<TaskDetailQuery>()
    expectTypeOf<TaskGraphQuery['source']>().not.toBeAny()
    expectTypeOf<ListTasksQuery['source']>().not.toBeAny()
    expectTypeOf<TaskGraphQuery['source']>().not.toBeNull()
    expectTypeOf<ListTasksQuery['source']>().not.toBeNull()
    expectTypeOf<TaskGraphQuery['source']>().not.toBeVoid()
    expectTypeOf<TasksChannelRequests['list']>().not.toBeAny()
    expectTypeOf<TasksChannelRequests['graph']>().not.toBeAny()
    expectTypeOf<TasksChannelRequests['detail']>().not.toBeAny()
  })

  it('各族 wire 查询契约单源（lib-api dto——宿主与客户端同源消费）', () => {
    expectTypeOf<SpecListQuery>().toHaveProperty('projectId').toBeString()
    expectTypeOf<SpecRoadmapsQuery>().toHaveProperty('projectId').toBeString()
    expectTypeOf<SpecRoadmapDetailQuery>().toHaveProperty('slug').toBeString()
    expectTypeOf<SpecMilestoneDetailQuery>()
      .toHaveProperty('milestoneId')
      .toBeString()
    expectTypeOf<SpecPendingDecisionsQuery>()
      .toHaveProperty('projectId')
      .toBeString()
    expectTypeOf<SpecDocTreeQuery>()
      .toHaveProperty('specSlug')
      .toEqualTypeOf<string | undefined>()
    expectTypeOf<SpecDetailQuery>().toHaveProperty('slug').toBeString()
    expectTypeOf<SpecFollowQuery>().toHaveProperty('projectId').toBeString()
    expectTypeOf<ListBugsQuery>().toHaveProperty('projectId').toBeString()
    expectTypeOf<DirFactsQuery>().toHaveProperty('projectId').toBeString()
    expectTypeOf<ReviewReadQuery>().toHaveProperty('slug').toBeString()
    expectTypeOf<TasksFollowQuery>()
      .toHaveProperty('slug')
      .toEqualTypeOf<string | undefined>()
    expectTypeOf<WorktreeResolveRequest>().toHaveProperty('paths').toBeArray()
    expectTypeOf<ProjectSummary>().toHaveProperty('id').toBeString()
    expectTypeOf<TaskCard>().toHaveProperty('taskId').toBeString()
    expectTypeOf<TaskDetail>().toHaveProperty('slug').toBeString()
    expectTypeOf<TaskGraph>().toHaveProperty('edges')
    expectTypeOf<ReviewTimelineDto>().toHaveProperty('entries')
    expectTypeOf<CheckpointReadDto>().toHaveProperty('marks')
    expectTypeOf<WorktreeResolveResult>().toHaveProperty('resolved')
  })
})
