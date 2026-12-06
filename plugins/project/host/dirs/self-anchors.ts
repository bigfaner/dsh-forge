// host/dirs · self-anchors——三运行时事实（ForgeDirSources）自装配缝（forge-dirs-unification
// §2.4/§2.6）：forge 根由装配期 resolveForgeHome 单点解析（patch 下发 dshHomePath('forge') >
// tasksHome 派生 > 运行期现查官方 dshHomePath 服务 > 降级 ~/.dsh/forge + 「dshHomePath 缺席」
// warn 诊断——经装配期注入的诊断发射面，不直落 console）；workspaceRoot 经官方宿主工作区面
// （插件 project.db main 行 + workspaceRegistry 直探，wsPathOf 注入）；projectRoot 取 lib/path
// resolveProjectKey 归拢的项目主检出路径（规范化后——projectKey 大小写敏感，不规范化会让同一
// 项目分裂两个键）。项目运行时产物目录由 lib/path 目录注册表（project.runtime_dir）
// 派生——经注册表注入的工作区根与项目主检出取得。
// 注册表/forge_dirs/task-loop 落盘共用同一次解析（sourcesOf 单点）。
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'
import {
  canonicalizePath,
  resolveProjectKey,
  type ForgeDirSources,
  type ProjectKeyDeps,
} from '@dsh-forge/lib-path'

/** 非空字符串判读（trim 空 = 未注入） */
const nonEmpty = (v: string | undefined): string | undefined =>
  typeof v === 'string' && v.trim() !== '' ? v : undefined

/**
 * forge 根解析（§2.4 单点）：config.forgeHome（patch 下发 dshHomePath('forge')）>
 * config.tasksHome（patch 下发 {forge}/projects——dirname 即 forge 根）> 运行期现查官方
 * dshHomePath 服务 > 降级 ~/.dsh/forge（onDegraded 输出含「dshHomePath 缺席」字样的 warn）。
 */
export function resolveForgeHome(
  input: {
    /** patch 下发的 dshHomePath('forge') 结果 */
    readonly forgeHome?: string
    /** patch 下发的项目运行时根（{forge}/projects——dirname 派生 forge 根） */
    readonly tasksHome?: string
    /** 官方 dshHomePath 服务现查闭包（防御读取注入——缺席/非函数/抛 = undefined） */
    readonly dshHomePathOf?: () => string | undefined
  },
  onDegraded?: (message: string) => void,
): string {
  // 优先级链不变（forge-home-path-canonicalization）：四级链选出最终值后单点规范化——
  // 下发的 forgeHome 与服务现查、降级取值同径，链本身不拼 forge 段（forge 根层级）。
  const final = resolveForgeHomeRaw(input, onDegraded)
  return canonicalizePath(final)
}

/** 四级优先级链本体（链选出最终值，不做规范化——规范化归 resolveForgeHome 出口单点）。 */
function resolveForgeHomeRaw(
  input: {
    readonly forgeHome?: string
    readonly tasksHome?: string
    readonly dshHomePathOf?: () => string | undefined
  },
  onDegraded?: (message: string) => void,
): string {
  const direct = nonEmpty(input.forgeHome)
  if (direct !== undefined) return direct
  const tasks = nonEmpty(input.tasksHome)
  if (tasks !== undefined) return dirname(tasks)
  const viaService = nonEmpty(input.dshHomePathOf?.())
  if (viaService !== undefined) return viaService
  const fallback = join(homedir(), '.dsh', 'forge')
  onDegraded?.(
    `[project] dshHomePath 缺席——forge 根降级 ~/.dsh/forge（${fallback}）`,
  )
  return fallback
}

/** 自装配依赖缝（workspaceRoot 解析由装配方注入——官方宿主工作区面消费点） */
export interface SelfAnchorsDeps {
  /** projectId → 工作区根（null/空 = 未解析——fail-loud 由本缝点名） */
  readonly wsPathOf: (projectId: string) => Promise<string | null | undefined>
  /** forge 根（resolveForgeHome 产物——装配期已解析，本缝零现查） */
  readonly forgeHome: string
  /** resolveProjectKey 注册表查询缝（缺席 = git 现查归拢——lib/path 单源兜底） */
  readonly registryQuery?: ProjectKeyDeps['registryQuery']
}

/** 三运行时事实解析缝（ForgeDirSources 单点——dirFacts/forge_dirs/task-loop 同源消费） */
export function createSelfAnchorsOf(
  deps: SelfAnchorsDeps,
): (projectId: string) => Promise<ForgeDirSources> {
  return async (projectId) => {
    const wsPath = await deps.wsPathOf(projectId)
    if (typeof wsPath !== 'string' || wsPath.trim() === '') {
      throw new Error(
        `self-anchors: workspace root unavailable (projectId=${projectId}——未注册或工作区面缺席：缺少项目主检出，无法解析 project.runtime_dir)`,
      )
    }
    const resolution = resolveProjectKey(wsPath, {
      registryQuery: deps.registryQuery ?? (() => undefined),
    })
    // 未归拢分支同样规范化（bug 55ab9a8f——projectKey 大小写敏感，未规范化 wsPath 会让
    // project.runtime_dir 目录名与 resolveProjectKey 的 key 分裂）。
    const projectRoot = resolution.mainRoot ?? canonicalizePath(wsPath)
    // 注入侧单点规范化（forge-home-path-canonicalization）：dshHome 以真实路径拼写注入——
    // forge.home 条目保持纯 join，经注册表消费的派生路径由此单点统一为真实路径写法。
    return {
      dshHome: canonicalizePath(dirname(deps.forgeHome)),
      projectRoot,
      workspaceRoot: wsPath,
    }
  }
}
