import { useEffect, useRef, useState } from 'react'
import type { ReactElement } from 'react'
import type {
  BugCard,
  BugWorkbenchPage,
  BugWorkbenchQuery,
} from '@dsh-forge/lib-api/dto/bugs'
import type {
  AcWireGoalView,
  AcWireTaskView,
  GoalTaskView,
} from '../ports/ac-wire-view-types.js'
import { joinForgeDocPath } from '@dsh-forge/lib-ui/forge-doc-address'
import { WorkbenchFrame } from '../layout/index.js'
import type { ForgeWorkbenchProps } from '../skeleton/slots.js'
import type {
  RoadmapStatusValue,
  SpecStatusValue,
} from '../atomic/status-enum.js'
import { RoadmapBlock } from '../blocks/spec/roadmap-block.js'
import type { RoadmapListItem } from '../blocks/spec/roadmap-model.js'
import { SpecListBlock } from '../blocks/spec/spec-list.js'
import { SpecDetail } from '../blocks/spec/spec-detail.js'
import { AttentionBlock } from '../blocks/attention/attention-block.js'
import type {
  AttentionDomain,
  AttentionDrill,
} from '../blocks/attention/attention-model.js'
import { BugsBlock } from '../blocks/project/bugs-block.js'
import {
  GoalTaskBody,
  GoalTaskCard,
  type TaskDetailLoader,
} from '../blocks/task-loop/goal-task-card.js'
import { DagView } from '../blocks/task-loop/dag-view.js'
import { SwimlaneView } from '../blocks/task-loop/swimlane-view.js'
import { RetroCard } from '../blocks/task-loop/retro-card.js'
import { BugDetailModal } from '../detail/bug-detail-modal.js'
import { MilestoneDetail, RoadmapDetail, TaskModal } from '../detail/index.js'
import type {
  WorkbenchDirFactRow,
  WorkbenchHandles,
  WorkbenchMilestoneDetailDto,
  WorkbenchRoadmapDetailDto,
} from './data/faces.js'
import {
  linkedSpecsHandleOf,
  normalizeProjectId,
  useAttentionDomains,
  useBlockRead,
  useProjectFollow,
  useProjectName,
  useRoadmapItems,
  useSpecDetailRead,
  useSpecItems,
} from './data/hooks.js'
import type { SpecDetailBundle } from './data/hooks.js'
import { readViaFace } from './data/presence.js'
import { BlockShell, scrollContainerOf, scrollToAnchor } from './block-shell.js'
import { HeaderSegment } from './header.js'
import { mainRegionBlocks } from './main.js'
import { PageViewsSegment } from './page-views.js'
import { SessionSlotSegment } from './session.js'

export interface ForgeWorkbenchPageProps extends ForgeWorkbenchProps {
  readonly handles?: WorkbenchHandles
  readonly phase?: import('../layout/index.js').WorkbenchPhase
  readonly stateMessage?: string
  readonly onRetry?: () => void
}

type OverviewView = { readonly kind: 'overview' }
type DetailView = {
  readonly kind: 'detail'
  readonly slug: string
  readonly anchorKey?: string
}
type PageView = OverviewView | DetailView

function goalsViewsOf(
  goals: readonly {
    readonly title: string
    readonly acs: readonly { readonly criterion: string }[]
    readonly defaultCollapsed?: boolean
  }[],
): readonly AcWireGoalView[] {
  const goalNameOf = (title: string, label: string): string =>
    title.startsWith(`${label} `) ? title.slice(label.length + 1) : title
  return goals.map((goal, goalIndex) => ({
    goalKey: `g${goalIndex}`,
    label: `G${goalIndex + 1}`,
    name: goalNameOf(goal.title, `G${goalIndex + 1}`),
    acs: goal.acs.map((ac, acIndex) => ({
      acKey: `g${goalIndex}-a${acIndex}`,
      criterion: ac.criterion,
    })),
    defaultCollapsed: goal.defaultCollapsed,
  }))
}

function tasksViewsOf(
  tasks: readonly {
    readonly taskId: string
    readonly localId: string
    readonly title: string
    readonly taskStatus: string
  }[],
  criteriaByTask: ReadonlyMap<string, readonly string[]>,
  sessionsByTask: ReadonlyMap<string, readonly string[]>,
): readonly AcWireTaskView[] {
  return tasks.map((task) => ({
    taskKey: task.taskId,
    localId: task.localId,
    title: task.title,
    status: task.taskStatus as AcWireTaskView['status'],
    criteria: criteriaByTask.get(task.taskId) ?? [],
    sessionIds: sessionsByTask.get(task.taskId) ?? [],
  }))
}

