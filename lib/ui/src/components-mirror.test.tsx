import { describe, expect, it } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import {
  DEFAULT_MARKDOWN_LABELS,
  IconFlameFillRegular,
  MarkdownDoc,
  isoTimeLabelZh,
  stripMarkdownFrontmatter,
  timeLabelZh,
} from './components-mirror.js'

describe('MarkdownDoc', () => {
  it('body 形态（缺省 variant）：包装锚 + 正文经官方 MarkdownText 渲染', () => {
    const markup = renderToStaticMarkup(
      <MarkdownDoc text={'# 标题\n\n正文段落。'} />,
    )
    expect(markup).toContain('data-dswf-markdown="body"')
    expect(markup).toContain('dswf-markdown')
    expect(markup).toContain('正文段落。')
  })

  it('frontmatter 剥离：正文不含元数据字段', () => {
    const markup = renderToStaticMarkup(
      <MarkdownDoc text={'---\ntitle: 内部元数据\n---\n\n可见正文'} />,
    )
    expect(markup).toContain('可见正文')
    expect(markup).not.toContain('内部元数据')
  })

  it('compact variant + className 透传', () => {
    const markup = renderToStaticMarkup(
      <MarkdownDoc text="正文" variant="compact" className="dswf-extra" />,
    )
    expect(markup).toContain('data-dswf-markdown="compact"')
    expect(markup).toContain('dswf-markdown dswf-extra')
  })
})

describe('stripMarkdownFrontmatter', () => {
  it('闭 fence 剥离；未闭合 fence 原样返回；无 frontmatter 原样返回', () => {
    expect(stripMarkdownFrontmatter('---\na: 1\n---\n\n正文')).toBe('正文')
    expect(stripMarkdownFrontmatter('---\na: 1')).toBe('---\na: 1')
    expect(stripMarkdownFrontmatter('普通正文')).toBe('普通正文')
  })
})

describe('IconFlameFillRegular', () => {
  it('svg 图标：缺省 13px，size/className 可调', () => {
    const markup = renderToStaticMarkup(<IconFlameFillRegular />)
    expect(markup).toContain('width="13"')
    expect(markup).toContain('viewBox="0 0 16 16"')
    expect(markup).toContain('aria-hidden="true"')
    const sized = renderToStaticMarkup(
      <IconFlameFillRegular size={20} className="dswf-flame" />,
    )
    expect(sized).toContain('width="20"')
    expect(sized).toContain('dswf-flame')
  })
})

describe('时间标签纯函数', () => {
  const NOW = Date.parse('2026-12-11T12:00:00Z')

  it('timeLabelZh：months 桶；isoTimeLabelZh fail-soft', () => {
    expect(timeLabelZh(NOW - 2 * 30 * 86_400_000, NOW)).toBe('2 个月前')
    expect(isoTimeLabelZh('bad', NOW)).toBe('bad')
  })
})

describe('labels 常量', () => {
  it('DEFAULT_MARKDOWN_LABELS 冻结（引用稳定契约）', () => {
    expect(Object.isFrozen(DEFAULT_MARKDOWN_LABELS))
    expect(DEFAULT_MARKDOWN_LABELS.footnotes).toBe('脚注')
  })
})
