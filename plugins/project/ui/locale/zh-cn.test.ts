// 语言包消费面单测（spec sidebar-official-workspace-browser Goal 3 注册面 + spec
// sidebar-official-followups Goal 1 wrap translate——测试构造约束）：node 环境零 jsdom；
// fake ClientContext（./fake-client-context.ts，替身只落测试树）承载官方 LocaleRuntime 真身；
// window/navigator 由用例内 vi.stubGlobal 构造（官方 detectBrowserLocale 先判 `typeof
// window`，不 stub window 则恒落 en），afterEach 还原。断言全部经 locale 服务公开面读取
// （getLocale().active / getLocale().locales / bind(ns) 的 t）。
import { afterEach, describe, expect, it, vi } from 'vitest'
import { registerLocaleFace } from './face.js'
import {
  COMMON_NS,
  WORKSPACE_NS,
  ZH_CN_LANGUAGE,
  ZH_CN_LANGUAGE_ID,
  ZH_CN_COMMON_DICT,
  ZH_CN_WORKSPACE_DICT,
} from './zh-cn.js'
import { createFakeClientContext, installOfficialZhDicts, type FakeClientContext } from './fake-client-context.js'

afterEach(() => {
  vi.unstubAllGlobals()
})

/** 覆盖表（spec §5 Goal 3 覆盖表逐键）：[ns, key, 覆盖值]——16 workspace 键 + 新增 workspace.adding + common 1 键。 */
const COVERAGE_TABLE: ReadonlyArray<readonly ['workspace' | 'common', string, string]> = [
  ['workspace', 'section.workspaces', '项目'],
  ['workspace', 'groupBy.workspace', '按 Worktree'],
  ['workspace', 'groupBy.workspaceTree', '按目录树'],
  ['workspace', 'workspace.add', '添加项目'],
  ['workspace', 'menu.addWorkspace', '添加项目…'],
  ['workspace', 'rename.workspace.title', '重命名 Worktree'],
  ['workspace', 'field.workspaceName', 'Worktree 名称'],
  ['workspace', 'conflict.named', '已存在名为“{name}”的 Worktree。'],
  ['workspace', 'delete.workspace', '删除 Worktree'],
  ['workspace', 'delete.desc', '将把“{name}”从项目列表中移除。文件夹与会话记录会保留，其会话将显示在“未分组”下。'],
  ['workspace', 'delete.pending', '正在删除 Worktree…'],
  ['workspace', 'picker.loading', '正在加载项目…'],
  ['workspace', 'defaultWorkspace.failed', '无法创建默认项目，请通过“选择项目”选择文件夹'],
  ['workspace', 'shortcut.directoryBusy', '正在选择或添加项目'],
  ['workspace', 'actions.workspace.aria', 'Worktree“{name}”的操作'],
  ['workspace', 'draft.workspaceRequired', '请先选择项目'],
  ['workspace', 'workspace.adding', '正在添加项目…'],
  ['common', 'workspace.defaultName', '默认项目'],
]

interface LocaleFixture {
  readonly fake: FakeClientContext
  readonly registered: readonly string[]
  readonly setLocaleSpy: ReturnType<typeof vi.spyOn>
}

/** 构造：stub window/navigator（中文浏览器 zh-CN 语义）→ fake ctx + 官方 LocaleRuntime → 注册面。 */
function setupLocaleFixture(options: { preference?: string } = {}): LocaleFixture {
  vi.stubGlobal('window', {})
  vi.stubGlobal('navigator', { languages: ['zh-CN'] })
  const fake = createFakeClientContext(options)
  installOfficialZhDicts(fake.locale)
  const setLocaleSpy = vi.spyOn(fake.locale, 'setLocale')
  const result = registerLocaleFace(fake.ctx as never)
  return { fake, registered: result.registered, setLocaleSpy }
}

/** 官方 en workspace 锚（透传判定用——官方 en 无 workspace NS 字典，测试侧补锚）。 */
const EN_WORKSPACE_ANCHOR: Record<string, string> = { 'section.workspaces': 'Workspaces' }

