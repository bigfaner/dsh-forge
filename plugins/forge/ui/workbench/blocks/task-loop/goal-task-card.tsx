// 「目标与任务」卡：卡头左标题与任务条数、右官方 SegmentedControl 三视图切换（AC 连线默认｜DAG｜泳道）；
// 中段三视图主体 GoalTaskBody 为详情页与任务弹窗共用的同一业务组件。
import { useId, useState } from 'react'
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

export function GoalTaskBody(props: GoalTaskBodyProps): ReactElement {
  const {
    goals,
    tasks,
    sessionSummary,
    openSession,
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
              task={detailTask}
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
