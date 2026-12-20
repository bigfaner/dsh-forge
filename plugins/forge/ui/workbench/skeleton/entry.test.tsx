import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { ForgeWorkbenchEntry } from './entry.js'
import { type ForgeWorkbenchProps } from './slots.js'

interface SessionCreationSpies {
  readonly newSession: ReturnType<typeof vi.fn>
  readonly newWorkspaceSession: ReturnType<typeof vi.fn>
  readonly ensureSession: ReturnType<typeof vi.fn>
}

const sessionSpies: SessionCreationSpies = {
  newSession: vi.fn(),
  newWorkspaceSession: vi.fn(),
  ensureSession: vi.fn(),
}

const registerSpy = vi.fn(() => (): void => undefined)

const service = {
  register: registerSpy,
  ...sessionSpies,
} satisfies Parameters<typeof ForgeWorkbenchEntry>[0]['service'] &
  SessionCreationSpies

const entryFace = { id: 'forge-workbench' }

function propsOf(overrides: Partial<ForgeWorkbenchProps>): ForgeWorkbenchProps {
  return {
    service,
    entry: entryFace,
    active: true,
    ...overrides,
  }
}

function markupOf(props: ForgeWorkbenchProps): string {
  return renderToStaticMarkup(<ForgeWorkbenchEntry {...props} />)
}

describe('ForgeWorkbenchEntry（根组件——宿主属性原样下传）', () => {
  it('[AC-7] 页面装配后四插槽均有落点（顶栏/主区块位/页内视图位/覆盖层宿主齐备；会话区归宿主）', () => {
    const html = markupOf(propsOf({}))
    expect(html).toContain('data-dsh-workbench-toolbar')
    expect(html).toContain('data-dswf-workbench-main')
    expect(html).toContain('data-dswf-workbench-pageviews')
    expect(html).toContain('data-dswf-workbench-overlays')
    expect(html).not.toContain('data-dswf-workbench-session')
  })

  it('宿主条目与服务原样下传（条目 id 落框架锚、零加工）', () => {
    const html = markupOf(propsOf({}))
    expect(html).toContain('data-dswf-workbench-frame="forge-workbench"')
    expect(registerSpy).not.toHaveBeenCalled()
  })

  it('[AC-10] 非激活（active=false）：整页照常挂载（宿主隐藏切换，骨架层不卸载）', () => {
    const html = markupOf(propsOf({ active: false }))
    expect(html).toContain('data-dswf-workbench-frame')
    expect(html).not.toContain('data-dswf-active')
  })

  it('[AC-14] 首次渲染不调用任何会话创建接口、不注册', () => {
    markupOf(propsOf({}))
    expect(sessionSpies.newSession).not.toHaveBeenCalled()
    expect(sessionSpies.newWorkspaceSession).not.toHaveBeenCalled()
    expect(sessionSpies.ensureSession).not.toHaveBeenCalled()
    expect(registerSpy).not.toHaveBeenCalled()
  })

  it('骨架层不自行切换会话节点显示（entry 源码零条件渲染、零 display 操控）', () => {
    const source = readFileSync(
      join(process.cwd(), 'plugins/forge/ui/workbench/skeleton/entry.tsx'),
      'utf8',
    )
    expect(source).not.toMatch(/display\s*[:=]/)
    expect(source).not.toMatch(/active\s*\?\s|if\s*\(props\.active/)
  })
})