describe('registerLocaleFace（zh-CN 语言包正门）', () => {
  it('addLanguage 注册 zh-CN（label「中文（中国）」、fallback=zh），四面齐注册（三注册面 + translate wrap）', () => {
    const { fake, registered } = setupLocaleFixture()
    expect(registered).toEqual(['language', 'workspace', 'common', 'translate-wrap'])
    const zhCn = fake.locale.getLocale().locales.find((l) => l.id === ZH_CN_LANGUAGE_ID)
    expect(zhCn).toEqual({ id: ZH_CN_LANGUAGE_ID, label: ZH_CN_LANGUAGE.label, fallback: 'zh' })
    // 官方 zh 在场（内建）——fallback 依赖成立
    expect(fake.locale.getLocale().locales.some((l) => l.id === 'zh')).toBe(true)
  })

  it('覆盖表全部 18 键逐键断言注册值', () => {
    const { fake } = setupLocaleFixture()
    const tWorkspace = fake.locale.bind(WORKSPACE_NS)
    const tCommon = fake.locale.bind(COMMON_NS)
    expect(fake.locale.getLocale().active).toBe(ZH_CN_LANGUAGE_ID)
    for (const [ns, key, value] of COVERAGE_TABLE) {
      const t = ns === 'workspace' ? tWorkspace : tCommon
      expect(t(key), `${ns}:${key}`).toBe(value)
    }
    expect(Object.keys(ZH_CN_WORKSPACE_DICT)).toHaveLength(17)
  })

  it('未覆盖键经 fallback 回落官方 zh（workspace 抽 1 + common 抽 1）', () => {
    const { fake } = setupLocaleFixture()
    expect(fake.locale.bind(WORKSPACE_NS)('groupBy.flat')).toBe('单列表')
    expect(fake.locale.bind(COMMON_NS)('loading')).toBe('加载中…')
  })

  it('同 id 二次 addLanguage throw（官方 duplicate 语义——全仓唯一注册面）', () => {
    const { fake } = setupLocaleFixture()
    expect(() => fake.locale.addLanguage(ZH_CN_LANGUAGE)).toThrow(/already registered/)
  })

  it('注册流程零 setLocale、零偏好写入（零代写——语言切换由用户手动完成）', () => {
    const { setLocaleSpy, fake } = setupLocaleFixture()
    expect(setLocaleSpy).not.toHaveBeenCalled()
    expect(fake.hostSetCalls).toEqual([])
  })
})

describe('translate wrap（zh 激活改写覆盖表键）', () => {
  it('zh 激活（偏好 zh）→ 覆盖表 17+1 键全部解析为覆盖值（原实现本为官方 zh 值）', () => {
    const { fake } = setupLocaleFixture({ preference: 'zh' })
    expect(fake.locale.getLocale().active).toBe('zh')
    const tWorkspace = fake.locale.bind(WORKSPACE_NS)
    const tCommon = fake.locale.bind(COMMON_NS)
    for (const [key, value] of Object.entries(ZH_CN_WORKSPACE_DICT)) {
      expect(tWorkspace(key), `workspace:${key}`).toBe(value)
    }
    for (const [key, value] of Object.entries(ZH_CN_COMMON_DICT)) {
      expect(tCommon(key), `common:${key}`).toBe(value)
    }
    // 命中证据：官方 zh 原值 ≠ 覆盖值
    expect(tWorkspace('section.workspaces')).not.toBe('工作区')
  })

  it('active 非 zh（en）→ 透传原实现（注册的 en 锚值原样返回）', () => {
    const fake = createFakeClientContext()
    installOfficialZhDicts(fake.locale)
    fake.locale.register(WORKSPACE_NS, 'en', EN_WORKSPACE_ANCHOR)
    registerLocaleFace(fake.ctx as never)
    expect(fake.locale.getLocale().active).toBe('en')
    expect(fake.locale.bind(WORKSPACE_NS)('section.workspaces')).toBe('Workspaces')
  })

  it('zh 激活但键不在覆盖表 → 透传官方 zh（workspace 抽 1 + common 抽 1）', () => {
    const { fake } = setupLocaleFixture({ preference: 'zh' })
    expect(fake.locale.bind(WORKSPACE_NS)('groupBy.flat')).toBe('单列表')
    expect(fake.locale.bind(COMMON_NS)('loading')).toBe('加载中…')
  })

  it('插值按官方模板规则：参数命中替换、缺参保留占位符（actions.workspace.aria {name}）', () => {
    const { fake } = setupLocaleFixture({ preference: 'zh' })
    const t = fake.locale.bind(WORKSPACE_NS)
    expect(t('actions.workspace.aria', { name: 'wt-a' })).toBe('Worktree“wt-a”的操作')
    expect(t('actions.workspace.aria')).toBe('Worktree“{name}”的操作')
    expect(t('actions.workspace.aria', { other: 1 })).toBe('Worktree“{name}”的操作')
  })

  it('已绑定的 t 闭包同样生效：先 bind 取闭包、再 wrap，闭包调用得覆盖值', () => {
    vi.stubGlobal('window', {})
    vi.stubGlobal('navigator', { languages: ['zh-CN'] })
    const fake = createFakeClientContext({ preference: 'zh' })
    installOfficialZhDicts(fake.locale)
    const t = fake.locale.bind(WORKSPACE_NS)
    expect(t('section.workspaces')).toBe('工作区')
    registerLocaleFace(fake.ctx as never)
    expect(t('section.workspaces')).toBe('项目')
  })

  it('disposer 经 ctx.effect 登记，调用后 translate 还原为原实现', () => {
    const { fake } = setupLocaleFixture({ preference: 'zh' })
    expect(fake.locale.bind(WORKSPACE_NS)('section.workspaces')).toBe('项目')
    // 登记序：language → workspace → common → translate wrap（末位）
    const restoreWrap = fake.disposers[fake.disposers.length - 1]!
    restoreWrap()
    expect(fake.locale.bind(WORKSPACE_NS)('section.workspaces')).toBe('工作区')
    expect(fake.locale.bind(COMMON_NS)('workspace.defaultName')).toBe('默认工作区')
  })
})

