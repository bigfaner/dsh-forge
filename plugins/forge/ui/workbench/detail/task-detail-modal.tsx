import type { ReactElement, ReactNode } from 'react'
import { DetailModal } from './detail-modal.js'
import type { AcWireTaskView } from '../ports/ac-wire-view-types.js'

export interface TaskDetailModalProps {
  readonly open: boolean
  readonly onClose: () => void
  readonly task: AcWireTaskView
  readonly content: ReactNode
}

export function TaskDetailModal(props: TaskDetailModalProps): ReactElement {
  const { open, onClose, task, content } = props
  return (
    <DetailModal
      open={open}
      onClose={onClose}
      title={`任务 · ${task.localId} ${task.title}`}
      closeLabel="关闭"
      width="regular"
    >
      {content}
    </DetailModal>
  )
}
