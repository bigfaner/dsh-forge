// 页面框架单测（静态标记面——几何断言归独立壳 Playwright，vitest 无布局引擎；收起态切换走真实 DOM）。
declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true
import { describe, expect, it, vi } from 'vitest'
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { renderToStaticMarkup } from 'react-dom/server'
import { WorkbenchFrame } from './frame.js'
import type { WorkbenchBlockSpec, WorkbenchFrameProps } from './frame.js'
import type { ForgeWorkbenchProps } from '../skeleton/slots.js'
import { WORKBENCH_LAYOUT_CSS } from './styles.js'

const service = {
  register: vi.fn(() => (): void => undefined),
} satisfies ForgeWorkbenchProps['service']

const entryFace = { id: 'forge-workbench' }

function propsOf(overrides: Partial<WorkbenchFrameProps>): WorkbenchFrameProps {
  return {
    service,
    entry: entryFace,
    active: true,
    slots: {
      header: null,
      main: null,
      pageViews: null,
      overlay: null,
    },
    ...overrides,
  }
}

function markupOf(overrides: Partial<WorkbenchFrameProps>): string {
  return renderToStaticMarkup(<WorkbenchFrame {...propsOf(overrides)} />)
}

describe('WorkbenchFrame（页面框架——四插槽组装）', () => {
  it('顶栏标记在同一文档内恰好一个（唯一工具栏）', () => {
    const html = markupOf({})
    expect(html.match(/data-dsh-workbench-toolbar/g)).toHaveLength(1)
  })

  it('顶栏挂在框架文档之内（不挂到框架外）', () => {
    const html = markupOf({})
    const frameStart = html.indexOf('data-dswf-workbench-frame')
    const toolbar = html.indexOf('data-dsh-workbench-toolbar')
    expect(frameStart).toBeGreaterThanOrEqual(0)
    expect(toolbar).toBeGreaterThan(frameStart)
  })

  it('顶栏壳渲染插槽头内容（内容由插槽填，壳零业务语义）', () => {
    const html = markupOf({
      slots: { header: <span>面包屑位</span> } as WorkbenchFrameProps['slots'],
    })
    expect(html).toContain('面包屑位')
  })

  it('宿主属性原样下传：条目 id 与激活态落框架锚', () => {
    const html = markupOf({})
    expect(html).toContain('data-dswf-workbench-frame="forge-workbench"')
    expect(html).toContain('data-dswf-active=""')
    expect(service.register).not.toHaveBeenCalled()
  })

  it('框架零自绘会话槽：会话区归宿主原生渲染（标准分栏），框架不输出会话锚', () => {
    const html = markupOf({})
    expect(html).not.toContain('data-dswf-workbench-session')
    expect(html).not.toContain('data-dswf-session')
  })

  it('页内视图位与覆盖层位为无状态容器（插槽内容原样渲染）', () => {
    const html = markupOf({
      slots: {
        header: null,
        main: null,
        pageViews: <div data-dswf-page-view="overview" />,
        overlay: <div data-dswf-detail-floater="task" />,
      },
    })
    expect(html).toContain('data-dswf-workbench-pageviews=""')
    expect(html).toContain('data-dswf-page-view="overview"')
    expect(html).toContain('data-dswf-workbench-overlays=""')
    expect(html).toContain('data-dswf-detail-floater="task"')
  })

  it('主区块位并排排出四个区块位（缺省四空块）', () => {
    const html = markupOf({})
    expect(html.match(/data-dswf-block=/g)).toHaveLength(4)
    expect(html).toContain('data-dswf-workbench-blocks=""')
  })

  it('排布标记以容器实际宽度为准（SSR 无容器观察 = 初始堆叠态；断点切换归独立壳 Playwright 夹具容器尺寸取证）', () => {
    const html = markupOf({})
    expect(html).toContain('data-dswf-arrange="stacked"')
  })

  it('堆叠态：不折叠——次要区块也不带折叠标记（用户裁决 2026-12-17 A，堆叠按 M2 原型不折叠）', () => {
    const blocks: readonly WorkbenchBlockSpec[] = [
      { content: null },
      { content: null },
      { content: null, secondary: true },
      { content: null },
    ]
    const stacked = markupOf({ blocks })
    expect(stacked).not.toContain('data-collapsed')
  })

  it('区块标题经原子卡头呈现（零业务语义内置）', () => {
    const blocks: readonly WorkbenchBlockSpec[] = [
      { title: '由页面装配传入' },
      {},
      {},
      {},
    ]
    const html = markupOf({ blocks })
    expect(html).toContain('dswf-block-head')
    expect(html).toContain('由页面装配传入')
  })
})

