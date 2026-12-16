import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { SpecListBlock } from './spec-list.js'
import type { SpecListItem } from './spec-list.js'

function render(
  props: {
    readonly loading?: boolean
    readonly specs?: readonly SpecListItem[]
  } = {},
): string {
  return renderToStaticMarkup(
    createElement(SpecListBlock, {
      specs: props.specs ?? [],
      onOpenSpec: () => {},
      onOpenTasks: () => {},
      loading: props.loading,
    }),
  )
}

const SPEC: SpecListItem = {
  slug: 's1',
  title: 'Spec 一',
  status: 'in_progress',
  acCount: 3,
  roadmapTitle: null,
  milestoneLabel: null,
}

describe('Spec 列表块渲染面', () => {
  it('块锚：kind=spec 的 .dswf-wb-block section', () => {
    const html = render()
    expect(html).toContain('data-dswf-block-kind="spec"')
  })

  it('loading 时块级加载覆盖层渲染在块 section 内（data-dswf-block-loading）', () => {
    const html = render({ loading: true, specs: [SPEC] })
    const sectionStart = html.indexOf('data-dswf-block-kind="spec"')
    const sectionEnd = html.indexOf('</section>', sectionStart)
    const overlayAt = html.indexOf('data-dswf-block-loading')
    expect(overlayAt).toBeGreaterThan(sectionStart)
    expect(overlayAt).toBeLessThan(sectionEnd)
    expect(html).toContain('加载中…')
  })

  it('非 loading 不渲染覆盖层', () => {
    expect(render({ specs: [SPEC] })).not.toContain('data-dswf-block-loading')
  })
})
