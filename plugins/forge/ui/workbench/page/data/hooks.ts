import { useEffect, useMemo, useRef, useState } from 'react'
import type { BugCardSummary } from '@dsh-forge/lib-api/dto/bugs'
import type { TaskCard } from '@dsh-forge/lib-api/dto/forge'
import type {
  AttentionBugItem,
  AttentionFlowItem,
  AttentionTaskItem,
} from '../../blocks/attention/attention-model.js'
import type {
  RoadmapLinkedSpec,
  RoadmapListItem,
} from '../../blocks/spec/roadmap-model.js'
import type { SpecListItem } from '../../blocks/spec/spec-list.js'
import type { WorkbenchDocTreeDto, WorkbenchSpecDetailDto } from './faces.js'
import type {
  ProjectFollowFace,
  WorkbenchFollowTick,
  WorkbenchHandles,
} from './faces.js'
import { createRequestGuard } from './race-guard.js'
import type { RequestGuard } from './race-guard.js'
import {
  FOLLOW_FAILED_EVENT,
  PROJECT_ANCHOR_ABSENT_EVENT,
  readViaFace,
} from './presence.js'

export type BlockPhase = 'loading' | 'ready' | 'unavailable'

/** follow 变化帧尾随去抖窗口 ms（窗口内多帧合并一次重读；宿主 3s 重估节拍下常态单帧仅此一窗延迟） */
export const FOLLOW_FRAME_DEBOUNCE_MS = 400

/** follow 流订阅者（帧回调 + 异常回调——异常按既有不可用/降级语义由订阅块自行处理） */
interface FollowStreamSubscriber {
  readonly onFrame: () => void
  readonly onError: (cause: Error) => void
}

/** 共享 follow 流条目（followKey:projectId 一路——引用计数归零即关流） */
interface FollowStreamEntry {
  readonly subscribers: Set<FollowStreamSubscriber>
  iterator: AsyncIterator<WorkbenchFollowTick> | undefined
  debounceTimer: ReturnType<typeof setTimeout> | null
  closed: boolean
}

/** 同 face 共享流注册表（模块级——概览多块 specs/tasks 各一路，替代每块一路） */
const followStreams = new Map<string, FollowStreamEntry>()

function closeFollowStream(key: string, entry: FollowStreamEntry): void {
  if (entry.closed) return
  entry.closed = true
  if (entry.debounceTimer !== null) clearTimeout(entry.debounceTimer)
  void entry.iterator?.return?.(undefined)
  followStreams.delete(key)
}

function failFollowStream(
  key: string,
  entry: FollowStreamEntry,
  error: Error,
): void {
  const subscribers = [...entry.subscribers]
  closeFollowStream(key, entry)
  for (const subscriber of subscribers) subscriber.onError(error)
}

function subscribeFollowStream(args: {
  readonly followKey: 'specs' | 'tasks'
  readonly followFace: {
    follow(q: {
      readonly projectId: string
    }): AsyncIterable<WorkbenchFollowTick>
  }
  readonly projectId: string
  readonly onFrame: () => void
  readonly onError: (cause: Error) => void
}): () => void {
  const key = `${args.followKey}:${args.projectId}`
  let entry = followStreams.get(key)
  if (entry !== undefined && entry.closed) {
    args.onError(new Error('follow 流已关闭'))
    return () => {}
  }
  if (entry === undefined) {
    const created: FollowStreamEntry = {
      subscribers: new Set(),
      iterator: undefined,
      debounceTimer: null,
      closed: false,
    }
    entry = created
    followStreams.set(key, created)
    void (async (): Promise<void> => {
      try {
        const stream = args.followFace
          .follow({ projectId: args.projectId })
          [Symbol.asyncIterator]()
        created.iterator = stream
        for (;;) {
          const frame = await stream.next()
          if (frame.done === true) break
          if (created.closed) break
          if (created.debounceTimer === null) {
            created.debounceTimer = setTimeout(() => {
              created.debounceTimer = null
              if (created.closed) return
              for (const subscriber of created.subscribers) subscriber.onFrame()
            }, FOLLOW_FRAME_DEBOUNCE_MS)
          }
        }
      } catch (cause) {
        const error = cause instanceof Error ? cause : new Error(String(cause))
        failFollowStream(key, created, error)
        return
      }
      failFollowStream(key, created, new Error('follow 流已结束'))
    })()
  }
  const subscriber: FollowStreamSubscriber = {
    onFrame: args.onFrame,
    onError: args.onError,
  }
  entry.subscribers.add(subscriber)
  return () => {
    const current = followStreams.get(key)
    if (current === undefined) return
    current.subscribers.delete(subscriber)
    if (current.subscribers.size === 0) closeFollowStream(key, current)
  }
}

