import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import type { BugWorkbenchStats } from '@dsh-forge/lib-api/dto/bugs'
import { BugStats } from './bug-stats.js'

function render(props?: {
  readonly stats?: BugWorkbenchStats | null
  readonly selectedStatuses?: readonly ('open' | 'unresolved')[]
  readonly selectedErrorType?: string | null
}): string {
  return renderToStaticMarkup(
    createElement(BugStats, {
      stats: props?.stats === undefined ? STATS : props?.stats,
      selectedStatuses: props?.selectedStatuses ?? [],
      selectedErrorType: props?.selectedErrorType ?? null,
      onToggleStatus: () => {},
      onToggleErrorType: () => {},
      onOpenChain: () => {},
    }),
  )
}

const STATS: BugWorkbenchStats = {
  recurrenceChains: [
    {
      rootBugId: 'root-1',
      summary: '链根摘要',
      recurrenceCount: 2,
      unclosedCount: 1,
    },
  ],
  pending: { unclosed: 5, open: 3, unresolved: 2, recurrenceUnclosed: 2 },
  errorTypes: [
    { errorType: 'geometry-drift', count: 3 },
    { errorType: 'flaky-build', count: 2 },
  ],
}

describe('统计栏三面板（host 聚合读面）', () => {
  it('三面板标题与面板一链行：红徽标 + 摘要 + 行尾「未关闭 N」', () => {
    const html = render()
    expect(html).toContain('data-dswf-bug-stat-panel="未根治的复发链"')
    expect(html).toContain('data-dswf-bug-stat-panel="待处理"')
    expect(html).toContain('data-dswf-bug-stat-panel="未关闭问题集中的类型"')
    expect(html).toContain('data-dswf-bug-stat-chain="root-1"')
    expect(html).toContain('复发 2 次')
    expect(html).toContain('>链根摘要<')
    expect(html).toContain('未关闭 1')
  })

  it('面板二大数「N 条未关闭」+ 堆叠比例条 + 图例（其中复发不可点）', () => {
    const html = render()
    expect(html).toContain('data-dswf-bug-stat-unclosed=""')
    expect(html).toContain('>5<small>条未关闭</small>')
    expect(html).toContain('data-dswf-bug-stat-status="open"')
    expect(html).toContain('data-dswf-bug-stat-status="unresolved"')
    expect(html).toContain('待修复 3')
    expect(html).toContain('无法复现 2')
    expect(html).toContain('其中复发 2')
    expect(html).toContain('width:60%')
    expect(html).toContain('width:40%')
  })

  it('点状态图例：选中态 is-on + 勾选回调；再点取消', () => {
    const on = render({ selectedStatuses: ['open'] })
    expect(on).toContain('dswf-bst-lab is-on')
    expect(on).toContain('dswf-bst-seg is-on')
    const off = render({ selectedStatuses: [] })
    expect(off).not.toContain('dswf-bst-lab is-on')
  })

  it('面板三类型行：类型名 + 比例条 + 计数，选中态 is-on，取前 4 类', () => {
    const many: BugWorkbenchStats = {
      ...STATS,
      errorTypes: [
        { errorType: 't1', count: 4 },
        { errorType: 't2', count: 3 },
        { errorType: 't3', count: 2 },
        { errorType: 't4', count: 1 },
        { errorType: 't5', count: 1 },
      ],
    }
    const html = render({ stats: many })
    expect(html).toContain('data-dswf-bug-stat-type="t4"')
    expect(html).not.toContain('data-dswf-bug-stat-type="t5"')
    const selected = render({ selectedErrorType: 'flaky-build' })
    expect(selected).toContain('dswf-bst-etrow is-on')
  })

  it('空态三态：无未根治的复发链 / 当前筛选下无未关闭缺陷 / 无数据', () => {
    const empty: BugWorkbenchStats = {
      recurrenceChains: [],
      pending: { unclosed: 0, open: 0, unresolved: 0, recurrenceUnclosed: 0 },
      errorTypes: [],
    }
    const html = render({ stats: empty })
    expect(html).toContain('无未根治的复发链')
    expect(html).toContain('当前筛选下无未关闭缺陷')
    expect(html).toContain('无数据')
  })
})
