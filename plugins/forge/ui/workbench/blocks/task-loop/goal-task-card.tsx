// 「目标与任务」卡：卡头左标题与任务条数、右官方 SegmentedControl 三视图切换（AC 连线默认｜DAG｜泳道，外观以官方件为准）；
// 切换仅本地视图态——数据经 props 单向注入，不重新取数。
import { useId, useState } from 'react'
import type { ReactElement, ReactNode } from 'react'
import {
  SegmentedControl,
  type SegmentedControlOption,
} from '@deepseek-ai/dsh-client-ui-primitives'
import { BlockCardHeader } from '../../atomic/block-header.js'
import type {
  OpenSessionPort,
  SessionSummaryPort,
} from '../../ports/session-summary.js'
import { TaskDetailModal } from '../../detail/task-detail-modal.js'
import { ensureAcWireLinkStyles, type AcWireVariant } from './ac-links.js'
import { AcWireView } from './ac-wire-view.js'
import type { AcWireGoalView, AcWireTaskView } from './ac-wire-view-types.js'

export type GoalTaskView = 'wires' | 'dag' | 'swimlane'

export type OpenTaskCallback = (taskKey: string) => void
export type TaskViewBuilder = (openTask: OpenTaskCallback) => ReactNode

const VIEW_OPTIONS: readonly SegmentedControlOption<GoalTaskView>[] = [
  { value: 'wires', label: 'AC 连线' },
  { value: 'dag', label: 'DAG' },
  { value: 'swimlane', label: '泳道' },
]

export interface GoalTaskCardProps {
  readonly goals: readonly AcWireGoalView[]
  readonly tasks: readonly AcWireTaskView[]
  readonly sessionSummary?: SessionSummaryPort
  readonly openSession?: OpenSessionPort
  /** 详情页 / 任务弹窗变体：连线高亮色与变淡透明度分档（弹窗 .22） */
  readonly variant?: AcWireVariant
  readonly renderDagView?: TaskViewBuilder
  readonly renderSwimlaneView?: TaskViewBuilder
  readonly anchor?: string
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

export function GoalTaskCard(props: GoalTaskCardProps): ReactElement {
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
  const [detailTaskKey, setDetailTaskKey] = useState<string | undefined>(
    undefined,
  )
  const segId = useId()
  const openTask: OpenTaskCallback = (taskKey) => {
    setDetailTaskKey(taskKey)
  }
  const detailTask =
    detailTaskKey === undefined
      ? undefined
      : tasks.find((task) => task.taskKey === detailTaskKey)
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
        {/* 三视图常挂载、非激活段 hidden：切换只改显示态，组件状态（收起/钉选）与数据面零重建 */}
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
          {renderDagView?.(openTask) ?? null}
        </div>
        <div hidden={view !== 'swimlane'} data-dswf-goal-pane="swimlane">
          {renderSwimlaneView?.(openTask) ?? null}
        </div>
      </div>
      {detailTask === undefined ? null : (
        <TaskDetailModal
          open
          onClose={() => setDetailTaskKey(undefined)}
          task={detailTask}
          sessionSummary={sessionSummary}
          openSession={openSession}
        />
      )}
    </section>
  )
}
