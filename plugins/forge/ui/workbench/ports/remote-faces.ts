import type {
  BugWorkbenchQuery,
  GetBugQuery,
  GetBugResponse,
  ListBugsQuery,
} from '@dsh-forge/lib-api/dto/bugs'
import type {
  ReviewReadQuery,
  TaskCard,
  TaskDetail,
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
import type { WorktreeResolveRequest } from '@dsh-forge/lib-api/dto/worktree'
import {
  FORGE_REMOTE_NAMESPACES as FORGE_REMOTE_ALL_NAMESPACES,
  typedNamespaceFaceOf,
  type ForgeNamespace,
  type ForgeNamespaceFaceLike,
  type ForgeTypedRemoteFace,
} from '@dsh-forge/lib-ui/forge-remote-namespaces'
import type { TypertRemoteNamespaceMap } from '@deepseek-ai/dsh-typert-protocol'
import { createForgeRpcCore } from '@dsh-forge/lib-ui/rpc-core'
import type {} from '../../typert-remote-contracts.js' // forge 鍏棌 wire 濂戠害澧炲箍锛氭硾鍨?invokeRemote/streamRemote 鐨?args/杩斿洖鍊兼帹瀵兼簮锛涜皟鐢ㄧ偣浠嶄互 satisfies 瀹夸富濂戠害绫诲瀷鍙岄噸閽変綇
import type {
  BugsReadFace,
  DirsReadFace,
  ProjectsReadFace,
  SpecsReadFace,
  TasksReadFace,
  WorkbenchDirFactRow,
  WorkbenchFollowTick,
} from './workbench-faces.js'

interface FollowFrame {
  readonly seq?: number
}

function tasksListQueryOf(q: {
  projectId: string
  slug?: string
  status?: readonly TaskCard['taskStatus'][]
}): TasksChannelRequests['list'] {
  return {
    projectId: q.projectId,
    ...(q.slug === undefined
      ? {}
      : { source: { kind: 'feature', slug: q.slug } }),
    ...(q.status === undefined ? {} : { statusFilter: [...q.status] }),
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
    .invokeRemote('forgeWorktree', 'resolve', [
      { paths: [path] } satisfies WorktreeResolveRequest,
    ])
    .then((result) => result.resolved[0]?.projectId)
}

export function listRegisteredProjects(): Promise<readonly ProjectSummary[]> {
  return workbenchRpcCore.invokeRemote('forgeProjects', 'list', [])
}

export const DIRS_WIRE_KEY_RENAME: Readonly<
  Record<keyof DirFactRow & string, keyof WorkbenchDirFactRow & string>
> = {
  dirKey: 'dirKey',
  description: 'label',
  dir: 'path',
}

export const DIRS_CLIENT_DERIVED_KEYS: readonly (keyof WorkbenchDirFactRow &
  string)[] = ['reachable']

export async function dirFacts(
  projectId: string,
): Promise<readonly WorkbenchDirFactRow[]> {
  const rows = await workbenchRpcCore.invokeRemote('forgeDirs', 'facts', [
    { projectId } satisfies DirFactsQuery,
  ])
  return rows.map((row) => ({
    dirKey: row.dirKey,
    label: row.description,
    path: row.dir ?? '',
    reachable: row.dir !== null,
  }))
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
      workbenchRpcCore.invokeRemote('forgeSpecs', 'list', [
        q satisfies SpecListQuery,
      ]),
    roadmaps: (q) =>
      workbenchRpcCore.invokeRemote('forgeSpecs', 'roadmaps', [
        q satisfies SpecRoadmapsQuery,
      ]),
    roadmapDetail: (q) =>
      workbenchRpcCore.invokeRemote('forgeSpecs', 'roadmapDetail', [
        q satisfies SpecRoadmapDetailQuery,
      ]),
    milestoneDetail: (q) =>
      workbenchRpcCore.invokeRemote('forgeSpecs', 'milestoneDetail', [
        q satisfies SpecMilestoneDetailQuery,
      ]),
    pendingDecisions: (q) =>
      workbenchRpcCore.invokeRemote('forgeSpecs', 'pendingDecisions', [
        q satisfies SpecPendingDecisionsQuery,
      ]),
    docTree: (q) =>
      workbenchRpcCore.invokeRemote('forgeSpecs', 'docTree', [
        q satisfies SpecDocTreeQuery,
      ]),
    detail: (q) =>
      workbenchRpcCore.invokeRemote('forgeSpecs', 'detail', [
        q satisfies SpecDetailQuery,
      ]),
    follow: (q) =>
      followTicksOf(
        workbenchRpcCore.streamRemote('forgeSpecs', 'follow', [
          q satisfies SpecFollowQuery,
        ]),
      ),
  }
  const tasks: TasksReadFace = {
    list: (q) =>
      workbenchRpcCore.invokeRemoteExplicit<readonly TaskCard[]>(
        'forgeTasks',
        'list',
        [tasksListQueryOf(q) satisfies TasksChannelRequests['list']],
      ),
    graph: async (q) => {
      if (q.slug === undefined)
        throw new Error(
          'forgeTasks/graph: 容器 slug 缺席——宿主 TaskGraphQuery.source 为必填 ContainerRef（fail-loud，不以空串静默空图）',
        )
      const wire = {
        projectId: q.projectId,
        source: { kind: 'feature', slug: q.slug },
      } satisfies TasksChannelRequests['graph']
      const graph = await workbenchRpcCore.invokeRemote('forgeTasks', 'graph', [
        wire,
      ])
      return graph.edges
    },
    reviewTimeline: async (q) => {
      const timeline = await workbenchRpcCore.invokeRemote(
        'forgeTasks',
        'reviewTimeline',
        [q satisfies ReviewReadQuery],
      )
      return { entries: timeline.entries }
    },
    checkpointRead: (q) =>
      workbenchRpcCore.invokeRemote('forgeTasks', 'checkpointRead', [
        q satisfies ReviewReadQuery,
      ]),
    detail: (q) =>
      workbenchRpcCore.invokeRemoteExplicit<TaskDetail>(
        'forgeTasks',
        'detail',
        [
          {
            projectId: q.projectId,
            taskId: q.taskId,
          } satisfies TasksChannelRequests['detail'],
        ],
      ),
    follow: (q) =>
      followTicksOf(
        workbenchRpcCore.streamRemote('forgeTasks', 'follow', [
          q satisfies TasksFollowQuery,
        ]),
      ),
  }
  const bugs: BugsReadFace = {
    workbenchPage: (q) =>
      workbenchRpcCore.invokeRemote('forgeBugs', 'workbenchPage', [
        q satisfies BugWorkbenchQuery,
      ]),
    list: (q) =>
      workbenchRpcCore.invokeRemote('forgeBugs', 'list', [
        q satisfies ListBugsQuery,
      ]),
    get: (q) =>
      workbenchRpcCore.invokeRemoteExplicit<GetBugResponse>(
        'forgeBugs',
        'get',
        [q satisfies GetBugQuery],
      ),
  }
  const projects: ProjectsReadFace = {
    list: () => workbenchRpcCore.invokeRemote('forgeProjects', 'list', []),
  }
  const dirs: DirsReadFace = {
    facts: (projectId) => dirFacts(projectId),
  }
  return { specs, tasks, bugs, projects, dirs }
}
