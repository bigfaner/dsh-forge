import { useId, useState } from 'react'
import type { ReactElement, ReactNode } from 'react'
import {
  SegmentedControl,
  type SegmentedControlOption,
} from '@deepseek-ai/dsh-client-ui-primitives'
import { DetailModal } from './detail-modal.js'
import type {
  GoalTaskView,
  AcWireTaskView,
} from '../ports/ac-wire-view-types.js'

export type TaskModalBodyBuilder = (
  view: GoalTaskView,
  onViewChange: (view: GoalTaskView) => void,
) => ReactNode

export interface TaskModalProps {
  readonly open: boolean
  readonly onClose: () => void
  readonly specSlug: string
  readonly specTitle: string
  readonly tasks: readonly AcWireTaskView[]
  readonly renderBody: TaskModalBodyBuilder
}

const VIEW_OPTIONS: readonly SegmentedControlOption<GoalTaskView>[] = [
  { value: 'wires', label: 'AC 连线' },
  { value: 'dag', label: 'DAG' },
  { value: 'swimlane', label: '泳道' },
]

const TASK_MODAL_CSS = `
.dswf-tmodal.dswf-wb { position: static; height: auto; min-height: 0; background: transparent; gap: calc(var(--dsw-font-m-18-line-height) / 2); }
.dswf-tmodal-head { flex: none; display: flex; align-items: center; gap: calc(var(--dsw-font-m-18-line-height) / 2); }
.dswf-tmodal-slug { flex: none; font: var(--dsw-font-xxs-12); color: var(--dsw-alias-label-tertiary); font-family: var(--ds-font-family-code, monospace); }
.dswf-tmodal-count { flex: none; font: var(--dsw-font-xxxs-11); color: var(--dsw-alias-label-caption); }
.dswf-tmodal-seg { margin-left: auto; }
.dswf-tmodal [data-dswf-goal-pane='wires'] { max-height: 64vh; overflow: auto; }
.dswf-tmodal .dswf-wb-swim { max-height: 62vh; /* dsw-raw 原型弹窗宿主泳道视口帽刻度（.ovl-tasks-host .tt-swim，原型 L590——详情页无帽） */ }
`

function ensureTaskModalStyles(): void {
  if (typeof document === 'undefined') return
  if (document.querySelector('style[data-dswf-forge-task-modal]') !== null)
    return
  const style = document.createElement('style')
  style.setAttribute('data-dswf-forge-task-modal', '')
  style.textContent = TASK_MODAL_CSS
  document.head.append(style)
}

export function TaskModal(props: TaskModalProps): ReactElement {
  const { open, onClose, specSlug, specTitle, tasks, renderBody } = props
  ensureTaskModalStyles()
  const [view, setView] = useState<GoalTaskView>('wires')
  const segId = useId()
  return (
    <DetailModal
      open={open}
      onClose={onClose}
      title={`任务 · ${specTitle}`}
      closeLabel="关闭"
      width="wide"
    >
      <div className="dswf-tmodal dswf-wb" data-dswf-task-modal="">
        <div className="dswf-tmodal-head" data-dswf-task-modal-head="">
          <span className="dswf-tmodal-slug" data-dswf-task-modal-slug="">
            {specSlug}
          </span>
          <span className="dswf-tmodal-count" data-dswf-task-modal-count="">
            {tasks.length} 条任务
          </span>
          <span className="dswf-tmodal-seg">
            <SegmentedControl<GoalTaskView>
              id={segId}
              value={view}
              options={VIEW_OPTIONS}
              onChange={setView}
              label="任务视图"
            />
          </span>
        </div>
        {renderBody(view, setView)}
      </div>
    </DetailModal>
  )
}
