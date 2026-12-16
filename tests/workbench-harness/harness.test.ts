// 夹具契约单测（function 档）：替身形状 + 会话位三态渲染语义——布局几何/断点归
// Playwright harness 批次（vitest 无布局引擎），此处只收 SSR 纯渲染面。
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { fixtureService } from './fixture-service.js'
import { SessionNode } from './harness.js'

describe('workbench harness 夹具契约', () => {
  it('服务替身 register 返回注销函数（ForgeWorkbenchServiceFace 形状）', () => {
    const unregister = fixtureService.register(
      {
        title: 'Forge',
        customFrame: true,
        headerLayout: 'compact',
      },
      () => {
        throw new Error('夹具替身不渲染组件')
      },
    )
    expect(typeof unregister).toBe('function')
    unregister()
  })

  it('会话位三态渲染语义：空态不落节点、隐藏态带 hidden 属性、可见态显示节点', () => {
    expect(
      renderToStaticMarkup(createElement(SessionNode, { mode: 'empty' })),
    ).toBe('')
    const hidden = renderToStaticMarkup(
      createElement(SessionNode, { mode: 'hidden' }),
    )
    expect(hidden).toContain('data-dswf-fixture-session-node')
    expect(hidden).toContain('hidden')
    const visible = renderToStaticMarkup(
      createElement(SessionNode, { mode: 'visible' }),
    )
    expect(visible).toContain('data-dswf-fixture-session-node')
    expect(visible).not.toContain('hidden')
  })
})
