declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { ReactNode } from 'react'
import { act, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { DetailModal } from './detail-modal.js'
import { useEscSeam } from './esc-seam.js'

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

function bodyAnchor(): HTMLElement {
  const el = document.querySelector('[data-dswf-detail-body]')
  if (!(el instanceof HTMLElement)) throw new Error('未找到浮层焦点壳锚')
  return el
}

function pressEscape(target: HTMLElement): void {
  act(() => {
    target.dispatchEvent(
      new KeyboardEvent('keydown', {
        key: 'Escape',
        bubbles: true,
        cancelable: true,
      }),
    )
  })
}

describe('DetailModal 壳', () => {
  it('打开时焦点落在浮层本身（data-modal-autofocus 焦点壳），关闭后还焦点给触发元素', () => {
    function OpenableFixture(): ReactNode {
      const [open, setOpen] = useState(false)
      return (
        <>
          <button type="button" id="trigger" onClick={() => setOpen(true)}>
            打开
          </button>
          <DetailModal
            open={open}
            onClose={() => setOpen(false)}
            title="夹具浮层"
            closeLabel="关闭"
          >
            <p>内容</p>
          </DetailModal>
        </>
      )
    }
    mount(<OpenableFixture />)
    const trigger = document.querySelector('#trigger')
    if (!(trigger instanceof HTMLElement)) throw new Error('未找到触发元素')
    act(() => trigger.focus())
    expect(document.querySelector('[role="dialog"]')).toBeNull()
    act(() => trigger.click())
    expect(
      document.querySelector('[role="dialog"][aria-modal="true"]'),
    ).not.toBeNull()
    expect(document.activeElement).toBe(bodyAnchor())
    const close = document.querySelector('[aria-label="关闭"]')
    if (!(close instanceof HTMLElement)) throw new Error('未找到官方关闭钮')
    act(() => close.click())
    expect(document.querySelector('[role="dialog"]')).toBeNull()
    expect(document.activeElement).toBe(trigger)
  })

  it('seam 处理器先吃 Esc：弹窗保持打开；seam 层注销后 Esc 关闭弹窗', () => {
    function SeamConsumer(): ReactNode {
      const [active, setActive] = useState(true)
      useEscSeam((event) => {
        if (event.key !== 'Escape') return false
        setActive(false)
        return true
      }, active)
      return active ? <div data-dswf-seam-layer="" /> : null
    }
    const onClose = vi.fn()
    function Harness(): ReactNode {
      const [open, setOpen] = useState(true)
      return (
        <DetailModal
          open={open}
          onClose={() => {
            onClose()
            setOpen(false)
          }}
          title="夹具浮层"
          closeLabel="关闭"
        >
          <SeamConsumer />
        </DetailModal>
      )
    }
    mount(<Harness />)
    pressEscape(bodyAnchor())
    expect(onClose).not.toHaveBeenCalled()
    expect(document.querySelector('[data-dswf-seam-layer]')).toBeNull()
    expect(document.querySelector('[role="dialog"]')).not.toBeNull()

    pressEscape(bodyAnchor())
    expect(onClose).toHaveBeenCalledTimes(1)
    expect(document.querySelector('[role="dialog"]')).toBeNull()
  })

  it('非 Escape 键不进 seam 消费路径，正常冒泡', () => {
    const seamHandler = vi.fn(() => true)
    function SeamConsumer(): ReactNode {
      useEscSeam(seamHandler, true)
      return null
    }
    mount(
      <DetailModal open onClose={() => {}} title="夹具浮层" closeLabel="关闭">
        <SeamConsumer />
      </DetailModal>,
    )
    bodyAnchor().dispatchEvent(
      new KeyboardEvent('keydown', {
        key: 'Enter',
        bubbles: true,
        cancelable: true,
      }),
    )
    expect(seamHandler).toHaveBeenCalledWith(
      expect.objectContaining({ key: 'Enter' }),
    )
    expect(document.querySelector('[role="dialog"]')).not.toBeNull()
  })
})
