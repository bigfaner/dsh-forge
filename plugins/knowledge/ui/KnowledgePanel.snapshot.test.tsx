// bug 852c6ea7 · fix-4 —— KnowledgePanel 桥缺席降级路径 useSyncExternalStore 快照不稳定
//（readDrawer 每次返回新对象字面量）→ React #185（Maximum update depth）挂载即崩。
// 组件级收口（happy-dom 客户端渲染）：挂载面板不无限重渲（#185 抛错 = 快照引用不稳定
// 的 React 侧判定信号），且视图锚完整。M3 桥死面清理（3b）后抽屉态本地自持，桥消费缝
// 已删除——桥在场对账用例随之退役。
// @vitest-environment happy-dom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, describe, expect, it } from 'vitest'
import { ForgeKnowledgePanel } from './KnowledgePanel.js'

const roots: Root[] = []
afterEach(() => {
  for (const root of roots.splice(0)) root.unmount()
})

async function mount(node: React.ReactNode): Promise<HTMLElement> {
  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)
  roots.push(root)
  await act(async () => {
    root.render(node)
  })
  return container
}

describe('KnowledgePanel 挂载快照稳定性（bug 852c6ea7）', () => {
  it('挂载不抛 React #185（快照引用不稳定 → 无限重渲的 React 判定信号）且视图锚在场', async () => {
    const container = await mount(<ForgeKnowledgePanel />)
    expect(
      container.querySelector('[data-dswf-view="knowledge"]'),
    ).not.toBeNull()
    expect(container.querySelector('[data-dswf-knowledge-view]')).not.toBeNull()
  })
})