function detailViewOf(
  detail: import('@dsh-forge/lib-api/dto/forge').TaskDetail,
): AcWireTaskView {
  return {
    taskKey: detail.taskId,
    localId: detail.localId,
    title: detail.title,
    status: detail.taskStatus as AcWireTaskView['status'],
    criteria: detail.acceptanceCriteria ?? [],
    sessionIds: detail.sessions.map((session) => session.sessionId),
  }
}

/** 任务详情弹窗按需 detail 取数（装配期零 detail——只在弹窗打开时调用；失败回落 undefined） */
function taskDetailLoaderOf(
  handles: WorkbenchHandles | undefined,
  projectId: string | null,
  slug: string,
): TaskDetailLoader {
  return (taskId) => {
    const pid = normalizeProjectId(projectId)
    if (handles === undefined || pid === null) {
      return Promise.resolve(undefined)
    }
    return readViaFace(
      handles.tasks,
      'forgeTasks.detail',
      handles.diag,
      pid,
      (face) => face.detail({ projectId: pid, slug, taskId }),
    )
      .then(detailViewOf)
      .catch(() => undefined)
  }
}

function usePageNavigation(): {
  view: PageView
  sentinelRef: React.RefObject<HTMLDivElement>
  openSpec(slug: string, anchorKey?: string): void
  backToOverview(): void
} {
  const [view, setView] = useState<PageView>({ kind: 'overview' })
  const sentinelRef = useRef<HTMLDivElement>(null)
  const savedScrollRef = useRef<number | null>(null)
  const openSpec = (slug: string, anchorKey?: string): void => {
    savedScrollRef.current =
      scrollContainerOf(sentinelRef.current)?.scrollTop ?? 0
    setView({ kind: 'detail', slug, anchorKey })
  }
  const backToOverview = (): void => {
    setView({ kind: 'overview' })
  }
  useEffect(() => {
    if (view.kind !== 'overview' || savedScrollRef.current === null) return
    const container = scrollContainerOf(sentinelRef.current)
    if (container !== null) container.scrollTop = savedScrollRef.current
    savedScrollRef.current = null
  }, [view])
  return { view, sentinelRef, openSpec, backToOverview }
}

function useDirectories(
  handles: WorkbenchHandles | undefined,
  projectId: string | null,
  active: boolean,
): readonly WorkbenchDirFactRow[] | undefined {
  const pid = normalizeProjectId(projectId)
  const [directories, setDirectories] = useState<
    readonly WorkbenchDirFactRow[] | undefined
  >(undefined)
  useEffect(() => {
    if (!active || pid === null) {
      setDirectories(undefined)
      return
    }
    let disposed = false
    void readViaFace(
      handles?.dirs,
      'forgeDirs.facts',
      handles?.diag,
      pid,
      (face) => face.facts(pid),
    )
      .then((rows) => {
        if (!disposed) setDirectories(rows)
      })
      .catch(() => {
        if (!disposed) setDirectories(undefined)
      })
    return () => {
      disposed = true
    }
  }, [handles, pid, active])
  return directories
}

function useBugsLookupRead(
  handles: WorkbenchHandles | undefined,
  projectId: string | null,
  active: boolean,
): ReturnType<typeof useBlockRead<readonly BugCard[]>> {
  return useBlockRead<readonly BugCard[]>({
    service: 'forgeBugs.workbenchPage',
    projectId,
    active,
    handles,
    load: (pid) =>
      readViaFace(
        handles?.bugs,
        'forgeBugs.workbenchPage',
        handles?.diag,
        pid,
        async (face) =>
          (
            await face.workbenchPage({ projectId: pid, limit: 200 })
          ).rows.flatMap((row) => [...row.chain]),
      ),
  })
}

interface RoadmapModalState {
  readonly slug: string
  readonly data: WorkbenchRoadmapDetailDto | null
}

interface MilestoneModalState {
  readonly rmSlug: string
  readonly milestoneId: string
  readonly data: WorkbenchMilestoneDetailDto | null
}

