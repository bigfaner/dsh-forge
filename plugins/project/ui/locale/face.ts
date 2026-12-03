// zh-CN 语言包注册面（spec sidebar-official-workspace-browser Goal 3）：官方 locale 正门
// 消费——addLanguage({zh-CN, fallback zh}) + workspace/common 两 NS register（官方单 locale
// 无类型化注册臂）。disposer 归属 = 官方 cordis ctx.effect 逐面登记（随插件 fiber 卸载级联
// 撤销，ui/index.ts:222 apply 返回值铁律——本面零返回撤销器职责）。零 setLocale：语言切换
// 由用户手动完成，插件零偏好写入。同 id 二次 addLanguage 官方 throw——zh-CN 全仓仅本面注册
// 一处。官方面形状核销锚（@deepseek-ai/dsh-client-locale 0.2.2-rc.5 src/client/index.ts）：
// addLanguage(:276-298 同 id throw :279、fallback 须先注册 :280-283)、register 单 locale 臂
// (:403)、区域码检测 detectBrowserLocale(:1476-1488 精确→主语言)、ctx.effect 先例(:584-587)。
// 升版重核销点登记见 docs/conventions/official-face-contract-anchors.md。

import {
  COMMON_NS,
  WORKSPACE_NS,
  ZH_CN_COMMON_DICT,
  ZH_CN_LANGUAGE,
  ZH_CN_LANGUAGE_ID,
  ZH_CN_WORKSPACE_DICT,
} from './zh-cn.js'

/** 官方 LocaleRuntime 消费切片（结构同型窄接口——零类型化 import，客户端 bundle 纯度）。 */
export interface LocaleRuntimeFace {
  addLanguage(input: { id: string; label: string; fallback: string }): () => void
  register(ns: string, locale: string, dict: Record<string, string>): () => void
}

/** 消费切片：locale 服务 + 官方 cordis effect（disposer 级联登记缝）。 */
export interface LocaleFaceCtx {
  readonly locale?: unknown
  readonly effect?: (factory: () => unknown, name?: string) => unknown
}

export interface LocaleFaceResult {
  /** 已登记面名（['language','workspace','common']；locale 缺席 = 空数组诚实降级）。 */
  readonly registered: readonly string[]
}

/**
 * 注册 zh-CN 语言包三面（语言定义 + 两 NS 字典），disposer 经 ctx.effect 逐面登记。
 * locale 缺席/劣形 = fail-soft 不注册（官方宿主形状漂移不炸装配，warn 留痕）。
 */
export function registerLocaleFace(ctx: LocaleFaceCtx): LocaleFaceResult {
  const locale = ctx?.locale as LocaleRuntimeFace | undefined
  if (
    locale === undefined ||
    typeof locale.addLanguage !== 'function' ||
    typeof locale.register !== 'function'
  ) {
    console.warn('[dsh-forge/project] ctx.locale absent/malformed——zh-CN 语言包不注册（诚实降级）')
    return { registered: [] }
  }
  const effect = typeof ctx.effect === 'function' ? ctx.effect : undefined
  if (effect === undefined) {
    console.warn('[dsh-forge/project] ctx.effect absent——语言包 disposer 不随 fiber 级联（诚实降级）')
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
  return { registered }
}
