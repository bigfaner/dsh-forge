// 惰性 ctx.reflect.get('remote.session')（'remote' 嵌套双径）→ modelCatalog() 解信封
// → [{provider, models}]（信封解包 = lib-util remote-envelope 单源正本；groups 行集
// 经 zod/mini schema 校验后取型——外部无类型入口 schema 收窄纪律）。client-plugin
// client-plugin reflectServiceGet 同径先例（惰性 fail-soft 取法——inputTriggers 注册面
// 同径）；缺席/调用拒绝/信封失败 = undefined，组件面回退纯文本输入语义（FilterSelect
// box 显当前值），不炸 Dialog。

import {
  remoteValueOf,
  type RemoteEnvelope,
} from '@dsh-forge/lib-util/remote-envelope'
import { z } from 'zod/mini'
import type { ReflectFace, ReflectService } from '../shared/client-seams.js'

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

const catalogGroupSchema = z.object({
  id: z.string(),
  models: z.optional(z.array(z.object({ id: z.string() }))),
})

const catalogPayloadSchema = z.object({
  groups: z.optional(
    z.array(
      z.union([
        catalogGroupSchema,
        z.string(),
        z.number(),
        z.boolean(),
        z.null(),
      ]),
    ),
  ),
})

/** 目录应答载荷（信封 value 消费切片——schema 推导取型）。 */
export type CatalogPayload = z.output<typeof catalogPayloadSchema>

/**
 * RemoteResult 信封解包 + groups 投影：`{ok:true, value:{groups:[{id, models:[{id}]}]}}`
 * → `[{provider, models}]`；他形（!ok / 缺 groups / 畸形）= undefined。垃圾行
 * （非行形状 / 空 id）逐行跳过，不拖垮整份目录。
 */
export function modelCatalogOfEnvelope(
  envelope: RemoteEnvelope<CatalogPayload> | null | undefined,
): readonly ModelCatalogEntry[] | undefined {
  const groups = remoteValueOf(envelope)?.groups
  if (!Array.isArray(groups)) return undefined
  const entries: ModelCatalogEntry[] = []
  for (const group of groups) {
    const row = z.safeParse(catalogGroupSchema, group)
    if (!row.success || row.data.id === '') continue
    const models: string[] = []
    for (const model of row.data.models ?? []) {
      if (model.id !== '') models.push(model.id)
    }
    entries.push({ provider: row.data.id, models })
  }
  return entries
}

/** 惰性服务读取（reflect.get——缺席/异常 = undefined fail-soft；召唤缝同径）。 */
function reflectGet(
  ctx: { reflect?: ReflectFace },
  name: string,
): ReflectService | undefined {
  try {
    return ctx.reflect?.get(name)
  } catch {
    return undefined
  }
}

/** remote.session 官方面取法（direct 优先、remote 命名空间次之——双径）。 */
function sessionServiceOf(ctx: {
  reflect?: ReflectFace
}): ReflectService | undefined {
  return reflectGet(ctx, 'remote.session') ?? reflectGet(ctx, 'remote')?.session
}

/**
 * 目录装载器装配（调用期惰性解析——服务缺席/形状漂移/调用拒绝 = resolve(undefined)）。
 */
export function modelCatalogLoaderOf(ctx: {
  reflect?: ReflectFace
}): ModelCatalogLoader {
  return () => {
    const sessionSvc = sessionServiceOf(ctx)
    const modelCatalog = sessionSvc?.modelCatalog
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
