// zh-CN 语言包行为单测（spec sidebar-official-workspace-browser 任务 9——三条 AC）：
// 复用任务 7 的 fake ClientContext（./fake-client-context.ts——configForms 偏好 store /
// slots.installLocale/inject/register / remote 桩 / ctx.effect 同步执行 / ctx.emit spy）。
// node 环境零 jsdom；window/navigator 由用例内 vi.stubGlobal 按场景构造，afterEach
// vi.unstubAllGlobals 还原防串态。断言全部经 locale 服务公开面（getLocale().active）读取。
// ① 零 setLocale 代写：注册流程 setLocale spy 零调用 + 偏好字段零写入——emit spy 面
//   不作「无 locale/change」断言：locale/change 由官方 LocaleRuntime 自身发布（构造期与
//   自动生效期），非插件发射，与已提交 zh-cn.test.ts 的在场断言一致；
//   `plugins/project/` 源码零 setLocale 引用由 tests/structure/locale-zero-setlocale.test.ts 承载。
// ② 自动生效：浏览器 zh-CN 且无偏好 → active==='zh-CN'；偏好存 'zh' → active 仍 'zh'。
// ③ 卸载安全：disposer 后 active==='zh' 且偏好字段未写。
import { afterEach, describe, expect, it, vi } from 'vitest'
import { registerLocaleFace } from './face.js'
import { createFakeClientContext, installOfficialZhDicts } from './fake-client-context.js'

afterEach(() => {
  vi.unstubAllGlobals()
})

/** 构造：stub window/navigator（中文浏览器语义）→ fake ctx + 官方 LocaleRuntime → 注册面。 */
function setupLocaleFixture(options: { preference?: string } = {}) {
  vi.stubGlobal('window', {})
  vi.stubGlobal('navigator', { languages: ['zh-CN'] })
  const fake = createFakeClientContext(options)
  installOfficialZhDicts(fake.locale)
  const setLocaleSpy = vi.spyOn(fake.locale, 'setLocale')
  registerLocaleFace(fake.ctx as never)
  return { fake, setLocaleSpy }
}

describe('零 setLocale 代写（注册流程只注册，不切语言）', () => {
  it('注册流程 setLocale 零调用、偏好字段零写入', () => {
    const { fake, setLocaleSpy } = setupLocaleFixture()
    expect(setLocaleSpy).not.toHaveBeenCalled()
    expect(fake.hostSetCalls).toEqual([])
  })
})

describe('自动生效（detectBrowserLocale 链）', () => {
  it('浏览器语言 zh-CN 且无已存偏好 → 注册后 active === zh-CN', () => {
    const { fake } = setupLocaleFixture()
    expect(fake.locale.getLocale().active).toBe('zh-CN')
  })

  it('偏好已存 zh（用户曾显式选「中文」）→ active 仍为 zh', () => {
    const { fake } = setupLocaleFixture({ preference: 'zh' })
    expect(fake.locale.getLocale().active).toBe('zh')
  })
})

describe('卸载安全（disposer 聚合经 ctx.effect 登记）', () => {
  it('disposer 调用后 active 回落 zh 且偏好字段未写', () => {
    const { fake } = setupLocaleFixture()
    expect(fake.locale.getLocale().active).toBe('zh-CN')
    for (const dispose of fake.disposers) dispose()
    expect(fake.locale.getLocale().active).toBe('zh')
    expect(fake.hostSetCalls).toEqual([])
  })
})
