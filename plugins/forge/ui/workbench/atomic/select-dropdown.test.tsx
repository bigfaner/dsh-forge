declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { ReactElement } from 'react'
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import type { Root } from 'react-dom/client'
import {
  MultiSelectDropdown,
  SelectDropdown,
  type DropdownOption,
} from './select-dropdown.js'

const OPTIONS: readonly DropdownOption[] = [
  { value: 'a', label: '选项甲' },
  { value: 'b', label: '选项乙', count: 3 },
]

function mount(ui: ReactElement): {
  root: Root
  container: HTMLElement
  teardown: () => Promise<void>
} {
  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)
  act(() => root.render(ui))
  return {
    root,
    container,
    teardown: async () => {
      await act(async () => root.unmount())
      container.remove()
    },
  }
}

function q(container: HTMLElement, selector: string): HTMLElement {
  const el = container.querySelector(selector)
  if (!(el instanceof HTMLElement)) throw new Error(`未找到 ${selector}`)
  return el
}

function click(el: HTMLElement): void {
  act(() => el.click())
}

function press(el: HTMLElement, key: string): void {
  act(() =>
    el.dispatchEvent(
      new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }),
    ),
  )
}

let mounted: ReturnType<typeof mount> | undefined
async function settle(ui: ReactElement): Promise<HTMLElement> {
  mounted = mount(ui)
  return mounted.container
}

afterEach(async () => {
  if (mounted !== undefined) {
    await mounted.teardown()
    mounted = undefined
  }
})

describe('SelectDropdown（单选）', () => {
  it('点按钮展开选项，点选项回传并收起', async () => {
    const onSelect = vi.fn()
    const container = await settle(
      <SelectDropdown
        options={OPTIONS}
        selected={undefined}
        onSelect={onSelect}
      />,
    )
    click(q(container, '.dswf-select > button'))
    expect(container.querySelectorAll('[role="option"]')).toHaveLength(2)
    const rows = [...container.querySelectorAll('[role="option"]')]
    click(rows[1] as HTMLElement)
    expect(onSelect).toHaveBeenCalledWith('b')
    expect(container.querySelector('[role="option"]')).toBeNull()
  })

  it('Esc 收起并把焦点还给按钮', async () => {
    const container = await settle(
      <SelectDropdown options={OPTIONS} selected="a" onSelect={() => {}} />,
    )
    const button = q(container, '.dswf-select > button')
    click(button)
    const menu = container.querySelector('[role="listbox"]')
    if (!(menu instanceof HTMLElement)) throw new Error('未展开')
    act(() => menu.focus())
    press(menu, 'Escape')
    expect(container.querySelector('[role="option"]')).toBeNull()
    expect(document.activeElement).toBe(button)
  })

  it('键盘：ArrowDown 移动活动项，Enter 选中', async () => {
    const onSelect = vi.fn()
    const container = await settle(
      <SelectDropdown
        options={OPTIONS}
        selected={undefined}
        onSelect={onSelect}
      />,
    )
    click(q(container, '.dswf-select > button'))
    const menu = container.querySelector('[role="listbox"]')
    if (!(menu instanceof HTMLElement)) throw new Error('未展开')
    press(menu, 'ArrowDown')
    press(menu, 'Enter')
    expect(onSelect).toHaveBeenCalledWith('b')
    expect(container.querySelector('[role="option"]')).toBeNull()
  })

  it('选项带计数时按「N 条」展示', async () => {
    const container = await settle(
      <SelectDropdown options={OPTIONS} selected="b" onSelect={() => {}} />,
    )
    expect(q(container, '.dswf-select-value').textContent).toContain('3 条')
  })
})

