import type { BugCard, BugWorkbenchPage } from '@dsh-forge/lib-api/dto/bugs'
import type {
  CheckpointReadDto,
  ReviewTimelineEntry,
  TaskCard,
  TaskGraphEdge,
  TaskDetail,
} from '@dsh-forge/lib-api/dto/forge'
import type { DirFactRow, ProjectSummary } from '@dsh-forge/lib-api/dto/project'
import type {
  WorktreeResolveRequest,
  WorktreeResolveResult,
} from '@dsh-forge/lib-api/dto/worktree'
import {
  FORGE_REMOTE_NAMESPACES as FORGE_REMOTE_ALL_NAMESPACES,
  typedNamespaceFaceOf,
  type ForgeNamespace,
  type ForgeNamespaceFaceLike,
  type ForgeTypedRemoteFace,
} from '@dsh-forge/lib-ui/forge-remote-namespaces'
import type { TypertRemoteNamespaceMap } from '@deepseek-ai/dsh-typert-protocol'
import { createForgeRpcCore } from '@dsh-forge/lib-ui/rpc-core'
import type {
  BugsReadFace,
  DirsReadFace,
  ProjectsReadFace,
  SpecsReadFace,
  TasksReadFace,
  WorkbenchDirFactRow,
  WorkbenchDocTreeDto,
  WorkbenchFollowTick,
  WorkbenchMilestoneDetailDto,
  WorkbenchPendingDecisionDto,
  WorkbenchRoadmapDetailDto,
  WorkbenchRoadmapRowDto,
  WorkbenchSpecCardDto,
  WorkbenchSpecDetailDto,
} from './workbench-faces.js'

interface TaskGraphHostDto {
  readonly edges: readonly TaskGraphEdge[]
}

interface ReviewTimelineHostDto {
  readonly entries: ReviewTimelineEntry[]
}

interface FollowFrame {
  readonly seq?: number
}

function tasksListQueryOf(q: { projectId: string; slug?: string }): {
  projectId: string
  source?: { kind: 'feature'; slug: string }
} {
  return q.slug === undefined
    ? { projectId: q.projectId }
    : {
        projectId: q.projectId,
        source: { kind: 'feature', slug: q.slug },
      }
}

export type WorkbenchRemoteFace = {
  readonly forgeSpecs?: ForgeNamespaceFaceLike
  readonly forgeTasks?: ForgeNamespaceFaceLike
  readonly forgeBugs?: ForgeNamespaceFaceLike
  readonly forgeProjects?: ForgeNamespaceFaceLike
  readonly forgeDirs?: ForgeNamespaceFaceLike
  readonly forgeWorktree?: ForgeNamespaceFaceLike
}

const WORKBENCH_NAMESPACES: readonly ForgeNamespace[] =
  FORGE_REMOTE_ALL_NAMESPACES.filter(
    (ns): ns is ForgeNamespace => ns !== 'forgeKnowledge',
  )

export const WORKBENCH_REMOTE_FACE_ANCHOR_KEY =
  '__dsh-forge-workbench-remote-face'

export const WORKBENCH_REMOTE_MOUNT_SETTLED_ANCHOR_KEY =
  '__dsh-forge-workbench-remote-mount-settled'

const workbenchRpcCore = createForgeRpcCore<WorkbenchRemoteFace>({
  faceAnchorKey: WORKBENCH_REMOTE_FACE_ANCHOR_KEY,
  mountSettledAnchorKey: WORKBENCH_REMOTE_MOUNT_SETTLED_ANCHOR_KEY,
  logPrefix: 'dsh-forge forge workbench client',
})

export function installWorkbenchRemoteFace(
  resolver: () => WorkbenchRemoteFace | undefined,
  onDiag?: (line: string) => void,
): void {
  workbenchRpcCore.installForgeRemoteFace(resolver, onDiag)
}

export interface ForgeRemoteFaceSource {
  readonly remote?: ForgeRemoteFaceHolder | string | null
}

type ForgeRemoteFaceHolder =
  | ForgeTypedRemoteFace
  | {
      readonly namespaces?: ForgeTypedRemoteFace | ForgeRemoteNamespaceMapShape
    }
  | ForgeRemoteNamespaceView

type ForgeRemoteNamespaceMapShape = ReadonlyMap<
  string,
  { readonly service: ForgeNamespaceFaceLike }
>

type ForgeRemoteNamespaceView = {
  [K in keyof TypertRemoteNamespaceMap & ForgeNamespace]?: {
    [M in keyof TypertRemoteNamespaceMap[K] &
      string]?: TypertRemoteNamespaceMap[K][M]
  }
}

export function workbenchFaceOf(
  fiberCtx: ForgeRemoteFaceSource,
): WorkbenchRemoteFace | undefined {
  const remote = fiberCtx.remote
  if (remote === undefined || remote === null || typeof remote !== 'object')
    return undefined
  try {
    const holder = remote as ForgeTypedRemoteFace
    const normalized: { [ns in ForgeNamespace]?: ForgeNamespaceFaceLike } = {}
    for (const ns of WORKBENCH_NAMESPACES) {
      const nsFace = typedNamespaceFaceOf(holder, ns)
      if (nsFace !== undefined) normalized[ns] = nsFace
    }
    if (Object.keys(normalized).length === 0) return undefined
    return normalized satisfies WorkbenchRemoteFace
  } catch {
    return undefined
  }
}

