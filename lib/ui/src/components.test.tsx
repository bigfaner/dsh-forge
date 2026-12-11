import { describe, expect, it } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import {
  EmptyState,
  ErrorBar,
  ModeChip,
  SkeletonRows,
  StateChip,
  isoTimeLabelZh,
  timeLabelZh,
} from './components.js'

describe('ErrorBar', () => {
  it('最小形态：role=alert + 文案 span，无重试钮', () => {
    const markup = renderToStaticMarkup(
      <ErrorBar
        className="dswf-sidebar-error"
        message="加载失败"
        retryClassName="dswf-text-btn"
      />,
    )
    expect(markup).toContain('role="alert"')
    expect(markup).toContain('加载失败')
    expect(markup).not.toContain('<button')
  })

  it('可选属性齐备形态：anchor / retryAnchor / textClassName / detail(title) / 重试钮', () => {
    const markup = renderToStaticMarkup(
      <ErrorBar
        className="dswf-sidebar-error"
        message="加载失败"
        retryClassName="dswf-text-btn"
        anchor="data-dswf-fb-error"
        retryAnchor="data-dswf-fb-error-retry"
        textClassName="dswf-error-text"
        detail="TypeError: boom"
        onRetry={() => {}}
      />,
    )
    expect(markup).toContain('data-dswf-fb-error=""')
    expect(markup).toContain('title="TypeError: boom"')
    expect(markup).toContain('data-dswf-fb-error-retry=""')
    expect(markup).toContain('dswf-error-text')
    expect(markup).toContain('<button')
    expect(markup).toContain('重试')
  })

  it('onRetry 缺席但 detail 在场：无重试钮，title 仍承载原始失败因', () => {
    const markup = renderToStaticMarkup(
      <ErrorBar
        className="dswf-error"
        message="保存失败"
        retryClassName="dswf-text-btn"
        detail="EACCES"
      />,
    )
    expect(markup).toContain('title="EACCES"')
    expect(markup).not.toContain('<button')
  })
})

describe('SkeletonRows', () => {
  it('rows 行占位 + aria-hidden + 锚名', () => {
    const markup = renderToStaticMarkup(
      <SkeletonRows
        className="dswf-skel"
        rowClassName="dswf-skel-row"
        rows={3}
        anchor="data-dswf-skel"
      />,
    )
    expect(markup).toContain('aria-hidden="true"')
    expect(markup).toContain('data-dswf-skel=""')
    expect(markup.match(/dswf-skel-row/g)).toHaveLength(3)
  })
})

describe('StateChip', () => {
  it('默认 class（dswf-state-chip）承载状态文案', () => {
    expect(renderToStaticMarkup(<StateChip status="进行中" />)).toContain(
      '进行中',
    )
    expect(renderToStaticMarkup(<StateChip status="进行中" />)).toContain(
      'dswf-state-chip',
    )
  })

  it('className 在场 = 追加透传', () => {
    expect(
      renderToStaticMarkup(<StateChip status="完成" className="dswf-extra" />),
    ).toContain('dswf-state-chip dswf-extra')
  })
})

describe('EmptyState', () => {
  it('最小形态：仅标题', () => {
    const markup = renderToStaticMarkup(<EmptyState title="暂无数据" />)
    expect(markup).toContain('data-dswf-empty=""')
    expect(markup).toContain('dswf-empty-title')
    expect(markup).toContain('暂无数据')
    expect(markup).not.toContain('dswf-empty-description')
    expect(markup).not.toContain('dswf-empty-action')
  })

  it('description 与 action 在场形态', () => {
    const markup = renderToStaticMarkup(
      <EmptyState
        title="暂无数据"
        description="先创建一个项目"
        action={<button type="button">新建</button>}
        className="dswf-pane-empty"
      />,
    )
    expect(markup).toContain('dswf-empty-description')
    expect(markup).toContain('先创建一个项目')
    expect(markup).toContain('dswf-empty-action')
    expect(markup).toContain('新建')
    expect(markup).toContain('dswf-empty dswf-pane-empty')
  })
})

describe('ModeChip', () => {
  it('未标记缺省：不可点 + 占位文案 + unmarked 锚', () => {
    const markup = renderToStaticMarkup(<ModeChip mode={undefined} />)
    expect(markup).toContain('data-dswf-mode-chip="unmarked"')
    expect(markup).toContain('未标记')
    expect(markup).toContain('disabled=""')
    expect(markup).not.toContain('dswf-mode-chip-dot')
  })

  it('有值有回调：可点 + 点名承载 mode', () => {
    const markup = renderToStaticMarkup(
      <ModeChip mode="expedition" onOpenChangeMode={() => {}} />,
    )
    expect(markup).toContain('data-dswf-mode-chip="expedition"')
    expect(markup).toContain('远征')
    expect(markup).toContain('dswf-mode-chip-dot')
    expect(markup).not.toContain('disabled')
  })

  it('有值无回调：只读呈现（disabled）', () => {
    const markup = renderToStaticMarkup(<ModeChip mode="blitz" />)
    expect(markup).toContain('突击')
    expect(markup).toContain('disabled=""')
  })
})

describe('时间标签纯函数', () => {
  const NOW = Date.parse('2026-12-11T12:00:00Z')

  it('timeLabelZh：now/minutes/days 桶', () => {
    expect(timeLabelZh(NOW, NOW)).toBe('刚刚')
    expect(timeLabelZh(NOW - 3 * 60_000, NOW)).toBe('3 分钟前')
    expect(timeLabelZh(NOW - 26 * 3_600_000, NOW)).toBe('1 天前')
  })

  it('isoTimeLabelZh：合法 ISO 走桶化；不可解析原文返回', () => {
    expect(isoTimeLabelZh('2026-12-11T11:58:00Z', NOW)).toBe('2 分钟前')
    expect(isoTimeLabelZh('not-a-date', NOW)).toBe('not-a-date')
  })
})
