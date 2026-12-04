// 官方 locale 消费面（spec sidebar-official-followups Goal 1 §2.1）：zh-CN 语言包注册
// （addLanguage + workspace/common 两 NS register——任务 3 退役 addLanguage 前两画并存，
// 覆盖值经 translate wrap 同语义，不同 ns/locale 键零冲突）+ translate 方法 wrap——
// zh 激活时改写覆盖表键（命中/透传/插值）。disposer 归属 = 官方 cordis ctx.effect 逐面
// 登记（随插件 fiber 卸载级联撤销，ui/index.ts:222 apply 返回值铁律——本面零返回撤销器
// 职责）。零 setLocale：语言切换由用户手动完成，插件零偏好写入。同 id 二次 addLanguage
// 官方 throw——zh-CN 全仓仅本面注册一处。官方面形状核销锚（@deepseek-ai/dsh-client-locale
// 0.2.2-rc.5 src/client/index.ts）：addLanguage(:276-298 同 id throw :279、fallback 须先
// 注册 :280-283)、register 单 locale 臂(:403)、bind 闭包调用期 this.translate 动态派发
// (:463——实例赋值遮蔽对已绑定 t 同样生效)、translate 插值规则(:476-477)、区域码检测
// detectBrowserLocale(:1476-1488 精确→主语言)、ctx.effect 先例(:584-587)。升版重核销点
// 登记见 docs/conventions/official-face-contract-anchors.md。

import { emitDiagOrFallback } from '@dsh-forge/lib-diag'
import {
  COMMON_NS,
  WORKSPACE_NS,
  ZH_CN_COMMON_DICT,
  ZH_CN_LANGUAGE,
  ZH_CN_LANGUAGE_ID,
  ZH_CN_WORKSPACE_DICT,
} from './zh-cn.js'

/** translate 方法形状（官方 LocaleRuntime.translate 结构同型）。 */
export type TranslateFn = (ns: string, key: string, params?: Record<string, unknown>) => string

/** 官方 LocaleRuntime 消费切片（结构同型窄接口——零类型化 import，客户端 bundle 纯度）。 */
export interface LocaleRuntimeFace {
  addLanguage(input: { id: string; label: string; fallback: string }): () => void
  register(ns: string, locale: string, dict: Record<string, string>): () => void
  getLocale(): { readonly active: string }
  translate(ns: string, key: string, params?: Record<string, unknown>): string
}

/** 消费切片：locale 服务 + 官方 cordis effect（disposer 级联登记缝）+ 诊断 emit 面。 */
export interface LocaleFaceCtx {
  readonly locale?: unknown
  readonly effect?: (factory: () => unknown, name?: string) => unknown
  readonly emit?: (event: string, payload: unknown) => unknown
}

export interface LocaleFaceResult {
  /** 已登记面名（['language','workspace','common','translate-wrap']；locale 缺席 = 空数组诚实降级）。 */
  readonly registered: readonly string[]
}

/**
 * translate wrap 覆盖表（沿用 zh-cn.ts 现有字典——17 workspace 键 + common 1 键），
 * 以 ns 分桶；zh 激活且键命中 → 覆盖值，否则透传原实现。
 */
const WRAP_OVERRIDE_DICTS: Record<string, Record<string, string>> = {
  [WORKSPACE_NS]: ZH_CN_WORKSPACE_DICT,
  [COMMON_NS]: ZH_CN_COMMON_DICT,
}

/**
 * 安装 translate 方法 wrap（官方 translate 为 TS private 原型方法、实例无冻结/属性锁，
 * 实例赋值即遮蔽；bind 闭包调用期 this.translate 动态派发——已绑定 t 同样生效）。
 * wrap 内部异常 → 透传原实现 + 诊断留痕（AGENTS §1.1 硬约束 4）。还原 disposer 经
 * ctx.effect 登记随 fiber 级联。locale 劣形（getLocale/translate 缺席）= 零 wrap 诚实降级。
 * 返回是否实际安装。
 */