describe('MultiSelectDropdown（多选）', () => {
  it('点选项后保持展开，可连续勾选', async () => {
    const onSelectionChange = vi.fn()
    const container = await settle(
      <MultiSelectDropdown
        options={OPTIONS}
        selected={[]}
        onSelectionChange={onSelectionChange}
      />,
    )
    click(q(container, '.dswf-select > button'))
    const rows = [...container.querySelectorAll('.dswf-select-row')]
    click(rows[0] as HTMLElement)
    expect(container.querySelector('.dswf-select-row')).not.toBeNull()
    click(rows[1] as HTMLElement)
    expect(onSelectionChange).toHaveBeenLastCalledWith(['b'])
  })

  it('allValue 档：选「全部」清空其余', async () => {
    const onSelectionChange = vi.fn()
    const container = await settle(
      <MultiSelectDropdown
        options={[
          { value: 'all', label: '全部' },
          { value: 'a', label: '选项甲' },
        ]}
        selected={['a']}
        onSelectionChange={onSelectionChange}
        allValue="all"
      />,
    )
    click(q(container, '.dswf-select > button'))
    const rows = [...container.querySelectorAll('.dswf-select-row')]
    click(rows[0] as HTMLElement)
    expect(onSelectionChange).toHaveBeenLastCalledWith(['all'])
  })

  it('多选无勾选显示「全部」，勾多项显示「已选 N 项」', async () => {
    const container = await settle(
      <MultiSelectDropdown
        options={OPTIONS}
        selected={['a', 'b']}
        onSelectionChange={() => {}}
      />,
    )
    expect(q(container, '.dswf-select-value').textContent).toBe('已选 2 项')
    const empty = await settle(
      <MultiSelectDropdown
        options={OPTIONS}
        selected={[]}
        onSelectionChange={() => {}}
      />,
    )
    expect(q(empty, '.dswf-select-value').textContent).toBe('全部')
    const single = await settle(
      <MultiSelectDropdown
        options={OPTIONS}
        selected={['a']}
        onSelectionChange={() => {}}
      />,
    )
    expect(q(single, '.dswf-select-value').textContent).toBe('选项甲')
  })

  it('引导词前缀随 leading 渲染在选中值之前', async () => {
    const container = await settle(
      <MultiSelectDropdown
        options={OPTIONS}
        selected={[]}
        onSelectionChange={() => {}}
        leading="状态："
      />,
    )
    expect(q(container, '.dswf-select-leading').textContent).toBe('状态：')
  })

  it('Esc 收起并把焦点还给按钮', async () => {
    const container = await settle(
      <MultiSelectDropdown
        options={OPTIONS}
        selected={[]}
        onSelectionChange={() => {}}
      />,
    )
    const button = q(container, '.dswf-select > button')
    click(button)
    const menu = container.querySelector('[role="listbox"]')
    if (!(menu instanceof HTMLElement)) throw new Error('未展开')
    act(() => menu.focus())
    press(menu, 'Escape')
    expect(document.activeElement).toBe(button)
  })
})

describe('焦点移出即收起（单选 / 多选共用）', () => {
  function outsideFocusTarget(): HTMLInputElement {
    const input = document.createElement('input')
    document.body.append(input)
    return input
  }

  function teardownOutside(input: HTMLInputElement): void {
    input.remove()
  }

  function blurToOutside(container: HTMLElement, outside: Element): void {
    const root = container.querySelector('.dswf-select')
    if (!(root instanceof HTMLElement)) throw new Error('未找到下拉根')
    act(() => {
      root.dispatchEvent(
        new FocusEvent('focusout', {
          relatedTarget: outside,
          bubbles: true,
        }),
      )
    })
  }

  it('单选：焦点移出根即收起', async () => {
    const container = await settle(
      <SelectDropdown options={OPTIONS} selected="a" onSelect={() => {}} />,
    )
    click(q(container, '.dswf-select > button'))
    expect(container.querySelector('[role="listbox"]')).not.toBeNull()
    const outside = outsideFocusTarget()
    try {
      blurToOutside(container, outside)
      expect(container.querySelector('[role="listbox"]')).toBeNull()
    } finally {
      teardownOutside(outside)
    }
  })

  it('多选：焦点移出根即收起', async () => {
    const container = await settle(
      <MultiSelectDropdown
        options={OPTIONS}
        selected={[]}
        onSelectionChange={() => {}}
      />,
    )
    click(q(container, '.dswf-select > button'))
    expect(container.querySelector('[role="listbox"]')).not.toBeNull()
    const outside = outsideFocusTarget()
    try {
      blurToOutside(container, outside)
      expect(container.querySelector('[role="listbox"]')).toBeNull()
    } finally {
      teardownOutside(outside)
    }
  })

  it('焦点在根内移动（菜单 ↔ 按钮）不收起', async () => {
    const container = await settle(
      <SelectDropdown options={OPTIONS} selected="a" onSelect={() => {}} />,
    )
    const button = q(container, '.dswf-select > button')
    click(button)
    const menu = container.querySelector('[role="listbox"]')
    if (!(menu instanceof HTMLElement)) throw new Error('未展开')
    act(() => menu.focus())
    act(() => button.focus())
    expect(container.querySelector('[role="listbox"]')).not.toBeNull()
  })
})
