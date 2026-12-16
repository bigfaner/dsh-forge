import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { BugChainItem, BugsBlock } from './bugs-block.js'

function render(props: Parameters<typeof BugsBlock>[0]): string {
  return renderToStaticMarkup(createElement(BugsBlock, props))
}

const READ_PAGE = (): Promise<never> => new Promise(() => {})

describe('缺陷块渲染面', () => {
  it('块头「缺陷」+ 统计栏三面板（读面未就绪显示空态）', () => {
    const html = render({ projectId: 'p1', readPage: READ_PAGE })
    expect(html).toContain('data-dswf-bug=""')
    expect(html).toContain('data-dswf-block-kind="bugs"')
    expect(html).toContain('data-dswf-bug-stats=""')
    expect(html).toContain('data-dswf-bug-stat-panel="未根治的复发链"')
    expect(html).toContain('data-dswf-bug-stat-panel="待处理"')
    expect(html).toContain('data-dswf-bug-stat-panel="未关闭问题集中的类型"')
    expect(html).toContain('无未根治的复发链')
    expect(html).toContain('当前筛选下无未关闭缺陷')
    expect(html).toContain('无数据')
  })

  it('读面未就绪时列表空态：统一文案 + 清除过滤', () => {
    const html = render({ projectId: 'p1', readPage: READ_PAGE })
    expect(html).toContain('无匹配缺陷——调整筛选或关键词')
    expect(html).toContain('data-dswf-clear-filters=""')
    expect(html).toContain('清除过滤')
  })

  it('卡头筛选工具：状态多选 + 来源单选 + 关键词框', () => {
    const html = render({ projectId: 'p1', readPage: READ_PAGE })
    expect(html).toContain('data-dswf-multiselect="bugs-status"')
    expect(html).toContain('data-dswf-select="bugs-source"')
    expect(html).toContain('状态：')
    expect(html).toContain('来源：')
    expect(html).toContain('关键词：摘要 / 错误类型')
  })
})

describe('链行渲染面', () => {
  const chainMembers = [
    {
      bugId: 'root-1',
      summary: '链根摘要',
      bugStatus: 'open',
      errorType: 'geometry-drift',
    },
    {
      bugId: 'rec-1',
      summary: '复发摘要',
      bugStatus: 'fixed',
    },
    {
      bugId: 'rec-2',
      summary: '复发摘要二',
      bugStatus: 'closed',
    },
  ]

  function chain(props?: {
    readonly expanded?: boolean
    readonly unclosedCount?: number
    readonly recurrenceCount?: number
  }): string {
    return renderToStaticMarkup(
      createElement(BugChainItem, {
        rootBugId: 'root-1',
        summary: '链根摘要',
        status: 'open',
        errorType: 'geometry-drift',
        recurrenceCount: props?.recurrenceCount ?? 2,
        unclosedCount: props?.unclosedCount ?? 1,
        chain: chainMembers,
        expanded: props?.expanded ?? false,
        onToggle: () => {},
        onOpenBug: () => {},
      }),
    )
  }

  it('链根行：chevron + 状态点 + 「复发 N 次」徽标 + 摘要 + error_type 标签；无编号无时间', () => {
    const html = chain()
    expect(html).toContain('data-dswf-bug-row="root-1"')
    expect(html).toContain('data-dswf-bug-chev="root-1"')
    expect(html).toContain('data-dswf-bug-badge="root-1"')
    expect(html).toContain('复发 2 次')
    expect(html).toContain('data-dswf-bug-etchip="geometry-drift"')
    expect(html).not.toContain('root-1 ·')
    expect(html).not.toContain('2026-')
  })

  it('链上有未关闭条目徽标红色、全链已关闭中性灰', () => {
    expect(chain()).toContain('is-err')
    expect(chain({ unclosedCount: 0 })).toContain('is-mut')
  })

  it('孤条不渲染徽标、chevron 占位隐藏；点行语义归回调', () => {
    const html = renderToStaticMarkup(
      createElement(BugChainItem, {
        rootBugId: 'solo-1',
        summary: '孤条摘要',
        status: 'open',
        errorType: undefined,
        recurrenceCount: 0,
        unclosedCount: 1,
        chain: [
          {
            bugId: 'solo-1',
            summary: '孤条摘要',
            bugStatus: 'open',
          },
        ],
        expanded: false,
        onToggle: () => {},
        onOpenBug: () => {},
      }),
    )
    expect(html).not.toContain('data-dswf-bug-badge')
    expect(html).toContain('visibility:hidden')
  })

  it('展开态渲染子行：定位词「链根/复发i」+ 摘要；收起态不渲染', () => {
    const open = chain({ expanded: true })
    expect(open).toContain('data-dswf-bug-sub="root-1"')
    expect(open).toContain('data-dswf-bug-sub="rec-1"')
    expect(open).toContain('>链根<')
    expect(open).toContain('>复发1<')
    expect(open).toContain('>复发2<')
    const closed = chain()
    expect(closed).not.toContain('data-dswf-bug-sub')
  })
})
