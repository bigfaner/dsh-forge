// translate wrap 注册面单测（zh-CN addLanguage 注册退役后断言改写为 wrap 注册面断言）。测试构造约束：node 环境
// 零 jsdom；fake ClientContext（./fake-client-context.ts，替身只落测试树）承载官方
// LocaleRuntime 真身；window/navigator 由用例内 vi.stubGlobal 构造（官方 detectBrowserLocale
// 先判 `typeof window`，不 stub window 则恒落 en），afterEach 还原。断言全部经 locale 服务
// 公开面读取（getLocale().active / getLocale().locales / bind(ns) 的 t）。
// 注册语义：registerLocaleFace 只装 translate wrap，catalog 零 zh-CN（语言菜单无
// 「中文（中国）」）；zh 系激活走内建 zh。
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import type { DiagEventPayload } from '@dsh-forge/lib-api/diag'
import { registerLocaleFace } from './face.js'
import {
  COMMON_NS,
  WORKSPACE_NS,
  ZH_CN_COMMON_DICT,
  ZH_CN_WORKSPACE_DICT,
} from './zh-cn.js'
import {
  createFakeClientContext,
  installOfficialZhDicts,
  type FakeClientContext,
  type LocaleRuntime,
} from './fake-client-context.js'

afterEach(() => {
  vi.unstubAllGlobals()
})

/** 覆盖表（spec §5 覆盖表逐键）：[ns, key, 覆盖值]——17 workspace 键 + common 1 键。 */
const COVERAGE_TABLE: ReadonlyArray<
  readonly ['workspace' | 'common', string, string]
