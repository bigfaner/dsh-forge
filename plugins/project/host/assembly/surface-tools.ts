// host/assembly · 工具面与组合装载（从 index.ts 装配根拆出）：forge_dirs/forge_resolve_path
// 双 agent 只读工具注册、worktree 域插件组合装载、forge:tenets / forge:doc-style 两提示段
// 安装。装配失败语义归各域自身 fail-soft 面。
import { installProjectPromptSections } from '../prompt/index.js'
import {
  createForgePathsToolFace,
  registerForgePathsTools,
} from '../tools/forge-paths.js'
import { createBugProjectIdResolver } from '../tools/register.js'
import worktreePlugin from '../worktrees/index.js'
import type { DiagEventPayload } from '@dsh-forge/lib-api/diag'
import type { ProjectPortsSnapshot } from '@dsh-forge/lib-api/plugin-events'
import type { AnchorsOfFace } from './seam-deps.js'
import type { DeclareDiag } from './diag-bridge.js'
import type { DirKeysTable } from '../dirs/dir-keys-table.js'
import type { ProjectsDomainDb } from './domain-db.js'
import type { ProjectPluginCtx } from './ctx-service-faces.js'
import type { SeamDiag } from './seams.js'
import type { ProjectHostConfig } from '../index.js'

/** 工具面与组合装载依赖（host/index.ts 装配期注入——五缝产物与诊断桥共源） */
export interface SurfaceWiringDeps {
  readonly config: ProjectHostConfig
  readonly domainDb: ProjectsDomainDb | undefined
  readonly anchorsOf: AnchorsOfFace
  readonly dirKeysTable: DirKeysTable
  readonly declareDiag: DeclareDiag
  readonly diag: SeamDiag
  readonly diagEmit:
    | ((payload: Omit<DiagEventPayload, 'process'>) => void)
    | undefined
  readonly worktreeCacheDebugDiag: ((message: string) => void) | undefined
  readonly worktreeCacheInfoDiag: ((message: string) => void) | undefined
  readonly portsOf: () => ProjectPortsSnapshot
  readonly setRefreshForgePaths: (refresh: () => boolean) => void
}

/** 工具面与组合装载产物（随插件 disposer 级联摘除） */
export interface SurfaceWiring {
  readonly disposePathTools: () => void
  readonly disposeWorktrees: () => void
  readonly disposePromptSections: () => void
}

/**
 * 工具面与组合装载：forge_dirs 双工具注册（数据源 = dirs/anchors.ts 注册表单源 + dirKeys
 * 声明表现查；同名守卫——先在者胜，不缓存）+ forge-paths refresh 钩子接线；worktree 域
 * 插件组合装载（诊断缝透传）；两提示段安装（官方 systemPrompt.section 正门，注册抛 =
 * 零注册 fail-soft 留痕）。
 */
export function mountSurfaceTools(
  face: ProjectPluginCtx,
  deps: SurfaceWiringDeps,
): SurfaceWiring {
  const pathTools = registerForgePathsTools(
    face,
    {
      face: createForgePathsToolFace({
        anchorsOf: deps.anchorsOf,
        declarations: () => deps.dirKeysTable.snapshot(),
        onDeclareDiag: deps.declareDiag,
      }),
      resolveProjectId: createBugProjectIdResolver({ db: deps.domainDb }),
    },
    (line, level) => deps.diag(line, level),
  )
  deps.setRefreshForgePaths(() => pathTools.refresh())
  const disposeWorktrees = worktreePlugin(face, {
    diag: (line) => deps.diag(line),
    aheadBehindTtlMs: deps.config.aheadBehindTtlMs,
    debugDiag: deps.worktreeCacheDebugDiag,
    infoDiag: deps.worktreeCacheInfoDiag,
  })
  const disposePromptSections = installProjectPromptSections(
    face,
    (payload) => {
      deps.diag(`[project-prompt] ${payload.message}`, payload.level)
      deps.diagEmit?.(payload)
    },
    deps.portsOf,
    () => deps.dirKeysTable.snapshot(),
  )
  return {
    disposePathTools: () => pathTools.dispose(),
    disposeWorktrees,
    disposePromptSections,
  }
}