export function resolveProjectByPath(
  path: string,
): Promise<string | undefined> {
  return workbenchRpcCore
    .invokeRemote<WorktreeResolveResult>('forgeWorktree', 'resolve', [
      { paths: [path] } satisfies WorktreeResolveRequest,
    ])
    .then((result) => result.resolved[0]?.projectId)
}

export function listRegisteredProjects(): Promise<readonly ProjectSummary[]> {
  return workbenchRpcCore.invokeRemote<readonly ProjectSummary[]>(
    'forgeProjects',
    'list',
    [],
  )
}

export function dirFacts(
  projectId: string,
): Promise<readonly WorkbenchDirFactRow[]> {
  return workbenchRpcCore
    .invokeRemote<readonly DirFactRow[]>('forgeDirs', 'facts', [{ projectId }])
    .then((rows) =>
      rows.map((row) => ({
        label: row.description,
        path: row.dir ?? '',
        reachable: row.dir !== null,
      })),
    )
}

function followTicksOf(
  stream: AsyncIterable<FollowFrame>,
): AsyncIterable<WorkbenchFollowTick> {
  return (async function* () {
    for await (const frame of stream) {
      yield frame.seq === undefined ? {} : { seq: frame.seq }
    }
  })()
}

export function createWorkbenchReadFaces(): {
  readonly specs: SpecsReadFace
  readonly tasks: TasksReadFace
  readonly bugs: BugsReadFace
  readonly projects: ProjectsReadFace
  readonly dirs: DirsReadFace
} {
  const specs: SpecsReadFace = {
    list: (q) =>
      workbenchRpcCore.invokeRemote<readonly WorkbenchSpecCardDto[]>(
        'forgeSpecs',
        'list',
        [q],
      ),
    roadmaps: (q) =>
      workbenchRpcCore.invokeRemote<readonly WorkbenchRoadmapRowDto[]>(
        'forgeSpecs',
        'roadmaps',
        [q],
      ),
    roadmapDetail: (q) =>
      workbenchRpcCore.invokeRemote<WorkbenchRoadmapDetailDto>(
        'forgeSpecs',
        'roadmapDetail',
        [q],
      ),
    milestoneDetail: (q) =>
      workbenchRpcCore.invokeRemote<WorkbenchMilestoneDetailDto>(
        'forgeSpecs',
        'milestoneDetail',
        [q],
      ),
    pendingDecisions: (q) =>
      workbenchRpcCore.invokeRemote<readonly WorkbenchPendingDecisionDto[]>(
        'forgeSpecs',
        'pendingDecisions',
        [q],
      ),
    docTree: (q) =>
      workbenchRpcCore.invokeRemote<WorkbenchDocTreeDto>(
        'forgeSpecs',
        'docTree',
        [q],
      ),
    detail: (q) =>
      workbenchRpcCore.invokeRemote<WorkbenchSpecDetailDto>(
        'forgeSpecs',
        'detail',
        [q],
      ),
    follow: (q) =>
      followTicksOf(
        workbenchRpcCore.streamRemote<FollowFrame>('forgeSpecs', 'follow', [q]),
      ),
  }
  const tasks: TasksReadFace = {
    list: (q) =>
      workbenchRpcCore.invokeRemote<readonly TaskCard[]>('forgeTasks', 'list', [
        tasksListQueryOf(q),
      ]),
    graph: async (q) =>
      (
        await workbenchRpcCore.invokeRemote<TaskGraphHostDto>(
          'forgeTasks',
          'graph',
          [
            {
              projectId: q.projectId,
              source: { kind: 'feature', slug: q.slug ?? '' },
            },
          ],
        )
      ).edges,
    reviewTimeline: async (q) => ({
      entries: (
        await workbenchRpcCore.invokeRemote<ReviewTimelineHostDto>(
          'forgeTasks',
          'reviewTimeline',
          [q],
        )
      ).entries,
    }),
    checkpointRead: (q) =>
      workbenchRpcCore.invokeRemote<CheckpointReadDto>(
        'forgeTasks',
        'checkpointRead',
        [q],
      ),
    detail: (q) =>
      workbenchRpcCore.invokeRemote<TaskDetail>('forgeTasks', 'detail', [q]),
    follow: (q) =>
      followTicksOf(
        workbenchRpcCore.streamRemote<FollowFrame>('forgeTasks', 'follow', [q]),
      ),
  }
  const bugs: BugsReadFace = {
    workbenchPage: (q) =>
      workbenchRpcCore.invokeRemote<BugWorkbenchPage>(
        'forgeBugs',
        'workbenchPage',
        [q],
      ),
    list: (q) =>
      workbenchRpcCore.invokeRemote<BugCard[]>('forgeBugs', 'list', [q]),
  }
  const projects: ProjectsReadFace = {
    list: () =>
      workbenchRpcCore.invokeRemote<
        readonly { readonly id: string; readonly name: string }[]
      >('forgeProjects', 'list', []),
  }
  const dirs: DirsReadFace = {
    facts: (projectId) => dirFacts(projectId),
  }
  return { specs, tasks, bugs, projects, dirs }
}
