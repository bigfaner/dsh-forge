// 令牌样式注入单测（幂等单例 + 原子类覆盖面守卫）。
import { afterEach, describe, expect, it } from 'vitest'
import { ensureWorkbenchStyles, WORKBENCH_LAYOUT_CSS } from './styles.js'

afterEach(() => {
  document
    .querySelectorAll('style[data-dswf-forge-workbench]')
    .forEach((el) => el.remove())
})

describe('ensureWorkbenchStyles（幂等注入）', () => {
  it('同一文档恰好一个样式单例，重复调用零重复注入', () => {
    ensureWorkbenchStyles()
    ensureWorkbenchStyles()
    expect(
      document.querySelectorAll('style[data-dswf-forge-workbench]'),
    ).toHaveLength(1)
  })

  it('注入内容与样式表正本一致', () => {
    ensureWorkbenchStyles()
    const style = document.querySelector('style[data-dswf-forge-workbench]')
    expect(style?.textContent).toBe(WORKBENCH_LAYOUT_CSS)
  })

  it('无 DOM 求值环境静默跳过（typeof document === undefined 分支）', () => {
    const original = globalThis.document
    // @ts-expect-error 测试类型反向断言：模拟无 DOM 形态
    globalThis.document = undefined
    try {
      expect(() => ensureWorkbenchStyles()).not.toThrow()
    } finally {
      globalThis.document = original
    }
  })
})

describe('WORKBENCH_LAYOUT_CSS 覆盖面守卫', () => {
  const REQUIRED_SELECTORS = [
    '.dswf-wb',
    '.dswf-wb-toolbar',
    '.dswf-wb-session',
    '.dswf-wb-overlay-host',
    '.dswf-wb-overlay',
    '.dswf-wb-block',
    '.dswf-wb-overlays',
    '.dswf-block-head',
    '.dswf-scroll-list',
    '.dswf-select-btn',
    '.dswf-select-menu',
    '.dswf-search',
    '.dswf-empty',
  ] as const

  it.each(REQUIRED_SELECTORS)('样式表含 %s（原子小件与布局壳齐备）', (sel) => {
    expect(WORKBENCH_LAYOUT_CSS).toContain(sel)
  })
})
