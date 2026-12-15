declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { ReactNode } from 'react'
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { BlockCardHeader } from './block-header.js'
import {
  SCROLL_LIST_DEFAULT_PAGE_SIZE,
  ScrollableList,
  moreLabelOf,
} from './scrollable-list.js'

let root: ReturnType<typeof createRoot> | undefined
let container: HTMLElement | undefined

function mount(ui: ReactNode): HTMLElement {
  container = document.createElement('div')
  document.body.append(container)
  root = createRoot(container)
  act(() => root.render(ui))
  return container
}

afterEach(async () => {
  if (root !== undefined && container !== undefined) {
    await act(async () => root.unmount())
    container.remove()
    root = undefined
    container = undefined
  }
})

describe('ScrollableList', () => {
  const EMPTY = {
    emptyTitle: '无匹配对象',
    emptyDescription: '调整筛选或关键词',
  }

  it(`默认展示 ${SCROLL_LIST_DEFAULT_PAGE_SIZE} 条，底部「展开更多（还有 N 条）」`, () => {
    const items = Array.from({ length: 25 }, (_, i) => (
      <div key={i}>行 {i}</div>
    ))
    const el = mount(<ScrollableList items={items} {...EMPTY} />)
    expect(el.querySelectorAll('.dswf-scroll-list-body > *')).toHaveLength(10)
    const more = el.querySelector('[data-dswf-expand-more]')
    if (!(more instanceof HTMLElement)) throw new Error('未找到展开按钮')
    expect(more.textContent).toBe('展开更多（还有 15 条）')
  })

  it('点展开每次再展 10 条；展完按钮消失', () => {
    const items = Array.from({ length: 15 }, (_, i) => (
      <div key={i}>行 {i}</div>
    ))
    const el = mount(<ScrollableList items={items} {...EMPTY} />)
    const more = () => el.querySelector('[data-dswf-expand-more]')
    if (!(more() instanceof HTMLElement)) throw new Error('未找到展开按钮')
    act(() => (more() as HTMLElement).click())
    expect(el.querySelectorAll('.dswf-scroll-list-body > *')).toHaveLength(15)
    expect(more()).toBeNull()
  })

  it('不足 10 条不显示展开按钮', () => {
    const el = mount(
      <ScrollableList items={[<div key="0">行</div>]} {...EMPTY} />,
    )
    expect(el.querySelector('[data-dswf-expand-more]')).toBeNull()
    expect(moreLabelOf(15, 10)).toBe('展开更多（还有 5 条）')
  })

  it('空态渲染 EmptyState 与「清除过滤」按钮', () => {
    const onClearFilters = vi.fn()
    const el = mount(
      <ScrollableList items={[]} {...EMPTY} onClearFilters={onClearFilters} />,
    )
    expect(el.textContent).toContain('无匹配对象')
    const clear = el.querySelector('[data-dswf-clear-filters]')
    if (!(clear instanceof HTMLElement)) throw new Error('未找到清除过滤')
    act(() => clear.click())
    expect(onClearFilters).toHaveBeenCalledTimes(1)
  })

  it('空态无 onClearFilters 时不渲染清除过滤', () => {
    const el = mount(<ScrollableList items={[]} {...EMPTY} />)
    expect(el.querySelector('[data-dswf-clear-filters]')).toBeNull()
  })
})

describe('BlockCardHeader', () => {
  it('标题 + 条数「N 条」+ 右侧插槽', () => {
    const el = mount(
      <BlockCardHeader
        title="Roadmap"
        count={3}
        trailing={<span>右侧</span>}
      />,
    )
    expect(el.textContent).toContain('Roadmap')
    expect(el.querySelector('.dswf-block-head-count')?.textContent).toBe('3 条')
    expect(el.querySelector('.dswf-block-head-trailing')?.textContent).toBe(
      '右侧',
    )
  })

  it('无条数无插槽时不渲染', () => {
    const el = mount(<BlockCardHeader title="Roadmap" />)
    expect(el.querySelector('.dswf-block-head-count')).toBeNull()
    expect(el.querySelector('.dswf-block-head-trailing')).toBeNull()
  })
})