describe('fail 语义', () => {
  it('locale 缺席 → 零注册零 wrap（诚实降级）', () => {
    const result = registerLocaleFace({ effect: (f) => f() } as never)
    expect(result.registered).toEqual([])
  })

  it('locale 劣形（getLocale/translate 缺席）→ 注册面照常、零 wrap + 诊断留痕', () => {
    const emit = vi.fn()
    const effect = (factory: () => unknown): unknown => factory()
    const localeStub = {
      addLanguage: (): (() => void) => () => {},
      register: (): (() => void) => () => {},
    }
    const result = registerLocaleFace({ locale: localeStub, effect, emit } as never)
    expect(result.registered).toEqual(['language', 'workspace', 'common'])
    expect((localeStub as Record<string, unknown>).translate).toBeUndefined()
    expect(emit).toHaveBeenCalledWith(
      'diag/log',
      expect.objectContaining({ event: 'locale-translate-wrap', level: 'warn' }),
    )
  })

  it('wrap 内部异常 → 透传原实现 + 诊断留痕（不炸调用方）', () => {
    const { fake } = setupLocaleFixture()
    const locale = fake.locale as unknown as Record<string, unknown>
    locale.getLocale = (): never => {
      throw new Error('boom')
    }
    const t = fake.locale.bind(WORKSPACE_NS)
    expect(t('section.workspaces')).toBe('项目')
    expect(fake.emitSpy).toHaveBeenCalledWith(
      'diag/log',
      expect.objectContaining({ event: 'locale-translate-wrap', level: 'warn' }),
    )
  })
})

describe('自动生效（detectBrowserLocale 链）→ zh 系激活即 wrap 命中', () => {
  it('浏览器语言 zh-CN 且无已存偏好 → 注册后 active === zh-CN，locale/change 事件发布', () => {
    const { fake } = setupLocaleFixture()
    expect(fake.locale.getLocale().active).toBe(ZH_CN_LANGUAGE_ID)
    expect(fake.emitSpy).toHaveBeenCalledWith(
      'locale/change',
      expect.objectContaining({ active: ZH_CN_LANGUAGE_ID }),
    )
  })

  it('浏览器语言 zh-TW → 精确不中、主语言子串命中内建 zh（active zh → wrap 改写覆盖键）', () => {
    vi.stubGlobal('window', {})
    vi.stubGlobal('navigator', { languages: ['zh-TW'] })
    const fake = createFakeClientContext()
    installOfficialZhDicts(fake.locale)
    registerLocaleFace(fake.ctx as never)
    expect(fake.locale.getLocale().active).toBe('zh')
    expect(fake.locale.bind(WORKSPACE_NS)('section.workspaces')).toBe('项目')
  })

  it('偏好已存 zh（用户曾显式选「中文」）→ active zh → wrap 命中覆盖值', () => {
    const { fake } = setupLocaleFixture({ preference: 'zh' })
    expect(fake.locale.getLocale().active).toBe('zh')
    expect(fake.locale.bind(WORKSPACE_NS)('section.workspaces')).toBe('项目')
  })
})

describe('卸载安全（disposer 聚合经 ctx.effect 登记）', () => {
  it('disposer 调用后 active 回落 zh、translate 还原原实现且偏好字段未写、setLocale 零调用', () => {
    const { fake, setLocaleSpy } = setupLocaleFixture()
    expect(setLocaleSpy).not.toHaveBeenCalled()
    expect(fake.disposers.length).toBeGreaterThanOrEqual(4)
    for (const dispose of fake.disposers) dispose()
    const snapshot = fake.locale.getLocale()
    expect(snapshot.active).toBe('zh')
    expect(snapshot.locales.some((l) => l.id === ZH_CN_LANGUAGE_ID)).toBe(false)
    expect(fake.hostSetCalls).toEqual([])
    // translate wrap 已还原 → 回落官方 zh 原值
    expect(fake.locale.bind(WORKSPACE_NS)('section.workspaces')).toBe('工作区')
  })
})
