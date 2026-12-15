// 页面框架单测（静态标记面——几何断言归独立壳 Playwright，vitest 无布局引擎）。
import { describe, expect, it, vi } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { WorkbenchFrame } from './frame.js'
import type { WorkbenchBlockSpec, WorkbenchFrameProps } from './frame.js'
import type { ForgeWorkbenchProps } from '../skeleton/slots.js'

const service = {
  register: vi.fn(() => (): void => undefined),
} satisfies ForgeWorkbenchProps['service']

const entryFace = { id: 'forge-workbench' }

function propsOf(overrides: Partial<WorkbenchFrameProps>): WorkbenchFrameProps {
  return {
    service,
    entry: entryFace,
    active: true,
    conversation: null,
    slots: {
      header: null,
      main: null,
      pageViews: null,
      session: null,
      overlay: null,
    },
    ...overrides,
  }
}

function markupOf(overrides: Partial<WorkbenchFrameProps>): string {
  return renderToStaticMarkup(<WorkbenchFrame {...propsOf(overrides)} />)
}

describe('WorkbenchFrame（页面框架——五插槽组装）', () => {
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

  it('会话位按骨架给的节点取值渲染：节点在场即并排定宽板，缺席不占列', () => {
    const withSession = markupOf({
      conversation: <div data-dswf-native-conversation="visible" />,
      slots: {
        header: null,
        main: null,
        pageViews: null,
        session: <div data-dswf-native-conversation="visible" />,
        overlay: null,
      },
    })
    expect(withSession).toContain('data-dswf-workbench-session=""')
    expect(withSession).toContain('data-dswf-native-conversation="visible"')
    const withoutSession = markupOf({})
    expect(withoutSession).not.toContain('data-dswf-workbench-session')
  })

  it('页内视图位与覆盖层位为无状态容器（插槽内容原样渲染）', () => {
    const html = markupOf({
      slots: {
        header: null,
        main: null,
        pageViews: <div data-dswf-page-view="overview" />,
        session: null,
        overlay: <div data-dswf-detail-floater="task" />,
      },
    })
    expect(html).toContain('data-dswf-workbench-pageviews=""')
    expect(html).toContain('data-dswf-page-view="overview"')
    expect(html).toContain('data-dswf-workbench-overlays=""')
    expect(html).toContain('data-dswf-detail-floater="task"')
  })

  it('主区块位并排排出四个区块位（缺省四空块）', () => {
    const html = markupOf({ containerWidth: 1440 })
    expect(html.match(/data-dswf-block=/g)).toHaveLength(4)
    expect(html).toContain('data-dswf-workbench-blocks=""')
  })

  it('容器宽度覆盖 ≥ 900 落并排排布标记', () => {
    const html = markupOf({ containerWidth: 1440 })
    expect(html).toContain('data-dswf-arrange="side-by-side"')
  })

  it('容器宽度覆盖 < 900 落纵向堆叠标记', () => {
    const html = markupOf({ containerWidth: 788 })
    expect(html).toContain('data-dswf-arrange="stacked"')
  })

  it('堆叠态：次要区块带折叠标记；并排态无折叠标记', () => {
    const blocks: readonly WorkbenchBlockSpec[] = [
      { content: null },
      { content: null },
      { content: null, secondary: true },
      { content: null },
    ]
    const stacked = markupOf({ blocks, containerWidth: 788 })
    expect(stacked).toContain('data-collapsed=""')
    const sideBySide = markupOf({ blocks, containerWidth: 1440 })
    expect(sideBySide).not.toContain('data-collapsed')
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