interface BugModalState {
  readonly bug: BugCard | null
  readonly chain: readonly BugCard[]
}

export function useRoadmapModal(
  handles: WorkbenchHandles | undefined,
  projectId: string | null,
): [RoadmapModalState | undefined, (slug: string) => void, () => void] {
  const pid = normalizeProjectId(projectId)
  const [state, setState] = useState<RoadmapModalState | undefined>(undefined)
  const slug = state?.slug ?? null
  useEffect(() => {
    if (slug === null || pid === null) return
    let disposed = false
    void readViaFace(
      handles?.specs,
      'forgeSpecs.roadmapDetail',
      handles?.diag,
      pid,
      (face) => face.roadmapDetail({ projectId: pid, slug }),
    )
      .then((data) => {
        if (!disposed)
          setState((prev) => (prev?.slug === slug ? { slug, data } : prev))
      })
      .catch(() => {
        if (!disposed)
          setState((prev) =>
            prev?.slug === slug ? { slug, data: null } : prev,
          )
      })
    return () => {
      disposed = true
    }
  }, [handles, projectId, slug])
  return [
    state,
    (nextSlug) => setState({ slug: nextSlug, data: null }),
    () => setState(undefined),
  ]
}

export function useMilestoneModal(
  handles: WorkbenchHandles | undefined,
  projectId: string | null,
): [
  MilestoneModalState | undefined,
  (rmSlug: string, milestoneId: string) => void,
  () => void,
] {
  const [state, setState] = useState<MilestoneModalState | undefined>(undefined)
  const pid = normalizeProjectId(projectId)
  useEffect(() => {
    if (state === undefined || pid === null) return
    const { rmSlug, milestoneId } = state
    let disposed = false
    void readViaFace(
      handles?.specs,
      'forgeSpecs.milestoneDetail',
      handles?.diag,
      pid,
      (face) =>
        face.milestoneDetail({
          projectId: pid,
          roadmapSlug: rmSlug,
          milestoneId,
        }),
    )
      .then((data) => {
        if (!disposed)
          setState((prev) =>
            prev !== undefined &&
            prev.rmSlug === rmSlug &&
            prev.milestoneId === milestoneId
              ? { rmSlug, milestoneId, data }
              : prev,
          )
      })
      .catch(() => {
        if (!disposed)
          setState((prev) =>
            prev !== undefined &&
            prev.rmSlug === rmSlug &&
            prev.milestoneId === milestoneId
              ? { rmSlug, milestoneId, data: null }
              : prev,
          )
      })
    return () => {
      disposed = true
    }
  }, [handles, pid, state?.rmSlug, state?.milestoneId])
  return [
    state,
    (rmSlug, milestoneId) => setState({ rmSlug, milestoneId, data: null }),
    () => setState(undefined),
  ]
}

function useBugModal(
  handles: WorkbenchHandles | undefined,
  projectId: string | null,
): [BugModalState | undefined, (bugId: string) => void, () => void] {
  const [bugId, setBugId] = useState<string | undefined>(undefined)
  const [state, setState] = useState<BugModalState | undefined>(undefined)
  const pid = normalizeProjectId(projectId)
  useEffect(() => {
    if (bugId === undefined || pid === null) {
      setState(undefined)
      return
    }
    let disposed = false
    void readViaFace(
      handles?.bugs,
      'forgeBugs.workbenchPage',
      handles?.diag,
      pid,
      (face) => face.workbenchPage({ projectId: pid, limit: 200 }),
    )
      .then((page) => {
        if (disposed) return
        const row = page.rows.find((entry) =>
          entry.chain.some((bug) => bug.bugId === bugId),
        )
        setState(
          row === undefined
            ? { bug: null, chain: [] }
            : {
                bug: row.chain.find((bug) => bug.bugId === bugId) ?? null,
                chain: [...row.chain],
              },
        )
      })
      .catch(() => {
        if (!disposed) setState({ bug: null, chain: [] })
      })
    return () => {
      disposed = true
    }
  }, [handles, pid, bugId])
  return [state, (id) => setBugId(id), () => setBugId(undefined)]
}

