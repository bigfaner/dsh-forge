// translate wrap 行为单测（spec sidebar-official-followups Goal 1 任务 3——zh-CN addLanguage
// 注册退役后的退役映射）：原「自动生效（detectBrowserLocale 链）」两条由「偏好 zh /
// active zh → wrap 命中」等价用例承接（spec 病灶场景：官方 WorkspaceBrowser 已直渲、
// 内建 zh 激活时覆盖值生效）；「零 setLocale 代写」由 tests/structure/locale-zero-setlocale.test.ts
// 继续承载；「卸载安全」disposer 还原用例并入 zh-cn.test.ts。
// 复用 fake ClientContext（./fake-client-context.ts）：node 环境零 jsdom，window/navigator
// 由用例内 vi.stubGlobal 构造，afterEach 还原；断言经 locale 服务公开面读取。
import { afterEach, describe, expect, it, vi } from 'vitest'
import { registerLocaleFace } from './face.js'
import { WORKSPACE_NS } from './zh-cn.js'
import {
  createFakeClientContext,
  installOfficialZhDicts,
} from './fake-client-context.js'

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('退役承接：偏好 zh / active zh → wrap 命中（原「自动生效」病灶场景）', () => {
  it('浏览器语言 zh-CN 且无已存偏好 → 内建 zh 激活，wrap 命中覆盖值', () => {
    vi.stubGlobal('window', {})
    vi.stubGlobal('navigator', { languages: ['zh-CN'] })
    const fake = createFakeClientContext()
    installOfficialZhDicts(fake.locale)
    registerLocaleFace(fake.ctx as never)
    expect(fake.locale.getLocale().active).toBe('zh')
    expect(fake.locale.bind(WORKSPACE_NS)('section.workspaces')).toBe('项目')
  })

  it('偏好已存 zh（用户曾显式选「中文」）→ active zh，wrap 命中覆盖值', () => {
    vi.stubGlobal('window', {})
    vi.stubGlobal('navigator', { languages: ['zh-CN'] })
    const fake = createFakeClientContext({ preference: 'zh' })
    installOfficialZhDicts(fake.locale)
    registerLocaleFace(fake.ctx as never)
    expect(fake.locale.getLocale().active).toBe('zh')
    expect(fake.locale.bind(WORKSPACE_NS)('section.workspaces')).toBe('项目')
  })
})
