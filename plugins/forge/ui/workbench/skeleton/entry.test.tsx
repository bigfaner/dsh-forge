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
    conversation: null,
    ...overrides,
  }
}

function markupOf(props: ForgeWorkbenchProps): string {
  return renderToStaticMarkup(<ForgeWorkbenchEntry {...props} />)
}

describe('ForgeWorkbenchEntry（根组件——宿主属性原样下传）', () => {
  it('[AC-7] 页面装配后五插槽均有落点（顶栏/主区块位/页内视图位/会话位/覆盖层宿主齐备）', () => {
    const html = markupOf(propsOf({}))
    expect(html).toContain('data-dsh-workbench-toolbar')
    expect(html).toContain('data-dswf-workbench-main')
    expect(html).toContain('data-dswf-workbench-pageviews')
    expect(html).toContain('data-dswf-workbench-session')
    expect(html).toContain('data-dswf-workbench-overlays')
  })

  it('宿主条目与服务原样下传（条目 id 落框架锚、零加工）', () => {
    const html = markupOf(propsOf({}))
    expect(html).toContain('data-dswf-workbench-frame="forge-workbench"')
    expect(registerSpy).not.toHaveBeenCalled()
  })

  it('[AC-8] 激活且会话归属：会话位渲染宿主传入的可见会话节点', () => {
    const html = markupOf(
      propsOf({
        conversation: (
          <div data-dswf-native-conversation="visible">
            <span>native-session</span>
          </div>
        ),
      }),
    )
    expect(html).toContain('data-dswf-native-conversation="visible"')
    expect(html).toContain('native-session')
  })

  it('[AC-9] 激活但不归属：会话位原样渲染宿主传入的隐藏节点（宿主自带的 display:none 包裹）', () => {
    const html = markupOf(
      propsOf({
        conversation: (
          <div
            data-dswf-native-conversation="hidden"
            style={{ display: 'none' }}
          />
        ),
      }),
    )
    expect(html).toContain('data-dswf-native-conversation="hidden"')
    expect(html).toContain('display:none')
  })

  it('[AC-10] 非激活：会话位不渲染宿主会话节点（conversation 为 null → 零节点输出）', () => {
    const html = markupOf(propsOf({ active: false, conversation: null }))
    expect(html).not.toContain('data-dswf-native-conversation')
  })

  it('[AC-11] 会话位只渲染宿主传入的节点：骨架层零自建聊天界面、零显示切换', () => {
    const html = markupOf(
      propsOf({
        conversation: <div data-dswf-native-conversation="visible" />,
      }),
    )
    expect(html.match(/data-dswf-native-conversation/g)).toHaveLength(1)
    expect(html).not.toContain('display:none')
  })

  it('[AC-14] 整页首次渲染不调用任何会话创建接口、不注册、不取数', () => {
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