function RoadmapModal(props: {
  readonly state: RoadmapModalState | undefined
  readonly onClose: () => void
}): ReactElement | null {
  const state = props.state
  if (state === undefined) return null
  return (
    <RoadmapDetail
      open
      onClose={props.onClose}
      roadmapSlug={state.slug}
      title={state.data?.roadmap.title ?? state.slug}
      status={
        (state.data?.roadmap.roadmapStatus ?? 'pending') as RoadmapStatusValue
      }
      brief={state.data?.roadmap.brief ?? null}
      acs={(state.data?.roadmap.acJson ?? []).map((ac) => ({
        acKey: ac.id,
        criterion: ac.criterion,
      }))}
      milestones={(state.data?.milestones ?? []).map((milestone) => ({
        milestoneId: milestone.id,
        seq: milestone.seq,
        title: milestone.title,
        status: milestone.milestoneStatus as RoadmapStatusValue,
        acEntries: (milestone.acJson ?? []).map((ac) => ({
          acKey: ac.id,
          address: ac.address,
        })),
      }))}
    />
  )
}

function MilestoneModal(props: {
  readonly state: MilestoneModalState | undefined
  readonly onClose: () => void
}): ReactElement | null {
  const state = props.state
  if (state === undefined) return null
  return (
    <MilestoneDetail
      open
      onClose={props.onClose}
      roadmapSlug={state.rmSlug}
      seq={state.data?.milestone.seq ?? 0}
      title={state.data?.milestone.title ?? state.milestoneId}
      status={
        (state.data?.milestone.milestoneStatus ??
          'pending') as RoadmapStatusValue
      }
      acEntries={(state.data?.acAlignment ?? []).map((alignment, index) => ({
        acKey: `m${index}`,
        criterion: alignment.criterion,
        status: alignment.status,
        alignedSpecSlugs:
          alignment.specSlug === undefined ? [] : [alignment.specSlug],
      }))}
      specs={(state.data?.specs ?? []).map((spec) => ({
        slug: spec.slug,
        title: spec.title,
        status: spec.specStatus as SpecStatusValue,
        hasGoalAcs: spec.goals.some((goal) => goal.acs.length > 0),
      }))}
    />
  )
}

function TaskDialog(props: {
  readonly handles: WorkbenchHandles | undefined
  readonly projectId: string | null
  readonly slug: string | undefined
  readonly specTitle: string | undefined
  readonly bundle: SpecDetailBundle | null
  readonly onClose: () => void
}): ReactElement | null {
  if (props.slug === undefined) return null
  const bundle = props.bundle
  const loadTaskDetail = taskDetailLoaderOf(
    props.handles,
    props.projectId,
    props.slug,
  )
  return (
    <TaskModal
      open
      onClose={props.onClose}
      specSlug={props.slug}
      specTitle={props.specTitle ?? props.slug}
      tasks={
        bundle === null
          ? []
          : tasksViewsOf(
              bundle.tasks,
              bundle.criteriaByTask,
              bundle.sessionsByTask,
            )
      }
      renderBody={(bodyView, onViewChange) => (
        <GoalTaskBody
          goals={bundle === null ? [] : goalsViewsOf(bundle.spec.goals)}
          tasks={
            bundle === null
              ? []
              : tasksViewsOf(
                  bundle.tasks,
                  bundle.criteriaByTask,
                  bundle.sessionsByTask,
                )
          }
          sessionSummary={props.handles?.sessionSummary}
          variant="modal"
          view={bodyView}
          onViewChange={onViewChange}
          loadTaskDetail={loadTaskDetail}
          renderDagView={(openTask) =>
            bundle === null ? null : (
              <DagView
                cards={bundle.tasks}
                edges={bundle.edges}
                onOpenTask={openTask}
              />
            )
          }
          renderSwimlaneView={(openTask) =>
            bundle === null ? null : (
              <SwimlaneView cards={bundle.tasks} onOpenTask={openTask} />
            )
          }
        />
      )}
    />
  )
}

function BugModal(props: {
  readonly state: BugModalState | undefined
  readonly onClose: () => void
}): ReactElement | null {
  const state = props.state
  if (state === undefined || state.bug === null) return null
  return (
    <BugDetailModal
      open
      onClose={props.onClose}
      bug={state.bug}
      chain={state.chain}
    />
  )
}

