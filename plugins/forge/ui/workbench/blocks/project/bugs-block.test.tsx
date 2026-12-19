import { act } from 'react'
import { createElement, useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import type {
  BugWorkbenchPage,
  BugWorkbenchQuery,
} from '@dsh-forge/lib-api/dto/bugs'
import { BugChainItem, BugsBlock } from './bugs-block.js'
import { bugsPageReadOf } from '../../page/index.js'
import type { WorkbenchHandles } from '../../page/data/faces.js'

function render(props: Parameters<typeof BugsBlock>[0]): string {
  return renderToStaticMarkup(createElement(BugsBlock, props))
}

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true

function mountBugsBlock(renderBlock: () => Parameters<typeof BugsBlock>[0]): {
  html: () => string
  notify: () => void
  unmount: () => void
} {
  const container = document.createElement('div')
  document.body.append(container)
  const listeners = new Set<() => void>()
  const root = createRoot(container)
  const Root = (): React.JSX.Element => {
    const [, tick] = useState(0)
    useEffect(() => {
      const listener = (): void => tick((value) => value + 1)
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    }, [])
    return createElement(BugsBlock, renderBlock())
  }
  const notify = (): void => {
    act(() => {
      for (const listener of listeners) listener()
    })
  }
  act(() => {
    root.render(createElement(Root))
  })
  return {
    html: () => container.innerHTML,
    notify,
    unmount: () => {
      act(() => {
        root.unmount()
      })
      container.remove()
    },
  }
}

function emptyPage(): BugWorkbenchPage {
  return {
    total: 0,
    unfilteredTotal: 0,
    rows: [],
    sourceOptions: [],
    stats: {
      recurrenceChains: [],
      pending: {
        unclosed: 0,
        open: 0,
        unresolved: 0,
        recurrenceUnclosed: 0,
      },
      errorTypes: [],
    },
  }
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

describe('缺陷块读失败不循环（请求风暴回归钉）', () => {
  it('读面持续失败：父组件多次重渲染（每次传新 readPage 闭包）调用次数有界，无未捕获 rejection', async () => {
    let calls = 0
    const probe = mountBugsBlock(() => ({
      projectId: 'p1',
      readPage: async () => {
        calls += 1
        throw new Error('rpc storm probe failure')
      },
    }))
    await act(async () => {})
    const before = calls
    for (let i = 0; i < 5; i++) probe.notify()
    await act(async () => {})
    expect(calls).toBe(before)
    expect(calls).toBeGreaterThan(0)
    probe.unmount()
  })

  it('失败落「暂不可用 + 重试」态；点重试恰好再读一次，成功即恢复数据', async () => {
    let calls = 0
    let fail = true
    const readPage = vi.fn(async (): Promise<BugWorkbenchPage> => {
      calls += 1
      if (fail) throw new Error('down')
      return { ...emptyPage(), total: 3, unfilteredTotal: 3 }
    })
    const probe = mountBugsBlock(() => ({ projectId: 'p1', readPage }))
    await act(async () => {})
    expect(calls).toBe(1)
    expect(probe.html()).toContain('data-dswf-bug-unavailable=""')
    const retryButton = document.querySelector(
      '[data-dswf-bug-retry]',
    ) as HTMLButtonElement | null
    expect(retryButton).not.toBeNull()
    fail = false
    await act(async () => {
      retryButton!.click()
    })
    await act(async () => {})
    expect(calls).toBe(2)
    expect(probe.html()).not.toContain('data-dswf-bug-unavailable=""')
    probe.unmount()
  })

  it('整页非激活期间零拉取；激活后恰好一次', async () => {
    let active = false
    let calls = 0
    const probe = mountBugsBlock(() => ({
      projectId: 'p1',
      active,
      readPage: async () => {
        calls += 1
        return emptyPage()
      },
    }))
    await act(async () => {})
    expect(calls).toBe(0)
    active = true
    probe.notify()
    await act(async () => {})
    expect(calls).toBe(1)
    probe.notify()
    await act(async () => {})
    expect(calls).toBe(1)
    probe.unmount()
  })
})

describe('关键词 300ms 去抖', () => {
  it('连续击键窗口内零查询，停顿 300ms 后恰好一次', async () => {
    vi.useFakeTimers()
    try {
      let calls = 0
      const probe = mountBugsBlock(() => ({
        projectId: 'p1',
        readPage: async () => {
          calls += 1
          return emptyPage()
        },
      }))
      await act(async () => {
        await vi.advanceTimersByTimeAsync(0)
      })
      const initialCalls = calls
      expect(initialCalls).toBe(1)
      const input = document.querySelector(
        '[data-dswf-search="bugs"] input',
      ) as HTMLInputElement | null
      expect(input).not.toBeNull()
      const nativeValueSetter = Object.getOwnPropertyDescriptor(
        HTMLInputElement.prototype,
        'value',
      )!.set!
      for (const next of ['a', 'ab', 'abc']) {
        await act(async () => {
          nativeValueSetter.call(input!, next)
          input!.dispatchEvent(new Event('input', { bubbles: true }))
        })
      }
      expect(probe.html()).toContain('data-dswf-search-reset')
      expect(calls).toBe(initialCalls)
      await act(async () => {
        await vi.advanceTimersByTimeAsync(300)
      })
      expect(calls).toBe(initialCalls + 1)
      probe.unmount()
    } finally {
      vi.useRealTimers()
    }
  })
})

describe('空 projectId 守卫（不可用态而非悬挂加载）', () => {
  const EMPTY_QUERY: BugWorkbenchQuery = { projectId: '', limit: 10 }

  function handlesOf(
    workbenchPage: (q: BugWorkbenchQuery) => Promise<BugWorkbenchPage>,
  ): Pick<WorkbenchHandles, 'bugs' | 'diag'> {
    return {
      diag: () => undefined,
      bugs: { workbenchPage, list: async () => [] },
    }
  }

  it('空 projectId：readPage 800ms 内结算为不可用（reject），不悬挂', async () => {
    const readPage = bugsPageReadOf(
      handlesOf(async () => emptyPage()),
      '',
    )
    const outcome = await Promise.race([
      readPage(EMPTY_QUERY).then(
        () => 'resolved' as const,
        () => 'rejected' as const,
      ),
      new Promise<'hang'>((resolve) => {
        setTimeout(() => resolve('hang'), 800)
      }),
    ])
    expect(outcome).toBe('rejected')
  })

  it('空 projectId：缺陷块 800ms 内落不可用态、零读请求；锚落位后自动恢复读取', async () => {
    let pid: string | null = ''
    const workbenchPage = vi.fn(
      async (): Promise<BugWorkbenchPage> => ({
        ...emptyPage(),
        total: 2,
        unfilteredTotal: 2,
      }),
    )
    const handles = handlesOf(workbenchPage)
    const probe = mountBugsBlock(() => ({
      projectId: pid ?? '',
      readPage: bugsPageReadOf(handles, pid),
    }))
    await act(async () => {})
    expect(workbenchPage).not.toHaveBeenCalled()
    expect(probe.html()).toContain('data-dswf-bug-unavailable=""')
    expect(probe.html()).not.toContain('data-dswf-overlay="loading"')
    pid = 'p1'
    probe.notify()
    await act(async () => {})
    expect(workbenchPage).toHaveBeenCalledTimes(1)
    expect(probe.html()).not.toContain('data-dswf-bug-unavailable=""')
    probe.unmount()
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