export function normalizeProjectId(
  value: string | null | undefined,
): string | null {
  return value === undefined || value === '' ? null : value
}

export interface BlockRead<T> {
  readonly phase: BlockPhase
  readonly data: T | null

  readonly loading: boolean
  retry(): void
}

interface BlockReadOptions<T> {
  readonly service: string
  readonly projectId: string | null
  readonly active: boolean
  readonly handles: WorkbenchHandles | undefined

  readonly load: (projectId: string) => Promise<T>

  readonly followKey?: 'specs' | 'tasks'
}

export function useBlockRead<T>(options: BlockReadOptions<T>): BlockRead<T> {
  const { service, active, handles, load, followKey } = options
  const projectId = normalizeProjectId(options.projectId)
  const guard = useRef<RequestGuard | undefined>(undefined)
  if (guard.current === undefined) guard.current = createRequestGuard()
  const loadRef = useRef(load)
  loadRef.current = load
  const [data, setData] = useState<T | null>(null)
  const [loading, setLoading] = useState(false)
  const [unavailable, setUnavailable] = useState(false)
  const [retrySeq, setRetrySeq] = useState(0)

  const key = `${service}:${projectId ?? ''}`
  const followFace =
    followKey === 'specs'
      ? handles?.specs
      : followKey === 'tasks'
        ? handles?.tasks
        : undefined

  useEffect(() => {
    if (!active) {
      setLoading(false)
      return
    }
    if (projectId === null) {
      setLoading(false)
      setUnavailable(true)
      handles?.diag?.({
        event: PROJECT_ANCHOR_ABSENT_EVENT,
        level: 'warn',
        message: '项目锚缺席——桥锚 null 且自解析未命中，块降级为暂不可用',
      })
      return
    }
    const seq = guard.current!.claim(key)
    let disposed = false
    const isCurrent = (): boolean =>
      guard.current!.settle(key, seq) && !disposed
    let fetchInFlight = false
    let framePending = false
    const fetchSnapshot = async (): Promise<void> => {
      if (fetchInFlight) {
        framePending = true
        return
      }
      fetchInFlight = true
      setLoading(true)
      try {
        const next = await loadRef.current(projectId)
        if (!isCurrent()) return
        setData(next)
        setUnavailable(false)
      } catch {
        if (!isCurrent()) return
        setUnavailable(true)
      } finally {
        fetchInFlight = false
        if (isCurrent()) setLoading(false)
        if (framePending && isCurrent()) {
          framePending = false
          void fetchSnapshot()
        } else {
          framePending = false
        }
      }
    }
    void fetchSnapshot()
    if (followFace !== undefined) {
      const unsubscribe = subscribeFollowStream({
        followKey: followKey === 'tasks' ? 'tasks' : 'specs',
        followFace,
        projectId,
        onFrame: () => {
          if (isCurrent()) void fetchSnapshot()
        },
        onError: (cause) => {
          if (!isCurrent()) return
          handles?.diag?.({
            event: FOLLOW_FAILED_EVENT,
            level: 'warn',
            message: `${followKey ?? ''} follow 流中断，实时刷新失效——块降级为暂不可用（可重试）：${cause.message}`,
            projectId,
          })
          setUnavailable(true)
        },
      })
      return () => {
        unsubscribe()
        disposed = true
      }
    }
    return () => {
      disposed = true
    }
  }, [active, projectId, key, retrySeq, followFace])

  const phase: BlockPhase = unavailable
    ? 'unavailable'
    : data === null
      ? 'loading'
      : 'ready'
  return {
    phase,
    data,
    loading: loading && data !== null,
    retry: () => setRetrySeq((seq) => seq + 1),
  }
}