function onOpenDocOf(
  handles: WorkbenchHandles | undefined,
  projectId: string | null,
  onError: (message: string | undefined) => void,
): ((relPath: string) => void) | undefined {
  if (handles === undefined || handles.openDocument === undefined) {
    return undefined
  }
  const pid = normalizeProjectId(projectId)
  if (pid === null) return undefined
  const { openDocument } = handles
  return (relPath) => {
    onError(undefined)
    void (async (): Promise<void> => {
      const sessionId = handles.onScreenSessionId?.() ?? ''
      const rows = await readViaFace(
        handles.dirs,
        'forgeDirs.facts',
        handles.diag,
        pid,
        (face) => face.facts(pid),
      )
      const forgeDir = rows.find((row) => row.dirKey === 'forgeDir')?.path ?? ''
      if (forgeDir === '')
        throw new Error(`forgeDirs facts forgeDir 行缺席（projectId=${pid}）`)
      openDocument.openDocument({
        sessionId,
        path: joinForgeDocPath(forgeDir, relPath),
      })
    })().catch((error) => {
      const reason = error instanceof Error ? error.message : String(error)
      handles.diag({
        event: 'forge-workbench.open-doc-failed',
        level: 'warn',
        message: `关联文档打开失败：${reason}`,
        projectId: pid,
      })
      onError(`文档打开失败：${reason}`)
    })
  }
}

function DetailViewContent(props: {
  readonly handles: WorkbenchHandles | undefined
  readonly projectId: string | null
  readonly slug: string
  readonly bundle: SpecDetailBundle | null
  readonly unavailable: boolean
}): ReactElement | null {
  const bundle = props.bundle
  const [docOpenError, setDocOpenError] = useState<string | undefined>(
    undefined,
  )
  if (props.unavailable || bundle === null) return null
  return (
    <>
      {docOpenError === undefined ? null : (
        <div role="alert" data-dswf-doc-open-error="">
          {docOpenError}
        </div>
      )}
      <SpecDetail
        basic={{
          title: bundle.spec.title,
          slug: bundle.spec.slug,
          roadmap: bundle.spec.milestone?.roadmapTitle,
          milestone: bundle.spec.milestone?.title,
          status: bundle.spec.specStatus as SpecStatusValue,
          tiers: bundle.spec.tiers,
          acCount: bundle.spec.acCount,
          createdAt: bundle.spec.createdAt,
          updatedAt: bundle.spec.updatedAt,
          docs: bundle.docs ?? undefined,
          onOpenDoc: onOpenDocOf(
            props.handles,
            props.projectId,
            setDocOpenError,
          ),
        }}
        goalsTasks={
          <GoalTaskCard
            goals={goalsViewsOf(bundle.spec.goals)}
            tasks={tasksViewsOf(
              bundle.tasks,
              bundle.criteriaByTask,
              bundle.sessionsByTask,
            )}
            sessionSummary={props.handles?.sessionSummary}
            variant="detail"
            loadTaskDetail={taskDetailLoaderOf(
              props.handles,
              props.projectId,
              props.slug,
            )}
            renderDagView={(openTask) => (
              <DagView
                cards={bundle.tasks}
                edges={bundle.edges}
                onOpenTask={openTask}
              />
            )}
            renderSwimlaneView={(openTask) => (
              <SwimlaneView cards={bundle.tasks} onOpenTask={openTask} />
            )}
          />
        }
        review={
          bundle.checkpointRead === undefined ||
          bundle.checkpointRead === null ? undefined : (
            <RetroCard
              slug={props.slug}
              timeline={bundle.timeline}
              read={bundle.checkpointRead}
            />
          )
        }
      />
    </>
  )
}

interface OverviewBlockProps {
  readonly handles: WorkbenchHandles | undefined
  readonly projectId: string | null
  readonly active: boolean
  readonly roadmaps: ReturnType<typeof useRoadmapItems>
  readonly specs: ReturnType<typeof useSpecItems>
  readonly attention: ReturnType<typeof useAttentionDomains>
  readonly bugs: ReturnType<typeof useBugsLookupRead>
  readonly slugByMilestone: ReadonlyMap<string, string>
  readonly openSpec: (slug: string, anchorKey?: string) => void
  readonly openTasks: (slug: string) => void
  readonly onDrill: (drill: AttentionDrill) => void
  readonly openRoadmap: (slug: string) => void
  readonly openMilestone: (rmSlug: string, milestoneId: string) => void
  readonly openBug: (bugId: string) => void
}

