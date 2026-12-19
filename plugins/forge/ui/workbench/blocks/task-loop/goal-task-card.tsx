// 「目标与任务」卡：卡头左标题与任务条数、右官方 SegmentedControl 三视图切换（AC 连线默认｜DAG｜泳道）；
// 中段三视图主体 GoalTaskBody 为详情页与任务弹窗共用的同一业务组件。
import { useId, useRef, useState } from 'react'
import { useEffect } from 'react'
import type { ReactElement } from 'react'
import {
  SegmentedControl,
  type SegmentedControlOption,
} from '@deepseek-ai/dsh-client-ui-primitives'
import { EmptyState } from '@dsh-forge/lib-ui'
import { BlockCardHeader } from '../../atomic/block-header.js'
import type {
  OpenSessionPort,
  SessionSummaryPort,
} from '../../ports/session-summary.js'
import { TaskDetailModal } from '../../detail/task-detail-modal.js'
import { ensureAcWireLinkStyles } from './ac-links.js'
import { AcWireView } from './ac-wire-view.js'
import { TaskDetailContent } from './task-detail.js'
import type {
  AcWireVariant,
  AcWireGoalView,
  AcWireTaskView,
  GoalTaskView,
  OpenTaskCallback,
  TaskDetailLoader,
  TaskViewBuilder,
} from '../../ports/ac-wire-view-types.js'

const VIEW_OPTIONS: readonly SegmentedControlOption<GoalTaskView>[] = [
  { value: 'wires', label: 'AC 连线' },
  { value: 'dag', label: 'DAG' },
  { value: 'swimlane', label: '泳道' },
]

export interface GoalTaskBodyProps {
  readonly goals: readonly AcWireGoalView[]
  readonly tasks: readonly AcWireTaskView[]
  readonly sessionSummary?: SessionSummaryPort
  readonly openSession?: OpenSessionPort
  /** 任务详情弹窗打开时的按需 detail 取数（装配期零 detail——缺席 = 内容按 list 行视图呈现） */
  readonly loadTaskDetail?: TaskDetailLoader
  /** 详情页 / 任务弹窗变体：连线高亮色与变淡透明度分档（弹窗 .22） */
  readonly variant?: AcWireVariant
  readonly renderDagView?: TaskViewBuilder
  readonly renderSwimlaneView?: TaskViewBuilder
  readonly view: GoalTaskView
  readonly onViewChange?: (view: GoalTaskView) => void
}

const GOAL_CARD_CSS = `
.dswf-wb [data-dswf-goal-task-card] .dswf-wb-block-body { padding: 0 calc(var(--dsw-font-xxs-12-line-height) - var(--dsw-radius-xs)) var(--dsw-radius-sm); }
`

function ensureGoalTaskCardStyles(): void {
  if (typeof document === 'undefined') return
  if (document.querySelector('style[data-dswf-forge-goal-task-card]') !== null)
    return
  const style = document.createElement('style')
  style.setAttribute('data-dswf-forge-goal-task-card', '')
  style.textContent = GOAL_CARD_CSS
  document.head.append(style)
}

/** 任务详情按需 detail 取数面——单源在 ports/ac-wire-view-types.ts（ac-wire 展开与弹窗共用）。 */
export type { TaskDetailLoader } from '../../ports/ac-wire-view-types.js'

/** 弹窗打开时按需取 detail：每 taskId 只取一次（requestedRef 防重入），缺席回落 list 行视图。 */
function useTaskDetailOnOpen(
  detailTask: AcWireTaskView | undefined,
  load: TaskDetailLoader | undefined,
): AcWireTaskView | undefined {
  const [views, setViews] = useState<ReadonlyMap<string, AcWireTaskView>>(
    new Map(),
  )
  const requestedRef = useRef<ReadonlySet<string>>(new Set())
  useEffect(() => {
    const task = detailTask
    if (task === undefined || load === undefined) return
    if (requestedRef.current.has(task.taskKey)) return
    requestedRef.current = new Set(requestedRef.current).add(task.taskKey)
    let disposed = false
    void load(task.taskKey).then((view) => {
      if (disposed || view === undefined) return
      setViews((prev) => new Map(prev).set(task.taskKey, view))
    })
    return () => {
      disposed = true
    }
  }, [detailTask, load])
  if (detailTask === undefined) return undefined
  return views.get(detailTask.taskKey) ?? detailTask
}

