// AC 连线视图业务组件（目标与任务卡中段·任务弹窗共用）：连线对应关系经 planAcWires 逐次推导（lib 规则单源），
// 执行会话经注入的 SessionSummaryPort 取标题与结束态；断点经容器观测（禁窗口监听），0 宽 = 尚未布局不判窄。
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { ReactElement } from 'react'
import type {
  SessionSummaryPort,
  OpenSessionPort,
} from '../../ports/session-summary.js'
import {
  AcWireLinksLayer,
  ensureAcWireLinkStyles,
  highlightOf,
  type AcWireEndpoint,
  type AcWireVariant,
} from './ac-links.js'
import { AcWireGoalCard, AcWireTaskRow } from './ac-wire-cards.js'
import { measureWires, type WireLink } from './ac-wire-geometry.js'
import { planAcWires } from './ac-wire-model.js'
import { ensureAcWireStyles } from './ac-wire-styles.js'
import type {
  AcWireGoalView,
  AcWireTaskView,
  TaskDetailLoader,
} from '../../ports/ac-wire-view-types.js'

export type {
  AcWireGoalView,
  AcWireTaskView,
} from '../../ports/ac-wire-view-types.js'

const STACK_BREAKPOINT = 900 // 堆叠断点（原型 L787）：宽度经容器观测，禁窗口监听

export interface AcWireViewProps {
  readonly goals: readonly AcWireGoalView[]
  readonly tasks: readonly AcWireTaskView[]
  /** 执行会话概要句柄（缺席 = 会话行显示「会话不可用」——降级显式可读） */
  readonly sessionSummary?: SessionSummaryPort
  readonly openSession?: OpenSessionPort
  readonly variant?: AcWireVariant
  /** 任务详情展开时的按需 detail 取数（装配期零 detail——缺席 = 展开内容按 list 行视图呈现） */
  readonly loadTaskDetail?: TaskDetailLoader
}

function endpointOf(target: EventTarget | null): AcWireEndpoint | null {
  if (!(target instanceof Element)) return null
  const ac = target.closest('[data-dswf-acw-ac]')
  if (ac !== null) {
    return { kind: 'ac', key: ac.getAttribute('data-dswf-acw-ac') ?? '' }
  }
  const task = target.closest('[data-dswf-acw-task]')
  if (task !== null) {
    return { kind: 'task', key: task.getAttribute('data-dswf-acw-task') ?? '' }
  }
  return null
}

function sameEndpoint(
  a: AcWireEndpoint | null,
  b: AcWireEndpoint | null,
): boolean {
  return a?.kind === b?.kind && a?.key === b?.key
}

function initiallyCollapsedGoalKeys(
  goals: readonly AcWireGoalView[],
): ReadonlySet<string> {
  return new Set(
    goals
      .filter((goal) => goal.defaultCollapsed === true || goal.acs.length === 0)
      .map((goal) => goal.goalKey),
  )
}

/** 展开任务详情时按需取 detail：每 taskId 只取一次，缺席回落 list 行视图。 */
function useExpandedTaskViews(
  expandedTasks: ReadonlySet<string>,
  load: TaskDetailLoader | undefined,
): ReadonlyMap<string, AcWireTaskView> {
  const [views, setViews] = useState<ReadonlyMap<string, AcWireTaskView>>(
    new Map(),
  )
  const requestedRef = useRef<ReadonlySet<string>>(new Set())
  useEffect(() => {
    if (load === undefined) return
    for (const key of expandedTasks) {
      if (requestedRef.current.has(key)) continue
      requestedRef.current = new Set(requestedRef.current).add(key)
      void load(key).then((view) => {
        if (view === undefined) return
        setViews((prev) => new Map(prev).set(key, view))
      })
    }
  }, [expandedTasks, load])
  return views
}

