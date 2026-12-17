declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true
import { afterEach, describe, expect, it } from 'vitest'
import type { ReactNode } from 'react'
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import {
  AcWireView,
  type AcWireGoalView,
  type AcWireTaskView,
} from './ac-wire-view.js'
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

const GOALS: readonly AcWireGoalView[] = [
  {
    goalKey: 'g1',
    label: 'G1',
    name: '连线呈现',
    acs: [
      { acKey: 'a1', criterion: 'AC one' },
      { acKey: 'a2', criterion: 'AC two' },
    ],
  },
]

function tasksOf(
  overrides: Partial<AcWireTaskView>[],
): readonly AcWireTaskView[] {
  return overrides.map((override, i) => ({
    taskKey: `t${i + 1}`,
    localId: `1.${i + 1}`,
    title: `任务 ${i + 1}`,
    status: 'pending' as const,
    criteria: [],
    sessionIds: [],
    ...override,
  }))
}

describe('AcWireView（渲染面——「目标：」「任务：」引导词、胶囊与徽标、会话行）', () => {
  it('目标卡左上「目标：」+ 编号名称；AC 行带编号（ui-usage §9）与判据全文、无承载显「未覆盖」', () => {
    const el = mount(
      <AcWireView goals={GOALS} tasks={[]} sessionSummary={undefined} />,
    )
    const goalHead = el.querySelector('[data-dswf-acw-goal-head]')!
    expect(goalHead.textContent).toContain('目标：')
    expect(goalHead.textContent).toContain('G1')
    expect(goalHead.textContent).toContain('连线呈现')
    const acRows = [...el.querySelectorAll('[data-dswf-acw-ac]')]
    expect(acRows.map((row) => row.textContent)).toEqual([
      '1.1AC one未覆盖',
      '1.2AC two未覆盖',
    ])
    expect(el.querySelector('[data-dswf-acw-empty]')!.textContent).toContain(
      '该 Spec 暂无任务',
    )
  })

  it('多任务承载同一 AC → 「×N 承载」胶囊；单承载不显', () => {
    const tasks = tasksOf([{ criteria: ['AC one'] }, { criteria: ['AC one'] }])
    const el = mount(<AcWireView goals={GOALS} tasks={tasks} />)
    const acRow = el.querySelector('[data-dswf-acw-ac="a1"]')!
    expect(acRow.textContent).toContain('×2 承载')
    const acRow2 = el.querySelector('[data-dswf-acw-ac="a2"]')!
    expect(acRow2.textContent).not.toContain('承载')
  })

  it('全判据未对齐的任务带「不可对齐」徽标；对齐任务不带', () => {
    const tasks = tasksOf([
      { criteria: ['AC one'] },
      { criteria: ['完全无关判据'] },
    ])
    const el = mount(<AcWireView goals={GOALS} tasks={tasks} />)
    const aligned = el.querySelector('[data-dswf-acw-task="t1"]')!
    expect(aligned.textContent).not.toContain('不可对齐')
    const unaligned = el.querySelector('[data-dswf-acw-task="t2"]')!
    expect(unaligned.textContent).toContain('不可对齐')
  })

  it('任务行两行：首行「任务：」+ 编号 + 状态胶囊 + AC 条数；次行会话三态', () => {
    const sessions: SessionSummaryPort = {
      summaryOf: (id) =>
        id === 's1'
          ? { title: '运行中会话', ended: false }
          : id === 's2'
            ? { title: '已结束会话', ended: true }
            : undefined,
    }
    const tasks = tasksOf([
      {
        criteria: ['AC one'],
        status: 'in_progress',
        sessionIds: ['s1', 's2', 's3'],
      },
    ])
    const el = mount(
      <AcWireView goals={GOALS} tasks={tasks} sessionSummary={sessions} />,
    )
    const row = el.querySelector('[data-dswf-acw-task="t1"]')!
    expect(row.textContent).toContain('任务：')
    expect(row.textContent).toContain('1.1')
    expect(row.textContent).toContain('AC 1 条')
    expect(row.textContent).toContain('进行中')
    const meta = row.querySelector('.dswf-acw-task-meta')!
    expect(meta.textContent).toContain('◈ 运行中会话')
    expect(meta.textContent).toContain('会话已结束 · 已结束会话')
    expect(meta.textContent).toContain('会话不可用')
  })

  it('任务行不显示 AC 编号标签与阻塞徽标', () => {
    const tasks = tasksOf([{ criteria: ['AC one'], status: 'blocked' }])
    const el = mount(<AcWireView goals={GOALS} tasks={tasks} />)
    const row = el.querySelector('[data-dswf-acw-task="t1"]')!
    expect(row.textContent).toContain('已阻塞')
    expect(row.querySelector('[data-dswf-acw-ac]')).toBeNull()
    expect(row.textContent).not.toContain('a1')
  })

  it('收起目标卡：AC 行卸载、连线改从卡头锚点出发（锚点仍挂在卡头）', () => {
    const tasks = tasksOf([{ criteria: ['AC one'] }])
    const el = mount(<AcWireView goals={GOALS} tasks={tasks} />)
    const head = el.querySelector<HTMLElement>('[data-dswf-acw-goal-head]')!
    act(() => head.click())
    expect(el.querySelectorAll('[data-dswf-acw-ac]')).toHaveLength(0)
    expect(
      el.querySelector(
        '[data-dswf-acw-goal] .dswf-acw-goal-head .dswf-acw-anchor',
      ),
    ).not.toBeNull()
  })

  it('连线：对齐边在 SVG 中生成 path（1px 灰线）', () => {
    const tasks = tasksOf([{ criteria: ['AC one'] }])
    const el = mount(<AcWireView goals={GOALS} tasks={tasks} />)
    const paths = el.querySelectorAll('.dswf-acw-wires path')
    expect(paths).toHaveLength(1)
    expect(paths[0]!.getAttribute('d')).toMatch(/^M /)
  })

  it('点任务行首行在该行内展开任务详情；再点收起（aria-expanded 同步）', () => {
    const tasks = tasksOf([{ criteria: ['AC one'] }])
    const el = mount(<AcWireView goals={GOALS} tasks={tasks} />)
    const row = el.querySelector('[data-dswf-acw-task="t1"]')!
    const main = row.querySelector<HTMLElement>('.dswf-acw-task-main')!
    expect(main.getAttribute('aria-expanded')).toBe('false')
    expect(row.querySelector('[data-dswf-task-detail]')).toBeNull()
    act(() => main.click())
    expect(row.querySelector('[data-dswf-task-detail="t1"]')).not.toBeNull()
    expect(main.getAttribute('aria-expanded')).toBe('true')
    expect(row.textContent).toContain('验收判据')
    act(() => main.click())
    expect(row.querySelector('[data-dswf-task-detail]')).toBeNull()
    expect(main.getAttribute('aria-expanded')).toBe('false')
  })

  it('展开详情内运行中会话可点开该会话；多任务展开互不影响', () => {
    const sessions: SessionSummaryPort = {
      summaryOf: (id) => ({ title: `会话 ${id}`, ended: false }),
    }
    const opened: string[] = []
    const tasks = tasksOf([{ sessionIds: ['s1'] }, { sessionIds: ['s2'] }])
    const el = mount(
      <AcWireView
        goals={GOALS}
        tasks={tasks}
        sessionSummary={sessions}
        openSession={{
          openSession: (id) => {
            opened.push(id)
          },
        }}
      />,
    )
    act(() =>
      el
        .querySelector<HTMLElement>(
          "[data-dswf-acw-task='t1'] .dswf-acw-task-main",
        )!
        .click(),
    )
    act(() =>
      el
        .querySelector<HTMLElement>(
          "[data-dswf-acw-task='t2'] .dswf-acw-task-main",
        )!
        .click(),
    )
    const liveBadge = el.querySelector<HTMLElement>(
      "[data-dswf-task-sess='s1']",
    )
    expect(liveBadge?.getAttribute('data-dswf-task-sess-open')).not.toBeNull()
    act(() => liveBadge!.click())
    expect(opened).toEqual(['s1'])
    expect(el.querySelectorAll('[data-dswf-acw-task-expanded]')).toHaveLength(2)
  })
})