export function GoalTaskBody(props: GoalTaskBodyProps): ReactElement {
  const {
    goals,
    tasks,
    sessionSummary,
    openSession,
    loadTaskDetail,
    variant = 'detail',
    renderDagView,
    renderSwimlaneView,
    view,
  } = props
  const [detailTaskKey, setDetailTaskKey] = useState<string | undefined>(
    undefined,
  )
  const openTask: OpenTaskCallback = (taskKey) => {
    setDetailTaskKey(taskKey)
  }
  const detailTask =
    detailTaskKey === undefined
      ? undefined
      : tasks.find((task) => task.taskKey === detailTaskKey)
  const detailTaskView = useTaskDetailOnOpen(detailTask, loadTaskDetail)
  const emptyTasks = tasks.length === 0
  return (
    <>
      <div hidden={view !== 'wires'} data-dswf-goal-pane="wires">
        <AcWireView
          goals={goals}
          tasks={tasks}
          sessionSummary={sessionSummary}
          openSession={openSession}
          variant={variant}
          loadTaskDetail={loadTaskDetail}
        />
      </div>
      <div hidden={view !== 'dag'} data-dswf-goal-pane="dag">
        {emptyTasks ? (
          <EmptyState title="该 Spec 暂无任务" />
        ) : (
          (renderDagView?.(openTask) ?? null)
        )}
      </div>
      <div hidden={view !== 'swimlane'} data-dswf-goal-pane="swimlane">
        {emptyTasks ? (
          <EmptyState title="该 Spec 暂无任务" />
        ) : (
          (renderSwimlaneView?.(openTask) ?? null)
        )}
      </div>
      {detailTask === undefined ? null : (
        <TaskDetailModal
          open
          onClose={() => setDetailTaskKey(undefined)}
          task={detailTask}
          content={
            <TaskDetailContent
              task={detailTaskView ?? detailTask}
              sessionSummary={sessionSummary}
              openSession={openSession}
            />
          }
        />
      )}
    </>
  )
}

export function GoalTaskCard(props: {
  readonly goals: readonly AcWireGoalView[]
  readonly tasks: readonly AcWireTaskView[]
  readonly sessionSummary?: SessionSummaryPort
  readonly openSession?: OpenSessionPort
  readonly loadTaskDetail?: TaskDetailLoader
  readonly variant?: AcWireVariant
  readonly renderDagView?: TaskViewBuilder
  readonly renderSwimlaneView?: TaskViewBuilder
  readonly anchor?: string
}): ReactElement {
  const {
    goals,
    tasks,
    sessionSummary,
    openSession,
    loadTaskDetail,
    variant = 'detail',
    renderDagView,
    renderSwimlaneView,
    anchor,
  } = props
  ensureGoalTaskCardStyles()
  ensureAcWireLinkStyles()
  const [view, setView] = useState<GoalTaskView>('wires')
  const segId = useId()
  return (
    <section className="dswf-wb-block" data-dswf-goal-task-card={anchor ?? ''}>
      <BlockCardHeader
        title="目标与任务"
        count={tasks.length}
        trailing={
          <SegmentedControl<GoalTaskView>
            id={segId}
            value={view}
            options={VIEW_OPTIONS}
            onChange={setView}
            label="目标与任务视图"
          />
        }
      />
      <div className="dswf-wb-block-body" data-dswf-goal-task-view={view}>
        <GoalTaskBody
          goals={goals}
          tasks={tasks}
          sessionSummary={sessionSummary}
          openSession={openSession}
          loadTaskDetail={loadTaskDetail}
          variant={variant}
          renderDagView={renderDagView}
          renderSwimlaneView={renderSwimlaneView}
          view={view}
          onViewChange={setView}
        />
      </div>
    </section>
  )
}