export function useProjectFollow(
  follow: ProjectFollowFace | undefined,
  active: boolean,
): string | null {
  const [projectId, setProjectId] = useState<string | null>(null)
  useEffect(() => {
    if (!active || follow === undefined) return
    let disposed = false
    const converge = (): void => {
      const snapshot = follow.current()
      if (!disposed) setProjectId(normalizeProjectId(snapshot?.projectId))
    }
    converge()
    const unsubscribe = follow.subscribe(converge)
    return () => {
      disposed = true
      unsubscribe()
    }
  }, [follow, active])
  return projectId
}

export function useProjectName(
  handles: WorkbenchHandles | undefined,
  projectId: string | null,
  active: boolean,
): string | null {
  const pid = normalizeProjectId(projectId)
  const [name, setName] = useState<string | null>(null)
  useEffect(() => {
    if (!active || pid === null) {
      setName(null)
      return
    }
    let disposed = false
    void readViaFace(
      handles?.projects,
      'forgeProjects',
      handles?.diag,
      pid,
      (projects) => projects.list(),
    )
      .then((rows) => {
        if (disposed) return
        setName(rows.find((row) => row.id === pid)?.name ?? null)
      })
      .catch(() => {
        if (!disposed) setName(null)
      })
    return () => {
      disposed = true
    }
  }, [handles, pid, active])
  return name
}

export function useRoadmapItems(
  handles: WorkbenchHandles | undefined,
  projectId: string | null,
  active: boolean,
): BlockRead<readonly RoadmapListItem[]> {
  return useBlockRead<readonly RoadmapListItem[]>({
    service: 'forgeSpecs.roadmaps',
    projectId,
    active,
    handles,
    followKey: 'specs',
    load: async (pid) => {
      const specs = handles?.specs
      return readViaFace(
        specs,
        'forgeSpecs.roadmaps',
        handles?.diag,
        pid,
        (face) => face.roadmaps({ projectId: pid }),
      ).then((rows) =>
        rows.map(
          (row): RoadmapListItem => ({
            slug: row.slug,
            status: row.roadmapStatus as RoadmapListItem['status'],
            brief: row.brief ?? null,
            acCount: row.acJson?.length ?? 0,
            milestones: (row.milestones ?? []).map((milestone) => ({
              milestoneId: milestone.id,
              seq: milestone.seq,
              title: milestone.title,
              status: milestone.milestoneStatus as RoadmapListItem['status'],
            })),
          }),
        ),
      )
    },
  })
}

export function linkedSpecsHandleOf(
  handles: WorkbenchHandles | undefined,
  projectId: string | null,
  slugByMilestone: ReadonlyMap<string, string>,
):
  | ((milestoneId: string) => Promise<readonly RoadmapLinkedSpec[]>)
  | undefined {
  const pid = normalizeProjectId(projectId)
  if (handles?.specs === undefined || pid === null) return undefined
  return (milestoneId: string) => {
    const specs = handles.specs
    if (specs === undefined) return Promise.resolve([])
    return readViaFace(
      specs,
      'forgeSpecs.milestoneDetail',
      handles.diag,
      pid,
      (face) =>
        face.milestoneDetail({
          projectId: pid,
          roadmapSlug: slugByMilestone.get(milestoneId) ?? '',
          milestoneId,
        }),
    ).then((detail) =>
      detail.specs.map((spec) => ({
        slug: spec.slug,
        title: spec.title,
        status: spec.specStatus as RoadmapLinkedSpec['status'],
      })),
    )
  }
}

