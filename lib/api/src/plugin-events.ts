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

/**
 * 最小发射面：经 cordis serial 异步串行派发、await 取首个非空应答。
 * 官方语义核销（@deepseek-ai/cordis 4.1.0 lib/types/events.d.ts）：emit 同步派发且返回
 * void（:44），取不到监听方应答；serial 异步派发、返回首个非空返回值（:54）——spec 与
 * M1 spec 均定 serial，故本面允许同步值或 Promise<unknown>（bug e7a96eb6：此前按同步
 * emit 直读返回值当应答，真实 cordis 上恒 undefined）。
 */
export interface PluginEventEmit {
  (event: string, payload: unknown): unknown | Promise<unknown>
}

/** 最小挂接面：挂一个监听器，返回注销器（cordis on 同形） */
export interface PluginEventOn {
  (event: string, handler: (payload: unknown) => unknown): () => void
}

/** 应答良构：tiers 是数组且每个元素都在档位词表内；劣形一律视为降级 */
function isSpecTiersQueryResult(value: unknown): value is SpecTiersQueryResult {
  if (typeof value !== 'object' || value === null) return false
  const tiers = (value as { tiers?: unknown }).tiers
  return (
    Array.isArray(tiers) &&
    tiers.every((tier) => typeof tier === 'string' && isDeliveryTier(tier))
  )
}

/**
 * 调用方：现发不缓存（dsh 一切皆插件、可中途装卸，检测永不缓存——AGENTS §1.6）。
 * 返回 undefined = 无监听方 / 监听方抛错或 reject / 劣形应答；诊断留痕归调用方（cause 三分：
 * absent / error / malformed 在返回值上不可分辨，需分辨时调用方自己包 emit 计数）。
 * 异步 serial 面：await 发射结果（含 Promise 兑现/拒绝）后再做良构判定。
 */
export async function emitSpecTiersQuery(
  emit: PluginEventEmit,
  payload: SpecTiersQueryPayload,
): Promise<SpecTiersQueryResult | undefined> {
  try {
    const response: unknown = await emit(SPEC_TIERS_QUERY_EVENT, payload)
    return isSpecTiersQueryResult(response) ? response : undefined
  } catch {
    return undefined
  }
}

/** 提供方：类型化挂接，返回注销器（转发 cordis on 的 disposer） */
export function onSpecTiersQuery(
  on: PluginEventOn,
  handler: (payload: SpecTiersQueryPayload) => SpecTiersQueryResult,
): () => void {
  return on(SPEC_TIERS_QUERY_EVENT, (payload) =>
    handler(payload as SpecTiersQueryPayload),
  )
}