function slugMapOf(
  roadmaps: readonly RoadmapListItem[] | null | undefined,
): ReadonlyMap<string, string> {
  const slugByMilestone = new Map<string, string>()
  for (const roadmap of roadmaps ?? []) {
    for (const milestone of roadmap.milestones) {
      slugByMilestone.set(milestone.milestoneId, roadmap.slug)
    }
  }
  return slugByMilestone
}

interface DrillOpeners {
  openRoadmap(slug: string): void
  openMilestone(rmSlug: string, milestoneId: string): void
  openBug(bugId: string): void
}

function drillOpenerOf(
  openers: DrillOpeners,
  openSpec: (slug: string, anchorKey?: string) => void,
): (drill: AttentionDrill) => void {
  return (drill: AttentionDrill): void => {
    if (drill.kind === 'bug') openers.openBug(drill.bugId)
    else if (drill.kind === 'roadmap') openers.openRoadmap(drill.rmSlug)
    else if (drill.kind === 'milestone')
      openers.openMilestone(drill.rmSlug, drill.key)
    else openSpec(drill.slug, drill.anchorKey)
  }
}

function roadmapSpecsNodes(props: OverviewBlockProps): {
  readonly roadmap: ReactElement
  readonly specs: ReactElement
} {
  const shell = (
    unavailable: boolean,
    title: string,
    retry: () => void,
    content: ReactElement,
  ): ReactElement => (
    <BlockShell unavailable={unavailable} title={title} onRetry={retry}>
      {content}
    </BlockShell>
  )
  return {
    roadmap: shell(
      props.roadmaps.phase === 'unavailable',
      'Roadmap 全景',
      props.roadmaps.retry,
      <RoadmapBlock
        loading={props.roadmaps.loading}
        roadmaps={props.roadmaps.data ?? []}
        linkedSpecs={linkedSpecsHandleOf(
          props.handles,
          props.projectId,
          props.slugByMilestone,
        )}
        onOpenRoadmap={props.openRoadmap}
        onOpenMilestone={props.openMilestone}
        onOpenSpec={props.openSpec}
      />,
    ),
    specs: shell(
      props.specs.phase === 'unavailable',
      'Spec 列表',
      props.specs.retry,
      <SpecListBlock
        loading={props.specs.loading}
        specs={props.specs.data ?? []}
        onOpenSpec={props.openSpec}
        onOpenTasks={props.openTasks}
      />,
    ),
  }
}

export function bugsPageReadOf(
  handles: Pick<WorkbenchHandles, 'bugs' | 'diag'> | undefined,
  projectId: string | null,
): (query: BugWorkbenchQuery) => Promise<BugWorkbenchPage> {
  return (query) => {
    const pid = normalizeProjectId(projectId)
    if (pid === null) {
      return Promise.reject(new Error('projectId 未就绪——缺陷块降级为不可用态'))
    }
    return readViaFace(
      handles?.bugs,
      'forgeBugs.workbenchPage',
      handles?.diag,
      pid,
      (face) => face.workbenchPage({ ...query, projectId: pid }),
    )
  }
}

function attentionBugsNodes(props: OverviewBlockProps): {
  readonly attention: ReactElement
  readonly bugs: ReactElement
} {
  return {
    attention: (
      <BlockShell unavailable={false} title="需关注">
        <AttentionBlock
          loading={
            props.attention.tasks.loading ||
            props.attention.bugs.loading ||
            props.attention.flows.loading
          }
          tasks={{
            phase:
              props.attention.tasks.phase === 'unavailable'
                ? 'unavailable'
                : 'ready',
            items: props.attention.tasks.data ?? [],
          }}
          bugs={{
            phase:
              props.attention.bugs.phase === 'unavailable'
                ? 'unavailable'
                : 'ready',
            items: props.attention.bugs.data ?? [],
          }}
          flows={{
            phase:
              props.attention.flows.phase === 'unavailable'
                ? 'unavailable'
                : 'ready',
            items: props.attention.flows.data ?? [],
          }}
          onRetryDomain={(domain: AttentionDomain) =>
            (
              ({
                tasks: props.attention.tasks,
                bugs: props.attention.bugs,
                flows: props.attention.flows,
              }) as const
            )[domain].retry()
          }
          onDrill={props.onDrill}
        />
      </BlockShell>
    ),
    bugs: (
      <BlockShell
        unavailable={props.bugs.phase === 'unavailable'}
        title="缺陷"
        onRetry={props.bugs.retry}
      >
        <BugsBlock
          loading={props.bugs.loading}
          projectId={props.projectId ?? ''}
          active={props.active}
          readPage={bugsPageReadOf(props.handles, props.projectId)}
          onOpenBug={props.openBug}
        />
      </BlockShell>
    ),
  }
}

