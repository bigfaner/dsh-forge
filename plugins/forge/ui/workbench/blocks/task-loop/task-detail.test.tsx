declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { ReactNode } from 'react'
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { openTaskFromKeyboard, TaskDetailContent } from './task-detail.js'
import type { AcWireTaskView } from '../../ports/ac-wire-view-types.js'
import type { SessionSummaryPort } from '../../ports/session-summary.js'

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

function taskOf(overrides: Partial<AcWireTaskView>): AcWireTaskView {
  return {
    taskKey: 't1',
    localId: '1.1',
    title: '任务一',
    status: 'in_progress',
    criteria: [],
    sessionIds: [],
    ...overrides,
  }
}

function detailAnchor(el: HTMLElement): HTMLElement {
  const node = el.querySelector('[data-dswf-task-detail]')
  if (!(node instanceof HTMLElement)) throw new Error('未找到任务详情锚')
  return node
}

describe('TaskDetailContent（行内展开与浮层共用的任务详情）', () => {
  it('kv 行：状态胶囊、执行会话、验收判据逐条（无判据显「—」）', () => {
    const el = mount(
      <TaskDetailContent
        task={taskOf({
          status: 'completed',
          criteria: ['判据甲', '判据乙'],
        })}
      />,
    )
    const detail = detailAnchor(el)
    const keys = [...detail.querySelectorAll('.dswf-task-k')].map(
      (node) => node.textContent,
    )
    expect(keys).toEqual(['状态', '执行会话', '验收判据'])
    expect(detail.textContent).toContain('已完成')
    expect(detail.textContent).toContain('判据甲')
    expect(detail.textContent).toContain('判据乙')
    expect(detail.querySelectorAll('[data-dswf-task-crit]')).toHaveLength(2)
    const noCriteria = detailAnchor(
      mount(<TaskDetailContent task={taskOf({})} />),
    )
    expect(noCriteria.textContent).toContain('—')
  })

  it('执行会话三态：运行中可点开该会话；已结束与不存在不可点', () => {
    const sessions: SessionSummaryPort = {
      summaryOf: (id) =>
        id === 's-live'
          ? { title: '运行中会话', ended: false }
          : id === 's-ended'
            ? { title: '已结束会话', ended: true }
            : undefined,
    }
    const openSession = vi.fn()
    const el = mount(
      <TaskDetailContent
        task={taskOf({ sessionIds: ['s-live', 's-ended', 's-gone'] })}
        sessionSummary={sessions}
        openSession={{ openSession }}
      />,
    )
    const badges = [...el.querySelectorAll('[data-dswf-task-sess]')]
    expect(badges).toHaveLength(3)
    expect(badges[0]!.textContent).toContain('◈ 运行中会话')
    expect(badges[1]!.textContent).toBe('会话已结束 · 已结束会话')
    expect(badges[2]!.textContent).toBe('会话不可用')
    const clickable = badges.filter(
      (badge) => badge.getAttribute('data-dswf-task-sess-open') !== null,
    )
    expect(clickable).toHaveLength(1)
    expect(clickable[0]!.tagName).toBe('BUTTON')
    act(() => (clickable[0] as HTMLElement).click())
    expect(openSession).toHaveBeenCalledWith('s-live')
  })

  it('openSession 端口缺席：运行中会话同样降级不可点（显示=实际状态）', () => {
    const sessions: SessionSummaryPort = {
      summaryOf: () => ({ title: '运行中会话', ended: false }),
    }
    const el = mount(
      <TaskDetailContent
        task={taskOf({ sessionIds: ['s-live'] })}
        sessionSummary={sessions}
      />,
    )
    const badge = el.querySelector('[data-dswf-task-sess]')
    expect(badge?.getAttribute('data-dswf-task-sess-open')).toBeNull()
  })

  it('openTaskFromKeyboard：回车与空格触发并吞默认滚动，其余键不消费', () => {
    const onOpen = vi.fn()
    const make = (key: string) => ({ key, preventDefault: vi.fn() })
    const enter = make('Enter')
    expect(openTaskFromKeyboard(enter, onOpen)).toBe(true)
    expect(onOpen).toHaveBeenCalledTimes(1)
    expect(enter.preventDefault).toHaveBeenCalled()
    const space = make(' ')
    expect(openTaskFromKeyboard(space, onOpen)).toBe(true)
    expect(onOpen).toHaveBeenCalledTimes(2)
    const other = make('ArrowDown')
    expect(openTaskFromKeyboard(other, onOpen)).toBe(false)
    expect(onOpen).toHaveBeenCalledTimes(2)
    expect(other.preventDefault).not.toHaveBeenCalled()
  })
})
