import type { ReactElement } from 'react'
import { DetailModal } from './detail-modal.js'
import { TaskDetailContent } from '../blocks/task-loop/task-detail.js'
import type {
  OpenSessionPort,
  SessionSummaryPort,
} from '../ports/session-summary.js'
import type { AcWireTaskView } from '../blocks/task-loop/ac-wire-view-types.js'

export interface TaskDetailModalProps {
  readonly open: boolean
  readonly onClose: () => void
  readonly task: AcWireTaskView
  readonly sessionSummary?: SessionSummaryPort
  readonly openSession?: OpenSessionPort
}

export function TaskDetailModal(props: TaskDetailModalProps): ReactElement {
  const { open, onClose, task, sessionSummary, openSession } = props
  return (
    <DetailModal
      open={open}
      onClose={onClose}
      title={`任务 · ${task.localId} ${task.title}`}
      closeLabel="关闭"
      width="regular"
    >
      <TaskDetailContent
        task={task}
        sessionSummary={sessionSummary}
        openSession={openSession}
      />
    </DetailModal>
  )
}