interface PageShellProps {
  readonly pageProps: ForgeWorkbenchPageProps
  readonly blocks: readonly import('../layout/index.js').WorkbenchBlockSpec[]
  readonly projectName: string | null
  readonly directories: readonly WorkbenchDirFactRow[] | undefined
  readonly view: PageView
  readonly sentinelRef: React.RefObject<HTMLDivElement>
  readonly backToOverview: () => void
  readonly detailTitle: string
  readonly detailOwnership: string
  readonly detailNode: ReactElement | null
  readonly overlay: ReactElement
}

function PageShell(props: PageShellProps): ReactElement {
  const { view } = props
  return (
    <WorkbenchFrame
      {...props.pageProps}
      blocks={props.blocks}
      slots={{
        header: (
          <HeaderSegment
            projectName={props.projectName ?? undefined}
            directories={props.directories}
            spec={
              view.kind === 'detail'
                ? {
                    slug: view.slug,
                    title: props.detailTitle,
                    ownership: props.detailOwnership,
                  }
                : undefined
            }
            onBackToOverview={
              view.kind === 'detail' ? props.backToOverview : undefined
            }
          />
        ),
        main: null,
        pageViews: (
          <PageViewsSegment
            overview={
              view.kind === 'overview' ? <div ref={props.sentinelRef} /> : null
            }
            detail={view.kind === 'detail' ? props.detailNode : null}
          />
        ),
        session: (
          <SessionSlotSegment conversation={props.pageProps.conversation} />
        ),
        overlay: props.overlay,
      }}
    />
  )
}

interface PageOverviewData {
  readonly projectId: string | null
  readonly projectName: string | null
  readonly navigation: ReturnType<typeof usePageNavigation>
  readonly roadmaps: ReturnType<typeof useRoadmapItems>
  readonly specs: ReturnType<typeof useSpecItems>
  readonly attention: ReturnType<typeof useAttentionDomains>
  readonly bugs: ReturnType<typeof useBugsLookupRead>
  readonly directories: readonly WorkbenchDirFactRow[] | undefined
}

function usePageOverviewData(
  handles: WorkbenchHandles | undefined,
  active: boolean,
): PageOverviewData {
  const projectId = useProjectFollow(handles?.projectFollow, active)
  const projectName = useProjectName(handles, projectId, active)
  const navigation = usePageNavigation()
  return {
    projectId,
    projectName,
    navigation,
    roadmaps: useRoadmapItems(handles, projectId, active),
    specs: useSpecItems(handles, projectId, active),
    attention: useAttentionDomains(handles, projectId, active),
    bugs: useBugsLookupRead(handles, projectId, active),
    directories: useDirectories(handles, projectId, active),
  }
}

interface PageModalData {
  readonly roadmapModal: RoadmapModalState | undefined
  readonly openRoadmap: (slug: string) => void
  readonly closeRoadmap: () => void
  readonly milestoneModal: MilestoneModalState | undefined
  readonly openMilestone: (rmSlug: string, milestoneId: string) => void
  readonly closeMilestone: () => void
  readonly bugModal: BugModalState | undefined
  readonly openBug: (bugId: string) => void
  readonly closeBug: () => void
  readonly tasksModalSlug: string | undefined
  readonly setTasksModalSlug: (slug: string | undefined) => void
  readonly modalTasks: ReturnType<typeof useSpecDetailRead>
  readonly taskView: GoalTaskView
  readonly setTaskView: (view: GoalTaskView) => void
}