function installTranslateWrap(
  locale: LocaleRuntimeFace,
  effect: ((factory: () => unknown, name?: string) => unknown) | undefined,
  onDiag: (message: string) => void,
): boolean {
  if (typeof locale.getLocale !== 'function' || typeof locale.translate !== 'function') {
    onDiag('ctx.locale 劣形（getLocale/translate 缺席）——translate 零 wrap（诚实降级）')
    return false
  }
  // 原实现取自实例读取（原型链解析），bind(locale) 固定 this——还原与透传同一引用
  const original: TranslateFn = locale.translate.bind(locale)
  const wrapped: TranslateFn = (ns, key, params) => {
    try {
      const dict = WRAP_OVERRIDE_DICTS[ns]
      if (dict !== undefined && locale.getLocale().active.startsWith('zh')) {
        const value = dict[key]
        if (value !== undefined) {
          if (params === undefined) return value
          // 官方模板规则（index.ts:476-477）：命中参数替换，缺参保留占位符
          return value.replace(/\{(\w+)\}/g, (m, k) => (k in params ? String(params[k]) : m))
        }
      }
    } catch (cause) {
      onDiag(`translate wrap 求值异常——透传原实现（ns=${ns} key=${key}）：${String(cause)}`)
    }
    return original(ns, key, params)
  }
  const install = (): (() => void) => {
    ;(locale as unknown as { translate: TranslateFn }).translate = wrapped
    return () => {
      ;(locale as unknown as { translate: TranslateFn }).translate = original
    }
  }
  if (effect !== undefined) {
    effect(install, 'project: locale translate wrap')
  } else {
    install()
  }
  return true
}

/**
 * 注册 zh-CN 语言包三面（语言定义 + 两 NS 字典）+ translate wrap（zh 激活改写覆盖表键），
 * disposer 经 ctx.effect 逐面登记。locale 缺席/劣形 = fail-soft 不注册（官方宿主形状
 * 漂移不炸装配，diag 留痕）。
 */
export function registerLocaleFace(ctx: LocaleFaceCtx): LocaleFaceResult {
  const locale = ctx?.locale as LocaleRuntimeFace | undefined
  if (
    locale === undefined ||
    typeof locale.addLanguage !== 'function' ||
    typeof locale.register !== 'function'
  ) {
    emitDiagOrFallback(
      undefined,
      { event: 'locale-face', level: 'warn', message: 'ctx.locale absent/malformed——zh-CN 语言包不注册（诚实降级）' },
    )
    return { registered: [] }
  }
  const effect = typeof ctx.effect === 'function' ? ctx.effect : undefined
  if (effect === undefined) {
    emitDiagOrFallback(
      undefined,
      { event: 'locale-face', level: 'warn', message: 'ctx.effect absent——语言包 disposer 不随 fiber 级联（诚实降级）' },
    )
  }
  const emit = typeof ctx.emit === 'function' ? ctx.emit : undefined
  const onDiag = (message: string): void => {
    emitDiagOrFallback(
      emit !== undefined
        ? (payload) => emit.call(ctx, 'diag/log', { ...payload, process: 'renderer' })
        : undefined,
      { event: 'locale-translate-wrap', level: 'warn', message },
    )
  }
  const entries = [
    {
      name: 'language',
      register: (): unknown =>
        locale.addLanguage({ id: ZH_CN_LANGUAGE_ID, label: ZH_CN_LANGUAGE.label, fallback: ZH_CN_LANGUAGE.fallback }),
    },
    {
      name: 'workspace',
      register: (): unknown => locale.register(WORKSPACE_NS, ZH_CN_LANGUAGE_ID, ZH_CN_WORKSPACE_DICT),
    },
    {
      name: 'common',
      register: (): unknown => locale.register(COMMON_NS, ZH_CN_LANGUAGE_ID, ZH_CN_COMMON_DICT),
    },
  ] as const
  const registered: string[] = []
  for (const entry of entries) {
    if (effect !== undefined) {
      effect(entry.register, `project: zh-CN ${entry.name}`)
    } else {
      entry.register()
    }
    registered.push(entry.name)
  }
  if (installTranslateWrap(locale, effect, onDiag)) {
    registered.push('translate-wrap')
  }
  return { registered }
}
