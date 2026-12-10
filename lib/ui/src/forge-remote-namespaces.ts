// Typert 命名空间契约单源（plugin-interaction-contract-m3 spec 任务 8）：namespace 全集、
// 必选子集声明类型、namespace face 类型、三形态归一取法与通道段映射的唯一正本。
// 消费方 = project 与 task-loop 两插件的 ui 半；两插件的硬族门控策略不同（project 缺任一
// 必选族即整体缺席，task-loop 缺全部族才缺席），门控判定留在各插件 forgeFaceOf——本模块
// 只供清单与取法，不统一策略。死名 forgeDocs/forgeSettings（无提供方）已从全集与
// 通道映射删除，对应通道命中即 typed 降级，报错文案变化属预期。forgeKnowledge
// （knowledge-typert-data-path）走 Typert 通道回归全集。
// 纯常量与纯函数模块：零依赖、零 IO，namespace 取法可脱离宿主直接单测。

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

/**
 * 按插件必选子集声明（门控策略的清单载体）：各插件声明自己缺哪些族即整体缺席；
 * 全集 ∖ required 即该插件的可选族（在场并入归一面、缺席不门控）。
 */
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

/**
 * namespace face 归一取法（官方 gateway client 半 rc.2 ClientRemoteService 三形态回退：
 * remote.namespaces Map（entry {service}）→ namespaces 普通对象 → remote 顶层属性）。
 * 缺席/劣形 = undefined，调用方 typed 降级；零状态纯函数。
 */
export function namespaceFaceOf(
  face: ForgeRemoteFace,
  namespace: ForgeNamespace,
): ForgeRemoteNamespaceFace | undefined {
  const rawNamespaces = (face as unknown as Record<string, unknown>)[
    'namespaces'
  ]
  if (
    rawNamespaces !== undefined &&
    rawNamespaces !== null &&
    typeof rawNamespaces === 'object' &&
    typeof (rawNamespaces as { get?: unknown })['get'] === 'function'
  ) {
    const entry = (rawNamespaces as Map<string, { service?: unknown }>).get(
      namespace,
    ) as { service?: unknown } | undefined
    const service = entry?.service
    if (
      service === undefined ||
      service === null ||
      typeof service !== 'object'
    )
      return undefined
    return service as ForgeRemoteNamespaceFace
  }
  const holder =
    rawNamespaces !== undefined &&
    rawNamespaces !== null &&
    typeof rawNamespaces === 'object'
      ? (rawNamespaces as Record<string, unknown>)
      : (face as unknown as Record<string, unknown>)
  const ns = holder[namespace] as unknown
  if (ns === undefined || ns === null || typeof ns !== 'object')
    return undefined
  return ns as ForgeRemoteNamespaceFace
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
