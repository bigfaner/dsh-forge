declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { ReactNode } from 'react'
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { TaskDetailModal } from './task-detail-modal.js'
import { TaskDetailContent } from '../blocks/task-loop/task-detail.js'
import type { AcWireTaskView } from '../ports/ac-wire-view-types.js'

let root: ReturnType<typeof createRoot> | undefined
let container: HTMLElement | undefined

function mount(ui: ReactNode): HTMLElement {
  container = document.createElement('div')
  document.body.append(container)
  root = createRoot(container)
  act(() => root.render(ui))
  return container
}

afterEach(async () => {
  if (root !== undefined && container !== undefined) {
    await act(async () => root.unmount())
    container.remove()
    root = undefined
    container = undefined
  }
})

const TASK: AcWireTaskView = {
  taskKey: 't1',
  localId: '3.1',
  title: '行内展开与任务详情浮层',
  status: 'in_progress',
  criteria: ['点任务行首行展开详情'],
  sessionIds: ['s-live'],
}

const CONTENT = (
  <TaskDetailContent
    task={TASK}
    sessionSummary={{
      summaryOf: (id) => ({ title: `会话 ${id}`, ended: false }),
    }}
    openSession={{ openSession: () => {} }}
  />
)

describe('TaskDetailModal（官方 Modal 壳复用——detail/ 任务详情浮层）', () => {
  it('打开时标题「任务 · 编号 标题」、内容 = 行内展开同一业务组件；关闭回调直达', () => {
    const openedSessions: string[] = []
    mount(
      <TaskDetailModal
        open
        onClose={() => {}}
        task={TASK}
        content={
          <TaskDetailContent
            task={TASK}
            sessionSummary={{
              summaryOf: (id) => ({ title: `会话 ${id}`, ended: false }),
            }}
            openSession={{
              openSession: (id) => {
                openedSessions.push(id)
              },
            }}
          />
        }
      />,
    )
    const dialog = document.querySelector('[role="dialog"][aria-modal="true"]')
    expect(dialog).not.toBeNull()
    expect(dialog!.textContent).toContain('任务 · 3.1 行内展开与任务详情浮层')
    expect(
      document.querySelector('[data-dswf-task-detail="t1"]'),
    ).not.toBeNull()
    expect(document.querySelector('[data-dswf-task-crit]')).not.toBeNull()
    const badge = document.querySelector<HTMLElement>(
      "[data-dswf-task-sess='s-live']",
    )
    expect(badge?.getAttribute('data-dswf-task-sess-open')).not.toBeNull()
    act(() => badge!.click())
    expect(openedSessions).toEqual(['s-live'])
  })

  it('closed = 不渲染浮层', () => {
    mount(
      <TaskDetailModal
        open={false}
        onClose={() => {}}
        task={TASK}
        content={CONTENT}
      />,
    )
    expect(document.querySelector('[role="dialog"]')).toBeNull()
  })

  it('关闭钮触发 onClose（焦点还原由 DetailModal 壳承担）', () => {
    const onClose = vi.fn()
    mount(
      <TaskDetailModal open onClose={onClose} task={TASK} content={CONTENT} />,
    )
    const close = document.querySelector<HTMLElement>('[aria-label="关闭"]')
    expect(close).not.toBeNull()
    act(() => close!.click())
    expect(onClose).toHaveBeenCalledTimes(1)
  })
})
