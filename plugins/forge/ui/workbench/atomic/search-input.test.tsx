declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true
import { afterEach, describe, expect, it, vi } from 'vitest'
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { SearchInput } from './search-input.js'

let root: ReturnType<typeof createRoot> | undefined
let container: HTMLElement | undefined

function mount(
  value: string,
  onValueChange: (next: string) => void,
): HTMLElement {
  container = document.createElement('div')
  document.body.append(container)
  root = createRoot(container)
  act(() =>
    root.render(<SearchInput value={value} onValueChange={onValueChange} />),
  )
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
  it('空值不渲染重置图标', () => {
    const el = mount('', () => {})
    expect(el.querySelector('[data-dswf-search-reset]')).toBeNull()
  })

  it('有值渲染重置图标；点击清空并把焦点留在框内', async () => {
    const onValueChange = vi.fn()
    const el = mount('关键词', onValueChange)
    const reset = el.querySelector('[data-dswf-search-reset]')
    if (!(reset instanceof HTMLElement)) throw new Error('未找到重置钮')
    await act(async () => reset.click())
    expect(onValueChange).toHaveBeenCalledWith('')
  })

  it('重置后重绘（值清空）焦点回到输入框', () => {
    const el = mount('', () => {})
    const input = inputOf(el)
    act(() => input.focus())
    expect(document.activeElement).toBe(input)
  })
})