> = [
  ['workspace', 'section.workspaces', '项目'],
  ['workspace', 'groupBy.workspace', '按 Worktree'],
  ['workspace', 'groupBy.workspaceTree', '按目录树'],
  ['workspace', 'workspace.add', '添加项目'],
  ['workspace', 'menu.addWorkspace', '添加项目…'],
  ['workspace', 'rename.workspace.title', '重命名 Worktree'],
  ['workspace', 'field.workspaceName', 'Worktree 名称'],
  ['workspace', 'conflict.named', '已存在名为“{name}”的 Worktree。'],
  ['workspace', 'delete.workspace', '删除 Worktree'],
  [
    'workspace',
    'delete.desc',
    '将把“{name}”从项目列表移除（worktree 目录将一并删除，分支保留；目录有未提交改动或会话运行中则保留）。',
  ],
  ['workspace', 'delete.pending', '正在删除 Worktree…'],
  ['workspace', 'picker.loading', '正在加载项目…'],
  [
    'workspace',
    'defaultWorkspace.failed',
    '无法创建默认项目，请通过“选择项目”选择文件夹',
  ],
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

/** 构造：stub window/navigator（中文浏览器 zh-CN 语义）→ fake ctx + 官方 LocaleRuntime → wrap 面。 */
function setupLocaleFixture(
  options: { preference?: string } = {},
): LocaleFixture {
  vi.stubGlobal('window', {})
  vi.stubGlobal('navigator', { languages: ['zh-CN'] })
  const fake = createFakeClientContext(options)
  installOfficialZhDicts(fake.locale)
  const setLocaleSpy = vi.spyOn(fake.locale, 'setLocale')
  const result = registerLocaleFace(fake.ctx)
  return { fake, registered: result.registered, setLocaleSpy }
}

/** 官方 en workspace 锚（透传判定用——官方 en 无 workspace NS 字典，测试侧补锚）。 */
const EN_WORKSPACE_ANCHOR: Record<string, string> = {
  'section.workspaces': 'Workspaces',
}

describe('registerLocaleFace（wrap 注册面——zh-CN 语言注册已退役）', () => {
  it('只装 translate wrap（registered == [translate-wrap]），catalog 不含 zh-CN（语言菜单无「中文（中国）」）', () => {
    const { fake, registered } = setupLocaleFixture()
    expect(registered).toEqual(['translate-wrap'])
    const locales = fake.locale.getLocale().locales
    expect(locales.some((l) => l.id === 'zh-CN')).toBe(false)
    // 官方内建 zh 在场（zh 系激活落点）
    expect(locales.some((l) => l.id === 'zh')).toBe(true)
  })

  it('覆盖表全部 18 键逐键断言 wrap 命中覆盖值（浏览器 zh-CN 无偏好 → active zh）', () => {
    const { fake } = setupLocaleFixture()
    const tWorkspace = fake.locale.bind(WORKSPACE_NS as string)
    const tCommon = fake.locale.bind(COMMON_NS as string)
    expect(fake.locale.getLocale().active).toBe('zh')
    for (const [ns, key, value] of COVERAGE_TABLE) {
      const t = ns === 'workspace' ? tWorkspace : tCommon
      expect(t(key), `${ns}:${key}`).toBe(value)
    }
    expect(Object.keys(ZH_CN_WORKSPACE_DICT)).toHaveLength(17)
    // 命中证据：官方 zh 原值 ≠ 覆盖值
    expect(tWorkspace('section.workspaces')).not.toBe('工作区')
  })

  it('zh 激活但键不在覆盖表 → 透传官方 zh（workspace 抽 1 + common 抽 1）', () => {
    const { fake } = setupLocaleFixture()
    expect(fake.locale.bind(WORKSPACE_NS)('groupBy.flat')).toBe('单列表')
    expect(fake.locale.bind(COMMON_NS)('loading')).toBe('加载中…')
  })

  it('active 非 zh（en）→ 透传原实现（注册的 en 锚值原样返回）', () => {
    const fake = createFakeClientContext()
    installOfficialZhDicts(fake.locale)
    fake.locale.register(WORKSPACE_NS, 'en', EN_WORKSPACE_ANCHOR)
    registerLocaleFace(fake.ctx)
    expect(fake.locale.getLocale().active).toBe('en')
    expect(fake.locale.bind(WORKSPACE_NS)('section.workspaces')).toBe(
      'Workspaces',
    )
  })

  it('注册流程零 setLocale、零偏好写入（零代写——语言切换由用户手动完成）', () => {
    const { setLocaleSpy, fake } = setupLocaleFixture()
    expect(setLocaleSpy).not.toHaveBeenCalled()
    expect(fake.hostSetCalls).toEqual([])
  })
})

describe('translate wrap（zh 激活改写覆盖表键）', () => {
  it('偏好 zh 激活 → 覆盖表 17+1 键全部解析为覆盖值（原实现本为官方 zh 值）', () => {
    const { fake } = setupLocaleFixture({ preference: 'zh' })
    expect(fake.locale.getLocale().active).toBe('zh')
    const tWorkspace = fake.locale.bind(WORKSPACE_NS as string)
    const tCommon = fake.locale.bind(COMMON_NS as string)
    for (const [key, value] of Object.entries(ZH_CN_WORKSPACE_DICT)) {
      expect(tWorkspace(key), `workspace:${key}`).toBe(value)
    }
    for (const [key, value] of Object.entries(ZH_CN_COMMON_DICT)) {
      expect(tCommon(key), `common:${key}`).toBe(value)
    }
  })

  it('插值按官方模板规则：参数命中替换、缺参保留占位符（actions.workspace.aria {name}）', () => {
    const { fake } = setupLocaleFixture({ preference: 'zh' })
    const t = fake.locale.bind(WORKSPACE_NS)
    expect(t('actions.workspace.aria', { name: 'wt-a' })).toBe(
      'Worktree“wt-a”的操作',
    )
    expect(t('actions.workspace.aria')).toBe('Worktree“{name}”的操作')
    expect(t('actions.workspace.aria', { other: 1 })).toBe(
      'Worktree“{name}”的操作',
    )
  })

  it('已绑定的 t 闭包同样生效：先 bind 取闭包、再 wrap，闭包调用得覆盖值', () => {
    vi.stubGlobal('window', {})
    vi.stubGlobal('navigator', { languages: ['zh-CN'] })
    const fake = createFakeClientContext({ preference: 'zh' })
    installOfficialZhDicts(fake.locale)
    const t = fake.locale.bind(WORKSPACE_NS)
    expect(t('section.workspaces')).toBe('工作区')
    registerLocaleFace(fake.ctx)
    expect(t('section.workspaces')).toBe('项目')
  })

  it('disposer 经 ctx.effect 登记，调用后 translate 还原为原实现（卸载安全——disposer 还原用例）', () => {
    const { fake } = setupLocaleFixture({ preference: 'zh' })
    expect(fake.locale.bind(WORKSPACE_NS)('section.workspaces')).toBe('项目')
    expect(fake.disposers.length).toBeGreaterThanOrEqual(1)
    // 登记序：wrap 面唯一注册 → 末位 disposer 即 translate wrap 还原器
    fake.disposers[fake.disposers.length - 1]!()
    expect(fake.locale.bind(WORKSPACE_NS)('section.workspaces')).toBe('工作区')
    expect(fake.locale.bind(COMMON_NS)('workspace.defaultName')).toBe(
      '默认工作区',
    )
  })
})

describe('fail 语义', () => {
  it('locale 缺席 → 零 wrap（诚实降级）', () => {
    const absentCtx = new Context().extend({
      effect: (
        factory: () => (() => void) | void,
        _name?: string,
      ): (() => void) => {
        void factory()
        return () => undefined
      },
    })
    const result = registerLocaleFace(absentCtx)
    expect(result.registered).toEqual([])
  })

  it('locale 劣形（translate 缺席）→ 零 wrap + 诊断留痕', () => {
    const fake = createFakeClientContext()
    Reflect.set(fake.locale, 'translate', undefined)
    const result = registerLocaleFace(fake.ctx)
    expect(result.registered).toEqual([])
    expect(fake.emitSpy).toHaveBeenCalledWith(
      'diag/log',
      expect.objectContaining({
        event: 'locale-translate-wrap',
        level: 'warn',
      }),
    )
  })

  it('wrap 内部异常 → 透传原实现 + 诊断留痕（不炸调用方）', () => {
    const { fake } = setupLocaleFixture()
    Reflect.set(fake.locale, 'getLocale', () => {
      throw new Error('boom')
    })
    const t = fake.locale.bind(WORKSPACE_NS)
    // wrap 注册后 active zh 经 fallback 回落官方 zh 字典值
    expect(t('section.workspaces')).toBe('工作区')
    expect(fake.emitSpy).toHaveBeenCalledWith(
      'diag/log',
      expect.objectContaining({
        event: 'locale-translate-wrap',
        level: 'warn',
      }),
    )
  })
})

class StrictLocaleReceiver {
  readonly emitted: Array<{
    readonly event: string
    readonly payload: DiagEventPayload
  }> = []
  readonly effectNames: string[] = []
  readonly disposers: (() => void)[] = []
  emit(event: string, payload: DiagEventPayload): void {
    this.emitted.push({ event, payload })
  }
  effect(factory: () => (() => void) | void, name?: string): () => void {
    this.effectNames.push(name ?? '')
    const disposer = factory()
    if (typeof disposer === 'function') this.disposers.push(disposer)
    return () => undefined
  }
}

function strictLocaleFixture(locale: LocaleRuntime): {
  ctx: Context
  receiver: StrictLocaleReceiver
} {
  const receiver = new StrictLocaleReceiver()
  const ctx = new Context().extend({
    locale,
    emitted: receiver.emitted,
    effectNames: receiver.effectNames,
    disposers: receiver.disposers,
    emit: receiver.emit,
    effect: receiver.effect,
  })
  return { ctx, receiver }
}

describe('回归（M11 脱 this 裸调——严格接收者替身）', () => {
  it('安装：ctx.effect 直达接收者（effectNames 收到 translate wrap 注册名，wrap 生效）', () => {
    vi.stubGlobal('window', {})
    vi.stubGlobal('navigator', { languages: ['zh-CN'] })
    const fake = createFakeClientContext({ preference: 'zh' })
    installOfficialZhDicts(fake.locale)
    const { ctx, receiver } = strictLocaleFixture(fake.locale)
    const result = registerLocaleFace(ctx)
    expect(result.registered).toEqual(['translate-wrap'])
    expect(receiver.effectNames).toContain('project: locale translate wrap')
    expect(fake.locale.bind(WORKSPACE_NS)('section.workspaces')).toBe('项目')
  })

  it('诊断发射：ctx.emit 直达接收者（locale 劣形 warn 不被 fallback 吞掉）', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const fake = createFakeClientContext()
    installOfficialZhDicts(fake.locale)
    Reflect.set(fake.locale, 'translate', undefined)
    const { ctx, receiver } = strictLocaleFixture(fake.locale)
    const result = registerLocaleFace(ctx)
    expect(result.registered).toEqual([])
    expect(receiver.emitted).toHaveLength(1)
    expect(receiver.emitted[0]!.event).toBe('diag/log')
    expect(receiver.emitted[0]!.payload.event).toBe('locale-translate-wrap')
    expect(receiver.emitted[0]!.payload.level).toBe('warn')
    expect(warn).not.toHaveBeenCalled()
  })
})
