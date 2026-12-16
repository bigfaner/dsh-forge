// 令牌样式注入单测（幂等单例 + 原子类覆盖面守卫 + kind↔最小高选择器单源守卫）。
import { afterEach, describe, expect, it } from 'vitest'
import {
  ensureWorkbenchStyles,
  WORKBENCH_LAYOUT_CSS,
  minHeightSelectorsOf,
} from './styles.js'
import { BLOCK_KIND, BLOCK_MIN_HEIGHT } from '../atomic/block-kind.js'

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

describe('区块 kind 与最小高选择器单源守卫', () => {
  it('每个带最小高的 DOM kind 在样式表都有同名选择器（kind 字面与选择器不漂移）', () => {
    for (const selector of minHeightSelectorsOf()) {
      expect(WORKBENCH_LAYOUT_CSS).toContain(selector)
    }
  })

  it('概览四块映射：spec/roadmap/attention 取 388、bugs 取 444', () => {
    expect(BLOCK_MIN_HEIGHT[BLOCK_KIND.spec]).toBe('row388')
    expect(BLOCK_MIN_HEIGHT[BLOCK_KIND.roadmap]).toBe('row388')
    expect(BLOCK_MIN_HEIGHT[BLOCK_KIND.attention]).toBe('row388')
    expect(BLOCK_MIN_HEIGHT[BLOCK_KIND.bugs]).toBe('row444')
  })

  it('样式表含 388px 与 444px 两条最小高规则', () => {
    expect(WORKBENCH_LAYOUT_CSS).toContain('min-height: 388px')
    expect(WORKBENCH_LAYOUT_CSS).toContain('min-height: 444px')
  })
})
