// 目标卡与任务卡子组件：目标卡「目标：」+ 编号名称（可收起，收起时连线从卡头锚点出发）；
// 任务行两行——首行「任务：」+ 编号标题 + 状态胶囊 + AC 条数，次行执行会话；不重复阻塞徽标、无 AC 编号标签。
import type { ReactElement, ReactNode } from 'react'
import { TASK_STATUS_LABELS, type TaskStatus } from '@dsh-forge/lib-api/labels'
import { StatusChip } from '../../atomic/status-chip.js'
import type { WorkbenchStatusTone } from '../../atomic/status-tone.js'
import type {
  OpenSessionPort,
  SessionSummaryPort,
} from '../../ports/session-summary.js'
import { TaskDetailContent } from './task-detail.js'
import type { AcWireGoalPlan, AcWireTaskPlan } from './ac-wire-model.js'
import type { AcWireTaskView } from '../../ports/ac-wire-view-types.js'

function taskStatusToneOf(status: TaskStatus): WorkbenchStatusTone {
  switch (status) {
    case 'completed':
      return 'done'
    case 'blocked':
    case 'rejected':
    case 'interrupted':
      return 'blocked'
    case 'in_progress':
      return 'ongoing'
    case 'pending':
      return 'todo'
    default:
      return 'neutral'
  }
}

function sessionLineOf(
  sessionId: string,
  sessionSummary: SessionSummaryPort | undefined,
): ReactNode {
  const summary = sessionSummary?.summaryOf(sessionId)
  if (summary === undefined) {
    return (
      <span className="is-muted" key={sessionId}>
        会话不可用
      </span>
    )
  }
  if (summary.ended) {
    return (
      <span className="is-muted" key={sessionId}>
        {`会话已结束 · ${summary.title}`}
      </span>
    )
  }
  return (
    <span className="dswf-acw-sess" key={sessionId}>
      <span className="dswf-acw-sess-link">{`◈ ${summary.title}`}</span>
    </span>
  )
}

export function AcWireGoalCard(props: {
  readonly goal: AcWireGoalPlan
  readonly goalIndex: number
  readonly collapsed: boolean
  readonly onToggle: (goalKey: string) => void
  readonly activeAcKey?: string
  readonly peerAcs?: ReadonlySet<string>
}): ReactElement {
  const { goal, goalIndex, collapsed, onToggle, activeAcKey, peerAcs } = props
  const acClassOf = (acKey: string): string => {
    if (activeAcKey === acKey) return 'dswf-acw-ac is-active'
    return peerAcs?.has(acKey) === true ? 'dswf-acw-ac is-peer' : 'dswf-acw-ac'
  }
  return (
    <div
      className={collapsed ? 'dswf-acw-goal is-collapsed' : 'dswf-acw-goal'}
      data-dswf-acw-goal={goal.goalKey}
    >
      <button
        type="button"
        className="dswf-acw-goal-head"
        data-dswf-acw-goal-head={goal.goalKey}
        onClick={() => onToggle(goal.goalKey)}
      >
        <span className="dswf-acw-goal-lead">目标：</span>
        <span className="dswf-acw-goal-label">{goal.label}</span>
        <span className="dswf-acw-goal-name">{goal.name}</span>
        <span className="dswf-acw-goal-caret" aria-hidden="true">
          ▸
        </span>
        <span className="dswf-acw-anchor" aria-hidden="true" />
      </button>
      {collapsed ? null : (
        <div className="dswf-acw-acs">
          {goal.acs.map((ac, acIndex) => (
            <div
              key={ac.acKey}
              className={acClassOf(ac.acKey)}
              data-dswf-acw-ac={ac.acKey}
            >
              <span className="dswf-acw-ac-id">
                {`${goalIndex + 1}.${acIndex + 1}`}
              </span>
              <span className="dswf-acw-ac-text">
                {ac.criterion}
                <span className="dswf-acw-ac-badges">
                  {ac.carrierTaskKeys.length === 0 ? (
                    <StatusChip status="neutral" label="未覆盖" />
                  ) : null}
                  {ac.carrierTaskKeys.length > 1 ? (
                    <StatusChip
                      status="neutral"
                      label={`×${ac.carrierTaskKeys.length} 承载`}
                    />
                  ) : null}
                </span>
              </span>
              <span className="dswf-acw-anchor" aria-hidden="true" />
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

export function AcWireTaskRow(props: {
  readonly view: AcWireTaskView
  readonly plan: AcWireTaskPlan
  readonly sessionSummary: SessionSummaryPort | undefined
  readonly openSession?: OpenSessionPort
  readonly highlight?: 'active' | 'peer'
  readonly expanded: boolean
  readonly onToggleExpand: (taskKey: string) => void
}): ReactElement {
  const { view, plan, sessionSummary, openSession, highlight, expanded } = props
  const taskClass =
    highlight === undefined ? 'dswf-acw-task' : `dswf-acw-task is-${highlight}`
  const toggle = (): void => props.onToggleExpand(view.taskKey)
  return (
    <div
      className={taskClass}
      data-dswf-acw-task={view.taskKey}
      data-dswf-acw-task-expanded={expanded ? '' : undefined}
    >
      <button
        type="button"
        className="dswf-acw-task-main"
        data-dswf-acw-task-main={view.taskKey}
        aria-expanded={expanded}
        onClick={toggle}
      >
        <span className="dswf-acw-task-lead">任务：</span>
        <span className="dswf-acw-task-local">{view.localId}</span>
        <span className="dswf-acw-task-title">{view.title}</span>
        {plan.aligned ? null : <StatusChip status="neutral" label="不可对齐" />}
        <StatusChip
          status={taskStatusToneOf(view.status)}
          label={TASK_STATUS_LABELS[view.status].zh}
        />
        <span className="dswf-acw-task-count">{`AC ${view.criteria.length} 条`}</span>
        <span className="dswf-acw-anchor" aria-hidden="true" />
      </button>
      {view.sessionIds.length === 0 ? null : (
        <div className="dswf-acw-task-meta">
          {view.sessionIds.map((id) => sessionLineOf(id, sessionSummary))}
        </div>
      )}
      {expanded ? (
        <TaskDetailContent
          task={view}
          sessionSummary={sessionSummary}
          openSession={openSession}
        />
      ) : null}
    </div>
  )
}
