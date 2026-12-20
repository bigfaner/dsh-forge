import { describe, expect, it, vi } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { ForgeWorkbenchPage } from './index.js'
import type { ForgeWorkbenchPageProps } from './index.js'
import type { WorkbenchPhase } from '../layout/index.js'

const pageSourceFiles = [
  'index.tsx',
  'header.tsx',
  'main.tsx',
  'page-views.tsx',
  'overlay.tsx',
] as const

function pageSourceOf(file: string): string {
  return readFileSync(
    join(process.cwd(), 'plugins/forge/ui/workbench/page', file),
    'utf8',
  )
}

const service = {
  register: vi.fn(() => (): void => undefined),
} satisfies ForgeWorkbenchPageProps['service']

const entryFace = { id: 'forge-workbench' }

function propsOf(
  overrides: Partial<ForgeWorkbenchPageProps>,
): ForgeWorkbenchPageProps {
  return {
    service,
    entry: entryFace,
    active: true,
    ...overrides,
  }
}

function markupOf(overrides: Partial<ForgeWorkbenchPageProps>): string {
  return renderToStaticMarkup(<ForgeWorkbenchPage {...propsOf(overrides)} />)
}

describe('ForgeWorkbenchPage（页面装配——四插槽落点）', () => {
  it('装配后四插槽均有落点：顶栏/主区块位/页内视图位/覆盖层宿主齐备（会话区归宿主，零自绘会话槽）', () => {
    const html = markupOf({})
    expect(html).toContain('data-dsh-workbench-toolbar')
    expect(html).toContain('data-dswf-workbench-main')
    expect(html.match(/data-dswf-block=/g)).toHaveLength(4)
    expect(html).toContain('data-dswf-workbench-pageviews')
    expect(html).toContain('data-dswf-workbench-overlays')
    expect(html).not.toContain('data-dswf-workbench-session')
  })

  it('页内视图位按页面留分子段空位（项目概览、Spec 详情）', () => {
    const html = markupOf({})
    expect(html).toContain('data-dswf-page-view="overview"')
    expect(html).toContain('data-dswf-page-view="spec-detail"')
  })

  it('整页经布局框架渲染：骨架层根组件 → 页面装配 → 布局 → 原子链路可渲染', () => {
    const html = markupOf({})
    expect(html).toContain('data-dswf-workbench-frame="forge-workbench"')
    expect(html).toContain('dswf-wb')
  })
})

describe('ForgeWorkbenchPage（主区四态占位——经覆盖层宿主、属性注入可切换）', () => {
  const phases: readonly WorkbenchPhase[] = [
    'ready',
    'loading',
    'empty',
    'error',
  ]

  it('四态均可经装配属性呈现（缺省 ready 无覆盖层）', () => {
    expect(phases).toHaveLength(4)
    expect(markupOf({})).toContain('data-dswf-overlay-host="ready"')
    expect(markupOf({})).not.toContain('data-dswf-overlay=')
  })

  it('加载态：覆盖层呈现且既有内容不卸载', () => {
    const html = markupOf({ phase: 'loading' })
    expect(html).toContain('data-dswf-overlay="loading"')
    expect(html.match(/data-dswf-block=/g)).toHaveLength(4)
    expect(html).toContain('加载中…')
  })

  it('空态：覆盖层明确呈现', () => {
    const html = markupOf({ phase: 'empty', stateMessage: '暂无项目' })
    expect(html).toContain('data-dswf-overlay="empty"')
    expect(html).toContain('暂无项目')
  })

  it('错误态：带重试入口且单块占位不卸载', () => {
    const onRetry = vi.fn()
    const html = markupOf({
      phase: 'error',
      stateMessage: '服务不可达',
      onRetry,
    })
    expect(html).toContain('data-dswf-overlay="error"')
    expect(html).toContain('data-dswf-overlay-retry=""')
    expect(html).toContain('服务不可达')
    expect(html.match(/data-dswf-block=/g)).toHaveLength(4)
  })

  it('错误态未注入重试回调时不渲染重试入口', () => {
    const html = markupOf({ phase: 'error' })
    expect(html).toContain('data-dswf-overlay="error"')
    expect(html).not.toContain('data-dswf-overlay-retry')
  })

  it('相位切换经属性注入生效：同一路径两相位产出不同覆盖层', () => {
    const loading = markupOf({ phase: 'loading' })
    const ready = markupOf({ phase: 'ready' })
    expect(loading).toContain('data-dswf-overlay="loading"')
    expect(ready).not.toContain('data-dswf-overlay=')
  })
})

describe('ForgeWorkbenchPage（标准分栏会话面收口）', () => {
  it('页面装配零自绘会话槽与自绘 hero：会话区形态（hero/对话视图）全由宿主原生承担', () => {
    const html = markupOf({})
    expect(html).not.toContain('data-dswf-session-guide')
    expect(html).not.toContain('data-dswf-session-hero')
    expect(html).not.toContain('data-dswf-native-conversation')
    expect(html).not.toContain('data-dswf-workbench-session')
  })

  it('页面源码零 session-hero 端口引用（自绘 hero 整链退役）', () => {
    for (const file of pageSourceFiles) {
      expect(pageSourceOf(file), file).not.toMatch(/session-hero|sessionHero/)
    }
  })

  it('首次进入零会话创建接口调用、零注册（装配层不发起创建）', () => {
    markupOf({})
    expect(service.register).not.toHaveBeenCalled()
    for (const file of pageSourceFiles) {
      expect(pageSourceOf(file), file).not.toMatch(
        /\bnewSession\s*\(|\bnewWorkspaceSession\s*\(|\bensureSession\s*\(/,
      )
    }
  })

  it('页面装配零取数、零定时器（非激活暂停与只装配纪律的结构自证）', () => {
    for (const file of pageSourceFiles) {
      const source = pageSourceOf(file)
      expect(source, file).not.toMatch(
        /\bfetch\s*\(|XMLHttpRequest|WebSocket|from\s+['"][^'"]*rpc/,
      )
      expect(source, file).not.toMatch(
        /\bsetInterval\b|\bsetTimeout\b|\brequestAnimationFrame\b/,
      )
    }
  })
})
