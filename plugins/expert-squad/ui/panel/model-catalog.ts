// panel/model-catalog —— 「设置>模型」目录读缝（provider/model 选项值源）：
// 惰性 ctx.reflect.get('remote.session')（'remote' 嵌套双径）→ modelCatalog() 解信封
// → [{provider, models}]（信封解包 = lib-util remote-envelope 单源正本——client 半
// 零 node 依赖；remote 消费点族先例）。apps/web client-plugin reflectServiceGet 同径
// 先例（惰性 fail-soft 取法——inputTriggers 注册面同径）；缺席/调用拒绝/信封失败 =
// undefined，组件面回退纯文本输入语义（FilterSelect box 显当前值），不炸 Dialog。

import { asRecord } from '@dsh-forge/lib-util/as-record'
import {
  remoteValueOf,
  type RemoteEnvelope,
} from '@dsh-forge/lib-util/remote-envelope'

/** 目录条目（官方 ModelCatalog groups 切片——bundle 自持禁跨包 import）。 */
export interface ModelCatalogEntry {
  /** provider 路由 id（官方模型选择器同源口径——档案 provider 字段同值域）。 */
  readonly provider: string
  /** 该 provider 下的模型 id 清单（adapter-preferred order）。 */
  readonly models: readonly string[]
}

/** 目录装载器（装配壳 inject face 递达；测试注入）。 */
export type ModelCatalogLoader = () => Promise<
  readonly ModelCatalogEntry[] | undefined
>

/** 目录 groups 行窄面（官方 ModelCatalog 结构同型镜像——id/models 只取投影面）。 */
interface CatalogGroup {
  readonly id?: unknown
  readonly models?: unknown
}

/** 目录应答载荷窄面（信封 value 切片——groups 行集；垃圾行运行期窄化跳过）。 */
interface CatalogPayload {
  readonly groups?: readonly (CatalogGroup | string | number | boolean | null)[]
}

/**
 * RemoteResult 信封解包 + groups 投影：`{ok:true, value:{groups:[{id, models:[{id}]}]}}`
 * → `[{provider, models}]`；他形（!ok / 缺 groups / 畸形）= undefined。
 */
export function modelCatalogOfEnvelope(
  envelope: RemoteEnvelope<CatalogPayload> | null | undefined,
): readonly ModelCatalogEntry[] | undefined {
  const groups = remoteValueOf(envelope)?.groups
  if (!Array.isArray(groups)) return undefined
  const entries: ModelCatalogEntry[] = []
  for (const group of groups) {
    const record = asRecord(group)
    const provider = record?.['id']
    if (typeof provider !== 'string' || provider === '') continue
    const models: string[] = []
    if (Array.isArray(record?.['models'])) {
      for (const model of record['models']) {
        const id = asRecord(model)?.['id']
        if (typeof id === 'string' && id !== '') models.push(id)
      }
    }
    entries.push({ provider, models })
  }
  return entries
}

/** 惰性服务读取（reflect.get——缺席/异常 = undefined fail-soft；召唤缝同径）。 */
function reflectGet<T>(
  ctx: { reflect?: { get(name: string): unknown } },
  name: string,
): T | undefined {
  try {
    return ctx.reflect?.get(name) as T | undefined
  } catch {
    return undefined
  }
}

interface RemoteRootFace {
  readonly session?: Record<string, unknown>
}

/** remote.session 官方面消费切片（'remote' 嵌套双径——plugin.ts model catalog 同径）。 */
function sessionServiceOf(ctx: {
  reflect?: { get(name: string): unknown }
}): Record<string, unknown> | undefined {
  return (
    asRecord(reflectGet<Record<string, unknown>>(ctx, 'remote.session')) ??
    asRecord(reflectGet<RemoteRootFace>(ctx, 'remote')?.session)
  )
}

/**
 * 目录装载器装配（调用期惰性解析——服务缺席/形状漂移/调用拒绝 = resolve(undefined)）。
 */
export function modelCatalogLoaderOf(ctx: {
  reflect?: { get(name: string): unknown }
}): ModelCatalogLoader {
  return () => {
    const sessionSvc = sessionServiceOf(ctx)
    const modelCatalog = sessionSvc?.['modelCatalog'] as
      | (() => Promise<RemoteEnvelope<CatalogPayload>>)
      | undefined
    if (typeof modelCatalog !== 'function') return Promise.resolve(undefined)
    try {
      return Promise.resolve(modelCatalog.call(sessionSvc)).then(
        modelCatalogOfEnvelope,
        () => undefined,
      )
    } catch {
      return Promise.resolve(undefined)
    }
  }
}

/** 继承父 Agent 空选项（两字段清空 = 不指定，派发回落父 Agent——档案 frontmatter 无键）。 */
export const INHERIT_OPTION = { value: '', label: '（继承父Agent）' } as const

/** 目录 → provider 下拉选项（继承空选项 + 目录 provider id 保序；目录缺席 = 仅继承项）。 */
export function providerOptionsOf(
  catalog: readonly ModelCatalogEntry[] | undefined,
): readonly { value: string; label: string }[] {
  return [
    INHERIT_OPTION,
    ...(catalog ?? []).map((entry) => ({
      value: entry.provider,
      label: entry.provider,
    })),
  ]
}

/** 目录 + 当前 provider → model 下拉选项（继承空选项 + 该 provider 模型保序）。 */
export function modelOptionsOf(
  catalog: readonly ModelCatalogEntry[] | undefined,
  provider: string,
): readonly { value: string; label: string }[] {
  const models =
    (catalog ?? []).find((entry) => entry.provider === provider)?.models ?? []
  return [
    INHERIT_OPTION,
    ...models.map((model) => ({ value: model, label: model })),
  ]
}
