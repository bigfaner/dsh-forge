declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true
import { afterEach, describe, expect, it } from 'vitest'
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { blockCardCountText, BlockCardHeader } from './block-header.js'

let root: ReturnType<typeof createRoot> | undefined
let container: HTMLElement | undefined

function mount(count?: number, filtered?: { hit: number; total: number }) {
  container = document.createElement('div')
  document.body.append(container)
  root = createRoot(container)
  act(() =>
    root.render(
      <BlockCardHeader
        title="Roadmap 全景"
        count={count}
        filtered={filtered}
        trailing={<button type="button">工具</button>}
      />,
    ),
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

describe('blockCardCountText', () => {
  it('未筛选为「N 条」', () => {
    expect(blockCardCountText(7, undefined)).toBe('7 条')
  })

  it('筛选生效为「命中 / 总数 条」', () => {
    expect(blockCardCountText(undefined, { hit: 3, total: 10 })).toBe(
      '3 / 10 条',
    )
  })

  it('筛选态优先于未筛选计数', () => {
    expect(blockCardCountText(10, { hit: 2, total: 10 })).toBe('2 / 10 条')
  })

  it('两者皆缺不渲染计数', () => {
    expect(blockCardCountText(undefined, undefined)).toBeUndefined()
  })
})

describe('BlockCardHeader', () => {
  it('未筛选计数「N 条」且无筛选标记', () => {
    const el = mount(5)
    expect(el.querySelector('[data-dswf-block-head-count]')?.textContent).toBe(
      '5 条',
    )
    expect(el.querySelector('[data-dswf-block-head-filtered]')).toBeNull()
  })

  it('筛选态计数「命中 / 总数 条」且带筛选标记', () => {
    const el = mount(undefined, { hit: 1, total: 4 })
    expect(el.querySelector('[data-dswf-block-head-count]')?.textContent).toBe(
      '1 / 4 条',
    )
    expect(el.querySelector('[data-dswf-block-head-filtered]')).not.toBeNull()
  })
})