export function useSpecItems(
  handles: WorkbenchHandles | undefined,
  projectId: string | null,
  active: boolean,
): BlockRead<readonly SpecListItem[]> {
  return useBlockRead<readonly SpecListItem[]>({
    service: 'forgeSpecs.list',
    projectId,
    active,
    handles,
    followKey: 'specs',
    load: (pid) =>
      readViaFace(
        handles?.specs,
        'forgeSpecs.list',
        handles?.diag,
        pid,
        async (face) =>
          (await face.list({ projectId: pid })).map(
            (card): SpecListItem => ({
              slug: card.slug,
              title: card.title,
              status: card.specStatus as SpecListItem['status'],
              acCount: card.acCount,
              roadmapTitle: card.milestone?.roadmapTitle ?? null,
              milestoneLabel: card.milestone?.title ?? null,
            }),
          ),
      ),
  })
}

export interface AttentionDomains {
  readonly tasks: BlockRead<readonly AttentionTaskItem[]>
  readonly bugs: BlockRead<readonly AttentionBugItem[]>
  readonly flows: BlockRead<readonly AttentionFlowItem[]>
}

export function useAttentionDomains(
  handles: WorkbenchHandles | undefined,
  projectId: string | null,
  active: boolean,
): AttentionDomains {
  const tasks = useBlockRead<readonly AttentionTaskItem[]>({
    service: 'forgeTasks.list',
    projectId,
    active,
    handles,
    followKey: 'tasks',
    load: (pid) =>
      readViaFace(
        handles?.tasks,
        'forgeTasks.list',
        handles?.diag,
        pid,
        async (face) =>
          (
            await face.list({
              projectId: pid,
              status: ['blocked', 'interrupted'],
            })
          ).map(
            (task: TaskCard): AttentionTaskItem => ({
              slug: task.slug,
              localId: task.localId,
              title: task.title,
              status: task.taskStatus,
            }),
          ),
      ),
  })
  const bugs = useBlockRead<readonly AttentionBugItem[]>({
    service: 'forgeBugs.list',
    projectId,
    active,
    handles,
    load: (pid) =>
      readViaFace(
        handles?.bugs,
        'forgeBugs.list',
        handles?.diag,
        pid,
        async (face) =>
          (
            await face.list({ projectId: pid, status: ['open', 'unresolved'] })
          ).map(
            (bug: BugCardSummary): AttentionBugItem => ({
              bugId: bug.bugId,
              summary: bug.summary,
              status: bug.bugStatus,
              errorType: bug.errorType ?? undefined,
              recurrenceOf: bug.recurrenceOf,
            }),
          ),
      ),
  })
  const flows = useBlockRead<readonly AttentionFlowItem[]>({
    service: 'forgeSpecs.pendingDecisions',
    projectId,
    active,
    handles,
    followKey: 'specs',
    load: (pid) =>
      readViaFace(
        handles?.specs,
        'forgeSpecs.pendingDecisions',
        handles?.diag,
        pid,
        async (face) =>
          (await face.pendingDecisions({ projectId: pid })).map(
            (item): AttentionFlowItem =>
              item.kind === 'spec'
                ? {
                    key: item.specSlug ?? '',
                    kind: 'spec',
                    title: item.specTitle ?? item.specSlug ?? '',
                    status: 'awaiting_approval',
                  }
                : item.kind === 'milestone'
                  ? {
                      key: item.milestoneId ?? '',
                      kind: 'milestone',
                      title: item.milestoneTitle ?? item.milestoneId ?? '',
                      status: 'awaiting_acceptance',
                      rmSlug: item.roadmapSlug ?? '',
                    }
                  : {
                      key: item.roadmapSlug ?? '',
                      kind: 'roadmap',
                      title: item.roadmapTitle ?? item.roadmapSlug ?? '',
                      status: 'awaiting_acceptance',
                    },
          ),
      ),
  })
  return useMemo(() => ({ tasks, bugs, flows }), [tasks, bugs, flows])
}

export interface SpecDetailBundle {
  readonly spec: WorkbenchSpecDetailDto
  readonly docs: WorkbenchDocTreeDto | null
  readonly tasks: readonly TaskCard[]
  readonly edges: readonly import('@dsh-forge/lib-api/dto/forge').TaskGraphEdge[]
  readonly criteriaByTask: ReadonlyMap<string, readonly string[]>
  readonly sessionsByTask: ReadonlyMap<string, readonly string[]>
  readonly timeline: import('@dsh-forge/lib-api/dto/forge').ReviewTimelineEntry[]
  readonly checkpointRead:
    | import('@dsh-forge/lib-api/dto/forge').CheckpointReadDto
    | null
}

