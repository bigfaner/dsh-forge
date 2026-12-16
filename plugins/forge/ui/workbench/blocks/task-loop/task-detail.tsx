import type { ReactElement } from 'react'
import { TASK_STATUS_LABELS, type TaskStatus } from '@dsh-forge/lib-api/labels'
import { StatusChip } from '../../atomic/status-chip.js'
import type { WorkbenchStatusTone } from '../../atomic/status-tone.js'
import type {
  OpenSessionPort,
  SessionSummaryPort,
} from '../../ports/session-summary.js'
import type { AcWireTaskView } from '../../ports/ac-wire-view-types.js'

export const TASK_DETAIL_CSS = `
.dswf-task-detail { display: flex; flex-direction: column; gap: var(--dsw-radius-sm); border-top: 0.5px solid var(--dsw-alias-border-l1); padding: var(--dsw-radius-sm); }
.dswf-task-detail .dswf-task-kv { display: flex; gap: var(--dsw-radius-xs); font: var(--dsw-font-xxs-12); line-height: 18px; }
.dswf-task-detail .dswf-task-kv .dswf-task-k { flex: none; width: 64px; color: var(--dsw-alias-label-caption); }
.dswf-task-detail .dswf-task-kv .dswf-task-v { flex: 1 1 auto; min-width: 0; display: flex; flex-direction: column; gap: calc(var(--dsw-radius-xs) / 2); }
.dswf-task-detail .dswf-task-crit { display: flex; align-items: flex-start; gap: calc(var(--dsw-radius-xs) / 2); font: var(--dsw-font-xxs-12); line-height: 18px; padding: calc(var(--dsw-radius-xs) / 2) var(--dsw-radius-xs); border-radius: var(--dsw-radius-sm); background: var(--dsw-alias-bg-base); }
.dswf-task-detail .dswf-task-crit .dswf-task-crit-mark { flex: none; width: 16px; text-align: center; color: var(--dsw-alias-label-caption); }
.dswf-task-detail .dswf-task-crit-text { flex: 1 1 auto; min-width: 0; color: var(--dsw-alias-label-secondary); overflow-wrap: anywhere; }
.dswf-task-detail .dswf-task-sess { border: none; padding: 0; background: transparent; cursor: pointer; font: inherit; color: inherit; text-align: left; }
.dswf-task-detail .dswf-task-sess:hover { color: var(--dsw-alias-state-business-primary); }
.dswf-task-detail .dswf-task-sess.is-muted { cursor: default; color: var(--dsw-alias-label-caption); }
.dswf-task-detail .dswf-task-sess.is-muted:hover { color: var(--dsw-alias-label-caption); }
.dswf-task-detail .dswf-task-sess:focus-visible { outline: 2px solid var(--dsw-alias-state-business-primary); outline-offset: 2px; }
`

export function ensureTaskDetailStyles(): void {
  if (typeof document === 'undefined') return
  if (document.querySelector('style[data-dswf-forge-task-detail]') !== null)
    return
  const style = document.createElement('style')
  style.setAttribute('data-dswf-forge-task-detail', '')
  style.textContent = TASK_DETAIL_CSS
  document.head.append(style)
}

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

function sessionValueOf(
  sessionId: string,
  sessionSummary: SessionSummaryPort | undefined,
  openSession: OpenSessionPort | undefined,
): ReactElement {
  const summary = sessionSummary?.summaryOf(sessionId)
  if (summary === undefined) {
    return (
      <span className="dswf-task-sess is-muted" data-dswf-task-sess={sessionId}>
        会话不可用
      </span>
    )
  }
  if (summary.ended) {
    return (
      <span className="dswf-task-sess is-muted" data-dswf-task-sess={sessionId}>
        {`会话已结束 · ${summary.title}`}
      </span>
    )
  }
  if (openSession === undefined) {
    return (
      <span className="dswf-task-sess is-muted" data-dswf-task-sess={sessionId}>
        {`◈ ${summary.title}`}
      </span>
    )
  }
  return (
    <button
      type="button"
      className="dswf-task-sess"
      data-dswf-task-sess={sessionId}
      data-dswf-task-sess-open=""
      onClick={() => openSession.openSession(sessionId)}
    >
      {`◈ ${summary.title}`}
    </button>
  )
}

export function TaskDetailContent(props: {
  readonly task: AcWireTaskView
  readonly sessionSummary?: SessionSummaryPort
  readonly openSession?: OpenSessionPort
}): ReactElement {
  const { task, sessionSummary, openSession } = props
  ensureTaskDetailStyles()
  return (
    <div className="dswf-task-detail" data-dswf-task-detail={task.taskKey}>
      <div className="dswf-task-kv">
        <span className="dswf-task-k">状态</span>
        <span className="dswf-task-v">
          <StatusChip
            status={taskStatusToneOf(task.status)}
            label={TASK_STATUS_LABELS[task.status].zh}
          />
        </span>
      </div>
      <div className="dswf-task-kv">
        <span className="dswf-task-k">执行会话</span>
        <span className="dswf-task-v">
          {task.sessionIds.length === 0 ? (
            <span className="dswf-task-sess is-muted">会话不可用</span>
          ) : (
            task.sessionIds.map((sessionId) =>
              sessionValueOf(sessionId, sessionSummary, openSession),
            )
          )}
        </span>
      </div>
      <div className="dswf-task-kv">
        <span className="dswf-task-k">验收判据</span>
        <span className="dswf-task-v">
          {task.criteria.length === 0 ? (
            <span className="dswf-task-crit-text">—</span>
          ) : (
            task.criteria.map((criterion) => (
              <span
                key={criterion}
                className="dswf-task-crit"
                data-dswf-task-crit=""
              >
                <span className="dswf-task-crit-mark" aria-hidden="true">
                  ·
                </span>
                <span className="dswf-task-crit-text">{criterion}</span>
              </span>
            ))
          )}
        </span>
      </div>
    </div>
  )
}

export interface TaskActivateKeyEvent {
  readonly key: string
  preventDefault(): void
}

export function openTaskFromKeyboard(
  event: TaskActivateKeyEvent,
  onOpen: () => void,
): boolean {
  if (event.key !== 'Enter' && event.key !== ' ') return false
  event.preventDefault()
  onOpen()
  return true
}