function usePageModals(
  handles: WorkbenchHandles | undefined,
  projectId: string | null,
  active: boolean,
): PageModalData {
  const [roadmapModal, openRoadmap, closeRoadmap] = useRoadmapModal(
    handles,
    projectId,
  )
  const [milestoneModal, openMilestone, closeMilestone] = useMilestoneModal(
    handles,
    projectId,
  )
  const [bugModal, openBug, closeBug] = useBugModal(handles, projectId)
  const [tasksModalSlug, setTasksModalSlug] = useState<string | undefined>(
    undefined,
  )
  const modalTasks = useSpecDetailRead(
    handles,
    projectId,
    tasksModalSlug,
    active,
  )
  const [taskView, setTaskView] = useState<GoalTaskView>('wires')
  return {
    roadmapModal,
    openRoadmap,
    closeRoadmap,
    milestoneModal,
    openMilestone,
    closeMilestone,
    bugModal,
    openBug,
    closeBug,
    tasksModalSlug,
    setTasksModalSlug,
    modalTasks,
    taskView,
    setTaskView,
  }
}

export function ForgeWorkbenchPage(
  props: ForgeWorkbenchPageProps,
): ReactElement {
  const handles = props.handles
  const active = props.active
  const page = usePageOverviewData(handles, active)
  const { view, sentinelRef, openSpec, backToOverview } = page.navigation
  const detailSlug = view.kind === 'detail' ? view.slug : undefined
  const detail = useSpecDetailRead(handles, page.projectId, detailSlug, active)
  const modals = usePageModals(handles, page.projectId, active)
  useEffect(() => {
    if (
      view.kind !== 'detail' ||
      view.anchorKey === undefined ||
      detail.phase !== 'ready'
    ) {
      return
    }
    scrollToAnchor(scrollContainerOf(sentinelRef.current), view.anchorKey)
  }, [view, detail.phase, sentinelRef])
  const onDrill = drillOpenerOf(modals, openSpec)
  const slugByMilestone = slugMapOf(page.roadmaps.data)
  const overviewProps: OverviewBlockProps = {
    handles,
    projectId: page.projectId,
    active,
    roadmaps: page.roadmaps,
    specs: page.specs,
    attention: page.attention,
    bugs: page.bugs,
    slugByMilestone,
    openSpec,
    openTasks: (slug) => {
      modals.setTaskView('wires')
      modals.setTasksModalSlug(slug)
    },
    onDrill,
    openRoadmap: modals.openRoadmap,
    openMilestone: modals.openMilestone,
    openBug: modals.openBug,
  }
  const overviewNodes = roadmapSpecsNodes(overviewProps)
  const tailNodes = attentionBugsNodes(overviewProps)
  const detailSpecTitle =
    detail.data?.spec.title ??
    page.specs.data?.find((spec) => spec.slug === detailSlug)?.title ??
    detailSlug ??
    ''
  const detailOwnership =
    detail.data?.spec.milestone === undefined
      ? '未挂里程碑'
      : `${detail.data.spec.milestone.roadmapTitle} › ${detail.data.spec.milestone.title}`
  return (
    <PageShell
      pageProps={props}
      blocks={
        view.kind === 'overview'
          ? mainRegionBlocks({
              roadmap: overviewNodes.roadmap,
              specs: overviewNodes.specs,
              attention: tailNodes.attention,
              bugs: tailNodes.bugs,
            })
          : []
      }
      projectName={page.projectName}
      directories={page.directories}
      view={view}
      sentinelRef={sentinelRef}
      backToOverview={backToOverview}
      detailTitle={detailSpecTitle}
      detailOwnership={detailOwnership}
      detailNode={
        view.kind === 'detail' && detailSlug !== undefined ? (
          <DetailViewContent
            handles={handles}
            projectId={page.projectId}
            slug={detailSlug}
            bundle={detail.data}
            unavailable={detail.phase === 'unavailable'}
          />
        ) : null
      }
      overlay={
        <>
          <RoadmapModal
            state={modals.roadmapModal}
            onClose={modals.closeRoadmap}
          />
          <MilestoneModal
            state={modals.milestoneModal}
            onClose={modals.closeMilestone}
          />
          <TaskDialog
            handles={handles}
            projectId={page.projectId}
            slug={modals.tasksModalSlug}
            specTitle={
              page.specs.data?.find(
                (spec) => spec.slug === modals.tasksModalSlug,
              )?.title
            }
            bundle={modals.modalTasks.data}
            onClose={() => modals.setTasksModalSlug(undefined)}
          />
          <BugModal state={modals.bugModal} onClose={modals.closeBug} />
        </>
      }
    />
  )
}
