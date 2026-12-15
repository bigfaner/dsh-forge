// 覆盖层宿主行为单测（真实 DOM——重试回调与内容恒挂载）。
declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { ReactNode } from 'react'
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { WorkbenchOverlay } from './overlay.js'
import type { WorkbenchPhase } from './overlay.js'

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

const CONTENT = <div data-dswf-overlay-content="kept">既有内容</div>

function overlayOf(phase: WorkbenchPhase, onRetry?: () => void): HTMLElement {
  return mount(
    <WorkbenchOverlay phase={phase} message="提示" onRetry={onRetry}>
      {CONTENT}
    </WorkbenchOverlay>,
  )
}

describe('WorkbenchOverlay（覆盖层宿主）', () => {
  it('ready 相位零覆盖层，内容直接呈现', () => {
    const el = overlayOf('ready')
    expect(el.querySelector('[data-dswf-overlay]')).toBeNull()
    expect(
      el.querySelector('[data-dswf-overlay-content="kept"]'),
    ).not.toBeNull()
  })

  it('加载态覆盖层在场且既有内容零卸载', () => {
    const el = overlayOf('loading')
    expect(el.querySelector('[data-dswf-overlay="loading"]')).not.toBeNull()
    expect(
      el.querySelector('[data-dswf-overlay-content="kept"]'),
    ).not.toBeNull()
    expect(el.textContent).toContain('加载中…')
  })

  it('空态经 EmptyState 明确呈现', () => {
    const el = overlayOf('empty')
    expect(el.querySelector('[data-dswf-overlay="empty"]')).not.toBeNull()
    expect(el.querySelector('[data-dswf-empty=""]')).not.toBeNull()
  })

  it('错误态重试入口点击触发注入回调，内容零卸载', () => {
    const onRetry = vi.fn()
    const el = overlayOf('error', onRetry)
    const retry = el.querySelector<HTMLButtonElement>(
      '[data-dswf-overlay-retry]',
    )
    expect(retry).not.toBeNull()
    expect(
      el.querySelector('[data-dswf-overlay-content="kept"]'),
    ).not.toBeNull()
    act(() => retry?.click())
    expect(onRetry).toHaveBeenCalledTimes(1)
  })

  it('错误态零回调不渲染重试入口', () => {
    const el = overlayOf('error')
    expect(el.querySelector('[data-dswf-overlay="error"]')).not.toBeNull()
    expect(el.querySelector('[data-dswf-overlay-retry]')).toBeNull()
  })
})
