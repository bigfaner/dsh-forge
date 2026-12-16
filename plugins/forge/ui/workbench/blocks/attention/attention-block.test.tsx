// 需关注块 SSR 渲染面（function 档）：三域子区块排列、灰点置底行序、计数、单域降级与全空态（交互归 Playwright）。
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import {
  AttentionBlock,
  attentionDotStateOf,
  type AttentionDomainState,
} from './attention-block.js'
import type {
  AttentionBugItem,
  AttentionFlowItem,
  AttentionTaskItem,
} from './attention-model.js'

function ready<T>(items: readonly T[]): AttentionDomainState<T> {
  return { phase: 'ready', items }
}

const TASKS: readonly AttentionTaskItem[] = [
  { slug: 'spec-b', localId: '3.2', title: '阻塞任务', status: 'blocked' },
  { slug: 'spec-a', localId: '3.1', title: '已完成任务', status: 'completed' },
]

const BUGS: readonly AttentionBugItem[] = [
  {
    bugId: 'b1',
    summary: '待修复缺陷',
    status: 'open',
    errorType: 'geometry-drift',
  },
  { bugId: 'b2', summary: '已关闭缺陷', status: 'closed' },
]

const FLOWS: readonly AttentionFlowItem[] = [
  {
    key: 'rm-1',
    kind: 'roadmap',
    title: '待验收 Roadmap',
    status: 'awaiting_acceptance',
  },
]

function render(props: Parameters<typeof AttentionBlock>[0]): string {
  return renderToStaticMarkup(createElement(AttentionBlock, props))
}

describe('需关注块渲染面', () => {
  it('三域子区块按 任务 → 缺陷 → 流转 排列，块头计数 = 三域就绪条目总数', () => {
    const html = render({
      tasks: ready(TASKS),
      bugs: ready(BUGS),
      flows: ready(FLOWS),
    })
    const tasks = html.indexOf('data-dswf-att-domain="tasks"')
    const bugs = html.indexOf('data-dswf-att-domain="bugs"')
    const flows = html.indexOf('data-dswf-att-domain="flows"')
    expect(tasks).toBeGreaterThan(-1)
    expect(bugs).toBeGreaterThan(tasks)
    expect(flows).toBeGreaterThan(bugs)
    expect(html).toContain('阻塞与中断任务')
    expect(html).toContain('未关闭缺陷')
    expect(html).toContain('待人工裁决流转')
    expect(html).toContain('data-dswf-block-head-count="">5 条')
  })

  it('已了结灰点置底：各域行序为未了结在前、已了结在后，行带 tone 与 is-resolved 标记', () => {
    const html = render({
      tasks: ready(TASKS),
      bugs: ready(BUGS),
      flows: ready(FLOWS),
    })
    const taskBlocked = html.indexOf('data-dswf-att-row="spec-b#3.2"')
    const taskResolved = html.indexOf('data-dswf-att-row="spec-a#3.1"')
    const bugOpen = html.indexOf('data-dswf-att-row="b1"')
    const bugClosed = html.indexOf('data-dswf-att-row="b2"')
    expect(taskBlocked).toBeLessThan(taskResolved)
    expect(bugOpen).toBeLessThan(bugClosed)
    expect(html).toContain('data-dswf-att-row-tone="err"')
    expect(html).toContain('data-dswf-att-row-tone="warn"')
    expect(html).toContain('data-dswf-att-row-tone="resolved"')
    expect(html).toContain('dswf-att-row is-resolved')
  })

  it('单域缺席只降级该域子区块：缺席域显「<子块名>暂不可用」+ 重试，其余域照常', () => {
    const html = render({
      tasks: { phase: 'unavailable', items: [] },
      bugs: ready(BUGS),
      flows: ready(FLOWS),
    })
    expect(html).toContain('data-dswf-att-degraded="tasks"')
    expect(html).toContain('阻塞与中断任务暂不可用')
    expect(html).toContain('data-dswf-att-retry="tasks"')
    expect(html).toContain('data-dswf-att-row="b1"')
    const degraded = html.slice(
      html.indexOf('data-dswf-att-degraded="tasks"'),
      html.indexOf('data-dswf-att-domain="bugs"'),
    )
    expect(degraded).not.toContain('data-dswf-att-row=')
    expect(degraded).not.toContain('data-dswf-scroll-list')
  })

  it('三域全空：整块空态，零子区块条目', () => {
    const html = render({
      tasks: ready([]),
      bugs: ready([]),
      flows: ready([]),
    })
    expect(html).toContain('data-dswf-scroll-list="attention-empty"')
    expect(html).not.toContain('data-dswf-att-row=')
    expect(html).toContain('data-dswf-block-head-count="">0 条')
  })

  it('状态点档位映射：err→error、warn→warning、resolved→idle', () => {
    expect(attentionDotStateOf('err')).toBe('error')
    expect(attentionDotStateOf('warn')).toBe('warning')
    expect(attentionDotStateOf('resolved')).toBe('idle')
  })
})
