declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true
import { afterEach, describe, expect, it, vi } from 'vitest'
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { SearchInput, type SearchInputProps } from './search-input.js'

let root: ReturnType<typeof createRoot> | undefined
let container: HTMLElement | undefined

function mount(props: SearchInputProps): HTMLElement {
  container = document.createElement('div')
  document.body.append(container)
  root = createRoot(container)
  act(() => root.render(<SearchInput {...props} />))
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

function inputOf(el: HTMLElement): HTMLInputElement {
  const input = el.querySelector('input')
  if (!(input instanceof HTMLInputElement)) throw new Error('未找到 input')
  return input
}

describe('SearchInput', () => {
  it('无筛选条件（active 缺省且值为空）不渲染重置图标', () => {
    const el = mount({ value: '', onValueChange: () => {} })
    expect(el.querySelector('[data-dswf-search-reset]')).toBeNull()
  })

  it('active=false 时即使有值也不渲染重置图标（显示 = 实际生效的筛选）', () => {
    const el = mount({
      value: '关键词',
      onValueChange: () => {},
      active: false,
    })
    expect(el.querySelector('[data-dswf-search-reset]')).toBeNull()
  })

  it('存在筛选条件（仅其它筛选、关键词为空）即渲染重置图标', () => {
    const el = mount({ value: '', onValueChange: () => {}, active: true })
    expect(el.querySelector('[data-dswf-search-reset]')).not.toBeNull()
  })

  it('重置图标可访问名称为「清除全部筛选」', () => {
    const el = mount({ value: '关键词', onValueChange: () => {} })
    const reset = el.querySelector('[data-dswf-search-reset]')
    if (!(reset instanceof HTMLElement)) throw new Error('未找到重置钮')
    expect(reset.getAttribute('aria-label')).toBe('清除全部筛选')
  })

  it('点击重置走 onReset（清掉全部筛选），焦点留在输入框内', async () => {
    const onReset = vi.fn()
    const el = mount({ value: '关键词', onValueChange: () => {}, onReset })
    const reset = el.querySelector('[data-dswf-search-reset]')
    if (!(reset instanceof HTMLElement)) throw new Error('未找到重置钮')
    const input = inputOf(el)
    act(() => input.focus())
    await act(async () => reset.click())
    expect(onReset).toHaveBeenCalledTimes(1)
    expect(document.activeElement).toBe(input)
  })

  it('未传 onReset 时重置仅清空关键词', async () => {
    const onValueChange = vi.fn()
    const el = mount({ value: '关键词', onValueChange })
    const reset = el.querySelector('[data-dswf-search-reset]')
    if (!(reset instanceof HTMLElement)) throw new Error('未找到重置钮')
    await act(async () => reset.click())
    expect(onValueChange).toHaveBeenCalledWith('')
  })

  it('输入过程焦点保持在输入框内', () => {
    const el = mount({ value: '', onValueChange: () => {} })
    const input = inputOf(el)
    act(() => input.focus())
    act(() => {
      input.value = '关'
      input.dispatchEvent(new Event('input', { bubbles: true }))
    })
    expect(document.activeElement).toBe(input)
  })
})
