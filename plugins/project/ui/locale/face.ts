// 官方 locale 消费面（spec §2.1）：translate 方法 wrap——
// zh 激活时改写覆盖表键；disposer 归官方 ctx.effect 登记（随插件 fiber 卸载级联撤销）。
// 零 setLocale：语言切换由用户手动完成，插件零偏好写入。核销锚见 official-face-contract-anchors。
// 服务面取法：官方 LocaleRuntime type-only import，
// 零本地镜像零 reflect.get。
import type { Context } from '@deepseek-ai/cordis'
import type { LocaleRuntime } from '@deepseek-ai/dsh-client-locale/client'
import { emitDiagOrFallback } from '@dsh-forge/lib-diag'
import { type DiagEventPayload } from '@dsh-forge/lib-api/diag'
import {
  COMMON_NS,
  ZH_CN_COMMON_DICT,
  ZH_CN_WORKSPACE_DICT,
  WORKSPACE_NS,
} from './zh-cn.js'

// translate 模板参数（官方 translate 参数位 Record 的具体标量投影——禁 unknown 系逃逸）
type TranslateParams = Readonly<Record<string, string | number | boolean>>

/** translate 方法形状（官方 LocaleRuntime 私有 translate 的公开消费面）。 */
export type TranslateFn = (
  ns: string,
  key: string,
  params?: TranslateParams,
) => string

/**
 * translate 方法遮蔽写面（官方 translate 为 TS private 原型方法、实例赋值即遮蔽——
 * Omit 剥离私有标记后与公开写面求交）。
 */
type TranslateWriteFace = Omit<LocaleRuntime, 'translate'> & {
  translate?: TranslateFn
}

/** 消费切片：locale 服务 + 诊断 emit 面（ctx.emit——官方 diag/log 事件域）。 */
export type LocaleFaceCtx = Context

/** 诊断 emit 切片（ctx.emit 消费切片——DiagEventPayload 类型化载荷） */
type DiagLogEmit = (event: string, payload: DiagEventPayload) => void

export interface LocaleFaceResult {
  /** 已登记面名（['translate-wrap']；locale 缺席/劣形 = 空数组诚实降级）。 */
  readonly registered: readonly string[]
}

/**
 * translate wrap 覆盖表（沿用 zh-cn.ts 字典——17 workspace 键 + common 1 键），
 * 以 ns 分桶；zh 激活且键命中 → 覆盖值，否则透传原实现。
 */
const WRAP_OVERRIDE_DICTS: Record<string, Record<string, string>> = {
  [WORKSPACE_NS]: ZH_CN_WORKSPACE_DICT,
  [COMMON_NS]: ZH_CN_COMMON_DICT,
}

/**
 * 安装 translate 方法 wrap（官方 translate 为 TS private 原型方法、实例赋值即遮蔽；
 * bind 闭包调用期 this.translate 动态派发——已绑定 t 同样生效）。wrap 内部异常 →
 * 透传原实现 + 诊断留痕。还原 disposer 经 ctx.effect 登记随 fiber 级联。
 */
function installTranslateWrap(
  locale: LocaleRuntime,
  effect: Context['effect'],
  onDiag: (message: string) => void,
): boolean {
  // 两步写面断言：LocaleRuntime → Omit（同声明可比）→ 遮蔽写面——运行期零变化
  const writeFace = locale as Omit<
    LocaleRuntime,
    'translate'
  > as TranslateWriteFace
  const original = writeFace.translate?.bind(locale)
  if (typeof locale.getLocale !== 'function' || original === undefined) {
    onDiag(
      'ctx.locale 劣形（getLocale/translate 缺席）——translate 零 wrap（诚实降级）',
    )
    return false
  }
  // 原实现取自实例读取（原型链解析），bind(locale) 固定 this——还原与透传同一引用
  const wrapped: TranslateFn = (ns, key, params) => {
    try {
      const dict = WRAP_OVERRIDE_DICTS[ns]
      if (dict !== undefined && locale.getLocale().active.startsWith('zh')) {
        const value = dict[key]
        if (value !== undefined) {
          if (params === undefined) return value
          // 官方模板规则：命中参数替换，缺参保留占位符
          return value.replace(/\{(\w+)\}/g, (m, k) =>
            k in params ? String(params[k]) : m,
          )
        }
      }
    } catch (cause) {
      onDiag(
        `translate wrap 求值异常——透传原实现（ns=${ns} key=${key}）：${String(cause)}`,
      )
    }
    return original(ns, key, params)
  }
  const install = (): (() => void) => {
    writeFace.translate = wrapped
    return () => {
      writeFace.translate = original
    }
  }
  effect(install, 'project: locale translate wrap')
  return true
}

/**
 * 安装 translate 方法 wrap（zh 激活改写覆盖表键），disposer 经 ctx.effect 登记。
 * locale 缺席/劣形 = fail-soft 零 wrap（官方宿主形状漂移不炸装配，diag 留痕）。
 */
export function registerLocaleFace(ctx: LocaleFaceCtx): LocaleFaceResult {
  const locale = ctx.locale
  if (locale === undefined) {
    emitDiagOrFallback(undefined, {
      event: 'locale-face',
      level: 'warn',
      message: 'ctx.locale absent——translate wrap 不安装（诚实降级）',
    })
    return { registered: [] }
  }
  // 诊断发射面（ctx.emit 消费切片——DiagLogEmit；官方 cordis emit 语义不变）
  const emit =
    typeof ctx.emit === 'function'
      ? (ctx.emit.bind(ctx) as DiagLogEmit)
      : undefined
  const onDiag = (message: string): void => {
    emitDiagOrFallback(
      emit !== undefined
        ? (payload) => emit('diag/log', { ...payload, process: 'renderer' })
        : undefined,
      { event: 'locale-translate-wrap', level: 'warn', message },
    )
  }
  const registered: string[] = []
  if (installTranslateWrap(locale, ctx.effect.bind(ctx), onDiag)) {
    registered.push('translate-wrap')
  }
  return { registered }
}
