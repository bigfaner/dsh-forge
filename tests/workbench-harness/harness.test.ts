// 夹具契约单测（function 档）：替身形状 + 会话位三态渲染语义——布局几何/断点归
// Playwright harness 批次（vitest 无布局引擎），此处只收 SSR 纯渲染面。
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { fixtureService } from './fixture-service.js'
import { SessionNode } from './harness.js'

describe('workbench harness 夹具契约', () => {
  it('服务替身 register 返回注销函数（ForgeWorkbenchServiceFace 形状——标准分栏注册）', () => {
    const unregister = fixtureService.register(
      {
        title: 'Forge',
        headerLayout: 'compact',
        layout: { businessSide: 'left', businessWidth: 0.62 },
      },
      () => {
        throw new Error('夹具替身不渲染组件')
      },
    )
    expect(typeof unregister).toBe('function')
    unregister()
  })

  it('会话区三态渲染语义：空态渲染宿主原生 hero 替身、隐藏态带 hidden 属性、可见态显示节点', () => {
    const hero = renderToStaticMarkup(
      createElement(SessionNode, { mode: 'empty' }),
    )
    expect(hero).toContain('data-dswf-fixture-hero')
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
