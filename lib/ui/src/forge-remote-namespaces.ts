// Typert 命名空间契约单源：namespace 全集、必选子集声明、face 类型、三形态归一取法与
// 通道段映射的唯一正本；消费方 = project 与 task-loop 两插件的 ui 半，门控策略（缺任一
// vs 缺全部必选族）留在各插件 forgeFaceOf。死名 forgeDocs/forgeSettings 已删，通道命中
// 即 typed 降级。纯常量与纯函数模块：零 IO，取法可脱离宿主直接单测。
import { z } from 'zod'

/** 官方 Typert Remote namespace 全集（forge:* 各族——有提供方的存活契约键） */
export const FORGE_REMOTE_NAMESPACES = [
  'forgeProjects',
  'forgeFs',
  'forgeBugs',
  'forgeWorktree',
  'forgeDirs',
  'forgeSpecs',
  'forgeTasks',
  'forgeKnowledge',
] as const

/** namespace 全集键类型（映射型 face 与通道段映射的取值域） */
export type ForgeNamespace = (typeof FORGE_REMOTE_NAMESPACES)[number]

/** 按插件必选子集声明（门控策略的清单载体）：required = 缺任一即整体缺席的族；全集 ∖ required = 可选族，在场并入归一面、缺席不门控 */
export interface ForgeRequiredSubset {
  readonly required: readonly ForgeNamespace[]
}

/** 官方 Typert Remote namespace 窄面（结构切片——ctx.remote.<ns> 结构同型，测试替身同型） */
export interface ForgeRemoteNamespaceFace {
  readonly [method: string]: ((...args: never[]) => unknown) | undefined
}

/** namespace 全集映射型 face（缺席族 = 可选字段 undefined——typed 降级，不阻断其余族） */
export type ForgeRemoteFace = {
  readonly [ns in ForgeNamespace]?: ForgeRemoteNamespaceFace
}

/** gateway 包装 face：远端面映射键 + namespaces 容器键；容器运行期可为 Map/对象/缺席，读取经 zod schema 收窄 */
export interface ForgeGatewayRemoteFace extends ForgeRemoteFace {
  readonly namespaces?: ForgeRemoteNamespaceFace
}

// namespace face 入口 schema：任何非空对象即放行，方法成员由调用方动态派发，不在入口枚举。
// Map 形态容器 = 带 callable get 的对象（Map 实例的 get 在原型链上同样命中）；entry = { service: face }
const namespaceFaceSchema = z.looseObject({})
const namespacesMapFormSchema = z.looseObject({ get: z.function() })
const mapEntrySchema = z.looseObject({ service: namespaceFaceSchema })

/**
 * namespace face 归一取法（官方 gateway client 半 rc.2 三形态回退：remote.namespaces
 * Map（entry {service}）→ namespaces 对象 → remote 顶层属性）：经 zod schema 校验收窄后
 * 取值，缺席/劣形 = undefined 调用方 typed 降级零抛错；Map 形态 entry 劣形即降级不回退顶层。
 */
export function namespaceFaceOf(
  face: ForgeGatewayRemoteFace,
  namespace: ForgeNamespace,
): ForgeRemoteNamespaceFace | undefined {
  const rawNamespaces = face.namespaces
  if (rawNamespaces === undefined) return topNamespaceFace(face, namespace)
  if (namespacesMapFormSchema.safeParse(rawNamespaces).success) {
    // get 须以原容器为 receiver 调用（解构出的 get 会丢 Map this）
    const get = rawNamespaces.get as
      | ((
          ns: ForgeNamespace,
        ) => { readonly service: ForgeRemoteNamespaceFace } | undefined)
      | undefined
    const entry = get?.call(rawNamespaces, namespace)
    return entry !== undefined && mapEntrySchema.safeParse(entry).success
      ? entry.service
      : undefined
  }
  if (namespaceFaceSchema.safeParse(rawNamespaces).success)
    return topNamespaceFace(rawNamespaces, namespace)
  return topNamespaceFace(face, namespace)
}

/** 顶层属性形态回退：返回原对象引用（schema 只做校验，不取 parse 产物） */
function topNamespaceFace(
  holder: ForgeGatewayRemoteFace,
  namespace: ForgeNamespace,
): ForgeRemoteNamespaceFace | undefined {
  const ns = holder[namespace]
  return namespaceFaceSchema.safeParse(ns).success
    ? (ns as ForgeRemoteNamespaceFace)
    : undefined
}

/**
 * dock tab 通道段 → Typert namespace 全集映射（forge:<seg>/<method> 通道字符串的 seg 单源
 * 映射正本；原 docs/settings 两行随死名删除，knowledge 段随 Typert 通路回归）。各插件
 * transport 按自己消费的通道段白名单过滤后取用——全集投影不等于放行全集。
 */
export const FORGE_CHANNEL_SEG_NAMESPACE: Readonly<
  Record<string, ForgeNamespace>
> = {
  projects: 'forgeProjects',
  fs: 'forgeFs',
  bugs: 'forgeBugs',
  worktree: 'forgeWorktree',
  dirs: 'forgeDirs',
  specs: 'forgeSpecs',
  tasks: 'forgeTasks',
  knowledge: 'forgeKnowledge',
}
