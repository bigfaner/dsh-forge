// 测试树内 fake ClientContext（spec sidebar-official-workspace-browser Goal 3 测试构造约束——
// 替身只落测试树，正式装配零测试痕迹）：node 环境零 jsdom——configForms 可读写偏好 store、
// slots.installLocale/inject/register、remote 桩、ctx.effect 同步执行（官方 cordis 语义）、
// ctx.emit spy；locale 服务 = 官方 LocaleRuntime 真身（断言经公开面 getLocale/bind().t 读取）。
// window/navigator 不在此预置——由用例内 vi.stubGlobal 按场景构造（官方 detectBrowserLocale
// 先判 `typeof window`，不 stub window 则恒落 en；afterEach unstubAllGlobals 还原防串态）。
import { vi, type Mock } from 'vitest'
import { LocaleRuntime } from '@deepseek-ai/dsh-client-locale/src/client/index.ts'
import { zh as OFFICIAL_COMMON_ZH } from '@deepseek-ai/dsh-client-locale/src/locales/zh.ts'

/** 官方 LocaleRuntime 类型面（zh-cn.test.ts 类型标注用）。 */
export type { LocaleRuntime }

/**
 * 官方 workspace NS zh 字典未覆盖键锚（照抄 `@deepseek-ai/dsh-client-ui-workspace`
 * `src/client/locales.ts` zh 全量字典两键，0.2.2-rc.5）——本锚只保 fallback 回落判定所需的
 * 官方 zh 值在场；升版逐键对照（含「工作区」键集合）归 pin-16 契约测试。
 */
const OFFICIAL_WORKSPACE_ZH_ANCHORS: Record<string, string> = {
  'section.workspaces': '工作区',
  'groupBy.flat': '单列表',
  'section.sessions': '会话',
}

export interface FakeClientContextOptions {
  /** configForms `locale` 命名空间已存偏好（undefined = 无已存偏好节——官方 adopt 跳过）。 */
  readonly preference?: string
}

export interface LocaleRegisterCall {
  readonly name: string
}

export interface FakeClientContext {
  /** fake ClientContext（可直接传给 registerLocaleFace）。 */
  readonly ctx: Record<string, unknown>
  /** 官方 LocaleRuntime 真身（fake ctx + fake host form 构造）。 */
  readonly locale: LocaleRuntime
  /** ctx.effect 登记的撤销器（官方 cordis 语义——同步执行 factory 并收集返回的 disposer）。 */
  readonly disposers: ReadonlyArray<() => void>
  /** ctx.emit spy（locale/change 事件发布断言）。 */
  readonly emitSpy: Mock
  /** slots.installLocale spy。 */
  readonly installLocaleSpy: Mock
  /** slots.register 调用记录。 */
  readonly registerCalls: LocaleRegisterCall[]
  /** configForms 偏好写调用记录（「插件零偏好写入」断言用）。 */
  readonly hostSetCalls: ReadonlyArray<readonly [string, unknown]>
}

export function createFakeClientContext(
  options: FakeClientContextOptions = {},
): FakeClientContext {
  const emitSpy = vi.fn()
  const installLocaleSpy = vi.fn()
  const registerCalls: { name: string }[] = []
  const hostSetCalls: [string, unknown][] = []
  const disposers: (() => void)[] = []
  const hostForm = {
    getSnapshot: () => ({
      value:
        options.preference === undefined
          ? undefined
          : { preference: options.preference },
    }),
    subscribe: () => () => {},
    set: (field: string, value: unknown): void => {
      hostSetCalls.push([field, value])
    },
  }
  const ctx = {
    emit: emitSpy,
    // 官方 cordis effect 语义：同步执行 factory，返回函数即登记为 fiber 级撤销器
    effect: (factory: () => unknown, _name?: string): unknown => {
      const result = factory()
      if (typeof result === 'function') disposers.push(result as () => void)
      return result
    },
    configForms: {
      get: (ns: string) => (ns === 'locale' ? hostForm : undefined),
    },
    slots: {
      installLocale: installLocaleSpy,
      inject: vi.fn(),
      register: (spec: { name?: string }): unknown => {
        registerCalls.push({ name: spec?.name ?? '' })
        return () => {}
      },
    },
    remote: {},
    on: vi.fn(),
    provide: vi.fn(),
  }
  const locale = new LocaleRuntime(ctx as never, hostForm as never)
  // 官方 apply 以 ctx.provide('locale', locale) 供服务；fake 面直接挂 ctx（inject 'locale'
  // 声明边在真实装配由 cordis 注入边保证，fake 等价呈现）。
  ;(ctx as Record<string, unknown>).locale = locale
  return {
    ctx,
    locale,
    disposers,
    emitSpy,
    installLocaleSpy,
    registerCalls,
    hostSetCalls,
  }
}

/**
 * 预置 NS 官方 zh 字典（fallback 回落的落点）：common = 官方 zh 全量真字典；
 * workspace = 官方 zh 两键锚。与插件的 zh-CN 注册（register(ns, 'zh-CN', …)）互不重叠。
 */
export function installOfficialZhDicts(locale: LocaleRuntime): void {
  locale.register('common', 'zh', OFFICIAL_COMMON_ZH)
  locale.register('workspace', 'zh', OFFICIAL_WORKSPACE_ZH_ANCHORS)
}