async function loadSpecDocs(
  handles: WorkbenchHandles | undefined,
  pid: string,
  target: string,
): Promise<WorkbenchDocTreeDto | null> {
  return readViaFace(
    handles?.specs,
    'forgeSpecs.docTree',
    handles?.diag,
    pid,
    async (face) => {
      try {
        return await face.docTree({ projectId: pid, specSlug: target })
      } catch {
        return null
      }
    },
  )
}

async function loadSpecTasks(
  handles: WorkbenchHandles | undefined,
  pid: string,
  target: string,
): Promise<{
  tasks: readonly TaskCard[]
  edges: readonly import('@dsh-forge/lib-api/dto/forge').TaskGraphEdge[]
  criteriaByTask: Map<string, readonly string[]>
  sessionsByTask: Map<string, readonly string[]>
}> {
  const [tasks, edges] = await Promise.all([
    readViaFace(
      handles?.tasks,
      'forgeTasks.list',
      handles?.diag,
      pid,
      async (face) => {
        try {
          return await face.list({ projectId: pid, slug: target })
        } catch {
          return []
        }
      },
    ),
    readViaFace(
      handles?.tasks,
      'forgeTasks.graph',
      handles?.diag,
      pid,
      async (face) => {
        try {
          return await face.graph({ projectId: pid, slug: target })
        } catch {
          return []
        }
      },
    ),
  ])
  // 装配期零 detail：判据与会话 id 直接取 list 行加性字段（与 TaskDetail 同源同形）
  const criteriaByTask = new Map<string, readonly string[]>()
  const sessionsByTask = new Map<string, readonly string[]>()
  for (const task of tasks) {
    if (task.acceptanceCriteria !== undefined) {
      criteriaByTask.set(task.taskId, task.acceptanceCriteria)
    }
    if (task.sessionIds !== undefined) {
      sessionsByTask.set(task.taskId, task.sessionIds)
    }
  }
  return { tasks, edges, criteriaByTask, sessionsByTask }
}

async function loadSpecRetro(
  handles: WorkbenchHandles | undefined,
  pid: string,
  target: string,
): Promise<{
  timeline: import('@dsh-forge/lib-api/dto/forge').ReviewTimelineEntry[]
  checkpointRead:
    | import('@dsh-forge/lib-api/dto/forge').CheckpointReadDto
    | null
}> {
  const [timeline, checkpointRead] = await Promise.all([
    readViaFace(
      handles?.tasks,
      'forgeTasks.reviewTimeline',
      handles?.diag,
      pid,
      async (face) => {
        try {
          return (await face.reviewTimeline({ projectId: pid, slug: target }))
            .entries
        } catch {
          return []
        }
      },
    ),
    readViaFace(
      handles?.tasks,
      'forgeTasks.checkpointRead',
      handles?.diag,
      pid,
      async (face) => {
        try {
          return await face.checkpointRead({ projectId: pid, slug: target })
        } catch {
          return null
        }
      },
    ),
  ])
  return { timeline, checkpointRead }
}

export function useSpecDetailRead(
  handles: WorkbenchHandles | undefined,
  projectId: string | null,
  slug: string | undefined,
  active: boolean,
): BlockRead<SpecDetailBundle | null> {
  return useBlockRead<SpecDetailBundle>({
    service: 'forgeSpecs.detail',
    projectId,
    active: active && slug !== undefined,
    handles,
    followKey: 'specs',
    load: async (pid) => {
      const target = slug ?? ''
      const [spec, docs, taskData, retro] = await Promise.all([
        readViaFace(
          handles?.specs,
          'forgeSpecs.detail',
          handles?.diag,
          pid,
          (face) => face.detail({ projectId: pid, slug: target }),
        ),
        loadSpecDocs(handles, pid, target),
        loadSpecTasks(handles, pid, target),
        loadSpecRetro(handles, pid, target),
      ])
      return {
        spec,
        docs,
        ...taskData,
        ...retro,
      }
    },
  })
}
