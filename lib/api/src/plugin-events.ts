// 插件间事件契约单源（design §2）。两插件（spec / task-loop）零 import，
// 协作只经本文件声明的类型化事件；插件源码不出现事件名字面量，消费一律经常量。
// emit / on 以最小能力面接口注入（与 cordis ctx.emit / ctx.on 同形）：
// 生产装配传 ctx 本体，测试在测试侧组合根传替身。
import { isDeliveryTier, type DeliveryTier } from './delivery-tiers.js'

export const SPEC_TIERS_QUERY_EVENT = 'forge/spec-tiers-query' as const

export interface SpecTiersQueryPayload {
  readonly projectKey: string
  readonly slug: string
}

export interface SpecTiersQueryResult {
  readonly tiers: readonly DeliveryTier[]
}

/** 最小发射面：发一个事件、取监听方应答（cordis emit 返回监听方返回值） */
export interface PluginEventEmit {
  (event: string, payload: unknown): unknown
}

/** 最小挂接面：挂一个监听器，返回注销器（cordis on 同形） */
export interface PluginEventOn {
  (event: string, handler: (payload: unknown) => unknown): () => void
}

/** 应答良构：tiers 是数组且每个元素都在档位词表内；劣形一律视为降级 */
function isSpecTiersQueryResult(value: unknown): value is SpecTiersQueryResult {
  if (typeof value !== 'object' || value === null) return false
  const tiers = (value as { tiers?: unknown }).tiers
  return Array.isArray(tiers) && tiers.every((tier) => typeof tier === 'string' && isDeliveryTier(tier))
}

/**
 * 调用方：现发不缓存（dsh 一切皆插件、可中途装卸，检测永不缓存——AGENTS §1.6）。
 * 返回 undefined = 无监听方 / 监听方抛错 / 劣形应答；诊断留痕归调用方（cause 三分：
 * absent / error / malformed 在返回值上不可分辨，需分辨时调用方自己包 emit 计数）。
 */
export function emitSpecTiersQuery(emit: PluginEventEmit, payload: SpecTiersQueryPayload): SpecTiersQueryResult | undefined {
  try {
    const response: unknown = emit(SPEC_TIERS_QUERY_EVENT, payload)
    return isSpecTiersQueryResult(response) ? response : undefined
  } catch {
    return undefined
  }
}

/** 提供方：类型化挂接，返回注销器（转发 cordis on 的 disposer） */
export function onSpecTiersQuery(on: PluginEventOn, handler: (payload: SpecTiersQueryPayload) => SpecTiersQueryResult): () => void {
  return on(SPEC_TIERS_QUERY_EVENT, (payload) => handler(payload as SpecTiersQueryPayload))
}
