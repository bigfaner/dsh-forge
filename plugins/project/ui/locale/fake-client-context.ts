// 测试树内 fake ClientContext（spec sidebar-official-workspace-browser Goal 3 测试构造约束——
// 替身只落测试树，正式装配零测试痕迹）：node 环境零 jsdom。真身构造：官方 cordis Context
// （new Context + extend 服务覆盖层——fiber-less root 读未提供服务 = undefined 的诚实缺席
// 语义，own 数据属性覆盖 mixin 访问器承载 effect/emit fake 面），官方 LocaleRuntime 以官方
// 构造真身挂载（ctx + 官方 ConfigForm<LocaleSettings> 结构替身）。ctx.emit spy；effect =
// 同步执行 factory 并收集返回 disposer 的官方同语义面（真 effect 的 assertActive 仅插件
// fiber 内可用，fake 面保持同步语义）。
// window/navigator 不在此预置——由用例内 vi.stubGlobal 按场景构造（官方 detectBrowserLocale
// 先判 `typeof window`，不 stub window 则恒落 en；afterEach unstubAllGlobals 还原防串态）。
import { vi, type Mock } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import type { ConfigForm } from '@deepseek-ai/dsh-client-ui-settings/client'
import type {
  LocaleId,
  LocaleSettings,
} from '@deepseek-ai/dsh-client-locale/client'
import { LocaleRuntime } from '@deepseek-ai/dsh-client-locale/src/client/index.ts'
import { zh as OFFICIAL_COMMON_ZH } from '@deepseek-ai/dsh-client-locale/src/locales/zh.ts'
import type { DiagEventPayload } from '@dsh-forge/lib-diag'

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

export interface FakeClientContext {
  /** fake ClientContext（真实 cordis Context 服务覆盖层——可直接传给 registerLocaleFace）。 */
  readonly ctx: Context
  /** 官方 LocaleRuntime 真身（fake ctx + fake host form 构造）。 */
  readonly locale: LocaleRuntime
  /** ctx.effect 登记的撤销器（官方 cordis 语义——同步执行 factory 并收集返回的 disposer）。 */
  readonly disposers: ReadonlyArray<() => void>
  /** ctx.emit spy（diag/log 与 locale/change 事件发布断言）。 */
  readonly emitSpy: Mock
  /** configForms 偏好写调用记录（「插件零偏好写入」断言用）。 */
  readonly hostSetCalls: ReadonlyArray<readonly [string, LocaleId]>
}

export function createFakeClientContext(
  options: FakeClientContextOptions = {},
): FakeClientContext {
  const emitSpy = vi.fn()
  const disposers: (() => void)[] = []
  const hostSetCalls: [string, LocaleId][] = []
  // 官方 ConfigForm<LocaleSettings> 结构替身（LocaleRuntime 只消费 getSnapshot.value /
  // subscribe / set——mutate/unset 为未触达桩）
  const hostForm: ConfigForm<LocaleSettings> = {
    getSnapshot: () => ({
      status: 'ready',
      value:
        options.preference === undefined
          ? undefined
          : { preference: options.preference },
      base: undefined,
      user: undefined,
      revision: undefined,
      writable: true,
    }),
    subscribe: () => () => {},
    mutate: async () => false,
    set: async (field, value) => {
      hostSetCalls.push([field, String(value)])
      return true
    },
    unset: async () => false,
  }
  const ctx = new Context().extend({
    effect: (
      factory: () => (() => void) | void,
      _name?: string,
    ): (() => void) => {
      const result = factory()
      if (typeof result === 'function') disposers.push(result)
      return () => undefined
    },
    emit: (event: string, payload: DiagEventPayload): void => {
      void emitSpy(event, payload)
    },
  })
  const locale = new LocaleRuntime(ctx, hostForm)
  return {
    ctx: ctx.extend({ locale }),
    locale,
    disposers,
    emitSpy,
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
