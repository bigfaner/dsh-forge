// host/assembly · 五缝查询应答面与 bug 工具注册（从 index.ts 装配根拆出）：
// forge/project-ports-query 查询监听挂接（M2——spec/task-loop 经查询事件取五缝端口）与
// bug 工具族官方 tools 缝注册（fix-bug 写径挂载；db 缺席 = bugs 缝降级态，零注册）。
import {
  onForgeProjectPortsQuery,
  type PluginEventOn,
  type ProjectPortsSnapshot,
} from '@dsh-forge/lib-api/plugin-events'
import { registerBugTools } from '../tools/register.js'
import { resolveProjectSeamProviders } from './seams.js'
import type { ProjectsDomainDb } from './domain-db.js'
import type { ProjectPluginCtx } from './ctx-service-faces.js'
import type { ProjectSeamDeps, SeamDiag } from './seams.js'

/**
 * forge/project-ports-query 查询监听挂接：handler 每次调用 portsOf() 现答不缓存。
 * on 缝缺席/挂接抛错 = 零应答 fail-soft + warn 留痕不阻载。退订器随插件 disposer 级联摘除。
 */
function mountPortsQueryListener(
  face: ProjectPluginCtx,
  portsOf: () => ProjectPortsSnapshot,
  diag: SeamDiag,
): () => void {
  try {
    const onFace = (face as { readonly on?: PluginEventOn }).on
    if (onFace === undefined) {
      diag(
        '[project-seams] ctx.on 缺席——project-ports-query 应答面零挂接（消费方查询无应答降级）',
        'warn',
      )
      return () => {}
    }
    return onForgeProjectPortsQuery(onFace, () => portsOf())
  } catch (cause) {
    diag(
      `[project-seams] project-ports-query 监听挂接失败（fail-soft 不阻载）：${String(cause)}`,
      'warn',
    )
    return () => {}
  }
}

/**
 * 五缝 provider 表挂接：resolveProjectSeamProviders 组装 + 查询应答监听挂接。
 * 返回 portsOf（Typert 遥控器与提示段目录事实预渲染共消费）与查询面退订器。
 */
export function mountSeamPorts(
  face: ProjectPluginCtx,
  deps: ProjectSeamDeps,
  diag: SeamDiag,
): {
  readonly portsOf: () => ProjectPortsSnapshot
  readonly disposePortsQuery: () => void
} {
  const { ports: portsOf } = resolveProjectSeamProviders(deps)
  const disposePortsQuery = mountPortsQueryListener(face, portsOf, diag)
  diag(
    '[project-seams] 五缝 provider 表装配完成（project-ports-query 查询应答面挂接）',
  )
  return { portsOf, disposePortsQuery }
}

/**
 * bug 工具族注册（官方 tools 缝——fix-bug 写径挂载）。注册名 snake_case 四员（task-loop
 * worker allowlist WORKER_BUG_ESSENTIAL_TOOLS 的本面兑现）。db 缺席或 bugs 缝非工厂 =
 * undefined（bugs 缝降级态，零注册）。
 */
export function mountBugTools(
  face: ProjectPluginCtx,
  deps: {
    readonly domainDb: ProjectsDomainDb | undefined
    readonly bugsProvider: ProjectSeamDeps['bugs']
    readonly diag: SeamDiag
  },
): (() => void) | undefined {
  return deps.domainDb !== undefined && typeof deps.bugsProvider === 'function'
    ? registerBugTools(
        face,
        { db: deps.domainDb, bugs: deps.bugsProvider },
        (line, level) => deps.diag(line, level),
      ).dispose
    : undefined
}