describe('WorkbenchFrame 收起/展开钮', () => {
  it('缺省展开态：顶栏尾位有收起钮，框架不带收起标记', () => {
    const html = markupOf({})
    expect(html).toContain('data-dswf-collapse-toggle="collapse"')
    expect(html).toContain('aria-label="收起 Forge 面板"')
    expect(html).not.toContain('data-dswf-collapsed')
  })

  it('点击切换收起/展开并落 localStorage（跨挂载保持）', async () => {
    localStorage.removeItem('dswf-forge.workbench.collapsed')
    const container = document.createElement('div')
    document.body.append(container)
    const root = createRoot(container)
    try {
      await act(async () => root.render(<WorkbenchFrame {...propsOf({})} />))
      const toggle = (): HTMLButtonElement => {
        const button = container.querySelector<HTMLButtonElement>(
          '[data-dswf-collapse-toggle]',
        )
        if (button === null) throw new Error('toggle absent')
        return button
      }
      await act(async () => toggle().click())
      expect(
        container
          .querySelector('.dswf-wb')
          ?.hasAttribute('data-dswf-collapsed'),
      ).toBe(true)
      expect(toggle().dataset.dswfCollapseToggle).toBe('expand')
      expect(localStorage.getItem('dswf-forge.workbench.collapsed')).toBe('1')
      await act(async () => toggle().click())
      expect(
        container
          .querySelector('.dswf-wb')
          ?.hasAttribute('data-dswf-collapsed'),
      ).toBe(false)
      expect(localStorage.getItem('dswf-forge.workbench.collapsed')).toBe('0')
    } finally {
      await act(async () => root.unmount())
      container.remove()
      localStorage.removeItem('dswf-forge.workbench.collapsed')
    }
  })

  it('收起态隐藏规则显式放过钮自身（钮是顶栏直接子元素，:has 不匹配自身）', () => {
    const rule = WORKBENCH_LAYOUT_CSS.split('\n').find((line) =>
      line.includes('.dswf-wb-toolbar > *:not('),
    )
    expect(rule).toContain(
      ':not(.dswf-wb-new-session):not(.dswf-wb-collapse-toggle):not(',
    )
  })

  it('挂载时读回已持久化的收起态', async () => {
    localStorage.setItem('dswf-forge.workbench.collapsed', '1')
    const container = document.createElement('div')
    document.body.append(container)
    const root = createRoot(container)
    try {
      await act(async () => root.render(<WorkbenchFrame {...propsOf({})} />))
      expect(
        container
          .querySelector('.dswf-wb')
          ?.hasAttribute('data-dswf-collapsed'),
      ).toBe(true)
    } finally {
      await act(async () => root.unmount())
      container.remove()
      localStorage.removeItem('dswf-forge.workbench.collapsed')
    }
  })
})

describe('WorkbenchFrame 新会话钮（台内唯一新会话入口）', () => {
  it('未注入 onNewSession 时不渲染（零业务语义内置）', () => {
    expect(markupOf({})).not.toContain('data-dswf-new-session')
  })

  it('展开态钮只有图标；收起态钮带「新会话」文字', () => {
    const expanded = markupOf({ onNewSession: vi.fn() })
    const button = expanded.slice(
      expanded.indexOf('data-dswf-new-session'),
      expanded.indexOf('</button>', expanded.indexOf('data-dswf-new-session')),
    )
    expect(button.replace(/aria-label="[^"]*"/, '')).not.toContain('新会话')
    localStorage.setItem('dswf-forge.workbench.collapsed', '1')
    try {
      const collapsedHtml = markupOf({ onNewSession: vi.fn() })
      const collapsedButton = collapsedHtml.slice(
        collapsedHtml.indexOf('data-dswf-new-session'),
        collapsedHtml.indexOf(
          '</button>',
          collapsedHtml.indexOf('data-dswf-new-session'),
        ),
      )
      expect(collapsedButton).toContain('新会话')
    } finally {
      localStorage.removeItem('dswf-forge.workbench.collapsed')
    }
  })

  it('注入后渲染在顶栏首位，点击调注入回调', async () => {
    const onNewSession = vi.fn()
    const html = markupOf({ onNewSession })
    expect(html.indexOf('data-dswf-new-session')).toBeLessThan(
      html.indexOf('data-dswf-collapse-toggle'),
    )
    const container = document.createElement('div')
    document.body.append(container)
    const root = createRoot(container)
    try {
      await act(async () =>
        root.render(<WorkbenchFrame {...propsOf({ onNewSession })} />),
      )
      await act(async () =>
        container
          .querySelector<HTMLButtonElement>('[data-dswf-new-session]')
          ?.click(),
      )
      expect(onNewSession).toHaveBeenCalledTimes(1)
    } finally {
      await act(async () => root.unmount())
      container.remove()
    }
  })
})

describe('WorkbenchFrame 四态占位（经覆盖层宿主）', () => {
  it('缺省 ready 相位无覆盖层', () => {
    const html = markupOf({})
    expect(html).toContain('data-dswf-overlay-host="ready"')
    expect(html).not.toContain('data-dswf-overlay=')
  })

  it('加载态以覆盖层呈现且不卸载既有内容', () => {
    const blocks: readonly WorkbenchBlockSpec[] = [
      { content: <div data-dswf-block-content="kept" /> },
      {},
      {},
      {},
    ]
    const html = markupOf({ blocks, phase: 'loading' })
    expect(html).toContain('data-dswf-overlay="loading"')
    expect(html).toContain('data-dswf-block-content="kept"')
    expect(html).toContain('加载中…')
  })

  it('空态有明确呈现', () => {
    const html = markupOf({ phase: 'empty' })
    expect(html).toContain('data-dswf-overlay="empty"')
    expect(html).toContain('data-dswf-empty=""')
    expect(html).toContain('暂无内容')
  })

  it('错误态带重试入口（重试回调经属性注入）', () => {
    const html = markupOf({
      phase: 'error',
      stateMessage: '服务不可达',
      onRetry: vi.fn(),
    })
    expect(html).toContain('data-dswf-overlay="error"')
    expect(html).toContain('data-dswf-overlay-retry=""')
    expect(html).toContain('服务不可达')
  })

  it('错误态未注入重试回调时不渲染重试入口', () => {
    const html = markupOf({ phase: 'error' })
    expect(html).toContain('data-dswf-overlay="error"')
    expect(html).not.toContain('data-dswf-overlay-retry')
  })
})