export function AcWireView(props: AcWireViewProps): ReactElement {
  const {
    goals,
    tasks,
    sessionSummary,
    openSession,
    variant = 'detail',
    loadTaskDetail,
  } = props
  ensureAcWireStyles()
  ensureAcWireLinkStyles()
  const containerRef = useRef<HTMLDivElement | null>(null)
  const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(() =>
    initiallyCollapsedGoalKeys(goals),
  )
  const [links, setLinks] = useState<readonly WireLink[]>([])
  const [narrow, setNarrow] = useState(false)
  const [hovered, setHovered] = useState<AcWireEndpoint | null>(null)
  const [pinned, setPinned] = useState<AcWireEndpoint | null>(null)
  const [expandedTasks, setExpandedTasks] = useState<ReadonlySet<string>>(
    new Set(),
  )
  const plan = useMemo(() => planAcWires(goals, tasks), [goals, tasks])
  const goalKeyOfAc = useMemo(() => {
    const map = new Map<string, string>()
    for (const goal of plan.goals) {
      for (const ac of goal.acs) map.set(ac.acKey, goal.goalKey)
    }
    return map
  }, [plan])

  useLayoutEffect(() => {
    const container = containerRef.current
    if (container === null) return
    const measure = (): void => {
      setLinks(measureWires(container, collapsed, goalKeyOfAc, plan.edges))
      const width = container.clientWidth
      setNarrow(width > 0 && width < STACK_BREAKPOINT)
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(container)
    return () => observer.disconnect()
  }, [plan, collapsed])

  const toggleGoal = (goalKey: string): void => {
    setCollapsed((prev) => {
      const next = new Set(prev)
      if (next.has(goalKey)) next.delete(goalKey)
      else next.add(goalKey)
      return next
    })
  }

  const toggleTaskExpand = (taskKey: string): void => {
    setExpandedTasks((prev) => {
      const next = new Set(prev)
      if (next.has(taskKey)) next.delete(taskKey)
      else next.add(taskKey)
      return next
    })
  }

  const active = pinned ?? hovered
  const detailViews = useExpandedTaskViews(expandedTasks, loadTaskDetail)
  const highlight = useMemo(
    () => (active === null ? undefined : highlightOf(active, plan.edges)),
    [active, plan],
  )
  const hasActive = highlight !== undefined && highlight.edges.size > 0
  const taskHighlightOf = (taskKey: string): 'active' | 'peer' | undefined => {
    if (highlight === undefined) return undefined
    if (active?.kind === 'task' && active.key === taskKey) return 'active'
    return highlight.taskKeys.has(taskKey) ? 'peer' : undefined
  }

  return (
    <div
      className={hasActive ? 'dswf-acw has-active' : 'dswf-acw'}
      data-dswf-ac-wire=""
      data-dswf-acw-variant={variant}
      data-dswf-acw-narrow={narrow ? '' : undefined}
      ref={containerRef}
      onMouseOver={(event) => {
        const endpoint = endpointOf(event.target)
        if (!sameEndpoint(endpoint, hovered)) setHovered(endpoint)
      }}
      onMouseLeave={() => setHovered(null)}
      onClick={(event) => {
        const endpoint = endpointOf(event.target)
        if (endpoint === null) return
        if (endpoint.kind === 'task') return
        setPinned((prev) => (sameEndpoint(prev, endpoint) ? null : endpoint))
      }}
    >
      {narrow ? null : <AcWireLinksLayer links={links} highlight={highlight} />}
      <div className="dswf-acw-goals" data-dswf-acw-goals="">
        {plan.goals.map((goal, goalIndex) => (
          <AcWireGoalCard
            key={goal.goalKey}
            goal={goal}
            goalIndex={goalIndex}
            collapsed={collapsed.has(goal.goalKey)}
            onToggle={toggleGoal}
            activeAcKey={active?.kind === 'ac' ? active.key : undefined}
            peerAcs={highlight?.acKeys}
          />
        ))}
      </div>
      <AcWireTasksColumn
        plan={plan}
        tasks={tasks}
        sessionSummary={sessionSummary}
        openSession={openSession}
        expandedTasks={expandedTasks}
        detailViews={detailViews}
        onToggleExpand={toggleTaskExpand}
        taskHighlightOf={taskHighlightOf}
      />
    </div>
  )
}

function AcWireTasksColumn(props: {
  readonly plan: ReturnType<typeof planAcWires>
  readonly tasks: readonly AcWireTaskView[]
  readonly sessionSummary: SessionSummaryPort | undefined
  readonly openSession: OpenSessionPort | undefined
  readonly expandedTasks: ReadonlySet<string>
  readonly detailViews: ReadonlyMap<string, AcWireTaskView>
  readonly onToggleExpand: (taskKey: string) => void
  readonly taskHighlightOf: (taskKey: string) => 'active' | 'peer' | undefined
}): ReactElement {
  const {
    plan,
    tasks,
    sessionSummary,
    openSession,
    expandedTasks,
    detailViews,
    onToggleExpand,
    taskHighlightOf,
  } = props
  return (
    <div className="dswf-acw-tasks" data-dswf-acw-tasks="">
      {tasks.length === 0 ? (
        <div className="dswf-acw-empty" data-dswf-acw-empty="">
          该 Spec 暂无任务
        </div>
      ) : (
        plan.tasks.map((taskPlan) => {
          const view = tasks.find((t) => t.taskKey === taskPlan.taskKey)
          if (view === undefined) return null
          return (
            <AcWireTaskRow
              key={view.taskKey}
              view={detailViews.get(view.taskKey) ?? view}
              plan={taskPlan}
              sessionSummary={sessionSummary}
              openSession={openSession}
              highlight={taskHighlightOf(view.taskKey)}
              expanded={expandedTasks.has(view.taskKey)}
              onToggleExpand={onToggleExpand}
            />
          )
        })
      )}
    </div>
  )
}
